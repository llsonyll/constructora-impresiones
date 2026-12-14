import { useState, type ReactNode } from 'react'
import { money } from '@/lib/format'
import { parsePrice } from './linePrice'

/**
 * Importe que se toca para escribirlo: Enter o salir del campo lo guarda, Esc lo descarta. Si se abre y se cierra
 * sin cambiar el texto no se toca nada (el precio por unidad puede tener más decimales de los que se ven).
 */
function MoneyField({ value, label, title, className, suffix = '', onChange, children }: {
  value: number; label: string; title: string; className: string; suffix?: string
  onChange: (n: number) => void; children: ReactNode
}) {
  const [edit, setEdit] = useState<{ start: string; text: string } | null>(null)

  function commit() {
    const n = edit && edit.text !== edit.start ? parsePrice(edit.text) : null
    if (n != null) onChange(n)
    setEdit(null)
  }

  if (edit) return (
    <label className="flex items-center gap-1 text-xs text-stone-600">
      S/
      <input autoFocus value={edit.text} inputMode="decimal" aria-label={label}
             className="min-h-11 w-20 rounded border px-2 text-right text-base tabular-nums md:text-sm"
             onFocus={e => e.target.select()} onChange={e => setEdit({ ...edit, text: e.target.value })} onBlur={commit}
             onKeyDown={e => {
               if (e.key === 'Enter') { e.preventDefault(); commit() }
               else if (e.key === 'Escape') { e.preventDefault(); setEdit(null) }
             }} />
      {suffix}
    </label>
  )
  const start = value.toFixed(2)
  return (
    <button onClick={() => setEdit({ start, text: start })} aria-label={`${label} (${money(value)})`} title={title}
            className={`min-h-11 rounded px-1.5 tabular-nums underline decoration-dotted underline-offset-2 ${className}`}>
      {children}
    </button>
  )
}

/**
 * Subtotal de la línea, editable: «3 tornillos por S/ 2.00». El precio por unidad sale de dividir (0.666667 c/u).
 */
export function LineTotalInput({ total, description, onChange }: {
  total: number; description: string; onChange: (total: number) => void
}) {
  return (
    <MoneyField value={total} label={`Total cobrado por ${description}`} title="Escribir el total cobrado por esta línea"
                className="-mr-1.5 font-semibold" onChange={onChange}>
      {money(total)}
    </MoneyField>
  )
}

/**
 * Precio unitario de una línea del ticket, editable solo para esta venta (el catálogo no cambia). Si quedó distinto
 * al del catálogo se marca en ámbar con el precio de lista y *Volver* para regresarlo.
 */
export default function LinePriceInput({ price, list, description, onChange }: {
  price: number; list: number | null; description: string; onChange: (price: number) => void
}) {
  const changed = list != null && Math.abs(price - list) >= 0.000001
  return (
    <div className="flex items-center justify-end gap-1 text-xs">
      {changed && (
        <button onClick={() => onChange(list)} title="Volver al precio del catálogo"
                className="min-h-11 px-1 text-amber-700 underline">Lista {money(list)} · Volver</button>
      )}
      <MoneyField value={price} label={`Precio por unidad de ${description}`} title="Cambiar el precio solo para esta venta"
                  suffix="c/u" className={changed ? 'font-medium text-amber-800' : 'text-stone-500'} onChange={onChange}>
        {money(price)} c/u
      </MoneyField>
    </div>
  )
}
