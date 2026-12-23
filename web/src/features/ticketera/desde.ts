// Datos del sistema → datos de los tickets (con los nombres ya traducidos). Ver tickets.ts.
import { localDb } from '@/db/local'
import { supabase } from '@/lib/supabase'
import { CAJA_LABEL } from '@/lib/caja'
import { flushOutbox } from '@/features/pos/sync'
import { PAYMENT_LABEL, SHIFT_LABEL, type DaySale } from '@/features/sales/api'
import { RECEIPT_LABEL, docNumber, receiptNumber, type Doc } from '@/features/documents/api'
import type { CashClosure } from '@/features/cash/api'
import type { PaymentMethod, PendingSale } from '@/types/domain'
import type { Impresion } from './TicketeraProvider'
import type { ComprobanteSol } from '@/features/documents/coincidencias'
import { ticketCierre, ticketComprobante, ticketDocumento, ticketVenta, type Negocio } from './tickets'

/** Venta del día (*Hoy*) o recién cobrada (cola del equipo) → ticket de venta. */
export function impresionVenta(s: DaySale | (PendingSale & { number?: number | null }), negocio: Negocio, cajero?: string | null): Impresion {
  const numero = s.number ?? null
  const items = s.items.map(i => ({ description: i.description, qty: i.qty, unit_price: i.unit_price }))
  const receipt = 'receipt' in s ? s.receipt : null
  return {
    tipo: 'venta',
    ref: s.id,
    titulo: numero != null ? `Ticket #${numero}` : 'Ticket de venta',
    paginas: [ticketVenta({
      numero, fecha: s.sold_at, caja: CAJA_LABEL[s.caja ?? 'ferreteria'], pago: PAYMENT_LABEL[s.payment_method],
      cajero, cliente: s.customer_name, documento: s.customer_doc, items, total: s.total,
      comprobante: receipt ? `${RECEIPT_LABEL[receipt.type]} ${receiptNumber(receipt)}` : null,
      anulada: 'status' in s && s.status === 'anulada',
    }, negocio)],
  }
}

/** Cotización o nota de venta → su ticket. */
export function impresionDocumento(d: Doc, negocio: Negocio): Impresion {
  const numero = docNumber(d)
  return {
    tipo: d.type,
    ref: d.id,
    titulo: numero,
    paginas: [ticketDocumento({
      tipo: d.type, numero, fecha: d.payload.sold_at ?? d.created_at, validaHasta: d.valid_until,
      cliente: d.customer_name, documento: d.customer_doc, direccion: d.payload.address, celular: d.payload.phone,
      pago: d.payload.payment_method ? PAYMENT_LABEL[d.payload.payment_method] : null, venta: d.payload.sale_number,
      items: d.payload.items, total: d.total, nota: d.payload.note, anulado: !!d.voided_at,
    }, negocio)],
  }
}

/** Cierre de un turno → su ticket. */
export function impresionCierre(c: CashClosure, negocio: Negocio, cerro: string): Impresion {
  return {
    tipo: 'cierre',
    ref: String(c.id),
    titulo: `Cierre ${CAJA_LABEL[c.caja]} · ${SHIFT_LABEL[c.shift]}`,
    paginas: [ticketCierre({
      caja: CAJA_LABEL[c.caja], dia: c.day, turno: SHIFT_LABEL[c.shift], cerro, cerradoEn: c.closed_at,
      ventas: c.sales_count, totalVentas: c.total_sales,
      porMedio: (Object.entries(c.by_method) as [PaymentMethod, number][]).sort((a, b) => b[1] - a[1]).map(([m, v]) => [PAYMENT_LABEL[m], v]),
      gastos: c.expenses, esperado: c.expected_cash, contado: c.counted_cash, diferencia: c.difference, nota: c.note,
    }, negocio)],
  }
}

/**
 * Número de una venta recién cobrada: espera unos segundos a que se sincronice (lo da el servidor). Sin internet,
 * o si tarda, null: el ticket sale «por sincronizar».
 */
export async function numeroDeVenta(id: string, esperaMs = 5000): Promise<number | null> {
  const fin = Date.now() + esperaMs
  while (Date.now() < fin) {
    if (!(await localDb.outbox.get(id))) {
      const { data } = await supabase.from('sales').select('number').eq('id', id).maybeSingle()
      return (data as { number: number | null } | null)?.number ?? null
    }
    if (!navigator.onLine) return null
    void flushOutbox()
    await new Promise(r => setTimeout(r, 400))
  }
  return null
}

/** Boleta o factura bajada de SOL (su XML) → su representación impresa. */
export function impresionComprobante(c: ComprobanteSol, negocio: Negocio, venta?: number | (number | null)[] | null): Impresion {
  const titulo = `${RECEIPT_LABEL[c.tipo]} ${c.serie}-${c.numero}`
  return {
    tipo: 'comprobante',
    ref: `${c.tipo}:${c.serie}-${c.numero}`,
    titulo,
    paginas: [ticketComprobante({
      tipo: c.tipo, serie: c.serie, numero: c.numero, ruc: c.rucEmisor, fecha: c.fecha, hora: c.hora,
      cliente: c.cliente.numDoc && /[1-9]/.test(c.cliente.numDoc) ? c.cliente.nombre : null,
      tipoDoc: c.cliente.tipoDoc, documento: c.cliente.numDoc && /[1-9]/.test(c.cliente.numDoc) ? c.cliente.numDoc : null,
      venta: venta ?? null,
      items: c.lineas.map(l => ({ description: l.descripcion, qty: l.cantidad, unit_price: l.precioUnitario })),
      opGravada: c.opGravada, igv: c.igv, total: c.total, valorResumen: c.valorResumen,
    }, negocio)],
  }
}
