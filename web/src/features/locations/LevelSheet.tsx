import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import Sheet from '@/components/Sheet'
import type { Location } from '@/types/domain'
import { friendlyLocationError, useInsertLevel, useSwapLevels } from './api'
import { levelChanges, newLevelCodes, slotsOf, type LevelOp } from './levels'

const input = 'min-h-11 w-full rounded-lg border px-2 text-base'
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/**
 * Acciones sobre un nivel de un mueble: agregar un nivel encima o debajo, subirlo o bajarlo.
 * Antes de confirmar muestra qué códigos cambian: los productos se mueven solos con su nivel,
 * pero las etiquetas pegadas en el mueble hay que cambiarlas.
 */
export default function LevelSheet({ furniture, body, level, locations, productCount, onClose, onDone }: {
  furniture: string; body: string | null; level: number
  locations: Location[]                 // todas las casillas del mueble/cuerpo (también inactivas)
  productCount: (id: number) => number
  onClose: () => void
  onDone: () => void
}) {
  const insert = useInsertLevel()
  const swap = useSwapLevels()
  const [op, setOp] = useState<LevelOp | null>(null)
  const [slots, setSlots] = useState(String(slotsOf(locations, level)))
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const name = `${furniture}${body ? `-${body}` : ''}`
  const maxLevel = Math.max(...locations.map(l => l.level))
  const inLevel = locations.filter(l => l.level === level)
  const products = inLevel.reduce((s, l) => s + productCount(l.id), 0)
  const pending = insert.isPending || swap.isPending

  const changes = op ? levelChanges(locations, op) : []
  const created = op?.kind === 'insert' ? newLevelCodes(furniture, body, op.at, Number(slots)) : []

  async function confirm() {
    if (!op) return
    setError('')
    try {
      if (op.kind === 'insert') await insert.mutateAsync({ furniture, body, at: op.at, slots: Number(slots), description: description.trim() || undefined })
      else await swap.mutateAsync({ furniture, body, a: op.a, b: op.b })
      onDone()
    } catch (e) { setError(friendlyLocationError(e)) }
  }

  const action = 'flex min-h-11 items-center gap-2 rounded-lg border px-3 text-left text-sm disabled:opacity-40'
  const title = op?.kind === 'insert'
    ? `Agregar nivel ${op.at === level ? 'encima' : 'debajo'} de ${name}-N${level}`
    : op ? `${op.b < op.a ? 'Subir' : 'Bajar'} ${name}-N${level}` : `Nivel ${name}-N${level}`

  return (
    <Sheet onClose={onClose} label={title} className="space-y-3 sm:max-w-md">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-xs text-stone-500">
          {inLevel.length > 1 ? `${inLevel.length} secciones` : 'Nivel entero'} · {products} producto{products === 1 ? '' : 's'} · N1 es la repisa más alta
        </p>
      </div>

      {!op && (
        <div className="grid gap-2">
          <button className={action} onClick={() => setOp({ kind: 'insert', at: level })}><Plus className="size-5" />Agregar nivel encima</button>
          <button className={action} onClick={() => setOp({ kind: 'insert', at: level + 1 })}><Plus className="size-5" />Agregar nivel debajo</button>
          <button className={action} disabled={level <= 1} onClick={() => setOp({ kind: 'swap', a: level, b: level - 1 })}>
            <ArrowUp className="size-5" />Subir (cambia de lugar con N{level - 1})
          </button>
          <button className={action} disabled={level >= maxLevel} onClick={() => setOp({ kind: 'swap', a: level, b: level + 1 })}>
            <ArrowDown className="size-5" />Bajar (cambia de lugar con N{level + 1})
          </button>
          <p className="text-xs text-stone-500">Los productos se mueven con su nivel: no hay que pasarlos uno por uno.</p>
        </div>
      )}

      {op && (
        <div className="space-y-3">
          {op.kind === 'insert' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-stone-500">Secciones
                <select className={`${input} mt-1`} value={slots} onChange={e => setSlots(e.target.value)}>
                  <option value="0">Ninguna (nivel entero)</option>
                  {[2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n} (A–{LETTERS[n - 1]})</option>)}
                </select>
              </label>
              <label className="text-xs text-stone-500">Descripción (opcional)
                <input className={`${input} mt-1`} value={description} onChange={e => setDescription(e.target.value)} placeholder="p. ej. Tubos" />
              </label>
              <p className="col-span-2 rounded-lg bg-stone-100 p-2 text-sm">Nuevo: <span className="font-mono">{created.join(', ')}</span></p>
            </div>
          )}

          {changes.length > 0 ? (
            <div className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
              <p className="font-medium">Cambian {changes.length} código{changes.length === 1 ? '' : 's'}: reemplaza sus etiquetas en el mueble.</p>
              <ul className="mt-1 max-h-48 overflow-y-auto font-mono text-xs">
                {changes.map(c => <li key={c.from}>{c.from} → {c.to}</li>)}
              </ul>
            </div>
          ) : <p className="rounded-lg bg-green-50 p-2 text-sm text-green-800">Ningún código existente cambia.</p>}

          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => { setOp(null); setError('') }} disabled={pending} className="min-h-11 rounded-lg border px-4 text-sm">Atrás</button>
            <button onClick={() => void confirm()} disabled={pending} className="min-h-11 rounded-lg bg-amber-700 px-5 text-sm text-white disabled:opacity-50">
              {pending ? 'Guardando…' : 'Confirmar'}
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
