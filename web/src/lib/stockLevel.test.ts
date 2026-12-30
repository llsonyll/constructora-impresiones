import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stockLevel } from './stockLevel.ts'

test('nivel del stock: agotado, bajo o normal', () => {
  assert.equal(stockLevel({ stock: -2, min_stock: 0 }), 'agotado')
  assert.equal(stockLevel({ stock: 0, min_stock: 5 }), 'agotado')
  assert.equal(stockLevel({ stock: 5, min_stock: 5 }), 'bajo')
  assert.equal(stockLevel({ stock: 6, min_stock: 5 }), 'normal')
  assert.equal(stockLevel({ stock: 1, min_stock: 0 }), 'normal')
})
