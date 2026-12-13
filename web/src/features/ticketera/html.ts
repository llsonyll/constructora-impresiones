// Los mismos tickets como página HTML de 80 mm (o 58 mm), para imprimir o guardar como PDF desde el navegador
// cuando no hay ticketera. Letra de ancho fijo con las mismas líneas que la ticketera: sale igual que en el papel.
// Lógica pura, probada en escpos.test.ts.
import { FACTOR_ALTO, FACTOR_ANCHO, maquetar, type Formato, type Linea, type Pagina } from './bloques.ts'

/** Courier New: cada carácter mide 0.6 de la altura de la letra. */
const ANCHO_CAR = 0.6
const INTERLINEA = 1.25
const MARGEN_ARRIBA = 4, MARGEN_ABAJO = 8   // mm

/** Papel y ancho imprimible (mm): 80 mm imprime 72 mm; 58 mm imprime 48 mm. */
export const papel = (columnas: number) => (columnas <= 32 ? { ancho: 58, util: 48 } : { ancho: 80, util: 72 })

const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const mm = (n: number) => `${Math.round(n * 100) / 100}mm`

function lineaHtml(l: Linea, letra: number) {
  const alto = letra * INTERLINEA * FACTOR_ALTO[l.tam]
  const tamLetra = letra * FACTOR_ANCHO[l.tam]
  const clases = ['l', l.negrita && 'b', l.alinear !== 'izq' && l.alinear].filter(Boolean).join(' ')
  const texto = escapar(l.texto) || '&nbsp;'
  // Doble alto sin doble ancho: la letra normal estirada hacia abajo, como en la ticketera.
  const contenido = l.tam === 'alto' ? `<span class="alto" style="line-height:${mm(letra * INTERLINEA)}">${texto}</span>` : texto
  return `<div class="${clases}" style="height:${mm(alto)};line-height:${mm(alto)};font-size:${mm(tamLetra)}">${contenido}</div>`
}

/** Tickets → documento HTML completo, una página de papel por ticket (alto según su contenido). */
export function aHtml(paginas: Pagina[], formato: Formato, titulo = 'Ticket'): string {
  const { ancho, util } = papel(formato.columnas)
  const letra = util / (formato.columnas * ANCHO_CAR)
  const margen = (ancho - util) / 2
  const reglas: string[] = []
  const cuerpos = paginas.map((p, n) => {
    const lineas = maquetar(p, formato)
    const alto = MARGEN_ARRIBA + MARGEN_ABAJO + lineas.reduce((s, l) => s + letra * INTERLINEA * FACTOR_ALTO[l.tam], 0)
    reglas.push(`@page t${n} { size: ${mm(ancho)} ${mm(alto)}; margin: 0 }`)
    return `<section class="ticket" style="page:t${n};height:${mm(alto)}">${lineas.map(l => lineaHtml(l, letra)).join('')}</section>`
  })
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>${escapar(titulo)}</title>
<style>
@page { size: ${mm(ancho)} auto; margin: 0 }
${reglas.join('\n')}
* { box-sizing: border-box }
html, body { margin: 0; padding: 0 }
body { background: #e7e5e4; font-family: 'Courier New', Courier, monospace; color: #000 }
.ticket { width: ${mm(ancho)}; padding: ${mm(MARGEN_ARRIBA)} ${mm(margen)} 0; margin: 12px auto; background: #fff;
          box-shadow: 0 1px 4px rgba(0,0,0,.25); overflow: hidden; break-after: page }
.ticket:last-child { break-after: auto }
.l { white-space: pre; overflow: hidden }
.b { font-weight: bold }
.centro { text-align: center }
.der { text-align: right }
.alto { display: inline-block; transform: scaleY(2); transform-origin: 0 0 }
@media print { body { background: #fff } .ticket { margin: 0; box-shadow: none } }
</style></head>
<body>${cuerpos.join('\n')}</body></html>`
}
