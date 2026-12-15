// npm test (node --test). Resúmenes para WhatsApp: la tarjeta (imagen) y el texto salen de los mismos datos.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { money } from '../../lib/format.ts'
import { COLOR, type DatosCierre, type DatosReporte, resultadoCierre, tarjetaCierre, tarjetaReporte, textoCierre, textoReporte } from './tarjeta.ts'

const reporte: DatosReporte = {
  negocio: 'La Constructora', periodo: 'Este mes · 1–15 dic 2026', filtros: null,
  total: 1000, ventas: 40, ticketPromedio: 25, anuladas: 2, totalAnuladas: 30,
  comparacion: { variacion: 0.08, contra: '1–15 nov' },
  porCaja: [
    { caja: 'Ferretería', emoji: '🔧', color: COLOR.ferreteria, total: 750 },
    { caja: 'Copias y librería', emoji: '🖨️', color: COLOR.copias, total: 250 },
  ],
  porMedio: [['Efectivo', 600], ['Yape', 400]],
  porDia: [
    { dia: '14 dic', partes: [{ valor: 400, color: COLOR.ferreteria }, { valor: 100, color: COLOR.copias }] },
    { dia: '15 dic', partes: [{ valor: 350, color: COLOR.ferreteria }, { valor: 150, color: COLOR.copias }] },
  ],
  leyendaDia: [{ texto: 'Ferretería', color: COLOR.ferreteria }, { texto: 'Copias y librería', color: COLOR.copias }],
  productos: Array.from({ length: 8 }, (_, i) => ({ nombre: `Producto ${i + 1}`, cantidad: 10 - i, total: 100 - i })),
  margen: null,
  generado: '15/12/2026 18:40',
}

test('tarjeta del reporte: total, comparación y bloques', () => {
  const t = tarjetaReporte(reporte)
  assert.equal(t.destacado.valor, money(1000))
  assert.deepEqual(t.destacado.insignia, { texto: '↑ 8% vs 1–15 nov', tono: 'bien' })
  assert.deepEqual(t.secciones.map(s => s.tipo), ['cifras', 'barras', 'barras', 'columnas', 'lista'])
  const caja = t.secciones[1]
  assert.ok(caja.tipo === 'barras')
  assert.equal(caja.barras[0].etiqueta, 'Ferretería · 75%')
  assert.equal(caja.barras[0].fraccion, 0.75)
  const top = t.secciones[4]
  assert.ok(top.tipo === 'lista')
  assert.equal(top.filas.length, 5)        // solo los 5 más vendidos
  assert.equal(top.filas[0].etiqueta, '1. Producto 1')
  const cifras = t.secciones[0]
  assert.ok(cifras.tipo === 'cifras')
  assert.deepEqual(cifras.cifras.map(c => c.etiqueta), ['Ventas', 'Ticket promedio', 'Anuladas'])
})

test('tarjeta del reporte: una caja, un día, sin comparación, con margen', () => {
  const t = tarjetaReporte({ ...reporte, porCaja: null, porDia: reporte.porDia.slice(0, 1), comparacion: null,
                             margen: { monto: 210, cobertura: 0.8 } })
  assert.equal(t.destacado.insignia, null)
  assert.deepEqual(t.secciones.map(s => s.tipo), ['cifras', 'barras', 'lista', 'nota'])
  const cifras = t.secciones[0]
  assert.ok(cifras.tipo === 'cifras')
  assert.deepEqual(cifras.cifras[2], { etiqueta: 'Margen estimado', valor: money(210), nota: 'sobre 80% de las ventas' })
})

test('tarjeta del reporte: baja frente al período anterior', () => {
  const t = tarjetaReporte({ ...reporte, comparacion: { variacion: -0.2, contra: 'lun 14 dic' } })
  assert.deepEqual(t.destacado.insignia, { texto: '↓ 20% vs lun 14 dic', tono: 'mal' })
})

test('texto del reporte para WhatsApp', () => {
  const s = textoReporte(reporte)
  assert.ok(s.startsWith('*La Constructora · Reporte de ventas*\nEste mes · 1–15 dic 2026\n'))
  assert.ok(s.includes(`💰 *Total: ${money(1000)}* (↑ 8% vs 1–15 nov)`))
  assert.ok(s.includes(`🔧 Ferretería: ${money(750)} (75%)`))
  assert.ok(s.includes(`Yape: ${money(400)} (40%)`))
  assert.ok(s.includes('❌ 2 anuladas'))
  assert.ok(s.includes(`5. Producto 5 × 6 · ${money(96)}`))
  assert.ok(!s.includes('Producto 6'))
  assert.ok(!s.includes('Margen'))          // el margen solo si se pide
  assert.ok(s.endsWith('_Generado el 15/12/2026 18:40_'))
  assert.ok(!s.includes('\n\n\n'))
})

const cierre: DatosCierre = {
  negocio: 'La Constructora', caja: 'Ferretería', emoji: '🔧', color: COLOR.ferreteria, turno: 'Mañana',
  dia: 'lun 14 dic 2026', cerro: 'Rosa', hora: '13:58', ventas: 42, totalVentas: 1200,
  porMedio: [['Efectivo', 800], ['Yape', 400]], efectivo: 800, gastos: 20, esperado: 780, contado: 768, diferencia: -12,
  nota: 'Faltó vuelto', generado: '14/12/2026 14:00',
}

test('resultado del cierre', () => {
  assert.deepEqual(resultadoCierre(0.001), { texto: 'Cuadra ✓', tono: 'bien' })
  assert.deepEqual(resultadoCierre(-12), { texto: `Falta ${money(12)}`, tono: 'mal' })
  assert.deepEqual(resultadoCierre(3.5), { texto: `Sobra ${money(3.5)}`, tono: 'aviso' })
})

test('tarjeta y texto del cierre de caja', () => {
  const t = tarjetaCierre(cierre)
  assert.equal(t.color, COLOR.ferreteria)
  assert.equal(t.periodo, 'Ferretería · Turno mañana · lun 14 dic 2026')
  assert.deepEqual(t.destacado, { etiqueta: 'Resultado', valor: `Falta ${money(12)}`, tono: 'mal' })
  assert.deepEqual(t.secciones.map(s => s.tipo), ['cifras', 'barras', 'lista', 'nota'])
  const s = textoCierre(cierre)
  assert.ok(s.includes(`⚠️ *FALTA ${money(12).toUpperCase()}*`))
  assert.ok(s.includes(`🧾 42 ventas: *${money(1200)}*`))
  assert.ok(s.includes(`💵 Efectivo contado: *${money(768)}*`))
  assert.ok(s.includes('📝 Faltó vuelto'))
  assert.ok(textoCierre({ ...cierre, diferencia: 0, nota: null }).includes('✅ *CUADRA*'))
})
