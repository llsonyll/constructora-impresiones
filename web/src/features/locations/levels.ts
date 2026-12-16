// Agregar un nivel encima/debajo de otro y subir/bajar niveles (RPC insert_level y swap_levels).
// Lógica pura para mostrar, antes de confirmar, qué códigos cambian (las etiquetas pegadas en el mueble).
// N1 es la repisa más alta: agregar encima de Nk deja el nuevo como Nk y corre +1 a Nk y los de abajo.

export interface LevelCell { furniture: string; body: string | null; level: number; slot: string | null; code: string }

export type LevelOp =
  | { kind: 'insert'; at: number }        // número que tendrá el nivel nuevo
  | { kind: 'swap'; a: number; b: number } // intercambia dos niveles con sus secciones y productos

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** Mismo cálculo que la columna generada `locations.code`. */
export function cellCode(furniture: string, body: string | null, level: number, slot: string | null) {
  return `${furniture}${body ? `-${body}` : ''}-N${level}${slot ? `-${slot}` : ''}`
}

/** Nivel que tendrá cada casilla después de la operación. */
function levelAfter(level: number, op: LevelOp) {
  if (op.kind === 'insert') return level >= op.at ? level + 1 : level
  return level === op.a ? op.b : level === op.b ? op.a : level
}

/** Casillas cuyo código cambia (de arriba hacia abajo y de izquierda a derecha). */
export function levelChanges(cells: LevelCell[], op: LevelOp): { from: string; to: string }[] {
  return cells
    .map(c => ({ c, to: levelAfter(c.level, op) }))
    .filter(x => x.to !== x.c.level)
    .sort((x, y) => x.c.level - y.c.level || (x.c.slot ?? '').localeCompare(y.c.slot ?? ''))
    .map(x => ({ from: x.c.code, to: cellCode(x.c.furniture, x.c.body, x.to, x.c.slot) }))
}

/** Códigos de las casillas nuevas: nivel entero (slots = 0) o secciones A…(slots). */
export function newLevelCodes(furniture: string, body: string | null, at: number, slots: number) {
  return slots > 0 ? [...LETTERS.slice(0, slots)].map(s => cellCode(furniture, body, at, s)) : [cellCode(furniture, body, at, null)]
}

/** Secciones de un nivel (0 = nivel entero), para proponer las mismas en el nivel nuevo. */
export function slotsOf(cells: LevelCell[], level: number) {
  return cells.filter(c => c.level === level && c.slot).length
}
