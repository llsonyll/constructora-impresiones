// Comprobantes bajados del portal SOL: el agente vigila Descargas, lee cada boleta o factura (ZIP o XML) y la guarda
// en memoria con un token al azar. El POS la pide con ese token (una sola pantalla la toma) y la registra en su
// venta. Si nadie la toma en 30 s queda «sin venta», guardada en state/comprobantes para registrarla después.
// Ver README («Comprobantes descargados de SOL»).
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const fsReal = require('fs');
const { escribirSeguro } = require('../ticketera/ajustes');
const { esNombrePortal, LIMITE_BYTES } = require('./nombre');
const { xmlsDeZip } = require('./zip');
const { leerComprobante } = require('./ubl');
const { createVigilante, carpetasDeUsuarios } = require('./vigilante');

const MAX_CARPETAS = 10;
const MAX_SIN_VENTA = 200;
const DIAS_SIN_VENTA = 30;
const ETIQUETA = { boleta: 'Boleta', factura: 'Factura' };

const err = (mensaje, status) => Object.assign(new Error(mensaje), { status });
const etiqueta = (c) => `${ETIQUETA[c.tipo]} ${c.serie}-${c.numero}`;
const clave = (c) => `${c.tipo}:${c.serie}-${c.numero}`;

/** Ajustes: { activo, carpetas (además de las de cada usuario), ruc (el de la tienda: otro RUC se ignora) }. */
function validar(entrada, { plataforma = process.platform } = {}) {
  const e = entrada && typeof entrada === 'object' ? entrada : {};
  const absoluta = plataforma === 'win32' ? path.win32.isAbsolute : path.posix.isAbsolute;
  const carpetas = [];
  for (const c of Array.isArray(e.carpetas) ? e.carpetas : []) {
    const ruta = String(c ?? '').trim();
    if (!ruta) continue;
    if (ruta.length > 260 || /[\u0000-\u001f]/.test(ruta)) return { error: 'Ruta de carpeta inválida.' };
    if (!absoluta(ruta) || (plataforma === 'win32' && !/^[A-Za-z]:\\|^\\\\/.test(ruta))) {
      return { error: `La carpeta debe ser una ruta completa (p. ej. C:\\Users\\caja\\Downloads): ${ruta}` };
    }
    if (!carpetas.includes(ruta)) carpetas.push(ruta);
  }
  if (carpetas.length > MAX_CARPETAS) return { error: `Hasta ${MAX_CARPETAS} carpetas.` };
  const ruc = String(e.ruc ?? '').trim();
  if (ruc && !/^\d{11}$/.test(ruc)) return { error: 'RUC de la tienda inválido (11 dígitos).' };
  return { ajustes: { activo: e.activo === true, carpetas, ruc } };
}

/** Sin ajustes guardados: config.json { comprobantes: { vigilarDescargas, carpetaDescargas } }. */
function porConfig(config) {
  const c = (config && config.comprobantes) || {};
  const carpetas = Array.isArray(c.carpetaDescargas) ? c.carpetaDescargas : c.carpetaDescargas ? [c.carpetaDescargas] : [];
  return { activo: c.vigilarDescargas === true, carpetas, ruc: c.ruc || '' };
}

function leerJson(archivo, porDefecto, fs) {
  try { return JSON.parse(fs.readFileSync(archivo, 'utf8')); } catch { return porDefecto; }
}

function createDescargas({
  dir, log = () => {}, config = {}, plataforma = process.platform, fs = fsReal, ahora = Date.now,
  intervaloMs = 2000, sinTomarMs = 30_000, tomadoMs = 10 * 60_000, refrescarCarpetasMs = 60_000,
  raizUsuarios, home = os.homedir(),
} = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const archivoAjustes = path.join(dir, 'ajustes.json');
  const archivoSinVenta = path.join(dir, 'sin-venta.json');
  const archivoVinculados = path.join(dir, 'vinculados.json');

  let ajustes = (() => {
    const guardado = leerJson(archivoAjustes, null, fs);
    const r = validar(guardado || porConfig(config), { plataforma });
    if (r.error) log(`[descargas] ajustes inválidos (${r.error}): vigilancia apagada`);
    return r.ajustes || { activo: false, carpetas: [], ruc: '' };
  })();

  /** token → { token, nombre, estado: nuevo|tomado|sin-venta, recibido, tomadoEn, comprobante } */
  const entradas = new Map();
  for (const e of leerJson(archivoSinVenta, [], fs)) {
    if (e && e.token && e.comprobante) entradas.set(e.token, { ...e, estado: 'sin-venta', tomadoEn: null });
  }
  /** Comprobantes ya registrados en una venta: si se vuelven a bajar no se ofrecen otra vez. */
  const vinculados = new Set(leerJson(archivoVinculados, [], fs));
  let ultimo = null;
  let auto = { lista: [], en: 0 };
  let timer = null;

  function guardarSinVenta() {
    const limite = ahora() - DIAS_SIN_VENTA * 86400_000;
    const lista = [...entradas.values()]
      .filter((e) => e.estado !== 'nuevo' && e.recibido >= limite)
      .slice(-MAX_SIN_VENTA)
      .map(({ token, nombre, recibido, comprobante }) => ({ token, nombre, recibido, comprobante }));
    escribirSeguro(archivoSinVenta, JSON.stringify(lista));
  }

  function carpetasAuto() {
    if (ahora() - auto.en >= refrescarCarpetasMs || !auto.en) {
      auto = { lista: carpetasDeUsuarios({ plataforma, home, fs, ...(raizUsuarios ? { raiz: raizUsuarios } : {}) }), en: ahora() };
    }
    return auto.lista;
  }
  const carpetas = () => [...new Set([...carpetasAuto(), ...ajustes.carpetas])];

  function estadoCarpeta(ruta) {
    try {
      if (!fs.statSync(ruta).isDirectory()) return { ok: false, error: 'No es una carpeta' };
      fs.accessSync(ruta, fs.constants.R_OK);
      fs.readdirSync(ruta);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.code === 'ENOENT' ? 'No existe' : e.code === 'EACCES' || e.code === 'EPERM' ? 'Sin permiso de lectura' : 'No se puede leer' };
    }
  }

  const resumen = (e) => ({
    token: e.token, nombre: e.nombre, estado: e.estado, tipo: e.comprobante.tipo, serie: e.comprobante.serie,
    numero: e.comprobante.numero, total: e.comprobante.total, fecha: e.comprobante.fecha, edadMs: Math.max(0, ahora() - e.recibido),
  });

  /** ZIP: el primer .xml que sea una boleta o factura (no la constancia de recepción que puede venir al lado). */
  function leer(nombre, datos) {
    if (!/\.zip$/i.test(nombre)) return leerComprobante(datos);
    let primerError = null;
    for (const x of xmlsDeZip(datos)) {
      try { return leerComprobante(x.datos); } catch (e) { primerError = primerError || e; }
    }
    throw primerError;
  }

  /** Lee el archivo y lo deja listo para el POS. `subido`: lo arrastró la persona (no vino de Descargas). */
  function procesar({ nombre, datos, carpeta, subido = false }) {
    let c;
    try {
      c = leer(nombre, datos);
    } catch (e) {
      log(`[descargas] ${nombre}: no se pudo leer (${e.message})`);
      if (subido) throw err(`No se pudo leer el comprobante: ${e.message}`, 400);
      return null;
    }
    if (ajustes.ruc && c.rucEmisor !== ajustes.ruc) {
      log(`[descargas] ${nombre}: es de otro RUC (${c.rucEmisor}), se ignora`);
      if (subido) throw err(`El comprobante es de otro RUC (${c.rucEmisor}), no de la tienda.`, 400);
      return null;
    }
    // Bajada otra vez: ya está en su venta, no se ofrece. Arrastrada a mano sí (p. ej. tras «Quitar registro» en la
    // app): la base decide si se puede registrar.
    if (!subido && vinculados.has(clave(c))) {
      log(`[descargas] ${nombre}: ${etiqueta(c)} ya está registrada en su venta`);
      return null;
    }
    const repetida = [...entradas.values()].find((e) => clave(e.comprobante) === clave(c));
    if (repetida) {
      // Misma boleta bajada otra vez (o el ZIP y el XML): se sigue ofreciendo la primera.
      if (!subido) { log(`[descargas] ${nombre}: ${etiqueta(c)} ya estaba en la lista`); return null; }
      if (repetida.estado === 'tomado') throw err('Otra pantalla ya tomó este comprobante.', 409);
      repetida.estado = 'tomado';
      repetida.tomadoEn = ahora();
      return repetida;
    }
    const e = {
      token: crypto.randomBytes(16).toString('hex'), nombre, estado: subido ? 'tomado' : 'nuevo',
      recibido: ahora(), tomadoEn: subido ? ahora() : null, comprobante: c,
    };
    entradas.set(e.token, e);
    ultimo = { nombre, etiqueta: etiqueta(c), total: c.total, en: new Date(ahora()).toISOString() };
    log(`[descargas] ${etiqueta(c)} por S/ ${c.total.toFixed(2)} ${subido ? 'subida desde el POS' : `detectada en ${carpeta}`}`);
    return e;
  }

  const vigilante = createVigilante({
    carpetas, log, fs, ahora,
    alListo: async ({ nombre, datos, carpeta }) => { procesar({ nombre, datos, carpeta }); },
  });

  /**
   * Lo que nadie tomó en 30 s, o se tomó y no se registró en 10 min (se cerró el navegador con la hoja abierta),
   * queda sin venta. Lo que lleva 30 días sin venta sale de la lista.
   */
  function vencer() {
    let cambio = false;
    const limite = ahora() - DIAS_SIN_VENTA * 86400_000;
    for (const e of entradas.values()) {
      if (e.estado === 'sin-venta' && e.recibido < limite) { entradas.delete(e.token); cambio = true; continue; }
      if (e.estado === 'nuevo' && ahora() - e.recibido >= sinTomarMs) {
        e.estado = 'sin-venta';
        cambio = true;
        log(`[descargas] ${etiqueta(e.comprobante)}: ninguna pantalla la tomó, queda sin venta`);
      } else if (e.estado === 'tomado' && ahora() - e.tomadoEn >= tomadoMs) {
        e.estado = 'sin-venta';
        e.tomadoEn = null;
        cambio = true;
      }
    }
    if (cambio) guardarSinVenta();
  }

  async function tick() {
    vencer();
    if (ajustes.activo) await vigilante.tick();
  }

  function buscar(token) {
    const e = typeof token === 'string' ? entradas.get(token) : null;
    if (!e) throw err('Ese comprobante ya no está (otra pantalla lo registró o se descartó).', 404);
    return e;
  }

  function logCarpetas() {
    if (!ajustes.activo) { log('[descargas] vigilancia de Descargas apagada'); return; }
    const lista = carpetas();
    log(`[descargas] vigilando ${lista.length} carpeta(s): ${lista.join(' · ') || '(ninguna)'}${ajustes.ruc ? ` · RUC ${ajustes.ruc}` : ''}`);
  }

  return {
    iniciar() {
      logCarpetas();
      timer = setInterval(() => { tick().catch((e) => log(`[descargas] error inesperado: ${e.message}`)); }, intervaloMs);
      if (timer.unref) timer.unref();
    },
    detener() { if (timer) clearInterval(timer); timer = null; },
    tick,
    procesar,
    /** Para todas las pantallas: sin el archivo ni datos del cliente. */
    pendientes() {
      return { activo: ajustes.activo, comprobantes: [...entradas.values()].filter((e) => e.estado !== 'tomado').map(resumen) };
    },
    /** Una sola pantalla se lo lleva: la segunda recibe 409. */
    tomar(token) {
      const e = buscar(token);
      if (e.estado === 'tomado') throw err('Otra pantalla ya tomó este comprobante.', 409);
      e.estado = 'tomado';
      e.tomadoEn = ahora();
      return { token: e.token, nombre: e.nombre, comprobante: e.comprobante };
    },
    /** La pantalla no lo registró (ninguna venta, «Ninguna»): queda sin venta para después. */
    soltar(token) {
      const e = buscar(token);
      e.estado = 'sin-venta';
      e.tomadoEn = null;
      guardarSinVenta();
      return resumen(e);
    },
    /** Ya está registrado en su venta: sale de la lista y no se vuelve a ofrecer. */
    vinculado(token) {
      const e = buscar(token);
      entradas.delete(token);
      vinculados.add(clave(e.comprobante));
      escribirSeguro(archivoVinculados, JSON.stringify([...vinculados].slice(-1000)));
      guardarSinVenta();
      return { ok: true };
    },
    /** Admin: quitar de la lista (p. ej. una prueba). No toca el archivo de Descargas. */
    descartar(token) {
      const e = buscar(token);
      entradas.delete(token);
      guardarSinVenta();
      log(`[descargas] ${etiqueta(e.comprobante)} descartada de la lista`);
      return { ok: true };
    },
    /** Archivo arrastrado o elegido en el POS (respaldo si la vigilancia no lo vio). Queda tomado por esa pantalla. */
    subir({ nombre, datos }) {
      const n = String(nombre || '');
      if (!/\.(zip|xml)$/i.test(n)) throw err('Elija el .zip o el .xml que bajó de SOL.', 400);
      const buf = Buffer.from(String(datos || ''), 'base64');
      if (!buf.length || buf.length > LIMITE_BYTES) throw err('El archivo está vacío o pesa más de 700 KB.', 400);
      const e = procesar({ nombre: n, datos: buf, subido: true });
      return { token: e.token, nombre: e.nombre, comprobante: e.comprobante };
    },
    lectura() {
      const manuales = new Set(ajustes.carpetas);
      return {
        ajustes: { ...ajustes, carpetas: [...ajustes.carpetas] },
        carpetas: carpetas().map((ruta) => ({ ruta, origen: manuales.has(ruta) ? 'manual' : 'usuario', ...estadoCarpeta(ruta) })),
        ultimo,
        plataforma,
      };
    },
    /** Se aplica al instante (sin reiniciar el servicio). */
    guardarAjustes(entrada) {
      const r = validar(entrada, { plataforma });
      if (r.error) throw err(r.error, 400);
      ajustes = r.ajustes;
      escribirSeguro(archivoAjustes, JSON.stringify(ajustes, null, 2));
      auto = { lista: [], en: 0 };
      logCarpetas();
      return this.lectura();
    },
    /** ¿Sirve esta carpeta? Cuenta los comprobantes del portal pero nunca devuelve nombres de archivos. */
    probar(ruta) {
      const r = String(ruta || '').trim();
      const v = validar({ carpetas: [r] }, { plataforma });
      // Una ruta mal escrita es una respuesta normal de la prueba, no un error del agente.
      if (!r || v.error) return { existe: false, legible: false, archivos: 0, error: v.error || 'Falta la ruta.' };
      const estado = estadoCarpeta(r);
      if (!estado.ok) return { existe: estado.error !== 'No existe', legible: false, archivos: 0, error: estado.error };
      return { existe: true, legible: true, archivos: fs.readdirSync(r).filter(esNombrePortal).length };
    },
  };
}

module.exports = { createDescargas, validar, porConfig, MAX_CARPETAS };
