import { Printer } from 'lucide-react'
import { segmentIdle } from '@/lib/chip'
import { cn } from '@/lib/utils'
import { FORMATO_LABEL, useTicketera, type FormatoImpresion, type Impresion } from './TicketeraProvider'

const FORMATOS: FormatoImpresion[] = ['80mm', 'a4']

/** Selector Ticket 80 mm | Hoja A4. Lo elegido queda en el equipo y vale para todas las pantallas que imprimen. */
export function FormatoToggle({ className }: { className?: string }) {
  const { formato, setFormato } = useTicketera()
  return (
    <div role="group" aria-label="Formato de impresión" className={cn('inline-grid grid-cols-2 gap-1 rounded-lg bg-relleno-fuerte p-1 text-sm', className)}>
      {FORMATOS.map(f => (
        <button key={f} type="button" aria-pressed={formato === f} onClick={() => setFormato(f)}
                className={cn('min-h-9 whitespace-nowrap rounded-md px-3', formato === f ? 'bg-elegida font-medium text-tinta shadow-sm' : segmentIdle)}>
          {FORMATO_LABEL[f]}
        </button>
      ))}
    </div>
  )
}

/** Texto del botón según el formato elegido y si esta PC tiene ticketera. */
export function useEtiquetaImprimir() {
  const { formato, activa } = useTicketera()
  return formato === 'a4' ? 'Imprimir A4' : activa ? 'Imprimir ticket' : 'Ticket (PDF)'
}

/** Selector de formato + botón Imprimir. `impresion` se arma al tocar (no en cada render). */
export default function Imprimir({ impresion, className }: { impresion: () => Impresion; className?: string }) {
  const { imprimir } = useTicketera()
  const etiqueta = useEtiquetaImprimir()
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <FormatoToggle />
      <button type="button" onClick={() => void imprimir(impresion())}
              className="flex min-h-11 items-center gap-1.5 rounded-lg border bg-tarjeta px-3 text-sm">
        <Printer className="size-4" />{etiqueta}
      </button>
    </div>
  )
}
