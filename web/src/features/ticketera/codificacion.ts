// Páginas de códigos de la ticketera: cada carácter del ticket ocupa un byte.
// Lógica pura (sin React ni navegador), probada en escpos.test.ts.

export type PaginaCodigos = 'cp850' | 'wpc1252'

/** Valor de `ESC t n` para cada página (Epson, Xprinter y compatibles). */
export const ESC_T: Record<PaginaCodigos, number> = { cp850: 2, wpc1252: 16 }

// Bytes 0x80–0xFF de cada página, en orden.
const CP850_ALTA = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0'
// WPC1252: 0x80–0x9F propios; 0xA0–0xFF coinciden con Latin-1 (el código Unicode). '\0' = sin carácter.
const WPC1252_80 = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ'

function tabla(alta: string): Map<string, number> {
  const m = new Map<string, number>()
  ;[...alta].forEach((c, i) => { if (c !== '\0') m.set(c, 0x80 + i) })
  return m
}
const TABLAS: Record<PaginaCodigos, Map<string, number>> = {
  cp850: tabla(CP850_ALTA),
  wpc1252: tabla(WPC1252_80 + [...Array(0x60)].map((_, i) => String.fromCharCode(0xa0 + i)).join('')),
}

// Lo que no está en la página se reemplaza por un equivalente antes de probar sin tilde.
const EQUIVALENTES: Record<string, string> = {
  '—': '-', '–': '-', '‐': '-', '−': '-', '“': '"', '”': '"', '„': '"', '‘': "'", '’': "'", '‚': "'",
  '…': '...', '•': '*', '€': 'EUR', '™': 'TM', ' ': ' ', '\t': ' ', '×': 'x',
}

const imprimible = (c: string, t: Map<string, number>) => {
  const n = c.charCodeAt(0)
  return (c.length === 1 && n >= 0x20 && n < 0x7f) || t.has(c)
}

/**
 * Deja el texto con solo caracteres que la página sabe imprimir (uno por byte), así el ancho que se calcula es el
 * que sale en el papel. Orden: el carácter tal cual, un equivalente (— → -, … → ...), la letra sin tilde, o «?».
 */
export function normalizar(texto: string, pagina: PaginaCodigos): string {
  const t = TABLAS[pagina]
  let out = ''
  // El espacio duro (p. ej. el de «S/ 6.00» de Intl) sale como espacio común.
  for (const c of texto.normalize('NFC').replace(/\u00a0/g, ' ')) {
    if (imprimible(c, t)) { out += c; continue }
    const eq = EQUIVALENTES[c]
    if (eq !== undefined && [...eq].every(x => imprimible(x, t))) { out += eq; continue }
    const base = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    if (base && [...base].every(x => imprimible(x, t))) { out += base; continue }
    out += c === '\n' ? '\n' : '?'
  }
  return out
}

/** Texto ya normalizado → bytes de la página. */
export function codificar(texto: string, pagina: PaginaCodigos): number[] {
  const t = TABLAS[pagina]
  return [...normalizar(texto, pagina)].map(c => t.get(c) ?? (c.charCodeAt(0) < 0x80 ? c.charCodeAt(0) : 0x3f))
}

/** Byte → carácter (para el emulador de las pruebas). */
export function decodificarByte(b: number, pagina: PaginaCodigos): string {
  if (b < 0x80) return String.fromCharCode(b)
  for (const [c, v] of TABLAS[pagina]) if (v === b) return c
  return '?'
}
