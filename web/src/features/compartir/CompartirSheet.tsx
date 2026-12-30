import { useEffect, useState, type ReactNode } from 'react'
import { Copy, Download, ImageIcon, Loader2, MessageCircle, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import Sheet from '@/components/Sheet'
import { whatsappUrl } from '@/features/documents/api'
import { compartirImagen, copiarImagen, copiarTexto, descargar, puedeCompartirArchivos, puedeCopiarImagen } from './compartir'
import { tarjetaPng } from './lienzo'
import type { Tarjeta } from './tarjeta'

/**
 * Compartir un resumen por WhatsApp: vista previa de la imagen y, debajo, compartirla (celular), copiarla (para pegar
 * en WhatsApp Web) o descargarla, y el mismo resumen como texto. La imagen se arma al abrir y al cambiar las opciones
 * (`children`, p. ej. incluir el margen), así el toque de compartir llega directo al navegador.
 */
export default function CompartirSheet({ titulo, archivo, tarjeta, texto, onClose, children }: {
  titulo: string
  /** Nombre del PNG, sin extensión. */
  archivo: string
  tarjeta: Tarjeta
  texto: string
  onClose: () => void
  children?: ReactNode
}) {
  const [png, setPng] = useState<{ blob: Blob; url: string } | null>(null)
  const [error, setError] = useState('')
  const clave = JSON.stringify(tarjeta)

  useEffect(() => {
    let vivo = true
    let url = ''
    setError('')
    tarjetaPng(tarjeta)
      .then(blob => {
        if (!vivo) return
        url = URL.createObjectURL(blob)
        setPng({ blob, url })
      })
      .catch((e: Error) => { if (vivo) setError(e.message) })
    return () => { vivo = false; if (url) URL.revokeObjectURL(url) }
  }, [clave])   // la tarjeta se arma en cada render: lo que cuenta es su contenido

  const nombre = `${archivo}.png`
  const compartir = puedeCompartirArchivos()
  const option = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border px-3 text-base disabled:opacity-40'

  async function onImagen() {
    if (!png) return
    const r = await compartirImagen(png.blob, nombre, titulo)
    if (r === 'descargada') toast.success('Imagen descargada: adjúntala en el chat.')
  }
  async function onCopiarImagen() {
    if (!png) return
    if (await copiarImagen(png.blob)) toast.success('Imagen copiada: pégala en el chat con Ctrl+V.')
    else { descargar(png.blob, nombre); toast.success('No se pudo copiar; se descargó la imagen.') }
  }
  async function onCopiarTexto() {
    if (await copiarTexto(texto)) toast.success('Texto copiado: pégalo en el chat.')
    else toast.error('No se pudo copiar el texto.')
  }

  return (
    <Sheet onClose={onClose} label={titulo} className="space-y-3 sm:max-w-lg">
      <h2 className="text-lg font-semibold">{titulo}</h2>
      <div className="grid max-h-[50dvh] min-h-40 place-items-center overflow-y-auto rounded-lg border bg-relleno p-2">
        {png
          ? <img src={png.url} alt={`Vista previa: ${tarjeta.titulo}, ${tarjeta.periodo}`} className="w-full rounded shadow" />
          : error
            ? <p className="text-sm text-rojo-600">{error}</p>
            : <Loader2 className="size-6 animate-spin text-tinta-tenue" aria-label="Armando la imagen" />}
      </div>
      {children}
      <div className="grid gap-2 sm:grid-cols-2">
        <button onClick={onImagen} disabled={!png} className={`${option} border-whatsapp-borde bg-whatsapp-fondo font-medium text-whatsapp-texto`}>
          {compartir ? <><Share2 className="size-5" />Compartir imagen</> : <><Download className="size-5" />Descargar imagen</>}
        </button>
        {puedeCopiarImagen() && (
          <button onClick={onCopiarImagen} disabled={!png} className={option}><ImageIcon className="size-5" />Copiar imagen</button>
        )}
        <a href={whatsappUrl(texto)} target="_blank" rel="noreferrer" className={option}>
          <MessageCircle className="size-5" />Texto por WhatsApp
        </a>
        <button onClick={onCopiarTexto} className={option}><Copy className="size-5" />Copiar texto</button>
      </div>
      <p className="text-xs text-tinta-suave">
        La imagen no lleva datos de clientes. Se puede reenviar: revisa qué incluye antes de mandarla a un grupo.
      </p>
    </Sheet>
  )
}
