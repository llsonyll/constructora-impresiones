import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_FORM, checkReceipt, describeReceipt, docKindOf, fmtPhone, formOf, normalizePhone, receiptMessage, setDocKind, setType,
  type ReceiptForm,
} from './comprobante.ts'

const RUC = '20100070970'   // dígito verificador correcto
const form = (f: Partial<ReceiptForm>): ReceiptForm => ({ ...EMPTY_FORM, ...f })

test('normalizePhone: 9 dígitos que empiezan con 9, con o sin +51 y separadores', () => {
  assert.equal(normalizePhone('987654321'), '987654321')
  assert.equal(normalizePhone('987 654 321'), '987654321')
  assert.equal(normalizePhone('+51 987-654-321'), '987654321')
  assert.equal(normalizePhone('51987654321'), '987654321')
  assert.equal(normalizePhone('84123456'), null)      // fijo de Cusco: no es WhatsApp
  assert.equal(normalizePhone('887654321'), null)
  assert.equal(normalizePhone(''), null)
  assert.equal(fmtPhone('987654321'), '987 654 321')
})

test('checkReceipt: boleta sin datos', () => {
  const r = checkReceipt(form({ phone: '987654321' }), 50)
  assert.deepEqual(r, { ok: true, warning: '', value: { receipt_type: 'boleta', customer_doc: null, customer_name: null, phone: '987654321' } })
})

test('checkReceipt: boleta con DNI y nombre; el número se limpia', () => {
  const r = checkReceipt(form({ docKind: 'dni', doc: ' 4567 8901 ', name: '  Juan   Quispe ' }))
  assert.ok(r.ok)
  assert.deepEqual(r.value, { receipt_type: 'boleta', customer_doc: '45678901', customer_name: 'Juan Quispe', phone: null })
})

test('checkReceipt: errores de DNI, RUC y WhatsApp', () => {
  assert.deepEqual(checkReceipt(form({ docKind: 'dni', doc: '1234567' })), { ok: false, error: 'El DNI tiene 8 dígitos.' })
  assert.deepEqual(checkReceipt(form({ docKind: 'ruc', doc: '2010007097' })), { ok: false, error: 'El RUC tiene 11 dígitos.' })
  assert.equal((checkReceipt(form({ docKind: 'ruc', doc: '20100070971' })) as { error: string }).error, 'El RUC no es válido: revisa los 11 dígitos.')
  assert.equal((checkReceipt(form({ phone: '12345' })) as { error: string }).error, 'El WhatsApp tiene 9 dígitos y empieza con 9.')
})

test('checkReceipt: la factura va con RUC (la boleta también puede llevarlo)', () => {
  assert.deepEqual(checkReceipt(form({ type: 'factura', docKind: 'dni', doc: '45678901' })), { ok: false, error: 'La factura va con RUC.' })
  const f = checkReceipt(form({ type: 'factura', docKind: 'ruc', doc: RUC }))
  assert.ok(f.ok && f.value.customer_doc === RUC && f.value.receipt_type === 'factura')
  const b = checkReceipt(form({ type: 'boleta', docKind: 'ruc', doc: RUC }))
  assert.ok(b.ok && b.value.receipt_type === 'boleta')
})

test('checkReceipt: boleta sin datos desde S/ 700 avisa (no bloquea)', () => {
  const r = checkReceipt(form({}), 700)
  assert.ok(r.ok)
  assert.match(r.warning, /DNI/)
  assert.equal((checkReceipt(form({ docKind: 'dni', doc: '45678901' }), 900) as { warning: string }).warning, '')
  assert.equal((checkReceipt(form({}), 699.9) as { warning: string }).warning, '')
})

test('setType / setDocKind: la factura fuerza RUC y no deja cambiarlo', () => {
  const f = setType(form({ docKind: 'dni', doc: '45678901' }), 'factura')
  assert.equal(f.docKind, 'ruc')
  assert.equal(f.doc, '')
  assert.equal(setDocKind(f, 'ninguno'), f)
  const b = setType(form({ type: 'factura', docKind: 'ruc', doc: RUC }), 'boleta')
  assert.equal(b.docKind, 'ruc')
  assert.equal(b.doc, RUC)       // vuelve a boleta: el RUC se conserva
  assert.equal(setDocKind(b, 'dni').doc, '')
})

test('formOf y docKindOf: de lo guardado al formulario', () => {
  assert.equal(docKindOf(RUC), 'ruc')
  assert.equal(docKindOf('45678901'), 'dni')
  assert.equal(docKindOf(null), 'ninguno')
  assert.deepEqual(formOf({ receipt_type: null, customer_doc: RUC, customer_name: 'Sur SAC', phone: null }),
    { type: 'factura', docKind: 'ruc', doc: RUC, name: 'Sur SAC', phone: '' })
  assert.deepEqual(formOf(null), EMPTY_FORM)
})

test('describeReceipt: resumen corto', () => {
  assert.equal(describeReceipt({ receipt_type: 'factura', customer_doc: RUC, customer_name: 'Sur SAC' }), `Factura · RUC ${RUC} · Sur SAC`)
  assert.equal(describeReceipt({ receipt_type: 'boleta', customer_doc: null, customer_name: null }), 'Boleta · sin datos')
  assert.equal(describeReceipt({ receipt_type: null, customer_doc: '45678901', customer_name: null }), 'Boleta o factura · DNI 45678901')
})

test('receiptMessage: con y sin comprobante registrado', () => {
  assert.equal(receiptMessage({ name: 'Juan Quispe', business: 'La Constructora', receipt: { type: 'boleta', label: 'EB01-125' }, total: 45.5 }),
    'Hola Juan, le enviamos su boleta electrónica EB01-125 de La Constructora por S/ 45.50. ¡Gracias por su compra!')
  assert.equal(receiptMessage({ name: null, business: null, receipt: null, total: null }), 'Hola, le escribimos por su comprobante de pago.')
})
