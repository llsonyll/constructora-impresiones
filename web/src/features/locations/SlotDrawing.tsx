import { useState } from 'react'
import { MapPin } from 'lucide-react'
import { FURNITURE_LABEL, isSingleLevel } from './api'
import { drawingOf, type DrawingCell } from './drawing'

/**
 * Dónde encontrar un producto: el mueble dibujado con su casillero pintado (en claro, los otros del mismo mueble).
 * Con varias ubicaciones se empieza por la principal (`codes[0]`) y se toca otra para verla. El dibujo respeta el
 * orden de niveles y secciones, no las medidas reales.
 */
export default function SlotDrawing({ codes, locations }: { codes: string[]; locations: DrawingCell[] }) {
  const [picked, setPicked] = useState(codes[0])
  const code = codes.includes(picked) ? picked : codes[0]
  const d = drawingOf(locations, code)
  const type = d?.target.furniture_type
  const chip = 'rounded-full border px-2 font-mono'

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1 text-xs">
        {codes.map((c, i) => {
          const content = <><MapPin className="mr-0.5 inline size-3 align-[-0.1em]" />{c}{i === 0 && codes.length > 1 && ' ★'}</>
          return codes.length > 1
            ? <button key={c} type="button" aria-pressed={c === code} onClick={() => setPicked(c)}
                      className={`${chip} min-h-11 ${c === code ? 'border-amber-700 bg-amber-50 font-semibold' : ''}`}>{content}</button>
            : <span key={c} className={`${chip} py-1`}>{content}</span>
        })}
      </div>
      {d && (
        <div className="max-w-xs rounded-lg bg-stone-50 p-2">
          <p className="text-sm font-medium">
            {FURNITURE_LABEL[d.target.furniture_type]} {d.target.furniture}{d.target.body && ` · cuerpo ${d.target.body}`}
          </p>
          {d.target.description && <p className="text-xs text-stone-500">{d.target.description}</p>}
          {type !== 'deposito' && (
            <div aria-hidden className="mt-1.5 space-y-0.5">
              {d.rows.map(({ level, cells }) => (
                <div key={level} className="flex gap-1">
                  {!isSingleLevel(type) && <span className="w-6 shrink-0 text-xs leading-5 text-stone-500">N{level}</span>}
                  <div className="grid flex-1 gap-0.5" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
                    {cells.map(c => (
                      <span key={c.code} className={`grid h-5 place-items-center rounded-sm border ${c.code === code ? 'border-amber-700 bg-amber-700 text-white'
                        : codes.includes(c.code) ? 'border-amber-400 bg-amber-200' : 'border-stone-300 bg-white'}`}>
                        {c.code === code && <MapPin className="size-3.5" />}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {d.text && <p className="mt-1.5 text-xs text-stone-600">{d.text}</p>}
        </div>
      )}
    </div>
  )
}
