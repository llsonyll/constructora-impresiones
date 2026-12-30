import { Link } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { useAuth } from '@/features/auth/AuthProvider'
import { cn } from '@/lib/utils'
import { useTicketera } from './TicketeraProvider'

/**
 * Estado de la ticketera de esta PC: un indicador (verde, o rojo con el error) y, si no responde, el aviso de que
 * se reintenta sola. Nada si esta PC no tiene ticketera (todo sale en PDF).
 */
export default function TicketeraAviso({ className }: { className?: string }) {
  const { activa, estado } = useTicketera()
  const { profile } = useAuth()
  if (!activa || !estado) return null
  if (estado.conError > 0) {
    return (
      <div role="alert" className={cn('rounded-lg border border-rojo-200 bg-rojo-50 p-2 text-sm text-rojo-900', className)}>
        <p className="font-medium">⚠️ La ticketera no responde{estado.pendientes > 1 ? ` (${estado.pendientes} tickets en espera)` : ''}.</p>
        <p>Se reintenta sola cada pocos segundos. Revise que esté encendida, con papel y conectada.</p>
        {estado.ultimoError && <p className="mt-1 text-xs text-rojo-700">{estado.ultimoError.mensaje}</p>}
        {profile?.role === 'admin' && <Link to="/ticketera" className="mt-1 inline-block text-xs font-medium underline">Ver la cola</Link>}
      </div>
    )
  }
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full bg-listo-50 px-2 py-0.5 text-xs text-listo-800', className)}
          title={estado.ultimoImpreso ? `Último: ${estado.ultimoImpreso.titulo}` : 'Ticketera lista'}>
      <Printer className="size-3.5" aria-hidden />
      {estado.imprimiendo || estado.pendientes ? `Imprimiendo${estado.pendientes > 1 ? ` (${estado.pendientes})` : ''}…` : 'Ticketera lista'}
    </span>
  )
}
