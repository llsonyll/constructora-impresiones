-- Cobrar un total redondo por varias unidades: 3 tornillos de S/ 0.70 que se cobran en S/ 2.00. El precio por
-- unidad es 0.666667, y con 2 decimales la línea quedaba en 0.67 (3 × 0.67 = 2.01) o 0.66 (1.98): no cuadraba con lo
-- cobrado ni con el comprobante de SOL. En Ventas ahora se puede escribir el subtotal de la línea y el precio por
-- unidad sale de dividir; se guarda con 6 decimales para que cantidad × precio, redondeado al céntimo, vuelva a dar
-- el total cobrado.
--
-- Solo se amplía la columna: las ventas ya registradas no cambian (2.50 sigue siendo 2.50) y el rango de importes es
-- el mismo de antes (10 cifras enteras). El subtotal (`subtotal`) y el total de la venta siguen al céntimo.
-- create_sale no cambia: ya calculaba el subtotal con el precio recibido sin redondear.
alter table sale_items alter column unit_price type numeric(16,6);

comment on column sale_items.unit_price is
  'Precio por unidad cobrado, con IGV. Hasta 6 decimales: un total redondo repartido entre varias unidades '
  '(3 por S/ 2.00 = 0.666667). subtotal = round(qty × unit_price, 2).';
