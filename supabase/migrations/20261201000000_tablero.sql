-- Tablero: tareas, encargos y avisos del día a día que antes iban en papelitos o de palabra.
--   nota     aviso libre ("La copiadora 2 atasca con papel grueso").
--   tarea    algo que alguien tiene que hacer.
--   falta    "FALTA silicona transparente": crea el faltante en Proveedores › Faltantes y se cierra sola cuando
--            llega en una orden recibida (o cuando almacén lo marca "Ya llegó").
--   vuelto   se le quedó debiendo el vuelto a alguien (a quién y cuánto); se cierra al entregarlo.
--   reponer  pasar producto del depósito al estante (producto, cantidad, ubicación).
--   contar   contar un producto o un casillero.
--   recibir  recepción de un pedido (proveedor y orden); se cierra sola al recibir la orden.
--   cotizar  emitir una cotización a un cliente; se cierra al guardar la cotización desde la tarjeta.
--   orden    armar y enviar una orden de compra; se cierra sola cuando la orden se envía o se recibe.
-- Estados: pendiente → en curso → hecho (se puede volver atrás).
-- Visibilidad: 'equipo' la ven todos; 'personal' solo quien la anotó y la persona asignada (ni el admin).
-- Asignada a una persona (assignee_id) o a cualquiera (null): cualquiera puede "tomarla".

create table board_cards (
  id                uuid primary key default gen_random_uuid(),
  kind              text not null default 'tarea'
                    check (kind in ('nota', 'tarea', 'falta', 'vuelto', 'reponer', 'contar', 'recibir', 'cotizar', 'orden')),
  title             text not null check (length(trim(title)) > 0),
  details           text,
  status            text not null default 'pendiente' check (status in ('pendiente', 'en_curso', 'hecho')),
  visibility        text not null default 'equipo' check (visibility in ('equipo', 'personal')),
  assignee_id       uuid references auth.users(id) on delete set null,       -- null = cualquiera
  urgent            boolean not null default false,
  due_date          date,                                                      -- para cuándo (hora de Lima)
  person            text,                                                      -- cliente / a quién (vuelto, cotización, falta)
  amount            numeric(12,2) check (amount is null or amount >= 0),       -- monto del vuelto
  product_id        uuid references products(id) on delete set null,
  qty               numeric(12,3) check (qty is null or qty > 0),
  location_id       bigint references locations(id) on delete set null,
  provider_id       uuid references providers(id) on delete set null,
  purchase_order_id uuid references purchase_orders(id) on delete set null,
  document_id       uuid references documents(id) on delete set null,       -- cotización emitida
  need_id           bigint references product_needs(id) on delete set null,  -- faltante creado por la tarjeta
  created_by        uuid default auth.uid() references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  done_at           timestamptz,
  done_by           uuid references auth.users(id) on delete set null,
  -- Un faltante lo tiene que ver almacén: no puede ser personal.
  constraint board_cards_falta_equipo check (kind <> 'falta' or visibility = 'equipo')
);
create index board_cards_status_idx     on board_cards (status, created_at desc);
create index board_cards_done_idx       on board_cards (done_at desc) where status = 'hecho';
create index board_cards_assignee_idx   on board_cards (assignee_id);
create index board_cards_product_idx    on board_cards (product_id);
create index board_cards_location_idx   on board_cards (location_id);
create index board_cards_provider_idx   on board_cards (provider_id);
create index board_cards_po_idx         on board_cards (purchase_order_id);
create index board_cards_document_idx   on board_cards (document_id);
create index board_cards_need_idx       on board_cards (need_id);
create index board_cards_created_by_idx on board_cards (created_by);
create index board_cards_done_by_idx    on board_cards (done_by);

create trigger board_cards_updated before update on board_cards
  for each row execute function set_updated_at();

-- ---------- Reglas ----------
-- Quien no anotó la tarjeta (y no es admin) solo puede moverla de estado, tomarla si es de cualquiera y enlazarle
-- la orden o la cotización que hizo desde ella. Los cambios que hacen otros triggers (faltante, orden) no pasan por aquí.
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
  if v_uid is null or old.created_by is not distinct from v_uid or public.has_role('admin') then
    return new;
  end if;
  if (new.kind, new.title, new.details, new.visibility, new.urgent, new.due_date, new.person, new.amount,
      new.product_id, new.qty, new.location_id, new.provider_id, new.need_id, new.created_by)
     is distinct from
     (old.kind, old.title, old.details, old.visibility, old.urgent, old.due_date, old.person, old.amount,
      old.product_id, old.qty, old.location_id, old.provider_id, old.need_id, old.created_by) then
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
create trigger board_cards_guard before update on board_cards
  for each row execute function board_cards_guard();

-- Pasar a hecho deja constancia de cuándo y quién; volver atrás la borra.
create or replace function public.board_cards_done() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.status is not distinct from old.status then return new; end if;
  end if;
  if new.status = 'hecho' then
    new.done_at := coalesce(new.done_at, now()); new.done_by := coalesce(new.done_by, auth.uid());
  else
    new.done_at := null; new.done_by := null;
  end if;
  return new;
end $$;
create trigger board_cards_done before insert or update of status on board_cards
  for each row execute function board_cards_done();

-- ---------- Enlace con Faltantes ----------
-- "Falta …" crea el faltante (aunque lo anote un cajero, que no tiene acceso a Faltantes: security definer).
create or replace function public.board_cards_falta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.need_id := null;   -- el faltante lo crea siempre la base, nunca viene del cliente
  if new.kind = 'falta' then
    insert into product_needs (product_id, description, qty, unit, source, reference, notes)
    values (new.product_id, trim(new.title), new.qty,
            (select unit from products where id = new.product_id),
            case when nullif(trim(new.person), '') is not null then 'cliente' else 'manual' end,
            'Tablero', nullif(trim(concat_ws(' · ', nullif(trim(new.person), ''), nullif(trim(new.details), ''))), ''))
    returning id into new.need_id;
  end if;
  return new;
end $$;
create trigger board_cards_falta before insert on board_cards
  for each row execute function board_cards_falta();

-- Editar la tarjeta corrige el faltante mientras siga pendiente. Marcarla hecha lo atiende; reabrirla lo reabre.
-- Borrar la tarjeta descarta el faltante si nadie lo atendió todavía.
create or replace function public.board_cards_sync_need() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    update product_needs set status = 'descartado' where id = old.need_id and status = 'pendiente';
    return null;
  end if;
  if new.need_id is null then return null; end if;
  if (new.title, new.qty, new.product_id, new.person, new.details)
     is distinct from (old.title, old.qty, old.product_id, old.person, old.details) then
    update product_needs
       set description = trim(new.title), qty = new.qty,
           product_id  = coalesce(new.product_id, product_id),
           unit        = coalesce((select unit from products where id = new.product_id), unit),
           notes       = nullif(trim(concat_ws(' · ', nullif(trim(new.person), ''), nullif(trim(new.details), ''))), '')
     where id = new.need_id and status = 'pendiente';
  end if;
  -- Solo cuando la mueve una persona (no cuando la mueve el faltante: evita el ida y vuelta).
  if new.status is distinct from old.status and pg_trigger_depth() = 1 then
    if new.status = 'hecho' then
      update product_needs set status = 'atendido' where id = new.need_id and status = 'pendiente';
    elsif old.status = 'hecho' then
      update product_needs set status = 'pendiente', po_id = null where id = new.need_id and status <> 'pendiente';
    end if;
  end if;
  return null;
end $$;
create trigger board_cards_sync_need after update or delete on board_cards
  for each row execute function board_cards_sync_need();

-- El faltante atendido o descartado (a mano o al recibir una orden) cierra su tarjeta; reabierto, la reabre.
create or replace function public.product_needs_to_board() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status text := case when new.status = 'pendiente' then 'pendiente' else 'hecho' end;
begin
  if new.status is distinct from old.status then
    update board_cards set status = v_status where need_id = new.id and status is distinct from v_status
       and (v_status = 'hecho' or status = 'hecho');
  end if;
  return null;
end $$;
create trigger product_needs_board after update of status on product_needs
  for each row execute function product_needs_to_board();

-- ---------- Enlace con las órdenes de compra ----------
-- Recibida: se cierran "recibir" y "orden" de esa orden. Enviada: se cierra "orden".
create or replace function public.board_cards_on_po() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is not distinct from old.status then return null; end if;
  if new.status = 'recibida' then
    update board_cards set status = 'hecho'
     where purchase_order_id = new.id and kind in ('recibir', 'orden') and status <> 'hecho';
  elsif new.status = 'enviada' then
    update board_cards set status = 'hecho'
     where purchase_order_id = new.id and kind = 'orden' and status <> 'hecho';
  end if;
  return null;
end $$;
create trigger purchase_orders_board after update of status on purchase_orders
  for each row execute function board_cards_on_po();

-- ---------- Personas para asignar ----------
-- profiles solo deja ver el propio (salvo al admin): esto da nombre y rol de los activos, nada más.
create or replace function public.staff_directory()
returns table (id uuid, full_name text, role user_role)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.role from profiles p
   where p.active and public.has_role('admin', 'cajero', 'almacen')
   order by p.full_name
$$;
revoke execute on function public.staff_directory() from public, anon;
grant execute on function public.staff_directory() to authenticated;

-- ---------- RLS ----------
alter table board_cards enable row level security;
create policy board_cards_read on board_cards for select to authenticated
  using ((select public.has_role('admin', 'cajero', 'almacen'))
         and (visibility = 'equipo' or created_by = (select auth.uid()) or assignee_id = (select auth.uid())));
create policy board_cards_insert on board_cards for insert to authenticated
  with check ((select public.has_role('admin', 'cajero', 'almacen')) and created_by = (select auth.uid()));
-- Qué columnas puede cambiar cada uno lo decide board_cards_guard.
create policy board_cards_update on board_cards for update to authenticated
  using ((select public.has_role('admin', 'cajero', 'almacen'))
         and (visibility = 'equipo' or created_by = (select auth.uid()) or assignee_id = (select auth.uid())))
  with check ((select public.has_role('admin', 'cajero', 'almacen'))
              and (visibility = 'equipo' or created_by = (select auth.uid()) or assignee_id = (select auth.uid())));
create policy board_cards_delete on board_cards for delete to authenticated
  using ((select public.has_role('admin', 'cajero', 'almacen'))
         and (created_by = (select auth.uid()) or ((select public.has_role('admin')) and visibility = 'equipo')));

-- ---------- Actividad ----------
-- Altas, hechas, reabiertas y quitadas de las tarjetas del equipo.
alter table activity_log drop constraint activity_log_kind_check;
alter table activity_log add constraint activity_log_kind_check
  check (kind in ('venta', 'producto', 'compra', 'stock', 'faltante', 'tablero'));

create or replace function public.board_kind_label(k text) returns text
language sql immutable set search_path = public as $$
  select case k when 'nota' then 'Nota' when 'tarea' then 'Tarea' when 'falta' then 'Falta'
                when 'vuelto' then 'Vuelto' when 'reponer' then 'Reponer' when 'contar' then 'Contar'
                when 'recibir' then 'Recibir pedido' when 'cotizar' then 'Cotización' when 'orden' then 'Orden de compra'
                else k end
$$;

create or replace function public.log_board_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r       board_cards;
  v_label text;
  v_who   text;
begin
  begin
    if tg_op = 'DELETE' then r := old; else r := new; end if;
    -- Las personales no salen; las "falta" ya quedan como faltante (alta, atendido, descartado).
    if r.visibility = 'personal' or r.kind = 'falta' then return null; end if;
    v_label := board_kind_label(r.kind) || ': ' || r.title
               || case when r.amount is not null then ' · ' || activity_money(r.amount) else '' end
               || coalesce(' · ' || nullif(trim(r.person), ''), '');
    v_who := (select nullif(full_name, '') from profiles where id = r.assignee_id);
    if tg_op = 'INSERT' then
      perform log_activity('tablero', 'tarjeta_creada', r.id::text,
        format('Anotó en el tablero: %s%s', v_label, coalesce(' · para ' || v_who, '')),
        jsonb_build_object('kind', r.kind, 'assignee_id', r.assignee_id, 'urgent', r.urgent));
    elsif tg_op = 'DELETE' then
      perform log_activity('tablero', 'tarjeta_eliminada', r.id::text, format('Quitó del tablero: %s', v_label),
        jsonb_build_object('kind', r.kind, 'status', r.status));
    elsif new.status is distinct from old.status and (new.status = 'hecho' or old.status = 'hecho') then
      perform log_activity('tablero', case when new.status = 'hecho' then 'tarjeta_hecha' else 'tarjeta_reabierta' end,
        r.id::text, format('%s: %s', case when new.status = 'hecho' then 'Hecho en el tablero' else 'Reabierto en el tablero' end, v_label),
        jsonb_build_object('kind', r.kind, 'antes', old.status, 'status', new.status));
    end if;
    return null;
  exception when others then
    raise warning 'activity_log (log_board_change): %', sqlerrm;   -- la bitácora nunca bloquea la operación
  end;
  return null;
end $$;
create trigger board_cards_activity after insert or update of status or delete on board_cards
  for each row execute function log_board_change();

-- Funciones de trigger: solo las llama la base, no la API.
revoke execute on function public.board_cards_guard()      from public, anon, authenticated;
revoke execute on function public.board_cards_done()       from public, anon, authenticated;
revoke execute on function public.board_cards_falta()      from public, anon, authenticated;
revoke execute on function public.board_cards_sync_need()  from public, anon, authenticated;
revoke execute on function public.product_needs_to_board() from public, anon, authenticated;
revoke execute on function public.board_cards_on_po()      from public, anon, authenticated;
revoke execute on function public.log_board_change()       from public, anon, authenticated;
