const http = require('http');

const LIMITE_CUERPO = 2 * 1024 * 1024;   // un ticket pesa unos pocos KB

/** Lee el cuerpo JSON de un POST (hasta 2 MB). */
function leerJson(req) {
  return new Promise((resolve, reject) => {
    let largo = 0;
    const partes = [];
    req.on('data', (d) => {
      largo += d.length;
      if (largo > LIMITE_CUERPO) { reject(Object.assign(new Error('Trabajo demasiado grande'), { status: 413 })); req.destroy(); return; }
      partes.push(d);
    });
    req.on('end', () => {
      try { resolve(partes.length ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {}); }
      catch (e) { reject(Object.assign(new Error('JSON inválido'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

/**
 * Rutas de la ticketera (ver src/ticketera):
 *   GET  /ticketera                         → { ajustes, estado, plataforma }
 *   POST /ticketera/ajustes                 → guardar ajustes (validados)
 *   GET  /ticketera/dispositivos            → impresoras de Windows y puertos COM
 *   GET  /ticketera/trabajos                → últimos trabajos de la cola
 *   POST /ticketera/trabajos                → { tipo, ref, titulo, datos (base64 ESC/POS) }
 *   POST /ticketera/trabajos/:id/reintentar | /cancelar
 */
async function rutaTicketera(req, ticketera, allowed) {
  const url = req.url.split('?')[0];
  const { method } = req;
  if (method === 'POST') {
    // Solo el POS: otra página abierta en esta PC no puede mandar a imprimir ni cambiar los ajustes. Exigir JSON obliga
    // al navegador a preguntar antes (preflight), y un origen que no está en la lista se rechaza.
    const origin = req.headers.origin;
    if (origin && !allowed.includes('*') && !allowed.includes(origin)) throw Object.assign(new Error('Origen no permitido'), { status: 403 });
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      throw Object.assign(new Error('Se espera JSON'), { status: 415 });
    }
  }
  if (url === '/ticketera' && method === 'GET') {
    return { ajustes: ticketera.ajustes(), estado: ticketera.estado(), plataforma: process.platform };
  }
  if (url === '/ticketera/ajustes' && method === 'POST') {
    const ajustes = ticketera.guardarAjustes(await leerJson(req));
    return { ajustes, estado: ticketera.estado(), plataforma: process.platform };
  }
  if (url === '/ticketera/dispositivos' && method === 'GET') return ticketera.dispositivos();
  if (url === '/ticketera/trabajos' && method === 'GET') return ticketera.trabajos(50);
  if (url === '/ticketera/trabajos' && method === 'POST') {
    const b = await leerJson(req);
    if (typeof b.datos !== 'string' || !b.datos) throw Object.assign(new Error('Faltan los datos del ticket'), { status: 400 });
    let trabajo;
    try {
      trabajo = ticketera.encolar({ tipo: b.tipo, ref: b.ref, titulo: b.titulo, datos: Buffer.from(b.datos, 'base64') });
    } catch (e) {
      throw Object.assign(e, { status: e.status || 400 });
    }
    return { trabajo, estado: ticketera.estado() };
  }
  const m = url.match(/^\/ticketera\/trabajos\/(\d+)\/(reintentar|cancelar)$/);
  if (m && method === 'POST') {
    const trabajo = m[2] === 'reintentar' ? ticketera.reintentar(m[1]) : ticketera.cancelar(m[1]);
    return { trabajo, estado: ticketera.estado() };
  }
  return null;
}

// Servidor HTTP mínimo, solo escucha en 127.0.0.1 (no expuesto a la red).
// Expone /health, /jobs (lo que el POS lee), POST /scan (revisar ya) y /ticketera/… (ticketera térmica).
function createLocalServer(cfg, { log, jobBuffer, revisarAhora, ticketera }) {
  const port = (cfg.localServer && cfg.localServer.port) ?? 4000;
  // allowedOrigin: un origen, una lista (app de impresiones + POS) o '*'.
  const conf = (cfg.localServer && cfg.localServer.allowedOrigin) || '*';
  const allowed = Array.isArray(conf) ? conf : [conf];

  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    if (allowed.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
    else if (origin && allowed.includes(origin)) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    // Chrome pide permiso explícito para que una página pública consulte localhost (Private Network Access).
    res.setHeader('Access-Control-Allow-Private-Network', 'true');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.url === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, agente: 'ferreteria-collector', ticketera: !!ticketera, hora: new Date().toISOString() }));
      return;
    }

    if (req.url === '/jobs' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(jobBuffer ? jobBuffer.getAll() : []));
      return;
    }

    if (req.url === '/scan' && req.method === 'POST') {
      if (!revisarAhora) {
        res.writeHead(501, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'revisión manual no disponible' }));
        return;
      }
      revisarAhora().then(
        (nuevos) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, nuevos }));
        },
        (e) => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: e.message }));
        }
      );
      return;
    }

    if (ticketera && req.url.startsWith('/ticketera')) {
      rutaTicketera(req, ticketera, allowed).then(
        (r) => {
          res.writeHead(r ? 200 : 404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(r || { error: 'not found' }));
        },
        (e) => {
          const status = e.status || 500;
          if (status >= 500) log(`[ticketera] error en ${req.method} ${req.url}: ${e.message}`);
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: e.message }));
        }
      );
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });

  server.on('error', (e) => log(`[servidor local] error: ${e.message}`));

  server.listen(port, '127.0.0.1', () => {
    log(`[servidor local] escuchando en http://localhost:${server.address().port} (orígenes permitidos: ${allowed.join(', ')})`);
  });

  return server;
}

module.exports = { createLocalServer, leerJson };
