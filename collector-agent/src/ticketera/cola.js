// Cola de impresión persistente: primero se guarda y después se envía. Si el agente se apaga, al iniciar retoma lo
// pendiente. Un solo trabajador, en orden (FIFO): si un trabajo falla, se reintenta ese mismo (5 s, 10 s, 20 s…
// hasta 60 s) antes de seguir, así nunca sale un ticket en desorden ni se pierde uno porque la ticketera dormía.
//
// cola.json guarda la lista (sin los bytes); cada trabajo tiene sus bytes ESC/POS en trabajos/<id>.bin.
const fs = require('fs');
const path = require('path');
const { escribirSeguro } = require('./ajustes');

const TIPOS = ['venta', 'cotizacion', 'nota_venta', 'cierre', 'prueba', 'comprobante'];
const DIAS_GUARDADOS = 7;

function createCola({ dir, log = () => {}, enviar, pausada = () => false, esperaBaseMs = 5000, esperaMaxMs = 60000, ahora = () => Date.now() }) {
  const archivo = path.join(dir, 'cola.json');
  const dirBytes = path.join(dir, 'trabajos');
  fs.mkdirSync(dirBytes, { recursive: true });

  let estado = { seq: 0, trabajos: [], ultimoError: null, ultimoImpreso: null };
  try {
    estado = { ...estado, ...JSON.parse(fs.readFileSync(archivo, 'utf8')) };
  } catch (e) {
    if (e.code !== 'ENOENT') log(`[ticketera] cola.json ilegible (${e.message}): se empieza una cola nueva`);
  }
  // Al iniciar, lo que falló se reintenta ya.
  for (const t of estado.trabajos) if (t.estado === 'error') t.proximoIntento = 0;

  let enCurso = null;
  let corriendo = false;
  let timer = null;
  let detenida = false;

  const bytesDe = (t) => path.join(dirBytes, `${t.id}.bin`);
  const guardar = () => escribirSeguro(archivo, JSON.stringify(estado, null, 1));
  const iso = () => new Date(ahora()).toISOString();
  const abiertos = () => estado.trabajos.filter((t) => t.estado === 'pendiente' || t.estado === 'error');

  function programar(ms) {
    if (timer) clearTimeout(timer);
    timer = detenida ? null : setTimeout(() => { timer = null; void procesar(); }, Math.max(0, ms));
  }

  async function procesar() {
    if (corriendo || detenida) return;
    corriendo = true;
    try {
      for (;;) {
        if (pausada()) break;
        const t = abiertos()[0];
        if (!t) break;
        const falta = (t.proximoIntento || 0) - ahora();
        if (falta > 0) { programar(falta); break; }
        enCurso = t.id;
        try {
          await enviar(t, bytesDe(t));
          t.estado = 'impreso';
          t.impreso_en = iso();
          t.error = null;
          delete t.proximoIntento;
          estado.ultimoImpreso = { titulo: t.titulo, en: t.impreso_en };
          log(`[ticketera] impreso #${t.id} (${t.titulo})`);
        } catch (e) {
          t.estado = 'error';
          t.intentos = (t.intentos || 0) + 1;
          t.error = String((e && e.message) || e);
          const espera = Math.min(esperaBaseMs * 2 ** (t.intentos - 1), esperaMaxMs);
          t.proximoIntento = ahora() + espera;
          estado.ultimoError = { mensaje: t.error, en: iso() };
          log(`[ticketera] falló #${t.id} (intento ${t.intentos}): ${t.error}. Reintento en ${Math.round(espera / 1000)} s`);
        } finally {
          enCurso = null;
          guardar();
        }
      }
    } finally {
      corriendo = false;
    }
  }

  /** Revisar la cola ya (trabajo nuevo, ajustes corregidos, botón Reintentar). */
  function despertar() {
    if (timer) { clearTimeout(timer); timer = null; }
    void procesar();
  }

  /**
   * Agrega un trabajo. Si ya hay uno sin imprimir del mismo documento (mismo tipo y ref), lo reemplaza en su lugar:
   * así no sale una versión vieja ni dos veces lo mismo por un doble toque.
   */
  function encolar({ tipo, ref, titulo, datos }) {
    if (!TIPOS.includes(tipo)) throw new Error(`Tipo de trabajo desconocido: ${tipo}`);
    if (!Buffer.isBuffer(datos) || !datos.length) throw new Error('El trabajo no trae datos');
    const r = ref == null || ref === '' ? null : String(ref).slice(0, 100);
    const previo = r && abiertos().find((t) => t.tipo === tipo && t.ref === r && t.id !== enCurso);
    let t;
    if (previo) {
      t = previo;
      Object.assign(t, { titulo: String(titulo || t.titulo).slice(0, 120), estado: 'pendiente', intentos: 0, error: null, proximoIntento: 0, creado_en: iso() });
    } else {
      estado.seq += 1;
      t = {
        id: estado.seq, tipo, ref: r, titulo: String(titulo || tipo).slice(0, 120),
        estado: 'pendiente', intentos: 0, error: null, creado_en: iso(), impreso_en: null, bytes: datos.length,
      };
      estado.trabajos.push(t);
    }
    t.bytes = datos.length;
    fs.writeFileSync(bytesDe(t), datos);
    guardar();
    despertar();
    return { ...t, reemplazo: !!previo };
  }

  function buscar(id) {
    const t = estado.trabajos.find((x) => x.id === Number(id));
    if (!t) throw Object.assign(new Error('No existe ese trabajo'), { status: 404 });
    return t;
  }

  /** Volver a intentar ya un trabajo con error, o volver a encolar uno cancelado. */
  function reintentar(id) {
    const t = buscar(id);
    if (t.estado === 'impreso') throw Object.assign(new Error('Ese trabajo ya se imprimió'), { status: 409 });
    if (!fs.existsSync(bytesDe(t))) throw Object.assign(new Error('Ya no están los datos de ese trabajo'), { status: 410 });
    if (t.estado === 'cancelado') { t.estado = 'pendiente'; t.intentos = 0; }
    t.proximoIntento = 0;
    guardar();
    despertar();
    return { ...t };
  }

  function cancelar(id) {
    const t = buscar(id);
    if (t.id === enCurso) throw Object.assign(new Error('Se está imprimiendo en este momento'), { status: 409 });
    if (t.estado === 'impreso') throw Object.assign(new Error('Ese trabajo ya se imprimió'), { status: 409 });
    t.estado = 'cancelado';
    t.cancelado_en = iso();
    delete t.proximoIntento;
    guardar();
    despertar();
    return { ...t };
  }

  /** Borra los trabajos impresos o cancelados de hace más de 7 días (y sus bytes). */
  function limpiar() {
    const limite = ahora() - DIAS_GUARDADOS * 24 * 3600 * 1000;
    const quedan = [];
    for (const t of estado.trabajos) {
      const fecha = Date.parse(t.impreso_en || t.cancelado_en || t.creado_en);
      if ((t.estado === 'impreso' || t.estado === 'cancelado') && fecha < limite) {
        try { fs.unlinkSync(bytesDe(t)); } catch (e) { /* ya no estaba */ }
      } else quedan.push(t);
    }
    const borrados = estado.trabajos.length - quedan.length;
    if (borrados) { estado.trabajos = quedan; guardar(); log(`[ticketera] limpieza: ${borrados} trabajo(s) antiguos borrados`); }
    return borrados;
  }

  function resumen() {
    const ab = abiertos();
    const conError = ab.filter((t) => t.estado === 'error');
    const prox = conError.length ? Math.min(...conError.map((t) => t.proximoIntento || 0)) : null;
    return {
      imprimiendo: enCurso != null,
      pendientes: ab.length,
      conError: conError.length,
      ultimoError: estado.ultimoError,
      ultimoImpreso: estado.ultimoImpreso,
      proximoIntento: prox ? new Date(prox).toISOString() : null,
    };
  }

  /** Los últimos trabajos, los más nuevos primero (sin los bytes). */
  function lista(n = 50) {
    return estado.trabajos.slice(-n).reverse().map((t) => ({ ...t, imprimiendo: t.id === enCurso }));
  }

  /** Al corregir los ajustes: lo que falló se intenta ya, sin esperar su turno de reintento. */
  function reintentarErrores() {
    for (const t of abiertos()) t.proximoIntento = 0;
    despertar();
  }

  function detener() { detenida = true; if (timer) clearTimeout(timer); timer = null; }

  return { encolar, reintentar, reintentarErrores, cancelar, limpiar, resumen, lista, despertar, detener, procesar };
}

module.exports = { createCola, TIPOS };
