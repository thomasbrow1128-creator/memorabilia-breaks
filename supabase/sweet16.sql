
create table public.sweet16_state (
 id integer primary key check(id=1),
 revision bigint not null default 0,
 round_id uuid not null default gen_random_uuid(),
 claims jsonb not null default '{}'::jsonb,
 results jsonb not null default '[]'::jsonb,
 updated_at timestamptz not null default now()
);
alter table public.sweet16_state enable row level security;
revoke all on public.sweet16_state from public, anon, authenticated;
grant select,insert,update on public.sweet16_state to service_role;
insert into public.sweet16_state(id) values(1);
create table public.sweet16_history (
 round_id uuid primary key, claims jsonb not null, results jsonb not null, archived_at timestamptz not null default now()
);
alter table public.sweet16_history enable row level security;
revoke all on public.sweet16_history from public, anon, authenticated;
grant select,insert on public.sweet16_history to service_role;
create function public.sweet16_action(p_action text,p_revision bigint,p_team text default null,p_username text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 s public.sweet16_state%rowtype;
 teams text[]:=array['BUF','MIA','NE','NYJ','BAL','CIN','CLE','PIT','HOU','IND','JAX','TEN','DEN','KC','LV','LAC','DAL','NYG','PHI','WAS','CHI','DET','GB','MIN','ATL','CAR','NO','TB','ARI','LAR','SF','SEA'];
 bought text[]; free text[]; k integer; n integer; r jsonb;
begin
 select * into s from public.sweet16_state where id=1 for update;
 if p_action='read' then return to_jsonb(s); end if;
 if p_revision is distinct from s.revision then raise exception 'Board changed; refresh and retry'; end if;
 if p_action='reset' then
   if s.claims<>'{}'::jsonb then insert into public.sweet16_history(round_id,claims,results) values(s.round_id,s.claims,s.results); end if;
   s.claims:='{}';s.results:='[]';s.round_id:=gen_random_uuid();
 elsif p_action='draw' then
   if jsonb_array_length(s.results)>0 then return to_jsonb(s);end if;
   select array_agg(key order by key) into bought from jsonb_object_keys(s.claims) as key;
   if coalesce(cardinality(bought),0)<>16 then raise exception 'Exactly sixteen paid spots required';end if;
   select array_agg(t order by random()) into free from unnest(teams) t where not(t=any(bought));
   if cardinality(free)<>16 then raise exception 'Invalid team pool';end if;
   r:='[]'::jsonb;
   for k in 1..16 loop
    r:=r||jsonb_build_array(jsonb_build_object('paid',bought[k],'bonus',free[k],'username',s.claims->>bought[k]));
   end loop;
   s.results:=r;
 elsif p_action in ('claim','rename','remove') then
   if jsonb_array_length(s.results)>0 then raise exception 'Draw finalized; reset to start a new round';end if;
   if p_team is null or not(p_team=any(teams)) then raise exception 'Invalid team';end if;
   select count(*) into n from jsonb_object_keys(s.claims);
   if p_action='remove' then
    if not(s.claims ? p_team) then raise exception 'Team not claimed';end if;
    s.claims:=s.claims-p_team;
   else
    if p_username is null or char_length(trim(p_username)) not between 1 and 100 then raise exception 'Invalid username';end if;
    if p_action='claim' and (n>=16 or s.claims ? p_team) then raise exception 'Team unavailable or sixteen spots filled';end if;
    if p_action='rename' and not(s.claims ? p_team) then raise exception 'Team not claimed';end if;
    s.claims:=jsonb_set(s.claims,array[p_team],to_jsonb(trim(p_username)));
   end if;
 else raise exception 'Unsupported action';end if;
 update public.sweet16_state set claims=s.claims,results=s.results,round_id=s.round_id,revision=s.revision+1,updated_at=now() where id=1 returning * into s;
 return to_jsonb(s);
end $$;
revoke all on function public.sweet16_action(text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.sweet16_action(text,bigint,text,text) to service_role;
