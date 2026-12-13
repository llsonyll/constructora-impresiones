// Generador ESC/POS (Xprinter, Epson y compatibles): las líneas maquetadas → los bytes que recibe la ticketera.
// Lógica pura, probada con el emulador de emulador.ts en escpos.test.ts.
import { maquetar, type Formato, type Linea, type Pagina, type Tam } from './bloques.ts'
import { ESC_T, codificar } from './codificacion.ts'

const ESC = 0x1b, GS = 0x1d, LF = 0x0a

/** `GS ! n`: bits 4–7 = ancho − 1, bits 0–3 = alto − 1. */
export const GS_EXCL: Record<Tam, number> = { normal: 0x00, alto: 0x01, doble: 0x11, triple: 0x22 }
const ESC_A = { izq: 0, centro: 1, der: 2 } as const

export interface OpcionesEscPos extends Formato {
  /** Con cortador: avanza y corta. Sin cortador: solo avanza, para arrancar el papel. */
  cortar: boolean
}

function linea(l: Linea, pagina: Formato['paginaCodigos']): number[] {
  const b: number[] = []
  if (l.tam !== 'normal') b.push(GS, 0x21, GS_EXCL[l.tam])
  if (l.negrita) b.push(ESC, 0x45, 1)
  if (l.alinear !== 'izq') b.push(ESC, 0x61, ESC_A[l.alinear])
  b.push(...codificar(l.texto.replace(/ +$/, ''), pagina), LF)
  // Restablecer después de cada línea: lo siguiente sale en letra normal, sin negrita y a la izquierda.
  if (l.tam !== 'normal') b.push(GS, 0x21, 0)
  if (l.negrita) b.push(ESC, 0x45, 0)
  if (l.alinear !== 'izq') b.push(ESC, 0x61, 0)
  return b
}

/** Uno o varios tickets → bytes. Cada uno empieza inicializando la impresora y termina cortando o avanzando. */
export function aEscPos(paginas: Pagina[], op: OpcionesEscPos): Uint8Array {
  const b: number[] = []
  for (const p of paginas) {
    b.push(ESC, 0x40, ESC, 0x74, ESC_T[op.paginaCodigos])
    for (const l of maquetar(p, op)) b.push(...linea(l, op.paginaCodigos))
    if (op.cortar) b.push(ESC, 0x64, 4, GS, 0x56, 66, 0)
    else b.push(ESC, 0x64, 6)
  }
  return Uint8Array.from(b)
}

/** Bytes → base64, para mandarlos al agente en JSON. */
export function aBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
