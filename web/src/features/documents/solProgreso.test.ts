import { test } from 'node:test'
import assert from 'node:assert/strict'
import { actual, agregarItems, completo, copiado, copiar, leer, marcar, quitarItems, primerPendiente, vacio, type Paso } from './solProgreso.ts'

const paso = (item: number, campo: Paso['campo']): Paso => ({ item, campo })

test('«Copiar siguiente» recorre cantidad, descripción y valor de cada ítem, en orden', () => {
  let p = vacio(2)
  const vistos: Paso[] = []
  while (actual(p)) { const s = actual(p)!; vistos.push(s); p = copiar(p, s) }
  assert.deepEqual(vistos, [paso(0, 'cant'), paso(0, 'desc'), paso(0, 'valor'), paso(1, 'cant'), paso(1, 'desc'), paso(1, 'valor')])
  assert.ok(completo(p))
  assert.deepEqual(p.hechos, [0, 1])
})

test('copiar el valor unitario da el ítem por registrado; la cantidad o la descripción, no', () => {
  let p = copiar(vacio(3), paso(1, 'cant'))
  p = copiar(p, paso(1, 'desc'))
  assert.deepEqual(p.hechos, [])
  assert.deepEqual(actual(p), paso(1, 'valor'))
  p = copiar(p, paso(1, 'valor'))
  assert.deepEqual(p.hechos, [1])
  assert.ok(copiado(p, paso(1, 'desc')))
  // Sigue con el próximo pendiente después del registrado (y da la vuelta al terminar la lista).
  assert.deepEqual(actual(p), paso(2, 'cant'))
  p = copiar(p, paso(2, 'valor'))
  assert.deepEqual(actual(p), paso(0, 'cant'))
  assert.equal(completo(p), false)
})

test('copiar un dato con su botón mueve el cursor a ese ítem', () => {
  const p = copiar(vacio(4), paso(3, 'cant'))
  assert.deepEqual(actual(p), paso(3, 'desc'))
})

test('marcar a mano: registrado salta al siguiente; pendiente vuelve a empezar ese ítem', () => {
  let p = marcar(vacio(3), 0, true)
  assert.deepEqual(actual(p), paso(1, 'cant'))
  p = copiar(p, paso(1, 'cant'))
  p = marcar(p, 0, false)
  assert.deepEqual(p.hechos, [])
  assert.deepEqual(actual(p), paso(0, 'cant'))
  p = copiar(copiar(p, paso(0, 'cant')), paso(0, 'valor'))
  p = marcar(p, 0, false)
  assert.equal(copiado(p, paso(0, 'cant')), false, 'al devolverlo a pendiente se olvidan sus datos copiados')
  assert.ok(copiado(p, paso(1, 'cant')))
})

test('con todos registrados no hay siguiente', () => {
  let p = vacio(2)
  p = marcar(marcar(p, 0, true), 1, true)
  assert.ok(completo(p))
  assert.equal(actual(p), null)
  assert.equal(primerPendiente(p.hechos, 2), null)
  assert.equal(actual(vacio(0)), null)
  assert.equal(completo(vacio(0)), false)
})

test('leer: recupera el avance guardado y descarta el de otra venta o el dañado', () => {
  const p = copiar(copiar(vacio(3), paso(0, 'valor')), paso(1, 'cant'))
  assert.deepEqual(leer(JSON.stringify(p), 3), p)
  assert.deepEqual(leer(JSON.stringify(p), 4), vacio(4), 'la venta cambió de ítems')
  assert.deepEqual(leer('{no es json', 3), vacio(3))
  assert.deepEqual(leer(null, 3), vacio(3))
  const raro = leer(JSON.stringify({ n: 2, hechos: [1, 1, 7, -1], copiados: ['1:valor', '9:cant', 'x'], cursor: { item: 5, campo: 'cant' } }), 2)
  assert.deepEqual(raro, { n: 2, hechos: [1], copiados: ['1:valor'], cursor: null })
  assert.deepEqual(actual(raro), paso(0, 'cant'))
})

test('incluir otra venta agrega ítems pendientes sin perder el avance', () => {
  const p = agregarItems(copiar(copiar(vacio(2), paso(0, 'valor')), paso(1, 'valor')), 2)
  assert.equal(completo(p), false)
  assert.deepEqual(p.hechos, [0, 1])
  assert.deepEqual(actual(p), paso(2, 'cant'))
  // A medio ítem, sigue donde estaba.
  assert.deepEqual(actual(agregarItems(copiar(vacio(2), paso(0, 'cant')), 1)), paso(0, 'desc'))
})

test('quitar una venta saca sus ítems y corre los que siguen', () => {
  let p = vacio(5)
  for (const i of [0, 1, 3]) p = copiar(p, paso(i, 'valor'))
  p = copiar(p, paso(4, 'cant'))
  const q = quitarItems(p, 1, 2)
  assert.equal(q.n, 3)
  assert.deepEqual(q.hechos, [0, 1])
  assert.deepEqual(q.copiados, ['0:valor', '1:valor', '2:cant'])
  assert.deepEqual(actual(q), paso(2, 'desc'))
  assert.deepEqual(actual(quitarItems(p, 3, 2)), paso(2, 'cant'))
})
