import { useState } from 'react'
import { typedQty } from './linePrice'

/**
 * Cantidad de una línea del ticket. Vaciar el campo o pasar por «0» (para escribir 0.5) no quita el producto: mientras
 * tanto vale la cantidad que tenía al empezar, y al salir se vuelve a ver. Para quitarlo están la ✕, deslizar y «−».
 */
export default function QtyInput({ qty, description, onChange }: {
  qty: number; description: string; onChange: (qty: number) => void
}) {
  const [draft, setEdit] = useState<{ start: number; text: string } | null>(null)
  // Si la cantidad cambió por fuera (+/− sin que el campo pierda el foco, como en iPhone), lo escrito ya no vale.
  const edit = draft && typedQty(draft.text, draft.start) === qty ? draft : null
  return (
    <input type="number" min={0} step="any" value={edit?.text ?? qty} aria-label={`Cantidad de ${description}`}
           className="min-h-11 w-12 border-x text-center text-base"
           onChange={e => {
             const start = edit?.start ?? qty
             setEdit({ start, text: e.target.value })
             onChange(typedQty(e.target.value, start))
           }}
           onBlur={() => setEdit(null)} />
  )
}
