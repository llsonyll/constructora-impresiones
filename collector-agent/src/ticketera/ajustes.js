// Ajustes de la ticketera de ESTA PC (puerto, impresora, columnas…). Viven en state/ticketera/ajustes.json, que no
// se versiona: actualizar el código del agente no los pisa. Se cambian desde el POS (Ticketera, solo admin).
const fs = require('fs');
const path = require('path');

const MODOS = ['ninguna', 'com', 'windows', 'red', 'archivo'];
const BAUDIOS = [9600, 19200, 38400, 57600, 115200];
const COLUMNAS = [48, 42, 32];
const PAGINAS = ['cp850', 'wpc1252'];

const POR_DEFECTO = Object.freeze({
  modo: 'ninguna',      // ninguna: todo sale en PDF desde el navegador
  puertoCom: '',        // com: Bluetooth (perfil serie) o USB-serie, p. ej. COM5
  baudios: 9600,
  impresora: '',        // windows: nombre de la impresora instalada con su driver
  ip: '',               // red: impresora con IP propia
  puerto: 9100,
  columnas: 48,         // 48 en 80 mm (algunos modelos 42), 32 en 58 mm
  paginaCodigos: 'cp850',
  cortar: false,        // la ticketera tiene cortador
  alCobrar: false,      // imprimir el ticket de venta al cobrar en Ventas
  copiasVenta: 1,
});

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const HOST = /^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,62})(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}))*$/;

/** Valida y completa los ajustes. Devuelve { ajustes } o { error } con un mensaje para la persona. */
function validar(entrada, plataforma = process.platform) {
  const a = { ...POR_DEFECTO };
  const e = entrada && typeof entrada === 'object' ? entrada : {};
  for (const k of Object.keys(POR_DEFECTO)) if (e[k] !== undefined) a[k] = e[k];

  if (!MODOS.includes(a.modo)) return { error: `Modo desconocido: ${a.modo}` };
  const enWindows = plataforma === 'win32';
  if ((a.modo === 'com' || a.modo === 'windows') && !enWindows) {
    return { error: 'Los modos «Puerto COM» e «Impresora de Windows» solo funcionan con el agente en Windows.' };
  }
  a.puertoCom = String(a.puertoCom || '').trim().toUpperCase();
  if (a.modo === 'com' && !/^COM\d{1,3}$/.test(a.puertoCom)) return { error: 'Puerto COM inválido: debe ser como COM5.' };
  a.baudios = Number(a.baudios);
  if (!BAUDIOS.includes(a.baudios)) return { error: `Baudios inválidos: use ${BAUDIOS.join(', ')}.` };
  a.impresora = String(a.impresora || '').trim();
  if (a.impresora.length > 200 || /[\u0000-\u001f]/.test(a.impresora)) return { error: 'Nombre de impresora inválido.' };
  if (a.modo === 'windows' && !a.impresora) return { error: 'Falta el nombre de la impresora de Windows.' };
  a.ip = String(a.ip || '').trim();
  if (a.modo === 'red' && !IPV4.test(a.ip) && !(HOST.test(a.ip) && !/^[\d.]+$/.test(a.ip))) {
    return { error: 'IP o nombre de equipo inválido (p. ej. 192.168.1.50).' };
  }
  a.puerto = Number(a.puerto);
  if (!Number.isInteger(a.puerto) || a.puerto < 1 || a.puerto > 65535) return { error: 'Puerto de red inválido (normalmente 9100).' };
  a.columnas = Number(a.columnas);
  if (!COLUMNAS.includes(a.columnas)) return { error: 'Columnas: 48, 42 o 32.' };
  if (!PAGINAS.includes(a.paginaCodigos)) return { error: 'Página de códigos: cp850 o wpc1252.' };
  a.cortar = a.cortar === true;
  a.alCobrar = a.alCobrar === true;
  a.copiasVenta = Number(a.copiasVenta);
  if (!Number.isInteger(a.copiasVenta) || a.copiasVenta < 1 || a.copiasVenta > 3) return { error: 'Copias del ticket: entre 1 y 3.' };
  return { ajustes: a };
}

function cargar(archivo, log) {
  try {
    const leido = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    const r = validar(leido);
    if (r.ajustes) return r.ajustes;
    log && log(`[ticketera] ajustes guardados inválidos (${r.error}): se usan los de por defecto`);
  } catch (e) {
    if (e.code !== 'ENOENT' && log) log(`[ticketera] no se pudieron leer los ajustes: ${e.message}`);
  }
  return { ...POR_DEFECTO };
}

/** Escribe y renombra: si se corta la luz a la mitad, queda el archivo anterior entero. */
function escribirSeguro(archivo, contenido) {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const tmp = `${archivo}.tmp`;
  fs.writeFileSync(tmp, contenido);
  fs.renameSync(tmp, archivo);
}

module.exports = { MODOS, BAUDIOS, COLUMNAS, POR_DEFECTO, validar, cargar, escribirSeguro };
