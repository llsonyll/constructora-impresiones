// Lee el .xml de un .zip bajado de SOL sin dependencias: directorio central + inflateRaw de zlib.
// El ZIP no es de confianza: se validan las posiciones y se limita el tamaño descomprimido.
const zlib = require('zlib');

const FIRMA_FIN = 0x06054b50;      // fin del directorio central
const FIRMA_CENTRAL = 0x02014b50;
const FIRMA_LOCAL = 0x04034b50;
const LIMITE_XML = 5 * 1024 * 1024;

const error = (m) => new Error(`ZIP inválido: ${m}`);

/**
 * Devuelve [{ nombre, datos }] con cada .xml del ZIP, en orden (SOL puede juntar el comprobante con su constancia de
 * recepción, el «R-….xml»). Lanza un Error si el ZIP no sirve o no trae ningún .xml.
 */
function xmlsDeZip(buf) {
  const xmls = [];
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw error('demasiado corto');
  // El registro de fin está al final, detrás de un comentario opcional de hasta 64 KB.
  let fin = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === FIRMA_FIN) { fin = i; break; }
  }
  if (fin < 0) throw error('sin directorio central');
  const entradas = buf.readUInt16LE(fin + 10);
  let p = buf.readUInt32LE(fin + 16);
  for (let n = 0; n < entradas; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== FIRMA_CENTRAL) throw error('directorio central dañado');
    const metodo = buf.readUInt16LE(p + 10);
    const comprimido = buf.readUInt32LE(p + 20);
    const real = buf.readUInt32LE(p + 24);
    const largoNombre = buf.readUInt16LE(p + 28);
    const largoExtra = buf.readUInt16LE(p + 30);
    const largoComentario = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nombre = buf.toString('utf8', p + 46, p + 46 + largoNombre);
    p += 46 + largoNombre + largoExtra + largoComentario;
    if (!/\.xml$/i.test(nombre) || nombre.endsWith('/')) continue;
    if (real > LIMITE_XML) throw error('el XML es demasiado grande');
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== FIRMA_LOCAL) throw error('cabecera local dañada');
    const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (inicio + comprimido > buf.length) throw error('datos cortados');
    const crudo = buf.subarray(inicio, inicio + comprimido);
    let datos;
    if (metodo === 0) datos = Buffer.from(crudo);
    else if (metodo === 8) {
      try { datos = zlib.inflateRawSync(crudo, { maxOutputLength: LIMITE_XML }); }
      catch (e) { throw error(`no se pudo descomprimir (${e.message})`); }
    } else throw error(`compresión no soportada (${metodo})`);
    xmls.push({ nombre, datos });
  }
  if (!xmls.length) throw error('no trae un .xml');
  return xmls;
}

/** El primer .xml del ZIP. */
const xmlDeZip = (buf) => xmlsDeZip(buf)[0];

module.exports = { xmlsDeZip, xmlDeZip };
