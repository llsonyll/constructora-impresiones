import { useMemo, useState } from 'react'
import type { Pagina } from './bloques'
import { aHtml } from './html'
import { useTicketera } from './TicketeraProvider'

/** Vista previa del ticket de 80 mm tal como sale (mismas líneas que la ticketera), en un iframe del alto del ticket. */
export default function VistaTicket({ paginas, titulo, className }: { paginas: Pagina[]; titulo: string; className?: string }) {
  const { ajustes } = useTicketera()
  const columnas = ajustes?.columnas ?? 48
  const paginaCodigos = ajustes?.paginaCodigos ?? 'cp850'
  const html = useMemo(() => aHtml(paginas, { columnas, paginaCodigos }, titulo), [paginas, columnas, paginaCodigos, titulo])
  const [alto, setAlto] = useState(480)
  return (
    <iframe title={`Vista previa: ${titulo}`} srcDoc={html} className={className}
            style={{ width: '100%', maxWidth: 360, height: alto, border: 0, display: 'block', margin: '0 auto' }}
            onLoad={e => { const h = e.currentTarget.contentDocument?.documentElement.scrollHeight; if (h) setAlto(h) }} />
  )
}
