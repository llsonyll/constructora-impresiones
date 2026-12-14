const path = require('path');
const fs = require('fs');
const { createPoller } = require('./snmpKonica');
const { createWatcher } = require('./papercutWatcher');
const { createLocalServer } = require('./localServer');
const { createJobBuffer } = require('./jobBuffer');
const { createTicketera } = require('./ticketera');
const { createDescargas } = require('./comprobantes');

const configPath = path.join(__dirname, '..', 'config.json');
if (!fs.existsSync(configPath)) {
  console.error('Falta config.json. Copia config.example.json a config.json y completa los datos.');
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
config.statePath = path.resolve(__dirname, '..', config.statePath || './state');
fs.mkdirSync(config.statePath, { recursive: true });

function log(msg) {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(path.join(config.statePath, 'agent.log'), line + '\n');
  } catch (e) {
    /* si falla el log a archivo, seguimos igual */
  }
}

// El agente no escribe en ninguna base de datos: todo lo detectado queda
// en este buffer en memoria, servido por /jobs para que el POS lo consuma
// por HTTP directo y lo asigne a una venta.
const jobBuffer = createJobBuffer((config.localServer && config.localServer.bufferSize) || 300);

async function onCapture(data) {
  const job = jobBuffer.push(data);
  log(`trabajo detectado (#${job.seq}): ${data.fuente} · ${data.hojas} hojas · color=${!!data.color}`);
}

const konicaPoller = createPoller(config, { onCapture, log });
const papercutWatcher = createWatcher(config, { onCapture, log });
// Revisión inmediata pedida desde el POS (botón "Actualizar" del panel 🖨️),
// sin esperar el próximo intervalo. Devuelve cuántos trabajos nuevos salieron.
async function revisarAhora() {
  const antes = jobBuffer.lastSeq();
  await Promise.all([
    konicaPoller.tick({ forzar: true }).catch((e) => log(`[konica] error inesperado: ${e.message}`)),
    papercutWatcher.tick().catch((e) => log(`[papercut] error inesperado: ${e.message}`)),
  ]);
  const nuevos = jobBuffer.lastSeq() - antes;
  log(`revisión manual desde el POS: ${nuevos} trabajo(s) nuevo(s)`);
  return nuevos;
}

// Ticketera térmica: cola persistente en state/ticketera (ajustes, trabajos y bytes de cada ticket).
const ticketera = createTicketera({ dir: path.join(config.statePath, 'ticketera'), log });
ticketera.iniciar();

// Boletas y facturas bajadas de SOL en Descargas: se ofrecen al POS para registrarlas en su venta.
const descargas = createDescargas({ dir: path.join(config.statePath, 'comprobantes'), log, config });
descargas.iniciar();

createLocalServer(config, { log, jobBuffer, revisarAhora, ticketera, descargas });

log('Agente de captura iniciado (modo local).');

setInterval(() => {
  konicaPoller.tick().catch((e) => log(`[konica] error inesperado: ${e.message}`));
}, config.konica.pollIntervalMs);

setInterval(() => {
  papercutWatcher.tick().catch((e) => log(`[papercut] error inesperado: ${e.message}`));
}, config.papercut.pollIntervalMs);

konicaPoller.tick().catch((e) => log(`[konica] error inesperado: ${e.message}`));
papercutWatcher.tick().catch((e) => log(`[papercut] error inesperado: ${e.message}`));

process.on('SIGINT', () => {
  log('Agente detenido (SIGINT).');
  process.exit(0);
});
process.on('SIGTERM', () => {
  log('Agente detenido (SIGTERM).');
  process.exit(0);
});
