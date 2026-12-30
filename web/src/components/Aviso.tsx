import type { ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Advertencia: algo que hay que atender, aunque se pueda seguir. Es lo ÚNICO amarillo de la app: si el amarillo se usa
 * para lo de todos los días (un filtro, una etiqueta, el stock bajo), el ojo se acostumbra y el aviso deja de verse.
 * Un error que impide seguir va en rojo; un dato informativo, en `bg-marca-50` o gris.
 */
export default function Aviso({ children, className, role }: { children: ReactNode; className?: string; role?: 'status' | 'alert' }) {
  return (
    <div role={role} className={cn('flex items-start gap-2 rounded-lg border border-aviso-600 bg-aviso-100 p-2 text-sm font-medium text-aviso-900', className)}>
      <TriangleAlert aria-hidden className="mt-px size-[1.3em] shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
