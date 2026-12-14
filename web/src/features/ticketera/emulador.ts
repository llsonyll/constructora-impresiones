// Emulador ESC/POS: interpreta los bytes que recibe la ticketera y devuelve qué saldría en el papel.
// Solo entiende los comandos que genera escpos.ts; cualquier otro es un error (así las pruebas lo detectan).
import type { Alinear, Tam } from './bloques.ts'
import { decodificarByte, type PaginaCodigos } from './codificacion.ts'

export interface LineaImpresa { texto: string; tam: Tam; negrita: boolean; alinear: Alinear }
export interface TicketImpreso { paginaCodigos: PaginaCodigos | null; lineas: LineaImpresa[]; fin: 'corte' | 'avance' | null; avance: number }

const TAM: Record<number, Tam> = { 0x00: 'normal', 0x01: 'alto', 0x11: 'doble', 0x22: 'triple' }
const ALINEAR: Alinear[] = ['izq', 'centro', 'der']
const PAGINA: Record<number, PaginaCodigos> = { 2: 'cp850', 16: 'wpc1252' }

export function emular(bytes: Uint8Array): TicketImpreso[] {
  const tickets: TicketImpreso[] = []
  let t: TicketImpreso | null = null
  let tam: Tam = 'normal', negrita = false, alinear: Alinear = 'izq', texto = ''
  let i = 0
  const actual = () => { if (!t) throw new Error(`byte ${i}: texto antes de ESC @`); return t }
  while (i < bytes.length) {
    const b = bytes[i]
    if (b === 0x1b) {
      const c = bytes[i + 1], n = bytes[i + 2]
      if (c === 0x40) { t = { paginaCodigos: null, lineas: [], fin: null, avance: 0 }; tickets.push(t); tam = 'normal'; negrita = false; alinear = 'izq'; i += 2; continue }
      if (c === 0x74) { const p = PAGINA[n]; if (!p) throw new Error(`ESC t ${n}`); actual().paginaCodigos = p; i += 3; continue }
      if (c === 0x45) { negrita = n === 1; i += 3; continue }
      if (c === 0x61) { alinear = ALINEAR[n] ?? (() => { throw new Error(`ESC a ${n}`) })(); i += 3; continue }
      if (c === 0x64) { const tk = actual(); tk.avance += n; if (!tk.fin) tk.fin = 'avance'; i += 3; continue }
      throw new Error(`byte ${i}: ESC ${c} desconocido`)
    }
    if (b === 0x1d) {
      const c = bytes[i + 1]
      if (c === 0x21) { const s = TAM[bytes[i + 2]]; if (!s) throw new Error(`GS ! ${bytes[i + 2]}`); tam = s; i += 3; continue }
      if (c === 0x56) { actual().fin = 'corte'; i += bytes[i + 2] === 66 ? 4 : 3; continue }
      throw new Error(`byte ${i}: GS ${c} desconocido`)
    }
    if (b === 0x0a) { actual().lineas.push({ texto, tam, negrita, alinear }); texto = ''; i++; continue }
    if (b < 0x20) throw new Error(`byte ${i}: control ${b} desconocido`)
    texto += decodificarByte(b, actual().paginaCodigos ?? 'cp850')
    i++
  }
  if (texto) throw new Error('texto sin salto de línea al final')
  return tickets
}
