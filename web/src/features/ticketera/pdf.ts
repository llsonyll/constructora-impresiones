// Ticket en PDF desde el navegador (sin ticketera): la página de 80 mm en un iframe oculto y su diálogo de impresión,
// donde se elige la impresora o «Guardar como PDF». Si el navegador lo bloquea, se puede abrir en otra pestaña.

/** Abre el diálogo de impresión del ticket. Devuelve false si el navegador no lo dejó. */
export function imprimirHtml(html: string): Promise<boolean> {
  return new Promise(resolve => {
    const iframe = document.createElement('iframe')
    iframe.setAttribute('aria-hidden', 'true')
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
    const quitar = () => setTimeout(() => iframe.remove(), 1000)
    iframe.onload = () => {
      const w = iframe.contentWindow
      if (!w) { iframe.remove(); return resolve(false) }
      w.addEventListener('afterprint', quitar)
      try {
        w.focus()
        w.print()
        resolve(true)
      } catch {
        iframe.remove()
        resolve(false)
      }
      setTimeout(() => iframe.remove(), 5 * 60_000)   // por si nunca llega afterprint
    }
    iframe.srcdoc = html
    document.body.appendChild(iframe)
  })
}

/** El ticket en una pestaña nueva (para imprimirlo o guardarlo desde ahí). */
export function abrirHtml(html: string) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
  const w = window.open(url, '_blank')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return !!w
}
