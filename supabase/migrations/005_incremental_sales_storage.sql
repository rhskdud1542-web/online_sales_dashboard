-- Requires 004. Installs a server-only incremental writer; existing rows are not rewritten.
begin;
create or replace function public.hoonjang_write_storage_delta(expected_revisions jsonb, changes jsonb) returns void
language plpgsql security invoker set search_path = '' set lock_timeout = '3s' as $$
declare
  body jsonb;
  bucket text;
begin
  if jsonb_typeof(changes) is distinct from 'object' or not (changes ? 'sales') then
    raise exception 'Invalid delta request' using errcode='22023';
  end if;
  -- Reuse the established lock order, all-collection CAS and non-sales writes.
  -- Any following failure rolls the whole transaction back, including these writes.
  perform public.hoonjang_write_storage(expected_revisions, changes - 'sales');
  body := changes->'sales';
  foreach bucket in array array['uploads','items','errors'] loop
    if jsonb_typeof(body->bucket->'upsert') is distinct from 'array'
      or jsonb_typeof(body->bucket->'delete') is distinct from 'array' then
      raise exception 'Invalid delta collection' using errcode='22023';
    end if;
  end loop;
  if jsonb_typeof(body->'metadata') is distinct from 'object' then
    raise exception 'Invalid sales metadata' using errcode='22023';
  end if;
  foreach bucket in array array['ads','adUploads','adErrors'] loop
    if jsonb_typeof(body->'metadata'->bucket) is distinct from 'array' then
      raise exception 'Invalid advertising metadata' using errcode='22023';
    end if;
  end loop;

  insert into public.hoonjang_uploads(id,channel_code,file_hash,status,payload)
    select (r->>'id')::uuid,r->>'channelCode',r->>'fileHash',r->>'status',r
    from jsonb_array_elements(body->'uploads'->'upsert') r
    on conflict(id) do update set channel_code=excluded.channel_code,file_hash=excluded.file_hash,status=excluded.status,
      payload=excluded.payload,revision=hoonjang_uploads.revision+1,updated_at=now()
    where hoonjang_uploads.payload is distinct from excluded.payload;
  delete from public.hoonjang_sales_items
    where id in (select value::uuid from jsonb_array_elements_text(body->'items'->'delete'));
  delete from public.hoonjang_upload_errors
    where id in (select value::uuid from jsonb_array_elements_text(body->'errors'->'delete'));
  insert into public.hoonjang_sales_items(id,upload_id,channel_code,sales_date,order_no,source_item_id,product_id,payload)
    select (r->>'id')::uuid,(r->>'uploadId')::uuid,r->>'channelCode',(r->>'orderDate')::date,
      r->>'orderNo',r->>'sourceItemId',r->>'productId',r
    from jsonb_array_elements(body->'items'->'upsert') r
    on conflict(id) do update set upload_id=excluded.upload_id,channel_code=excluded.channel_code,sales_date=excluded.sales_date,
      order_no=excluded.order_no,source_item_id=excluded.source_item_id,product_id=excluded.product_id,payload=excluded.payload,
      revision=hoonjang_sales_items.revision+1,updated_at=now()
    where hoonjang_sales_items.payload is distinct from excluded.payload;
  insert into public.hoonjang_upload_errors(id,upload_id,row_number,payload)
    select (r->>'id')::uuid,(r->>'uploadId')::uuid,(r->>'rowNumber')::integer,r
    from jsonb_array_elements(body->'errors'->'upsert') r
    on conflict(id) do update set upload_id=excluded.upload_id,row_number=excluded.row_number,
      payload=excluded.payload,updated_at=now()
    where hoonjang_upload_errors.payload is distinct from excluded.payload;
  delete from public.hoonjang_uploads
    where id in (select value::uuid from jsonb_array_elements_text(body->'uploads'->'delete'));
  update public.hoonjang_storage_revisions
    set metadata=metadata || (body->'metadata'),revision=revision+1,updated_at=now()
    where collection='sales';
end;
$$;
revoke all on function public.hoonjang_write_storage_delta(jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.hoonjang_write_storage_delta(jsonb,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
select 'incremental_storage_ready' as result;
