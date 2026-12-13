// npm test (node --test). Tickets en hoja A4.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aHtmlA4 } from './a4.ts'
import { ticketVenta } from './tickets.ts'
import type { Pagina } from './bloques.ts'

const biz = { name: 'La Constructora', ruc: '10123456789', address: null, phone: null, footer: null }

test('A4: una hoja por ticket, página A4', () => {
  const p: Pagina = [{ tipo: 'texto', texto: 'Hola' }]
  const html = aHtmlA4([p, p], 'Ticket #1')
  assert.match(html, /<title>Ticket #1<\/title>/)
  assert.match(html, /@page \{ size: A4/)
  assert.equal(html.match(/<section class="hoja">/g)?.length, 2)
})

test('A4: fila con importe a la derecha, sin partir por columnas', () => {
  const largo = 'PEGAMENTO PARA TUBOS DE PVC OATEY TRANSPARENTE DE 1/4 GALON'
  const html = aHtmlA4([[{ tipo: 'fila', izq: largo, der: '45.00', negrita: true }]])
  assert.ok(html.includes(`<span class="izq">${largo}</span><span class="der">45.00</span>`))
  assert.match(html, /font-weight:bold/)
})

test('A4: escapa el texto, respeta acentos, sangría y alineación', () => {
  const html = aHtmlA4([[
    { tipo: 'texto', texto: 'Cliente <Pérez & Cía> "Ñ"', alinear: 'centro', tam: 'doble' },
    { tipo: 'texto', texto: '2 x 1.50', sangria: 2 },
    { tipo: 'fila', izq: '  Yape', der: '30.00' },
    { tipo: 'linea' }, { tipo: 'espacio', alto: 2 },
  ]])
  assert.ok(html.includes('Cliente &lt;Pérez &amp; Cía&gt; &quot;Ñ&quot;'))
  assert.match(html, /font-size:17pt;text-align:center/)
  assert.match(html, /padding-left:1\.2em[^>]*>2 x 1\.50</)
  assert.ok(html.includes('<span class="izq" style="padding-left:1.2em">Yape</span>'))
  assert.ok(html.includes('<hr>'))
  assert.match(html, /height:1\.4em/)
})

test('A4: el ticket de venta completo (con la leyenda) entra', () => {
  const html = aHtmlA4([ticketVenta({ numero: 7, fecha: '2026-12-13T15:32:00Z', caja: 'Ferretería', pago: 'Yape',
    items: [{ description: 'CODO PVC', qty: 2, unit_price: 1.5 }], total: 3 }, biz)])
  assert.ok(html.includes('TICKET DE VENTA'))
  assert.ok(html.includes('No válido como comprobante de pago'))
  assert.ok(html.includes('S/'))
})
