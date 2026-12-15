// Mandar una imagen o un texto a otra app: en el celular, el menú de compartir del sistema (WhatsApp, etc.); en la PC,
// copiar la imagen para pegarla en WhatsApp Web o descargarla. Todo se llama desde el toque del usuario: el navegador
// no deja compartir ni copiar fuera de un toque.

let puedeArchivos: boolean | null = null

/** ¿Este navegador puede pasar archivos al menú de compartir? (Android, iPhone y algunos Windows sí). */
export function puedeCompartirArchivos() {
  if (puedeArchivos == null) {
    try {
      puedeArchivos = typeof navigator.canShare === 'function'
        && navigator.canShare({ files: [new File([''], 'prueba.png', { type: 'image/png' })] })
    } catch { puedeArchivos = false }
  }
  return puedeArchivos
}

/** ¿Se puede copiar una imagen al portapapeles? (Chrome y Edge en la PC y en Android; Safari reciente.) */
export const puedeCopiarImagen = () =>
  typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function'

export function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = nombre; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Abre el menú de compartir con la imagen; si no se puede, la descarga. */
export async function compartirImagen(blob: Blob, nombre: string, titulo: string): Promise<'compartida' | 'descargada' | 'cancelada'> {
  const file = new File([blob], nombre, { type: 'image/png' })
  if (puedeCompartirArchivos()) {
    try {
      await navigator.share({ files: [file], title: titulo })
      return 'compartida'
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'cancelada'   // cerró el menú sin elegir
      // NotAllowedError u otro: se descarga.
    }
  }
  descargar(blob, nombre)
  return 'descargada'
}

export async function copiarImagen(blob: Blob) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return true
  } catch { return false }
}

export async function copiarTexto(texto: string) {
  try {
    await navigator.clipboard.writeText(texto)
    return true
  } catch { return false }
}
