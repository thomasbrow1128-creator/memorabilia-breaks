create table public.buybacks_share_access (
 id integer primary key check (id=1),
 token_hash text check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
 updated_at timestamptz not null default now()
);
alter table public.buybacks_share_access enable row level security;
revoke all on table public.buybacks_share_access from public, anon, authenticated, service_role;
grant select,insert,update on table public.buybacks_share_access to service_role;
insert into public.buybacks_share_access(id) values (1);
