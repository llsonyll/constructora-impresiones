-- Registra en la venta un comprobante emitido via la API de facturación electrónica (no SOL manual).
-- p = { sale_id, type, series, number, customer_name?, customer_doc?, api_id?, sunat_estado?, pdf_url? }
-- Idempotente: si ya existe un registro con el mismo api_id, asegura sale_receipts y devuelve ese.
create or replace function public.register_api_receipt(p jsonb) returns documents
language plpgsql security definer set search_path = public as $$
declare
  v_sale    sales;
  v_doc     documents;
  v_type    document_type;
  v_series  text   := upper(trim(coalesce(p->>'series', '')));
  v_number  bigint;
  v_name    text   := nullif(trim(p->>'customer_name'), '');
  v_num     text   := nullif(regexp_replace(coalesce(p->>'customer_doc', ''), '\s', '', 'g'), '');
  v_api_id  text   := nullif(trim(p->>'api_id'), '');
  v_estado  sunat_status;
  v_pdf     text   := nullif(trim(p->>'pdf_url'), '');
begin
  if not public.has_role('admin', 'cajero') then raise exception 'No autorizado' using errcode = '42501'; end if;
  if p->>'type' not in ('boleta', 'factura') then raise exception 'Tipo de comprobante inválido'; end if;
  v_type := (p->>'type')::document_type;
  if coalesce(p->>'number', '') !~ '^[0-9]{1,8}$' or (p->>'number')::bigint = 0 then
    raise exception 'Número inválido';
  end if;
  v_number := (p->>'number')::bigint;
  v_estado := case when p->>'sunat_estado' = 'aceptado' then 'aceptado'::sunat_status else 'pendiente'::sunat_status end;

  select * into v_sale from sales where id = nullif(p->>'sale_id', '')::uuid;
  if not found then raise exception 'La venta no existe o aún no se sincroniza'; end if;
  if not (public.has_role('admin') or v_sale.cashier_id = auth.uid()) then
    raise exception 'Solo puedes registrar comprobantes de tus ventas' using errcode = '42501';
  end if;
  if v_sale.status = 'anulada' then raise exception 'La venta está anulada'; end if;

  -- Idempotencia por api_id: si ya existe el documento, asegura sale_receipts y devuelve.
  if v_api_id is not null then
    select * into v_doc from documents where payload->>'api_id' = v_api_id;
    if found then
      insert into sale_receipts (sale_id, document_id) values (v_sale.id, v_doc.id) on conflict do nothing;
      return v_doc;
    end if;
  end if;

  -- Evitar duplicados via sale_receipts (igual que register_sol_receipt).
  if exists (
    select 1 from sale_receipts sr
    join documents d on d.id = sr.document_id
    where sr.sale_id = v_sale.id and d.type in ('boleta', 'factura') and d.voided_at is null
  ) then
    raise exception 'La venta ya tiene un comprobante registrado';
  end if;

  update sales set
    customer_name = coalesce(customer_name, v_name),
    customer_doc  = coalesce(customer_doc, v_num)
  where id = v_sale.id and (v_name is not null or v_num is not null);

  insert into documents (type, series, number, sale_id, customer_name, customer_doc, total, sunat_status, payload)
  values (
    v_type, v_series, v_number, v_sale.id, v_name, v_num, v_sale.total,
    v_estado,
    jsonb_build_object(
      'source',       'api',
      'api_id',       v_api_id,
      'sunat_estado', p->>'sunat_estado',
      'pdf_url',      v_pdf,
      'caja',         v_sale.caja,
      'sale_number',  v_sale.number,
      'sold_at',      v_sale.sold_at
    )
  )
  returning * into v_doc;

  -- Registrar el vínculo (activa trigger sale_receipts_to_board → cierra la tarjeta del board).
  insert into sale_receipts (sale_id, document_id) values (v_sale.id, v_doc.id);

  return v_doc;
end $$;

revoke execute on function public.register_api_receipt(jsonb) from public, anon;
grant  execute on function public.register_api_receipt(jsonb) to authenticated;
