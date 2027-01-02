# La Constructora — plataforma (web)

React + TS + Vite + Tailwind + TanStack Query + Dexie (offline) + Supabase.
La antigua app de impresiones (`/index.html`, Firebase) se retiró el 13/10/2026; su historial está importado (ver abajo).

## Estructura

```
supabase/
  migrations/   esquema SQL + RLS (fuente de verdad del modelo)
  seed.sql      categorías iniciales + cómo crear el primer admin
web/
  src/
    features/   un directorio por módulo: pos/ inventory/ providers/ documents/ board/ auth/
    db/         Dexie: catálogo en caché + cola de ventas (outbox)
    lib/        supabase client, formato de moneda, turno
    components/ layout y UI compartida
    routes/     rutas protegidas por rol
    types/      tipos de dominio
```

**Filtros y pestañas**: sus colores salen de `lib/chip.ts` (`chip`, `chipColors`, `chipSelect`, `segmentIdle`,
`neutralIdle`) y, en el POS y en Caja, del `tone`/`idle` de `CAJA_THEME`. El que no está elegido se tiñe al pasar
el mouse (solo en equipos con mouse) y se oscurece al tocarlo; el elegido no cambia con el hover. Todos los botones
muestran la manito y un anillo de foco al navegar con teclado (`index.css`). Un filtro nuevo usa estas clases en
lugar de repetir los colores.

**Colores**: cada color tiene **un solo trabajo** y las clases llevan el nombre de ese trabajo (se definen en
`src/index.css`; las pantallas no usan `amber-*`, `sky-*` ni `green-*` sueltos):

| Clases | Color | Para qué |
|---|---|---|
| `marca-*` | petróleo | botones generales, sección activa, enlaces, foco y lo elegido fuera de una caja |
| `ferreteria-*` / `copias-*` | ámbar / índigo | la caja en la que se está cobrando (vía `CAJA_THEME`) |
| `aviso-*` | amarillo | **solo** advertencias que hay que atender (sin internet, sin stock suficiente…), con `components/Aviso` |
| `rojo-*` | rojo | error, agotado o negativo, vencido, falta dinero, anular, eliminar, devolver |
| `listo-*` | verde lima | guardado, hecho, cuadra |
| `whatsapp-*`, `agenda-*` | verde, varios | los botones de WhatsApp y los tipos de la Agenda |
| grises por rol (abajo) | gris | todo lo demás: textos, etiquetas de estado sin urgencia (*por sincronizar*, *revisar*), tipos |

El amarillo no se usa para nada de todos los días: si está siempre a la vista, el ojo se acostumbra y el aviso pierde
fuerza. El color **lleno** se reserva para la caja activa y el botón principal; un filtro elegido va en el tono suave
con borde. El **stock** se muestra con `components/StockLabel`: bajo (en el mínimo o debajo) en negrita con ↓; agotado o
negativo en rojo con ⊗.

**Tema Claro y Oscuro** (`lib/tema.ts`, `components/TemaToggle`): se elige en el menú de la cuenta (escritorio) o en
*Más* (celular), con cualquier rol, y se guarda **en ese equipo** (`localStorage`, `pos.tema`). Sin elegir es Claro: no
sigue al sistema operativo. Un script en `index.html` pone `<html data-theme="dark">` antes del primer dibujo, así no
hay destello blanco; funciona sin internet y en las pantallas de ingreso y contraseña nueva.

Los dos temas son las mismas clases con otros valores (`src/index.css`): **no se usan clases `dark:`** ni `bg-white`,
`stone-*` o `red-*` en las pantallas. Cada clase nombra un rol:

| Clases | Rol |
|---|---|
| `bg-fondo` → `bg-tarjeta` → `bg-elevada` | página → tarjeta o campo → hoja, diálogo o menú (en Oscuro, cada capa es más clara) |
| `bg-elegida` sobre `bg-relleno-fuerte` | pestaña elegida sobre su riel |
| `bg-relleno-suave`, `bg-relleno`, `bg-relleno-fuerte` | fondo suave, miniatura, etiqueta |
| `text-tinta`, `-2`, `-3`, `-suave`, `-tenue`, `-apagada` | texto e íconos, del principal al apagado |
| `border` (solo) y `border-borde-*` | separadores; los campos de formulario toman solos `borde-control`, más marcado en Oscuro |
| `bg-<color>-solido` | fondo lleno con texto blanco (botón, caja activa, contador) |
| `<color>-50…200`, `-300…600`, `-700…900` | fondo suave, borde, texto o ícono de ese color |

`marca-700` es texto o borde y se aclara en Oscuro: un botón lleno va con `bg-marca-solido`. `npm test` revisa el
contraste de los dos temas (4.5:1 en texto, 3:1 en íconos, bordes de campos y foco); un par nuevo se agrega en
`tema.test.ts`.

**Lo que no cambia con el tema**: lo impreso o en PDF (la paleta oscura solo vale en pantalla), sus vistas previas (las
hojas llevan la clase `papel` y usan `white` y `stone-*` fijos), las imágenes para WhatsApp, las fotos, y las pantallas
siempre oscuras (escáner e *Inventariar*). Ahí sí van los colores fijos de Tailwind.

**Navegación** (`components/Layout.tsx`): en el celular, pestañas abajo (las de todos los días de cada rol + *Más*);
en el escritorio, barra lateral con todas las secciones, sus avisos y, abajo, el **menú de la cuenta** (rol, tema y
*Salir*; las opciones nuevas van ahí). En tablet solo íconos, desde 1024 px con nombres. Una barra fija de ancho
completo usa `inset-x-main` (no `inset-x-0`) para no quedar debajo de la barra lateral.

## Puesta en marcha

Proyecto Supabase: `la-constructora` (`fsrlcvuhcfbojbextoax`, región sa-east-1). Migraciones de
`supabase/migrations/` ya aplicadas + categorías de `seed.sql`.

1. Nuevos usuarios: invitar el correo antes de crear la cuenta y nace con ese rol y activo:
   `insert into role_invites (email, role) values ('correo@ejemplo.com', 'cajero');`
   Luego Supabase → Authentication → Users → *Add user* (marcar *Auto Confirm User*).
2. Usuario ya creado sin invitación: `update profiles set role='cajero', active=true where id='<uuid>';`
3. `cd web && npm install && npm run dev` (usa `.env.development`).

`.env.development` / `.env.production` contienen solo la **clave publicable** (es pública por diseño,
viaja en el JS del navegador; la seguridad la da RLS). Nunca poner ahí la `service_role`/secret key.

Precios: el catálogo guarda precios **con IGV incluido**; el POS desglosa Op. gravada + IGV 18%.

Los usuarios nuevos quedan `active=false` hasta que un admin los apruebe.

## Acceso (pantalla de ingreso)

- **Ingresar** con correo y contraseña. El ojo de cada campo de contraseña la muestra u oculta mientras se escribe.
- **Crear cuenta**: nombre, correo y contraseña (mínimo 8, repetida). El perfil nace `cajero` e inactivo y la persona
  ve «pendiente de aprobación» (con *Cerrar sesión*) hasta que un admin la active. Si su correo estaba en
  `role_invites`, nace con ese rol y activa. Con *Confirm email* activo en Supabase, primero debe abrir el enlace
  del correo. Registrarse es seguro: un perfil inactivo no tiene rol y RLS no le deja ver ni tocar nada.
- **¿Olvidaste tu contraseña?** envía un enlace (`resetPasswordForEmail`). El mensaje es el mismo exista o no la
  cuenta. Al abrir el enlace, la app pide la contraseña nueva antes de entrar. Si el enlace venció o ya se usó,
  la pantalla de ingreso lo avisa.
- Los correos vuelven a la URL desde la que se pidieron. En Supabase → Authentication → URL Configuration,
  *Site URL* debe ser la de producción y *Redirect URLs* incluir producción y las vistas previas de Vercel
  (`https://*-<equipo>.vercel.app/**`). Sin SMTP propio, Supabase envía pocos correos por hora.

## Inventario (admin, almacén)

- Lista pensada para el celular: buscador fijo arriba (nombre, marca, SKU o código; 📷 escanea), dos selectores
  (estado: *Sin precio / Por revisar / Stock bajo / Stock negativo / Sin ubicación / Inactivos / Recientes* y categoría) y filas con precio y stock.
  En escritorio se ven además categoría, costo y margen. Se dibujan 60 filas y *Ver más* agrega otras tantas.
- Agregar: botón flotante *+ Nuevo* en el celular, o *+ Crear «…»* cuando la búsqueda no encuentra nada (precarga el nombre).
- El editor muestra primero nombre, precio y costo (con sugerencias de recargo), y *Guardar* queda fijo al pie,
  con el motivo al lado si no se pudo guardar o si una presentación está incompleta.
- Editor: poner precio activa el producto (aparece en el POS); sugerencias de precio por recargo sobre costo.
- Stock solo cambia por movimientos: ajuste individual (`adjust_stock`), **Conteo de stock**
  (`bulk_adjust_stock`, una transacción; el borrador del conteo se guarda en el navegador) o **Contar este casillero**
  (ver *Ubicaciones*). Los conteos guardan la hora de cada cantidad (`counted_at`) y la diferencia se calcula contra el
  stock que había a esa hora: el actual menos ventas, anulaciones, compras y devoluciones posteriores (una venta cuenta por
  su `sold_at`; los ajustes posteriores no se descuentan). Sin `counted_at` (equipos sin actualizar), contra el stock actual.
  En el conteo, *Solo sin contar* oculta lo ya contado al marcarlo o al cambiar la búsqueda o la categoría; lo que se va
  contando sigue a la vista, para terminar de escribir la cantidad o corregirla.
- **Surtido** (`/inventario/surtido`): el stock de una línea como tabla **color × presentación** para decidir qué
  pedir (p. ej. ESMALTE · CRONS: filas por color, columnas 1/32 · 1/16 · 1/8 · 1/4 GL). Se elige una marca (tarjetas
  con cuántos productos tiene y cuántos hay por reponer), y se filtra por categoría, presentación, búsqueda (“azul”),
  *Solo agotados o bajos* e *Incluir inactivos*; los filtros quedan en la dirección. Casilla roja = agotado, gris en
  negrita = en o bajo el mínimo, `·` = ese color no existe en ese tamaño, `×2` = producto repetido; fila *Total* por tamaño.
  **Tocar** una casilla suma 1 a la cantidad a pedir y **mantenerla presionada** (o clic derecho) quita 1; la casilla
  muestra `+cantidad` y lo que hay. *+ Agotados al pedido* agrega de una vez los agotados o bajos de la línea (hasta el
  mínimo, o 1). El pedido se guarda en el equipo; *Armar pedido* abre una orden de compra nueva con esos productos y
  cantidades, **sin costos** (para pedir precios) y con el proveedor ya elegido si todos son del mismo; el botón de copiar
  deja la lista para pegarla en un mensaje.
  - **Casilla vacía (`·`)**: ese color no existe en ese tamaño. Tocarla abre el alta rápida con el producto armado
    como los de su línea (otro color del mismo tamaño con el color cambiado: «ESMALTE CRONS 1/4 GL BLANCO» →
    «… AMARILLO LIMON»; si no, el mismo color en otro tamaño) y marca, categoría, unidad y proveedor de la línea.
    *Crear y agregar al pedido* lo crea **por revisar** y sin precio (inactivo: no sale en Ventas) y lo marca en el
    pedido; los inactivos que están en el pedido se ven en la tabla aunque no se incluyan inactivos. El costo se pone
    en la orden y el precio al recibirla.
  - Línea, presentación y color **se leen del nombre** (`features/inventory/assortment.ts`), no hay campos aparte:
    tamaño = número + unidad (GL, LT, ML, KG, W, M, MM, pulgadas `"`; "GALON" solo = 1 GL; una fracción sin unidad
    como "1/8" toma la de su línea), color = desde la primera palabra de color (BLANCO, AZUL, CAOBA, CATERPILLAR…)
    hasta la marca, el tamaño o una coma, y línea = lo que queda + la marca escrita en el nombre (si no hay, la de la
    ficha). Así ESMALTE CRONS con marca *CPP PINTOR* en la ficha cae igual en ESMALTE · CRONS. Si un producto sale en
    otra línea, se corrige su **nombre** siguiendo el patrón de los demás (TIPO MARCA TAMAÑO COLOR).

## Etiquetas de precio (`/inventario/etiquetas`, admin y almacén)

Etiquetas para los estantes de la tienda física, en hojas A4 de **12** (2 × 6), **18** (3 × 6) o **30** (5 × 6) para imprimir o
guardar como PDF (`features/labels/`).
- Se van **acumulando** en una lista: buscando (nombre, código o ubicación: `e2n5` trae lo de ese casillero y
  *+ Agregar los N resultados* los suma de una vez), escaneando, con un lector USB (Enter) o con el botón **Etiqueta**
  en la ficha del producto (Inventario). Un producto no se repite en la lista: para más de una etiqueta suya se suben
  sus **copias** (− / +). Quitar y *Vaciar* tienen *Deshacer*.
- La lista se guarda **en el equipo** (`localStorage` `etiquetas-lista`, solo ids y copias) y no se borra al
  imprimir: después de imprimir se ofrece *Vaciar lista*. Nombre y precio se leen del inventario al imprimir, así
  siempre salen los vigentes. El botón *Etiquetas* del inventario muestra cuántos hay.
- Cada etiqueta: nombre del negocio, nombre del producto (letra más chica si es largo), marca si el nombre no la
  dice, hasta 3 presentaciones en las anchas y 2 en las angostas y chicas (Docena (12) S/ 3.00), el **precio** grande con la unidad (*c/u*, *el metro*,
  *el kilo*…) y el SKU. Sin costos ni stock. Sin precio, sale una línea en blanco para escribirlo a mano.
- Tres tamaños de la misma altura (el elegido queda en el equipo): **2 × 6** (97 × 47 mm, 12 por hoja, por defecto),
  **3 × 6** (65 × 47 mm, 18 por hoja, más chica; el nombre muy largo se corta en 3 renglones) y **5 × 6** (39 × 47 mm,
  30 por hoja, para productos pequeños: letra más chica, el nombre hasta 4 renglones, las presentaciones una por renglón,
  el precio de 4 cifras un poco más chico y la unidad baja de renglón si no entra). Líneas punteadas para cortar. La hoja se mide en `cqw` (`index.css`, `.label-*`): la vista previa
  es la hoja a escala y al imprimir la página va sin márgenes del navegador (la hoja trae los suyos, 8 mm), así no
  salen la fecha ni la dirección. Imprimir con escala al 100 %.
- Pendiente: **código QR** en la etiqueta (ficha o precio en línea) cuando haya un dominio propio.

## Búsqueda de productos: sinónimos y otros nombres

Un mismo producto se pide de varias formas ("amarra", "cintillo", "precinto"). Una sola búsqueda (`src/lib/search.ts`,
hook `useProductMatcher`) en Ventas, Inventario, Conteo, Precios, Ubicaciones, Órdenes de compra y Cotizaciones:
- Sin mayúsculas ni tildes ("tuberia" = TUBERÍA), palabras en cualquier orden ("amarra negra") y por la raíz de cada
  palabra ("amarra", "amarre" y "amarras"; "cintillo" y "cintillos"). Lo escrito se busca en cualquier parte del nombre,
  la marca o el SKU, como antes ("flex" encuentra SIKAFLEX). El código de barras o SKU exacto sale primero.
- **Enter** en el buscador de Ventas e Inventario: un código exacto agrega (o abre) el producto y uno sin resultados ofrece
  crearlo; con resultados a la vista solo cierra el teclado del celular.
- **Otros nombres** del producto (`products.aliases`): campo *También se conoce como* en la ficha (separados por coma).
  Para nombres que solo aplican a ese artículo.
- **Sinónimos** compartidos (`search_synonyms`, un grupo por fila): buscar una palabra o frase del grupo encuentra las
  demás ("cintillo" → AMARRA PLÁSTICA; "cinta métrica" → WINCHA, HUINCHA, FLEXÓMETRO; "sacapuntas" → TARJADOR). Un sinónimo
  cuenta como palabra entera ("toma" no trae TOMATIERRA) y los grupos no se encadenan. Las palabras *de, para, con…* no
  cuentan ("cinta de aislar" = "cinta aislar"). Lista inicial de 38 grupos armada con los nombres del catálogo.
- Orden: lo escrito en el nombre, luego en otros nombres, luego por sinónimo; a igual coincidencia, el orden de
  siempre (en Ventas, lo más usado en el equipo).
- **Inventario → Sinónimos** (`/inventario/sinonimos`, admin y almacén): ver, buscar, crear, editar y eliminar grupos
  (al menos dos términos; avisa si una palabra ya está en otro grupo) y *Probar la búsqueda*. RLS: todos leen,
  escriben admin y almacén. Los sinónimos se descargan con el catálogo (Dexie `synonyms`), así la búsqueda funciona sin
  internet; al abrir la pantalla de Sinónimos el equipo los actualiza en el momento.

## Presentaciones: venta por docena, ciento, bolsa…

- Un producto se vende en su unidad base (`products.unit`, la del stock) al precio de venta y, además, en las
  presentaciones de `products.presentations` (`[{ name, qty, price }]`, `qty` en la unidad base). Ej. TIRAFON 8x1:
  und S/0.30, Docena (12) S/3.00, Ciento (100) S/20.00; CLAVO por kg: Bolsa (5 kg).
- Se cargan en la ficha del producto (*Presentaciones*, atajos Docena, Ciento, Bolsa…); muestra el precio por unidad
  base y cuánto más barato sale que suelto.
- En Ventas, tocar un producto con presentaciones abre el selector (`features/pos/PresentationPicker.tsx`): suelto,
  docena, ciento… con cantidades; "1 docena y 3 sueltos" = dos líneas en el ticket. La línea de una presentación se
  describe "TIRAFON DE 8x1 PULGADA · Docena" y lleva `factor` (unidades base por unidad vendida).
- `create_sale` guarda `sale_items.factor`, descuenta `qty × factor` del stock y el costo como `costo base × factor`
  (el margen de Reportes sigue siendo `subtotal − unit_cost × qty`). Anular repone lo mismo. Ventas sin `factor`
  (equipos sin actualizar) cuentan como 1.
- Cotizaciones: al buscar un producto se ofrecen también sus presentaciones; *Pasar a venta* conserva el `factor`.
  En cotizaciones y notas de venta la línea de una presentación va sin unidad aparte (la descripción ya la nombra).
- El stock, los conteos y las compras siguen en la unidad base.

## Ubicaciones físicas (`/inventario/ubicaciones`)

- Código `MUEBLE[-CUERPO]-NIVEL[-SECCIÓN]` (p. ej. `E2-N5`, `E4-N3-B`, `E0-B-N2-F`): nivel contado de **arriba hacia abajo**
  (N1 = repisa más alta), sección de izquierda a derecha. En `locations` las partes van por separado (`furniture`,
  `body`, `level`, `slot`) y `code` se calcula de ellas (para un plano interactivo más adelante). Cargados E0–E5 (106).
- Tipos con un solo nivel y sin cuerpos (`isSingleLevel`): **colgador** (`C1`, tramos de la barra como secciones) y
  **depósito** (`D1` = depósito general, todo lo que no está en la ferretería; si más adelante hay zonas fijas se agregan
  como secciones `D1-N1-A`…, u otro depósito `D2`). El N1 no se muestra y se buscan por la forma corta (`C1-A`, `D1`);
  *Ir a…* y el autocompletado también aceptan el tipo o la descripción sin tildes (`deposito`).
- `product_locations`: un producto puede estar en varias ubicaciones; una es la **principal** (la que se ve en Ventas: la
  primera que se asigna, salvo que sea un depósito y después se agregue una de la tienda, que pasa a serlo; los triggers
  mantienen una sola y, al quitarla, pasa a otra, de la tienda antes que del depósito; un depósito se puede marcar a mano).
  `qty` es **referencial**: el stock real es `products.stock` (movimientos). Cada venta la descuenta (trigger
  `stock_movements_locations`): **primero de la tienda y después del depósito** (y dentro de cada una, la principal y
  luego las más antiguas), sin bajar de 0; una anulación o devolución la repone en la primera con cantidad, en el mismo
  orden (migración `20261127180000_vender_desde_tienda`). Las ubicaciones sin cantidad (`null`) no se tocan, y compras y
  ajustes tampoco las mueven.
- **Stock negativo** (vendido sin stock en el sistema): aviso rojo en *Ubicaciones* con enlace a *Inventario → Stock
  negativo* y un punto rojo en cada casillero que tiene alguno (admin y almacén); en el detalle del casillero su stock sale
  en rojo. Se corrige contándolo (*Contar este casillero*).
- Pantalla *Ubicaciones*: mueble → cuadrícula por nivel/sección con cuántos productos hay; tocar un casillero muestra
  sus productos y permite agregar buscando o **escaneando seguido** (código desconocido → alta rápida). *Ir a…* acepta
  `e2n5`. *+ Ubicación* crea una o un mueble entero (niveles desde/hasta × secciones). Con productos no se elimina:
  se desactiva. *Editar mueble* corrige un mueble entero (niveles, secciones por nivel, código, tipo) o lo elimina,
  con la RPC `reshape_furniture` (una transacción; nunca quita una casilla con productos).
- **Agregar o mover niveles** (admin y almacén): tocar `N1`, `N2`… en la cuadrícula abre *Agregar nivel encima / debajo*
  (nivel entero o con secciones, descripción opcional) y *Subir / Bajar* (cambia de lugar con el vecino). Los productos
  van ligados a la casilla por su id, así que se mueven solos con su nivel; solo cambian los números y los códigos. Como
  N1 es la más alta, agregar encima corre +1 a ese nivel y a todos los de abajo (E8-N1 → E8-N2…): antes de confirmar se
  listan los códigos que cambian para reemplazar sus etiquetas (`features/locations/levels.ts`). RPC `insert_level` y
  `swap_levels` (una transacción, migración `20261216170000_insertar_mover_niveles`; el `UNIQUE (code)` es
  `deferrable` para poder renumerar en el lugar). No aplica a colgadores ni depósitos (un solo nivel).
- Cada producto de un casillero muestra miniatura, stock y precio; al tocarlo se abre una **vista rápida** (foto, stock,
  precio de venta, cantidad referencial y otras ubicaciones) con **Agregar al ticket** (admin y cajero; va a la caja del producto,
  con *Deshacer* y *Ver ticket*). Los tickets del POS viven en `CartsProvider` (`features/pos/useCart.tsx`), compartidos
  por toda la app y guardados en el equipo (`localStorage` `pos.tickets`): cambiar de pantalla o recargar no los pierde.
- **Contar este casillero** (`/inventario/ubicaciones/:id/contar`, admin y almacén; botón en el detalle del casillero):
  ubicar, anotar cantidades y corregir el stock en una sola pasada. La lista trae lo ya ubicado ahí; lo demás se agrega
  buscando o **escaneando seguido** (código desconocido → alta rápida) y sale como *nuevo aquí*. Se escribe cuánto hay;
  en blanco = no se toca; *No va aquí* quita el producto del casillero (cuenta como 0 ahí). *Revisar y guardar* muestra
  qué se ubica y qué stock cambia (antes → después). Lo guarda la RPC `count_location` (una transacción, migración
  `20261127120000_conteo_casillero`): cada producto queda ubicado ahí con esa cantidad y su stock pasa a **lo contado
  aquí + lo anotado en sus otras ubicaciones**, con un movimiento de ajuste (en *Actividad*: «Conteo de E2-N5: N productos
  ajustados»). Si otra ubicación del producto no tiene cantidad, el stock no se toca y se avisa dónde falta contar (con
  enlace a esa ubicación). El borrador queda en el equipo por casillero (`localStorage` `conteo-casillero-<id>`) con la
  hora en que se contó cada línea: el stock se corrige contra el que había a esa hora (`stock_at`), así las ventas hechas
  entre el conteo y el guardado no se pierden. `/inventario/ubicaciones?ir=E2-N5` abre esa ubicación.
- **Mover entre ubicaciones** (RPC `move_to_location`, migración `20261127200000_mover_entre_ubicaciones`, admin y
  almacén): resta de una ubicación y suma en otra (la asigna si el producto no la tenía); **el stock no cambia**. No deja
  mover más de lo anotado en el origen (hay que contarlo antes); un origen sin cantidad no se toca. Desde la ficha
  (*Mover* en cada ubicación) y desde **Reponer** (`/inventario/reponer`, aviso en *Ubicaciones*): lista lo que en la
  tienda está en su mínimo o menos (sin mínimo: agotado en el estante), con cantidad anotada, y que tiene cantidad en un
  depósito (`features/locations/restock.ts`). Propone bajar lo que falta para el doble del mínimo (sin mínimo, todo lo
  del depósito), del depósito con más cantidad a la ubicación principal de la tienda; *Mover* lo hace.
- Ficha del producto: sección *Ubicación en tienda* (autocompletado, ★ principal, cantidad, mover, quitar).
- Inventario: 📍 en cada fila, filtro *Sin ubicación* (sin servicios) y búsqueda por código (`E2-N5` o `E4`).
  Ventas: la ubicación principal se ve en la tarjeta (va en el catálogo offline) y también se puede buscar por código.
- **Dibujo del casillero** (`SlotDrawing.tsx`, `drawing.ts`): en Ventas, el detalle del producto (botón de la esquina de la
  tarjeta) dibuja su mueble (o cuerpo) con el casillero pintado y lo dice en palabras («Nivel 3 de 7 desde arriba · sección
  2 de 2 desde la izquierda»). Con varias ubicaciones empieza por la principal; tocar otra la muestra. Sale de `locations`
  (guardadas en Dexie con el catálogo, funciona sin internet), así que cambia solo al editar el mueble. Respeta el orden,
  no las medidas reales. El depósito va sin dibujo: solo su nombre y descripción.
- Lectura para todos los roles; escritura admin/almacén (RLS). El **cajero** la ve en solo lectura (en *Más*): busca dónde
  está un producto y lo agrega al ticket, sin *+ Ubicación*, *Editar mueble*, *Editar*, agregar/quitar productos ni el
  aviso de *sin ubicación*.

## Proveedores y compras (admin, almacén)

- **Proveedores**: alta/edición (RUC, contacto, teléfono con enlace a WhatsApp). No se borran: se desactivan.
- **Órdenes de compra** (`OC-0001…`): borrador → *Esperando precios* (`solicitada`) → *Precios recibidos* (`cotizada`)
  → *Pedido enviado* (`enviada`) → **recibida** (o cancelada). Se pueden saltar pasos: enviar el pedido sin pedir
  precios, o recibir sin haberlo enviado. Vocabulario: en compras se **piden precios**; "cotización" queda para la de
  venta a un cliente (Documentos).
  Agregar productos buscando o escaneando, *+ stock bajo del proveedor*, o crear uno nuevo al vuelo.
  Costos con o sin IGV por orden (si son sin IGV, al costo del producto se le suma 18%).
  *Pedir precios* y *Enviar pedido* abren una hoja con tres formas de enviarla (WhatsApp con el mensaje armado, PDF en
  el formato que corresponde, o *Ya lo envié de otra forma*); las tres cambian el estado y, desde borrador, el aviso
  ofrece *Deshacer*. Con la orden en *Esperando precios*, al guardar con todos los costos pasa sola a *Precios
  recibidos* (y vuelve si se borra uno). La orden muestra la fecha de cada paso.
  **PDF** (`/proveedores/ordenes/:id/pdf`, `PurchaseOrderPdfPage`): la orden en una hoja A4 para imprimir o guardar
  como PDF (como en Documentos), en dos formatos: *Solicitud de precios* (sin precios, columnas en blanco para que
  el proveedor los complete; la opción por defecto si la orden espera precios o ninguna línea tiene costo) u *Orden de
  compra* (con costos y total; la opción por defecto en los demás casos, y los que faltan salen en blanco). Sin datos
  internos (SKU, stock, precio de venta); la nota de la orden solo si se marca. Guarda la orden antes si hay cambios.
- **Recibir** (`receive_purchase_order`, una transacción): entra el stock (movimiento `compra` con la
  OC y la factura), cada costo queda en el historial y el producto sin proveedor queda asignado.
  Luego muestra costo anterior → nuevo y margen, para corregir precios ahí mismo (el campo sale abierto en
  los que no tienen precio o quedan con margen bajo; en los demás se toca el precio), y ofrece **ubicar toda la orden de
  una vez**: *Cada uno a su ubicación* (la principal; sin ubicación, al depósito) o *Todo al depósito* (suma lo recibido a
  la cantidad de la ubicación con `move_to_location`, sin origen; los ya ubicados no se repiten). Cada renglón muestra
  foto, ubicaciones y si tiene nota; tocarlo abre su detalle: **ubicación** (la primera que se agrega, o
  *+N aquí* en una que ya tenía, suma lo recibido a su cantidad referencial, una sola vez), **descripción /
  notas** (`products.notes`), **foto** y *Ficha completa* (el editor del inventario).
- **Historial de costos** (`product_cost_history`): cada compra (proveedor, OC, cantidad), cada cambio
  manual y los costos iniciales del catálogo. `product_costs.cost` es solo la referencia nominal (el
  último). Se ve en el editor del producto y, en la orden, la última compra con proveedor y fecha.
- Reglas en la BD (`po_guard`): una orden recibida no se edita ni se borra (solo el N° de factura) y
  solo se recibe por el RPC.
- **Costos vacíos** (`20261104010000_oc_costos_por_cotizar`): el costo de una línea puede quedar vacío
  (`purchase_order_items.unit_cost` null) mientras la orden está abierta, para guardar y enviar la lista de
  lo que se quiere pedir y escribir los costos cuando el proveedor da precios. La orden avisa cuántos faltan, ofrece
  *Usar último costo* y el total cuenta solo los que tienen. Para **recibir** hacen falta todos: la pantalla marca en
  rojo los vacíos y la BD lo exige (trigger `purchase_orders_require_costs`, que también lo pide para `cotizada`).
- **Pedir precios** (`20261114000000_oc_estados_precios`, `20261114010000_oc_solicitud_precios`): estados
  `solicitada` y `cotizada` en `po_status`, fechas `quote_requested_at` y `quoted_at`. `po_guard` valida los pasos
  (solicitada desde borrador; cotizada solo desde solicitada; enviada desde borrador, solicitada o cotizada; borrador
  desde cualquiera abierta o cancelada, y limpia las fechas de los pasos siguientes). `save_purchase_order` hace el
  paso solicitada ↔ cotizada según falten costos; `receive_purchase_order` recibe desde cualquier estado abierto.
  La lista tiene el filtro *Esperando precios*.
- **Faltantes** (pestaña de Proveedores, `product_needs`, migración `20261104000000_faltantes`): lo que se necesita
  y aún no se consiguió, para que no se pierda en papeles: líneas que un proveedor no atendió, lo que pidió un cliente
  y no había, stock bajo o anotado a mano. Puede ser un producto del catálogo o solo una descripción ("Acople 7/8 a
  1/2"); *Registrar* lo da de alta (alta rápida) y lo enlaza. Estados: **pendiente → atendido / descartado**
  (*Ya llegó*, *Descartar*, *Reabrir*).
  - Los pendientes se agrupan por proveedor; *Pedir N en una orden* abre una orden nueva con los que están en el
    catálogo (`?faltantes=…`; la cantidad se copia si está en la unidad del producto, si no queda 1 para revisar) y,
    al guardarla, quedan enlazados ("Pedido en OC-000N").
  - Trigger `product_needs_on_po`: al **recibir** una orden se atienden los faltantes pendientes de sus productos
    (estén o no enlazados) y se sueltan los enlazados cuyo producto se quitó; al **cancelarla** se sueltan.
  - RLS: admin y almacén. Cada alta y cambio de estado queda en *Actividad* (tipo *Faltantes*). La habilidad
    `/pedidos` registra aquí lo que un proveedor no atendió.
  - Desde el **Tablero** cualquiera (también caja) anota una *Falta producto*: crea el faltante (referencia *Tablero*)
    y su tarjeta se cierra cuando se atiende. Ver *Tablero*.
- Pendiente (en pausa): **adjuntar el escaneo de la factura** (PDF o foto) a la orden de compra. Hoy solo queda el
  N° (`invoice_ref`); la habilidad `/facturas` lee el escaneo en una carpeta temporal y no lo guarda. Idea: bucket
  **privado** `compras` (admin/almacén, enlaces firmados; no como `product-images`, que es público) y tabla
  `purchase_order_attachments` (orden, ruta, tipo factura/guía/cotización, nombre, tamaño, quién y cuándo), aparte de
  `purchase_orders` para poder adjuntar aun con la orden recibida (`po_guard`). Sección *Comprobantes* en la orden
  (subir PDF o foto comprimida, ver, descargar); enlace *ver factura* en el historial de costos del producto vía
  `product_cost_history.po_id`; y que `/facturas` suba el PDF al crear el borrador. Cuidar el espacio (1 GB en el plan
  gratuito, ~10 MB por PDF). No va en *Documentos*: esa sección es de lo que el negocio emite (ventas).

## Celular: escaneo, fotos y alta rápida

- **Escaneo**: cámara trasera; detector nativo (Chrome/Android) o ZXing-WASM (iPhone). El `.wasm` va
  empaquetado y precacheado por la PWA, así que escanea sin internet.
- **Fotos**: se comprimen en el teléfono (1024 px, JPEG ~100 KB) y se suben al bucket público
  `product-images`; escritura solo admin/almacén. Ruta en `products.image_path`.
  Se muestran con `components/ProductImage.tsx`: pulso gris mientras carga, miniatura genérica (caja) si el
  producto no tiene foto, e ícono de foto rota si no se pudo cargar (p. ej. sin internet y nunca vista en ese
  equipo; ver *Offline*). En el POS todos los
  productos llevan recuadro de foto; los servicios, solo si tienen una. Al subir, la foto nueva se ve al instante
  con un indicador encima.
- **Poner precios** (`/inventario/precios`): tarjetas una por una (sin precio / sin foto / sin código),
  escanear para saltar al producto, asignar código, foto y precio → *Guardar y siguiente*.
- **POS**: escanear agrega al ticket; si el código no existe, alta rápida (nombre + precio, SKU `NUE-0001…`,
  marcado *por revisar*) y se agrega. Sin internet o sin permiso → ítem libre.
- **Aviso de duplicados en el alta rápida** (Ventas, Órdenes, Surtido, Ubicaciones, Precios, Faltantes): al escribir el
  nombre se busca en el servidor (`findSameName`, activos e inactivos; sin importar mayúsculas, tildes, signos ni
  espacios) y, si ya existe, se muestra con SKU, precio y estado y **Usar este** lo toma en lugar de crear otro (en
  Ventas solo si está activo y con precio). El botón pasa a *Crear otro igual de todas formas*. Así no se repite un
  producto sin precio que, por estar inactivo, no se veía.

## Dos cajas: Ferretería y Copias y librería

- Cada categoría tiene su caja (`categories.caja`): *Fotocopias*, *Impresiones* y *Librería* van a **Copias y librería**;
  el resto (y los productos sin categoría) a **Ferretería**. Para mover un producto de caja, cambia su categoría.
- En **Ventas** se elige la caja arriba (queda guardada en el equipo). Cada caja tiene su color, su catálogo, sus
  categorías como filtros y su propio ticket (se puede dejar uno a medias y atender en la otra).
- **Líneas del ticket**: foto del producto, nombre, cantidad y subtotal. Se quitan con la ✕ o, en el celular,
  deslizándolas a la izquierda; las dos dan *Deshacer*.
  Vaciar la cantidad para escribir otra (o pasar por «0» al escribir 0.5) no quita la línea: mientras tanto vale la que
  tenía (`QtyInput.tsx`). Un **ítem libre** sin precio no se agrega; si es gratis, se escribe 0.
- **Cobrar a otro precio** (`features/pos/linePrice.ts`, cualquier rol que venda): bajo el subtotal va el precio por
  unidad (*S/ 2.00 c/u*); al tocarlo se escribe el que se cobró (acepta coma) y la línea se recalcula. Vale **solo para
  esa venta**: el catálogo no cambia (para eso, Inventario). Si queda distinto al del catálogo (o al de la presentación),
  el precio sale en petróleo con *Lista S/ 2.00 · Volver*. La venta guarda el precio cobrado, así que *Hoy*, *Reportes*,
  el ticket y los datos para SOL salen con ese precio. Si con el cambio la línea queda igual a otra del mismo producto,
  se juntan. Lo devuelto en un cambio no se edita (se devuelve a lo que pagó).
- **Cobrar un total redondo** (3 tornillos de S/ 0.70 por S/ 2.00): se toca el **subtotal** de la línea y se escribe lo
  cobrado. El precio por unidad sale de dividir y se guarda con 6 decimales (`sale_items.unit_price numeric(16,6)`,
  `20261214000000_precio_unitario_decimales`): en pantalla y en el ticket se ve *S/ 0.67 c/u*, pero el subtotal queda en
  S/ 2.00 exacto, y en los datos para SOL el valor unitario sin IGV (0.564972) da 2.00 al emitir. Subtotales y totales
  siguen al céntimo. Una cotización hecha desde ese ticket redondea el precio a 2 decimales.
- **Vender sin stock en el sistema** (`features/pos/stock.ts`): no se bloquea (lo que está en el mostrador se vende), pero
  al agregar un producto cuyo ticket pasa lo que hay en el sistema sale un aviso (una vez por producto: «sin stock en el
  sistema» o «solo hay N»), y la línea del ticket lo dice mientras lo pase. Después de cobrar, el producto queda en negativo
  y aparece en *Inventario → Stock negativo* para contarlo. Servicios y lo devuelto en un cambio no cuentan.
- Cada venta queda con su caja (`sales.caja`, la envía `create_sale`). Escanear un producto de la otra caja lo lleva a su
  ticket y cambia de caja; al buscar, se avisa cuántos resultados hay en la otra caja.
- Copias e impresiones (servicios) abren un teclado de cantidad: tocar *Fotocopia B/N* → `1` `5` → *Agregar*, o los
  atajos 10/20/50/100. Sin búsqueda, los productos más usados en el equipo salen primero.
- *Hoy* y *Reportes* separan totales y medios de pago por caja, y suman por categoría.

## Ventas de hoy (`/hoy`)

- Ventas de un día (hoy por defecto, se puede elegir otra fecha), con filtro por caja arriba y **dos pestañas**
  (la elegida queda en la URL, `#/hoy?vista=cuentas`, y se mantiene al recargar):
  - **Ventas** (la de siempre durante el turno): la lista con su detalle, comprobante, cambio y anulación. Filtros
    por turno, medio de pago, comprobante y cajero (solo admin), con el total y la cantidad de lo filtrado.
  - **Cuentas** (para cuadrar): total del día, cada caja (total y medios de pago), medio de pago de las dos cajas
    juntas, tabla caja × turno, por categoría (con su % y una barra, igual que en *Reportes*) y, para el admin con
    más de un cajero, por cajero. Solo depende de la caja elegida: los filtros de la lista no la cambian. La pestaña
    muestra el total del día; *Ventas*, cuántas hay.
- RLS: el cajero ve solo sus ventas; el admin, todas.
- Incluye las ventas que siguen en la cola del equipo (⏳ por sincronizar) y se actualiza en vivo (Realtime en `sales`).
- Detalle de cada venta al tocarla, con **Imprimir** (ticket de 80 mm u hoja A4, según el selector; una venta en la
  cola sale «por sincronizar», una anulada con *ANULADO*); **Anular venta** solo admin (`void_sale`, repone el stock). Las anuladas no suman y
  se pueden ver con *Ver anuladas*.
- **Cambio / devolución** en el detalle de una venta de los últimos 7 días (ver la sección siguiente). Los cambios llevan
  la etiqueta *cambio* o *devolución* y sus líneas devueltas en rojo con ↩; la venta original queda *con devolución* y
  cada línea dice cuánto se devolvió. Un cambio no muestra *Boleta / factura SOL* (en SOL va nota de crédito + boleta).

## Cambios y devoluciones (Ventas y *Hoy*, admin y cajero)

Migración `20261123000000_cambios_devoluciones`. Un cliente devuelve un producto y se lleva otro (codo PVC 1/2 por
codo hidro 1/2) sin anular la venta original.
- **Cómo**: en el ticket, *Cambio o devolución* → buscar la venta por número (`1234`, `#1234`) o producto (`codo pvc`)
  → elegir qué devuelve → *Pasar al ticket*. Desde *Hoy*, *Cambio / devolución* en el detalle abre esa venta y lleva a
  Ventas. Lo devuelto entra al ticket de la caja de la venta, en negativo y al **precio que pagó** (no al del
  catálogo). Se agrega lo que se lleva y el botón dice *Cobrar diferencia S/ …*, *Registrar cambio (sin diferencia)* o
  *Devolver S/ … al cliente* (el medio de pago elegido es cómo se le devolvió). *Editar* en el ticket corrige lo devuelto.
- **Modelo**: un cambio es una venta nueva, en el día, caja y turno en que ocurre, con `sales.returns_sale_id` y líneas
  con `sale_items.returns_item_id` y `qty` negativa (descripción «… · devuelto de venta #1234»). La línea original
  lleva `returned_qty`. El total es la diferencia y puede ser negativo. La venta original y su cierre de caja no cambian.
- **Reglas** (en `create_sale`, se revalidan en el servidor): venta completada, misma caja, hasta **7 días** después
  (fechas de Lima), sin pasar lo pendiente y todo lo devuelto de una sola venta. Producto, precio, presentación y costo
  salen de la línea original. El **cajero** registra cambios (el ticket lleva al menos un producto nuevo); una
  **devolución sin cambio** (solo devuelve dinero) la registra solo el **admin**.
- **Stock**: lo devuelto vuelve con un movimiento `devolucion` (solo si se descontó al vender) y se repone en la primera
  ubicación con cantidad.
- **Buscar la venta** (`sales_for_return`, admin y cajero): ventas de los últimos 7 días de **cualquier cajero** con algo
  por devolver (el cliente puede volver en otro turno), las 20 más recientes. Necesita internet; el cobro del cambio
  funciona offline como cualquier venta (idempotente por UUID).
- **Anular**: anular un cambio (admin) lo deshace todo (stock y `returned_qty`). Una venta con un cambio vigente no se
  anula hasta anular primero el cambio.
- Cierre de caja, *Hoy* y *Reportes* quedan netos sin cálculo aparte: el cambio suma su diferencia y una devolución en
  efectivo resta del efectivo esperado del turno en que se devolvió. En Reportes el cambio cuenta como una venta más y
  las líneas devueltas restan cantidad, total y margen del producto.

## Documentos (`/documentos`, admin y cajero)

Documentos internos, sin SUNAT, numerados por serie en el servidor (`COT-000001`, `NV-000001`; bloqueo por serie, sin
saltos ni repetidos aunque dos cajas emitan a la vez). Tabla `documents` (los ítems van en `payload`), escritura solo
por RPC.
- **Cotización** (`save_quote`): cliente opcional (nombre, DNI/RUC, celular), productos del catálogo local con precio
  editable, ítems libres, vigencia (3/7/15/30 días) y nota. Se crea desde *+ Cotización* o con **Cotizar este ticket**
  en Ventas (el ticket se vacía al guardar). Estados: vigente, vencida, vendida, anulada. Se edita mientras no se venda.
- **Pasar a venta**: carga la cotización en el ticket de cada caja con los precios cotizados (avisa si venció o si el
  ticket ya tenía productos). Al cobrar, la venta lleva el cliente y `quote_id`; al sincronizar, `link_quote_sale` la
  marca como vendida (también si se cobró sin internet). La ✕ del aviso en el ticket cobra sin enlazar.
- **Nota de venta** (`create_sale_note`): desde *Hoy*, en el detalle de una venta ya sincronizada. Ítems y total salen
  de la venta; una sola nota vigente por venta (pedirla otra vez abre la misma y actualiza los datos del cliente).
  El cajero emite notas de sus ventas. Es un documento **interno, no un comprobante de pago**: la hoja no desglosa IGV
  (solo el total) y lleva al pie, también en el WhatsApp, *No válido como comprobante de pago. Solicite su boleta o factura.*
- **Boleta o factura de SOL** (`register_sol_receipt`): mientras no haya emisión electrónica, la boleta o factura se emite
  a mano en el portal SOL de SUNAT y se **anota en su venta** desde *Hoy*. En el detalle de la venta, **Boleta SOL** y
  **Factura SOL** son botones separados (si se pidió en caja, el pedido va marcado con 🧾), porque piden cosas
  distintas: la boleta puede ir sin cliente y la factura no. La hoja se titula *Boleta de SOL* o *Factura de SOL*
  (con *Cambiar a factura / boleta* por si se eligió mal) y sigue el orden de SOL en tres pasos (acordeón), con la
  venta y la barra *Ítems registrados en SOL: 2 de 5* fijas arriba y la acción que sigue fija abajo:
  1. **Cliente**, con botón de copiar el RUC o DNI y la razón social. En **factura** es *Cliente (obligatorio)*: la
     hoja abre en este paso (en SOL lo primero es el RUC; la razón social sale sola y se verifica) y *Continuar con
     los ítems* no avanza sin RUC válido y razón social; cerrado dice qué falta. En **boleta** es *Cliente
     (opcional)*: va plegado (*Sin cliente* o *DNI …*) y la hoja abre en los ítems, salvo que la venta pase de
     S/ 700 sin DNI.
  2. **Ítems en SOL**: una tarjeta por ítem con botones grandes que copian *Cant.*, *Descripción* y *Valor unit. sin
     IGV* (más precio e importe con IGV, para cotejar). Copiar el valor unitario, lo último que se llena en SOL, da el
     ítem por **registrado**: borde verde, ✓ y se pliega en una línea (tocarla lo abre; *Volver a pendiente* lo
     rehace; *Marcar registrado* sin copiar). El que sigue va con borde petróleo y se pone a la vista solo. El pie
     *Copiar cantidad / descripción / valor unitario del ítem N* copia los datos en orden, para solo pegar en SOL. Al
     final, op. gravada, IGV y total para compararlos con SOL. El avance queda en la pestaña (`sessionStorage`) si
     la hoja se cierra o se recarga, y se olvida al registrar; la lógica está en `solProgreso.ts` (probada en
     `solProgreso.test.ts`).
  3. **Descargar y registrar**: se abre solo al registrar el último ítem (o a mano, en cualquier momento). Tiene la
     espera de la descarga, los *Bajados de SOL y aún sin venta*, *Elegir…*, serie y número, *Copiar todos los
     datos como texto* y *Registrar*.

  La hoja pide serie y número (por defecto `EB01` boleta, `E001` factura; la última serie usada queda
  en el equipo y se sugiere el siguiente número). Factura: razón social y RUC válido (dígito verificador, `ruc_valido`);
  boleta desde S/ 700: aviso de que debe llevar DNI. Una boleta o factura vigente por venta; un mismo
  comprobante puede cubrir varias ventas (ver abajo). Se guarda en `documents` (`payload.source = 'sol'`, `sunat_status = 'aceptado'`). Anotada a mano, la app
  no la imprime (el comprobante válido es el PDF de SOL); bajada de SOL en la PC de la tienda, sí (ver *Descargas SOL*). El cajero registra en sus ventas; **Quitar registro** solo admin
  (`void_document`; no la anula en SUNAT). En *Hoy* cada venta muestra su comprobante (p. ej. *Boleta EB01-15*), hay
  filtro *Con / Sin boleta ni factura* y, al anular una venta con comprobante, se avisa que hay que anularlo también en SOL.
  Si el cliente lo pidió al cobrar (tarjeta *Emitir comprobante*, ver *Tablero*), la venta muestra *🧾 Boleta por
  emitir* y la hoja muestra el pedido (tipo, DNI o RUC, WhatsApp) y llena con él tipo y cliente; al registrarla, si
  dejó WhatsApp, el aviso ofrece *💬 Enviar* (abre el chat y cierra la tarjeta).
- **Un comprobante por varias ventas** (migración `20261223000000_comprobante_varias_ventas`, lógica en
  `variasVentas.ts`): el cliente compra, vuelve, compra algo más y pide una sola boleta o factura. En la hoja de SOL,
  **Incluir otra venta** lista las ventas del mismo día sin comprobante (ni cambios, ni con devolución, ni en la cola; el
  cajero, solo las suyas; pueden ser de la otra caja). La hoja junta los ítems, el total y el aviso de S/ 700; lo ya
  copiado se conserva, y la descarga de SOL se compara con la suma. Hasta 20 ventas.
  - Las ventas no se juntan: cada una conserva su número, pago, stock y cierre de caja. Todas muestran el comprobante
    (*Boleta EB01-15 · con #1235*) y se cierran sus tarjetas *Emitir comprobante*.
  - Si ya se anotó en una sola venta, *Incluir otra venta* en la hoja del comprobante registrado le suma la que falta.
  - **Quitar registro** libera todas sus ventas. Al anular una, el aviso dice qué otras cubre el comprobante.
  - Modelo: `sale_receipts` (una fila por venta cubierta; la clave `sale_id` garantiza un comprobante por venta).
    `documents.sale_id` es la venta desde la que se registró, `documents.total` la suma y `payload.sales` el detalle.
  - Sin la hoja abierta, la descarga solo se busca en ventas sueltas: la de varias queda «sin venta» y se usa desde la hoja.
- **Descargas SOL** (`/descargas-sol`, panel solo admin): en la PC de la tienda, el agente vigila las Descargas y la
  boleta o factura que se baja de SOL (`BOLETAEB01-125.zip` / `FACTURAE001-37.xml`) **se registra sola en su venta**, sin
  escribir serie ni número. Con la hoja *Boleta / factura SOL* abierta, en su paso *Descargar y registrar*: *1) Emita
  el comprobante en SOL. 2) Descárguelo: aparece aquí solo. 3) Se registra en la venta y se imprime al momento.* La
  descarga se espera en cualquier paso: si llega antes de marcar todos los ítems, la hoja salta a ese paso. Mientras espera dice
  *⏳ Esperando la descarga…*; al llegar, *🏛️ Boleta EB01-125 recibida de Descargas* y llena tipo, serie, número y
  cliente (del XML). Si el total es el de la venta y algún ítem se parece, la registra sola; si no, avisa y espera a
  *Registrar*. Sin hoja abierta, a los 1.5 s la pantalla de esta PC busca la venta (`coincidencias.ts`, probado en
  `coincidencias.test.ts`): ventas vigentes, sin comprobante, del **mismo total** y a lo más **un día** de diferencia;
  compara los ítems (mismo precio unitario con IGV y descripción parecida: palabras en común sin tildes ni «de, la,
  con…»; las líneas repetidas de la venta se suman). Una sola venta posible con algún ítem en común → se registra;
  varias y solo una con *✅ mismos ítems* → en esa; si no, pregunta de cuál es (de la más parecida: *✅ mismos ítems*,
  *ítems parecidos*, *2 de 3 ítems coinciden*, *ítems distintos*) o **Ninguna**. Sin venta posible, o si nadie la toma
  en 30 s, queda **«sin venta»** en el agente: la hoja *Boleta / factura SOL* de cualquier venta la lista (*Bajados de
  SOL y aún sin venta* → *Usar*). Respaldo: arrastrar el .zip o .xml a la hoja, o *Elegir…*; y siempre se puede anotar
  a mano. Al registrarla se imprime su **representación impresa** (desde el XML: cliente, ítems, op. gravada, IGV,
  total y valor resumen) por la ticketera, o queda el botón *Imprimir* del aviso. Una sola pantalla se lleva cada
  comprobante (el agente responde 409 a la segunda); el que ya está en otra venta no se registra (lo rechaza
  `register_sol_receipt`). El panel enciende la vigilancia, muestra las Descargas de cada usuario de Windows con ✅/❌,
  permite agregar hasta 10 carpetas más (*Probar* dice si existe, si se puede leer y cuántos comprobantes del portal
  tiene, sin nombres de archivos), el último detectado y los que quedaron sin venta (*Quitar*). Se aplica sin
  reiniciar el agente; solo se toman comprobantes del RUC de la tienda (`business_info`). En otros equipos (sin
  agente) la hoja queda como antes.
- Cada documento se ve como hoja A4 o, con el selector **Ticket 80 mm | Hoja A4** (ver *Ticketera*), como su ticket.
  **Imprimir** sale en el formato elegido: la hoja A4 con `window.print` (al imprimir se ocultan barras y botones; Ctrl+P
  siempre da la hoja) o el ticket por la ticketera, o en PDF de 80 mm si esta PC no tiene. Además, **WhatsApp** (texto con el detalle, al celular del cliente si tiene 9 dígitos). **Anular** (`void_document`):
  cotizaciones admin y cajero; notas de venta solo admin.
- Encabezado y pie: tabla `business_info` (nombre, RUC, dirección, teléfono, pie), editable por el admin con el botón
  del edificio en *Documentos*.
- **Boleta o factura electrónica** (función `emitir-comprobante`): en la misma hoja, el modo electrónico la emite por la API
  de facturación, que la numera (`B001` / `F001`), la firma y la pone **en su cola de envío a SUNAT**. Se anota en la venta
  con `payload.source = 'api'`. El voucher y la hoja A4 son el PDF que genera ese servicio (`pdf-comprobante`); tenerlo
  no significa que SUNAT ya lo aceptó.
- **Comprobantes** (pestaña de *Documentos*, solo admin; función `listar-comprobantes`): los emitidos por la API con su
  **estado actual en SUNAT**, de a 25 con *Ver más*. Filtros: estado, tipo, fechas y DNI o RUC completo. Si SUNAT lo
  rechazó, lo observó o no se pudo enviar, se lee el motivo. Cada uno abre su documento (para imprimirlo) y dice su
  venta; *Emitido, pero sin anotar en ninguna venta* avisa que la emisión salió y el registro en la app falló. El
  estado se consulta siempre al servicio: `documents.sunat_status` solo guarda el del momento de emitir. Los de SOL no
  salen aquí. Lógica en `comprobantes.ts` (probada en `comprobantes.test.ts`).
- Las funciones de `supabase/functions/` no se publican con Vercel: se despliegan aparte en Supabase.

## Ticketera (tickets de 80 mm)

Tickets en una ticketera térmica ESC/POS (Xprinter, Epson y compatibles) conectada a la PC de la tienda, con respaldo en
PDF de 80 mm desde el navegador, o el mismo documento en hoja A4. Lógica en `features/ticketera/`; la cola y el envío, en el agente local
(`collector-agent/src/ticketera`, ver su README).

| Documento | Dónde |
|---|---|
| Ticket de venta (y de un cambio o devolución) | Al cobrar en Ventas (automático si está activado; si no, botón del aviso) y en *Hoy* → detalle |
| Cotización, nota de venta | *Imprimir* del documento |
| Cierre de caja | *Imprimir* en el turno cerrado |
| Prueba | Pantalla *Ticketera* |

- **Un modelo, dos salidas**: cada ticket es una lista de bloques (`bloques.ts`: texto, fila descripción/importe,
  separador, espacio) que se maqueta en líneas de letra fija según las columnas (48 / 42 en 80 mm, 32 en 58 mm). De
  esas mismas líneas salen los bytes ESC/POS (`escpos.ts`) y la página HTML de 80 mm para el PDF (`html.ts`, una página
  por ticket con su alto): lo que se ve en el PDF es lo que sale en el papel. Los documentos se arman en `tickets.ts` y
  se traducen desde ventas, documentos y cierres en `desde.ts`.
- **Ticket 80 mm | Hoja A4**: selector junto a cada *Imprimir* (`Imprimir.tsx`). Lo elegido queda en el equipo
  (`localStorage` `ticketera.formato`) y vale para todas las pantallas; si nunca se eligió, ticket con ticketera y
  hoja A4 sin ella. La **hoja A4** (`a4.ts`) sale de los mismos bloques en letra normal, una hoja por documento, para la
  impresora de hojas o *Guardar como PDF*; en Documentos es la hoja A4 de siempre, y con *Ticket 80 mm* se ve la vista
  previa del ticket (`VistaTicket.tsx`). El ticket automático al cobrar siempre va a la ticketera; el botón del aviso
  usa el formato elegido.
- **Acentos**: página de códigos CP850 (la más compatible) o WPC1252, configurable. Lo que no está en la página se
  reemplaza por un equivalente (— → -, … → ...) o la letra sin tilde (`codificacion.ts`).
- El ticket de venta es **interno, no comprobante de pago**: no desglosa IGV y lleva la misma leyenda que la nota de
  venta (`NOTE_DISCLAIMER`, en `tickets.ts`). Si la venta tiene boleta o factura de SOL anotada, la nombra. La cotización
  sí desglosa op. gravada e IGV, como su hoja A4.
- **Quién imprime**: el navegador arma los bytes y se los manda al agente de **esa misma PC** (`localhost:4000/ticketera`),
  que los guarda en su cola y los envía. En un equipo sin agente (otra PC, el celular) o sin ticketera configurada,
  todo sale en PDF de 80 mm (iframe oculto e `print()`; si el navegador lo bloquea, el aviso ofrece *Abrir*). Si el
  agente no recibe un ticket, también sale en PDF: nunca se pierde.
- **Al cobrar**: con *Imprimir el ticket al cobrar* activado, la venta espera unos segundos su número (si hay
  internet; si no, sale «por sincronizar») y el ticket va solo a la ticketera; el aviso solo informa. Reimprimir el
  mismo documento antes de que salga reemplaza el trabajo pendiente (un doble toque no imprime dos veces).
- **Estado** (`TicketeraProvider`, consulta al agente cada 5 s si responde, cada minuto si no): en Ventas, junto al
  total, *Ticketera lista* o, si falla, el aviso «⚠️ La ticketera no responde. Se reintenta sola cada pocos segundos.
  Revise que esté encendida, con papel y conectada».
- **Pantalla *Ticketera*** (`/ticketera`, solo admin, en la PC de la ticketera): conexión (sin ticketera, puerto COM
  para Bluetooth o USB-serie, impresora de Windows, red con IP, archivo de prueba), *Buscar dispositivos*, columnas,
  página de códigos, si corta el papel, imprimir al cobrar y copias del ticket de venta (1–3); *Imprimir prueba*,
  *Prueba en PDF* y la cola con *Reintentar* y *Cancelar*. Los ajustes los guarda el **agente** (son de esa PC), no la
  base. El encabezado sale de *Datos del negocio* (Documentos), guardado en el equipo para imprimir sin internet.
- Pendiente: logo e imagen QR (`GS v 0`) cuando haya un logo en blanco y negro o emisión electrónica con QR.

## Cierre de caja (`/caja`)

- Por **caja** (Ferretería / Copias) y **turno** (mañana / tarde) de un día. Sin monto de apertura:
  **efectivo esperado = ventas en efectivo − gastos** pagados con el efectivo de esa caja. Los cambios suman su
  diferencia y una devolución en efectivo resta (va como venta con total negativo).
- **Gastos** (`cash_expenses`): monto + en qué; se registran en el turno abierto. Con el turno cerrado no se agregan
  ni quitan (trigger): hay que reabrirlo.
- **Cerrar** (`close_cash`, security definer): el servidor suma todas las ventas completadas de esa caja/turno/día
  (hora de Lima) de cualquier usuario y guarda una foto en `cash_closures` (por medio de pago, gastos, esperado,
  contado y diferencia: sobra / falta). Un cierre por caja+día+turno. No deja cerrar si este equipo tiene ventas
  de ese turno sin sincronizar.
- Si después se anula una venta, el cierre no cambia y la pantalla avisa que las ventas cambiaron. **Reabrir**
  (solo admin) borra el cierre para volver a cerrar. Historial de los últimos 30 días abajo.
- **Imprimir** en un turno cerrado (ticket de 80 mm u hoja A4, según el selector): el resumen (ventas por medio de pago, gastos, esperado, contado, cuadra /
  sobra / falta, nota y línea de firma) por la ticketera o en PDF de 80 mm.
- **Compartir** en un turno cerrado: la misma imagen y texto de WhatsApp que en *Reportes*, con el color de la caja,
  el resultado grande (*Cuadra ✓* en verde, *Falta* en rojo, *Sobra* en petróleo), ventas por medio de pago, efectivo
  (ventas en efectivo, gastos, esperado, contado), la nota y quién cerró. Para mandárselo al dueño al cerrar el turno.

## Tablero (`/tablero`, todos los roles)

Tareas, encargos y avisos del día a día que antes iban en papelitos o de palabra (migración `20261201000000_tablero`,
tabla `board_cards`). Cada tarjeta tiene un **tipo**, con su ícono gris, su nombre escrito y
los datos que pide; el color queda para lo vencido o urgente (rojo) y lo hecho (verde lima):

| Tipo | Datos | Se cierra sola |
|---|---|---|
| **Tarea** / **Nota** | solo el texto | — |
| **Falta producto** | producto (opcional), cantidad, quién lo pidió | al atenderse su faltante |
| **Vuelto pendiente** | a quién y cuánto | — (*Entregado*) |
| **Reponer estante** | producto, cantidad, ubicación | — |
| **Contar** | producto y/o ubicación | — |
| **Recibir pedido** | proveedor y orden de compra | al recibir la orden |
| **Hacer cotización** | cliente | al guardar la cotización desde la tarjeta |
| **Emitir comprobante** | boleta o factura; sin datos, DNI o RUC; nombre o razón social; WhatsApp | al registrar la boleta o factura de su venta (con WhatsApp, al enviársela) |
| **Orden de compra** | proveedor (y la orden) | al enviar o recibir la orden |

- **Estados**: Pendiente → En curso → Hecho (y de vuelta). En PC y tablet, tres columnas; en el celular, una pestaña por
  estado. El ✓ de cada tarjeta la da por hecha (con *Deshacer*); tocarla abre el detalle para cambiar el estado, editar
  o ir a la pantalla de la tarea. Pasar a *En curso* una tarjeta de cualquiera la asigna a quien la empezó. *Hecho*
  muestra los últimos 7 días (`DONE_DAYS`); lo anterior queda en la base.
- **Para quién**: una persona (`staff_directory()`, porque `profiles` solo deja ver el propio) o *Cualquiera*; en una de
  cualquiera, *Me la llevo* la toma. **Para cuándo** (fecha opcional; vencida = abierta con fecha pasada, en rojo) y
  **Urgente** (bandera, borde rojo, primero en la columna). Orden: urgentes, vencidas, por fecha, las nuevas primero.
- **Personal**: solo la ven quien la anotó y la persona asignada; **ni el admin**. No sale en *Actividad*. Una *Falta*
  siempre es del equipo (almacén tiene que verla).
- **Filtros**: Todos / Para mí (mías y de cualquiera) / Para cualquiera / de una persona, y por tipo. Quedan en el equipo.
- **Atajos** en el detalle: *Ver en Faltantes*, *Contar E1-N2* / *Abrir conteo*, *Abrir OC-0012*, *Crear orden*
  (`/proveedores/ordenes/nueva?tarjeta=…&proveedor=…`: al guardarla queda enlazada) y *Hacer cotización* (abre el editor
  con el cliente y la nota; al guardar, la tarjeta queda hecha y enlazada). Proveedor, orden y faltante solo se ven
  como admin o almacén; la cotización, como admin o caja (RLS de cada tabla).
- **Falta → Faltantes** (triggers `board_cards_falta`, `board_cards_sync_need`, `product_needs_to_board`): anotar una
  falta, aunque sea un cajero, crea el faltante (`reference = 'Tablero'`, origen *Cliente* si se anotó quién lo pidió).
  Editar la tarjeta lo corrige mientras esté pendiente; marcarla hecha lo atiende y reabrirla lo reabre; quitarla lo
  descarta si nadie lo atendió. Al revés, cuando almacén lo atiende o llega en una orden recibida, la tarjeta se cierra.
  Una falta no cambia de tipo y su `need_id` lo pone solo la base.
- **Emitir comprobante** (migración `20261214010000_tablero_comprobantes`): la boleta o factura que el cliente pide
  y no espera. En **Ventas**, con productos en el ticket, *Boleta o factura (emitir después)* abre la hoja del pedido
  (`ReceiptFields`, lógica en `comprobante.ts`, probada en `comprobante.test.ts`): **Boleta / Factura**; **Sin datos /
  DNI / RUC** (la factura, solo RUC; DNI de 8 dígitos, RUC con dígito verificador); nombre o razón social (opcional:
  SOL la completa con el RUC); y el **WhatsApp** del cliente (opcional, 9 dígitos que empiezan con 9; acepta +51).
  Boleta sin datos desde S/ 700: aviso de que debe llevar DNI. El pedido queda en el ticket de esa caja (como la
  cotización: se guarda en el equipo y se borra al vaciar el ticket) y al cobrar viaja con la venta, que además lleva
  el DNI o RUC y el nombre. Al sincronizar, `request_sale_receipt` crea la tarjeta enlazada a la venta («Boleta de la
  venta #123», para el día de la venta, para cualquiera); es idempotente por venta, así que reintentar sin internet no
  la duplica. No se ofrece en cambios ni devoluciones. También se anota a mano en el tablero, sin venta.
  - En la tarjeta: *Registrar boleta* o *Registrar factura* (según lo pedido; las dos si no se dijo) abre la hoja de
    SOL de su venta (solo quien la cobró o
    el admin, como en *Hoy*). Al registrarla (a mano o bajada de SOL), el trigger `documents_receipt_to_board` la
    enlaza al comprobante: sin WhatsApp queda **hecha**; con WhatsApp pasa a **en curso** («falta enviar») y
    *Enviar EB01-125 por WhatsApp* abre el chat con el mensaje (*le enviamos su boleta electrónica EB01-125 de … por
    S/ …*; el PDF de SOL se adjunta en el chat) y la da por hecha. **Quitar registro** del comprobante la reabre.
  - La venta de la tarjeta no se cambia; la tarjeta no cambia de tipo. Sus datos los edita quien la anotó o el admin.
- **Órdenes** (trigger `board_cards_on_po`): recibida cierra *Recibir pedido* y *Orden de compra* de esa orden; enviada
  cierra *Orden de compra*.
- **Permisos** (RLS + `board_cards_guard`): todos ven las del equipo y anotan para cualquiera. Editar o quitar: quien la
  anotó o el admin (el admin no quita personales ajenas). Los demás solo cambian el estado, la toman si es de cualquiera
  y le enlazan la orden o la cotización que hicieron desde ella.
- Aviso en el menú: número de tarjetas abiertas **asignadas a mí** junto a *Tablero* (rojo si alguna es urgente o está
  vencida) y un punto en *Más* del celular. Se refresca cada minuto.
- *Actividad* (tipo *Tablero*): tarjeta anotada, hecha, reabierta y quitada (solo las del equipo; las faltas ya quedan
  como faltante).

## Agenda (`/agenda`, todos los roles)

Calendario de fechas importantes del negocio (migración `20261104210000_agenda`). Tipos, cada uno con su icono y el color
en un punto (el título va en texto oscuro; lo vencido, en rojo; lo hecho, en gris tachado):
**Servicios** (luz, agua, internet, alquiler…), **Pedidos y materiales** (recepción), **Cuotas y facturas**,
**Mantenimiento** (visitas técnicas de la fotocopiadora y la impresora, cambio de tóner) y **Otro**.

- Un evento (`agenda_events`) es de una sola vez o **se repite** cada 1/2 semanas, 1/2/3/6 meses o cada año; termina
  nunca, en una fecha o después de **N veces / cuotas** (la app calcula la última fecha). Mensual el 31 cae el último día
  de los meses cortos. Las fechas se calculan en la app (`features/agenda/agenda.ts`), no se guardan una por una.
- `agenda_occurrences` guarda lo que pasó en una fecha concreta: **hecho / pagado / recibido** (quién, cuándo, monto
  real y nota) o **cambiada de día** (`moved_to`, solo esa vez). Deshacer la deja pendiente otra vez.
- Pantalla: mes en cuadrícula (puntos de color en el celular, títulos desde tablet), **vencidos sin marcar** arriba,
  el día elegido (con *+ Agregar el …*) y los **próximos 30 días**. El ✓ de cada renglón marca hecho con el monto
  aproximado (con *Deshacer*); tocar el renglón abre el detalle para poner el monto real, una nota o cambiar la fecha.
  Filtro por tipo (queda en el equipo). Debajo del mes, el total de servicios y cuotas de ese mes.
- Vencido = pendiente con fecha pasada. Las fechas de una serie **anteriores a su creación** no cuentan como vencidas
  (anotar hoy la luz desde enero no deja 10 meses en rojo), aunque se pueden marcar.
- Aviso en el menú: número de vencidos + de hoy junto a *Agenda* (rojo si hay vencidos) y un punto en *Más* del celular.
- Admin y almacén pueden enlazar un **proveedor** (WhatsApp desde el detalle) y, en pedidos, una **orden de compra**:
  al recibir la OC, su recepción agendada (de una vez) queda hecha sola (trigger `agenda_po_received`, con el total
  y «Recibida OC-0012»).
- RLS: todos los roles ven y crean; editar o eliminar un evento, quien lo creó o el admin; marcar hecho, deshacer o
  mover una fecha, cualquiera (el cajero recibe al técnico, el almacén los pedidos).

## Reportes (`/reportes`, solo admin)

- Rango de fechas (desde/hasta, ambos inclusive, en hora local) con atajos: hoy, ayer, últimos 7 días, este mes, mes pasado.
- Arriba, un **titular** que resume el período en una o dos frases («En lo que va del mes se vendió un total de
  S/ 12,340.50 en 214 ventas, 8% más que en los mismos días de noviembre. El mejor día fue el sáb 12 dic, con
  S/ 1,032.00.»), con los mismos filtros. Lo arma `titularReporte` en `sales/reporte.ts`.
- Filtros por turno, medio de pago y cajero. Total, número de ventas, ticket promedio, anuladas y **margen estimado**
  (solo con las líneas que tienen costo registrado al vender, `sale_items.unit_cost`; se indica qué % de las ventas cubre).
- **Comparación con el período anterior** bajo el total («↑ 8% vs 1–15 nov»), con los mismos filtros: un rango que
  empieza el día 1 se compara con los mismos días del mes anterior (el mes completo, con el mes anterior completo); otro
  rango, con los mismos días justo antes. Si el rango llega a hoy, el último día del anterior se corta a la hora
  actual («hasta las 18:40»), para no comparar medio día con un día entero. Sin ventas antes, no se muestra. Verde si
  subió, rojo si bajó, siempre con la flecha.
- Filtro por caja. Medio de pago y categoría (con su % y una barra), tabla caja × turno, ventas por día y caja (con
  una barra por día, una parte por caja, a escala del mejor día) y productos más vendidos (por categoría).
- **Compartir** (para WhatsApp): una imagen de 1080 px de ancho con el total y la comparación, ventas, ticket
  promedio, anuladas, por caja y por medio de pago (barras con %), un gráfico por día (de 2 a 62 días, por caja) y
  los 5 más vendidos (de la categoría elegida, si hay). Debajo de la vista previa: *Compartir imagen* (menú del
  celular; en la PC sin ese menú, se descarga), *Copiar imagen* (para pegar en WhatsApp Web), *Texto por WhatsApp* y
  *Copiar texto* con lo mismo en formato de WhatsApp. El **margen no va** salvo que se marque *Incluir el margen* (la
  imagen se reenvía). Nunca lleva datos de clientes. Cálculos en `sales/reporte.ts`; imagen y texto en `features/compartir/`.
- **Exportar CSV**: una fila por línea de venta (incluye anuladas con su estado), UTF-8 con BOM para Excel.
- Las consultas paginan de a 1000 ventas (límite de PostgREST), así que sirven para rangos largos.

## Actividad (`/actividad`, solo admin)

Bitácora de quién hizo qué y cuándo (`activity_log`, migración `20261028000000_activity_log`). La llenan **triggers**
de la base, así queda todo lo que cambia, venga del POS, del celular o de SQL directo:

- **Ventas**: registrada (al confirmar la transacción, con el total final; las ventas offline, al sincronizar), cambio o
  devolución («Cambio #1240 sobre la venta #1234 · …») y anulada.
- **Productos**: creado, editado (solo los campos que cambiaron, antes → después; categoría y proveedor por nombre),
  foto subida o quitada, costo cambiado a mano y eliminado. Los cambios de `stock` no cuentan: los mueven las ventas,
  compras y ajustes, que tienen su propia línea.
- **Compras**: orden creada, precios pedidos, precios recibidos, pedido enviado, recibida (entró al stock), cancelada,
  devuelta a borrador y eliminada.
- **Stock**: ajuste de un producto o conteo físico (una línea por conteo, con la diferencia y el stock final de cada producto).
- **Tablero**: tarjeta anotada, hecha, reabierta y quitada (solo las del equipo, no las personales ni las faltas).

Cada línea guarda el usuario (`auth.uid()`, o el cajero de la venta) y su nombre al momento; sin usuario se muestra
*Sistema*. Las cargas de Claude (`/facturas`, `/stock`) fijan `app.origen = 'claude'` y salen marcadas «vía Claude».
Solo el admin la lee (RLS) y nadie la escribe desde la API: solo los triggers. Filtros por fecha, tipo, usuario y texto.

## Historial de Firebase (app de impresiones)

Las 184 ventas de `/index.html` (25/09 – 07/10/2026) están importadas en `sales` con `legacy_ref` = id de Firebase
(migración `20261009150000_legacy_firebase_import`). Productos del catálogo antiguo → servicios `IMP-0xx`;
impresiones/fotocopias "Personalizado" → `IMP-900`; "Otros" → ítems libres. Todas en la caja *Copias y librería*
(`20261009160000_legacy_import_caja`), sin movimientos de stock; recibieron los números de venta 23–206.
"Yo"/"Hermano" se asignan con `legacy_user_map`. `import_legacy_sales(jsonb)` sigue disponible (solo admin) por si
hiciera falta reimportar desde el respaldo final de Firebase (13/10/2026, guardado fuera del repo): las ya importadas se omiten.

## Caja Copias y librería: secciones y servicios nuevos

- La caja *Copias y librería* tiene dos secciones: **Copias e impresiones** (servicios por hoja/unidad, sin stock) y
  **Librería** (artículos con stock, categoría *Librería*; catálogo inicial `LIB-001…013` con los precios que se
  cobraban como ítem libre, marcados *por revisar* para cargar costo y stock). Al buscar se busca en toda la caja.
- **Nuevo servicio** (admin y cajero): tarjeta en *Copias e impresiones* y botón en cada trabajo del panel 🖨️ (precarga
  tipo y color del trabajo). Tipo fotocopia / impresión / otro, nombre, precio por hoja o unidad, B/N-color, doble cara y
  palabras clave. Lo crea la RPC `create_copy_service` (security definer): solo servicios sin stock en Fotocopias o
  Impresiones, SKU `IMP-0xx` siguiente, así el cajero no necesita permiso general sobre `products`.
- **Nuevo artículo** de librería: admin/almacén (alta rápida con categoría Librería).

## Impresiones y copias (POS)

- Productos de las categorías *Fotocopias* e *Impresiones* son **servicios** (`track_stock = false`): se venden por hoja y no
  descuentan stock (`create_sale` no genera movimientos para ellos). En Inventario se marcan con *Servicio (no lleva stock)*.
- Botón 🖨️ en Ventas: trabajos que detecta el agente local (`http://localhost:4000`). Se reparten las hojas entre los
  productos (columnas `job_sources`, `job_color`, `job_duplex`, `job_keywords`; se editan en la sección
  *Trabajos detectados* del producto), con precio editable solo para esa venta; las hojas sin asignar quedan pendientes.
  El botón *Actualizar* del panel pide al agente revisar las impresoras ya (`POST /scan`), sin esperar su intervalo.
- Lógica en `features/print/`: `core.ts` (qué productos ofrecer por trabajo, reparto de hojas), `agent.ts` (cliente
  del agente, pendientes en localStorage) y `adapter.ts` (traduce `products` a la forma de `core.ts`).
- El agente debe permitir el dominio de Vercel en `localServer.allowedOrigin` (ver `collector-agent/README.md`).

## Offline (POS)

`checkout()` guarda la venta en Dexie con un UUID generado en el cliente y `flushOutbox()` la envía con la
RPC `create_sale`, que es idempotente por ese UUID: reintentar nunca duplica ventas ni descuenta stock dos veces.
Después de cada venta enviada se enlaza su cotización (`link_quote_sale`) y se crea la tarjeta de la boleta o factura
pedida (`request_sale_receipt`, idempotente por venta); si eso falla por falta de internet, la venta queda en la cola
y se reintenta entera.

**Sin internet o con el servidor caído, la venta sigue «por sincronizar»; solo un rechazo la marca «con error»**
(`isTransient` en `syncError.ts`). Pasajero = sin red (`status` 0), 408, 429, cualquier 5xx (también los 52x del
reinicio) o PostgREST sin base (PGRST000–003): se corta el envío y se reintenta cada 30 s. Si hay internet pero el
servidor no responde, el POS avisa «El servidor no responde…» mientras haya ventas en cola. Rechazo = la RPC respondió
que no (un 4xx con su mensaje): la venta queda «con error», sale el aviso y se sigue con las demás. Origen: la caída del
19/12/2026, cuando PostgREST respondía 504 con la base sana y el POS marcaba esas ventas como erróneas.

**Fotos sin internet**: el service worker guarda cada foto de producto la primera vez que se ve en ese equipo
(caché `product-images`, *CacheFirst*, hasta 1500 fotos / 180 días; se descartan las menos usadas). Es seguro no
revalidar porque cada subida usa una ruta nueva. Las `<img>` de fotos de producto llevan `crossOrigin="anonymous"`
(ya incluido en `useImageStatus`): solo se guardan respuestas 200 con CORS, no las opacas, que Chrome cuenta como
~7 MB de cuota cada una. Una foto nunca vista en ese equipo no está disponible sin internet.

## Despliegue (Vercel)

Vercel → *Add New Project* → importar el repo → **Root Directory: `web`** → Deploy.
`vercel.json` fija build/salida y evita que `sw.js` quede cacheado (actualizaciones de la PWA).
Luego agregar el dominio de Vercel en Supabase → Authentication → URL Configuration (*Site URL*).
