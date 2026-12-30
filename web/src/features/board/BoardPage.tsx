import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Flag, Lock, Plus } from 'lucide-react'
import { toast } from 'sonner'
import PageHeader from '@/components/PageHeader'
import { localDb } from '@/db/local'
import { chipSelect, neutralIdle, segmentIdle } from '@/lib/chip'
import { money } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useAuth } from '@/features/auth/AuthProvider'
import { dayKey, relativeDay, shortDate } from '@/features/agenda/agenda'
import { poLabel } from '@/features/providers/api'
import type { Product } from '@/types/domain'
import { type Card, type CardKind, type CardStatus, type Filters, STATUSES, STATUS_LABEL, columns, fmtQty, isOverdue } from './board'
import { KIND, KINDS } from './kinds'
import { DOC_KIND_LABEL, docKindOf, fmtPhone } from './comprobante'
import { DONE_DAYS, friendlyBoardError, useBoard, usePatchCard, useStaff } from './api'
import CardSheet from './CardSheet'

const FILTER_KEY = 'tablero.filtros'
const NO_PRODUCTS: Product[] = []
const DEFAULT_FILTERS: Filters = { who: 'todos', kind: '' }

function loadFilters(): Filters {
  try {
    const v = JSON.parse(localStorage.getItem(FILTER_KEY) ?? 'null') as Filters | null
    if (v && typeof v.who === 'string' && (v.kind === '' || KINDS.includes(v.kind))) return v
  } catch { /* sin almacenamiento */ }
  return DEFAULT_FILTERS
}

/** Atajos para anotar lo más común de un toque. */
const QUICK: CardKind[] = ['tarea', 'falta', 'vuelto', 'nota', 'reponer']

/**
 * Tablero del equipo: tareas, encargos y avisos (faltas, vueltos, reponer, contar, recibir pedidos, cotizaciones,
 * órdenes de compra). Columnas Pendiente / En curso / Hecho; en el celular, una pestaña por estado.
 */
export default function BoardPage() {
  const { profile } = useAuth()
  const me = profile?.id ?? ''
  const today = dayKey()
  const desktop = useMediaQuery('(min-width: 768px)')
  const { data: cards = [], isLoading, error } = useBoard()
  const { data: staff = [] } = useStaff()
  const products = useLiveQuery(() => localDb.products.toArray(), [], NO_PRODUCTS)
  const productById = useMemo(() => new Map(products.map(p => [p.id, p])), [products])
  const nameOf = useMemo(() => {
    const m = new Map(staff.map(s => [s.id, (s.full_name || 'Sin nombre').split(' ')[0]]))
    return (id: string | null) => (id ? m.get(id) ?? '—' : null)
  }, [staff])

  const [filters, setFilters] = useState<Filters>(loadFilters)
  const [tab, setTab] = useState<CardStatus>('pendiente')
  const [open, setOpen] = useState<{ card: Card | null; kind?: CardKind } | null>(null)

  function changeFilters(patch: Partial<Filters>) {
    const next = { ...filters, ...patch }
    setFilters(next)
    try { localStorage.setItem(FILTER_KEY, JSON.stringify(next)) } catch { /* sin almacenamiento */ }
  }

  const cols = useMemo(() => columns(cards, filters, me, today), [cards, filters, me, today])
  // La persona elegida en el filtro puede haber dejado de estar activa.
  const whoValue = filters.who.startsWith('u:') && !staff.some(s => `u:${s.id}` === filters.who) && staff.length ? 'todos' : filters.who
  const filtered = filters.who !== 'todos' || filters.kind !== ''
  const current = open?.card ? cards.find(c => c.id === open.card!.id) ?? open.card : null

  const column = (s: CardStatus) => (
    <section key={s} className="min-w-0 space-y-2 rounded-lg bg-relleno-fuerte/50 p-2">
      {desktop && (
        <h2 className="flex items-baseline gap-2 px-1 text-sm font-semibold text-tinta-2">
          {STATUS_LABEL[s]}<span className="text-xs font-normal text-tinta-suave">{cols[s].length}</span>
        </h2>
      )}
      <ul className="space-y-2">
        {cols[s].map(c => (
          <CardItem key={c.id} card={c} today={today} product={c.product_id ? productById.get(c.product_id) : undefined}
                    assignee={nameOf(c.assignee_id)} onOpen={() => setOpen({ card: c })} />
        ))}
      </ul>
      {!isLoading && !cols[s].length && (
        <p className="px-1 py-3 text-center text-sm text-tinta-suave">
          {s === 'hecho' ? `Nada hecho en los últimos ${DONE_DAYS} días.` : s === 'en_curso' ? 'Nadie está en algo ahora.'
            : filtered ? 'Nada pendiente con estos filtros.' : 'Nada pendiente. Toca «Anotar» para agregar una tarea o un aviso.'}
        </p>
      )}
      {s === 'pendiente' && (
        <button onClick={() => setOpen({ card: null })}
                className="flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-dashed border-borde-medio text-sm text-marca-800">
          <Plus className="size-4" />Anotar
        </button>
      )}
    </section>
  )

  return (
    <div className="mx-auto max-w-6xl space-y-3 p-3 pb-[calc(6rem+env(safe-area-inset-bottom))] md:p-4">
      <PageHeader title="Tablero">
        <button onClick={() => setOpen({ card: null })}
                className="flex min-h-11 items-center gap-1 rounded-lg bg-marca-solido px-3 text-sm font-medium text-white">
          <Plus className="size-4" />Anotar
        </button>
      </PageHeader>

      {error && <p className="rounded-lg bg-rojo-50 p-3 text-sm text-rojo-700">No se pudo cargar el tablero: {friendlyBoardError(error)}</p>}

      {/* Atajos: anotar de un toque lo más frecuente. */}
      <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1 md:mx-0 md:flex-wrap md:px-0">
        {QUICK.map(k => {
          const K = KIND[k]
          return (
            <button key={k} onClick={() => setOpen({ card: null, kind: k })}
                    className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm ${neutralIdle}`}>
              <K.icon className="size-4" />{K.label}
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtros">
        <select className={chipSelect} value={whoValue} onChange={e => changeFilters({ who: e.target.value as Filters['who'] })} aria-label="Para quién">
          <option value="todos">Todos</option>
          <option value="mias">Para mí</option>
          <option value="libres">Para cualquiera</option>
          {staff.filter(s => s.id !== me).map(s => <option key={s.id} value={`u:${s.id}`}>De {s.full_name || 'Sin nombre'}</option>)}
        </select>
        <select className={chipSelect} value={filters.kind} onChange={e => changeFilters({ kind: e.target.value as Filters['kind'] })} aria-label="Tipo">
          <option value="">Todos los tipos</option>
          {KINDS.map(k => <option key={k} value={k}>{KIND[k].label}</option>)}
        </select>
        {filtered && <button onClick={() => changeFilters(DEFAULT_FILTERS)} className="min-h-11 rounded-full border bg-tarjeta px-3 text-sm">Quitar filtros</button>}
      </div>

      {isLoading && <p className="text-sm text-tinta-suave">Cargando…</p>}

      {desktop ? (
        <div className="grid grid-cols-3 items-start gap-3">{STATUSES.map(column)}</div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-relleno-fuerte p-1" role="tablist" aria-label="Estado">
            {STATUSES.map(s => (
              <button key={s} role="tab" aria-selected={tab === s} onClick={() => setTab(s)}
                      className={cn('min-h-11 rounded-md text-sm font-medium', tab === s ? 'bg-elegida text-marca-800 shadow' : segmentIdle)}>
                {STATUS_LABEL[s]} <span className="text-xs font-normal text-tinta-suave">{cols[s].length}</span>
              </button>
            ))}
          </div>
          {column(tab)}
        </>
      )}

      {open && <CardSheet key={current?.id ?? `nueva-${open.kind ?? ''}`} card={current} kind={open.kind} onClose={() => setOpen(null)} />}
    </div>
  )
}

/** Una tarjeta: tocarla abre el detalle (estado, editar, atajos); el ✓ de la derecha la da por hecha. */
function CardItem({ card: c, today, product, assignee, onOpen }: {
  card: Card; today: string; product: Product | undefined; assignee: string | null; onOpen: () => void
}) {
  const patch = usePatchCard()
  const K = KIND[c.kind]
  const overdue = isOverdue(c, today)
  const done = c.status === 'hecho'

  const sub = [
    K.label,   // el tipo va escrito: su ícono es gris, el color queda para lo urgente, lo vencido y lo hecho
    c.person,
    c.amount != null && money(c.amount),
    c.qty != null ? `${fmtQty(c.qty)}${product ? ` ${product.unit}` : ''}${product && product.name !== c.title ? ` · ${product.name}` : ''}`
      : product && product.name !== c.title && product.name,
    c.kind === 'reponer' && product && `stock ${product.stock}`,
    c.location_code,
    c.provider_name,
    c.po_number != null && poLabel(c.po_number),
    c.kind === 'comprobante' && c.customer_doc && `${DOC_KIND_LABEL[docKindOf(c.customer_doc)]} ${c.customer_doc}`,
    c.sale_total != null && money(c.sale_total),
    c.doc_label,
    c.kind === 'comprobante' && c.phone && `💬 ${fmtPhone(c.phone)}${c.document_id && !done ? ' · falta enviar' : ''}`,
    c.kind === 'falta' && c.need_status === 'pendiente' && c.need_po_number != null && `pedido en ${poLabel(c.need_po_number)}`,
  ].filter(Boolean).join(' · ')

  async function markDone() {
    try {
      await patch.mutateAsync({ id: c.id, status: 'hecho' })
      toast.success(`${c.title}: ${K.done.toLowerCase()} ✓`, {
        action: { label: 'Deshacer', onClick: () => patch.mutate({ id: c.id, status: c.status }) },
      })
    } catch (err) { toast.error(friendlyBoardError(err)) }
  }

  return (
    <li className={cn('flex items-stretch rounded-lg border bg-tarjeta shadow-sm', c.urgent && !done ? 'border-rojo-300' : 'border-borde-suave', done && 'opacity-70')}>
      <button onClick={onOpen} className="flex min-h-16 min-w-0 flex-1 gap-2.5 p-2.5 text-left">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-relleno text-tinta-2" title={K.label}>
          <K.icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className={cn('line-clamp-2 text-sm font-medium', done && 'line-through')}>
            {c.urgent && !done && <Flag className="mr-1 inline size-3.5 fill-rojo-600 text-rojo-600" aria-label="Urgente" />}
            {c.visibility === 'personal' && <Lock className="mr-1 inline size-3.5 text-tinta-suave" aria-label="Personal" />}
            {c.title}
          </span>
          <span className="line-clamp-2 text-xs text-tinta-suave">{sub}</span>
          <span className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
            <span className={cn('rounded-full px-2 py-0.5', assignee ? 'bg-relleno text-tinta-2' : 'bg-relleno-suave text-tinta-suave')}>
              {assignee ?? 'Cualquiera'}
            </span>
            {c.due_date && !done && (
              <span className={cn('rounded-full px-2 py-0.5', overdue ? 'bg-rojo-100 font-medium text-rojo-700' : c.due_date === today ? 'bg-relleno-fuerte font-semibold text-tinta' : 'bg-relleno text-tinta-3')}>
                {overdue ? `Vencida · ${shortDate(c.due_date)}` : relativeDay(c.due_date, today)}
              </span>
            )}
            {done && c.done_at && <span className="text-tinta-suave">{K.done} · {relativeDay(dayKey(new Date(c.done_at)), today).toLowerCase()}</span>}
          </span>
        </span>
      </button>
      {!done && (
        <button onClick={markDone} disabled={patch.isPending} aria-label={`${K.doneAction}: ${c.title}`} title={K.doneAction}
                className="grid w-12 shrink-0 place-items-center rounded-r-lg border-l border-borde-suave text-tinta-suave hover:bg-listo-50 hover:text-listo-700 active:bg-listo-100">
          <Check className="size-5" />
        </button>
      )}
      {done && <span className="grid w-12 shrink-0 place-items-center text-listo-700" aria-hidden><Check className="size-5" /></span>}
    </li>
  )
}
