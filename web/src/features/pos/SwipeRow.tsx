import { useRef, useState, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'

/**
 * Línea del ticket que se quita deslizándola a la izquierda (celular). Pasada la mitad, se suelta y sale;
 * antes, vuelve a su lugar. El desplazamiento vertical sigue siendo del navegador (touch-action: pan-y).
 * Con mouse no se arrastra: ahí está la ✕.
 */
export default function SwipeRow({ onRemove, className, children }: { onRemove: () => void; className?: string; children: ReactNode }) {
  const [dx, setDx] = useState(0)
  const start = useRef<{ x: number; w: number } | null>(null)

  const end = () => {
    if (!start.current) return
    const gone = -dx > start.current.w / 2
    start.current = null
    setDx(0)
    if (gone) onRemove()
  }

  return (
    <li className="relative overflow-hidden">
      <div aria-hidden className="absolute inset-0 flex items-center justify-end gap-1.5 bg-rojo-solido pr-4 text-sm font-medium text-white">
        <Trash2 className="size-4" />Quitar
      </div>
      <div className={`relative bg-tarjeta touch-pan-y ${start.current ? '' : 'transition-transform'} ${className ?? ''}`}
           style={{ transform: `translateX(${dx}px)` }}
           onPointerDown={e => {
             // Al escribir la cantidad no se arrastra.
             if (e.pointerType === 'mouse' || (e.target as HTMLElement).closest('input')) return
             start.current = { x: e.clientX, w: e.currentTarget.offsetWidth }
           }}
           onPointerMove={e => {
             if (!start.current) return
             const d = Math.min(0, e.clientX - start.current.x)
             // Recién al moverse se captura: un toque en − / + sigue siendo un clic.
             if (d < -8 && !e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId)
             setDx(d)
           }}
           onPointerUp={end} onPointerCancel={end}>
        {children}
      </div>
    </li>
  )
}
