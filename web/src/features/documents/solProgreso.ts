// Avance al pasar los ítems de una venta al formulario de SOL: qué datos ya se copiaron, qué ítems ya quedaron
// registrados en SOL y cuál es el siguiente dato que copia «Copiar siguiente». En SOL cada ítem se llena en este
// orden: cantidad, descripción y valor unitario sin IGV; copiar el valor (el último) da el ítem por registrado.
// Puro (sin React ni almacenamiento): se prueba en solProgreso.test.ts.

export type Campo = 'cant' | 'desc' | 'valor'
export const CAMPOS: readonly Campo[] = ['cant', 'desc', 'valor']
export const CAMPO_LABEL: Record<Campo, string> = { cant: 'Cant.', desc: 'Descripción', valor: 'Valor unit. sin IGV' }
/** Para frases: «Copiar la cantidad del ítem 2». */
export const CAMPO_CORTO: Record<Campo, string> = { cant: 'cantidad', desc: 'descripción', valor: 'valor unitario' }

export interface Paso { item: number; campo: Campo }

export interface Progreso {
  /** Cuántos ítems tenía la venta: un avance guardado con otra cantidad no se usa. */
  n: number
  /** Ítems ya registrados en SOL (índices en la venta). */
  hechos: number[]
  /** Datos ya copiados, como `"2:valor"`. */
  copiados: string[]
  /** Lo que copia «Copiar siguiente». */
  cursor: Paso | null
}

const clave = (p: Paso) => `${p.item}:${p.campo}`

export function vacio(n: number): Progreso {
  return { n, hechos: [], copiados: [], cursor: n > 0 ? { item: 0, campo: 'cant' } : null }
}

/** Primer ítem pendiente desde `desde` (dando la vuelta), o null si ya están todos. */
export function primerPendiente(hechos: readonly number[], n: number, desde = 0): number | null {
  for (let k = 0; k < n; k++) {
    const i = (((desde + k) % n) + n) % n
    if (!hechos.includes(i)) return i
  }
  return null
}

/** El siguiente dato a copiar: el cursor guardado si sigue pendiente; si no, el primer ítem pendiente. */
export function actual(p: Progreso): Paso | null {
  const c = p.cursor
  if (c && c.item >= 0 && c.item < p.n && !p.hechos.includes(c.item)) return c
  const i = primerPendiente(p.hechos, p.n, c ? c.item + 1 : 0)
  return i == null ? null : { item: i, campo: 'cant' }
}

export const completo = (p: Progreso) => p.n > 0 && p.hechos.length >= p.n
export const copiado = (p: Progreso, paso: Paso) => p.copiados.includes(clave(paso))

/** Se copió un dato (con su botón o con «Copiar siguiente»): el cursor pasa al dato que sigue en SOL. */
export function copiar(p: Progreso, paso: Paso): Progreso {
  const copiados = copiado(p, paso) ? p.copiados : [...p.copiados, clave(paso)]
  if (paso.campo !== 'valor') {
    return { ...p, copiados, cursor: { item: paso.item, campo: CAMPOS[CAMPOS.indexOf(paso.campo) + 1] } }
  }
  const hechos = p.hechos.includes(paso.item) ? p.hechos : [...p.hechos, paso.item].sort((a, b) => a - b)
  const sig = primerPendiente(hechos, p.n, paso.item + 1)
  return { ...p, copiados, hechos, cursor: sig == null ? null : { item: sig, campo: 'cant' } }
}

/** Marcar a mano un ítem como registrado en SOL, o devolverlo a pendiente para llenarlo otra vez. */
export function marcar(p: Progreso, item: number, hecho: boolean): Progreso {
  if (hecho) {
    if (p.hechos.includes(item)) return p
    const hechos = [...p.hechos, item].sort((a, b) => a - b)
    const cursor = p.cursor?.item === item ? (() => {
      const sig = primerPendiente(hechos, p.n, item + 1)
      return sig == null ? null : { item: sig, campo: 'cant' as const }
    })() : p.cursor
    return { ...p, hechos, cursor }
  }
  return {
    ...p,
    hechos: p.hechos.filter(i => i !== item),
    copiados: p.copiados.filter(k => !k.startsWith(`${item}:`)),
    cursor: { item, campo: 'cant' },
  }
}

/** Avance guardado (JSON) de una venta con `n` ítems; si no sirve, uno vacío. */
export function leer(raw: string | null, n: number): Progreso {
  try {
    const p = raw ? JSON.parse(raw) as Partial<Progreso> : null
    const enRango = (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < n
    if (!p || p.n !== n || !Array.isArray(p.hechos) || !Array.isArray(p.copiados)) return vacio(n)
    const c = p.cursor
    const cursor = c && enRango(c.item) && CAMPOS.includes(c.campo) ? { item: c.item, campo: c.campo } : null
    return {
      n,
      hechos: [...new Set(p.hechos.filter(enRango))].sort((a, b) => a - b),
      copiados: p.copiados.filter((k): k is string => typeof k === 'string' && /^\d+:(cant|desc|valor)$/.test(k) && enRango(Number(k.split(':')[0]))),
      cursor,
    }
  } catch { return vacio(n) }
}

/** Se incluyó otra venta en el comprobante: sus `k` ítems quedan pendientes al final; lo avanzado se conserva. */
export function agregarItems(p: Progreso, k: number): Progreso {
  return k > 0 ? { ...p, n: p.n + k, cursor: actual(p) ?? { item: p.n, campo: 'cant' } } : p
}

/** Se quitó una venta del comprobante: salen sus `k` ítems desde `desde` y los que siguen se corren. */
export function quitarItems(p: Progreso, desde: number, k: number): Progreso {
  const fuera = (i: number) => i >= desde && i < desde + k
  const nuevo = (i: number) => (i >= desde + k ? i - k : i)
  const c = p.cursor
  return {
    n: p.n - k,
    hechos: p.hechos.filter(i => !fuera(i)).map(nuevo),
    copiados: p.copiados.map(x => x.split(':')).filter(([i]) => !fuera(Number(i))).map(([i, campo]) => `${nuevo(Number(i))}:${campo}`),
    cursor: c && !fuera(c.item) ? { ...c, item: nuevo(c.item) } : null,
  }
}
