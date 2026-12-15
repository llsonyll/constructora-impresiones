// Resúmenes para mandar por WhatsApp: la «tarjeta» (imagen) y el texto con formato de WhatsApp (*negrita*, _cursiva_).
// Las dos salen de los mismos datos, ya traducidos (nombres de caja, medio de pago, fechas), así esto queda puro y se
// prueba en tarjeta.test.ts. El dibujo en el lienzo está en lienzo.ts.
//
// Pensado para que se entienda en el chat: la cifra principal grande, cada bloque con su título, barras con el % en la
// etiqueta y el monto al final. Nunca datos de clientes; el margen solo si el admin lo pide.
import { money } from '../../lib/format.ts'
import { flechaVariacion } from '../sales/reporte.ts'

export type Tono = 'bien' | 'mal' | 'aviso' | 'neutro'

export interface Barra { etiqueta: string; valor: string; fraccion: number; color: string }
export interface Columna { etiqueta: string; partes: { valor: number; color: string }[] }
export interface FilaLista { etiqueta: string; detalle?: string; valor: string; fuerte?: boolean; separar?: boolean }

export type Seccion =
  | { tipo: 'cifras'; cifras: { etiqueta: string; valor: string; nota?: string }[] }
  | { tipo: 'barras'; titulo: string; barras: Barra[] }
  | { tipo: 'columnas'; titulo: string; columnas: Columna[]; leyenda: { texto: string; color: string }[]; maximo: string }
  | { tipo: 'lista'; titulo?: string; filas: FilaLista[] }
  | { tipo: 'nota'; texto: string }

export interface Tarjeta {
  /** Color de la franja de arriba (marca o caja). */
  color: string
  negocio: string
  titulo: string
  periodo: string
  filtros?: string | null
  destacado: { etiqueta: string; valor: string; tono?: Tono; insignia?: { texto: string; tono: Tono } | null }
  secciones: Seccion[]
  pie: string
}

/** Colores de la imagen (Tailwind: stone, amber, sky, green, red); validados para daltonismo sobre blanco. */
export const COLOR = {
  marca: '#92400e',          // amber-800, la barra de la app
  barra: '#57534e',          // stone-600: una sola serie (medios de pago)
  ferreteria: '#b45309',     // amber-700
  copias: '#0369a1',         // sky-700
} as const

const pct = (f: number) => `${Math.round(f * 100)}%`
const recortar = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const plural = (n: number, uno: string, varios = `${uno}s`) => `${n} ${n === 1 ? uno : varios}`

// ── Reporte de ventas ──────────────────────────────────────────────────────────────────────────────────────────────

export interface DatosReporte {
  negocio: string
  periodo: string                  // «Este mes · 1–15 dic 2026»
  filtros?: string | null          // «Ferretería · Mañana»
  total: number
  ventas: number
  ticketPromedio: number
  anuladas: number
  totalAnuladas: number
  /** Frente al período anterior; null si no hay con qué comparar. `contra`: «1–15 nov». */
  comparacion: { variacion: number; contra: string } | null
  /** null cuando el reporte está filtrado a una sola caja. */
  porCaja: { caja: string; emoji: string; color: string; total: number }[] | null
  porMedio: [string, number][]
  /** Del día más antiguo al más reciente, con todos los días del rango (también los sin ventas). */
  porDia: { dia: string; partes: { valor: number; color: string }[] }[]
  /** Leyenda del gráfico por día (las cajas que se muestran). */
  leyendaDia: { texto: string; color: string }[]
  productos: { nombre: string; cantidad: number; total: number }[]
  tituloProductos?: string
  /** Solo si el admin eligió incluirlo. */
  margen?: { monto: number; cobertura: number } | null
  generado: string                 // «15/12/2026 18:40»
}

export const TOP_PRODUCTOS = 5
/** Más días que esto y las columnas quedan muy finas: el gráfico por día no va. */
export const MAX_DIAS_GRAFICO = 62

const tonoVariacion = (v: number): Tono => (Math.round(v * 100) === 0 ? 'neutro' : v > 0 ? 'bien' : 'mal')

export function tarjetaReporte(d: DatosReporte): Tarjeta {
  const secciones: Seccion[] = []
  secciones.push({
    tipo: 'cifras',
    cifras: [
      { etiqueta: 'Ventas', valor: String(d.ventas) },
      { etiqueta: 'Ticket promedio', valor: money(d.ticketPromedio) },
      d.margen
        ? { etiqueta: 'Margen estimado', valor: money(d.margen.monto), nota: `sobre ${pct(d.margen.cobertura)} de las ventas` }
        : { etiqueta: 'Anuladas', valor: String(d.anuladas), nota: d.anuladas ? money(d.totalAnuladas) : undefined },
    ],
  })
  if (d.porCaja && d.total > 0) {
    secciones.push({
      tipo: 'barras', titulo: 'Por caja',
      barras: d.porCaja.map(c => ({ etiqueta: `${c.caja} · ${pct(c.total / d.total)}`, valor: money(c.total), fraccion: c.total / d.total, color: c.color })),
    })
  }
  if (d.porMedio.length && d.total > 0) {
    secciones.push({
      tipo: 'barras', titulo: 'Por medio de pago',
      barras: d.porMedio.map(([m, v]) => ({ etiqueta: `${m} · ${pct(v / d.total)}`, valor: money(v), fraccion: v / d.total, color: COLOR.barra })),
    })
  }
  if (d.porDia.length >= 2 && d.porDia.length <= MAX_DIAS_GRAFICO && d.total > 0) {
    const max = Math.max(...d.porDia.map(x => x.partes.reduce((s, p) => s + p.valor, 0)))
    secciones.push({
      tipo: 'columnas', titulo: 'Por día', maximo: money(max),
      columnas: d.porDia.map(x => ({ etiqueta: x.dia, partes: x.partes })),
      leyenda: d.leyendaDia.length > 1 ? d.leyendaDia : [],
    })
  }
  if (d.productos.length) {
    secciones.push({
      tipo: 'lista', titulo: d.tituloProductos ?? 'Más vendidos',
      filas: d.productos.slice(0, TOP_PRODUCTOS).map((p, i) => ({
        etiqueta: `${i + 1}. ${p.nombre}`, detalle: `× ${cantidad(p.cantidad)}`, valor: money(p.total),
      })),
    })
  }
  if (d.margen && d.anuladas) secciones.push({ tipo: 'nota', texto: `${plural(d.anuladas, 'venta anulada', 'ventas anuladas')} (${money(d.totalAnuladas)}), no suman en el total.` })

  return {
    color: COLOR.marca,
    negocio: d.negocio,
    titulo: 'Reporte de ventas',
    periodo: d.periodo,
    filtros: d.filtros,
    destacado: {
      etiqueta: 'Total vendido',
      valor: money(d.total),
      insignia: d.comparacion
        ? { texto: `${flechaVariacion(d.comparacion.variacion)} vs ${d.comparacion.contra}`, tono: tonoVariacion(d.comparacion.variacion) }
        : null,
    },
    secciones,
    pie: `Generado el ${d.generado}`,
  }
}

const cantidad = (n: number) => String(Math.round(n * 100) / 100)

export function textoReporte(d: DatosReporte): string {
  const l: (string | false | null | undefined)[] = [
    `*${d.negocio} · Reporte de ventas*`,
    d.periodo,
    d.filtros,
    '',
    `💰 *Total: ${money(d.total)}*${d.comparacion ? ` (${flechaVariacion(d.comparacion.variacion)} vs ${d.comparacion.contra})` : ''}`,
    `🧾 ${plural(d.ventas, 'venta')} · ticket promedio ${money(d.ticketPromedio)}`,
    d.anuladas > 0 && `❌ ${plural(d.anuladas, 'anulada')} (${money(d.totalAnuladas)})`,
    d.margen && `📈 Margen estimado: ${money(d.margen.monto)} (sobre ${pct(d.margen.cobertura)} de las ventas)`,
  ]
  if (d.porCaja && d.total > 0) {
    l.push('', '*Por caja*', ...d.porCaja.map(c => `${c.emoji} ${c.caja}: ${money(c.total)} (${pct(c.total / d.total)})`))
  }
  if (d.porMedio.length && d.total > 0) {
    l.push('', '*Por medio de pago*', ...d.porMedio.map(([m, v]) => `${m}: ${money(v)} (${pct(v / d.total)})`))
  }
  if (d.productos.length) {
    l.push('', `*${d.tituloProductos ?? 'Más vendidos'}*`,
      ...d.productos.slice(0, TOP_PRODUCTOS).map((p, i) => `${i + 1}. ${recortar(p.nombre, 40)} × ${cantidad(p.cantidad)} · ${money(p.total)}`))
  }
  l.push('', `_Generado el ${d.generado}_`)
  return l.filter(x => x !== false && x != null).join('\n')
}

// ── Cierre de caja ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface DatosCierre {
  negocio: string
  caja: string                     // «Ferretería»
  emoji: string
  color: string
  turno: string                    // «Mañana»
  dia: string                      // «lun 14 dic 2026»
  cerro: string
  hora: string                     // «13:58»
  ventas: number
  totalVentas: number
  porMedio: [string, number][]
  efectivo: number                 // ventas en efectivo
  gastos: number
  esperado: number
  contado: number
  diferencia: number
  nota?: string | null
  generado: string
}

/** «Cuadra», «Falta S/ 12.00» o «Sobra S/ 3.50» y su tono (mismo criterio que la pantalla). */
export function resultadoCierre(diferencia: number): { texto: string; tono: Tono } {
  const d = Math.round(diferencia * 100) / 100
  if (d === 0) return { texto: 'Cuadra ✓', tono: 'bien' }
  return d > 0 ? { texto: `Sobra ${money(d)}`, tono: 'aviso' } : { texto: `Falta ${money(-d)}`, tono: 'mal' }
}

export function tarjetaCierre(d: DatosCierre): Tarjeta {
  const r = resultadoCierre(d.diferencia)
  const secciones: Seccion[] = [
    { tipo: 'cifras', cifras: [{ etiqueta: 'Ventas', valor: String(d.ventas) }, { etiqueta: 'Total vendido', valor: money(d.totalVentas) }] },
  ]
  if (d.porMedio.length && d.totalVentas > 0) {
    secciones.push({
      tipo: 'barras', titulo: 'Por medio de pago',
      barras: d.porMedio.map(([m, v]) => ({ etiqueta: `${m} · ${pct(v / d.totalVentas)}`, valor: money(v), fraccion: Math.max(0, v / d.totalVentas), color: COLOR.barra })),
    })
  }
  secciones.push({
    tipo: 'lista', titulo: 'Efectivo',
    filas: [
      { etiqueta: 'Ventas en efectivo', valor: money(d.efectivo) },
      { etiqueta: 'Gastos', valor: `−${money(d.gastos)}` },
      { etiqueta: 'Efectivo esperado', valor: money(d.esperado), fuerte: true, separar: true },
      { etiqueta: 'Efectivo contado', valor: money(d.contado), fuerte: true },
    ],
  })
  if (d.nota) secciones.push({ tipo: 'nota', texto: `Nota: ${d.nota}` })
  return {
    color: d.color,
    negocio: d.negocio,
    titulo: 'Cierre de caja',
    periodo: `${d.caja} · Turno ${d.turno.toLowerCase()} · ${d.dia}`,
    filtros: `Cerró ${d.cerro} a las ${d.hora}`,
    destacado: { etiqueta: 'Resultado', valor: r.texto, tono: r.tono },
    secciones,
    pie: `Generado el ${d.generado}`,
  }
}

export function textoCierre(d: DatosCierre): string {
  const r = resultadoCierre(d.diferencia)
  const icono = r.tono === 'bien' ? '✅' : r.tono === 'mal' ? '⚠️' : '➕'
  return [
    `*${d.negocio} · Cierre de caja*`,
    `${d.emoji} ${d.caja} · Turno ${d.turno.toLowerCase()} · ${d.dia}`,
    `Cerró ${d.cerro} a las ${d.hora}`,
    '',
    `${icono} *${r.texto.replace(' ✓', '').toUpperCase()}*`,
    '',
    `🧾 ${plural(d.ventas, 'venta')}: *${money(d.totalVentas)}*`,
    ...d.porMedio.map(([m, v]) => `   ${m}: ${money(v)}`),
    `💸 Gastos: −${money(d.gastos)}`,
    `💵 Efectivo esperado: ${money(d.esperado)}`,
    `💵 Efectivo contado: *${money(d.contado)}*`,
    ...(d.nota ? ['', `📝 ${d.nota}`] : []),
    '',
    `_Generado el ${d.generado}_`,
  ].join('\n')
}
