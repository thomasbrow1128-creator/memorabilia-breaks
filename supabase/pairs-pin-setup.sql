-- Run before deploying the PIN-enabled function. No PIN is stored in SQL.
begin;
create table if not exists public.pairs_pin_rate (id boolean primary key default true check(id), window_start timestamptz not null, attempts integer not null);
alter table public.pairs_pin_rate enable row level security;
revoke all on public.pairs_pin_rate from public, anon, authenticated;
grant select, insert, update on public.pairs_pin_rate to service_role;
create or replace function public.pairs_pin_attempt() returns boolean language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  insert into public.pairs_pin_rate as r(id,window_start,attempts) values(true,now(),1)
  on conflict(id) do update set
    attempts=case when r.window_start <= now()-interval '24 hours' then 1 else least(r.attempts+1,6) end,
    window_start=case when r.window_start <= now()-interval '24 hours' then now() else r.window_start end
  returning attempts into n;
  return n<=5;
end;
$$;
revoke all on function public.pairs_pin_attempt() from public, anon, authenticated;
grant execute on function public.pairs_pin_attempt() to service_role;
commit;
