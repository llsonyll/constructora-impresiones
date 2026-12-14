/**
 * «Emitir comprobante»: lo que el cliente pide en caja (boleta o factura, sin datos, con DNI o con RUC, y a qué
 * WhatsApp se le manda) y el mensaje para enviárselo. Puro (sin React ni Supabase): se prueba en comprobante.test.ts.
 */
import { rucValido } from '../documents/ruc.ts'

export type ReceiptKind = 'boleta' | 'factura'
/** Con qué documento se identifica al cliente. La factura siempre va con RUC. */
export type DocKind = 'ninguno' | 'dni' | 'ruc'

export const RECEIPT_KIND_LABEL: Record<ReceiptKind, string> = { boleta: 'Boleta', factura: 'Factura' }
export const DOC_KIND_LABEL: Record<DocKind, string> = { ninguno: 'Sin datos', dni: 'DNI', ruc: 'RUC' }

/** Desde S/ 700 la boleta debe identificar al cliente (DNI, CE o pasaporte). */
export const BOLETA_DOC_DESDE = 700

/** Formulario tal como lo llena el cajero (textos sin limpiar). */
export interface ReceiptForm {
  type: ReceiptKind
  docKind: DocKind
  doc: string
  name: string
  phone: string
}

/** Pedido ya limpio: lo que se guarda en la venta y en la tarjeta. */
export interface ReceiptRequest {
  receipt_type: ReceiptKind
  customer_doc: string | null
  customer_name: string | null
  phone: string | null
}

export const EMPTY_FORM: ReceiptForm = { type: 'boleta', docKind: 'ninguno', doc: '', name: '', phone: '' }

/** Documento que corresponde al número: 11 dígitos es RUC, 8 es DNI. */
export const docKindOf = (doc: string | null | undefined): DocKind => {
  const d = (doc ?? '').replace(/\D/g, '')
  return d.length === 11 ? 'ruc' : d.length === 8 ? 'dni' : 'ninguno'
}

/** Formulario a partir de un pedido guardado (para editarlo). */
export function formOf(r: (Omit<Partial<ReceiptRequest>, 'receipt_type'> & { receipt_type?: ReceiptKind | null }) | null | undefined): ReceiptForm {
  if (!r) return EMPTY_FORM
  const docKind = docKindOf(r.customer_doc)
  return {
    type: r.receipt_type ?? (docKind === 'ruc' ? 'factura' : 'boleta'),
    docKind, doc: docKind === 'ninguno' ? '' : r.customer_doc ?? '', name: r.customer_name ?? '', phone: r.phone ?? '',
  }
}

/** WhatsApp de Perú: 9 dígitos que empiezan con 9; acepta espacios, guiones y el +51 delante. */
export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('51')) d = d.slice(2)
  return /^9\d{8}$/.test(d) ? d : null
}

/** 987654321 → "987 654 321". */
export const fmtPhone = (p: string) => (/^\d{9}$/.test(p) ? `${p.slice(0, 3)} ${p.slice(3, 6)} ${p.slice(6)}` : p)

/** Al cambiar a factura, el documento pasa a RUC; con RUC no hay boleta «sin datos». */
export function setType(f: ReceiptForm, type: ReceiptKind): ReceiptForm {
  return { ...f, type, docKind: type === 'factura' ? 'ruc' : f.docKind, doc: type === 'factura' && f.docKind !== 'ruc' ? '' : f.doc }
}
export function setDocKind(f: ReceiptForm, docKind: DocKind): ReceiptForm {
  if (f.type === 'factura' && docKind !== 'ruc') return f
  return { ...f, docKind, doc: docKind === f.docKind ? f.doc : '' }
}

export type CheckResult = { ok: true; value: ReceiptRequest; warning: string } | { ok: false; error: string }

/**
 * Valida el formulario. `total` (de la venta) solo sirve para avisar que una boleta desde S/ 700 debe llevar DNI:
 * es un aviso, no bloquea (el cliente puede darlo después).
 */
export function checkReceipt(f: ReceiptForm, total?: number): CheckResult {
  const doc = f.doc.replace(/\D/g, '')
  const name = f.name.trim().replace(/\s+/g, ' ')
  if (f.type === 'factura' && f.docKind !== 'ruc') return { ok: false, error: 'La factura va con RUC.' }
  if (f.docKind === 'dni' && !/^\d{8}$/.test(doc)) return { ok: false, error: 'El DNI tiene 8 dígitos.' }
  if (f.docKind === 'ruc' && !/^\d{11}$/.test(doc)) return { ok: false, error: 'El RUC tiene 11 dígitos.' }
  if (f.docKind === 'ruc' && !rucValido(doc)) return { ok: false, error: 'El RUC no es válido: revisa los 11 dígitos.' }
  let phone: string | null = null
  if (f.phone.trim()) {
    phone = normalizePhone(f.phone)
    if (!phone) return { ok: false, error: 'El WhatsApp tiene 9 dígitos y empieza con 9.' }
  }
  const warning = f.type === 'boleta' && f.docKind === 'ninguno' && total != null && total >= BOLETA_DOC_DESDE
    ? `Desde S/ ${BOLETA_DOC_DESDE} la boleta debe llevar el DNI del cliente.` : ''
  return {
    ok: true, warning,
    value: { receipt_type: f.type, customer_doc: f.docKind === 'ninguno' ? null : doc, customer_name: name || null, phone },
  }
}

/** Resumen corto para el ticket y la tarjeta: "Factura · RUC 20123456789 · Ferretería Sur". */
export function describeReceipt(r: { receipt_type: ReceiptKind | null; customer_doc: string | null; customer_name: string | null }) {
  const kind = docKindOf(r.customer_doc)
  return [
    r.receipt_type ? RECEIPT_KIND_LABEL[r.receipt_type] : 'Boleta o factura',
    kind === 'ninguno' ? 'sin datos' : `${DOC_KIND_LABEL[kind]} ${r.customer_doc}`,
    r.customer_name,
  ].filter(Boolean).join(' · ')
}

/** Mensaje de WhatsApp para el cliente. Sin comprobante registrado todavía, solo el saludo. */
export function receiptMessage(o: {
  name: string | null; business: string | null
  receipt: { type: ReceiptKind; label: string } | null
  total: number | null
}) {
  const hola = `Hola${o.name ? ` ${o.name.split(' ')[0]}` : ''}`
  const de = o.business ? ` de ${o.business}` : ''
  if (!o.receipt) return `${hola}, le escribimos${de} por su comprobante de pago.`
  const monto = o.total != null ? ` por S/ ${o.total.toFixed(2)}` : ''
  return `${hola}, le enviamos su ${RECEIPT_KIND_LABEL[o.receipt.type].toLowerCase()} electrónica ${o.receipt.label}${de}${monto}. ¡Gracias por su compra!`
}
