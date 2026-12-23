// npm test (node --test). Tablero: orden de las columnas, vencidos, filtros y aviso del menú.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { type Card, columns, compareCards, isOverdue, matches, myAlerts } from './board.ts'

const TODAY = '2026-12-01'
const ME = 'yo'

function card(p: Partial<Card> & { id: string }): Card {
  return {
    kind: 'tarea', title: p.id, details: null, status: 'pendiente', visibility: 'equipo', assignee_id: null, urgent: false,
    due_date: null, person: null, amount: null, product_id: null, qty: null, location_id: null, location_code: null,
    provider_id: null, provider_name: null, purchase_order_id: null, po_number: null, po_status: null, document_id: null,
    doc_label: null, doc_type: null, doc_total: null, sale_id: null, sale_number: null, sale_total: null, receipt_type: null,
    customer_doc: null, phone: null, need_id: null, need_status: null, need_po_number: null, created_by: ME,
    created_at: '2026-11-30T10:00:00Z', done_at: null, done_by: null, ...p,
  }
}

const ids = (cs: Card[]) => cs.map(c => c.id)

// ---------- isOverdue ----------

test('isOverdue: abierta con fecha pasada', () => {
  assert.equal(isOverdue(card({ id: 'a', due_date: '2026-11-30' }), TODAY), true)
  assert.equal(isOverdue(card({ id: 'a', due_date: '2026-11-30', status: 'en_curso' }), TODAY), true)
})

test('isOverdue: hoy, sin fecha o ya hecha no está vencida', () => {
  assert.equal(isOverdue(card({ id: 'a', due_date: TODAY }), TODAY), false)
  assert.equal(isOverdue(card({ id: 'a' }), TODAY), false)
  assert.equal(isOverdue(card({ id: 'a', due_date: '2026-11-01', status: 'hecho' }), TODAY), false)
})

// ---------- compareCards ----------

test('compareCards: urgente, luego vencida, luego por fecha, sin fecha al final', () => {
  const list = [
    card({ id: 'sin-fecha' }),
    card({ id: 'manana', due_date: '2026-12-02' }),
    card({ id: 'vencida', due_date: '2026-11-28' }),
    card({ id: 'urgente', urgent: true }),
    card({ id: 'hoy', due_date: TODAY }),
  ]
  assert.deepEqual(ids(list.sort((a, b) => compareCards(a, b, TODAY))), ['urgente', 'vencida', 'hoy', 'manana', 'sin-fecha'])
})

test('compareCards: a igual fecha, la más nueva primero', () => {
  const list = [card({ id: 'vieja', created_at: '2026-11-01T00:00:00Z' }), card({ id: 'nueva', created_at: '2026-11-30T00:00:00Z' })]
  assert.deepEqual(ids(list.sort((a, b) => compareCards(a, b, TODAY))), ['nueva', 'vieja'])
})

test('compareCards: hechas por la última que se terminó', () => {
  const list = [
    card({ id: 'antes', status: 'hecho', done_at: '2026-11-29T10:00:00Z', urgent: true }),
    card({ id: 'despues', status: 'hecho', done_at: '2026-11-30T10:00:00Z' }),
  ]
  assert.deepEqual(ids(list.sort((a, b) => compareCards(a, b, TODAY))), ['despues', 'antes'])
})

// ---------- matches / columns ----------

test('matches: "mías" incluye lo asignado a mí y lo de cualquiera, no lo de otros', () => {
  const f = { who: 'mias', kind: '' } as const
  assert.equal(matches(card({ id: 'a', assignee_id: ME }), f, ME), true)
  assert.equal(matches(card({ id: 'a', assignee_id: null }), f, ME), true)
  assert.equal(matches(card({ id: 'a', assignee_id: 'otro' }), f, ME), false)
})

test('matches: por persona, libres y por tipo', () => {
  assert.equal(matches(card({ id: 'a', assignee_id: 'ana' }), { who: 'u:ana', kind: '' }, ME), true)
  assert.equal(matches(card({ id: 'a', assignee_id: null }), { who: 'u:ana', kind: '' }, ME), false)
  assert.equal(matches(card({ id: 'a', assignee_id: 'ana' }), { who: 'libres', kind: '' }, ME), false)
  assert.equal(matches(card({ id: 'a', kind: 'falta' }), { who: 'todos', kind: 'vuelto' }, ME), false)
  assert.equal(matches(card({ id: 'a', kind: 'vuelto' }), { who: 'todos', kind: 'vuelto' }, ME), true)
})

test('columns: reparte por estado, filtra y ordena', () => {
  const cols = columns([
    card({ id: 'p1' }), card({ id: 'p2', urgent: true }), card({ id: 'c1', status: 'en_curso' }),
    card({ id: 'h1', status: 'hecho', done_at: '2026-11-30T10:00:00Z' }), card({ id: 'otro', assignee_id: 'x' }),
  ], { who: 'mias', kind: '' }, ME, TODAY)
  assert.deepEqual(ids(cols.pendiente), ['p2', 'p1'])
  assert.deepEqual(ids(cols.en_curso), ['c1'])
  assert.deepEqual(ids(cols.hecho), ['h1'])
})

// ---------- myAlerts ----------

test('myAlerts: cuenta lo abierto asignado a mí; rojo si hay urgente o vencida', () => {
  const base = [card({ id: 'a', assignee_id: ME }), card({ id: 'b', assignee_id: null }), card({ id: 'c', assignee_id: ME, status: 'hecho' })]
  assert.deepEqual(myAlerts(base, ME, TODAY), { count: 1, red: false })
  assert.deepEqual(myAlerts([...base, card({ id: 'd', assignee_id: ME, due_date: '2026-11-01' })], ME, TODAY), { count: 2, red: true })
  assert.deepEqual(myAlerts([card({ id: 'e', assignee_id: ME, urgent: true })], ME, TODAY), { count: 1, red: true })
})

