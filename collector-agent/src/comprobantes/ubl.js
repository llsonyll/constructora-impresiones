// Boleta o factura electrónica (UBL 2.1 de SUNAT) → datos para relacionarla con su venta.
// Solo lee: la firma no se valida (el comprobante lo emitió la tienda en SOL y llega de su propia carpeta Descargas).
const { parsear, hijo, hijos, textoDe, buscar } = require('./xml');

const TIPOS = { '01': 'factura', '03': 'boleta' };

/**
 * Bytes → texto: UTF-8 estricto y, si no lo es, Latin-1 leído como Windows-1252 (lo que de verdad escriben los
 * programas de Windows: así “ ” – salen como comillas y guion y no como caracteres invisibles). Sin BOM.
 */
function decodificar(buf) {
  let s;
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch {
    try { s = new TextDecoder('windows-1252').decode(buf); } catch { s = Buffer.from(buf).toString('latin1'); }
  }
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

const num = (s) => {
  const n = Number(String(s).trim());
  return Number.isFinite(n) ? n : NaN;
};
const r2 = (n) => Math.round(n * 100) / 100;
const r6 = (n) => Math.round(n * 1e6) / 1e6;
/** Importe opcional: null si no viene. */
const importe = (s) => { const n = s ? num(s) : NaN; return Number.isFinite(n) ? r2(n) : null; };

/** Precio unitario con IGV: el de PricingReference (tipo 01) o, si no viene, (valor + IGV) / cantidad. */
function precioConIgv(linea, cantidad) {
  for (const alt of hijos(hijo(linea, 'PricingReference'), 'AlternativeConditionPrice')) {
    if (textoDe(alt, 'PriceTypeCode') === '01') {
      const p = num(textoDe(alt, 'PriceAmount'));
      if (Number.isFinite(p)) return r6(p);
    }
  }
  const valor = num(textoDe(linea, 'LineExtensionAmount'));
  const igv = num(textoDe(linea, 'TaxTotal', 'TaxAmount') || '0');
  return cantidad ? r6((valor + igv) / cantidad) : NaN;
}

/**
 * Lee el comprobante. Lanza un Error con un mensaje claro si no es una boleta o factura UBL válida.
 * Devuelve { tipo, serie, numero, fecha, hora, moneda, rucEmisor, emisor, cliente: { tipoDoc, numDoc, nombre },
 *            lineas: [{ descripcion, cantidad, precioUnitario, importe }], opGravada, igv, total, valorResumen }.
 */
function leerComprobante(buf) {
  const doc = parsear(decodificar(buf));
  if (doc.nombre !== 'Invoice') throw new Error(`No es una boleta ni una factura (${doc.nombre})`);
  const tipo = TIPOS[textoDe(doc, 'InvoiceTypeCode')];
  if (!tipo) throw new Error(`Tipo de comprobante desconocido (${textoDe(doc, 'InvoiceTypeCode') || 'sin tipo'})`);
  const id = textoDe(doc, 'ID');
  const m = /^([A-Z0-9]{4})-(\d{1,8})$/i.exec(id);
  if (!m) throw new Error(`Serie y número inválidos (${id || 'vacío'})`);

  const emisor = hijo(doc, 'AccountingSupplierParty', 'Party');
  const rucEmisor = textoDe(emisor, 'PartyIdentification', 'ID') || textoDe(doc, 'AccountingSupplierParty', 'CustomerAssignedAccountID');
  const cli = hijo(doc, 'AccountingCustomerParty', 'Party');
  const idCli = hijo(cli, 'PartyIdentification', 'ID');

  const lineas = hijos(doc, 'InvoiceLine').map((l) => {
    const cantidad = num(textoDe(l, 'InvoicedQuantity'));
    const descripcion = hijos(hijo(l, 'Item'), 'Description').map((d) => d.texto.trim()).filter(Boolean).join(' ');
    return { descripcion, cantidad, precioUnitario: precioConIgv(l, cantidad), importe: r2(num(textoDe(l, 'LineExtensionAmount'))) };
  });
  if (!lineas.length) throw new Error('El comprobante no trae ítems');
  if (lineas.some((l) => !Number.isFinite(l.cantidad) || !Number.isFinite(l.precioUnitario))) throw new Error('Ítem con cantidad o precio inválido');

  const total = num(textoDe(doc, 'LegalMonetaryTotal', 'PayableAmount'));
  if (!Number.isFinite(total)) throw new Error('El comprobante no trae el importe total');
  const digest = buscar(doc, 'DigestValue');
  return {
    tipo,
    serie: m[1].toUpperCase(),
    numero: Number(m[2]),
    fecha: textoDe(doc, 'IssueDate'),
    hora: textoDe(doc, 'IssueTime') || null,
    moneda: textoDe(doc, 'DocumentCurrencyCode') || 'PEN',
    rucEmisor,
    emisor: textoDe(emisor, 'PartyLegalEntity', 'RegistrationName') || textoDe(emisor, 'PartyName', 'Name') || null,
    cliente: {
      tipoDoc: (idCli && idCli.atributos.schemeID) || textoDe(doc, 'AccountingCustomerParty', 'AdditionalAccountID') || null,
      numDoc: (idCli && idCli.texto.trim()) || textoDe(doc, 'AccountingCustomerParty', 'CustomerAssignedAccountID') || null,
      nombre: textoDe(cli, 'PartyLegalEntity', 'RegistrationName') || null,
    },
    lineas,
    opGravada: importe(textoDe(doc, 'LegalMonetaryTotal', 'LineExtensionAmount')),
    igv: importe(textoDe(doc, 'TaxTotal', 'TaxAmount')),
    total: r2(total),
    valorResumen: digest ? digest.texto.trim() : null,
  };
}

module.exports = { leerComprobante, decodificar };
