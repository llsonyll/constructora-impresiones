// npm test (node --test). Precio de una línea cambiado solo para esa venta.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listPrice, parsePrice, setLinePrice } from './linePrice.ts'

const lija = { key: 'a', product_id: 'lija', description: 'LIJA DE FIERRO N°100', qty: 2, unit_price: 2 }

test('parsePrice acepta coma, punto y «S/»', () => {
  assert.equal(parsePrice('2.50'), 2.5)
  assert.equal(parsePrice('2,5'), 2.5)
  assert.equal(parsePrice('S/ 2.50'), 2.5)
  assert.equal(parsePrice(' 3 '), 3)
  assert.equal(parsePrice('0'), 0)
  assert.equal(parsePrice('2.555'), 2.56)
  assert.equal(parsePrice(''), null)
  assert.equal(parsePrice('-1'), null)
  assert.equal(parsePrice('abc'), null)
  assert.equal(parsePrice('2.5.0'), null)
})

test('setLinePrice cambia solo esa línea y el total sale con el precio nuevo', () => {
  const otra = { key: 'b', product_id: 'clavo', description: 'CLAVO 2"', qty: 1, unit_price: 0.5 }
  const out = setLinePrice([lija, otra], 'a', 2.5)
  assert.equal(out[0].unit_price, 2.5)
  assert.equal(out[0].qty, 2)
  assert.equal(out[1], otra)
  assert.equal(round(out[0].qty * out[0].unit_price), 5)
})

test('setLinePrice junta con otra línea del mismo producto y precio', () => {
  const lija250 = { key: 'b', product_id: 'lija', description: 'LIJA DE FIERRO N°100', qty: 1, unit_price: 2.5 }
  const out = setLinePrice([lija, lija250], 'a', 2.5)
  assert.equal(out.length, 1)
  assert.equal(out[0].key, 'b')
  assert.equal(out[0].qty, 3)
})

test('setLinePrice no junta presentaciones distintas ni ítems libres', () => {
  const docena = { ...lija, key: 'b', qty: 1, unit_price: 2.5, factor: 12 }
  assert.equal(setLinePrice([lija, docena], 'a', 2.5).length, 2)
  const libre1 = { key: 'c', product_id: null, description: 'Anillado', qty: 1, unit_price: 3 }
  const libre2 = { key: 'd', product_id: null, description: 'Espiralado', qty: 1, unit_price: 4 }
  assert.equal(setLinePrice([libre1, libre2], 'c', 4).length, 2)
})

test('setLinePrice no toca lo devuelto ni acepta precios inválidos', () => {
  const devuelto = { ...lija, key: 'r', qty: -1, returns_item_id: 7 }
  assert.deepEqual(setLinePrice([devuelto], 'r', 5), [devuelto])
  assert.deepEqual(setLinePrice([lija], 'a', -1), [lija])
  assert.deepEqual(setLinePrice([lija], 'a', Number.NaN), [lija])
  assert.deepEqual(setLinePrice([lija], 'zz', 3), [lija])
})

test('listPrice: unidad base o presentación', () => {
  const p = { price: 0.2, presentations: [{ name: 'Docena', qty: 12, price: 2 }] }
  assert.equal(listPrice(p), 0.2)
  assert.equal(listPrice(p, 12), 2)
  assert.equal(listPrice(p, 100), null)
  assert.equal(listPrice(undefined), null)
})

const round = (n: number) => Math.round(n * 100) / 100
