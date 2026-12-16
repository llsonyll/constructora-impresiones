-- Agregar un nivel encima o debajo de otro y mover niveles (↑↓) en un mueble, sin pasar productos a mano.
-- Caso que lo motivó: unos tubos que van encima del estante E8. Como el nivel se cuenta de arriba hacia abajo
-- (N1 = repisa más alta), agregar algo encima corre un número a todos los de abajo (E8-N1 → E8-N2…).
-- Los productos están ligados a la casilla por su id (product_locations.location_id), así que se mueven solos con
-- su nivel: solo cambia el número de nivel y, con él, el código (columna generada). Ojo: las etiquetas pegadas en
-- el mueble cambian; la app muestra qué códigos cambian antes de confirmar.
--
-- El código es único; para renumerar en el mismo lugar (N1→N2 mientras N2 existe) la unicidad se verifica al final
-- de la transacción (deferrable). Sigue siendo inmediata para todo lo demás.
-- SECURITY INVOKER: rigen las políticas RLS de locations (admin y almacén); además se valida el rol para dar un
-- mensaje claro.

alter table locations
  drop constraint if exists locations_code_key,
  add  constraint locations_code_key unique (code) deferrable initially immediate;

-- Versiones previas aplicadas el mismo día (firma con parámetros sueltos).
drop function if exists public.insert_level(text, text, int, text);
drop function if exists public.swap_levels(text, text, int, int);
drop function if exists public.location_code(text, text, int, text);

-- p = { furniture, body?, at, slots?, description? }
--   at    = número que tendrá el nivel nuevo. "Encima de Nk" → at = k; "debajo de Nk" → at = k + 1.
--   slots = 0 → nivel entero (E8-N1); n > 0 → secciones A…(n).
create or replace function public.insert_level(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_f     text := upper(trim(p->>'furniture'));
  v_body  text := nullif(upper(trim(coalesce(p->>'body', ''))), '');
  v_at    int  := (p->>'at')::int;
  v_slots int  := coalesce((p->>'slots')::int, 0);
  v_desc  text := nullif(trim(coalesce(p->>'description', '')), '');
  v_type  furniture_type;
  v_max   int;
  v_moved int;
begin
  if not has_role('admin', 'almacen') then
    raise exception 'No tienes permiso para modificar ubicaciones' using errcode = '42501';
  end if;
  if v_slots < 0 or v_slots > 8 then raise exception 'Secciones por nivel inválidas (0 a 8)'; end if;

  -- Una operación a la vez por mueble (dos equipos tocando el mismo mueble).
  perform pg_advisory_xact_lock(hashtext('locations:' || v_f || ':' || coalesce(v_body, '')));

  select max(level), (array_agg(furniture_type))[1] into v_max, v_type
    from locations where furniture = v_f and body is not distinct from v_body;
  if v_max is null then raise exception 'No existe el mueble %', v_f || coalesce('-' || v_body, ''); end if;
  if v_type in ('colgador', 'deposito') then raise exception 'Un % tiene un solo nivel', v_type; end if;
  if v_at is null or v_at < 1 or v_at > v_max + 1 then
    raise exception 'Posición % fuera de rango (1 a %)', v_at, v_max + 1;
  end if;
  if v_max + 1 > 30 then raise exception 'Máximo 30 niveles por mueble'; end if;

  set constraints locations_code_key deferred;

  update locations set level = level + 1
   where furniture = v_f and body is not distinct from v_body and level >= v_at;
  get diagnostics v_moved = row_count;

  if v_slots = 0 then
    insert into locations (furniture, body, level, slot, furniture_type, description)
    values (v_f, v_body, v_at, null, v_type, v_desc);
  else
    insert into locations (furniture, body, level, slot, furniture_type, description)
    select v_f, v_body, v_at, chr(ascii('A') + i), v_type, v_desc from generate_series(0, v_slots - 1) i;
  end if;

  return jsonb_build_object('nivel', v_f || coalesce('-' || v_body, '') || '-N' || v_at, 'renumeradas', v_moved);
end $$;

-- p = { furniture, body?, a, b }: intercambia dos niveles; cada uno se lleva sus secciones y productos.
create or replace function public.swap_levels(p jsonb) returns void
language plpgsql set search_path = public as $$
declare
  v_f    text := upper(trim(p->>'furniture'));
  v_body text := nullif(upper(trim(coalesce(p->>'body', ''))), '');
  v_a    int  := (p->>'a')::int;
  v_b    int  := (p->>'b')::int;
begin
  if not has_role('admin', 'almacen') then
    raise exception 'No tienes permiso para modificar ubicaciones' using errcode = '42501';
  end if;
  if v_a is null or v_b is null or v_a = v_b then return; end if;

  perform pg_advisory_xact_lock(hashtext('locations:' || v_f || ':' || coalesce(v_body, '')));

  if not exists (select 1 from locations where furniture = v_f and body is not distinct from v_body and level = v_a)
     or not exists (select 1 from locations where furniture = v_f and body is not distinct from v_body and level = v_b) then
    raise exception 'Alguno de los niveles no existe';
  end if;

  set constraints locations_code_key deferred;

  update locations set level = case level when v_a then v_b else v_a end
   where furniture = v_f and body is not distinct from v_body and level in (v_a, v_b);
end $$;

revoke execute on function public.insert_level(jsonb) from public, anon;
revoke execute on function public.swap_levels(jsonb)  from public, anon;
grant  execute on function public.insert_level(jsonb) to authenticated;
grant  execute on function public.swap_levels(jsonb)  to authenticated;
