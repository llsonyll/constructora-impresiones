// Ticketera térmica (ESC/POS) de esta PC. El POS arma cada ticket (los bytes) y lo manda aquí; el agente lo guarda
// en su cola y lo envía a la ticketera por puerto COM (Bluetooth), impresora de Windows, red o archivo de prueba.
const path = require('path');
const fs = require('fs');
const ajustesMod = require('./ajustes');
const { createCola } = require('./cola');
const envio = require('./envio');

function createTicketera({ dir, log = () => {}, plataforma = process.platform, correr, esperaBaseMs } = {}) {
  const archivoAjustes = path.join(dir, 'ajustes.json');
  const dirArchivos = path.join(dir, 'impresiones');
  fs.mkdirSync(dir, { recursive: true });
  let ajustes = ajustesMod.cargar(archivoAjustes, log);

  const cola = createCola({
    dir, log, esperaBaseMs,
    pausada: () => ajustes.modo === 'ninguna',
    enviar: (t, archivo) => envio.enviar(ajustes, t, archivo, { dirArchivos, ...(correr ? { correr } : {}) }),
  });

  let limpieza = null;

  return {
    iniciar() {
      cola.limpiar();
      cola.despertar();
      limpieza = setInterval(() => cola.limpiar(), 6 * 3600 * 1000);
      if (limpieza.unref) limpieza.unref();
      log(`[ticketera] modo ${ajustes.modo}; ${cola.resumen().pendientes} trabajo(s) pendiente(s)`);
    },
    detener() { cola.detener(); if (limpieza) clearInterval(limpieza); },
    ajustes: () => ({ ...ajustes }),
    estado: () => ({ activa: ajustes.modo !== 'ninguna', modo: ajustes.modo, ...cola.resumen() }),
    /** Valida y guarda; se aplica al instante y lo que falló se reintenta ya. */
    guardarAjustes(entrada) {
      const r = ajustesMod.validar(entrada, plataforma);
      if (r.error) throw Object.assign(new Error(r.error), { status: 400 });
      ajustes = r.ajustes;
      ajustesMod.escribirSeguro(archivoAjustes, JSON.stringify(ajustes, null, 2));
      log(`[ticketera] ajustes guardados: modo ${ajustes.modo}`);
      cola.reintentarErrores();
      return { ...ajustes };
    },
    encolar(trabajo) {
      if (ajustes.modo === 'ninguna') throw Object.assign(new Error('La ticketera está desactivada en esta PC'), { status: 409 });
      return cola.encolar(trabajo);
    },
    trabajos: (n) => cola.lista(n),
    reintentar: (id) => cola.reintentar(id),
    cancelar: (id) => cola.cancelar(id),
    dispositivos: () => envio.dispositivos(correr ? { correr } : {}),
  };
}

module.exports = { createTicketera };
