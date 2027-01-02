-- Agrega el código de producto SUNAT (Catálogo N.° 25 / UNSPSC v14) a los productos.
-- Obligatorio en comprobantes electrónicos desde el 1 de enero de 2027 (Res. 048-2026/SUNAT).
-- Se deja nullable para ir asignando gradualmente antes de esa fecha sin bloquear el catálogo actual.
-- Si se envía en un comprobante y no existe en el catálogo oficial, SUNAT rechaza con error 3496.
alter table public.products
  add column if not exists unspsc_code text,
  add constraint products_unspsc_format
    check (unspsc_code ~ '^\d{8}$');

comment on column public.products.unspsc_code is
  'Código de producto SUNAT (Catálogo N.° 25 / UNSPSC v14, 8 dígitos numéricos). '
  'Requerido en comprobantes electrónicos desde el 1 de enero de 2027 (Res. 048-2026/SUNAT). '
  'Null mientras no se haya asignado; si se envía debe existir en el catálogo o SUNAT rechaza con error 3496.';
