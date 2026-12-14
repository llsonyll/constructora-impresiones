// Los mismos tickets en hoja A4, para la impresora de hojas (o guardar como PDF): mismos bloques que la ticketera,
// pero en letra normal y con el ancho de una hoja. Cada ticket va en su propia hoja. Lógica pura, probada en a4.test.ts.
import type { Bloque, Pagina, Tam } from './bloques.ts'

/** Tamaño de letra en la hoja para cada tamaño del ticket (pt). */
const LETRA: Record<Tam, number> = { normal: 10.5, alto: 13, doble: 17, triple: 22 }

const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** Saltos de línea del texto como <br>. */
const conSaltos = (s: string) => escapar(s).replace(/\n/g, '<br>')

function bloqueHtml(b: Bloque): string {
  if (b.tipo === 'espacio') return `<div class="esp" style="height:${(b.alto ?? 1) * 0.7}em"></div>`
  if (b.tipo === 'linea') return `<hr${b.car === '=' ? ' class="doble"' : ''}>`
  const tam = b.tam ?? 'normal'
  const estilo = [`font-size:${LETRA[tam]}pt`, b.negrita && 'font-weight:bold'].filter(Boolean).join(';')
  if (b.tipo === 'fila') {
    const sangria = b.izq.match(/^ */)?.[0].length ?? 0
    const izq = sangria ? `<span class="izq" style="padding-left:${sangria * 0.6}em">` : '<span class="izq">'
    return `<div class="fila" style="${estilo}">${izq}${conSaltos(b.izq.trimStart())}</span><span class="der">${conSaltos(b.der)}</span></div>`
  }
  // Una sangría escrita a mano («  Yape») o pedida (detalle «2 x 1.50») se respeta como margen.
  const sangria = (b.sangria ?? 0) + (b.texto.match(/^ */)?.[0].length ?? 0)
  const alinear = b.alinear === 'centro' ? 'center' : b.alinear === 'der' ? 'right' : 'left'
  const extra = [`text-align:${alinear}`, sangria && `padding-left:${sangria * 0.6}em`, sangria && 'color:#44403c'].filter(Boolean).join(';')
  return `<div class="txt" style="${estilo};${extra}">${conSaltos(b.texto.trimStart())}</div>`
}

/** Tickets → documento HTML A4 completo, una hoja por ticket. */
export function aHtmlA4(paginas: Pagina[], titulo = 'Documento'): string {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>${escapar(titulo)}</title>
<style>
@page { size: A4; margin: 15mm }
* { box-sizing: border-box }
html, body { margin: 0; padding: 0 }
body { background: #e7e5e4; font-family: Arial, Helvetica, sans-serif; color: #1c1917; line-height: 1.35 }
.hoja { width: 210mm; min-height: 297mm; padding: 15mm 20mm; margin: 12px auto; background: #fff;
        box-shadow: 0 1px 4px rgba(0,0,0,.25); break-after: page }
.hoja:last-child { break-after: auto }
.doc { max-width: 150mm; margin: 0 auto }
.fila { display: flex; justify-content: space-between; gap: 8mm; padding: .5mm 0 }
.fila .izq { flex: 1 }
.fila .der { white-space: nowrap; text-align: right; font-variant-numeric: tabular-nums }
.txt { padding: .3mm 0 }
hr { border: 0; border-top: .3mm solid #a8a29e; margin: 2.5mm 0 }
hr.doble { border-top: .8mm double #57534e }
@media print {
  body { background: #fff }
  .hoja { width: auto; min-height: 0; padding: 0; margin: 0; box-shadow: none }
}
</style></head>
<body>${paginas.map(p => `<section class="hoja"><div class="doc">${p.map(bloqueHtml).join('\n')}</div></section>`).join('\n')}</body></html>`
}
