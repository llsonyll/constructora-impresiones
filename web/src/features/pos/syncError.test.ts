// npm test (node --test). Qué errores dejan la venta «por sincronizar» y cuáles la marcan «con error».
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isTransient } from './syncError.ts'

test('sin error no hay nada que reintentar', () => {
  assert.equal(isTransient({ status: 200, error: null }), false)
})

test('sin internet es pasajero, en cualquier navegador', () => {
  assert.equal(isTransient({ status: 0, error: { message: 'TypeError: Failed to fetch' } }), true)
  assert.equal(isTransient({ status: 0, error: { message: 'Load failed' } }), true)
  assert.equal(isTransient({ status: 0, error: { message: '' } }), true)
  // Aunque el código venga raro, el mensaje de red alcanza.
  assert.equal(isTransient({ status: 400, error: { message: 'NetworkError when attempting to fetch resource.' } }), true)
})

test('la caída del 19/12: 504 con PGRST003 es pasajero', () => {
  assert.equal(isTransient({
    status: 504,
    error: { code: 'PGRST003', message: 'Timed out acquiring connection from connection pool.' },
  }), true)
})

test('el reinicio del servidor (521, 522, 525, 503) y la saturación (429) son pasajeros', () => {
  for (const status of [500, 502, 503, 521, 522, 525, 408, 429]) {
    assert.equal(isTransient({ status, error: { message: '<html>…</html>' } }), true, `status ${status}`)
  }
})

test('PostgREST sin base es pasajero aunque el código HTTP no lo diga', () => {
  assert.equal(isTransient({ status: 400, error: { code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.' } }), true)
})

test('un rechazo de la venta no es pasajero: queda «con error»', () => {
  assert.equal(isTransient({ status: 400, error: { code: 'P0001', message: 'Turno cerrado' } }), false)
  assert.equal(isTransient({ status: 401, error: { code: 'PGRST301', message: 'JWT expired' } }), false)
  assert.equal(isTransient({ status: 403, error: { code: '42501', message: 'permission denied for function create_sale' } }), false)
  assert.equal(isTransient({ status: 409, error: { code: '23505', message: 'duplicate key value' } }), false)
})
