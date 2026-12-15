// Cálculos del reporte de ventas por rango: los usa la pantalla Reportes y su resumen para WhatsApp (texto e imagen),
// así los dos dicen lo mismo. Puro (sin Supabase ni React): se prueba en reporte.test.ts.
import type { Caja, PaymentMethod } from '../../types/domain.ts'
import type { DaySale } from './api.ts'

const p2 = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
const partes = (day: string) => day.split('-').map(Number) as [number, number, number]
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** Día local `YYYY-MM-DD` de un instante ISO (en la tienda, hora de Lima). */
export const diaLocal = (iso: string) => ymd(new Date(iso))

/** Mueve un día local `n` días (negativo hacia atrás). */
export function sumarDias(day: string, n: number) {
  const [y, m, d] = partes(day)
  return ymd(new Date(y, m - 1, d + n))
}

const diasDelMes = (y: number, m: number) => new Date(y, m, 0).getDate()   // m: 1–12

/**
 * Período con el que se compara un rango (ambos extremos inclusive):
 * - si empieza el día 1 y no pasa de ese mes, los mismos días del mes anterior (1–15 dic → 1–15 nov; el mes completo →
 *   el mes anterior completo, aunque tenga otro número de días);
 * - si no, los mismos días justo antes (últimos 7 días → los 7 anteriores; ayer → anteayer).
 */
export function periodoAnterior(from: string, to: string): { from: string; to: string } {
  const [y, m, d] = partes(from)
  const [ty, tm, td] = partes(to)
  if (d === 1 && ty === y && tm === m) {
    const py = m === 1 ? y - 1 : y
    const pm = m === 1 ? 12 : m - 1
    const fin = td === diasDelMes(y, m) ? diasDelMes(py, pm) : Math.min(td, diasDelMes(py, pm))
    return { from: `${py}-${p2(pm)}-01`, to: `${py}-${p2(pm)}-${p2(fin)}` }
  }
  const dias = Math.round((new Date(ty, tm - 1, td).getTime() - new Date(y, m - 1, d).getTime()) / 86_400_000) + 1
  return { from: sumarDias(from, -dias), to: sumarDias(from, -1) }
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic']
const SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']

/**
 * Rango legible y corto, en el español de la tienda: «lun 14 dic 2026», «1–15 dic 2026», «28 nov – 4 dic 2026».
 * `anio: false` lo quita (para «vs 1–15 nov»).
 */
export function etiquetaRango(from: string, to: string, { anio = true } = {}) {
  const [y, m, d] = partes(from)
  const [ty, tm, td] = partes(to)
  const a = (yy: number) => (anio ? ` ${yy}` : '')
  if (from === to) return `${SEMANA[new Date(y, m - 1, d).getDay()]} ${d} ${MESES[m - 1]}${a(y)}`
  if (y === ty && m === tm) return `${d}–${td} ${MESES[m - 1]}${a(y)}`
  if (y === ty) return `${d} ${MESES[m - 1]} – ${td} ${MESES[tm - 1]}${a(y)}`
  return `${d} ${MESES[m - 1]} ${y} – ${td} ${MESES[tm - 1]} ${ty}`
}

/** Día corto para los ejes: «14 dic». */
export function etiquetaDia(day: string) {
  const [, m, d] = partes(day)
  return `${d} ${MESES[m - 1]}`
}

/** Cambio relativo frente al período anterior (0.08 = 8 % más). null si antes no hubo ventas: no hay con qué comparar. */
export function variacion(actual: number, anterior: number): number | null {
  return anterior > 0 ? (actual - anterior) / anterior : null
}

/** «↑ 8%», «↓ 12%», «= 0%»: la flecha la lee cualquiera, también en blanco y negro. */
export function flechaVariacion(v: number) {
  const pct = Math.round(Math.abs(v) * 100)
  return pct === 0 ? '= 0%' : `${v > 0 ? '↑' : '↓'} ${pct}%`
}

/**
 * Las ventas del día `dia` hechas después de la hora de `ahora` se quitan: para comparar «hoy hasta ahora» con el
 * mismo tramo del período anterior y no con su día completo.
 */
export function cortarALaHora(sales: DaySale[], dia: string, ahora: Date) {
  const limite = ahora.getHours() * 60 + ahora.getMinutes()
  return sales.filter(s => {
    if (diaLocal(s.sold_at) !== dia) return true
    const t = new Date(s.sold_at)
    return t.getHours() * 60 + t.getMinutes() <= limite
  })
}

export interface FiltrosVentas {
  caja?: Caja | ''
  shift?: DaySale['shift'] | ''
  method?: PaymentMethod | ''
  cashier?: string
}

/** Ventas que pasan los filtros de la pantalla (completadas y anuladas). */
export function filtrarVentas(sales: DaySale[], f: FiltrosVentas) {
  return sales.filter(s => (!f.caja || s.caja === f.caja) && (!f.shift || s.shift === f.shift)
    && (!f.method || s.payment_method === f.method) && (!f.cashier || s.cashier_id === f.cashier))
}

export interface FilaProducto { key: string; name: string; category: string; qty: number; total: number; cost: number | null }
export type FilaDia = { count: number } & Record<Caja, number>

export interface ResumenVentas {
  total: number
  ventas: number
  anuladas: number
  totalAnuladas: number
  ticketPromedio: number
  porCaja: Record<Caja, number>
  /** De mayor a menor. */
  porMedio: [PaymentMethod, number][]
  /** Más reciente primero. */
  porDia: [string, FilaDia][]
  /** De mayor a menor venta; con `categoria`, solo los de esa categoría. */
  productos: FilaProducto[]
  /** Margen estimado con las líneas que tienen costo registrado al vender; null si ninguna lo tiene. */
  margen: number | null
  /** Parte del total (0–1) que tiene costo registrado. */
  coberturaCosto: number
}

/** Resumen de las ventas ya filtradas: las anuladas se cuentan aparte y no suman en nada más. */
export function resumirVentas(sales: DaySale[], categoria = ''): ResumenVentas {
  const valid = sales.filter(s => s.status === 'completada')
  const voided = sales.filter(s => s.status === 'anulada')
  const total = valid.reduce((s, v) => s + v.total, 0)

  const porCaja: Record<Caja, number> = { ferreteria: 0, copias: 0 }
  const medios = new Map<PaymentMethod, number>()
  const dias = new Map<string, FilaDia>()
  for (const v of valid) {
    porCaja[v.caja] += v.total
    medios.set(v.payment_method, (medios.get(v.payment_method) ?? 0) + v.total)
    const d = diaLocal(v.sold_at)
    const row = dias.get(d) ?? { count: 0, ferreteria: 0, copias: 0 }
    row.count++
    row[v.caja] += v.total
    dias.set(d, row)
  }

  // Margen: solo líneas con costo registrado (snapshot al vender); se informa qué parte de las ventas lo tiene.
  const withCost = valid.flatMap(v => v.items).filter(i => i.unit_cost != null)
  const margen = withCost.reduce((s, i) => s + i.subtotal - i.qty * i.unit_cost!, 0)

  const prods = new Map<string, FilaProducto>()
  for (const v of valid) for (const i of v.items) {
    if (categoria && i.category !== categoria) continue
    const key = i.product_id ?? `libre:${i.description.trim().toLowerCase()}`
    const row = prods.get(key) ?? { key, name: i.description, category: i.category, qty: 0, total: 0, cost: 0 }
    row.qty += i.qty
    row.total += i.subtotal
    row.cost = row.cost == null || i.unit_cost == null ? null : row.cost + i.qty * i.unit_cost
    prods.set(key, row)
  }

  return {
    total: r2(total),
    ventas: valid.length,
    anuladas: voided.length,
    totalAnuladas: r2(voided.reduce((s, v) => s + v.total, 0)),
    ticketPromedio: valid.length ? r2(total / valid.length) : 0,
    porCaja: { ferreteria: r2(porCaja.ferreteria), copias: r2(porCaja.copias) },
    porMedio: [...medios.entries()].map(([k, v]) => [k, r2(v)] as [PaymentMethod, number]).sort((a, b) => b[1] - a[1]),
    porDia: [...dias.entries()].sort((a, b) => b[0].localeCompare(a[0])),
    productos: [...prods.values()].sort((a, b) => b.total - a.total),
    margen: withCost.length ? r2(margen) : null,
    coberturaCosto: total ? withCost.reduce((s, i) => s + i.subtotal, 0) / total : 0,
  }
}
