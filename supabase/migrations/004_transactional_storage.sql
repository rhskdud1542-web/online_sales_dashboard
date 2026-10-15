-- Run after 002 and 003. Adds server-only, atomic storage operations.
-- Does not import, delete or reclassify existing local sales data.
begin;
alter table public.hoonjang_storage_revisions add column if not exists metadata jsonb not null default '{}'::jsonb;

create or replace function public.hoonjang_read_storage() returns jsonb
language sql stable security invoker set search_path = '' as $$
select jsonb_build_object(
  'revisions', (select jsonb_object_agg(collection, revision) from public.hoonjang_storage_revisions),
  'collections', jsonb_build_object(
    'sales', jsonb_build_object(
      'uploads', coalesce((select jsonb_agg(payload order by payload->>'createdAt' desc, id) from public.hoonjang_uploads), '[]'::jsonb),
      'items', coalesce((select jsonb_agg(payload order by id) from public.hoonjang_sales_items), '[]'::jsonb),
      'errors', coalesce((select jsonb_agg(payload order by id) from public.hoonjang_upload_errors), '[]'::jsonb)
        || coalesce((select metadata->'adErrors' from public.hoonjang_storage_revisions where collection='sales'), '[]'::jsonb),
      'adUploads', coalesce((select metadata->'adUploads' from public.hoonjang_storage_revisions where collection='sales'), '[]'::jsonb),
      'ads', coalesce((select metadata->'ads' from public.hoonjang_storage_revisions where collection='sales'), '[]'::jsonb)),
    'product_mappings', jsonb_build_object(
      'mappings', coalesce((select jsonb_agg(payload order by channel_code, original_name, option_name) from public.hoonjang_product_mappings), '[]'::jsonb),
      'history', coalesce((select metadata->'history' from public.hoonjang_storage_revisions where collection='product_mappings'), '[]'::jsonb)),
    'price_corrections', coalesce((select jsonb_agg(payload order by item_id) from public.hoonjang_price_corrections), '[]'::jsonb),
    'manual_claims', coalesce((select jsonb_agg(payload order by item_id) from public.hoonjang_manual_claims), '[]'::jsonb),
    'confirmed_fees', coalesce((select jsonb_agg(payload order by id) from public.hoonjang_confirmed_fees), '[]'::jsonb)
  ));
$$;

create or replace function public.hoonjang_write_storage(expected_revisions jsonb, changes jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  entry record;
  body jsonb;
  key text;
begin
  if jsonb_typeof(changes) is distinct from 'object' or jsonb_typeof(expected_revisions) is distinct from 'object' then
    raise exception 'Invalid storage request' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_object_keys(changes) k where k not in ('sales','product_mappings','price_corrections','manual_claims','confirmed_fees')) then
    raise exception 'Unknown collection' using errcode='22023';
  end if;
  -- A consistent lock order serializes writers across uploads and adjustment ledgers.
  perform collection from public.hoonjang_storage_revisions order by collection for update;
  for entry in select collection, revision from public.hoonjang_storage_revisions loop
    if not (expected_revisions ? entry.collection) or
      (expected_revisions->>entry.collection)::bigint is distinct from entry.revision then
      raise exception 'Storage changed; reload before saving' using errcode='40001';
    end if;
  end loop;

  if changes ? 'sales' then
    body := changes->'sales';
    if jsonb_typeof(body->'uploads') is distinct from 'array' or jsonb_typeof(body->'items') is distinct from 'array'
      or jsonb_typeof(body->'errors') is distinct from 'array' then
      raise exception 'Invalid sales ledger' using errcode='22023';
    end if;
    insert into public.hoonjang_uploads(id,channel_code,file_hash,status,payload)
      select (r->>'id')::uuid,r->>'channelCode',r->>'fileHash',r->>'status',r from jsonb_array_elements(body->'uploads') r
      on conflict(id) do update set channel_code=excluded.channel_code,file_hash=excluded.file_hash,status=excluded.status,
        payload=excluded.payload,revision=hoonjang_uploads.revision+1,updated_at=now()
      where hoonjang_uploads.payload is distinct from excluded.payload;
    delete from public.hoonjang_sales_items where id not in (select (r->>'id')::uuid from jsonb_array_elements(body->'items') r);
    delete from public.hoonjang_upload_errors where id not in
      (select (r->>'id')::uuid from jsonb_array_elements(body->'errors') r where r->>'channelCode' <> 'ads');
    insert into public.hoonjang_sales_items(id,upload_id,channel_code,sales_date,order_no,source_item_id,product_id,payload)
      select (r->>'id')::uuid,(r->>'uploadId')::uuid,r->>'channelCode',(r->>'orderDate')::date,r->>'orderNo',r->>'sourceItemId',r->>'productId',r
      from jsonb_array_elements(body->'items') r
      on conflict(id) do update set upload_id=excluded.upload_id,channel_code=excluded.channel_code,sales_date=excluded.sales_date,
        order_no=excluded.order_no,source_item_id=excluded.source_item_id,product_id=excluded.product_id,payload=excluded.payload,
        revision=hoonjang_sales_items.revision+1,updated_at=now() where hoonjang_sales_items.payload is distinct from excluded.payload;
    insert into public.hoonjang_upload_errors(id,upload_id,row_number,payload)
      select (r->>'id')::uuid,(r->>'uploadId')::uuid,(r->>'rowNumber')::integer,r
      from jsonb_array_elements(body->'errors') r where r->>'channelCode' <> 'ads'
      on conflict(id) do update set upload_id=excluded.upload_id,row_number=excluded.row_number,payload=excluded.payload,updated_at=now()
      where hoonjang_upload_errors.payload is distinct from excluded.payload;
    delete from public.hoonjang_uploads where id not in (select (r->>'id')::uuid from jsonb_array_elements(body->'uploads') r);
    update public.hoonjang_storage_revisions set metadata=jsonb_build_object(
      'adUploads',coalesce(body->'adUploads','[]'::jsonb),'ads',coalesce(body->'ads','[]'::jsonb),
      'adErrors',coalesce((select jsonb_agg(r) from jsonb_array_elements(body->'errors') r where r->>'channelCode'='ads'),'[]'::jsonb)) where collection='sales';
  end if;

  if changes ? 'product_mappings' then
    body := changes->'product_mappings';
    if jsonb_typeof(body->'mappings') is distinct from 'array' or jsonb_typeof(body->'history') is distinct from 'array' then
      raise exception 'Invalid mapping ledger' using errcode='22023';
    end if;
    delete from public.hoonjang_product_mappings m where not exists
      (select 1 from jsonb_array_elements(body->'mappings') r where m.channel_code=r->>'channelCode' and m.original_name=r->>'originalName' and m.option_name=r->>'optionName');
    insert into public.hoonjang_product_mappings(channel_code,original_name,option_name,payload,history)
      select r->>'channelCode',r->>'originalName',r->>'optionName',r,
        coalesce((select jsonb_agg(h) from jsonb_array_elements(body->'history') h
          where h->>'channelCode'=r->>'channelCode' and h->>'originalName'=r->>'originalName' and h->>'optionName'=r->>'optionName'),'[]'::jsonb)
      from jsonb_array_elements(body->'mappings') r
      on conflict(channel_code,original_name,option_name) do update set payload=excluded.payload,history=excluded.history,
        revision=hoonjang_product_mappings.revision+1,updated_at=now();
    update public.hoonjang_storage_revisions set metadata=jsonb_build_object('history',body->'history') where collection='product_mappings';
  end if;

  if changes ? 'price_corrections' then
    body := changes->'price_corrections';
    if jsonb_typeof(body) is distinct from 'array' then raise exception 'Invalid price ledger' using errcode='22023'; end if;
    delete from public.hoonjang_price_corrections where item_id not in (select (r->>'itemId')::uuid from jsonb_array_elements(body) r);
    insert into public.hoonjang_price_corrections(item_id,payload)
      select (r->>'itemId')::uuid,r from jsonb_array_elements(body) r
      on conflict(item_id) do update set payload=excluded.payload,revision=hoonjang_price_corrections.revision+1,updated_at=now();
  end if;
  if changes ? 'manual_claims' then
    body := changes->'manual_claims';
    if jsonb_typeof(body) is distinct from 'array' then raise exception 'Invalid claim ledger' using errcode='22023'; end if;
    delete from public.hoonjang_manual_claims where item_id not in (select (r->>'itemId')::uuid from jsonb_array_elements(body) r);
    insert into public.hoonjang_manual_claims(item_id,payload)
      select (r->>'itemId')::uuid,r from jsonb_array_elements(body) r
      on conflict(item_id) do update set payload=excluded.payload,revision=hoonjang_manual_claims.revision+1,updated_at=now();
  end if;
  if changes ? 'confirmed_fees' then
    body := changes->'confirmed_fees';
    if jsonb_typeof(body) is distinct from 'array' then raise exception 'Invalid fee ledger' using errcode='22023'; end if;
    delete from public.hoonjang_confirmed_fees where id not in (select (r->>'id')::uuid from jsonb_array_elements(body) r);
    insert into public.hoonjang_confirmed_fees(id,channel_code,period_from,period_to,payload)
      select (r->>'id')::uuid,r->>'channelCode',(r->>'from')::date,(r->>'to')::date,r from jsonb_array_elements(body) r
      on conflict(id) do update set channel_code=excluded.channel_code,period_from=excluded.period_from,period_to=excluded.period_to,
        payload=excluded.payload,revision=hoonjang_confirmed_fees.revision+1,updated_at=now();
  end if;
  for key in select jsonb_object_keys(changes) loop
    update public.hoonjang_storage_revisions set revision=revision+1,updated_at=now() where collection=key;
  end loop;
end;
$$;

revoke all on function public.hoonjang_read_storage() from public, anon, authenticated;
revoke all on function public.hoonjang_write_storage(jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.hoonjang_read_storage() to service_role;
grant execute on function public.hoonjang_write_storage(jsonb,jsonb) to service_role;
commit;

select 'storage_functions_ready' as result;
