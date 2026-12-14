// npm test (node --test): comprobantes bajados de SOL. Datos inventados (el repo es público): RUC 20000000001,
// cliente «CLIENTE DE PRUEBA». Filtro de nombres, ZIP y XML, vigilancia de carpetas, toma única y rutas HTTP.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { esNombrePortal } = require('../src/comprobantes/nombre');
const { xmlDeZip } = require('../src/comprobantes/zip');
const { parsear } = require('../src/comprobantes/xml');
const { leerComprobante } = require('../src/comprobantes/ubl');
const { createVigilante, carpetasDeUsuarios } = require('../src/comprobantes/vigilante');
const { createDescargas, validar } = require('../src/comprobantes');
const { createLocalServer } = require('../src/localServer');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'descargas-'));
const RUC = '20000000001';

/** Boleta UBL 2.1 como las de SOL (resumida). */
function ublBoleta({ id = 'EB01-125', total = '32.50', tipo = '03', ruc = RUC, lineas, cliente = 'CLIENTE DE PRUEBA' } = {}) {
  const ls = lineas || [
    { desc: 'CEMENTO SOL 42.5 KG', cant: '1', valor: '27.54', igv: '4.96', precio: '32.50' },
  ];
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:cac" xmlns:cbc="urn:cbc" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:ext="urn:ext">
  <ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature Id="SignSUNAT"><ds:SignedInfo><ds:Reference URI=""><ds:DigestValue>q1w2e3r4t5y6u7i8o9p0=</ds:DigestValue></ds:Reference></ds:SignedInfo></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:ID>${id}</cbc:ID>
  <cbc:IssueDate>2026-12-13</cbc:IssueDate>
  <cbc:IssueTime>10:32:00</cbc:IssueTime>
  <cbc:InvoiceTypeCode listID="0101">${tipo}</cbc:InvoiceTypeCode>
  <cbc:Note languageLocaleID="1000"><![CDATA[TREINTA Y DOS CON 50/100 SOLES]]></cbc:Note>
  <cbc:DocumentCurrencyCode>PEN</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyIdentification><cbc:ID schemeID="6">${ruc}</cbc:ID></cac:PartyIdentification>
    <cac:PartyLegalEntity><cbc:RegistrationName><![CDATA[FERRETERÍA DE PRUEBA S.A.C.]]></cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>
    <cac:PartyIdentification><cbc:ID schemeID='1'>12345678</cbc:ID></cac:PartyIdentification>
    <cac:PartyLegalEntity><cbc:RegistrationName>${cliente}</cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingCustomerParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="PEN">4.96</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="PEN">27.54</cbc:LineExtensionAmount><cbc:PayableAmount currencyID="PEN">${total}</cbc:PayableAmount></cac:LegalMonetaryTotal>
  ${ls.map((l, i) => `<cac:InvoiceLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="NIU">${l.cant}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="PEN">${l.valor}</cbc:LineExtensionAmount>
    ${l.precio ? `<cac:PricingReference><cac:AlternativeConditionPrice><cbc:PriceAmount currencyID="PEN">${l.precio}</cbc:PriceAmount><cbc:PriceTypeCode>01</cbc:PriceTypeCode></cac:AlternativeConditionPrice></cac:PricingReference>` : ''}
    <cac:TaxTotal><cbc:TaxAmount currencyID="PEN">${l.igv}</cbc:TaxAmount></cac:TaxTotal>
    <cac:Item><cbc:Description><![CDATA[${l.desc}]]></cbc:Description></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="PEN">${l.valor}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`).join('\n  ')}
</Invoice>`;
}

/** ZIP mínimo con un archivo (deflate), como el que baja SOL. */
function zip(nombre, datos, { metodo = 8 } = {}) {
  const n = Buffer.from(nombre);
  const comp = metodo === 8 ? zlib.deflateRawSync(datos) : datos;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(metodo, 8);
  local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(datos.length, 22); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(metodo, 10);
  central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(datos.length, 24); central.writeUInt16LE(n.length, 28);
  central.writeUInt32LE(0, 42);
  const inicioCentral = local.length + n.length + comp.length;
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(1, 8); fin.writeUInt16LE(1, 10);
  fin.writeUInt32LE(central.length + n.length, 12); fin.writeUInt32LE(inicioCentral, 16);
  return Buffer.concat([local, n, comp, central, n, fin]);
}

test('filtro de nombres del portal', () => {
  for (const ok of ['BOLETAEB01-125.zip', 'FACTURAE001-37.xml', 'boletaeb01-9.ZIP', 'BOLETAEB01-125_1.zip', 'BOLETAEB01-125 (1).zip',
    'FACTURAE001-3720000000001.xml']) assert.ok(esNombrePortal(ok), ok);
  for (const no of ['BOLETAEB01-125.zip.crdownload', 'BOLETAEB01-125.zip.part', 'BOLETAEB01-125.tmp', 'BOLETAEB01-125.zip.exe',
    'BOLETA-125.zip', 'NOTAEB01-1.zip', 'foto.zip', 'BOLETAEB01-.zip', 'BOLETAEB01-125.pdf', 'x/BOLETAEB01-1.zip'])
    assert.ok(!esNombrePortal(no), no);
});

test('lee la boleta: ZIP con deflate, ítems, cliente, total y valor resumen', () => {
  const xml = Buffer.from(ublBoleta(), 'utf8');
  const { nombre, datos } = xmlDeZip(zip('20000000001-03-EB01-125.xml', xml));
  assert.equal(nombre, '20000000001-03-EB01-125.xml');
  const c = leerComprobante(datos);
  assert.deepEqual({ tipo: c.tipo, serie: c.serie, numero: c.numero, total: c.total, ruc: c.rucEmisor, fecha: c.fecha }, {
    tipo: 'boleta', serie: 'EB01', numero: 125, total: 32.5, ruc: RUC, fecha: '2026-12-13',
  });
  assert.deepEqual(c.cliente, { tipoDoc: '1', numDoc: '12345678', nombre: 'CLIENTE DE PRUEBA' });
  assert.deepEqual(c.lineas, [{ descripcion: 'CEMENTO SOL 42.5 KG', cantidad: 1, precioUnitario: 32.5, importe: 27.54 }]);
  assert.equal(c.emisor, 'FERRETERÍA DE PRUEBA S.A.C.');
  assert.equal(c.valorResumen, 'q1w2e3r4t5y6u7i8o9p0=');
  assert.deepEqual([c.opGravada, c.igv], [27.54, 4.96]);
  // Sin compresión también.
  assert.equal(leerComprobante(xmlDeZip(zip('a.xml', xml, { metodo: 0 })).datos).numero, 125);
});

test('precio sin PricingReference: (valor + IGV) / cantidad; factura 01', () => {
  const c = leerComprobante(Buffer.from(ublBoleta({ tipo: '01', id: 'E001-37', total: '20.00', lineas: [
    { desc: 'CLAVO 2" X KG', cant: '4', valor: '16.95', igv: '3.05' },
  ] })));
  assert.equal(c.tipo, 'factura');
  assert.equal(c.lineas[0].precioUnitario, 5);
});

test('codificación: BOM, Latin-1 y entidades; nada de DOCTYPE', () => {
  const utf = ublBoleta({ cliente: 'JOSÉ &amp; HNOS &#209;' });
  const c1 = leerComprobante(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(utf, 'utf8')]));
  assert.equal(c1.cliente.nombre, 'JOSÉ & HNOS Ñ');
  const c2 = leerComprobante(Buffer.from(utf.replace('UTF-8', 'ISO-8859-1'), 'latin1'));
  assert.equal(c2.cliente.nombre, 'JOSÉ & HNOS Ñ');
  assert.throws(() => parsear('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///c:/windows/win.ini">]><x>&e;</x>'), /DOCTYPE/);
  assert.throws(() => leerComprobante(Buffer.from('<CreditNote><ID>x</ID></CreditNote>')), /No es una boleta/);
  assert.throws(() => leerComprobante(Buffer.from('<Invoice><ID>EB01-1</ID>')), /sin cerrar/);
});

test('ZIP inválido: error claro, el servicio solo lo anota', () => {
  assert.throws(() => xmlDeZip(Buffer.from('no soy un zip, solo texto con más de veintidós bytes')), /ZIP inválido/);
  assert.throws(() => xmlDeZip(zip('leeme.txt', Buffer.from('hola'))), /no trae un \.xml/);
  const logs = [];
  const d = createDescargas({ dir: tmp(), log: (m) => logs.push(m) });
  assert.equal(d.procesar({ nombre: 'BOLETAEB01-1.zip', datos: Buffer.from('basura basura basura basura') }), null);
  assert.match(logs.join('\n'), /BOLETAEB01-1\.zip: no se pudo leer \(ZIP inválido/);
  assert.equal(d.pendientes().comprobantes.length, 0);
});

test('vigilante: listo cuando no cambia en dos vueltas, ventana de 2 min, una sola vez, sin tocar otros archivos', async () => {
  const carpeta = tmp();
  let ahora = Date.now();
  const listos = [];
  const v = createVigilante({ carpetas: () => [carpeta], alListo: async (a) => listos.push(a.nombre), ahora: () => ahora });
  const viejo = path.join(carpeta, 'BOLETAEB01-1.zip');
  fs.writeFileSync(viejo, 'x');
  const t = new Date(ahora - 10 * 60_000);
  fs.utimesSync(viejo, t, t);
  fs.writeFileSync(path.join(carpeta, 'informe.xml'), 'otra cosa');
  fs.writeFileSync(path.join(carpeta, 'BOLETAEB01-2.zip.crdownload'), 'bajando');
  fs.writeFileSync(path.join(carpeta, 'BOLETAEB01-3.zip'), '');            // vacío: aún bajando
  fs.writeFileSync(path.join(carpeta, 'BOLETAEB01-4.zip'), Buffer.alloc(701 * 1024));
  await v.tick();
  fs.writeFileSync(path.join(carpeta, 'BOLETAEB01-5.zip'), 'zip');        // recién bajado
  await v.tick();
  assert.deepEqual(listos, []);                                            // primera vez que se ve: esperar otra vuelta
  await v.tick();
  assert.deepEqual(listos, ['BOLETAEB01-5.zip']);
  await v.tick();
  assert.deepEqual(listos, ['BOLETAEB01-5.zip']);                          // no se procesa dos veces
  fs.writeFileSync(path.join(carpeta, 'BOLETAEB01-3.zip'), 'ya bajó');
  await v.tick(); await v.tick();
  assert.deepEqual(listos, ['BOLETAEB01-5.zip', 'BOLETAEB01-3.zip']);
  assert.equal(fs.readdirSync(carpeta).length, 6);                         // nada se borró ni se movió
});

test('carpetas de cada usuario de Windows, sin Public ni Default', () => {
  const raiz = tmp();
  for (const u of ['caja', 'admin', 'Public', 'Default', 'Default User', 'All Users']) fs.mkdirSync(path.join(raiz, u, 'Downloads'), { recursive: true });
  fs.mkdirSync(path.join(raiz, 'sinDescargas'));
  const lista = carpetasDeUsuarios({ plataforma: 'win32', raiz }).map((c) => path.basename(path.dirname(c))).sort();
  assert.deepEqual(lista, ['admin', 'caja']);
});

test('ajustes: rutas completas, hasta 10, RUC de 11 dígitos', () => {
  assert.equal(validar({}).ajustes.activo, false);
  assert.match(validar({ carpetas: ['Downloads'] }, { plataforma: 'win32' }).error, /ruta completa/);
  assert.match(validar({ carpetas: ['D:Descargas'] }, { plataforma: 'win32' }).error, /ruta completa/);
  assert.deepEqual(validar({ carpetas: ['C:\\Users\\caja\\Downloads', 'C:\\Users\\caja\\Downloads'] }, { plataforma: 'win32' }).ajustes.carpetas,
    ['C:\\Users\\caja\\Downloads']);
  assert.match(validar({ carpetas: Array.from({ length: 11 }, (_, i) => `/d${i}`) }, { plataforma: 'linux' }).error, /Hasta 10/);
  assert.match(validar({ ruc: '123' }).error, /RUC/);
});

test('del archivo al POS: token, una sola pantalla, 30 s sin tomar → sin venta, otro RUC se ignora', async () => {
  const dir = tmp();
  const carpeta = tmp();
  let ahora = Date.now();
  const logs = [];
  const d = createDescargas({ dir, log: (m) => logs.push(m), ahora: () => ahora, home: tmp(), sinTomarMs: 30_000 });
  d.guardarAjustes({ activo: true, carpetas: [carpeta], ruc: RUC });
  fs.writeFileSync(path.join(carpeta, 'BOLETAEB01-125.zip'), zip('b.xml', Buffer.from(ublBoleta())));
  fs.writeFileSync(path.join(carpeta, 'FACTURAE001-9.xml'), ublBoleta({ id: 'E001-9', tipo: '01', ruc: '20999999999' }));
  await d.tick(); await d.tick();
  const [p] = d.pendientes().comprobantes;
  assert.equal(d.pendientes().comprobantes.length, 1);
  assert.match(logs.join('\n'), /FACTURAE001-9\.xml: es de otro RUC/);
  assert.deepEqual({ tipo: p.tipo, serie: p.serie, numero: p.numero, total: p.total, estado: p.estado },
    { tipo: 'boleta', serie: 'EB01', numero: 125, total: 32.5, estado: 'nuevo' });
  assert.match(p.token, /^[0-9a-f]{32}$/);
  assert.equal('comprobante' in p, false);                                 // la lista no lleva datos del cliente

  const t = d.tomar(p.token);
  assert.equal(t.comprobante.cliente.numDoc, '12345678');
  assert.throws(() => d.tomar(p.token), (e) => e.status === 409);
  assert.equal(d.pendientes().comprobantes.length, 0);
  d.soltar(p.token);
  assert.equal(d.pendientes().comprobantes[0].estado, 'sin-venta');
  d.tomar(p.token);
  d.vinculado(p.token);
  assert.throws(() => d.tomar(p.token), (e) => e.status === 404);
  // Bajada otra vez: ya está en su venta, no se ofrece.
  fs.writeFileSync(path.join(carpeta, 'BOLETAEB01-125 (1).zip'), zip('b.xml', Buffer.from(ublBoleta())));
  await d.tick(); await d.tick();
  assert.equal(d.pendientes().comprobantes.length, 0);

  // Nadie la toma: a los 30 s queda sin venta y sobrevive a un reinicio.
  fs.writeFileSync(path.join(carpeta, 'BOLETAEB01-126.zip'), zip('b.xml', Buffer.from(ublBoleta({ id: 'EB01-126' }))));
  await d.tick(); await d.tick();
  assert.equal(d.pendientes().comprobantes[0].estado, 'nuevo');
  ahora += 30_000;
  await d.tick();
  assert.equal(d.pendientes().comprobantes[0].estado, 'sin-venta');
  const d2 = createDescargas({ dir, ahora: () => ahora, home: tmp() });
  assert.equal(d2.pendientes().comprobantes[0].numero, 126);
  assert.equal(d2.lectura().ajustes.activo, true);
});

test('subir desde el POS (arrastrar el archivo) y probar una carpeta sin mostrar nombres', () => {
  const d = createDescargas({ dir: tmp(), home: tmp() });
  const r = d.subir({ nombre: 'boleta.zip', datos: zip('b.xml', Buffer.from(ublBoleta())).toString('base64') });
  assert.equal(r.comprobante.numero, 125);
  assert.throws(() => d.tomar(r.token), (e) => e.status === 409);          // ya es de la pantalla que lo subió
  assert.throws(() => d.subir({ nombre: 'virus.exe', datos: 'eA==' }), (e) => e.status === 400);
  assert.throws(() => d.subir({ nombre: 'x.xml', datos: Buffer.from('<a/>').toString('base64') }), /No es una boleta/);

  const carpeta = tmp();
  fs.writeFileSync(path.join(carpeta, 'BOLETAEB01-1.zip'), 'x');
  fs.writeFileSync(path.join(carpeta, 'privado.docx'), 'x');
  assert.deepEqual(d.probar(carpeta), { existe: true, legible: true, archivos: 1 });
  assert.deepEqual(d.probar(path.join(carpeta, 'no-existe')), { existe: false, legible: false, archivos: 0, error: 'No existe' });
  assert.match(d.probar('relativa').error, /ruta completa/);
});

test('rutas HTTP: origen permitido, JSON, toma única con 409', async () => {
  const d = createDescargas({ dir: tmp(), home: tmp() });
  const r = d.procesar({ nombre: 'BOLETAEB01-125.zip', datos: zip('b.xml', Buffer.from(ublBoleta())) });
  const server = createLocalServer({ localServer: { port: 0, allowedOrigin: ['https://pos.example'] } }, { log: () => {}, descargas: d });
  await new Promise((res) => server.on('listening', res));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (ruta, cuerpo, origin = 'https://pos.example') => fetch(base + ruta, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(cuerpo ?? {}),
  });
  try {
    const lista = await (await fetch(`${base}/descargas`, { headers: { Origin: 'https://pos.example' } })).json();
    assert.equal(lista.comprobantes[0].token, r.token);
    assert.equal((await fetch(`${base}/descargas`, { headers: { Origin: 'https://malo.example' } })).status, 403);
    assert.equal((await post(`/descargas/${r.token}/tomar`, {}, 'https://malo.example')).status, 403);
    assert.equal((await fetch(`${base}/descargas/${r.token}/tomar`, { method: 'POST', body: 'x' })).status, 415);
    const [a, b] = await Promise.all([post(`/descargas/${r.token}/tomar`), post(`/descargas/${r.token}/tomar`)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal((await post('/descargas/ajustes', { carpetas: ['relativa'] })).status, 400);
    const aj = await (await post('/descargas/ajustes', { activo: true, carpetas: [] })).json();
    assert.equal(aj.ajustes.activo, true);
    assert.equal((await post('/descargas/zzz/tomar')).status, 404);
  } finally { server.close(); }
});

/** ZIP con varios archivos. */
function zipVarios(entradas) {
  const partes = [], central = [];
  let off = 0;
  for (const [nombre, datos] of entradas) {
    const n = Buffer.from(nombre), comp = zlib.deflateRawSync(datos);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(comp.length, 18); l.writeUInt32LE(datos.length, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(datos.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    partes.push(l, n, comp); central.push(c, n); off += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(central), f = Buffer.alloc(22);
  f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(entradas.length, 8); f.writeUInt16LE(entradas.length, 10); f.writeUInt32LE(cd.length, 12); f.writeUInt32LE(off, 16);
  return Buffer.concat([...partes, cd, f]);
}

test('ZIP con la constancia de recepción (R-….xml) antes del comprobante', () => {
  const cdr = Buffer.from('<?xml version="1.0"?><ar:ApplicationResponse xmlns:ar="urn:ar"><cbc:ID xmlns:cbc="urn:cbc">1</cbc:ID></ar:ApplicationResponse>');
  const d = createDescargas({ dir: tmp(), home: tmp() });
  const e = d.procesar({ nombre: 'FACTURAE001-37.zip', datos: zipVarios([['R-20000000001-01-E001-37.xml', cdr], ['20000000001-01-E001-37.xml', Buffer.from(ublBoleta({ id: 'E001-37', tipo: '01' }))]]) });
  assert.equal(e.comprobante.numero, 37);
  // Solo la constancia: no es un comprobante, y se dice por qué.
  const logs = [];
  const d2 = createDescargas({ dir: tmp(), home: tmp(), log: (m) => logs.push(m) });
  assert.equal(d2.procesar({ nombre: 'FACTURAE001-38.zip', datos: zipVarios([['R-x.xml', cdr]]) }), null);
  assert.match(logs.join('\n'), /No es una boleta ni una factura \(ApplicationResponse\)/);
});

test('Windows-1252: comillas y guiones de Word no salen como caracteres invisibles', () => {
  const xml = ublBoleta({ lineas: [{ desc: 'CODO PVC 1/2” PAVCO – ÑANDÚ', cant: '1', valor: '27.54', igv: '4.96', precio: '32.50' }] });
  const c = leerComprobante(Buffer.from(xml.replace('UTF-8', 'ISO-8859-1').replace('”', '\x94').replace('–', '\x96'), 'latin1'));
  assert.equal(c.lineas[0].descripcion, 'CODO PVC 1/2” PAVCO – ÑANDÚ');
});

test('arrastrar a mano una ya registrada (tras «Quitar registro»): se ofrece; bajada otra vez, no', async () => {
  const carpeta = tmp();
  const d = createDescargas({ dir: tmp(), home: tmp() });
  d.guardarAjustes({ activo: true, carpetas: [carpeta] });
  const datos = zip('b.xml', Buffer.from(ublBoleta()));
  const t = d.subir({ nombre: 'BOLETAEB01-125.zip', datos: datos.toString('base64') });
  d.vinculado(t.token);
  fs.writeFileSync(path.join(carpeta, 'BOLETAEB01-125 (1).zip'), datos);
  await d.tick(); await d.tick();
  assert.equal(d.pendientes().comprobantes.length, 0);
  assert.equal(d.subir({ nombre: 'BOLETAEB01-125.zip', datos: datos.toString('base64') }).comprobante.numero, 125);
});

test('tomado y sin registrar 10 min vuelve a sin venta; 30 días sin venta salen de la lista', async () => {
  let ahora = Date.now();
  const d = createDescargas({ dir: tmp(), home: tmp(), ahora: () => ahora });
  const e = d.procesar({ nombre: 'BOLETAEB01-125.zip', datos: zip('b.xml', Buffer.from(ublBoleta())) });
  d.tomar(e.token);
  ahora += 5 * 60_000;
  await d.tick();
  assert.equal(d.pendientes().comprobantes.length, 0);                    // la hoja sigue con él
  ahora += 5 * 60_000;
  await d.tick();
  assert.equal(d.pendientes().comprobantes[0].estado, 'sin-venta');
  ahora += 31 * 86400_000;
  await d.tick();
  assert.equal(d.pendientes().comprobantes.length, 0);
});
