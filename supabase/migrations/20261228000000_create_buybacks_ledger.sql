create table public.buybacks (
 id uuid primary key default gen_random_uuid(),
 item text not null check (char_length(btrim(item)) between 1 and 240),
 amount_cents integer not null check (amount_cents between 1 and 100000000),
 created_at timestamptz not null default now(),
 returned_at timestamptz
);
alter table public.buybacks enable row level security;
revoke all on table public.buybacks from public, anon, authenticated, service_role;
grant select, insert, update on table public.buybacks to service_role;
create index buybacks_created_at_idx on public.buybacks (created_at desc, id desc);
