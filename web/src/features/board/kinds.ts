import { ClipboardList, FileText, HandCoins, ListChecks, ListTodo, PackagePlus, PackageX, ReceiptText, StickyNote, Truck, type LucideIcon } from 'lucide-react'
import type { CardKind } from './board'

/** Campos que pide cada tipo de tarjeta, además del título. */
export type CardField = 'person' | 'amount' | 'product' | 'qty' | 'location' | 'provider' | 'po' | 'receipt'

export interface KindMeta {
  label: string
  icon: LucideIcon
  placeholder: string
  fields: CardField[]
  /** Botón para darla por hecha y su participio ("Entregado"). */
  doneAction: string
  done: string
  /** Ayuda corta debajo del formulario. */
  hint?: string
}

export const KIND: Record<CardKind, KindMeta> = {
  tarea: {
    label: 'Tarea', icon: ListTodo,
    placeholder: 'Ej. Limpiar la vitrina de herramientas', fields: [], doneAction: 'Hecho', done: 'Hecho',
  },
  nota: {
    label: 'Nota', icon: StickyNote,
    placeholder: 'Ej. La copiadora 2 atasca con papel grueso', fields: [], doneAction: 'Archivar', done: 'Archivada',
  },
  falta: {
    label: 'Falta producto', icon: PackageX,
    placeholder: 'Ej. Silicona transparente', fields: ['product', 'qty', 'person'], doneAction: 'Ya hay', done: 'Ya hay',
    hint: 'Queda también en Proveedores › Faltantes y se cierra sola cuando llega en una orden recibida.',
  },
  vuelto: {
    label: 'Vuelto pendiente', icon: HandCoins,
    placeholder: 'Ej. Vuelto de la compra de pintura', fields: ['person', 'amount'], doneAction: 'Entregado', done: 'Entregado',
  },
  reponer: {
    label: 'Reponer estante', icon: PackagePlus,
    placeholder: 'Ej. Reponer cinta aislante', fields: ['product', 'qty', 'location'], doneAction: 'Repuesto', done: 'Repuesto',
  },
  contar: {
    label: 'Contar', icon: ListChecks,
    placeholder: 'Ej. Contar tornillos del E1', fields: ['product', 'location'], doneAction: 'Contado', done: 'Contado',
  },
  recibir: {
    label: 'Recibir pedido', icon: Truck,
    placeholder: 'Ej. Llega el pedido de pinturas', fields: ['provider', 'po'], doneAction: 'Recibido', done: 'Recibido',
    hint: 'Con una orden enlazada, se cierra sola al recibirla.',
  },
  cotizar: {
    label: 'Hacer cotización', icon: FileText,
    placeholder: 'Ej. Cotizar materiales para techo', fields: ['person'], doneAction: 'Emitida', done: 'Emitida',
    hint: 'Desde la tarjeta, «Hacer cotización» abre el editor con el cliente y la cierra al guardarla.',
  },
  orden: {
    label: 'Orden de compra', icon: ClipboardList,
    placeholder: 'Ej. Pedir cemento a Distribuidora Sur', fields: ['provider', 'po'], doneAction: 'Enviada', done: 'Enviada',
    hint: 'Desde la tarjeta, «Crear orden» la arma con el proveedor; se cierra sola al enviarla o recibirla.',
  },
  comprobante: {
    label: 'Emitir comprobante', icon: ReceiptText,
    placeholder: 'Ej. Boleta de la compra de pintura', fields: ['receipt'], doneAction: 'Emitido', done: 'Emitido',
    hint: 'Las que se piden al cobrar en Ventas quedan enlazadas a la venta: se cierran solas al registrar su boleta o '
      + 'factura (con WhatsApp, al enviársela al cliente).',
  },
}

/** Orden en que se ofrecen al anotar: lo más común primero. */
export const KINDS: CardKind[] = ['tarea', 'nota', 'falta', 'vuelto', 'reponer', 'contar', 'recibir', 'cotizar', 'comprobante', 'orden']
