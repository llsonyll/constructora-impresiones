// npm test (node --test). Agregar y mover niveles de un mueble: qué códigos cambian.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cellCode, levelChanges, newLevelCodes, slotsOf, type LevelCell } from './levels.ts'

const cell = (level: number, slot: string | null = null, furniture = 'E8', body: string | null = null): LevelCell =>
  ({ furniture, body, level, slot, code: cellCode(furniture, body, level, slot) })
const e8 = [cell(1), cell(2), cell(3), cell(4)]

test('agregar encima de N1: todos bajan un número', () => {
  assert.deepEqual(levelChanges(e8, { kind: 'insert', at: 1 }), [
    { from: 'E8-N1', to: 'E8-N2' }, { from: 'E8-N2', to: 'E8-N3' },
    { from: 'E8-N3', to: 'E8-N4' }, { from: 'E8-N4', to: 'E8-N5' },
  ])
})

test('agregar debajo del último nivel: no cambia ningún código', () => {
  assert.deepEqual(levelChanges(e8, { kind: 'insert', at: 5 }), [])
})

test('agregar en medio: solo cambian los de abajo', () => {
  assert.deepEqual(levelChanges(e8, { kind: 'insert', at: 3 }).map(c => c.from), ['E8-N3', 'E8-N4'])
})

test('subir N3: intercambia con N2, secciones incluidas', () => {
  const cells = [cell(1), cell(2, 'A', 'E0', 'B'), cell(2, 'B', 'E0', 'B'), cell(3, null, 'E0', 'B')]
    .map(c => ({ ...c, furniture: 'E0', body: 'B', code: cellCode('E0', 'B', c.level, c.slot) }))
  assert.deepEqual(levelChanges(cells, { kind: 'swap', a: 3, b: 2 }), [
    { from: 'E0-B-N2-A', to: 'E0-B-N3-A' }, { from: 'E0-B-N2-B', to: 'E0-B-N3-B' }, { from: 'E0-B-N3', to: 'E0-B-N2' },
  ])
})

test('casillas del nivel nuevo y secciones de un nivel', () => {
  assert.deepEqual(newLevelCodes('E8', null, 1, 0), ['E8-N1'])
  assert.deepEqual(newLevelCodes('E0', 'B', 2, 3), ['E0-B-N2-A', 'E0-B-N2-B', 'E0-B-N2-C'])
  assert.equal(slotsOf([cell(1, 'A'), cell(1, 'B'), cell(2)], 1), 2)
  assert.equal(slotsOf([cell(1, 'A'), cell(2)], 2), 0)
})
