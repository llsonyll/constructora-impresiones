// npm test (node --test). Cálculos del reporte de ventas (pantalla Reportes y su resumen para WhatsApp).
process.env.TZ = 'America/Lima'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { money } from '../../lib/format.ts'
import type { DaySale, SaleLine } from './api.ts'
import {
  cortarALaHora, etiquetaRango, filtrarVentas, flechaVariacion, frasePeriodoAnterior, periodoAnterior, resumirVentas, titularReporte, variacion,
} from './reporte.ts'

const linea = (o: Partial<SaleLine> = {}): SaleLine =>
  ({ description: 'Clavo 2"', qty: 1, unit_price: 10, subtotal: 10, category: 'Clavos', product_id: 'p1', unit_cost: null, ...o })
let n = 0
const venta = (o: Partial<DaySale> = {}): DaySale => ({
  id: `v${++n}`, number: n, cashier_id: 'rosa', caja: 'ferreteria', shift: 'manana', payment_method: 'efectivo', total: 10,
  status: 'completada', sold_at: '2026-12-14T15:00:00Z', customer_name: null, note: null, items: [linea()], ...o,
})

test('período anterior: mes en curso contra los mismos días del mes pasado', () => {
  assert.deepEqual(periodoAnterior('2026-12-01', '2026-12-15'), { from: '2026-11-01', to: '2026-11-15' })
  // Mes completo contra mes completo, aunque tenga menos días.
  assert.deepEqual(periodoAnterior('2026-03-01', '2026-03-31'), { from: '2026-02-01', to: '2026-02-28' })
  // 1–30 de marzo: febrero no llega al 30, se corta en su último día.
  assert.deepEqual(periodoAnterior('2026-03-01', '2026-03-30'), { from: '2026-02-01', to: '2026-02-28' })
  // Enero contra diciembre del año anterior.
  assert.deepEqual(periodoAnterior('2026-01-01', '2026-01-10'), { from: '2025-12-01', to: '2025-12-10' })
})

test('período anterior: los mismos días justo antes', () => {
  assert.deepEqual(periodoAnterior('2026-12-14', '2026-12-14'), { from: '2026-12-13', to: '2026-12-13' })
  assert.deepEqual(periodoAnterior('2026-12-09', '2026-12-15'), { from: '2026-12-02', to: '2026-12-08' })
  assert.deepEqual(periodoAnterior('2026-11-28', '2026-12-04'), { from: '2026-11-21', to: '2026-11-27' })
})

test('etiquetas de rango', () => {
  assert.equal(etiquetaRango('2026-12-14', '2026-12-14'), 'lun 14 dic 2026')
  assert.equal(etiquetaRango('2026-12-01', '2026-12-15'), '1–15 dic 2026')
  assert.equal(etiquetaRango('2026-12-01', '2026-12-15', { anio: false }), '1–15 dic')
  assert.equal(etiquetaRango('2026-11-28', '2026-12-04'), '28 nov – 4 dic 2026')
  assert.equal(etiquetaRango('2025-12-28', '2026-01-04'), '28 dic 2025 – 4 ene 2026')
  assert.equal(etiquetaRango('2026-09-01', '2026-09-30', { anio: false }), '1–30 set')
})

test('variación frente al período anterior', () => {
  assert.equal(variacion(108, 100)?.toFixed(2), '0.08')
  assert.equal(variacion(50, 0), null)
  assert.equal(flechaVariacion(0.08), '↑ 8%')
  assert.equal(flechaVariacion(-0.125), '↓ 13%')
  assert.equal(flechaVariacion(0.001), '= 0%')
})

test('resumen: anuladas aparte, por caja, medio, día y productos', () => {
  const ventas = [
    venta({ total: 30, items: [linea({ qty: 3, subtotal: 30, unit_cost: 6 })] }),
    venta({ caja: 'copias', payment_method: 'yape', total: 5, sold_at: '2026-12-15T14:00:00Z',
            items: [linea({ description: 'Fotocopia', product_id: 'p2', category: 'Fotocopias', qty: 50, subtotal: 5 })] }),
    venta({ status: 'anulada', total: 99, items: [linea({ subtotal: 99 })] }),
  ]
  const r = resumirVentas(ventas)
  assert.equal(r.total, 35)
  assert.equal(r.ventas, 2)
  assert.equal(r.anuladas, 1)
  assert.equal(r.totalAnuladas, 99)
  assert.equal(r.ticketPromedio, 17.5)
  assert.deepEqual(r.porCaja, { ferreteria: 30, copias: 5 })
  assert.deepEqual(r.porMedio, [['efectivo', 30], ['yape', 5]])
  assert.deepEqual(r.porDia.map(([d]) => d), ['2026-12-15', '2026-12-14'])
  assert.deepEqual(r.productos.map(p => [p.name, p.qty, p.total]), [['Clavo 2"', 3, 30], ['Fotocopia', 50, 5]])
  // Margen solo con la línea que tiene costo: 30 − 3 × 6.
  assert.equal(r.margen, 12)
  assert.equal(Math.round(r.coberturaCosto * 100), 86)
  // Filtro de categoría: solo cambia la lista de productos.
  assert.deepEqual(resumirVentas(ventas, 'Fotocopias').productos.map(p => p.name), ['Fotocopia'])
  assert.equal(resumirVentas(ventas, 'Fotocopias').total, 35)
})

test('resumen sin costos: margen null', () => {
  assert.equal(resumirVentas([venta()]).margen, null)
  assert.equal(resumirVentas([]).ticketPromedio, 0)
})

test('filtros de la pantalla', () => {
  const ventas = [venta(), venta({ caja: 'copias', shift: 'tarde', cashier_id: 'luis', payment_method: 'plin' })]
  assert.equal(filtrarVentas(ventas, {}).length, 2)
  assert.equal(filtrarVentas(ventas, { caja: 'copias' }).length, 1)
  assert.equal(filtrarVentas(ventas, { shift: 'manana', cashier: 'luis' }).length, 0)
  assert.equal(filtrarVentas(ventas, { method: 'plin' })[0].cashier_id, 'luis')
})

test('cortar el último día a la hora actual (hora de Lima)', () => {
  const ventas = [
    venta({ sold_at: '2026-12-14T14:00:00Z' }),   // 09:00 en Lima
    venta({ sold_at: '2026-12-14T20:00:00Z' }),   // 15:00
    venta({ sold_at: '2026-12-13T22:00:00Z' }),   // otro día: no se toca
  ]
  const ahora = new Date('2026-12-15T15:30:00Z')   // 10:30 en Lima
  assert.deepEqual(cortarALaHora(ventas, '2026-12-14', ahora).map(v => v.sold_at), ['2026-12-14T14:00:00Z', '2026-12-13T22:00:00Z'])
})

test('frase del período anterior', () => {
  const hoy = '2026-12-15'
  assert.equal(frasePeriodoAnterior('2026-12-15', '2026-12-15', hoy), 'ayer')
  assert.equal(frasePeriodoAnterior('2026-12-15', '2026-12-15', hoy, { cortado: true }), 'ayer hasta la misma hora')
  assert.equal(frasePeriodoAnterior('2026-12-14', '2026-12-14', hoy), 'anteayer')
  assert.equal(frasePeriodoAnterior('2026-12-10', '2026-12-10', hoy), 'el mié 9 dic')
  assert.equal(frasePeriodoAnterior('2026-12-01', '2026-12-15', hoy), 'en los mismos días de noviembre')
  assert.equal(frasePeriodoAnterior('2026-11-01', '2026-11-30', hoy), 'en octubre')
  assert.equal(frasePeriodoAnterior('2026-12-09', '2026-12-15', hoy), 'en los 7 días anteriores')
})

test('titular del reporte', () => {
  const hoy = '2026-12-15'
  const r = resumirVentas([
    venta({ total: 400, sold_at: '2026-12-12T15:00:00Z' }),
    venta({ total: 100, caja: 'copias', sold_at: '2026-12-12T16:00:00Z' }),
    venta({ total: 250, sold_at: '2026-12-14T15:00:00Z' }),
  ])
  assert.equal(titularReporte(r, { from: '2026-12-01', to: hoy, today: hoy, atajo: 'mes', variacion: 0.08, cortado: true }),
    `En lo que va del mes se vendió un total de ${money(750)} en 3 ventas, 8% más que en los mismos días de noviembre hasta la misma hora.`
    + ` El mejor día fue el sáb 12 dic, con ${money(500)}.`)
  assert.equal(titularReporte(r, { from: '2026-12-03', to: '2026-12-14', today: hoy, variacion: -0.25 }),
    `Del 3 dic al 14 dic se vendió un total de ${money(750)} en 3 ventas, 25% menos que en los 12 días anteriores.`
    + ` El mejor día fue el sáb 12 dic, con ${money(500)}.`)
  const uno = resumirVentas([venta({ total: 10, sold_at: '2026-12-15T15:00:00Z' })])
  assert.equal(titularReporte(uno, { from: hoy, to: hoy, today: hoy, atajo: 'hoy', variacion: 0.001 }),
    `Hoy se vendió un total de ${money(10)} en 1 venta, lo mismo que ayer.`)
  assert.equal(titularReporte(uno, { from: hoy, to: hoy, today: hoy, atajo: 'hoy', variacion: null }),
    `Hoy se vendió un total de ${money(10)} en 1 venta.`)
  assert.equal(titularReporte(resumirVentas([]), { from: hoy, to: hoy, today: hoy, atajo: 'hoy', variacion: null }), 'Hoy todavía no hay ventas.')
  assert.equal(titularReporte(resumirVentas([]), { from: '2026-11-01', to: '2026-11-30', today: hoy, atajo: 'mes-1', variacion: null }),
    'En noviembre no hubo ventas.')
})
