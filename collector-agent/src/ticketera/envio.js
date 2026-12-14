// Cómo llegan los bytes a la ticketera, según el modo de los ajustes.
const fs = require('fs');
const net = require('net');
const path = require('path');
const powershell = require('./powershell');

/** Impresora con IP propia: TCP al puerto 9100 (RAW). */
function enviarRed(ip, puerto, datos, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let listo = false;
    const fin = (e) => {
      if (listo) return;
      listo = true;
      sock.destroy();
      if (e) reject(e); else resolve();
    };
    const sock = net.connect({ host: ip, port: puerto });
    sock.setTimeout(timeoutMs, () => fin(new Error(`La ticketera en ${ip}:${puerto} no responde (${Math.round(timeoutMs / 1000)} s)`)));
    sock.on('connect', () => sock.end(datos));
    sock.on('finish', () => setTimeout(() => fin(), 200));   // dejar que salgan los últimos bytes
    sock.on('error', (e) => fin(new Error(
      e.code === 'ECONNREFUSED' ? `La ticketera en ${ip}:${puerto} rechazó la conexión`
        : e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH' ? `No se llega a ${ip}: revise la red y la IP`
          : e.code === 'ENOTFOUND' ? `No se encontró el equipo «${ip}»`
            : `Red (${ip}:${puerto}): ${e.message}`)));
  });
}

/**
 * Envía un trabajo de la cola. `archivo` es el .bin con sus bytes. `opciones.correr` permite cambiar PowerShell
 * en las pruebas.
 */
async function enviar(ajustes, trabajo, archivo, { dirArchivos, correr = powershell.correr } = {}) {
  switch (ajustes.modo) {
    case 'archivo': {
      // Pruebas sin impresora: cada trabajo queda como .bin (se puede revisar con un emulador ESC/POS).
      fs.mkdirSync(dirArchivos, { recursive: true });
      const marca = new Date().toISOString().replace(/[:.]/g, '-');
      fs.copyFileSync(archivo, path.join(dirArchivos, `${marca}-${trabajo.id}-${trabajo.tipo}.bin`));
      return;
    }
    case 'red':
      return enviarRed(ajustes.ip, ajustes.puerto, fs.readFileSync(archivo));
    case 'com':
      try {
        await correr('com', { TICKETERA_ARCHIVO: archivo, TICKETERA_PUERTO: ajustes.puertoCom, TICKETERA_BAUDIOS: String(ajustes.baudios) });
      } catch (e) {
        throw new Error(`${ajustes.puertoCom}: ${e.message}`);
      }
      return;
    case 'windows':
      try {
        await correr('windows', { TICKETERA_ARCHIVO: archivo, TICKETERA_IMPRESORA: ajustes.impresora, TICKETERA_DOCUMENTO: `POS ${trabajo.titulo}` });
      } catch (e) {
        throw new Error(`${ajustes.impresora}: ${e.message}`);
      }
      return;
    default:
      throw new Error('La ticketera está desactivada');
  }
}

/** Impresoras instaladas y puertos COM (solo en Windows). */
async function dispositivos({ correr = powershell.correr } = {}) {
  if (process.platform !== 'win32') return { impresoras: [], puertos: [], aviso: 'Solo se pueden buscar en Windows.' };
  const salida = await correr('dispositivos', {}, { timeoutMs: 30000 });
  const datos = JSON.parse(salida.replace(/^\ufeff/, '').trim() || '{}');
  return { impresoras: [].concat(datos.impresoras || []), puertos: [].concat(datos.puertos || []) };
}

module.exports = { enviar, enviarRed, dispositivos };
