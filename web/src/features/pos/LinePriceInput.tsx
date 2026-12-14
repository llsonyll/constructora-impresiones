import { useState } from 'react'
import { money } from '@/lib/format'
import { parsePrice } from './linePrice'

/**
 * Precio unitario de una línea del ticket, editable solo para esta venta (el catálogo no cambia).
 * Tocar el precio lo abre; Enter o salir del campo lo guarda, Esc lo descarta. Si quedó distinto al del
 * catálogo se marca en ámbar con el precio de lista y *Volver* para regresarlo.
 */
export default function LinePriceInput({ price, list, description, onChange }: {
  price: number; list: number | null; description: string; onChange: (price: number) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const changed = list != null && Math.abs(price - list) >= 0.005

  function commit() {
    const n = text == null ? null : parsePrice(text)
    if (n != null && n !== price) onChange(n)
    setText(null)
  }

  if (text != null) return (
    <label className="flex items-center gap-1 text-xs text-stone-600">
      S/
      <input autoFocus value={text} inputMode="decimal" aria-label={`Precio por unidad de ${description}`}
             className="min-h-11 w-20 rounded border px-2 text-right text-base tabular-nums md:text-sm"
             onFocus={e => e.target.select()} onChange={e => setText(e.target.value)} onBlur={commit}
             onKeyDown={e => {
               if (e.key === 'Enter') { e.preventDefault(); commit() }
               else if (e.key === 'Escape') { e.preventDefault(); setText(null) }
             }} />
      c/u
    </label>
  )

  return (
    <div className="flex items-center justify-end gap-1 text-xs">
      {changed && (
        <button onClick={() => onChange(list)} title="Volver al precio del catálogo"
                className="min-h-11 px-1 text-amber-700 underline">Lista {money(list)} · Volver</button>
      )}
      <button onClick={() => setText(price.toFixed(2))} aria-label={`Cambiar precio de ${description} (${money(price)} c/u)`}
              title="Cambiar el precio solo para esta venta"
              className={`min-h-11 rounded px-1.5 tabular-nums underline decoration-dotted underline-offset-2 ${changed ? 'font-medium text-amber-800' : 'text-stone-500'}`}>
        {money(price)} c/u
      </button>
    </div>
  )
}
