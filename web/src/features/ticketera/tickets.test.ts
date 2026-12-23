// npm test (node --test). Documentos de la ticketera, revisados con el emulador ESC/POS.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aEscPos } from './escpos.ts'
import { emular } from './emulador.ts'
import { NOTE_DISCLAIMER, copias, fechaDia, fechaHora, ticketCierre, ticketComprobante, ticketDocumento, ticketPrueba, ticketVenta, type Negocio, type VentaTicket } from './tickets.ts'
import type { Pagina } from './bloques.ts'

const biz: Negocio = { name: 'La Constructora', ruc: '10123456789', address: 'Av. de la Cultura 123, Cusco', phone: '984000000', footer: '¡Gracias por su compra!' }
const venta: VentaTicket = {
  numero: 1234, fecha: '2026-12-13T15:32:00Z', caja: 'Ferretería', pago: 'Efectivo', cajero: 'Rosa',
  items: [
    { description: 'CODO PVC 1/2 PAVCO', qty: 2, unit_price: 1.5 },
    { description: 'TIRAFON DE 8x1 PULGADA · Docena', qty: 1, unit_price: 3 },
  ],
  total: 6,
}
const imprimir = (p: Pagina, columnas = 48) => emular(aEscPos([p], { columnas, paginaCodigos: 'cp850', cortar: true }))[0].lineas.map(l => l.texto)

test('fechas en hora de Lima', () => {
  assert.equal(fechaHora('2026-12-13T15:32:00Z'), '13/12/2026 10:32')
  assert.equal(fechaDia('2026-12-05'), '05/12/2026')
})

test('ticket de venta: número, líneas con importe, total y leyenda', () => {
  const l = imprimir(ticketVenta(venta, biz))
  assert.equal(l[0], 'La Constructora')
  assert.ok(l.some(x => /^TICKET DE VENTA +#1234$/.test(x)))
  assert.ok(l.some(x => /^13\/12\/2026 10:32 +Ferretería$/.test(x)))
  assert.ok(l.some(x => /^CODO PVC 1\/2 PAVCO +3\.00$/.test(x)))
  assert.ok(l.includes('  2 x 1.50'))
  assert.ok(!l.includes('  1 x 3.00'))           // cantidad 1: sin detalle
  assert.ok(l.some(x => /^TOTAL +S\/ 6\.00$/.test(x)))
  assert.ok(l.includes('Pago: Efectivo'))
  assert.ok(l.join(' ').replace(/ +/g, ' ').includes(NOTE_DISCLAIMER))
  assert.ok(l.every(x => x.length <= 48))
})

test('ticket de venta sin sincronizar, en 58 mm', () => {
  const l = imprimir(ticketVenta({ ...venta, numero: null }, biz), 32)
  assert.ok(l.some(x => /^TICKET DE VENTA +por sincronizar$/.test(x)))
  assert.ok(l.every(x => x.length <= 32))
})

test('cambio y devolución', () => {
  const cambio = ticketVenta({ ...venta, items: [{ description: 'CODO PVC · devuelto de venta #1200', qty: -1, unit_price: 1.5 }, { description: 'CODO HIDRO', qty: 1, unit_price: 2 }], total: 0.5 }, biz)
  const l = imprimir(cambio)
  assert.ok(l.some(x => x.startsWith('CAMBIO')))
  assert.ok(l.some(x => /-1\.50$/.test(x)))
  assert.ok(l.some(x => /^DIFERENCIA +S\/ 0\.50$/.test(x)))
  const dev = imprimir(ticketVenta({ ...venta, items: [{ description: 'CODO', qty: -2, unit_price: 1.5 }], total: -3 }, biz))
  assert.ok(dev.some(x => /^DEVUELTO +S\/ 3\.00$/.test(x)))
})

test('cotización con IGV; nota de venta sin IGV y con la leyenda', () => {
  const base = { numero: 'COT-000012', fecha: '2026-12-13T15:32:00Z', cliente: 'Juan Pérez', documento: '20123456789',
                 items: [{ description: 'CEMENTO SOL', qty: 10, unit: 'bls', unit_price: 29.5 }], total: 295 }
  const cot = imprimir(ticketDocumento({ ...base, tipo: 'cotizacion', validaHasta: '2026-12-20' }, biz))
  assert.ok(cot.some(x => /^COTIZACIÓN +COT-000012$/.test(x)))
  assert.ok(cot.includes('Válida hasta: 20/12/2026'))
  assert.ok(cot.includes('RUC: 20123456789'))
  assert.ok(cot.includes('  10 bls x 29.50'))
  assert.ok(cot.some(x => /^Op\. gravada +250\.00$/.test(x)))
  assert.ok(cot.some(x => /^IGV \(18%\) +45\.00$/.test(x)))
  assert.ok(!cot.join(' ').includes('No válido'))
  const nota = imprimir(ticketDocumento({ ...base, numero: 'NV-000003', tipo: 'nota_venta', pago: 'Yape', venta: 1234 }, biz))
  assert.ok(nota.some(x => /^NOTA DE VENTA +NV-000003$/.test(x)))
  assert.ok(nota.includes('Pago: Yape · venta #1234'))
  assert.ok(!nota.some(x => x.startsWith('IGV')))
  assert.ok(nota.join(' ').replace(/ +/g, ' ').includes(NOTE_DISCLAIMER))
})

test('documento anulado lo dice arriba', () => {
  const l = imprimir(ticketDocumento({ tipo: 'nota_venta', numero: 'NV-1', fecha: '2026-12-13T15:32:00Z', items: [], total: 0, anulado: true }, biz))
  assert.ok(l.includes('*** ANULADO ***'))
})

test('cierre de caja: medios de pago, esperado y diferencia', () => {
  const l = imprimir(ticketCierre({
    caja: 'Copias y librería', dia: '2026-12-13', turno: 'Mañana', cerro: 'Rosa', cerradoEn: '2026-12-13T19:01:00Z',
    ventas: 12, totalVentas: 180.5, porMedio: [['Efectivo', 150.5], ['Yape', 30]], gastos: 10, esperado: 140.5, contado: 138.5, diferencia: -2,
  }, biz))
  assert.ok(l.some(x => /^Turno +Mañana$/.test(x)))
  assert.ok(l.some(x => /^Cerró +Rosa · 14:01$/.test(x)))
  assert.ok(l.some(x => /^Ventas \(12\) +180\.50$/.test(x)))
  assert.ok(l.some(x => /^ {2}Yape +30\.00$/.test(x)))
  assert.ok(l.some(x => /^FALTA +S\/ 2\.00$/.test(x)))
})

test('ticket de prueba: acentos y regla del ancho configurado', () => {
  for (const columnas of [48, 42, 32]) {
    const l = imprimir(ticketPrueba({ columnas, paginaCodigos: 'cp850', modo: 'com', cortar: false }, biz, '2026-12-13T15:32:00Z'), columnas)
    assert.ok(l.includes('Acentos: áéíóú ÁÉÍÓÚ ñÑ ¿¡ ü °'))
    assert.ok(l.some(x => x.length === columnas && /^1234567890/.test(x)))
  }
})

test('copias', () => {
  const p: Pagina = [{ tipo: 'linea' }]
  assert.equal(copias([p], 2).length, 2)
  assert.equal(copias([p], 0).length, 1)
})

test('boleta de SOL impresa desde su XML: serie, cliente, IGV, valor resumen y sin la leyenda de «no válido»', () => {
  const l = imprimir(ticketComprobante({
    tipo: 'boleta', serie: 'EB01', numero: 125, ruc: '20000000001', fecha: '2026-12-13', hora: '10:32:00',
    cliente: 'CLIENTE DE PRUEBA', tipoDoc: '1', documento: '12345678', venta: 1234,
    items: [{ description: 'CEMENTO SOL 42.5 KG', qty: 2, unit_price: 32.5 }],
    opGravada: 55.08, igv: 9.92, total: 65, valorResumen: 'q1w2e3r4t5y6u7i8o9p0=',
  }, { ...biz, ruc: null }))
  assert.ok(l.includes('RUC 20000000001'))
  assert.ok(l.includes('BOLETA DE VENTA ELECTRÓNICA'))
  assert.ok(l.includes('EB01-125'))
  assert.ok(l.includes('Fecha de emisión: 13/12/2026 10:32'))
  assert.ok(l.includes('DNI: 12345678'))
  assert.ok(l.some(x => /^IGV +9\.92$/.test(x)))
  assert.ok(l.some(x => /^TOTAL +S\/ 65\.00$/.test(x)))
  assert.ok(l.some(x => x.includes('q1w2e3r4t5y6u7i8o9p0=')))
  assert.ok(!l.some(x => x.includes('No válido')))
})

test('boleta de SOL por varias ventas: las nombra todas', () => {
  const c = {
    tipo: 'boleta' as const, serie: 'EB01', numero: 126, ruc: '20000000001', fecha: '2026-12-23',
    items: [{ description: 'CLAVO 2"', qty: 1, unit_price: 5 }], total: 5,
  }
  assert.ok(imprimir(ticketComprobante({ ...c, venta: [1234, 1240] }, biz)).includes('Ventas #1234 y #1240'))
  assert.ok(imprimir(ticketComprobante({ ...c, venta: [1234] }, biz)).includes('Venta #1234'))
})
