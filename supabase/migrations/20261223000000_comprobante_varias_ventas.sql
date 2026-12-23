-- Una boleta o factura de SOL para varias ventas. El cliente compra, vuelve al rato, compra algo más (otra venta, ya
-- cobrada) y pide un solo comprobante por todo. Hasta ahora el comprobante se anotaba en una venta y las demás seguían
-- «sin boleta ni factura», con el riesgo de emitirlas de nuevo.
--   · Las ventas no se juntan ni se tocan: cada una conserva su número, stock, medio de pago y cierre de caja.
--   · `sale_receipts` dice qué comprobante vigente cubre a cada venta (una fila por venta, también las de una sola).
--   · `documents.sale_id` sigue siendo la venta desde la que se registró; `documents.total`, la suma de todas, y
--     `payload.sales`, sus números y totales.
--   · A un comprobante ya registrado se le pueden sumar ventas (se anotó solo en la primera).
--   · Quitar el registro libera todas sus ventas.

-- La clave es solo `sale_id`: así la base garantiza un comprobante vigente por venta. No agregar `document_id` a la
-- clave: PostgREST vería una relación de muchos a muchos entre sales y documents y las consultas que ya piden
-- `documents(...)` desde `sales` fallarían por ambiguas.
create table sale_receipts (
  sale_id     uuid primary key references sales(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index sale_receipts_document_idx on sale_receipts (document_id);
alter table sale_receipts enable row level security;
-- Se lee como documents; se escribe solo por register_sol_receipt y al quitar el registro.
create policy sale_receipts_read on sale_receipts for select to authenticated
  using ((select public.has_role('admin', 'cajero')));

insert into sale_receipts (sale_id, document_id, created_at)
select sale_id, id, created_at from documents
 where type in ('boleta', 'factura') and voided_at is null and sale_id is not null;

-- ---------- Tarjetas «Emitir comprobante» ----------
-- Cada venta cubierta cierra su tarjeta: sin WhatsApp, hecha; con WhatsApp, en curso hasta enviárselo al cliente.
create or replace function public.sale_receipts_to_board() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update board_cards
     set document_id = new.document_id,
         status = case when phone is null then 'hecho' else 'en_curso' end
   where kind = 'comprobante' and sale_id = new.sale_id and status <> 'hecho'
     and (document_id is null or document_id = new.document_id);
  return null;
end $$;
create trigger sale_receipts_board after insert on sale_receipts
  for each row execute function sale_receipts_to_board();
revoke execute on function public.sale_receipts_to_board() from public, anon, authenticated;

-- Quitado el registro: se liberan sus ventas y sus tarjetas vuelven a pendiente.
create or replace function public.documents_receipt_to_board() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.type in ('boleta', 'factura') and old.voided_at is null and new.voided_at is not null then
    delete from sale_receipts where document_id = new.id;
    update board_cards set document_id = null, status = 'pendiente'
     where kind = 'comprobante' and document_id = new.id;
  end if;
  return null;
end $$;
drop trigger documents_receipt_board on documents;
create trigger documents_receipt_board after update of voided_at on documents
  for each row execute function documents_receipt_to_board();

-- ---------- Registrar ----------
-- p = { sale_id, sale_ids?: [uuid], type: 'boleta'|'factura', series, number, customer_name?, customer_doc? }
-- `sale_ids`: las otras ventas que cubre el mismo comprobante (sin ellas, solo `sale_id`, como antes).
-- Idempotente: registrar otra vez el mismo comprobante devuelve el existente; si trae ventas que aún no cubría, las suma.
create or replace function public.register_sol_receipt(p jsonb) returns documents
language plpgsql security definer set search_path = public as $$
declare
  v_main   uuid := nullif(p->>'sale_id', '')::uuid;
  v_ids    uuid[];
  v_new    uuid[];
  v_sale   sales;
  v_s      sales;
  v_doc    documents;
  v_type   document_type;
  v_series text := upper(trim(coalesce(p->>'series', '')));
  v_number bigint;
  v_name   text := nullif(trim(p->>'customer_name'), '');
  v_num    text := nullif(regexp_replace(coalesce(p->>'customer_doc', ''), '\s', '', 'g'), '');
  v_label  text;
  v_found  boolean;
  v_taken  bigint;
  v_count  int := 0;
  v_total  numeric;
  v_sales  jsonb;
  v_payload jsonb;
begin
  if not public.has_role('admin', 'cajero') then raise exception 'No autorizado' using errcode = '42501'; end if;
  if coalesce(p->>'type', '') not in ('boleta', 'factura') then raise exception 'Tipo de comprobante inválido'; end if;
  v_type := (p->>'type')::document_type;
  if v_main is null then raise exception 'La venta no existe o aún no se sincroniza'; end if;

  select array_agg(distinct x) into v_ids
    from (select v_main as x
          union all
          select e::uuid from jsonb_array_elements_text(coalesce(nullif(p->'sale_ids', 'null'), '[]')) e) t;
  if cardinality(v_ids) > 20 then raise exception 'Un comprobante puede cubrir hasta 20 ventas'; end if;

  -- Siempre en el mismo orden: dos registros a la vez no se bloquean entre sí.
  for v_s in select * from sales where id = any(v_ids) order by id for update loop
    if not (public.has_role('admin') or v_s.cashier_id is not distinct from auth.uid()) then
      raise exception 'Solo puedes registrar comprobantes de tus ventas' using errcode = '42501';
    end if;
    if v_s.status = 'anulada' then
      raise exception '%', case when cardinality(v_ids) = 1 then 'La venta está anulada'
                                else 'La venta #' || v_s.number || ' está anulada' end;
    end if;
    -- En SOL, un cambio es nota de crédito por lo devuelto y otro comprobante por lo nuevo: no se junta.
    if cardinality(v_ids) > 1 and v_s.returns_sale_id is not null then
      raise exception 'La venta #% es un cambio o devolución: no se junta con otras', v_s.number;
    end if;
    if v_s.id = v_main then v_sale := v_s; end if;
    v_count := v_count + 1;
  end loop;
  if v_count <> cardinality(v_ids) then
    raise exception 'La venta no existe o aún no se sincroniza';
  end if;

  -- Serie: SOL usa EB01 (boleta) y E001 (factura); un proveedor, B001 / F001; las impresas, 0001.
  if v_type = 'boleta' and v_series !~ '^(B[A-Z0-9]{3}|EB[0-9]{2}|[0-9]{4})$' then
    raise exception 'Serie de boleta inválida (p. ej. EB01)';
  end if;
  if v_type = 'factura' and v_series !~ '^(F[A-Z0-9]{3}|E[0-9]{3}|[0-9]{4})$' then
    raise exception 'Serie de factura inválida (p. ej. E001)';
  end if;
  if coalesce(p->>'number', '') !~ '^[0-9]{1,8}$' or (p->>'number')::bigint = 0 then
    raise exception 'Número inválido (1 a 99999999)';
  end if;
  v_number := (p->>'number')::bigint;
  v_label := initcap(v_type::text) || ' ' || v_series || '-' || v_number;

  -- ¿Ese comprobante ya está registrado?
  select * into v_doc from documents where type = v_type and series = v_series and number = v_number for update;
  v_found := found;
  if v_found and v_doc.voided_at is null
     and not exists (select 1 from sale_receipts where sale_id = v_main and document_id = v_doc.id) then
    raise exception '% ya está registrada en otra venta', v_label;
  end if;

  -- Ninguna de las ventas puede tener otro comprobante vigente.
  select s.number into v_taken
    from sale_receipts r join sales s on s.id = r.sale_id
   where r.sale_id = any(v_ids) and (not v_found or r.document_id <> v_doc.id)
   order by s.number limit 1;
  if v_taken is not null then
    raise exception '%', case when cardinality(v_ids) = 1 then 'La venta ya tiene un comprobante registrado'
                              else 'La venta #' || v_taken || ' ya tiene un comprobante registrado' end;
  end if;

  if v_found and v_doc.voided_at is null then
    v_new := array(select x from unnest(v_ids) x where not exists (select 1 from sale_receipts where sale_id = x));
    if cardinality(v_new) = 0 then return v_doc; end if;   -- reintento: ya cubría todas
    v_name := v_doc.customer_name;
    v_num  := v_doc.customer_doc;
    -- Las que ya cubría más las nuevas.
    v_ids := v_new || array(select sale_id from sale_receipts where document_id = v_doc.id);
    if cardinality(v_ids) > 20 then raise exception 'Un comprobante puede cubrir hasta 20 ventas'; end if;
    if exists (select 1 from sales where id = any(v_ids) and returns_sale_id is not null) then
      raise exception 'Un cambio o devolución no se junta con otras ventas';
    end if;
  else
    v_new := v_ids;
    if v_type = 'factura' and not public.ruc_valido(v_num) then raise exception 'La factura necesita un RUC válido (11 dígitos)'; end if;
    if v_type = 'factura' and v_name is null then raise exception 'La factura necesita la razón social del cliente'; end if;
  end if;

  select sum(total), jsonb_agg(jsonb_build_object('id', id, 'number', number, 'total', total) order by number)
    into v_total, v_sales from sales where id = any(v_ids);

  update sales set customer_name = coalesce(customer_name, v_name), customer_doc = coalesce(customer_doc, v_num)
   where id = any(v_new) and (v_name is not null or v_num is not null);

  if v_found and v_doc.voided_at is null then
    update documents set total = v_total, payload = payload || jsonb_build_object('sales', v_sales)
     where id = v_doc.id returning * into v_doc;
  else
    v_payload := jsonb_build_object('source', 'sol', 'caja', v_sale.caja, 'sale_number', v_sale.number,
                                    'sold_at', v_sale.sold_at, 'sales', v_sales);
    if v_found then
      -- Registro quitado antes (p. ej. se anotó en la venta equivocada): se reutiliza (serie y número son únicos).
      update documents
         set sale_id = v_sale.id, customer_name = v_name, customer_doc = v_num, total = v_total, voided_at = null,
             created_by = auth.uid(), created_at = now(), payload = v_payload
       where id = v_doc.id returning * into v_doc;
    else
      insert into documents (type, series, number, sale_id, customer_name, customer_doc, total, sunat_status, payload)
      values (v_type, v_series, v_number, v_sale.id, v_name, v_num, v_total,
              'aceptado',   -- emitida en SOL: SUNAT ya la tiene
              v_payload)
      returning * into v_doc;
    end if;
  end if;

  insert into sale_receipts (sale_id, document_id) select x, v_doc.id from unnest(v_new) x;
  return v_doc;
end $$;

-- ---------- Pedido de comprobante desde Ventas ----------
-- Igual que antes, pero mira el comprobante en sale_receipts: la venta pudo quedar cubierta por el de otra.
create or replace function public.request_sale_receipt(p jsonb) returns board_cards
language plpgsql set search_path = public as $$
declare
  v_sale  sales;
  v_card  board_cards;
  v_doc   uuid;
  v_type  text := nullif(p->>'receipt_type', '');
  v_name  text := nullif(trim(p->>'customer_name'), '');
  v_num   text := nullif(regexp_replace(coalesce(p->>'customer_doc', ''), '\D', '', 'g'), '');
  v_phone text := nullif(regexp_replace(coalesce(p->>'phone', ''), '\D', '', 'g'), '');
begin
  if not public.has_role('admin', 'cajero') then raise exception 'No autorizado' using errcode = '42501'; end if;
  select * into v_sale from sales where id = nullif(p->>'sale_id', '')::uuid;
  if not found then raise exception 'La venta no existe o aún no se sincroniza'; end if;

  select * into v_card from board_cards where sale_id = v_sale.id and kind = 'comprobante';
  if found then return v_card; end if;

  if v_type is not null and v_type not in ('boleta', 'factura') then raise exception 'Tipo de comprobante inválido'; end if;
  if v_num is not null and length(v_num) not in (8, 11) then raise exception 'El DNI tiene 8 dígitos y el RUC, 11'; end if;
  if v_num is not null and length(v_num) = 11 and not public.ruc_valido(v_num) then raise exception 'El RUC no es válido'; end if;
  if v_type = 'factura' and v_num is not null and length(v_num) <> 11 then raise exception 'La factura va con RUC'; end if;
  -- Perú: 9 dígitos (987654321); con el 51 delante también vale.
  if v_phone ~ '^51[0-9]{9}$' then v_phone := substr(v_phone, 3); end if;
  if v_phone is not null and v_phone !~ '^[0-9]{9,15}$' then raise exception 'Revisa el número de WhatsApp'; end if;

  select document_id into v_doc from sale_receipts where sale_id = v_sale.id;

  insert into board_cards (kind, title, details, status, person, sale_id, receipt_type, customer_doc, phone,
                           document_id, due_date)
  values ('comprobante',
          coalesce(initcap(v_type), 'Boleta o factura') || ' de la venta #' || v_sale.number,
          nullif(trim(p->>'details'), ''),
          case when v_doc is null then 'pendiente' when v_phone is null then 'hecho' else 'en_curso' end,
          v_name, v_sale.id, v_type, v_num, v_phone, v_doc,
          (v_sale.sold_at at time zone 'America/Lima')::date)
  returning * into v_card;
  return v_card;
end $$;
