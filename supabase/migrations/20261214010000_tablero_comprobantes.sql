-- Tablero: «Emitir comprobante». Mientras la boleta o factura se emite a mano en el portal SOL, el cliente que la
-- pide en caja no siempre puede esperar: el cajero cobra, anota qué comprobante quiere (boleta o factura, sin datos,
-- con DNI o con RUC) y a qué WhatsApp se le manda, y queda una tarjeta en el tablero para emitirlo después.
--   · Desde Ventas: al cobrar, la venta lleva el pedido y, al sincronizarse, `request_sale_receipt` crea la tarjeta
--     enlazada a la venta (idempotente: reintentar no la duplica).
--   · Desde el tablero: se anota a mano, sin venta enlazada, y se cierra a mano.
--   · Al registrar la boleta o factura en la venta (a mano o bajada de SOL), la tarjeta queda enlazada al comprobante:
--     sin WhatsApp, hecha; con WhatsApp, «en curso» hasta que alguien se lo envíe al cliente.
--   · Quitar el registro del comprobante la reabre (la venta sigue necesitando su boleta o factura).

alter table board_cards drop constraint board_cards_kind_check;
alter table board_cards add constraint board_cards_kind_check
  check (kind in ('nota', 'tarea', 'falta', 'vuelto', 'reponer', 'contar', 'recibir', 'cotizar', 'orden', 'comprobante'));

alter table board_cards
  add column sale_id      uuid references sales(id) on delete set null,          -- venta del comprobante
  add column receipt_type text check (receipt_type in ('boleta', 'factura')),     -- null = por definir
  add column customer_doc text check (customer_doc ~ '^([0-9]{8}|[0-9]{11})$'),    -- DNI (8) o RUC (11)
  add column phone        text check (phone ~ '^[0-9]{9,15}$');                     -- WhatsApp del cliente
-- Una tarjeta de comprobante por venta (es lo que hace idempotente a request_sale_receipt).
create unique index board_cards_sale_idx on board_cards (sale_id) where kind = 'comprobante';
create index board_cards_sale_fk_idx on board_cards (sale_id);
alter table board_cards add constraint board_cards_factura_ruc
  check (receipt_type is distinct from 'factura' or customer_doc is null or length(customer_doc) = 11);

-- La guarda de siempre, con los datos del comprobante entre lo que solo edita quien anotó la tarjeta o el admin.
create or replace function public.board_cards_guard() returns trigger
language plpgsql set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if pg_trigger_depth() > 1 then return new; end if;
  -- Para todos: el faltante de una tarjeta lo pone la base, y una "falta" no cambia de tipo (se borra y se anota otra).
  if new.need_id is distinct from old.need_id then
    raise exception 'El faltante de la tarjeta no se cambia a mano' using errcode = '42501';
  end if;
  if new.kind is distinct from old.kind and 'falta' in (new.kind, old.kind) then
    raise exception 'Una falta no cambia de tipo: bórrala y anota otra tarjeta' using errcode = '23514';
  end if;
  -- La venta de un comprobante la pone la caja al cobrar; no se cambia después.
  if new.sale_id is distinct from old.sale_id and old.sale_id is not null then
    raise exception 'La venta del comprobante no se cambia: quita la tarjeta y anota otra' using errcode = '42501';
  end if;
  if v_uid is null or old.created_by is not distinct from v_uid or public.has_role('admin') then
    return new;
  end if;
  if (new.kind, new.title, new.details, new.visibility, new.urgent, new.due_date, new.person, new.amount,
      new.product_id, new.qty, new.location_id, new.provider_id, new.need_id, new.created_by,
      new.sale_id, new.receipt_type, new.customer_doc, new.phone)
     is distinct from
     (old.kind, old.title, old.details, old.visibility, old.urgent, old.due_date, old.person, old.amount,
      old.product_id, old.qty, old.location_id, old.provider_id, old.need_id, old.created_by,
      old.sale_id, old.receipt_type, old.customer_doc, old.phone) then
    raise exception 'Solo quien anotó la tarjeta o el administrador puede editarla' using errcode = '42501';
  end if;
  if new.assignee_id is distinct from old.assignee_id
     and not (old.assignee_id is null and new.assignee_id = v_uid) then
    raise exception 'Solo quien anotó la tarjeta o el administrador puede asignarla a otra persona' using errcode = '42501';
  end if;
  if (old.purchase_order_id is not null and new.purchase_order_id is distinct from old.purchase_order_id)
     or (old.document_id is not null and new.document_id is distinct from old.document_id) then
    raise exception 'Solo quien anotó la tarjeta o el administrador puede cambiar su orden o cotización' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------- Pedido de comprobante desde Ventas ----------
-- p = { sale_id, receipt_type?, customer_name?, customer_doc?, phone?, details? }
-- Crea la tarjeta «Emitir comprobante» de una venta ya sincronizada. Idempotente: si la venta ya tiene su tarjeta,
-- la devuelve sin tocarla (la caja reintenta al sincronizar). Si la venta ya tiene su boleta o factura, la tarjeta
-- nace enlazada a ella. Corre con los permisos de quien llama: el cajero, solo en sus ventas (RLS de sales).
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

  select id into v_doc from documents
   where sale_id = v_sale.id and type in ('boleta', 'factura') and voided_at is null limit 1;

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
revoke execute on function public.request_sale_receipt(jsonb) from public, anon;
grant  execute on function public.request_sale_receipt(jsonb) to authenticated;

-- ---------- La boleta o factura registrada cierra su tarjeta ----------
-- Registrada (o reutilizada) en una venta: la tarjeta de esa venta queda enlazada; sin WhatsApp, hecha; con WhatsApp,
-- en curso hasta enviárselo al cliente. Quitado el registro: vuelve a pendiente.
create or replace function public.documents_receipt_to_board() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.type not in ('boleta', 'factura') then return null; end if;
  if tg_op = 'UPDATE' and old.voided_at is null and new.voided_at is not null then
    update board_cards set document_id = null, status = 'pendiente'
     where kind = 'comprobante' and document_id = new.id;
    return null;
  end if;
  if new.voided_at is null and new.sale_id is not null then
    update board_cards
       set document_id = new.id,
           status = case when phone is null then 'hecho' else 'en_curso' end
     where kind = 'comprobante' and sale_id = new.sale_id and status <> 'hecho'
       and (document_id is null or document_id = new.id);
  end if;
  return null;
end $$;
create trigger documents_receipt_board after insert or update of sale_id, voided_at on documents
  for each row execute function documents_receipt_to_board();
revoke execute on function public.documents_receipt_to_board() from public, anon, authenticated;

-- ---------- Actividad ----------
create or replace function public.board_kind_label(k text) returns text
language sql immutable set search_path = public as $$
  select case k when 'nota' then 'Nota' when 'tarea' then 'Tarea' when 'falta' then 'Falta'
                when 'vuelto' then 'Vuelto' when 'reponer' then 'Reponer' when 'contar' then 'Contar'
                when 'recibir' then 'Recibir pedido' when 'cotizar' then 'Cotización' when 'orden' then 'Orden de compra'
                when 'comprobante' then 'Comprobante'
                else k end
$$;
