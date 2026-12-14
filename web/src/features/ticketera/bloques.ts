// Un solo modelo de ticket con dos salidas: ESC/POS para la ticketera (escpos.ts) y HTML de 80 mm para imprimir
// o guardar como PDF desde el navegador (html.ts). Las dos parten de las mismas líneas maquetadas aquí, en letra de
// ancho fijo, así lo que se ve en el PDF es lo que sale en el papel. Lógica pura, probada en escpos.test.ts.
import { normalizar, type PaginaCodigos } from './codificacion.ts'

/** Tamaño de letra: `alto` = doble alto; `doble` y `triple` agrandan alto y ancho (entran menos columnas). */
export type Tam = 'normal' | 'alto' | 'doble' | 'triple'
export type Alinear = 'izq' | 'centro' | 'der'

export type Bloque =
  | { tipo: 'texto'; texto: string; tam?: Tam; negrita?: boolean; alinear?: Alinear; sangria?: number }
  /** Descripción a la izquierda e importe a la derecha (en la primera línea si la descripción se parte). */
  | { tipo: 'fila'; izq: string; der: string; tam?: Tam; negrita?: boolean }
  | { tipo: 'linea'; car?: string }
  | { tipo: 'espacio'; alto?: number }

/** Un ticket: lo que sale entre un corte (o arranque) del papel y el siguiente. */
export type Pagina = Bloque[]

export interface Formato {
  /** 48 en 80 mm (algunos modelos 42), 32 en 58 mm. */
  columnas: number
  paginaCodigos: PaginaCodigos
}

export interface Linea { texto: string; tam: Tam; negrita: boolean; alinear: Alinear }

/** Cuántas veces más ancha es la letra en cada tamaño. */
export const FACTOR_ANCHO: Record<Tam, number> = { normal: 1, alto: 1, doble: 2, triple: 3 }
/** Cuántas líneas normales de alto ocupa una línea de cada tamaño. */
export const FACTOR_ALTO: Record<Tam, number> = { normal: 1, alto: 2, doble: 2, triple: 3 }

/** Parte un texto por palabras en renglones de `ancho` caracteres (las palabras más largas se cortan). */
export function partir(texto: string, ancho: number): string[] {
  const w = Math.max(1, ancho)
  const out: string[] = []
  for (const parrafo of texto.split('\n')) {
    // Los espacios al inicio se respetan (sangría escrita a mano, p. ej. «  Yape»).
    let linea = parrafo.match(/^ */)![0].slice(0, w - 1)
    for (let palabra of parrafo.split(/ +/).filter(Boolean)) {
      while (palabra.length > w) {
        if (linea) { out.push(linea); linea = '' }
        out.push(palabra.slice(0, w))
        palabra = palabra.slice(w)
      }
      if (!palabra) continue
      if (!linea.trim()) linea += palabra
      else if (linea.length + 1 + palabra.length <= w) linea += ' ' + palabra
      else { out.push(linea); linea = palabra }
    }
    out.push(linea)
  }
  return out
}

/** Bloques → líneas listas para imprimir: ya partidas, con el texto normalizado a la página de códigos. */
export function maquetar(pagina: Pagina, { columnas, paginaCodigos }: Formato): Linea[] {
  const out: Linea[] = []
  const norm = (s: string) => normalizar(s, paginaCodigos)
  for (const b of pagina) {
    if (b.tipo === 'espacio') {
      for (let i = 0; i < (b.alto ?? 1); i++) out.push({ texto: '', tam: 'normal', negrita: false, alinear: 'izq' })
      continue
    }
    if (b.tipo === 'linea') {
      out.push({ texto: (b.car ?? '-').repeat(columnas), tam: 'normal', negrita: false, alinear: 'izq' })
      continue
    }
    const tam = b.tam ?? 'normal'
    const ancho = Math.floor(columnas / FACTOR_ANCHO[tam])
    const negrita = !!b.negrita
    if (b.tipo === 'texto') {
      const sangria = Math.min(b.sangria ?? 0, ancho - 1)
      const alinear = b.alinear ?? 'izq'
      for (const l of partir(norm(b.texto), ancho - sangria)) {
        out.push({ texto: ' '.repeat(alinear === 'izq' ? sangria : 0) + l, tam, negrita, alinear })
      }
      continue
    }
    // fila: el importe a la derecha de la primera línea; si no queda sitio, va solo en su línea.
    const der = norm(b.der), izq = norm(b.izq)
    const anchoIzq = ancho - der.length - 1
    if (anchoIzq < Math.min(8, izq.length)) {
      for (const l of partir(izq, ancho)) out.push({ texto: l, tam, negrita, alinear: 'izq' })
      out.push({ texto: der.padStart(ancho), tam, negrita, alinear: 'izq' })
      continue
    }
    partir(izq, anchoIzq).forEach((l, i) => {
      out.push({ texto: i === 0 ? l.padEnd(ancho - der.length) + der : l, tam, negrita, alinear: 'izq' })
    })
  }
  return out
}
