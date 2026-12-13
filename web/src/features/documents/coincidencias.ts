// ¿De qué venta es esta boleta o factura bajada de SOL? Compara el total, la fecha y los ítems del comprobante con
// las ventas sin comprobante. Puro (sin Supabase ni React): se prueba en coincidencias.test.ts.

export interface ItemVenta { description: string; qty: number; unit_price: number }
export interface ItemComprobante { descripcion: string; cantidad: number; precioUnitario: number }

/** Lo que el agente lee del XML (ver collector-agent/src/comprobantes/ubl.js). */
export interface ComprobanteSol {
  tipo: 'boleta' | 'factura'
  serie: string
  numero: number
  fecha: string                 // YYYY-MM-DD (fecha de emisión)
  hora: string | null
  moneda: string
  rucEmisor: string
  emisor: string | null
  cliente: { tipoDoc: string | null; numDoc: string | null; nombre: string | null }
  lineas: (ItemComprobante & { importe: number })[]
  opGravada: number | null
  igv: number | null
  total: number
  valorResumen: string | null
}

export interface VentaCandidata {
  id: string
  number: number | null
  total: number
  sold_at: string
  status: 'completada' | 'anulada'
  items: (ItemVenta & { returns_item_id?: number | null })[]
  receipt?: unknown
  pending?: boolean
  returns_sale_id?: string | null
}

export interface Comparacion {
  exacto: boolean       // mismos ítems, mismas cantidades, misma cantidad de líneas
  coinciden: number     // líneas que se emparejaron
  lineas: number        // líneas del lado que tiene más
  puntaje: number       // 0 a 1
}

const RELLENO = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'al', 'a', 'con', 'y', 'en', 'para', 'x'])

/** «Tubo PVC de ½"» → ['tubo', 'pvc', …]: minúsculas, sin tildes, solo letras y números, sin palabras de relleno. */
export function palabras(s: string): string[] {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
    .split(' ').filter(p => p && !RELLENO.has(p))
}

/**
 * Parecido entre dos descripciones (0 a 1): palabras en común / palabras de la más larga. Iguales: 1. Si todas las
 * palabras de la corta están en la otra (una abreviada en SOL), al menos 0.6.
 */
export function similitud(a: string, b: string): number {
  const pa = palabras(a), pb = palabras(b)
  if (!pa.length || !pb.length) return 0
  if (pa.join(' ') === pb.join(' ')) return 1
  const [corta, larga] = pa.length <= pb.length ? [pa, pb] : [pb, pa]
  const enLarga = new Set(larga)
  const comunes = new Set(corta.filter(p => enLarga.has(p))).size
  const s = comunes / enLarga.size
  return corta.every(p => enLarga.has(p)) ? Math.max(s, 0.6) : s
}

/** Iguales al céntimo (diferencia menor a 0.01, sin el ruido de los decimales binarios). */
export const mismoImporte = (a: number, b: number) => Math.abs(Math.round(a * 100) - Math.round(b * 100)) < 1
const mismaCantidad = (a: number, b: number) => Math.abs(a - b) < 0.0005

interface Linea { texto: string; cantidad: number; precio: number }

/** Junta las líneas iguales (mismo nombre y precio) sumando cantidades: la venta pudo tener el mismo producto dos veces. */
function agrupar(lineas: Linea[]): Linea[] {
  const m = new Map<string, Linea>()
  for (const l of lineas) {
    const k = `${palabras(l.texto).join(' ')}|${Math.round(l.precio * 100)}`
    const prev = m.get(k)
    if (prev) prev.cantidad += l.cantidad
    else m.set(k, { ...l })
  }
  return [...m.values()].filter(l => Math.abs(l.cantidad) >= 0.0005)
}

/**
 * Empareja los ítems de la venta con los del comprobante: mismo precio unitario (con IGV) y parecido > 0.5, de a uno,
 * primero los más parecidos. Cada par suma su parecido (la mitad si la cantidad es otra).
 */
export function compararItems(venta: ItemVenta[], comprobante: ItemComprobante[]): Comparacion {
  const v = agrupar(venta.map(i => ({ texto: i.description, cantidad: i.qty, precio: i.unit_price })))
  const c = agrupar(comprobante.map(i => ({ texto: i.descripcion, cantidad: i.cantidad, precio: i.precioUnitario })))
  const lineas = Math.max(v.length, c.length)
  if (!lineas) return { exacto: false, coinciden: 0, lineas: 0, puntaje: 0 }
  const pares: { i: number; j: number; sim: number; igual: boolean }[] = []
  v.forEach((a, i) => c.forEach((b, j) => {
    if (!mismoImporte(a.precio, b.precio)) return
    const sim = similitud(a.texto, b.texto)
    if (sim > 0.5) pares.push({ i, j, sim, igual: mismaCantidad(a.cantidad, b.cantidad) })
  }))
  pares.sort((x, y) => y.sim - x.sim || Number(y.igual) - Number(x.igual))
  const usadosV = new Set<number>(), usadosC = new Set<number>()
  let suma = 0, coinciden = 0, todosIguales = true
  for (const p of pares) {
    if (usadosV.has(p.i) || usadosC.has(p.j)) continue
    usadosV.add(p.i); usadosC.add(p.j)
    coinciden++
    suma += p.sim * (p.igual ? 1 : 0.5)
    if (!p.igual || p.sim < 0.8) todosIguales = false
  }
  const exacto = todosIguales && coinciden === v.length && v.length === c.length
  return { exacto, coinciden, lineas, puntaje: suma / lineas }
}

/** Texto para la persona: «✅ mismos ítems», «ítems parecidos», «2 de 3 ítems coinciden», «ítems distintos». */
export function etiquetaComparacion(c: Comparacion): string {
  if (c.exacto) return '✅ mismos ítems'
  if (c.coinciden > 0 && c.coinciden === c.lineas) return 'ítems parecidos'
  if (c.coinciden > 0) return `${c.coinciden} de ${c.lineas} ítems coinciden`
  return 'ítems distintos'
}

/** YYYY-MM-DD en Lima de un instante ISO. */
export function diaLima(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
}
const diasEntre = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000

/** Ventas que pueden ser de este comprobante: vigentes, sin comprobante, mismo total y a lo más un día de diferencia. */
export function candidatas<V extends VentaCandidata>(ventas: V[], c: Pick<ComprobanteSol, 'total' | 'fecha'>): V[] {
  return ventas.filter(v => v.status === 'completada' && !v.receipt && !v.pending
    && v.returns_sale_id == null && !v.items.some(i => i.returns_item_id != null)
    && mismoImporte(v.total, c.total)
    && (!/^\d{4}-\d{2}-\d{2}$/.test(c.fecha) || diasEntre(diaLima(v.sold_at), c.fecha) <= 1))
}

export interface Opcion<V> { venta: V; comparacion: Comparacion; etiqueta: string }
export type Decision<V> =
  | { accion: 'vincular'; venta: V; comparacion: Comparacion }
  | { accion: 'preguntar'; opciones: Opcion<V>[] }
  | { accion: 'sin-venta' }

/**
 * Qué hacer con el comprobante:
 * - una sola venta posible con algún ítem en común → se registra en ella;
 * - varias, y solo una con los mismos ítems → en esa;
 * - si no, se pregunta (de la más parecida a la menos, más «Ninguna»);
 * - ninguna venta posible → queda sin venta.
 */
export function decidir<V extends VentaCandidata>(c: ComprobanteSol, ventas: V[]): Decision<V> {
  const opciones = candidatas(ventas, c)
    .map(venta => { const comparacion = compararItems(venta.items, c.lineas); return { venta, comparacion, etiqueta: etiquetaComparacion(comparacion) } })
    .sort((a, b) => b.comparacion.puntaje - a.comparacion.puntaje || b.venta.sold_at.localeCompare(a.venta.sold_at))
  if (!opciones.length) return { accion: 'sin-venta' }
  if (opciones.length === 1 && opciones[0].comparacion.coinciden > 0) return { accion: 'vincular', ...opciones[0] }
  const exactas = opciones.filter(o => o.comparacion.exacto)
  if (opciones.length > 1 && exactas.length === 1) return { accion: 'vincular', ...exactas[0] }
  return { accion: 'preguntar', opciones }
}

/** Documento del cliente que sirve para la venta: DNI (1), CE (4), RUC (6) o pasaporte (7); «-» o ceros no. */
export function clienteDe(c: Pick<ComprobanteSol, 'cliente'>): { nombre: string; doc: string } {
  const { tipoDoc, numDoc, nombre } = c.cliente
  const doc = (numDoc ?? '').replace(/\s/g, '')
  const valido = ['1', '4', '6', '7'].includes(tipoDoc ?? '') && /[1-9]/.test(doc) && /^[A-Z0-9]+$/i.test(doc)
  return { nombre: valido ? (nombre ?? '').trim() : '', doc: valido ? doc : '' }
}
