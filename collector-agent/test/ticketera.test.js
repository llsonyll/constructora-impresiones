// npm test (node --test): ticketera del agente, sin impresora ni dependencias.
// Cola en orden con reintentos, modo archivo, red que falla, reinicio con pendientes y las rutas HTTP.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { validar } = require('../src/ticketera/ajustes');
const { createCola } = require('../src/ticketera/cola');
const { createTicketera } = require('../src/ticketera');
const { enviarRed } = require('../src/ticketera/envio');
const { primeraLineaUtil, SCRIPTS } = require('../src/ticketera/powershell');
const { createLocalServer } = require('../src/localServer');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ticketera-'));
const esperar = (cond, ms = 3000) => new Promise((resolve, reject) => {
  const fin = Date.now() + ms;
  const t = setInterval(() => {
    if (cond()) { clearInterval(t); resolve(); } else if (Date.now() > fin) { clearInterval(t); reject(new Error('tiempo agotado')); }
  }, 10);
});
const bytes = (s) => Buffer.from(s, 'latin1');
/** Un puerto local sin nadie escuchando. */
const puertoLibre = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

test('validar ajustes', () => {
  assert.equal(validar({}).ajustes.modo, 'ninguna');
  assert.match(validar({ modo: 'impresora' }).error, /Modo desconocido/);
  assert.match(validar({ modo: 'com', puertoCom: 'COM5' }, 'linux').error, /solo funcionan con el agente en Windows/);
  assert.equal(validar({ modo: 'com', puertoCom: 'com5' }, 'win32').ajustes.puertoCom, 'COM5');
  assert.match(validar({ modo: 'com', puertoCom: '/dev/ttyS0' }, 'win32').error, /COM5/);
  assert.match(validar({ modo: 'windows', impresora: '' }, 'win32').error, /nombre de la impresora/);
  assert.equal(validar({ modo: 'windows', impresora: 'POS-80C' }, 'win32').ajustes.impresora, 'POS-80C');
  assert.equal(validar({ modo: 'red', ip: '192.168.1.50' }).ajustes.puerto, 9100);
  assert.equal(validar({ modo: 'red', ip: 'ticketera-caja' }).ajustes.ip, 'ticketera-caja');
  assert.match(validar({ modo: 'red', ip: '999.1.1.1' }).error, /IP/);
  assert.match(validar({ columnas: 40 }).error, /Columnas/);
  assert.match(validar({ copiasVenta: 4 }).error, /Copias/);
  assert.match(validar({ paginaCodigos: 'cp437' }).error, /Página/);
  assert.equal(validar({ cortar: 'si' }).ajustes.cortar, false);   // solo true cuenta
});

test('cola: en orden, reintenta el mismo con espera creciente y no pierde nada', async () => {
  const dir = tmp();
  const enviados = [];
  let falla = true;
  const cola = createCola({
    dir, esperaBaseMs: 20, esperaMaxMs: 60,
    enviar: async (t, archivo) => {
      if (falla) throw new Error('la ticketera duerme');
      enviados.push([t.titulo, fs.readFileSync(archivo, 'latin1')]);
    },
  });
  cola.encolar({ tipo: 'venta', ref: 'a', titulo: 'Venta 1', datos: bytes('uno') });
  cola.encolar({ tipo: 'venta', ref: 'b', titulo: 'Venta 2', datos: bytes('dos') });
  await esperar(() => cola.lista()[1].intentos >= 3);
  const [segundo, primero] = cola.lista();
  assert.equal(primero.estado, 'error');
  assert.equal(primero.error, 'la ticketera duerme');
  assert.equal(segundo.estado, 'pendiente');          // no se adelanta al que falló
  assert.equal(segundo.intentos, 0);
  assert.equal(cola.resumen().conError, 1);
  assert.equal(cola.resumen().pendientes, 2);
  falla = false;
  await esperar(() => cola.resumen().pendientes === 0);
  assert.deepEqual(enviados, [['Venta 1', 'uno'], ['Venta 2', 'dos']]);
  assert.equal(cola.resumen().ultimoImpreso.titulo, 'Venta 2');
  cola.detener();
});

test('cola: reimprimir un documento reemplaza su trabajo sin imprimir; cancelar y reintentar', async () => {
  const dir = tmp();
  const enviados = [];
  let pausa = true;
  const cola = createCola({ dir, pausada: () => pausa, enviar: async (t, a) => { enviados.push(fs.readFileSync(a, 'latin1')); } });
  const a = cola.encolar({ tipo: 'nota_venta', ref: 'NV-1', titulo: 'NV-1', datos: bytes('vieja') });
  const b = cola.encolar({ tipo: 'nota_venta', ref: 'NV-1', titulo: 'NV-1', datos: bytes('nueva') });
  assert.equal(b.id, a.id);
  assert.equal(b.reemplazo, true);
  const c = cola.encolar({ tipo: 'prueba', titulo: 'Prueba', datos: bytes('p') });
  cola.cancelar(c.id);
  assert.equal(cola.resumen().pendientes, 1);
  pausa = false;
  cola.despertar();
  await esperar(() => cola.resumen().pendientes === 0);
  assert.deepEqual(enviados, ['nueva']);
  cola.reintentar(c.id);                              // un cancelado vuelve a la cola
  await esperar(() => enviados.length === 2);
  assert.throws(() => cola.cancelar(c.id), /ya se imprimió/);
  cola.detener();
});

test('cola: al reiniciar retoma lo pendiente', async () => {
  const dir = tmp();
  const c1 = createCola({ dir, enviar: async () => { throw new Error('apagada'); }, esperaBaseMs: 60000 });
  c1.encolar({ tipo: 'venta', ref: 'x', titulo: 'Venta 9', datos: bytes('nueve') });
  await esperar(() => c1.lista()[0].estado === 'error');
  c1.detener();
  const enviados = [];
  const c2 = createCola({ dir, enviar: async (t, a) => { enviados.push(fs.readFileSync(a, 'latin1')); } });
  c2.despertar();                                      // el error se reintenta ya, sin esperar el minuto
  await esperar(() => enviados.length === 1);
  assert.deepEqual(enviados, ['nueve']);
  assert.equal(c2.lista()[0].estado, 'impreso');
  c2.detener();
});

test('cola: limpieza de lo impreso hace más de 7 días', async () => {
  const dir = tmp();
  let reloj = Date.parse('2026-12-01T12:00:00Z');
  const cola = createCola({ dir, ahora: () => reloj, enviar: async () => {} });
  cola.encolar({ tipo: 'venta', titulo: 'Vieja', datos: bytes('v') });
  await esperar(() => cola.resumen().pendientes === 0);
  reloj += 8 * 24 * 3600 * 1000;
  cola.encolar({ tipo: 'venta', titulo: 'Nueva', datos: bytes('n') });
  await esperar(() => cola.resumen().pendientes === 0);
  assert.equal(cola.limpiar(), 1);
  assert.deepEqual(cola.lista().map((t) => t.titulo), ['Nueva']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'trabajos')), ['2.bin']);
  cola.detener();
});

test('modo archivo: cada trabajo queda como .bin e impreso', async () => {
  const dir = tmp();
  const tk = createTicketera({ dir, plataforma: 'linux' });
  tk.iniciar();
  assert.throws(() => tk.encolar({ tipo: 'prueba', titulo: 'x', datos: bytes('x') }), /desactivada/);
  tk.guardarAjustes({ modo: 'archivo' });
  tk.encolar({ tipo: 'prueba', titulo: 'Prueba', datos: Buffer.from([0x1b, 0x40, 0x41, 0x0a]) });
  await esperar(() => tk.estado().pendientes === 0);
  const archivos = fs.readdirSync(path.join(dir, 'impresiones'));
  assert.equal(archivos.length, 1);
  assert.match(archivos[0], /-1-prueba\.bin$/);
  assert.deepEqual([...fs.readFileSync(path.join(dir, 'impresiones', archivos[0]))], [0x1b, 0x40, 0x41, 0x0a]);
  assert.equal(tk.trabajos()[0].estado, 'impreso');
  // Los ajustes quedan guardados para el próximo inicio.
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'ajustes.json'), 'utf8')).modo, 'archivo');
  tk.detener();
});

test('modo red: una IP sin impresora da error claro; al corregir el ajuste sale', async () => {
  const sinNadie = await puertoLibre();
  await assert.rejects(enviarRed('127.0.0.1', sinNadie, bytes('x'), 2000), /rechazó la conexión/);

  const recibido = [];
  const impresora = net.createServer((s) => s.on('data', (d) => recibido.push(...d))).listen(0, '127.0.0.1');
  await new Promise((r) => impresora.once('listening', r));
  const dir = tmp();
  const tk = createTicketera({ dir, plataforma: 'linux', esperaBaseMs: 20 });
  tk.iniciar();
  tk.guardarAjustes({ modo: 'red', ip: '127.0.0.1', puerto: sinNadie });
  tk.encolar({ tipo: 'venta', ref: 's1', titulo: 'Venta 5', datos: bytes('ABC') });
  await esperar(() => tk.estado().conError === 1);
  assert.match(tk.estado().ultimoError.mensaje, /127\.0\.0\.1/);
  tk.guardarAjustes({ modo: 'red', ip: '127.0.0.1', puerto: impresora.address().port });
  await esperar(() => tk.estado().pendientes === 0 && recibido.length === 3);
  assert.equal(Buffer.from(recibido).toString('latin1'), 'ABC');
  tk.detener();
  impresora.close();
});

test('com y windows pasan los datos por variables, no dentro del script', async () => {
  const llamadas = [];
  const dir = tmp();
  const tk = createTicketera({ dir, plataforma: 'win32', correr: async (n, v) => { llamadas.push([n, v]); } });
  tk.iniciar();
  tk.guardarAjustes({ modo: 'com', puertoCom: 'COM5', baudios: 9600 });
  tk.encolar({ tipo: 'venta', titulo: 'Venta 1', datos: bytes('x') });
  await esperar(() => llamadas.length === 1);
  assert.equal(llamadas[0][0], 'com');
  assert.equal(llamadas[0][1].TICKETERA_PUERTO, 'COM5');
  assert.ok(fs.existsSync(llamadas[0][1].TICKETERA_ARCHIVO));
  tk.guardarAjustes({ modo: 'windows', impresora: 'POS-80 "caja"' });
  tk.encolar({ tipo: 'venta', titulo: 'Venta 2', datos: bytes('y') });
  await esperar(() => llamadas.length === 2);
  assert.equal(llamadas[1][1].TICKETERA_IMPRESORA, 'POS-80 "caja"');
  assert.ok(!SCRIPTS.windows.includes('POS-80'));
  tk.detener();
});

test('error de PowerShell: solo la primera línea útil', () => {
  const err = [
    'Exception calling "Enviar" with "3" argument(s): "No se encontró la impresora \\"POS\\" (error 1801)"',
    'At C:\\Temp\\ticketera-windows.ps1:40 char:3',
    '+   [TicketeraRaw]::Enviar($env:TICKETERA_IMPRESORA, ...',
    '+ ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
    '    + CategoryInfo          : NotSpecified: (:) [], MethodInvocationException',
    '    + FullyQualifiedErrorId : Exception',
  ].join('\r\n');
  assert.equal(primeraLineaUtil(err), 'No se encontró la impresora \\"POS\\" (error 1801)');
  assert.equal(primeraLineaUtil('\r\nAccess to the port \'COM5\' is denied.\r\n'), "Access to the port 'COM5' is denied.");
});

test('rutas HTTP de la ticketera', async () => {
  const dir = tmp();
  const tk = createTicketera({ dir, plataforma: 'linux' });
  tk.iniciar();
  const server = createLocalServer({ localServer: { port: 0, allowedOrigin: ['https://pos.example'] } }, { log: () => {}, ticketera: tk });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://pos.example' }, body: JSON.stringify(body) });

  const inicial = await (await fetch(`${base}/ticketera`)).json();
  assert.equal(inicial.estado.activa, false);
  assert.equal(inicial.ajustes.columnas, 48);

  const malo = await post('/ticketera/ajustes', { modo: 'com', puertoCom: 'COM5' });
  assert.equal(malo.status, 400);
  assert.match((await malo.json()).error, /Windows/);

  const desactivada = await post('/ticketera/trabajos', { tipo: 'prueba', titulo: 'x', datos: 'QQo=' });
  assert.equal(desactivada.status, 409);

  const ok = await post('/ticketera/ajustes', { modo: 'archivo', cortar: true });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://pos.example');
  assert.equal((await ok.json()).ajustes.cortar, true);

  const r = await post('/ticketera/trabajos', { tipo: 'venta', ref: 'abc', titulo: 'Venta #1', datos: Buffer.from('hola').toString('base64') });
  assert.equal(r.status, 200);
  const { trabajo } = await r.json();
  await esperar(() => tk.estado().pendientes === 0);
  const lista = await (await fetch(`${base}/ticketera/trabajos`)).json();
  assert.equal(lista[0].id, trabajo.id);
  assert.equal(lista[0].estado, 'impreso');

  // Otra página no puede mandar a imprimir: ni con otro origen, ni como texto sin preflight.
  const ajeno = await fetch(`${base}/ticketera/trabajos`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://otra.example' }, body: '{}' });
  assert.equal(ajeno.status, 403);
  const texto = await fetch(`${base}/ticketera/ajustes`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ modo: 'ninguna' }) });
  assert.equal(texto.status, 415);
  assert.equal(tk.ajustes().modo, 'archivo');

  const cancelar = await post(`/ticketera/trabajos/${trabajo.id}/cancelar`, {});
  assert.equal(cancelar.status, 409);
  assert.equal((await post('/ticketera/trabajos/999/reintentar', {})).status, 404);
  assert.equal((await post('/ticketera/trabajos', { tipo: 'otro', datos: 'QQo=' })).status, 400);
  assert.equal((await fetch(`${base}/ticketera/nada`)).status, 404);
  const disp = await (await fetch(`${base}/ticketera/dispositivos`)).json();
  assert.match(disp.aviso, /Windows/);

  tk.detener();
  await new Promise((r2) => server.close(r2));
});
