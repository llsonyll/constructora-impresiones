// Dibuja una Tarjeta (tarjeta.ts) en un lienzo y la devuelve como PNG para compartir por WhatsApp.
// Se dibuja a mano con el Canvas 2D (sin librerías): sale igual en todos los equipos, también sin internet, y no
// depende del CSS de la app. 1080 px de ancho (lo que WhatsApp muestra sin recomprimir de más); el alto, el que haga
// falta: se dibuja una vez para medir y otra en un lienzo de ese alto.
import type { Seccion, Tarjeta, Tono } from './tarjeta'

const ANCHO = 1080
const M = 64                       // margen lateral
const UTIL = ANCHO - 2 * M
const FUENTE = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif'

const TINTA = { fuerte: '#1c1917', normal: '#44403c', suave: '#78716c', tenue: '#a8a29e' }   // stone 900/700/500/400
const LINEA = '#e7e5e4'            // stone-200
const PISTA = '#f5f5f4'            // stone-100
const TONO: Record<Tono, { texto: string; fondo: string }> = {
  bien: { texto: '#4d7c0f', fondo: '#f7fee7' },     // listo-700 / listo-50
  mal: { texto: '#dc2626', fondo: '#fef2f2' },      // red-600 / red-50
  aviso: { texto: '#0f766e', fondo: '#f0f9f7' },    // marca-700 / marca-50 (sobra: igual que en la pantalla)
  neutro: { texto: '#44403c', fondo: '#f5f5f4' },
}

type Ctx = CanvasRenderingContext2D

function fuente(ctx: Ctx, px: number, peso: 400 | 500 | 600 | 700 = 400) {
  ctx.font = `${peso} ${px}px ${FUENTE}`
}

/** El texto en una línea de `ancho` px: si no entra, se corta con «…» (nunca se sale del recuadro). */
function ajustar(ctx: Ctx, texto: string, ancho: number) {
  if (ctx.measureText(texto).width <= ancho) return texto
  let lo = 0, hi = texto.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(`${texto.slice(0, mid).trimEnd()}…`).width <= ancho) lo = mid
    else hi = mid - 1
  }
  return `${texto.slice(0, lo).trimEnd()}…`
}

/** Parte un texto en líneas de `ancho` px (hasta `max`; la última con «…» si sobra). */
function lineas(ctx: Ctx, texto: string, ancho: number, max = 4) {
  const out: string[] = []
  let actual = ''
  for (const palabra of texto.split(/\s+/)) {
    const prueba = actual ? `${actual} ${palabra}` : palabra
    if (ctx.measureText(prueba).width <= ancho || !actual) actual = prueba
    else { out.push(actual); actual = palabra }
  }
  if (actual) out.push(actual)
  if (out.length > max) { out.length = max; out[max - 1] = ajustar(ctx, `${out[max - 1]}…`, ancho) }
  return out.map(l => ajustar(ctx, l, ancho))
}

/** Rectángulo con esquinas redondeadas solo arriba o a la derecha (el extremo del dato; la base queda recta). */
function barra(ctx: Ctx, x: number, y: number, w: number, h: number, extremo: 'derecha' | 'arriba' | 'todo', r = 4) {
  if (w <= 0 || h <= 0) return
  r = Math.min(r, w / 2, h / 2)
  const radios = extremo === 'derecha' ? [0, r, r, 0] : extremo === 'arriba' ? [r, r, 0, 0] : [r, r, r, r]
  ctx.beginPath()
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, radios)
  else ctx.rect(x, y, w, h)            // navegadores viejos: esquinas rectas
  ctx.fill()
}

function texto(ctx: Ctx, s: string, x: number, y: number, { px = 28, peso = 400 as 400 | 500 | 600 | 700, color = TINTA.normal, alinear = 'left' as CanvasTextAlign } = {}) {
  fuente(ctx, px, peso)
  ctx.fillStyle = color
  ctx.textAlign = alinear
  ctx.fillText(s, x, y)
}

function tituloSeccion(ctx: Ctx, s: string, y: number) {
  texto(ctx, s, M, y + 26, { px: 26, peso: 600, color: TINTA.suave })
  return y + 26 + 22
}

function seccion(ctx: Ctx, s: Seccion, y: number): number {
  ctx.textBaseline = 'alphabetic'
  switch (s.tipo) {
    case 'cifras': {
      const w = UTIL / s.cifras.length
      let alto = 0
      s.cifras.forEach((c, i) => {
        const x = M + i * w
        if (i > 0) { ctx.fillStyle = LINEA; ctx.fillRect(x - 1, y + 4, 2, 96) }
        const px = x + (i > 0 ? 28 : 0)
        const ancho = w - (i > 0 ? 28 : 0) - 12
        fuente(ctx, 24); texto(ctx, ajustar(ctx, c.etiqueta, ancho), px, y + 26, { px: 24, color: TINTA.suave })
        fuente(ctx, 44, 600); texto(ctx, ajustar(ctx, c.valor, ancho), px, y + 80, { px: 44, peso: 600, color: TINTA.fuerte })
        if (c.nota) { fuente(ctx, 22); texto(ctx, ajustar(ctx, c.nota, ancho), px, y + 114, { px: 22, color: TINTA.suave }) }
        alto = Math.max(alto, c.nota ? 120 : 92)
      })
      return y + alto
    }
    case 'barras': {
      y = tituloSeccion(ctx, s.titulo, y)
      for (const b of s.barras) {
        fuente(ctx, 30, 600)
        const wValor = ctx.measureText(b.valor).width
        texto(ctx, b.valor, M + UTIL, y + 30, { px: 30, peso: 600, color: TINTA.fuerte, alinear: 'right' })
        fuente(ctx, 28)
        texto(ctx, ajustar(ctx, b.etiqueta, UTIL - wValor - 24), M, y + 30, { px: 28, color: TINTA.normal })
        y += 44
        ctx.fillStyle = PISTA
        barra(ctx, M, y, UTIL, 20, 'todo')
        ctx.fillStyle = b.color
        barra(ctx, M, y, Math.max(6, UTIL * Math.min(1, b.fraccion)), 20, 'derecha')
        y += 20 + 26
      }
      return y - 26
    }
    case 'columnas': {
      y = tituloSeccion(ctx, s.titulo, y)
      if (s.leyenda.length) {
        let x = M
        for (const l of s.leyenda) {
          ctx.fillStyle = l.color
          barra(ctx, x, y + 4, 20, 20, 'todo')
          fuente(ctx, 24)
          texto(ctx, l.texto, x + 30, y + 22, { px: 24, color: TINTA.normal })
          x += 30 + ctx.measureText(l.texto).width + 36
        }
        y += 44
      }
      const alto = 240
      const n = s.columnas.length
      const paso = UTIL / n
      const ancho = Math.min(24, Math.max(4, paso - 4))
      const totales = s.columnas.map(c => c.partes.reduce((a, p) => a + p.valor, 0))
      const max = Math.max(...totales, 0.01)
      const iMax = totales.indexOf(Math.max(...totales))
      const top = y + 40                    // aire para la etiqueta del máximo
      const base = top + alto
      s.columnas.forEach((c, i) => {
        const x = M + i * paso + (paso - ancho) / 2
        let yy = base
        const visibles = c.partes.filter(p => p.valor > 0)
        visibles.forEach((p, j) => {
          const h = (p.valor / max) * alto
          const ultimo = j === visibles.length - 1
          ctx.fillStyle = p.color
          barra(ctx, x, yy - h, ancho, Math.max(ultimo ? 3 : 0, h - (ultimo ? 0 : 2)), ultimo ? 'arriba' : 'todo', ultimo ? 4 : 0)
          yy -= h
        })
      })
      ctx.fillStyle = LINEA
      ctx.fillRect(M, base, UTIL, 1)
      // Etiqueta del día con más venta, sobre su columna (sin salirse por los costados).
      fuente(ctx, 24, 600)
      const etiquetaMax = s.maximo
      const wMax = ctx.measureText(etiquetaMax).width
      const xMax = Math.min(M + UTIL - wMax / 2, Math.max(M + wMax / 2, M + iMax * paso + paso / 2))
      texto(ctx, etiquetaMax, xMax, base - (totales[iMax] / max) * alto - 12, { px: 24, peso: 600, color: TINTA.fuerte, alinear: 'center' })
      // Primer y último día debajo del eje.
      texto(ctx, s.columnas[0].etiqueta, M, base + 34, { px: 22, color: TINTA.suave })
      texto(ctx, s.columnas[n - 1].etiqueta, M + UTIL, base + 34, { px: 22, color: TINTA.suave, alinear: 'right' })
      return base + 34
    }
    case 'lista': {
      if (s.titulo) y = tituloSeccion(ctx, s.titulo, y)
      for (const f of s.filas) {
        if (f.separar) { ctx.fillStyle = LINEA; ctx.fillRect(M, y + 4, UTIL, 2); y += 10 }
        const peso = f.fuerte ? 600 : 400
        fuente(ctx, 30, 600)
        const wValor = ctx.measureText(f.valor).width
        texto(ctx, f.valor, M + UTIL, y + 34, { px: 30, peso: 600, color: TINTA.fuerte, alinear: 'right' })
        let wDetalle = 0
        if (f.detalle) {
          fuente(ctx, 26)
          wDetalle = ctx.measureText(f.detalle).width
          texto(ctx, f.detalle, M + UTIL - wValor - 28, y + 34, { px: 26, color: TINTA.suave, alinear: 'right' })
        }
        fuente(ctx, 28, peso)
        texto(ctx, ajustar(ctx, f.etiqueta, UTIL - wValor - wDetalle - 64), M, y + 34, { px: 28, peso, color: f.fuerte ? TINTA.fuerte : TINTA.normal })
        y += 50
      }
      return y - 8
    }
    case 'nota': {
      fuente(ctx, 26)
      const ls = lineas(ctx, s.texto, UTIL - 48)
      const h = ls.length * 36 + 32
      ctx.fillStyle = PISTA
      barra(ctx, M, y, UTIL, h, 'todo', 12)
      ls.forEach((l, i) => texto(ctx, l, M + 24, y + 42 + i * 36, { px: 26, color: TINTA.normal }))
      return y + h
    }
  }
}

/** Dibuja la tarjeta y devuelve hasta dónde llegó (el alto total). */
function dibujar(ctx: Ctx, t: Tarjeta, alto: number) {
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, ANCHO, alto)

  // Franja de arriba: negocio, título, período y filtros.
  fuente(ctx, 30)
  const filtros = t.filtros ? lineas(ctx, t.filtros, UTIL, 2) : []
  const franja = 216 + filtros.length * 40
  ctx.fillStyle = t.color
  ctx.fillRect(0, 0, ANCHO, franja)
  ctx.globalAlpha = 0.85
  texto(ctx, t.negocio.toUpperCase(), M, 72, { px: 26, peso: 600, color: '#ffffff' })
  ctx.globalAlpha = 1
  fuente(ctx, 56, 700)
  texto(ctx, ajustar(ctx, t.titulo, UTIL), M, 138, { px: 56, peso: 700, color: '#ffffff' })
  fuente(ctx, 32, 500)
  texto(ctx, ajustar(ctx, t.periodo, UTIL), M, 188, { px: 32, peso: 500, color: '#ffffff' })
  ctx.globalAlpha = 0.85
  filtros.forEach((l, i) => texto(ctx, l, M, 228 + i * 40, { px: 30, color: '#ffffff' }))
  ctx.globalAlpha = 1

  // Cifra principal.
  let y = franja + 56
  texto(ctx, t.destacado.etiqueta, M, y + 26, { px: 28, color: TINTA.suave })
  const tono = t.destacado.tono ? TONO[t.destacado.tono].texto : TINTA.fuerte
  fuente(ctx, 96, 700)
  texto(ctx, ajustar(ctx, t.destacado.valor, UTIL), M, y + 120, { px: 96, peso: 700, color: tono })
  y += 120
  if (t.destacado.insignia) {
    const c = TONO[t.destacado.insignia.tono]
    fuente(ctx, 30, 600)
    const s = ajustar(ctx, t.destacado.insignia.texto, UTIL - 48)
    const w = ctx.measureText(s).width + 48
    ctx.fillStyle = c.fondo
    barra(ctx, M, y + 24, w, 56, 'todo', 28)
    texto(ctx, s, M + 24, y + 63, { px: 30, peso: 600, color: c.texto })
    y += 80
  }

  for (const s of t.secciones) {
    y += 40
    ctx.fillStyle = LINEA
    ctx.fillRect(M, y, UTIL, 1)
    y = seccion(ctx, s, y + 40)
  }

  // Pie.
  y += 56
  texto(ctx, t.pie, M, y, { px: 22, color: TINTA.tenue })
  return y + 44
}

/** La tarjeta como PNG. */
export async function tarjetaPng(t: Tarjeta): Promise<Blob> {
  const medir = document.createElement('canvas')
  medir.width = ANCHO
  medir.height = 4000
  const alto = Math.ceil(dibujar(medir.getContext('2d')!, t, 4000))

  const lienzo = document.createElement('canvas')
  lienzo.width = ANCHO
  lienzo.height = alto
  dibujar(lienzo.getContext('2d')!, t, alto)
  return new Promise((resolve, reject) => lienzo.toBlob(b => (b ? resolve(b) : reject(new Error('No se pudo generar la imagen'))), 'image/png'))
}
