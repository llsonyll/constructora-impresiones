// npm test (node --test). Dibujo del mueble con el casillero pintado.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawingOf, type DrawingCell } from './drawing.ts'

const cell = (furniture: string, body: string | null, level: number, slot: string | null, active = true): DrawingCell => ({
  furniture, body, level, slot, active, furniture_type: 'estante', description: null,
  code: `${furniture}${body ? `-${body}` : ''}-N${level}${slot ? `-${slot}` : ''}`,
})
// Desordenadas a propósito, con otro mueble y otro cuerpo de por medio.
const all = [cell('E4', null, 3, 'B'), cell('E4', null, 1, null), cell('E4', null, 3, 'A'), cell('E4', null, 2, null),
  cell('E4', null, 4, null, false), cell('E0', 'A', 1, null), cell('E0', 'B', 1, 'A'), cell('E0', 'B', 1, 'B')]

test('ordena niveles y secciones y dice dónde está', () => {
  const d = drawingOf(all, 'E4-N3-B')!
  assert.deepEqual(d.rows.map(r => r.cells.map(c => c.code)), [['E4-N1'], ['E4-N2'], ['E4-N3-A', 'E4-N3-B']])
  assert.equal(d.text, 'Nivel 3 de 3 desde arriba · sección 2 de 2 desde la izquierda')
})

test('un cuerpo se dibuja solo, sin los otros del mueble', () => {
  const d = drawingOf(all, 'E0-B-N1-A')!
  assert.deepEqual(d.rows.map(r => r.cells.map(c => c.code)), [['E0-B-N1-A', 'E0-B-N1-B']])
  assert.equal(d.text, 'Sección 1 de 2 desde la izquierda')
})

test('casillero inactivo con el producto: se dibuja igual; único: sin texto; desconocido: null', () => {
  assert.equal(drawingOf(all, 'E4-N4')!.rows.length, 4)
  assert.equal(drawingOf(all, 'E0-A-N1')!.text, '')
  assert.equal(drawingOf(all, 'Z9-N1'), null)
  assert.equal(drawingOf([], 'E4-N1'), null)
})
