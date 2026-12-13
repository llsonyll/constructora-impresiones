// Vigila las carpetas de Descargas cada 2 s con readdir + stat (sin fs.watch: en Windows falla con carpetas de otros
// usuarios y con el antivirus). Un archivo está listo cuando su tamaño y su fecha no cambiaron entre dos vueltas.
// Nunca borra, mueve ni abre otros archivos: solo lee los que pasan el filtro de nombre y tamaño.
const path = require('path');
const fsReal = require('fs');
const { esNombrePortal, tamanoValido, LIMITE_BYTES } = require('./nombre');

const EXCLUIDOS = new Set(['public', 'default', 'default user', 'all users']);

/**
 * Carpetas de Descargas de cada usuario de Windows (C:\Users\<usuario>\Downloads). El agente corre como servicio
 * (SYSTEM), así que su propia carpeta no sirve. Fuera de Windows (pruebas): ~/Downloads.
 */
function carpetasDeUsuarios({ plataforma = process.platform, raiz = 'C:\\Users', home = require('os').homedir(), fs = fsReal } = {}) {
  if (plataforma !== 'win32') return [path.join(home, 'Downloads')].filter((c) => esCarpeta(fs, c));
  const unir = plataforma === 'win32' && raiz.includes('\\') ? path.win32.join : path.join;
  let usuarios = [];
  try { usuarios = fs.readdirSync(raiz); } catch { return []; }
  return usuarios
    .filter((u) => !EXCLUIDOS.has(u.toLowerCase()))
    .map((u) => unir(raiz, u, 'Downloads'))
    .filter((c) => esCarpeta(fs, c));
}

function esCarpeta(fs, c) {
  try { return fs.statSync(c).isDirectory(); } catch { return false; }
}

/**
 * @param carpetas  () => string[]: las carpetas a vigilar en esta vuelta
 * @param alListo   async ({ ruta, nombre, carpeta, datos }) => void: un comprobante terminó de bajar
 * Al empezar a vigilar una carpeta (al iniciar o cuando cambia la lista) solo se toman los archivos de los últimos
 * 2 minutos: los viejos ya se registraron (o no) en su momento.
 */
function createVigilante({ carpetas, alListo, log = () => {}, fs = fsReal, ahora = Date.now, ventanaInicialMs = 120_000 }) {
  const vistos = new Map();       // ruta → 'tamaño:fecha' ya procesado o descartado
  const anteriores = new Map();   // ruta → 'tamaño:fecha' de la vuelta anterior (esperando que se quede quieto)
  const conocidas = new Set();    // carpetas ya leídas una vez
  let corriendo = false;

  async function revisarCarpeta(carpeta) {
    const primera = !conocidas.has(carpeta);
    let nombres;
    try { nombres = await fs.promises.readdir(carpeta); } catch { return; }
    conocidas.add(carpeta);
    for (const nombre of nombres) {
      if (!esNombrePortal(nombre)) continue;
      const ruta = path.join(carpeta, nombre);
      let st;
      try { st = await fs.promises.stat(ruta); } catch { continue; }
      if (!st.isFile()) continue;
      const firma = `${st.size}:${st.mtimeMs}`;
      if (vistos.get(ruta) === firma) continue;
      if (primera && ahora() - st.mtimeMs > ventanaInicialMs) { vistos.set(ruta, firma); continue; }
      if (st.size > LIMITE_BYTES) {
        vistos.set(ruta, firma);
        log(`[descargas] ${nombre}: pesa ${Math.round(st.size / 1024)} KB, no es un comprobante (máx. ${LIMITE_BYTES / 1024} KB)`);
        continue;
      }
      if (!tamanoValido(st.size)) continue;   // vacío: todavía se está escribiendo
      if (anteriores.get(ruta) !== firma) { anteriores.set(ruta, firma); continue; }
      anteriores.delete(ruta);
      vistos.set(ruta, firma);
      let datos;
      try { datos = await fs.promises.readFile(ruta); } catch (e) { vistos.delete(ruta); continue; }
      if (datos.length !== st.size) { vistos.delete(ruta); continue; }   // cambió mientras se leía: otra vuelta
      try { await alListo({ ruta, nombre, carpeta, datos }); }
      catch (e) { log(`[descargas] ${nombre}: ${e.message}`); }
    }
  }

  return {
    async tick() {
      if (corriendo) return;
      corriendo = true;
      try {
        const lista = carpetas();
        const actuales = new Set(lista);
        // Una carpeta que se quita y se vuelve a agregar empieza de nuevo con la ventana de 2 minutos.
        for (const c of [...conocidas]) if (!actuales.has(c)) conocidas.delete(c);
        for (const c of lista) await revisarCarpeta(c);
      } finally { corriendo = false; }
    },
  };
}

module.exports = { createVigilante, carpetasDeUsuarios, EXCLUIDOS };
