import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  candidatas, clienteDe, compararItems, decidir, etiquetaComparacion, palabras, similitud,
  type ComprobanteSol, type VentaCandidata,
} from './coincidencias.ts'

const item = (descripcion: string, cantidad: number, precioUnitario: number) => ({ descripcion, cantidad, precioUnitario, importe: 0 })
const comp = (lineas: ComprobanteSol['lineas'], total: number, fecha = '2026-12-13'): ComprobanteSol => ({
  tipo: 'boleta', serie: 'EB01', numero: 125, fecha, hora: '10:32:00', moneda: 'PEN', rucEmisor: '20000000001', emisor: null,
  cliente: { tipoDoc: '1', numDoc: '12345678', nombre: 'CLIENTE DE PRUEBA' }, lineas, opGravada: null, igv: null, total, valorResumen: null,
})
let n = 0
const venta = (items: [string, number, number][], extra: Partial<VentaCandidata> = {}): VentaCandidata => {
  n++
  const its = items.map(([description, qty, unit_price]) => ({ description, qty, unit_price }))
  return {
    id: `v${n}`, number: 100 + n, status: 'completada', sold_at: '2026-12-13T15:00:00.000Z', receipt: null,
    total: Math.round(its.reduce((s, i) => s + i.qty * i.unit_price, 0) * 100) / 100, items: its, ...extra,
  }
}

test('palabras y parecido', () => {
  assert.deepEqual(palabras('Caldo de Cordero'), ['caldo', 'cordero'])
  assert.deepEqual(palabras('TUBO PVC ½" PARA AGUA'), ['tubo', 'pvc', 'agua'])
  assert.deepEqual(palabras('Pegamento  Ñandú—x 1/4'), ['pegamento', 'nandu', '1', '4'])
  assert.equal(similitud('CALDO CORDERO', 'Caldo de cordero'), 1)
  assert.equal(similitud('CALDO DE MALAYA', 'Caldo de cordero'), 0.5)          // no pasa de 0.5: no empareja
  assert.equal(similitud('CEMENTO SOL', 'Cemento Sol 42.5 kg bolsa'), 0.6)     // abreviado en SOL
  assert.equal(similitud('CONSUMO', 'Cemento Sol'), 0)
  assert.equal(similitud('', 'algo'), 0)
})

test('comparar ítems: mismos, otro producto, abreviado, «CONSUMO», otra cantidad', () => {
  const v = [{ description: 'Caldo de cordero', qty: 1, unit_price: 12 }]
  assert.deepEqual(compararItems(v, [item('CALDO DE MALAYA', 1, 12)]), { exacto: false, coinciden: 0, lineas: 1, puntaje: 0 })
  assert.equal(etiquetaComparacion(compararItems(v, [item('CALDO DE MALAYA', 1, 12)])), 'ítems distintos')
  assert.deepEqual(compararItems(v, [item('CALDO CORDERO', 1, 12)]), { exacto: true, coinciden: 1, lineas: 1, puntaje: 1 })

  const cemento = [{ description: 'Cemento Sol 42.5 kg bolsa', qty: 2, unit_price: 32.5 }]
  const abreviado = compararItems(cemento, [item('CEMENTO SOL', 2, 32.5)])
  assert.equal(abreviado.exacto, false)
  assert.equal(etiquetaComparacion(abreviado), 'ítems parecidos')
  assert.equal(etiquetaComparacion(compararItems(cemento, [item('CONSUMO', 2, 32.5)])), 'ítems distintos')
  const otraCant = compararItems(v, [item('Caldo de cordero', 2, 12)])
  assert.deepEqual([otraCant.exacto, etiquetaComparacion(otraCant), otraCant.puntaje], [false, 'ítems parecidos', 0.5])
  // Otro precio unitario: no es el mismo ítem aunque se llame igual.
  assert.equal(compararItems(v, [item('Caldo de cordero', 1, 13)]).coinciden, 0)
})

test('comparar ítems: la venta repite un producto (se suman) y faltan líneas', () => {
  const v = [
    { description: 'Clavo 2"', qty: 1, unit_price: 5 },
    { description: 'Clavo 2"', qty: 1, unit_price: 5 },
    { description: 'Lija 100', qty: 3, unit_price: 1.5 },
    { description: 'Brocha 2', qty: 1, unit_price: 6 },
  ]
  assert.equal(compararItems(v, [item('CLAVO 2', 2, 5), item('LIJA 100', 3, 1.5), item('BROCHA 2', 1, 6)]).exacto, true)
  const dos = compararItems(v, [item('CLAVO 2', 2, 5), item('LIJA 100', 3, 1.5), item('PINTURA', 1, 6)])
  assert.equal(etiquetaComparacion(dos), '2 de 3 ítems coinciden')
  assert.equal(compararItems(v, [item('CLAVO 2', 2, 5), item('LIJA 100', 3, 1.5)]).exacto, false)   // otra cantidad de líneas
})

test('candidatas: vigentes, sin comprobante, mismo total, ±1 día; ni cambios ni la cola', () => {
  const ok = venta([['Cemento', 1, 32.5]])
  const lista = [
    ok,
    venta([['Cemento', 1, 32.5]], { status: 'anulada' }),
    venta([['Cemento', 1, 32.5]], { receipt: { id: 'd' } }),
    venta([['Cemento', 1, 32.5]], { pending: true }),
    venta([['Cemento', 1, 32.5]], { returns_sale_id: 'x' }),
    venta([['Cemento', 1, 32.49]]),
    venta([['Cemento', 1, 32.5]], { sold_at: '2026-12-10T15:00:00.000Z' }),
    venta([['Cemento', 1, 32.5]], { sold_at: '2026-12-15T03:00:00.000Z' }),   // 14/12 a las 22:00 en Lima: sirve
  ]
  assert.deepEqual(candidatas(lista, { total: 32.5, fecha: '2026-12-13' }).map(v => v.id), [ok.id, lista[7].id])
})

test('decidir: cuatro ventas con el mismo total', () => {
  const a = venta([['Cemento Sol 42.5 kg', 1, 32.5]])
  const b = venta([['Fierro 3/8', 1, 32.5]])
  const c = venta([['Pintura látex blanca galón', 1, 32.5]])
  const d = venta([['Silicona', 5, 6.5]])
  const ventas = [a, b, c, d]
  // Una sola con los mismos ítems: va directo a esa.
  const r1 = decidir(comp([item('FIERRO 3/8', 1, 32.5)], 32.5), ventas)
  assert.equal(r1.accion, 'vincular')
  assert.equal(r1.accion === 'vincular' && r1.venta.id, b.id)
  // Ninguna exacta: se pregunta, la más parecida primero.
  const r2 = decidir(comp([item('PINTURA LATEX', 1, 32.5)], 32.5), ventas)
  assert.equal(r2.accion, 'preguntar')
  if (r2.accion === 'preguntar') {
    assert.equal(r2.opciones.length, 4)
    assert.equal(r2.opciones[0].venta.id, c.id)
    assert.equal(r2.opciones[0].etiqueta, 'ítems parecidos')
    assert.equal(r2.opciones[3].etiqueta, 'ítems distintos')
  }
  // «CONSUMO»: todas distintas, se pregunta.
  assert.equal(decidir(comp([item('CONSUMO', 1, 32.5)], 32.5), ventas).accion, 'preguntar')
  // Dos exactas iguales: se pregunta.
  const e = venta([['Fierro 3/8', 1, 32.5]])
  assert.equal(decidir(comp([item('FIERRO 3/8', 1, 32.5)], 32.5), [...ventas, e]).accion, 'preguntar')
})

test('decidir: una sola venta posible, ninguna, o una sin nada en común', () => {
  const a = venta([['Cemento Sol 42.5 kg', 2, 32.5]])
  const r = decidir(comp([item('CEMENTO SOL', 1, 32.5)], 65), [a])   // otra cantidad, algo en común
  assert.equal(r.accion, 'vincular')
  assert.equal(decidir(comp([item('CEMENTO', 1, 10)], 10), [a]).accion, 'sin-venta')
  const r3 = decidir(comp([item('CONSUMO', 1, 65)], 65), [a])
  assert.equal(r3.accion, 'preguntar')
  assert.equal(r3.accion === 'preguntar' && r3.opciones.length, 1)
})

test('cobrada «sin comprobante» y registrada después: sigue siendo candidata hasta tener uno', () => {
  const a = venta([['Cemento', 1, 32.5]], { sold_at: '2026-12-12T22:00:00.000Z' })
  assert.equal(decidir(comp([item('CEMENTO', 1, 32.5)], 32.5, '2026-12-13'), [a]).accion, 'vincular')
  assert.equal(decidir(comp([item('CEMENTO', 1, 32.5)], 32.5, '2026-12-13'), [{ ...a, receipt: { id: 'x' } }]).accion, 'sin-venta')
})

test('cliente del comprobante: solo documentos que sirven', () => {
  assert.deepEqual(clienteDe(comp([], 1)), { nombre: 'CLIENTE DE PRUEBA', doc: '12345678' })
  assert.deepEqual(clienteDe({ cliente: { tipoDoc: '0', numDoc: '-', nombre: 'CLIENTES VARIOS' } }), { nombre: '', doc: '' })
  assert.deepEqual(clienteDe({ cliente: { tipoDoc: '1', numDoc: '00000000', nombre: 'X' } }), { nombre: '', doc: '' })
})
