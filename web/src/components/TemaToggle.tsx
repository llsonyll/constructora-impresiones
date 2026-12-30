import { Moon, Sun } from 'lucide-react'
import { cambiarTema, useTema } from '@/lib/tema'
import { segmentIdle } from '@/lib/chip'
import { cn } from '@/lib/utils'

const TEMAS = [['claro', 'Claro', Sun], ['oscuro', 'Oscuro', Moon]] as const

/** Claro u Oscuro, para este equipo. `compacto`: solo los íconos (menú de la cuenta del escritorio). */
export default function TemaToggle({ compacto = false }: { compacto?: boolean }) {
  const tema = useTema()
  return (
    <div role="group" aria-label="Tema" className="grid grid-cols-2 gap-0.5 rounded-lg bg-relleno-fuerte p-0.5">
      {TEMAS.map(([id, label, Icon]) => (
        <button key={id} type="button" onClick={() => cambiarTema(id)} aria-pressed={tema === id} aria-label={label} title={label}
                className={cn('flex min-h-11 items-center justify-center gap-1.5 rounded-md px-3.5 text-sm',
                              tema === id ? 'bg-elegida font-medium text-marca-800 shadow' : segmentIdle)}>
          <Icon aria-hidden className="size-4" />{!compacto && label}
        </button>
      ))}
    </div>
  )
}
