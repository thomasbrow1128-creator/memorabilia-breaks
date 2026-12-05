create or replace function public.reset_teams_board(expected_ids uuid[]) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare targets constant text[] := array['Buffalo Bills','Miami Dolphins','New England Patriots','New York Jets','Baltimore Ravens','Cincinnati Bengals','Cleveland Browns','Pittsburgh Steelers','Houston Texans','Indianapolis Colts','Jacksonville Jaguars','Tennessee Titans','Denver Broncos','Kansas City Chiefs','Las Vegas Raiders','Los Angeles Chargers','Dallas Cowboys','New York Giants','Philadelphia Eagles','Washington Commanders','Chicago Bears','Detroit Lions','Green Bay Packers','Minnesota Vikings','Atlanta Falcons','Carolina Panthers','New Orleans Saints','Tampa Bay Buccaneers','Arizona Cardinals','Los Angeles Rams','San Francisco 49ers','Seattle Seahawks']; actual_ids uuid[]; snap jsonb; n integer; stamp timestamptz;
begin
  lock table public.entries in share row exclusive mode;
  select coalesce(array_agg(id order by id),'{}'::uuid[]), coalesce(jsonb_agg(jsonb_build_object('box',target,'name',username) order by target),'[]'::jsonb), count(*) into actual_ids,snap,n from public.entries where target=any(targets);
  if actual_ids is distinct from (select coalesce(array_agg(x order by x),'{}'::uuid[]) from unnest(expected_ids) x) then return jsonb_build_object('ok',false,'error','Board changed. Refresh and confirm reset again.'); end if;
  stamp := clock_timestamp();
  if n>0 then insert into public.board_history(board_id,board_label,people,snapshot,cleared_at) values('teams','Teams',n,snap,stamp); end if;
  insert into public.box_clears(target,cleared_at) select unnest(targets),stamp on conflict(target) do update set cleared_at=excluded.cleared_at;
  delete from public.entries where id=any(actual_ids) and target=any(targets);
  return jsonb_build_object('ok',true,'cleared',n);
end;
$$;
revoke all on function public.reset_teams_board(uuid[]) from public,anon,authenticated;
grant execute on function public.reset_teams_board(uuid[]) to service_role;