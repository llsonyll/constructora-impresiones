# Agente de captura — Ferretería

Servicio de Windows que corre en DESKTOP-BJ2JFAA y detecta automáticamente cada trabajo de impresión/copia en:

- **PaperCut Print Logger** (CSV) → impresiones desde el PC hacia Epson L5590, L395 y la cola UPD del Konica.
- **SNMP del Konica bizhub C558** → copias walk-up (que no pasan por el PC).

**100% local.** No guarda nada en la nube — mantiene los últimos trabajos detectados en memoria y los sirve por `http://localhost:4000/jobs`, para que el POS (abierto en esa misma PC, panel 🖨️ de *Ventas*) los lea, muestre un aviso y se asignen a una venta o se ignoren.

## 1. Instalar

```
cd collector-agent
npm install
```

Requiere Node.js instalado en el PC (LTS, 18+).

## 2. Configurar

```
cp config.example.json config.json
```

Revisa/ajusta en `config.json`:
- `konica.ip` / `konica.community` si cambian.
- `papercut.logsFolder` (ruta exacta de los CSV; confírmala en tu instalación real).
- `papercut.ignoredPrinterContains`: textos que, si aparecen en el nombre de la impresora, hacen que esa fila se ignore (fax, PDF/XPS/OneNote, colas viejas del Konica).
- `localServer.allowedOrigin`: los dominios exactos de las apps que consultan al agente, como lista: hoy solo el POS en Vercel (`https://web-five-kohl-92.vercel.app`). También acepta un solo texto. Después de cambiarlo, reinicia el servicio. (La antigua app de GitHub Pages, `https://llsonyll.github.io`, ya no se usa.)

## 3. Correr

```
npm start
```

Deja esto corriendo y prueba imprimir algo o hacer una copia en el Konica. En la consola vas a ver líneas como:

```
[servidor local] escuchando en http://localhost:4000 (orígenes permitidos: https://web-five-kohl-92.vercel.app)
[konica] línea base establecida: BN=235588 Color=27831
trabajo detectado (#1): pc-print · 3 hojas · color=false
```

Si algo falla, revisa `state/agent.log`. Corta con Ctrl+C cuando quieras.

## 4. Probar

En la misma PC donde corre el agente:

- `http://localhost:4000/health` en el navegador → `{ "ok": true, ... }`: el agente está vivo.
- Encabezados CORS (PowerShell): `curl.exe -i -H "Origin: https://web-five-kohl-92.vercel.app" http://localhost:4000/health`
  debe mostrar **una sola** línea `Access-Control-Allow-Origin` con ese dominio.
- En el POS, *Ventas* → 🖨️: debe decir "🟢 Conectado" y listar los trabajos al imprimir o copiar. La primera vez
  Chrome puede pedir permiso para acceder a la red local: aceptarlo.

## 5. Instalar como servicio de Windows (para que corra siempre)

Ejecuta **como administrador**:

```
npm run install-service
```

Para quitarlo más adelante: `npm run uninstall-service` (también como administrador).

## Ticketera térmica (tickets de 80 mm)

El agente también manda los tickets del POS a una ticketera ESC/POS (Xprinter, Epson y compatibles) conectada a esta
PC. El POS arma los bytes; el agente los guarda en una **cola persistente** (`state/ticketera/cola.json` y un `.bin` por
trabajo) y los envía **en orden**: si uno falla (la ticketera dormida, sin papel, apagada), se reintenta ese mismo a
los 5 s, 10 s, 20 s… hasta cada 60 s, y los siguientes esperan. Si el agente se reinicia, retoma lo pendiente. Lo impreso o
cancelado se borra a los 7 días. Sin dependencias nativas: en Windows se usa PowerShell (scripts que el agente escribe
en la carpeta temporal, con BOM; los datos van por variables de entorno y un archivo).

Se configura desde el POS, en **Ticketera** (solo admin), abierto **en esta PC**. Los ajustes quedan en
`state/ticketera/ajustes.json` (no se versiona: actualizar el código no los pisa).

| Modo | Para qué | Cómo |
|---|---|---|
| `com` | Bluetooth (perfil serie) o USB-serie que Windows ve como puerto COM | `System.IO.Ports.SerialPort` (baudios configurables, 9600 por defecto; 20 s para escribir) |
| `windows` | Impresora instalada en Windows con su driver (USB, Bluetooth o red) | RAW con `winspool.drv` (`OpenPrinter` → `StartDocPrinter` RAW → `WritePrinter`), confirmando que salieron todos los bytes |
| `red` | Impresora con IP propia | TCP al puerto 9100, 10 s para responder |
| `archivo` | Probar sin impresora | Cada trabajo queda como `.bin` en `state/ticketera/impresiones` |
| `ninguna` | Sin ticketera | El POS imprime todo en PDF de 80 mm |

**Instalación:**
1. Bluetooth: emparejar la ticketera en Windows (Configuración → Bluetooth). Aparece como puerto COM («Standard Serial
   over Bluetooth link (COM5)»; si hay dos, suele servir el de salida). USB con driver: instalarla como impresora.
2. En el POS, **Ticketera** → elegir el modo → *Buscar dispositivos* → elegir el puerto o la impresora → *Guardar*.
3. *Imprimir prueba* y revisar: la regla de números debe llenar una línea exacta (si no, cambiar **columnas**: 48, 42
   o 32 en 58 mm), los acentos (si salen símbolos raros, cambiar la **página de códigos**; CP850 funcionó en Xprinter)
   y el final (sin cortador, desmarcar **Corta el papel**: solo avanza para arrancarlo).

**Lo aprendido:** si la ticketera Bluetooth «duerme», el primer envío falla y el reintento lo resuelve solo. El servicio
corre como *Sistema*: una impresora agregada solo para un usuario puede no verse en el modo `windows`; en ese caso,
usar el puerto COM o instalarla para todos los usuarios.

**Pruebas** (sin impresora ni `npm install`): `npm test` (cola en orden con reintentos, reinicio con pendientes, modo
archivo, red que falla y luego responde, rutas HTTP).

## Comprobantes descargados de SOL

El agente vigila las carpetas **Descargas** y avisa al POS cuando se baja una boleta o factura del portal SOL, para
registrarla en su venta sin escribir la serie y el número (ver *Descargas SOL* en `web/README.md`).

- **Carpetas**: `C:\Users\<usuario>\Downloads` de cada usuario de Windows (menos Public, Default, Default User y All
  Users; el servicio corre como *Sistema*, su propia carpeta no sirve), más hasta 10 que agregue el admin. La lista de
  usuarios se relee cada minuto. Al arrancar se anotan en el log las carpetas vigiladas.
- **Qué lee**: solo archivos que se llaman como los del portal (`^(BOLETA|FACTURA)[A-Z0-9]{4}-\d+…\.(zip|xml)$`, con
  `_1` o ` (1)` si se repiten), de 1 byte a 700 KB. Nunca `.crdownload`, `.part`, `.tmp` ni `.zip.exe`; nunca abre,
  ejecuta, borra ni mueve nada. Cada 2 s (`readdir` + `stat`): un archivo está listo cuando su tamaño y su fecha no
  cambiaron entre dos vueltas. Al empezar a vigilar una carpeta solo se toman los de los últimos 2 minutos. Un archivo
  (ruta + tamaño + fecha) se procesa una sola vez.
- **Lectura** (`src/comprobantes`, sin dependencias): ZIP por su directorio central + `inflateRaw` (si trae también la
  constancia de recepción `R-….xml`, se usa el .xml que sea boleta o factura); XML UBL 2.1 con un lector propio que no
  evalúa nada y rechaza `DOCTYPE`/entidades; UTF-8 estricto o, si no, Latin-1 leído como Windows-1252 (“ ” – salen
  bien), sin BOM, con CDATA. Toma
  tipo (01 factura, 03 boleta), serie-número, fecha y hora, RUC del emisor, cliente, ítems (precio con IGV de
  `PricingReference` tipo 01, o (valor + IGV) / cantidad), op. gravada, IGV, total y valor resumen (`DigestValue`).
  Un archivo inválido solo deja una línea en el log. Con el RUC de la tienda configurado, uno de otro RUC se ignora.
- **Entrega**: cada comprobante queda en memoria con un token al azar. `GET /descargas` lo anuncia sin datos del
  cliente; `POST /descargas/:token/tomar` lo entrega a **una** pantalla (la segunda recibe 409). Si nadie lo toma en
  30 s (o se tomó y no se registró en 10 min), queda «sin venta» en `state/comprobantes/sin-venta.json` (30 días) para
  registrarlo después. Los ya registrados quedan en `vinculados.json`: bajarlos otra vez no los vuelve a ofrecer
  (arrastrarlos a mano a la hoja sí, p. ej. tras *Quitar registro*; la base decide).
- **Ajustes**: `state/comprobantes/ajustes.json` (`activo`, `carpetas`, `ruc`), desde el panel del POS; sin ese
  archivo se usan `comprobantes.vigilarDescargas` (por defecto `false`) y `comprobantes.carpetaDescargas` de
  `config.json`. Se aplican sin reiniciar.
- **Seguridad**: como la ticketera, solo en 127.0.0.1 y para los orígenes de `allowedOrigin` (también los GET), y los
  POST exigen JSON. El agente no conoce los roles del POS: que el panel sea solo del admin lo controla el POS.
- **Pruebas**: `npm test` (filtro de nombres, ZIP y XML, codificación, carpetas, vigilancia, toma única, 30 s, rutas).

## Endpoints que expone el agente

- `GET /health` → `{ ok: true, agente, hora }` — solo para confirmar que está vivo.
- `POST /scan` → revisa PaperCut y el Konica en el momento, sin esperar el próximo intervalo, y responde `{ ok, nuevos }`. Lo usa el botón *Actualizar* del panel 🖨️ del POS. En el Konica da la copia por terminada aunque el contador no lleve 60 s quieto (si se pulsa a mitad de una copia, lo que falte sale como otro trabajo).
- Ticketera: `GET /ticketera` (ajustes y estado), `POST /ticketera/ajustes`, `GET /ticketera/dispositivos`
  (impresoras de Windows y puertos COM), `GET /ticketera/trabajos`, `POST /ticketera/trabajos` (`{ tipo, ref, titulo,
  datos }` con los bytes ESC/POS en base64) y `POST /ticketera/trabajos/:id/reintentar` | `/cancelar`. Como el resto,
  solo en 127.0.0.1 y para los orígenes de `allowedOrigin`.
- Comprobantes de SOL: `GET /descargas`, `POST /descargas/:token/tomar` | `/soltar` | `/vinculado` | `/descartar`,
  `POST /descargas/subir` (`{ nombre, datos }` en base64: archivo arrastrado en el POS), `GET|POST /descargas/ajustes`
  y `POST /descargas/probar` (`{ ruta }` → `{ existe, legible, archivos }`).
- `GET /jobs` → arreglo con los últimos trabajos detectados (hasta `localServer.bufferSize`, 300 por defecto). Cada uno: `{ seq, id, fuente, impresora, timestamp, hojas, color, ... }`. No hay forma de "marcar como leído" desde el agente — eso lo maneja la app web con su propio localStorage.

## Cómo funciona la detección (resumen)

- **Konica (SNMP)**: cada 30s lee los contadores de copias B/N y color. Cuando detecta que subieron y luego dejan de moverse por 60s seguidos, registra la(s) captura(s) con la cantidad de hojas que subió cada contador. Los contadores de *impresión* del Konica solo se usan como referencia en el log (cross-check), nunca generan un trabajo — las impresiones PC vienen únicamente de PaperCut.
- **PaperCut (CSV)**: cada 90s busca el CSV más reciente, lo relee completo, y usa una clave (hora+impresora+documento+páginas+copias) para no reportar dos veces la misma fila — sobrevive a reinicios sin duplicar ni perder trabajos.
- **Revisión manual** (`POST /scan`, botón *Actualizar* del POS): corre las dos revisiones al instante; las del Konica van en fila, así un intervalo y el botón al mismo tiempo no cuentan dos veces las mismas hojas.
- Ambos loops guardan su estado de deduplicación en `state/*.json`, así que un reinicio del PC o del servicio no genera duplicados. El buffer de `/jobs` en cambio es solo en memoria: si reinicias el agente, se vacía (pero no se pierden trabajos "de verdad", porque nunca llegaron a asignarse a una venta).

## ⚠️ Cosas a verificar en tu entorno real (no pude probarlas desde aquí)

- El parseo del CSV asume el encabezado exacto que me pasaste; si tu versión de PaperCut agrega/quita una columna, revisa `HEADER` en `src/papercutWatcher.js`.
- Las colas de red del Epson (`L5590 Series(Network)`, `L395 Series(Network)`) y el contador `printsColor` del Konica están sin confirmar.
- Copias duplex o A3 en el Konica: no sabemos aún si mueven los mismos OIDs. Si ves conteos raros, avísame y ajustamos.
- `node-windows` necesita permisos de administrador para instalar el servicio la primera vez.

## Nota sobre la nube

El agente no tiene dependencias de nube: las ventas las registra el POS en Supabase. Los trabajos pendientes
viven en el navegador del POS (localStorage), no en el agente.

