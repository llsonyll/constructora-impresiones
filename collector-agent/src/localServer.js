const http = require('http');

const LIMITE_CUERPO = 2 * 1024 * 1024;   // un ticket pesa unos pocos KB; un comprobante subido, hasta 700 KB en base64

/**
 * Solo el POS: otra página abierta en esta PC no puede mandar a imprimir, cambiar ajustes ni leer comprobantes.
 * Un origen que no está en la lista se rechaza, y exigir JSON en los POST obliga al navegador a preguntar antes
 * (preflight).
 */
function verificar(req, allowed, { siempre = false } = {}) {
  if (req.method !== 'POST' && !siempre) return;
  const origin = req.headers.origin;
  if (origin && !allowed.includes('*') && !allowed.includes(origin)) throw Object.assign(new Error('Origen no permitido'), { status: 403 });
  if (req.method === 'POST' && !String(req.headers['content-type'] || '').startsWith('application/json')) {
    throw Object.assign(new Error('Se espera JSON'), { status: 415 });
  }
}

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
  verificar(req, allowed);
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

/**
 * Comprobantes descargados de SOL (ver src/comprobantes). Ni la lista ni nada aquí lleva nombres de otros archivos.
 *   GET  /descargas                         → { activo, comprobantes: [{ token, tipo, serie, numero, total, estado… }] }
 *   POST /descargas/:token/tomar            → { comprobante } (una sola pantalla: la segunda recibe 409)
 *   POST /descargas/:token/soltar           → queda «sin venta» para registrarlo después
 *   POST /descargas/:token/vinculado        → ya está en su venta
 *   POST /descargas/:token/descartar        → quitar de la lista (admin)
 *   POST /descargas/subir                   → { nombre, datos (base64) }: archivo arrastrado en el POS
 *   GET  /descargas/ajustes | POST          → panel del admin: activo, carpetas, RUC; se aplica sin reiniciar
 *   POST /descargas/probar                  → { ruta } → { existe, legible, archivos }
 */
async function rutaDescargas(req, descargas, allowed) {
  const url = req.url.split('?')[0];
  const { method } = req;
  verificar(req, allowed, { siempre: true });
  if (url === '/descargas' && method === 'GET') return descargas.pendientes();
  if (url === '/descargas/ajustes' && method === 'GET') return descargas.lectura();
  if (url === '/descargas/ajustes' && method === 'POST') return descargas.guardarAjustes(await leerJson(req));
  if (url === '/descargas/probar' && method === 'POST') return descargas.probar((await leerJson(req)).ruta);
  if (url === '/descargas/subir' && method === 'POST') return descargas.subir(await leerJson(req));
  const m = url.match(/^\/descargas\/([0-9a-f]{32})\/(tomar|soltar|vinculado|descartar)$/);
  if (m && method === 'POST') return descargas[m[2]](m[1]);
  return null;
}

// Servidor HTTP mínimo, solo escucha en 127.0.0.1 (no expuesto a la red).
// Expone /health, /jobs (lo que el POS lee), POST /scan (revisar ya), /ticketera/… (ticketera térmica) y /descargas/…
// (boletas y facturas bajadas de SOL).
function createLocalServer(cfg, { log, jobBuffer, revisarAhora, ticketera, descargas }) {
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
      res.end(JSON.stringify({ ok: true, agente: 'ferreteria-collector', ticketera: !!ticketera, descargas: !!descargas, hora: new Date().toISOString() }));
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

    const ruta = ticketera && req.url.startsWith('/ticketera') ? ['ticketera', () => rutaTicketera(req, ticketera, allowed)]
      : descargas && req.url.startsWith('/descargas') ? ['descargas', () => rutaDescargas(req, descargas, allowed)] : null;
    if (ruta) {
      ruta[1]().then(
        (r) => {
          res.writeHead(r ? 200 : 404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(r || { error: 'not found' }));
        },
        (e) => {
          const status = e.status || 500;
          if (status >= 500) log(`[${ruta[0]}] error en ${req.method} ${req.url}: ${e.message}`);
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
