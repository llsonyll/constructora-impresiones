import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { COLOR_BARRA, TEMA_KEY, leerTema } from './tema.ts'

test('sin dato o con un valor desconocido, el tema es Claro', () => {
  for (const v of [null, '', 'dark', 'OSCURO', 'null', '{}']) assert.equal(leerTema(v), 'claro')
  assert.equal(leerTema('claro'), 'claro')
  assert.equal(leerTema('oscuro'), 'oscuro')
})

// El script de index.html corre antes que la app y repite la clave y el color: aquí se ejecuta el de verdad.
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const script = html.match(/<script>([\s\S]*?)<\/script>/)![1]

function arrancar(getItem: (k: string) => string | null) {
  const meta = { content: COLOR_BARRA.claro }
  const document = { documentElement: { dataset: {} as { theme?: string } }, querySelector: () => meta }
  new Function('localStorage', 'document', script)({ getItem }, document)
  return { theme: document.documentElement.dataset.theme, barra: meta.content }
}

test('index.html aplica el tema guardado antes del primer dibujo, igual que leerTema', () => {
  assert.ok(html.includes(`content="${COLOR_BARRA.claro}"`))
  for (const v of [null, '', 'dark', 'claro', 'oscuro']) {
    const oscuro = leerTema(v) === 'oscuro'
    assert.deepEqual(arrancar(k => (k === TEMA_KEY ? v : null)),
      { theme: oscuro ? 'dark' : undefined, barra: COLOR_BARRA[oscuro ? 'oscuro' : 'claro'] })
  }
})

test('index.html: con el almacenamiento bloqueado queda en Claro', () => {
  assert.equal(arrancar(() => { throw new Error('bloqueado') }).theme, undefined)
})

// Contraste del tema Oscuro: 4.5:1 en texto y 3:1 en íconos, bordes de campos y foco (Claro conserva sus colores).
const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
const color = new Map([...css.slice(css.indexOf('[data-theme="dark"] {')).matchAll(/--color-([\w-]+): (#[0-9a-f]{6});/g)].map(m => [m[1], m[2]]))
color.set('blanco', '#ffffff')

function luz(nombre: string) {
  const hex = color.get(nombre)
  assert.ok(hex, `falta --color-${nombre} en el tema Oscuro`)
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contraste = (a: string, b: string) => { const [x, y] = [luz(a), luz(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }

const CAPAS = 'fondo tarjeta elevada'
const PARES: [frente: string, fondos: string, minimo: number][] = [
  ['tinta tinta-2 tinta-3', `${CAPAS} relleno relleno-fuerte`, 4.5],
  ['tinta tinta-3 tinta-suave', 'elegida', 4.5],
  ['tinta-suave', `${CAPAS} relleno-suave relleno relleno-fuerte`, 4.5],
  ['tinta-tenue', `${CAPAS} relleno-suave relleno`, 4.5],
  ['tinta-apagada', 'tarjeta elevada', 3],
  ['borde-control marca-600 marca-700 marca-900 rojo-500 whatsapp-borde', CAPAS, 3],
  ['marca-700 marca-800 marca-900', `${CAPAS} marca-50 marca-100`, 4.5],
  ['marca-800', 'elegida marca-200', 4.5],
  ['ferreteria-900', `${CAPAS} ferreteria-50 ferreteria-100 ferreteria-200`, 4.5],
  ['ferreteria-700', `${CAPAS} ferreteria-100`, 3],
  ['copias-800', `${CAPAS} copias-50 copias-100 copias-200`, 4.5],
  ['copias-700', `${CAPAS} copias-100`, 3],
  ['aviso-900', 'aviso-50 aviso-100', 4.5],
  ['aviso-600', `${CAPAS} aviso-100`, 3],
  ['rojo-600 rojo-700 rojo-800 rojo-900', `${CAPAS} rojo-50 rojo-100`, 4.5],
  ['listo-700 listo-800 listo-900', `${CAPAS} listo-50 listo-100`, 4.5],
  ['whatsapp-texto', 'whatsapp-fondo', 4.5],
  ['agenda-servicio-texto agenda-pedido-texto agenda-pago-texto', 'tarjeta relleno', 4.5],
  ['agenda-servicio agenda-pedido agenda-pago agenda-mantenimiento', 'tarjeta', 3],
  ['blanco', 'marca-solido marca-solido-2 ferreteria-solido copias-solido listo-solido rojo-solido rojo-solido-2 flotante', 4.5],
]

test('tema Oscuro: contraste mínimo de cada color sobre sus fondos', () => {
  const bajos = PARES.flatMap(([f, b, min]) => f.split(' ').flatMap(x => b.split(' ').map(y => ({ par: `${x} sobre ${y}`, c: contraste(x, y), min }))))
    .filter(p => p.c < p.min).map(p => `${p.par}: ${p.c.toFixed(2)} (mínimo ${p.min})`)
  assert.deepEqual(bajos, [])
})
