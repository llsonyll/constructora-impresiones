// npm test (node --test). Ticketera: maquetado, páginas de códigos, ESC/POS (con el emulador) y HTML de 80 mm.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { maquetar, partir, type Pagina } from './bloques.ts'
import { codificar, normalizar } from './codificacion.ts'
import { aBase64, aEscPos } from './escpos.ts'
import { emular } from './emulador.ts'
import { aHtml } from './html.ts'

const F48 = { columnas: 48, paginaCodigos: 'cp850' as const }

test('partir: por palabras, sin pasar el ancho; las palabras largas se cortan', () => {
  assert.deepEqual(partir('TUBO PVC SAP CLASE 10 DE 1/2 PULGADA', 16), ['TUBO PVC SAP', 'CLASE 10 DE 1/2', 'PULGADA'])
  assert.deepEqual(partir('ABCDEFGHIJ', 4), ['ABCD', 'EFGH', 'IJ'])
  assert.deepEqual(partir('uno\ndos', 10), ['uno', 'dos'])
  assert.deepEqual(partir('', 10), [''])
})

test('fila: importe alineado a la derecha en la primera línea', () => {
  const l = maquetar([{ tipo: 'fila', izq: 'CODO PVC 1/2', der: '3.00' }], F48)
  assert.equal(l.length, 1)
  assert.equal(l[0].texto.length, 48)
  assert.ok(l[0].texto.startsWith('CODO PVC 1/2 '))
  assert.ok(l[0].texto.endsWith(' 3.00'))
  const largo = maquetar([{ tipo: 'fila', izq: 'PEGAMENTO PARA TUBOS DE PVC OATEY TRANSPARENTE DE 1/4 GALON', der: '45.00' }], F48)
  assert.equal(largo.length, 2)
  assert.ok(largo[0].texto.endsWith('45.00'))
  assert.ok(largo.every(x => x.texto.length <= 48))
})

test('tamaños: doble y triple dividen las columnas', () => {
  const doble = maquetar([{ tipo: 'texto', texto: 'X'.repeat(30), tam: 'doble' }], F48)
  assert.deepEqual(doble.map(l => l.texto.length), [24, 6])
  const triple = maquetar([{ tipo: 'fila', izq: 'TOTAL', der: 'S/ 10.00', tam: 'triple' }], F48)
  assert.equal(triple[0].texto.length, 16)
  const alto = maquetar([{ tipo: 'texto', texto: 'X'.repeat(48), tam: 'alto' }], F48)
  assert.equal(alto.length, 1)
})

test('sangría y separador', () => {
  const l = maquetar([{ tipo: 'texto', texto: '2 x 1.50', sangria: 2 }, { tipo: 'linea' }, { tipo: 'espacio', alto: 2 }], { columnas: 32, paginaCodigos: 'cp850' })
  assert.equal(l[0].texto, '  2 x 1.50')
  assert.equal(l[1].texto, '-'.repeat(32))
  assert.deepEqual(l.slice(2).map(x => x.texto), ['', ''])
})

test('CP850: acentos en un byte; lo que no está se reemplaza', () => {
  assert.deepEqual(codificar('áéíóúñÑ¿¡ü°', 'cp850'), [0xa0, 0x82, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0xa8, 0xad, 0x81, 0xf8])
  assert.deepEqual(codificar('ÁÉÍÓÚ', 'cp850'), [0xb5, 0x90, 0xd6, 0xe0, 0xe9])
  assert.equal(normalizar('Tubo — 1/2” … 5€', 'cp850'), 'Tubo - 1/2" ... 5EUR')
  assert.equal(normalizar('Ŝ ŵ', 'cp850'), 'S w')       // sin tilde (NFD)
  assert.equal(normalizar('漢', 'cp850'), '?')
})

test('WPC1252: Latin-1 coincide con el código Unicode', () => {
  assert.deepEqual(codificar('áñ¿€', 'wpc1252'), [0xe1, 0xf1, 0xbf, 0x80])
  assert.equal(normalizar('—', 'wpc1252'), '—')          // en WPC1252 sí existe (0x97)
})

test('ESC/POS: inicia, formatea, restablece y corta o avanza', () => {
  const p: Pagina = [
    { tipo: 'texto', texto: 'LA CONSTRUCTORA', tam: 'doble', negrita: true, alinear: 'centro' },
    { tipo: 'fila', izq: 'Codo', der: '3.00' },
  ]
  const conCorte = aEscPos([p, p], { ...F48, cortar: true })
  assert.deepEqual([...conCorte.slice(0, 5)], [0x1b, 0x40, 0x1b, 0x74, 2])
  const t = emular(conCorte)
  assert.equal(t.length, 2)
  assert.equal(t[0].paginaCodigos, 'cp850')
  assert.equal(t[0].fin, 'corte')
  assert.deepEqual(t[0].lineas[0], { texto: 'LA CONSTRUCTORA', tam: 'doble', negrita: true, alinear: 'centro' })
  // Después de un bloque con formato, lo siguiente sale normal.
  assert.deepEqual({ ...t[0].lineas[1], texto: '' }, { texto: '', tam: 'normal', negrita: false, alinear: 'izq' })
  assert.ok(t[0].lineas[1].texto.endsWith('3.00'))

  const sinCorte = emular(aEscPos([p], { columnas: 48, paginaCodigos: 'wpc1252', cortar: false }))
  assert.equal(sinCorte[0].fin, 'avance')
  assert.equal(sinCorte[0].avance, 6)
  assert.equal(sinCorte[0].paginaCodigos, 'wpc1252')
})

test('ESC/POS: los acentos vuelven tal cual por el emulador', () => {
  const t = emular(aEscPos([[{ tipo: 'texto', texto: 'Añadir 1/2" ¿sí? °C' }]], { ...F48, cortar: false }))
  assert.equal(t[0].lineas[0].texto, 'Añadir 1/2" ¿sí? °C')
})

test('base64 de los bytes', () => {
  assert.equal(aBase64(Uint8Array.from([0x1b, 0x40, 0xa0])), 'G0Cg')
  const grande = new Uint8Array(100_000).fill(65)
  assert.equal(atob(aBase64(grande)).length, 100_000)
})

test('HTML de 80 mm: mismas líneas, una página por ticket con su alto', () => {
  const p: Pagina = [{ tipo: 'texto', texto: 'Hola <b>', negrita: true }, { tipo: 'fila', izq: 'A', der: '1.00' }]
  const html = aHtml([p, p], F48, 'Ticket #1')
  assert.match(html, /<title>Ticket #1<\/title>/)
  assert.match(html, /@page t0 \{ size: 80mm [\d.]+mm; margin: 0 \}/)
  assert.match(html, /@page t1 /)
  assert.ok(html.includes('Hola &lt;b&gt;'))
  assert.ok(html.includes(maquetar(p, F48)[1].texto))
  assert.match(aHtml([p], { columnas: 32, paginaCodigos: 'cp850' }), /size: 58mm/)
})
