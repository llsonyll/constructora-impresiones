// Dibujo de un mueble con el casillero de un producto pintado (SlotDrawing). Lógica pura, sin React.
import type { Location } from '@/types/domain'

export type DrawingCell = Pick<Location, 'code' | 'furniture' | 'body' | 'level' | 'slot' | 'furniture_type' | 'description' | 'active'>

export interface Drawing {
  target: DrawingCell
  /** Niveles de arriba (N1) hacia abajo; cada uno con sus secciones de izquierda a derecha. */
  rows: { level: number; cells: DrawingCell[] }[]
  /** «Nivel 3 de 7 desde arriba · sección 2 de 2 desde la izquierda» (vacío si el mueble es un solo casillero). */
  text: string
}

/** Mueble (o cuerpo) donde está `code`. null si no se conoce (catálogo guardado antes de tener las ubicaciones). */
export function drawingOf(all: DrawingCell[], code: string): Drawing | null {
  const target = all.find(l => l.code === code)
  if (!target) return null
  const piece = all.filter(l => l.furniture === target.furniture && l.body === target.body && (l.active || l === target))
  const rows = [...new Set(piece.map(l => l.level))].sort((a, b) => a - b).map(level => ({
    level, cells: piece.filter(l => l.level === level).sort((a, b) => (a.slot ?? '').localeCompare(b.slot ?? '')),
  }))
  const r = rows.findIndex(x => x.level === target.level), cells = rows[r].cells
  const text = [
    rows.length > 1 && `Nivel ${r + 1} de ${rows.length} desde arriba`,
    cells.length > 1 && `sección ${cells.indexOf(target) + 1} de ${cells.length} desde la izquierda`,
  ].filter(Boolean).join(' · ')
  return { target, rows, text: text.charAt(0).toUpperCase() + text.slice(1) }
}
