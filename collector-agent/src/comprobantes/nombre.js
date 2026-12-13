// Qué archivos de Descargas son comprobantes bajados del portal SOL de SUNAT. Solo esos se leen; nada se abre ni se
// ejecuta. SOL los nombra como BOLETAEB01-125.zip o FACTURAE001-37.xml; el navegador agrega «_1» o « (1)» si se repite.
const NOMBRE_PORTAL = /^(BOLETA|FACTURA)[A-Z0-9]{4}-\d+[^\\/]*\.(zip|xml)$/i;
const LIMITE_BYTES = 700 * 1024;

/** ¿Es un comprobante del portal? (no las descargas a medias: .crdownload, .part, .tmp; ni un .zip.exe). */
function esNombrePortal(nombre) {
  return typeof nombre === 'string' && NOMBRE_PORTAL.test(nombre);
}

/** ¿El tamaño sirve? Vacío: todavía se está escribiendo o falló; más de 700 KB: no es un comprobante. */
function tamanoValido(bytes) {
  return Number.isFinite(bytes) && bytes > 0 && bytes <= LIMITE_BYTES;
}

module.exports = { NOMBRE_PORTAL, LIMITE_BYTES, esNombrePortal, tamanoValido };
