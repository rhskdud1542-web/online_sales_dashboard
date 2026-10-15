-- HOONJANG ONLINE cloud storage, separate from the legacy prototype tables.
-- Run once in the new Supabase project's SQL Editor.
-- No credentials or customer data belong in this script.
begin;

create table if not exists public.hoonjang_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.hoonjang_uploads (
  id uuid primary key,
  channel_code text not null check (channel_code in ('naver','coupang','ebay','talkstore','toss','selfmall')),
  file_hash text not null,
  status text not null check (status in ('completed','deleted','failed')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.hoonjang_sales_items (
  id uuid primary key,
  upload_id uuid references public.hoonjang_uploads(id),
  channel_code text not null check (channel_code in ('naver','coupang','ebay','talkstore','toss','selfmall')),
  sales_date date not null,
  order_no text,
  source_item_id text,
  product_id text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);

-- Do not make order numbers or product keys unique: multiple source rows are valid.
create index if not exists hoonjang_items_date_idx on public.hoonjang_sales_items(sales_date);
create index if not exists hoonjang_items_channel_date_idx on public.hoonjang_sales_items(channel_code, sales_date);
create index if not exists hoonjang_items_order_idx on public.hoonjang_sales_items(channel_code, order_no);
create index if not exists hoonjang_items_source_idx on public.hoonjang_sales_items(channel_code, source_item_id);
create index if not exists hoonjang_items_product_date_idx on public.hoonjang_sales_items(product_id, sales_date);
create index if not exists hoonjang_items_upload_idx on public.hoonjang_sales_items(upload_id);
create index if not exists hoonjang_uploads_hash_idx on public.hoonjang_uploads(channel_code, file_hash, status);

create table if not exists public.hoonjang_upload_errors (
  id uuid primary key,
  upload_id uuid references public.hoonjang_uploads(id),
  row_number integer not null check (row_number > 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now()
);
create index if not exists hoonjang_errors_upload_idx on public.hoonjang_upload_errors(upload_id, row_number);

create table if not exists public.hoonjang_product_mappings (
  channel_code text not null check (channel_code in ('naver','coupang','ebay','talkstore','toss','selfmall')),
  original_name text not null,
  option_name text not null default '',
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  history jsonb not null default '[]'::jsonb check (jsonb_typeof(history) = 'array'),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  primary key (channel_code, original_name, option_name)
);

-- Historic corrections may refer to removed source rows; retain their audit records.
create table if not exists public.hoonjang_price_corrections (
  item_id uuid primary key,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
create table if not exists public.hoonjang_manual_claims (
  item_id uuid primary key,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
create table if not exists public.hoonjang_confirmed_fees (
  id uuid primary key,
  channel_code text not null check (channel_code in ('naver','coupang','ebay','talkstore','toss','selfmall')),
  period_from date not null,
  period_to date not null check (period_to >= period_from),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
create index if not exists hoonjang_fees_period_idx on public.hoonjang_confirmed_fees(channel_code, period_from, period_to);

create table if not exists public.hoonjang_storage_revisions (
  collection text primary key check (collection in ('sales','product_mappings','price_corrections','manual_claims','confirmed_fees')),
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);
insert into public.hoonjang_storage_revisions(collection)
values ('sales'), ('product_mappings'), ('price_corrections'), ('manual_claims'), ('confirmed_fees')
on conflict (collection) do nothing;

-- All application data is server-only. A signed-in account alone is not enough.
-- The Next.js server must verify the administrator before using its secret key.
do $security$
declare table_name text;
begin
  foreach table_name in array array[
    'hoonjang_admins', 'hoonjang_uploads', 'hoonjang_sales_items',
    'hoonjang_upload_errors', 'hoonjang_product_mappings',
    'hoonjang_price_corrections', 'hoonjang_manual_claims',
    'hoonjang_confirmed_fees', 'hoonjang_storage_revisions'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on table public.%I from public, anon, authenticated', table_name);
    execute format('grant select, insert, update, delete on table public.%I to service_role', table_name);
  end loop;
end;
$security$;

commit;

-- Expected: nine rows, all rls_enabled=true and anon_select=false.
select c.relname as table_name, c.relrowsecurity as rls_enabled,
  has_table_privilege('anon', c.oid, 'select') as anon_select
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
  and c.relname in ('hoonjang_admins','hoonjang_uploads','hoonjang_sales_items',
    'hoonjang_upload_errors','hoonjang_product_mappings','hoonjang_price_corrections',
    'hoonjang_manual_claims','hoonjang_confirmed_fees','hoonjang_storage_revisions')
order by c.relname;
