// Los documentos que salen por la ticketera, armados como bloques (ver bloques.ts): ticket de venta, cotización,
// nota de venta, cierre de caja y ticket de prueba. Reciben los datos ya traducidos (nombres de caja, medio de pago,
// números de documento), así esto queda puro y se prueba en tickets.test.ts.
import { igvBreakdown, money } from '../../lib/format.ts'
import { etiquetaVentas } from '../documents/variasVentas.ts'
import type { Bloque, Formato, Pagina } from './bloques.ts'

/** Leyenda de la nota de venta y del ticket: son documentos internos, no comprobantes de pago. */
export const NOTE_DISCLAIMER = 'No válido como comprobante de pago. Solicite su boleta o factura.'

export interface Negocio { name: string; ruc: string | null; address: string | null; phone: string | null; footer: string | null }

export interface LineaTicket { description: string; qty: number; unit_price: number; unit?: string | null }

export interface VentaTicket {
  numero: number | null            // null: la venta sigue en la cola del equipo
  fecha: string                    // ISO
  caja: string                     // «Ferretería»
  pago: string                     // «Efectivo»
  cajero?: string | null
  cliente?: string | null
  documento?: string | null        // DNI o RUC
  items: LineaTicket[]
  total: number
  comprobante?: string | null      // «Boleta EB01-15» (emitida en SOL)
  anulada?: boolean
}

export interface DocumentoTicket {
  tipo: 'cotizacion' | 'nota_venta'
  numero: string                   // COT-000012
  fecha: string                    // ISO
  validaHasta?: string | null      // YYYY-MM-DD
  cliente?: string | null
  documento?: string | null
  direccion?: string | null
  celular?: string | null
  pago?: string | null
  venta?: number | null
  items: LineaTicket[]
  total: number
  nota?: string | null
  anulado?: boolean
}

export interface CierreTicket {
  caja: string
  dia: string                      // YYYY-MM-DD
  turno: string
  cerro: string
  cerradoEn: string                // ISO
  ventas: number
  totalVentas: number
  porMedio: [string, number][]
  gastos: number
  esperado: number
  contado: number
  diferencia: number
  nota?: string | null
}

const ZONA = 'America/Lima'
/** ISO → 13/12/2026 10:32 (hora de Lima). */
export function fechaHora(iso: string) {
  return new Date(iso).toLocaleString('es-PE', {
    timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).replace(',', '')
}
/** YYYY-MM-DD → 13/12/2026 */
export const fechaDia = (d: string) => d.slice(0, 10).split('-').reverse().join('/')

/** 1,250.50 (sin símbolo, para las columnas de importes). */
export const importe = (n: number) => new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
const cantidad = (q: number) => String(Math.round(q * 1000) / 1000)
const subtotal = (i: LineaTicket) => Math.round(i.qty * i.unit_price * 100) / 100

const texto = (t: string, o: Omit<Extract<Bloque, { tipo: 'texto' }>, 'tipo' | 'texto'> = {}): Bloque => ({ tipo: 'texto', texto: t, ...o })
const fila = (izq: string, der: string, o: Omit<Extract<Bloque, { tipo: 'fila' }>, 'tipo' | 'izq' | 'der'> = {}): Bloque => ({ tipo: 'fila', izq, der, ...o })
const linea: Bloque = { tipo: 'linea' }
const si = (cond: unknown, ...b: Bloque[]): Bloque[] => (cond ? b : [])

function cabecera(n: Negocio): Bloque[] {
  return [
    texto(n.name || 'La Constructora', { tam: 'doble', negrita: true, alinear: 'centro' }),
    ...si(n.ruc, texto(`RUC ${n.ruc}`, { alinear: 'centro' })),
    ...si(n.address, texto(n.address ?? '', { alinear: 'centro' })),
    ...si(n.phone, texto(`Tel. ${n.phone}`, { alinear: 'centro' })),
    linea,
  ]
}

function pie(n: Negocio, aviso: boolean): Bloque[] {
  return [
    ...si(aviso, { tipo: 'espacio' }, texto(NOTE_DISCLAIMER, { alinear: 'centro', negrita: true })),
    ...si(n.footer, { tipo: 'espacio' }, texto(n.footer ?? '', { alinear: 'centro' })),
  ]
}

/** Una línea por producto con su importe; debajo, cantidad × precio si no es 1. */
function items(lista: LineaTicket[], conUnidad = false): Bloque[] {
  return lista.flatMap(i => [
    fila(i.description, importe(subtotal(i))),
    ...si(i.qty !== 1, texto(`${cantidad(i.qty)}${conUnidad && i.unit ? ` ${i.unit}` : ''} x ${importe(i.unit_price)}`, { sangria: 2 })),
  ])
}

const anulado = (si_: boolean | undefined): Bloque[] => si(si_, texto('*** ANULADO ***', { tam: 'doble', negrita: true, alinear: 'centro' }), { tipo: 'espacio' })

/** Ticket de venta (también de un cambio o devolución, con lo devuelto en negativo). */
export function ticketVenta(v: VentaTicket, n: Negocio): Pagina {
  const cambio = v.items.some(i => i.qty < 0)
  const titulo = !cambio ? 'TICKET DE VENTA' : v.total < 0 ? 'DEVOLUCIÓN' : 'CAMBIO'
  const totalLabel = !cambio ? 'TOTAL' : v.total < 0 ? 'DEVUELTO' : 'DIFERENCIA'
  return [
    ...cabecera(n),
    ...anulado(v.anulada),
    fila(titulo, v.numero != null ? `#${v.numero}` : 'por sincronizar', { negrita: true }),
    fila(fechaHora(v.fecha), v.caja),
    ...si(v.cajero, texto(`Atendió: ${v.cajero}`)),
    ...si(v.cliente, texto(`Cliente: ${v.cliente}`)),
    ...si(v.documento, texto(`${v.documento?.length === 11 ? 'RUC' : 'DNI'}: ${v.documento}`)),
    linea,
    ...items(v.items),
    linea,
    fila(totalLabel, money(Math.abs(v.total)), { tam: 'doble', negrita: true }),
    texto(`Pago: ${v.pago}`),
    ...si(v.comprobante, texto(`Comprobante: ${v.comprobante}`)),
    ...pie(n, true),
  ]
}

/** Cotización (con desglose de IGV) o nota de venta (solo el total y la leyenda de que no es comprobante). */
export function ticketDocumento(d: DocumentoTicket, n: Negocio): Pagina {
  const cot = d.tipo === 'cotizacion'
  const { base, igv } = igvBreakdown(d.total)
  return [
    ...cabecera(n),
    ...anulado(d.anulado),
    fila(cot ? 'COTIZACIÓN' : 'NOTA DE VENTA', d.numero, { negrita: true }),
    texto(`Fecha: ${fechaHora(d.fecha)}`),
    ...si(cot && d.validaHasta, texto(`Válida hasta: ${fechaDia(d.validaHasta ?? '')}`)),
    ...si(!cot && d.pago, texto(`Pago: ${d.pago}${d.venta != null ? ` · venta #${d.venta}` : ''}`)),
    texto(`Cliente: ${d.cliente || '—'}`),
    ...si(d.documento, texto(`${d.documento?.length === 11 ? 'RUC' : 'DNI'}: ${d.documento}`)),
    ...si(d.direccion, texto(`Dirección: ${d.direccion}`)),
    ...si(d.celular, texto(`Celular: ${d.celular}`)),
    linea,
    ...items(d.items, true),
    linea,
    ...si(cot, fila('Op. gravada', importe(base)), fila('IGV (18%)', importe(igv))),
    fila('TOTAL', money(d.total), { tam: 'doble', negrita: true }),
    ...si(cot, { tipo: 'espacio' },
      texto(`Precios en soles, incluyen IGV.${d.validaHasta ? ` Válida hasta el ${fechaDia(d.validaHasta)}` : ''}; sujeta a stock disponible.`)),
    ...si(d.nota, { tipo: 'espacio' }, texto(d.nota ?? '')),
    ...pie(n, !cot),
  ]
}

/** Cierre de caja de un turno: ventas por medio de pago, gastos y efectivo esperado contra el contado. */
export function ticketCierre(c: CierreTicket, n: Negocio): Pagina {
  const d = Math.round(c.diferencia * 100) / 100
  return [
    texto(n.name || 'La Constructora', { negrita: true, alinear: 'centro' }),
    texto('CIERRE DE CAJA', { tam: 'doble', negrita: true, alinear: 'centro' }),
    linea,
    fila('Caja', c.caja),
    fila('Día', fechaDia(c.dia)),
    fila('Turno', c.turno),
    fila('Cerró', `${c.cerro} · ${fechaHora(c.cerradoEn).slice(-5)}`),
    linea,
    fila(`Ventas (${c.ventas})`, importe(c.totalVentas), { negrita: true }),
    ...c.porMedio.map(([m, v]) => fila(`  ${m}`, importe(v))),
    fila('Gastos', `-${importe(c.gastos)}`),
    linea,
    fila('Efectivo esperado', importe(c.esperado)),
    fila('Efectivo contado', importe(c.contado), { negrita: true }),
    fila(d === 0 ? 'CUADRA' : d > 0 ? 'SOBRA' : 'FALTA', money(Math.abs(d)), { tam: 'alto', negrita: true }),
    ...si(c.nota, { tipo: 'espacio' }, texto(`Nota: ${c.nota}`)),
    { tipo: 'espacio', alto: 2 },
    texto('Firma: ______________________'),
  ]
}

export interface ComprobanteTicket {
  tipo: 'boleta' | 'factura'
  serie: string
  numero: number
  ruc: string                      // del emisor (la tienda), por si los datos del negocio no lo tienen
  fecha: string                    // YYYY-MM-DD
  hora?: string | null             // 10:32:00
  cliente?: string | null
  tipoDoc?: string | null          // catálogo 06 de SUNAT: 1 DNI, 4 CE, 6 RUC, 7 pasaporte
  documento?: string | null
  venta?: number | (number | null)[] | null   // varias: un comprobante por varias ventas
  items: LineaTicket[]
  opGravada?: number | null
  igv?: number | null
  total: number
  valorResumen?: string | null
}

const DOC_LABEL: Record<string, string> = { '1': 'DNI', '4': 'C.E.', '6': 'RUC', '7': 'Pasaporte' }

/**
 * Boleta o factura emitida en SOL, impresa desde su XML (el que se bajó de SOL): mismos datos que el PDF de SUNAT, con
 * el valor resumen. No lleva la leyenda de «no válido como comprobante»: este sí lo es.
 */
export function ticketComprobante(c: ComprobanteTicket, n: Negocio): Pagina {
  const venta = c.venta == null ? '' : etiquetaVentas([c.venta].flat())
  const nombre = c.tipo === 'factura' ? 'factura electrónica' : 'boleta de venta electrónica'
  const doc = c.documento ? `${DOC_LABEL[c.tipoDoc ?? ''] ?? (c.documento.length === 11 ? 'RUC' : 'DNI')}: ${c.documento}` : null
  return [
    ...cabecera({ ...n, ruc: n.ruc || c.ruc }),
    texto(nombre.toUpperCase(), { alinear: 'centro', negrita: true }),
    texto(`${c.serie}-${c.numero}`, { tam: 'doble', negrita: true, alinear: 'centro' }),
    linea,
    texto(`Fecha de emisión: ${fechaDia(c.fecha)}${c.hora ? ` ${c.hora.slice(0, 5)}` : ''}`),
    ...si(c.cliente, texto(`${c.tipo === 'factura' ? 'Razón social' : 'Cliente'}: ${c.cliente}`)),
    ...si(doc, texto(doc ?? '')),
    ...si(venta, texto(`${venta.charAt(0).toUpperCase()}${venta.slice(1)}`)),
    linea,
    ...items(c.items),
    linea,
    ...si(c.opGravada != null, fila('Op. gravada', importe(c.opGravada ?? 0))),
    ...si(c.igv != null, fila('IGV', importe(c.igv ?? 0))),
    fila('TOTAL', money(c.total), { tam: 'doble', negrita: true }),
    { tipo: 'espacio' },
    ...si(c.valorResumen, texto(`Valor resumen: ${c.valorResumen}`, { alinear: 'centro' })),
    texto(`Representación impresa de la ${nombre}. Consulte su validez en SUNAT Virtual: www.sunat.gob.pe`, { alinear: 'centro' }),
    ...pie(n, false),
  ]
}

/** Ticket de prueba: para elegir la página de códigos (acentos) y las columnas (la regla debe llenar el ancho). */
export function ticketPrueba(f: Formato & { modo: string; cortar: boolean }, n: Negocio, ahora = new Date().toISOString()): Pagina {
  const regla = Array.from({ length: f.columnas }, (_, i) => String((i + 1) % 10)).join('')
  return [
    ...cabecera(n),
    texto('PRUEBA DE TICKETERA', { tam: 'doble', negrita: true, alinear: 'centro' }),
    { tipo: 'espacio' },
    texto('Acentos: áéíóú ÁÉÍÓÚ ñÑ ¿¡ ü °'),
    texto(`Regla de ${f.columnas} columnas:`),
    texto(regla),
    fila('Codo PVC 1/2" (ejemplo)', importe(3)),
    texto('2 x 1.50', { sangria: 2 }),
    texto('Texto grande', { tam: 'doble', negrita: true }),
    texto('Doble alto', { tam: 'alto' }),
    linea,
    texto(`Página de códigos: ${f.paginaCodigos.toUpperCase()}`),
    texto(`Conexión: ${f.modo} · ${f.cortar ? 'corta el papel' : 'sin cortador'}`),
    texto(fechaHora(ahora)),
    { tipo: 'espacio' },
    texto('Si los acentos salen mal, cambie la página de códigos. Si la regla no llena una línea o se parte en dos, cambie las columnas.', { alinear: 'centro' }),
  ]
}

/** Repite cada ticket `n` veces (copias). */
export const copias = (paginas: Pagina[], n: number): Pagina[] => paginas.flatMap(p => Array.from({ length: Math.max(1, n) }, () => p))
