-- Mapeo inicial de códigos UNSPSC (Catálogo N.° 25 / SUNAT) para los productos de La Constructora.
-- Obligatorio en comprobantes electrónicos desde el 1 de enero de 2027 (Res. 048-2026/SUNAT).
--
-- Estrategia en dos capas:
--   1. Categorías uniformes → un solo código para toda la categoría.
--   2. Patrones sobre el nombre → subcategorías dentro de las categorías mixtas.
--      Orden: más específico primero; el último bloque cubre lo que quedó sin asignar.
--
-- Solo actualiza donde unspsc_code IS NULL. Es idempotente.
-- Revisar el resumen del final antes de confirmar. Los productos que queden
-- sin código se asignan manualmente desde Inventario con el buscador UNSPSC.
--
-- Correr en el SQL Editor de Supabase. No es una migración.

begin;

-- ================================================================
-- BLOQUE 1 — FOTOCOPIAS (categoría uniforme)
-- ================================================================
-- Todos los servicios de fotocopiado → 82101901
update products
set unspsc_code = '82101901'   -- Servicio de fotocopiado
where unspsc_code is null
  and category_id = (select id from categories where name = 'Fotocopias');

-- ================================================================
-- BLOQUE 2 — IMPRESIONES (categoría uniforme)
-- ================================================================
-- Impresiones, escaneos y trámites impresos → 82101501
update products
set unspsc_code = '82101501'   -- Servicio de impresión en papel
where unspsc_code is null
  and category_id = (select id from categories where name = 'Impresiones');

-- ================================================================
-- BLOQUE 3 — PINTURAS (específico → genérico)
-- ================================================================
update products set unspsc_code = '31201602'  -- Aguarrás / mineral spirits
where unspsc_code is null
  and category_id = (select id from categories where name = 'Pinturas')
  and name ilike '%aguarr%';

update products set unspsc_code = '31201601'  -- Thinner / diluyente
where unspsc_code is null
  and category_id = (select id from categories where name = 'Pinturas')
  and (name ilike '%thinner%' or name ilike '%diluyente%');

update products set unspsc_code = '31201504'  -- Barniz
where unspsc_code is null
  and category_id = (select id from categories where name = 'Pinturas')
  and name ilike '%barniz%';

update products set unspsc_code = '31201503'  -- Anticorrosivo / imprimante / sellador
where unspsc_code is null
  and category_id = (select id from categories where name = 'Pinturas')
  and (name ilike '%anticorros%' or name ilike '%imprimante%' or name ilike '%sellador%');

update products set unspsc_code = '31201502'  -- Pintura esmalte
where unspsc_code is null
  and category_id = (select id from categories where name = 'Pinturas')
  and name ilike '%esmalte%';

update products set unspsc_code = '27131501'  -- Papel de lija / abrasivos en hoja
where unspsc_code is null
  and category_id = (select id from categories where name = 'Pinturas')
  and (name ilike '%lija%' or name ilike '%abralit%' or name ilike '%norton%' and name ilike '%lija%');

update products set unspsc_code = '31201705'  -- Masilla / sichel
where unspsc_code is null
  and category_id = (select id from categories where name = 'Pinturas')
  and name ilike '%masilla%';

-- Resto de Pinturas (látex, esmalte sin la palabra "esmalte", etc.)
update products set unspsc_code = '31201501'  -- Pintura látex (genérico de categoría)
where unspsc_code is null
  and category_id = (select id from categories where name = 'Pinturas');

-- ================================================================
-- BLOQUE 4 — GASFITERÍA (específico → genérico)
-- ================================================================
update products set unspsc_code = '40142302'  -- Ducha / rociador
where unspsc_code is null
  and category_id = (select id from categories where name = 'Gasfitería')
  and (name ilike '%ducha%' or name ilike '%cabeza de ducha%');

update products set unspsc_code = '40142301'  -- Grifo / caño / llave de lavadero
where unspsc_code is null
  and category_id = (select id from categories where name = 'Gasfitería')
  and (name ilike '%llave cocina%' or name ilike '%llave lavadero%'
    or name ilike '%caño%' or name ilike '%grifo%'
    or name ilike '%trampa%' or name ilike '%desague%' or name ilike '%desagüe%'
    or name ilike '%tapa inodoro%' or name ilike '%anillo de cera%'
    or name ilike '%accesorio tanque%' or name ilike '%sumidero%');

update products set unspsc_code = '40142001'  -- Válvula / llave de paso
where unspsc_code is null
  and category_id = (select id from categories where name = 'Gasfitería')
  and (name ilike '%valvula%' or name ilike '%válvula%' or name ilike '%llave de paso%');

update products set unspsc_code = '31201703'  -- Pegamento / sellador para tuberías (oatey, africano)
where unspsc_code is null
  and category_id = (select id from categories where name = 'Gasfitería')
  and (name ilike '%oatey%' or name ilike '%pegamento africano%'
    or name ilike '%sella rosca%' or name ilike '%sellador alta%'
    or name ilike '%sellador para baño%' or name ilike '%formador de empaque%');

-- Accesorios PVC: codos, tees, uniones, reducciones, niples, tapones, adaptadores
update products set unspsc_code = '40141703'  -- Accesorios de tubería PVC
where unspsc_code is null
  and category_id = (select id from categories where name = 'Gasfitería')
  and (name ilike '%codo%' or name ilike '%tee%' or name ilike '%union%'
    or name ilike '%unión%' or name ilike '%reduccion%' or name ilike '%reducción%'
    or name ilike '%niple%' or name ilike '%tapon%' or name ilike '%tapón%'
    or name ilike '%adaptador%' or name ilike '%yee%' or name ilike '%cupla%');

-- Resto de Gasfitería (tubería)
update products set unspsc_code = '40141701'  -- Tubería PVC
where unspsc_code is null
  and category_id = (select id from categories where name = 'Gasfitería');

-- ================================================================
-- BLOQUE 5 — HERRAMIENTAS (específico → genérico)
-- ================================================================
update products set unspsc_code = '23151601'  -- Electrodos / soldadura
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and name ilike '%soldadura%';

update products set unspsc_code = '27111601'  -- Alicates
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and name ilike '%alicate%';

update products set unspsc_code = '27111701'  -- Destornilladores / desarmadores
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%destornillador%' or name ilike '%desarmador%');

update products set unspsc_code = '27112001'  -- Martillos / combos / mazos
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%martillo%' or name ilike '%combo%' or name ilike '%mazo%');

update products set unspsc_code = '27112201'  -- Limas / limatones
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%lima %' or name ilike '%limaton%');

update products set unspsc_code = '27112301'  -- Seguetas / hojas de sierra
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%segueta%' or name ilike '%hoja sierra%' or name ilike '%sierra%'
    or name ilike '%arco calador%');

update products set unspsc_code = '27112401'  -- Cuchillas / cutters
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%cutter%' or name ilike '%corta papel%' or name ilike '%repuesto%cutter%');

update products set unspsc_code = '27112501'  -- Winchas / flexómetros / cintas métricas
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%wincha%' or name ilike '%flexomet%' or name ilike '%tiralinea%');

update products set unspsc_code = '27112502'  -- Niveles
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and name ilike '%nivel%';

update products set unspsc_code = '27112503'  -- Plomadas
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and name ilike '%plomada%';

update products set unspsc_code = '27111501'  -- Llaves (francesas, allen, broquero)
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%llave francesa%' or name ilike '%llave allen%'
    or name ilike '%llave para broquero%' or name ilike '%llave ajustable%');

update products set unspsc_code = '27113003'  -- Brocas para concreto / SDS
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%broca%concreto%' or name ilike '%broca%sds%'
    or name ilike '%broca sds%' or name ilike '%broca para concreto%');

update products set unspsc_code = '27113002'  -- Brocas para metal / HSS
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%broca%metal%' or name ilike '%broca hss%' or name ilike '%broca%trugold%');

update products set unspsc_code = '27113001'  -- Brocas para madera
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and name ilike '%broca%madera%';

update products set unspsc_code = '27131601'  -- Discos de corte / diamantados / abrasivos
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%disco%corte%' or name ilike '%disco diamant%'
    or name ilike '%disco madera%' or name ilike '%disco%sierra%'
    or name ilike '%disco%kamasa%' or name ilike '%sierra copa%');

update products set unspsc_code = '27131501'  -- Papel de lija
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and name ilike '%lija%';

update products set unspsc_code = '31161503'  -- Tornillos autorroscantes / autoperforrantes
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%tornillo autop%' or name ilike '%tornillo autoperf%'
    or name ilike '%autorroscante%');

update products set unspsc_code = '31161905'  -- Amarras plásticas / cintillos
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%amarra plast%' or name ilike '%cintillo%');

update products set unspsc_code = '27112601'  -- Badilejo / cuchara de albañil / llana / palita
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%badilejo%' or name ilike '%cuchara alba%'
    or name ilike '%llana%' or name ilike '%palita%');

update products set unspsc_code = '27111801'  -- Tarraja / extractor de tornillo
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%tarraja%' or name ilike '%extractor tornillo%'
    or name ilike '%extractor de tornillo%');

update products set unspsc_code = '27113501'  -- Acople rápido / adaptador magnético
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%acople%' or name ilike '%adaptador magnetico%');

update products set unspsc_code = '27111701'  -- Puntas de destornillador / estuche de puntas
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%puntas de cruz%' or name ilike '%estuche%puntas%'
    or name ilike '%puntas ph%' or name ilike '%puntas pz%');

update products set unspsc_code = '44111501'  -- Lápiz carpintero
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and name ilike '%lapiz%';

update products set unspsc_code = '27112201'  -- Piedra de asentar / afil
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%piedra de asentar%' or name ilike '%piedra afil%');

update products set unspsc_code = '27112401'  -- Cizalla
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and name ilike '%cizalla%';

update products set unspsc_code = '27112901'  -- Aplicador de silicona / pistola calafateadora
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%aplicador%silicona%' or name ilike '%pistola%silicona%'
    or name ilike '%pistola calafateo%');

update products set unspsc_code = '30101701'  -- Fraguador (en Herramientas)
where unspsc_code is null
  and category_id = (select id from categories where name = 'Herramientas')
  and (name ilike '%fragua%' or name ilike '%fraguador%');

-- ================================================================
-- BLOQUE 6 — CONSTRUCCIÓN (específico → genérico)
-- ================================================================
update products set unspsc_code = '30101501'  -- Cemento Portland
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%cemento%';

update products set unspsc_code = '30101601'  -- Yeso
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%yeso%';

update products set unspsc_code = '30191501'  -- Arena
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%arena%';

update products set unspsc_code = '31201705'  -- Masilla para pared
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%masilla%';

update products set unspsc_code = '30101701'  -- Fragua / fraguador
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and (name ilike '%fragua%' or name ilike '%fraguador%');

update products set unspsc_code = '31201703'  -- Pegamento para mayólica / adhesivo cerámico
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and (name ilike '%pegamento para mayo%' or name ilike '%chemayolic%' or name ilike '%chemita%');

update products set unspsc_code = '27131501'  -- Papel de lija
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%lija%';

update products set unspsc_code = '40142302'  -- Ducha
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%ducha%';

update products set unspsc_code = '31162001'  -- Clavos para concreto / disparo
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and (name ilike '%clavo%concreto%' or name ilike '%clavo de fijacion%'
    or name ilike '%clavo%disparo%');

update products set unspsc_code = '31162003'  -- Clavos para madera
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%clavo para madera%';

update products set unspsc_code = '31161901'  -- Alcayatas / ganchos de tornillo
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%alcayata%';

update products set unspsc_code = '31161503'  -- Tirafones (autoperforante para concreto)
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%tirafon%';

update products set unspsc_code = '46181502'  -- Guantes de protección
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%guante%';

update products set unspsc_code = '27112601'  -- Batidor / cuchara albañil / paleta de albañil
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and (name ilike '%batidor%' or name ilike '%cuchara alba%' or name ilike '%paleta%');

update products set unspsc_code = '30101602'  -- Cantonera / perfiles / rotoplast (acabados secos)
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and (name ilike '%cantonera%' or name ilike '%rotoplast%');

update products set unspsc_code = '27112501'  -- Escuadra de trazado / carpintero
where unspsc_code is null
  and category_id = (select id from categories where name = 'Construcción')
  and name ilike '%escuadra%';

-- ================================================================
-- BLOQUE 7 — ELECTRICIDAD (específico → genérico)
-- ================================================================
update products set unspsc_code = '39101700'  -- Cinta aislante / temflex
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%cinta aislante%' or name ilike '%cinta temflex%'
    or name ilike '%cinta eléctrica%');

update products set unspsc_code = '26111701'  -- Pilas / baterías
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%pila%' or name ilike '%bateria%' or name ilike '%batería%');

update products set unspsc_code = '39131504'  -- Focos LED
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%foco led%' or name ilike '%led decorativo%' or name ilike '%wall socket%');

update products set unspsc_code = '39131605'  -- Linternas
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and name ilike '%linterna%';

update products set unspsc_code = '39122101'  -- Tomacorrientes
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%tomacorriente%' or name ilike '%toma visible%');

update products set unspsc_code = '39122201'  -- Interruptores / sapitos
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and name ilike '%interruptor%';

update products set unspsc_code = '39122101'  -- Enchufes / adaptadores de enchufe
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%enchufe%' or name ilike '%adaptador%espiga%'
    or name ilike '%adaptador opalux%');

update products set unspsc_code = '39121004'  -- Extensiones eléctricas / supresores de picos
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%extension%' or name ilike '%extensión%' or name ilike '%extenci%'
    or name ilike '%supresor%');

update products set unspsc_code = '39122301'  -- Termomagnéticos / tableros / cajas eléctricas
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%termomagnetico%' or name ilike '%tablero eléctric%'
    or name ilike '%caja%electric%' or name ilike '%caja termomagnet%'
    or name ilike '%caja de pase%' or name ilike '%caja rectangular%'
    or name ilike '%octagonal%');

update products set unspsc_code = '39121501'  -- Tubo conduit / canaletas / curvas
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%tubo de electric%' or name ilike '%tubo luz%'
    or name ilike '%canaleta%' or name ilike '%curva luz%' or name ilike '%curva sel%');

update products set unspsc_code = '39131601'  -- Sockets / portafocos
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%socket%' or name ilike '%sensor de movimiento%');

update products set unspsc_code = '40181501'  -- Terma eléctrica
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and name ilike '%terma%';

update products set unspsc_code = '31161905'  -- Grapas para cable / amarras
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%grapa%cable%' or name ilike '%amarra%');

update products set unspsc_code = '39121002'  -- Cable mellizo / SPT
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad')
  and (name ilike '%cable mellizo%' or name ilike '%cable indecco mellizo%'
    or name ilike '%cable tomatierra%');

-- Resto de Electricidad (cables THW, coaxiales, red, etc.)
update products set unspsc_code = '39121001'  -- Cable eléctrico de cobre (genérico)
where unspsc_code is null
  and category_id = (select id from categories where name = 'Electricidad');

-- ================================================================
-- BLOQUE 8 — LIBRERÍA (específico → genérico)
-- ================================================================
update products set unspsc_code = '82101904'  -- Servicio de anillado / encuadernado
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%anillado%';

update products set unspsc_code = '14121501'  -- Papel higiénico
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%papel higienico%';

update products set unspsc_code = '14111803'  -- Papel bond para copias/impresión
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%papel bond%';

update products set unspsc_code = '44111501'  -- Lápices de grafito
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%lapiz%';

update products set unspsc_code = '44111601'  -- Bolígrafos / lapiceros
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%lapicero%';

update products set unspsc_code = '44111703'  -- Resaltadores
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%resaltador%';

update products set unspsc_code = '44111701'  -- Marcadores / plumones permanentes
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%marcador%';

update products set unspsc_code = '44111901'  -- Corrector líquido
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%corrector%';

update products set unspsc_code = '44111508'  -- Borrador
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%borrador%';

update products set unspsc_code = '44112001'  -- Tijeras
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%tijera%';

update products set unspsc_code = '44112101'  -- Clips sujetapapeles
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%clips%';

update products set unspsc_code = '44112103'  -- Chinches / fasteners / broches
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and (name ilike '%chinche%' or name ilike '%fastener%');

update products set unspsc_code = '44112201'  -- Reglas
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%regla%';

update products set unspsc_code = '44112301'  -- Engrapadora
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%engran%';  -- "ENGRANPADOR"

update products set unspsc_code = '44121501'  -- Folders / carpetas Manila / micas
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and (name ilike '%folder%' or name ilike '%mica a4%');

update products set unspsc_code = '44121701'  -- Sobres de papel
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%sobre%';

update products set unspsc_code = '44122001'  -- Cuadernos / libretas
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%cuaderno%';

update products set unspsc_code = '44102003'  -- Cinta adhesiva / scotch
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%cinta%';

update products set unspsc_code = '44102003'  -- Almohadilla para sellos / tampón
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and (name ilike '%almohadilla%' or name ilike '%tampón%' or name ilike '%tampon%'
    or name ilike '%tarjador%');

update products set unspsc_code = '31201701'  -- Goma en barra / pegamento
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%goma%';

update products set unspsc_code = '46181502'  -- Mascarillas de protección
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%mascarilla%';

update products set unspsc_code = '43201810'  -- USB / memoria flash
where unspsc_code is null
  and category_id = (select id from categories where name = 'Librería')
  and name ilike '%usb%';

-- ================================================================
-- BLOQUE 9 — FERRETERÍA GENERAL + SIN CATEGORÍA
-- Patrones globales (sin filtro de categoría) para lo que quedó.
-- ================================================================

-- Sujetadores
update products set unspsc_code = '31161503'  -- Tornillos autorroscantes / autoperforrantes
where unspsc_code is null
  and (name ilike '%autorroscante%' or name ilike '%autoperf%'
    or name ilike '%tornillo autop%' or name ilike '%tirafon%');

update products set unspsc_code = '31161601'  -- Pernos
where unspsc_code is null
  and name ilike '%perno%';

update products set unspsc_code = '31161701'  -- Tuercas
where unspsc_code is null
  and name ilike '%tuerca%';

update products set unspsc_code = '31161801'  -- Arandelas
where unspsc_code is null
  and name ilike '%arandela%';

update products set unspsc_code = '31162001'  -- Clavos para concreto
where unspsc_code is null
  and (name ilike '%clavo%concreto%' or name ilike '%clavo%disparo%');

update products set unspsc_code = '31162003'  -- Clavos para madera
where unspsc_code is null
  and name ilike '%clavo%madera%';

update products set unspsc_code = '31162001'  -- Clavos en general
where unspsc_code is null
  and name ilike '%clavo%';

update products set unspsc_code = '31161901'  -- Alcayatas / armellas / ganchos de tornillo
where unspsc_code is null
  and (name ilike '%alcayata%' or name ilike '%armella%');

update products set unspsc_code = '31162201'  -- Remaches / pop
where unspsc_code is null
  and (name ilike '%remach%' or name ilike '% pop %' or name ilike '%pop%remach%');

update products set unspsc_code = '31161905'  -- Amarras plásticas / cintillos
where unspsc_code is null
  and (name ilike '%amarra plast%' or name ilike '%cintillo%');

-- Pinturas y adhesivos (ferretería general)
update products set unspsc_code = '31201703'  -- Silicona selladora
where unspsc_code is null
  and name ilike '%silicona%';

update products set unspsc_code = '31201704'  -- Pegamento de contacto / cemento de contacto
where unspsc_code is null
  and (name ilike '%cemento de contacto%' or name ilike '%cemento contact%');

update products set unspsc_code = '31201701'  -- Cola / pegamento de madera / goma
where unspsc_code is null
  and (name ilike '%cola clasica%' or name ilike '%cola pino%'
    or name ilike '%pegamento%madera%' or name ilike '%goma en barra%');

update products set unspsc_code = '27131501'  -- Papel de lija / abrasivos
where unspsc_code is null
  and name ilike '%lija%';

-- Hardware / herrajes
update products set unspsc_code = '46171501'  -- Candados
where unspsc_code is null
  and name ilike '%candado%';

update products set unspsc_code = '46171502'  -- Cerraduras / chapas
where unspsc_code is null
  and (name ilike '%cerradura%' or name ilike '%chapa%bola%'
    or name ilike '%chapa%tres%' or name ilike '%chapa travex%'
    or name ilike '%chapa perilla%' or name ilike '%cerradura%pomo%');

-- Eléctricos (en Ferretería general o sin categoría)
update products set unspsc_code = '39101700'  -- Cinta aislante / eléctrica
where unspsc_code is null
  and (name ilike '%cinta aislante%' or name ilike '%cinta eléctrica%'
    or name ilike '%cinta temflex%' or name ilike '%cinta elec%');

update products set unspsc_code = '39121001'  -- Cable eléctrico
where unspsc_code is null
  and name ilike '%cable eléctrico%';

update products set unspsc_code = '39131504'  -- Focos LED
where unspsc_code is null
  and (name ilike '%foco led%' or name ilike '%led %w%');

-- Plomería (en Ferretería general o sin categoría)
update products set unspsc_code = '40141701'  -- Tubería PVC
where unspsc_code is null
  and (name ilike '%tubo pvc%' or name ilike '%tuberia pvc%' or name ilike '%tubo agua%');

update products set unspsc_code = '40141703'  -- Accesorios PVC
where unspsc_code is null
  and (name ilike '%codo pvc%' or name ilike '%tee pvc%' or name ilike '%union pvc%'
    or name ilike '%adaptador upr%' or name ilike '%reduccion pvc%');

update products set unspsc_code = '40142001'  -- Válvulas
where unspsc_code is null
  and (name ilike '%valvula%' or name ilike '%válvula%');

-- Construcción (en Ferretería general o sin categoría)
update products set unspsc_code = '30101501'  -- Cemento
where unspsc_code is null
  and name ilike '%cemento%';

update products set unspsc_code = '30101601'  -- Yeso
where unspsc_code is null
  and name ilike '%yeso%';

update products set unspsc_code = '30191501'  -- Arena
where unspsc_code is null
  and name ilike '%arena%';

update products set unspsc_code = '30101701'  -- Fragua
where unspsc_code is null
  and name ilike '%fragua%';

update products set unspsc_code = '31201705'  -- Masilla
where unspsc_code is null
  and name ilike '%masilla%';

-- Cintas diversas
update products set unspsc_code = '44102001'  -- Cinta de embalaje / precaución / conducto
where unspsc_code is null
  and (name ilike '%cinta embalaje%' or name ilike '%cinta de conducto%'
    or name ilike '%cinta de precaucion%' or name ilike '%cinta%truper%'
    or name ilike '%cinta%pretul%');

-- Herramientas manuales (en Ferretería general o sin categoría)
update products set unspsc_code = '27112501'  -- Winchas / huinchas
where unspsc_code is null
  and (name ilike '%wincha%' or name ilike '%huincha%');

update products set unspsc_code = '27111601'  -- Alicates
where unspsc_code is null
  and name ilike '%alicate%';

update products set unspsc_code = '27111701'  -- Destornilladores
where unspsc_code is null
  and (name ilike '%destornillador%' or name ilike '%desarmador%');

update products set unspsc_code = '27112001'  -- Martillos
where unspsc_code is null
  and name ilike '%martillo%';

-- Lubricantes y químicos
update products set unspsc_code = '15121908'  -- Aceite multiusos / lubricante / grasa
where unspsc_code is null
  and (name ilike '%aceite multiusos%' or name ilike '%lubricante%'
    or name ilike '%grasa multiusos%');

update products set unspsc_code = '12352305'  -- Alcohol isopropílico
where unspsc_code is null
  and name ilike '%alcohol isopropilico%';

update products set unspsc_code = '47131601'  -- Limpia vidrio
where unspsc_code is null
  and name ilike '%limpia vidrio%';

update products set unspsc_code = '53131601'  -- Jabón líquido
where unspsc_code is null
  and name ilike '%jabon liquido%';

update products set unspsc_code = '47131703'  -- Cloro / hipoclorito / hiposoda
where unspsc_code is null
  and (name ilike '%hiposoda%' or name ilike '%hipoclorito%' or name ilike '%cloro%');

update products set unspsc_code = '47131700'  -- Desinfectante / ácido / desatascador
where unspsc_code is null
  and (name ilike '%acido sanihygien%' or name ilike '%desatorador%' or name ilike '%soda caustica%');

-- Equipos de protección
update products set unspsc_code = '46181502'  -- Guantes de protección
where unspsc_code is null
  and name ilike '%guante%';

update products set unspsc_code = '46181502'  -- Mascarillas
where unspsc_code is null
  and name ilike '%mascarilla%';

-- Materiales textiles / cordaje
update products set unspsc_code = '31151501'  -- Driza / cuerda / hilo
where unspsc_code is null
  and (name ilike '%driza%' or name ilike '%cuerda%' or name ilike '%hilo de pescar%');

-- Abrazaderas para tubo
update products set unspsc_code = '40141900'  -- Abrazaderas / clamps para tubería
where unspsc_code is null
  and name ilike '%abrazadera%';

-- Papel bond (en sin categoría)
update products set unspsc_code = '14111803'  -- Papel bond
where unspsc_code is null
  and name ilike '%papel bond%';

-- ================================================================
-- RESUMEN FINAL
-- ================================================================
select
  coalesce(c.name, '(sin categoría)') as categoria,
  count(*)                            as total,
  count(p.unspsc_code)                as asignados,
  count(*) - count(p.unspsc_code)     as pendientes
from products p
left join categories c on c.id = p.category_id
where p.active = true
group by c.name
order by pendientes desc, total desc;

-- Vista global
select
  count(*)                        as total_activos,
  count(unspsc_code)              as asignados,
  count(*) - count(unspsc_code)   as pendientes_revision_manual
from products
where active = true;

rollback;
-- ^^^ Cambiar a COMMIT cuando estés conforme con los números del resumen.
