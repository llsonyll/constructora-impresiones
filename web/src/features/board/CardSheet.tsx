import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ExternalLink, Lock, MessageCircle, ReceiptText, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import Sheet from '@/components/Sheet'
import { localDb } from '@/db/local'
import { useProductMatcher } from '@/hooks/use-product-search'
import { rankBy, withCode } from '@/lib/search'
import { segmentIdle } from '@/lib/chip'
import { cn } from '@/lib/utils'
import { useAuth } from '@/features/auth/AuthProvider'
import { addDays, dayKey } from '@/features/agenda/agenda'
import { useLocations } from '@/features/locations/api'
import { isOpenPo, poLabel, usePurchaseOrders, useProviderList, whatsappUrl } from '@/features/providers/api'
import { fetchSale, type DaySale } from '@/features/sales/api'
import SolReceiptSheet from '@/features/documents/SolReceiptSheet'
import { RECEIPT_LABEL, type ReceiptType } from '@/features/documents/api'
import { useTicketera } from '@/features/ticketera/TicketeraProvider'
import { money } from '@/lib/format'
import type { Product, Role } from '@/types/domain'
import { type Card, type CardKind, type CardStatus, STATUSES, STATUS_LABEL, fmtQty } from './board'
import { type CardField, KIND, KINDS } from './kinds'
import { friendlyBoardError, useDeleteCard, usePatchCard, useSaveCard, useStaff } from './api'
import { RECEIPT_KIND_LABEL, checkReceipt, formOf, receiptMessage } from './comprobante'
import ReceiptFields from './ReceiptFields'
import Aviso from '@/components/Aviso'

/** Llega a la cotización nueva desde una tarjeta «Hacer cotización». */
export interface QuoteFromCard { id: string; customer: string | null; note: string | null }

const input = 'min-h-11 w-full min-w-0 rounded-lg border bg-tarjeta px-3 py-2 text-base disabled:bg-relleno-suave disabled:text-tinta-3 sm:text-sm'
const NO_PRODUCTS: Product[] = []
const canBuy = (r: Role | undefined) => r === 'admin' || r === 'almacen'
const canQuote = (r: Role | undefined) => r === 'admin' || r === 'cajero'

function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return <label className={cn('block text-sm', className)}><span className="mb-1 block text-xs text-tinta-suave">{label}</span>{children}</label>
}

interface Props {
  card: Card | null
  /** Tipo con que se abre una tarjeta nueva. */
  kind?: CardKind
  onClose: () => void
}

/** Anotar o editar una tarjeta del tablero. Quien no la anotó (y no es admin) solo la mueve de estado o la toma. */
export default function CardSheet({ card, kind = 'tarea', onClose }: Props) {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const role = profile?.role
  const me = profile?.id ?? ''
  const { data: staff = [] } = useStaff()
  const products = useLiveQuery(() => localDb.products.toArray(), [], NO_PRODUCTS)
  const { data: locations = [] } = useLocations()
  const save = useSaveCard()
  const patch = usePatchCard()
  const remove = useDeleteCard()
  const ticketera = useTicketera()
  // Boleta o factura de la venta de la tarjeta: se registra desde aquí con la misma hoja que en «Hoy».
  const [solSale, setSolSale] = useState<DaySale | null>(null)
  const [solTipo, setSolTipo] = useState<ReceiptType>('boleta')
  const [loadingSale, setLoadingSale] = useState(false)

  const [initial] = useState(() => ({
    kind: card?.kind ?? kind, title: card?.title ?? '', details: card?.details ?? '',
    visibility: card?.visibility ?? 'equipo', assignee_id: card?.assignee_id ?? '', urgent: card?.urgent ?? false,
    due_date: card?.due_date ?? '', person: card?.person ?? '', amount: card?.amount != null ? String(card.amount) : '',
    product_id: card?.product_id ?? null as string | null, qty: card?.qty != null ? fmtQty(card.qty) : '',
    location_code: card?.location_code ?? '', provider_id: card?.provider_id ?? '', purchase_order_id: card?.purchase_order_id ?? '',
    receipt: formOf(card?.kind === 'comprobante' ? { receipt_type: card.receipt_type, customer_doc: card.customer_doc, customer_name: card.person, phone: card.phone } : null),
  }))
  const [f, setF] = useState(initial)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(s => ({ ...s, [k]: v }))
  const dirty = JSON.stringify(f) !== JSON.stringify(initial)
  const requestClose = () => { if (!dirty || confirm('Tienes cambios sin guardar. ¿Descartarlos?')) onClose() }
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const K = KIND[f.kind]
  const has = (field: CardField) => K.fields.includes(field)
  const canEdit = !card || card.created_by === me || role === 'admin'
  const canDelete = !!card && (card.created_by === me || (role === 'admin' && card.visibility === 'equipo'))
  const product = products.find(p => p.id === f.product_id)
  const today = dayKey()
  const receiptCheck = f.kind === 'comprobante' ? checkReceipt(f.receipt, card?.sale_total ?? undefined) : null

  // Producto: búsqueda en el catálogo del equipo (funciona para todos los roles y sin internet).
  const [query, setQuery] = useState('')
  const textScore = useProductMatcher(query)
  const results = useMemo(() => {
    if (query.trim().length < 2) return []
    return rankBy(products.filter(p => p.track_stock), withCode(query, textScore)).slice(0, 6)
  }, [products, query, textScore])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (receiptCheck && !receiptCheck.ok) return setError(receiptCheck.error)
    const receipt = receiptCheck?.ok ? receiptCheck.value : null
    const title = f.title.trim() || (f.kind === 'falta' ? product?.name ?? ''
      : receipt ? `${RECEIPT_KIND_LABEL[receipt.receipt_type]}${receipt.customer_name ? ` para ${receipt.customer_name}` : ''}` : '')
    if (!title) return setError('Escribe de qué se trata.')
    const qty = f.qty.trim() ? Number(f.qty.replace(',', '.')) : null
    if (qty != null && !(qty > 0)) return setError('La cantidad debe ser mayor que 0.')
    const amount = f.amount.trim() ? Number(f.amount.replace(',', '.')) : null
    if (amount != null && !(amount >= 0)) return setError('Revisa el monto.')
    const loc = f.location_code.trim() ? locations.find(l => l.code === f.location_code.trim().toUpperCase()) : null
    if (f.location_code.trim() && !loc) return setError(`No existe la ubicación ${f.location_code.trim().toUpperCase()}.`)
    // Solo se guardan los campos del tipo elegido.
    const keep = <T,>(field: CardField, v: T) => (has(field) ? v : null)
    try {
      await save.mutateAsync({
        id: card?.id, kind: f.kind, title, details: f.details,
        visibility: f.kind === 'falta' ? 'equipo' : f.visibility, assignee_id: f.assignee_id || null, urgent: f.urgent,
        due_date: f.due_date || null, person: receipt ? receipt.customer_name : keep('person', f.person), amount: keep('amount', amount),
        receipt_type: receipt?.receipt_type ?? null, customer_doc: receipt?.customer_doc ?? null, phone: receipt?.phone ?? null,
        product_id: keep('product', f.product_id), qty: keep('qty', qty), location_id: keep('location', loc?.id ?? null),
        provider_id: keep('provider', f.provider_id || null), purchase_order_id: keep('po', f.purchase_order_id || null),
      })
      if (!card) toast.success(f.kind === 'falta' ? 'Anotado: también quedó en Faltantes' : 'Anotado en el tablero')
      onClose()
    } catch (err) { setError(friendlyBoardError(err)) }
  }

  async function move(status: CardStatus) {
    if (!card || status === card.status) return
    // Empezar una que era de cualquiera: queda para quien la empezó.
    const assignee_id = status === 'en_curso' && card.assignee_id == null ? me : undefined
    try { await patch.mutateAsync({ id: card.id, status, assignee_id }); onClose() } catch (err) { setError(friendlyBoardError(err)) }
  }
  async function take() {
    if (!card) return
    try { await patch.mutateAsync({ id: card.id, assignee_id: me }); toast.success('Te la asignaste'); onClose() } catch (err) { setError(friendlyBoardError(err)) }
  }
  async function openSol(tipo: ReceiptType) {
    if (!card?.sale_id) return
    setSolTipo(tipo)
    setLoadingSale(true)
    setError('')
    try {
      const sale = await fetchSale(card.sale_id)
      if (sale) setSolSale(sale)
      else setError('Solo quien cobró la venta o el administrador puede registrar su boleta o factura.')
    } catch (err) { setError(friendlyBoardError(err)) } finally { setLoadingSale(false) }
  }
  /** Enviado por WhatsApp con el comprobante ya registrado: la tarjeta queda hecha. */
  function onWhatsApp() {
    if (!card?.document_id || card.status === 'hecho') return
    // Después del toque: si la hoja se cierra durante el clic, el enlace ya no abre WhatsApp.
    setTimeout(() => patch.mutate({ id: card.id, status: 'hecho' }, {
      onSuccess: () => { toast.success('Comprobante enviado ✓'); onClose() },
      onError: err => setError(friendlyBoardError(err)),
    }), 300)
  }
  async function onDelete() {
    if (!card) return
    try { await remove.mutateAsync(card.id); toast.success('Quitada del tablero'); onClose() } catch (err) { setError(friendlyBoardError(err)) }
  }

  // Atajos a la pantalla donde se hace la tarea.
  const actions: ReactNode[] = []
  if (card) {
    const link = (to: string, label: string, state?: unknown) => (
      <Link key={label} to={to} state={state} className="flex min-h-11 items-center gap-1.5 rounded-lg border bg-tarjeta px-3 text-sm text-marca-800">
        <ExternalLink className="size-4" />{label}
      </Link>
    )
    if (card.kind === 'falta' && canBuy(role)) actions.push(link('/proveedores?tab=faltantes', 'Ver en Faltantes'))
    if (card.kind === 'contar' && canBuy(role))
      actions.push(card.location_id ? link(`/inventario/ubicaciones/${card.location_id}/contar`, `Contar ${card.location_code ?? 'casillero'}`) : link('/inventario/conteo', 'Abrir conteo'))
    if ((card.kind === 'recibir' || card.kind === 'orden') && card.purchase_order_id && card.po_number != null && canBuy(role))
      actions.push(link(`/proveedores/ordenes/${card.purchase_order_id}`, `Abrir ${poLabel(card.po_number)}`))
    if (card.kind === 'orden' && !card.purchase_order_id && card.status !== 'hecho' && canBuy(role))
      actions.push(link(`/proveedores/ordenes/nueva?tarjeta=${card.id}${card.provider_id ? `&proveedor=${card.provider_id}` : ''}`, 'Crear orden'))
    if (card.kind === 'cotizar' && canQuote(role)) {
      if (card.document_id) actions.push(link(`/documentos/${card.document_id}`, `Ver ${card.doc_label ?? 'cotización'}`))
      else if (card.status !== 'hecho') actions.push(
        <button key="cot" type="button" className="flex min-h-11 items-center gap-1.5 rounded-lg border bg-tarjeta px-3 text-sm text-marca-800"
                onClick={() => navigate('/documentos/cotizacion/nueva', { state: { fromCard: { id: card.id, customer: card.person, note: card.details } satisfies QuoteFromCard } })}>
          <ExternalLink className="size-4" />Hacer cotización
        </button>,
      )
    }
  }

  if (card?.kind === 'comprobante') {
    const btn = 'flex min-h-11 items-center gap-1.5 rounded-lg border bg-tarjeta px-3 text-sm text-marca-800'
    if (card.sale_id && !card.document_id && card.status !== 'hecho' && canQuote(role)) actions.push(
      // Boleta y factura van por separado (la factura exige cliente); si el cliente no dijo cuál, las dos.
      ...(card.receipt_type ? [card.receipt_type] : (['boleta', 'factura'] as const)).map(t => (
        <button key={`sol-${t}`} type="button" onClick={() => void openSol(t)} disabled={loadingSale} className={btn}>
          <ReceiptText className="size-4" />{loadingSale && solTipo === t ? 'Abriendo la venta…' : `Registrar ${RECEIPT_LABEL[t].toLowerCase()}`}
        </button>
      )),
    )
    const wa = whatsappUrl(card.phone, receiptMessage({
      name: card.person, business: ticketera.negocio?.name || null, total: (card.document_id ? card.doc_total : null) ?? card.sale_total,
      receipt: card.document_id && card.doc_label && (card.doc_type === 'boleta' || card.doc_type === 'factura')
        ? { type: card.doc_type, label: card.doc_label } : null,
    }))
    if (wa) actions.push(
      <a key="wa" href={wa} target="_blank" rel="noreferrer" onClick={onWhatsApp} className={btn}>
        <MessageCircle className="size-4" />{card.document_id ? `Enviar ${card.doc_label ?? 'comprobante'} por WhatsApp` : 'Escribir por WhatsApp'}
      </a>,
    )
  }

  const needText = card?.kind === 'falta' && card.need_status && (
    card.need_status === 'pendiente'
      ? card.need_po_number != null ? `Faltante pedido en ${poLabel(card.need_po_number)}` : 'Faltante pendiente de pedir'
      : card.need_status === 'atendido' ? 'Faltante atendido' : 'Faltante descartado'
  )
  const byName = (id: string | null) => staff.find(s => s.id === id)?.full_name || 'alguien'
  const title = card ? K.label : 'Anotar en el tablero'

  return (<>
    <Sheet onClose={requestClose} label={title} dismissible={!dirty} className="sm:max-w-lg" hidden={!!solSale}>
      <div className="mb-2 flex items-center pt-2">
        <h2 className="flex-1 text-lg font-semibold">{title}</h2>
        <button onClick={requestClose} aria-label="Cerrar" className="-mr-2 grid size-11 place-items-center text-xl">✕</button>
      </div>

      {card && (
        <div className="mb-3 space-y-2">
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-relleno-fuerte p-1" role="group" aria-label="Estado">
            {STATUSES.map(s => (
              <button key={s} type="button" onClick={() => move(s)} disabled={patch.isPending} aria-pressed={card.status === s}
                      className={cn('min-h-11 rounded-md text-sm font-medium', card.status === s ? 'bg-elegida text-marca-800 shadow' : segmentIdle)}>
                {s === 'hecho' ? K.done : STATUS_LABEL[s]}
              </button>
            ))}
          </div>
          {card.status === 'hecho' && card.done_at && (
            <p className="text-xs text-tinta-suave">{K.done} por {byName(card.done_by)} el {new Date(card.done_at).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' })}</p>
          )}
          {needText && <p className="text-xs font-medium text-tinta-2">{needText}</p>}
          {card.kind === 'comprobante' && card.sale_id && (
            <p className="text-xs text-marca-800">
              {card.sale_number != null ? `Venta #${card.sale_number} · ${money(card.sale_total ?? 0)}` : 'Venta cobrada por otra persona (la ve quien la cobró y el administrador)'}
              {card.document_id ? ` · ${card.doc_label ?? 'comprobante'} registrada${card.phone && card.status !== 'hecho' ? ': falta enviarla por WhatsApp (adjunte el PDF de SOL en el chat)' : ''}`
                : ' · sin boleta ni factura registrada'}
            </p>
          )}
          {(actions.length > 0 || (card.assignee_id == null && card.status !== 'hecho')) && (
            <div className="flex flex-wrap gap-2">
              {card.assignee_id == null && card.status !== 'hecho' && (
                <button type="button" onClick={take} disabled={patch.isPending} className="min-h-11 rounded-lg border bg-tarjeta px-3 text-sm">Me la llevo</button>
              )}
              {actions}
            </div>
          )}
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-3 pb-2">
        <fieldset disabled={!canEdit} className="space-y-3">
          {/* Tipo: una "falta" no cambia de tipo después de anotada (su faltante ya existe). */}
          {canEdit && <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Tipo">
            {KINDS.map(k => {
              const M = KIND[k], on = f.kind === k
              const locked = !!card && (card.kind === 'falta' || k === 'falta' || !!card.sale_id) && k !== card.kind
              return (
                <button key={k} type="button" onClick={() => set('kind', k)} aria-pressed={on} disabled={locked}
                        className={cn('flex min-h-11 items-center gap-1.5 rounded-lg border px-2 text-left text-xs leading-tight disabled:opacity-40',
                                      on ? 'border-marca-700 bg-marca-100 font-medium text-marca-800' : 'bg-tarjeta hover:bg-relleno-suave')}>
                  <M.icon className="size-4 shrink-0" />{M.label}
                </button>
              )
            })}
          </div>}

          {has('product') && (
            <div className="space-y-1">
              <span className="block text-xs text-tinta-suave">Producto del catálogo (opcional)</span>
              {product ? (
                <div className="flex items-center gap-2 rounded-lg border bg-relleno-suave p-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{product.name}</div>
                    <div className="text-xs text-tinta-suave">
                      {product.sku} · stock {product.stock} {product.unit}{product.locations?.length ? ` · ${product.locations.join(', ')}` : ''}
                    </div>
                  </div>
                  <button type="button" onClick={() => set('product_id', null)} className="min-h-11 shrink-0 rounded border px-2 text-xs">Quitar</button>
                </div>
              ) : (
                <div className="relative">
                  <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar nombre, SKU o código" className={input} />
                  {results.length > 0 && (
                    <ul className="absolute inset-x-0 top-12 z-10 max-h-64 divide-y overflow-y-auto rounded-lg border bg-elevada shadow-lg">
                      {results.map(p => (
                        <li key={p.id}>
                          <button type="button" className="w-full p-3 text-left hover:bg-relleno"
                                  onClick={() => {
                                    setF(s => ({ ...s, product_id: p.id, title: s.title || p.name,
                                                 location_code: s.location_code || (has('location') ? p.locations?.[0] ?? '' : '') }))
                                    setQuery('')
                                  }}>
                            <span className="block truncate text-sm">{p.name}</span>
                            <span className="text-xs text-tinta-suave">{p.sku} · stock {p.stock} {p.unit}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {has('receipt') && <ReceiptFields value={f.receipt} onChange={v => set('receipt', v)} />}
          {receiptCheck?.ok && receiptCheck.warning && <Aviso>{receiptCheck.warning}</Aviso>}

          <Field label={f.kind === 'falta' ? 'Qué falta' : f.kind === 'nota' ? 'Nota' : f.kind === 'comprobante' ? 'Título (opcional)' : 'Qué hay que hacer'}>
            <input className={input} value={f.title} onChange={e => set('title', e.target.value)} placeholder={K.placeholder} autoFocus={!card} maxLength={200} />
          </Field>

          {(has('person') || has('amount') || has('qty') || has('location')) && (
            <div className="grid grid-cols-2 gap-3">
              {has('person') && (
                <Field label={f.kind === 'vuelto' ? 'A quién' : f.kind === 'falta' ? 'Lo pidió (cliente, opcional)' : 'Cliente'} className={has('amount') ? '' : 'col-span-2'}>
                  <input className={input} value={f.person} onChange={e => set('person', e.target.value)} />
                </Field>
              )}
              {has('amount') && (
                <Field label="Monto (S/)">
                  <input className={input} value={f.amount} onChange={e => set('amount', e.target.value)} inputMode="decimal" />
                </Field>
              )}
              {has('qty') && (
                <Field label={`Cantidad${product ? ` (${product.unit})` : ''}`}>
                  <input className={input} value={f.qty} onChange={e => set('qty', e.target.value)} inputMode="decimal" />
                </Field>
              )}
              {has('location') && (
                <Field label="Ubicación">
                  <input className={input} value={f.location_code} onChange={e => set('location_code', e.target.value.toUpperCase())}
                         list="board-locations" placeholder="E1-N2" autoCapitalize="characters" />
                  <datalist id="board-locations">{locations.filter(l => l.active).map(l => <option key={l.id} value={l.code} />)}</datalist>
                </Field>
              )}
            </div>
          )}

          {(has('provider') || has('po')) && canBuy(role) && (
            <PurchaseFields providerId={f.provider_id} poId={f.purchase_order_id} withPo={has('po')}
                            onProvider={v => setF(s => ({ ...s, provider_id: v, purchase_order_id: '' }))} onPo={(po, prov) => setF(s => ({ ...s, purchase_order_id: po, provider_id: prov || s.provider_id }))} />
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Para quién">
              <select className={input} value={f.assignee_id} onChange={e => set('assignee_id', e.target.value)}>
                <option value="">Cualquiera</option>
                {staff.map(s => <option key={s.id} value={s.id}>{s.full_name || 'Sin nombre'}{s.id === me ? ' (yo)' : ''}</option>)}
              </select>
            </Field>
            <Field label="Para cuándo">
              <input type="date" className={input} value={f.due_date} onChange={e => set('due_date', e.target.value)} />
            </Field>
          </div>
          {canEdit && <div className="flex flex-wrap gap-2 text-sm">
            <button type="button" onClick={() => set('due_date', today)} className={cn('min-h-9 rounded-full border px-3', f.due_date === today ? 'border-marca-700 bg-marca-50' : 'bg-tarjeta')}>Hoy</button>
            <button type="button" onClick={() => set('due_date', addDays(today, 1))} className={cn('min-h-9 rounded-full border px-3', f.due_date === addDays(today, 1) ? 'border-marca-700 bg-marca-50' : 'bg-tarjeta')}>Mañana</button>
            {f.due_date && <button type="button" onClick={() => set('due_date', '')} className="min-h-9 rounded-full border bg-tarjeta px-3 text-tinta-suave">Sin fecha</button>}
          </div>}

          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="size-5 accent-rojo-600" checked={f.urgent} onChange={e => set('urgent', e.target.checked)} />
            Urgente
          </label>
          {f.kind !== 'falta' && (
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" className="size-5 accent-marca-700" checked={f.visibility === 'personal'}
                     onChange={e => set('visibility', e.target.checked ? 'personal' : 'equipo')} />
              <span><Lock className="mr-1 inline size-4 text-tinta-suave" />Personal: solo la ven quien la anota y la persona asignada</span>
            </label>
          )}

          <Field label="Detalles (opcional)">
            <textarea className={input} rows={2} value={f.details} onChange={e => set('details', e.target.value)} />
          </Field>
          {K.hint && <p className="text-xs text-tinta-suave">{K.hint}</p>}
        </fieldset>
        {!canEdit && <p className="text-xs text-tinta-suave">La anotó {byName(card?.created_by ?? null)}: solo esa persona o el administrador puede editarla.</p>}

        {error && <p className="text-sm text-rojo-600">{error}</p>}
        {confirmDelete ? (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setConfirmDelete(false)} className="min-h-11 rounded-lg border">Cancelar</button>
            <button type="button" onClick={onDelete} disabled={remove.isPending} className="min-h-11 rounded-lg bg-rojo-solido font-medium text-white">
              Sí, quitar{card?.kind === 'falta' && card.need_status === 'pendiente' ? ' (y descartar el faltante)' : ''}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap justify-end gap-2">
            {canDelete && (
              <button type="button" onClick={() => setConfirmDelete(true)} aria-label="Quitar del tablero"
                      className="mr-auto grid size-11 place-items-center rounded-lg border text-rojo-700"><Trash2 className="size-5" /></button>
            )}
            <button type="button" onClick={requestClose} className="min-h-11 rounded-lg border px-4 text-sm">{canEdit ? 'Cancelar' : 'Cerrar'}</button>
            {canEdit && (
              <button disabled={save.isPending || (!!card && !dirty)} className="min-h-11 rounded-lg bg-marca-solido px-4 text-sm font-medium text-white disabled:opacity-50">
                {save.isPending ? 'Guardando…' : card ? 'Guardar' : 'Anotar'}
              </button>
            )}
          </div>
        )}
      </form>
    </Sheet>
    {solSale && (
      <SolReceiptSheet sale={solSale} tipo={solTipo} request={card} onClose={() => setSolSale(null)} onRegistered={onClose} />
    )}
  </>)
}

/** Proveedor y orden de compra (solo admin y almacén: RLS no deja verlos a caja). */
function PurchaseFields({ providerId, poId, withPo, onProvider, onPo }: {
  providerId: string; poId: string; withPo: boolean
  onProvider: (id: string) => void; onPo: (id: string, providerId: string) => void
}) {
  const { data: providers = [] } = useProviderList()
  const { data: orders = [] } = usePurchaseOrders()
  const open = orders.filter(o => (isOpenPo(o.status) || o.id === poId) && (!providerId || o.provider_id === providerId))
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Proveedor" className={withPo ? '' : 'col-span-2'}>
        <select className={input} value={providerId} onChange={e => onProvider(e.target.value)}>
          <option value="">— Sin proveedor —</option>
          {providers.filter(p => p.active || p.id === providerId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      {withPo && (
        <Field label="Orden de compra">
          <select className={input} value={poId} onChange={e => onPo(e.target.value, orders.find(o => o.id === e.target.value)?.provider_id ?? '')}>
            <option value="">— Ninguna —</option>
            {open.map(o => <option key={o.id} value={o.id}>{poLabel(o.number)} · {o.provider_name}</option>)}
          </select>
        </Field>
      )}
    </div>
  )
}
