import { test } from 'node:test'
import assert from 'node:assert/strict'
import { etiquetaVentas, juntarVentas, ventasParaIncluir } from './variasVentas.ts'

const venta = (n: number, total: number, extra: object = {}) => ({
  id: `v${n}`, number: n as number | null, total, sold_at: `2026-12-23T1${n}:00:00Z`, status: 'completada' as 'completada' | 'anulada',
  items: [{ qty: 1, nombre: `p${n}` }] as { qty: number; nombre: string; returned_qty?: number; returns_item_id?: number | null }[], ...extra,
})

test('juntar: ítems en orden y total sin ruido de decimales; sin otras, la misma venta', () => {
  const a = venta(1, 0.1), b = venta(2, 0.2), c = venta(3, 10.05)
  const j = juntarVentas(a, [b, c])
  assert.equal(j.total, 10.35)
  assert.deepEqual(j.items.map(i => i.nombre), ['p1', 'p2', 'p3'])
  assert.equal(j.id, 'v1')
  assert.equal(a.items.length, 1)
  assert.equal(juntarVentas(a, []), a)
})

test('se ofrecen solo ventas vigentes, sincronizadas, sin comprobante, cambio ni devolución', () => {
  const lista = [
    venta(1, 10), venta(2, 10), venta(3, 10, { receipt: { id: 'x' } }), venta(4, 10, { status: 'anulada' }),
    venta(5, 10, { pending: true, number: null }), venta(6, 10, { returns_sale_id: 'v2' }),
    venta(7, 10, { items: [{ qty: 2, nombre: 'p', returned_qty: 1 }] }), venta(8, 10), venta(9, 10),
  ]
  assert.deepEqual(ventasParaIncluir(lista, lista[0], ['v8']).map(v => v.id), ['v9', 'v2'])
})

test('etiqueta de las ventas', () => {
  assert.equal(etiquetaVentas([12]), 'venta #12')
  assert.equal(etiquetaVentas([12, 15]), 'ventas #12 y #15')
  assert.equal(etiquetaVentas([12, 15, 18]), 'ventas #12, #15 y #18')
})
