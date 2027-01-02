import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detalleSunat, docBuscado, estadoVista, tipoLabel } from './comprobantes.ts'

const base = { sunat_codigo: null, sunat_desc: null, observaciones: [] }

test('un estado desconocido se muestra tal cual, sin darlo por aceptado', () => {
  assert.equal(estadoVista('aceptado').label, 'Aceptado')
  assert.equal(estadoVista('en_revision').label, 'en_revision')
  assert.notEqual(estadoVista('en_revision').estilo, estadoVista('aceptado').estilo)
  assert.equal(estadoVista('toString').label, 'toString')
})

test('el detalle de SUNAT sale solo cuando hay algo que atender', () => {
  assert.equal(detalleSunat({ ...base, estado: 'aceptado', sunat_codigo: '0', sunat_desc: 'Ha sido aceptada' }), null)
  assert.equal(detalleSunat({ ...base, estado: 'rechazado', sunat_codigo: '2800', sunat_desc: 'Dato inválido' }), '2800: Dato inválido')
  assert.equal(detalleSunat({ ...base, estado: 'pendiente', sunat_desc: 'SUNAT no responde' }), 'SUNAT no responde')
  assert.equal(detalleSunat({ ...base, estado: 'pendiente' }), null)
})

test('un observado muestra sus observaciones', () => {
  const c = { estado: 'observado', sunat_codigo: '0', sunat_desc: 'Aceptada', observaciones: ['Una', 'Otra'] }
  assert.equal(detalleSunat(c), 'Una · Otra')
  assert.equal(detalleSunat({ ...c, observaciones: [] }), '0: Aceptada')
})

test('solo se filtra por un DNI o RUC completo', () => {
  assert.equal(docBuscado(' 20100070970 '), '20100070970')
  assert.equal(docBuscado('4512 3456'), '45123456')
  assert.equal(docBuscado('2010007'), null)
  assert.equal(docBuscado('B001-15'), null)
  assert.equal(docBuscado(''), null)
})

test('tipo de comprobante según el catálogo 01', () => {
  assert.equal(tipoLabel('03'), 'Boleta')
  assert.equal(tipoLabel('99'), 'Comprobante')
})
