-- Run against a fresh Supabase project. Browser identities are Supabase Auth
-- anonymous users. Public writes to ratings and match rows are never allowed.
create table if not exists public.guests (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (char_length(username) between 1 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.player_ratings (
  guest_id uuid not null references public.guests(id) on delete cascade,
  category text not null check (category in ('developer','ai','multiplayer')),
  rating integer not null default 1200 check (rating between 100 and 4000),
  games integer not null default 0 check (games >= 0),
  wins integer not null default 0 check (wins >= 0),
  losses integer not null default 0 check (losses >= 0),
  draws integer not null default 0 check (draws >= 0),
  updated_at timestamptz not null default now(),
  primary key (guest_id,category),
  check (games=wins+losses+draws)
);

create table if not exists public.matches (
  id uuid primary key,
  category text not null check (category in ('developer','ai','multiplayer')),
  white_guest uuid references public.guests(id),
  black_guest uuid references public.guests(id),
  result text not null check (result in ('white','black','draw')),
  pgn text not null,
  san_moves text[] not null,
  white_rating_delta integer not null default 0,
  black_rating_delta integer not null default 0,
  created_at timestamptz not null default now(),
  check (white_guest is null or black_guest is null or white_guest<>black_guest)
);

-- Preserve historic match rows; old results naturally have a zero recorded delta.
alter table public.matches add column if not exists white_rating_delta integer not null default 0;
alter table public.matches add column if not exists black_rating_delta integer not null default 0;
create index if not exists player_ratings_leaderboard_idx on public.player_ratings(category,rating desc,games desc);

create table if not exists public.engine_usage (
  guest_id uuid not null references auth.users(id) on delete cascade,
  usage_day date not null default (now() at time zone 'utc')::date,
  calls integer not null default 0 check (calls between 0 and 120),
  primary key (guest_id,usage_day)
);

-- A signed engine reply may only be issued once for each ply in one guest's match.
-- This prevents requesting several replies for one position and choosing a branch.
create table if not exists public.engine_move_claims (
  guest_id uuid not null references auth.users(id) on delete cascade,
  match_id uuid not null,
  ply integer not null check (ply between 0 and 399),
  created_at timestamptz not null default now(),
  primary key (guest_id,match_id,ply)
);

create table if not exists public.match_sessions (
  match_id uuid primary key,
  guest_id uuid not null references auth.users(id) on delete cascade,
  black_guest uuid references auth.users(id) on delete cascade,
  category text not null default 'ai' check (category in ('developer','ai','multiplayer')),
  time_limit integer not null default 600 check (time_limit between 300 and 900),
  created_at timestamptz not null default now()
);

-- Non-destructive upgrade for projects that already ran the original schema.
alter table public.match_sessions add column if not exists black_guest uuid references auth.users(id) on delete cascade;
alter table public.match_sessions add column if not exists category text not null default 'ai' check (category in ('developer','ai','multiplayer'));
alter table public.match_sessions add column if not exists time_limit integer not null default 600 check (time_limit between 300 and 900);

create table if not exists public.match_session_usage (
  guest_id uuid not null references auth.users(id) on delete cascade,
  usage_day date not null,
  sessions integer not null default 0 check (sessions between 0 and 40),
  primary key (guest_id,usage_day)
);

alter table public.guests enable row level security;
alter table public.player_ratings enable row level security;
alter table public.matches enable row level security;
alter table public.engine_usage enable row level security;
alter table public.engine_move_claims enable row level security;
alter table public.match_sessions enable row level security;
alter table public.match_session_usage enable row level security;
revoke all on public.player_ratings,public.matches,public.engine_usage,public.engine_move_claims,public.match_sessions,public.match_session_usage from anon,authenticated;

drop policy if exists "guest reads own profile" on public.guests;
create policy "guest reads own profile" on public.guests for select to authenticated using ((select auth.uid())=id);
drop policy if exists "guest inserts own profile" on public.guests;
create policy "guest inserts own profile" on public.guests for insert to authenticated with check ((select auth.uid())=id);
drop policy if exists "guest updates own profile" on public.guests;
create policy "guest updates own profile" on public.guests for update to authenticated using ((select auth.uid())=id) with check ((select auth.uid())=id);
grant select,insert,update on public.guests to authenticated;

create or replace function public.get_leaderboard(p_category text)
returns table(username text,rating integer,games integer,wins integer,losses integer,draws integer,category text)
language sql stable security definer set search_path=public
as $$
  select g.username,r.rating,r.games,r.wins,r.losses,r.draws,r.category
  from player_ratings r join guests g on g.id=r.guest_id
  where r.category=p_category and p_category in ('developer','ai','multiplayer')
  order by r.rating desc,r.games desc,g.username asc limit 100;
$$;
revoke all on function public.get_leaderboard(text) from public;
grant execute on function public.get_leaderboard(text) to anon,authenticated;

create or replace function public.get_guest_stats(p_guest_id uuid)
returns table(category text,rating integer,games integer,wins integer,losses integer,draws integer)
language sql stable security definer set search_path=public
as $$
  select r.category,r.rating,r.games,r.wins,r.losses,r.draws
  from player_ratings r where r.guest_id=p_guest_id and p_guest_id=(select auth.uid());
$$;
revoke all on function public.get_guest_stats(uuid) from public;
grant execute on function public.get_guest_stats(uuid) to authenticated;

create or replace function public.get_guest_history(p_guest_id uuid)
returns table(match_id uuid,category text,result text,pgn text,opponent text,created_at timestamptz)
language sql stable security definer set search_path=public
as $$
  select m.id,m.category,m.result,m.pgn,
    case when m.category='developer' then 'CAWTUR Developer'
      when m.category='ai' then 'CAWTUR Engine'
      when m.white_guest=p_guest_id then coalesce(black.username,'Guest')
      else coalesce(white.username,'Guest') end,
    m.created_at
  from matches m left join guests white on white.id=m.white_guest
  left join guests black on black.id=m.black_guest
  where (m.white_guest=p_guest_id or m.black_guest=p_guest_id) and p_guest_id=(select auth.uid())
  order by m.created_at desc limit 100;
$$;
revoke all on function public.get_guest_history(uuid) from public;
grant execute on function public.get_guest_history(uuid) to authenticated;

-- Reserve every server-scored match ID for exactly one authenticated guest.
create or replace function public.reserve_match_session(p_match_id uuid)
returns boolean language plpgsql security definer set search_path=public
as $$
declare n integer; reserved boolean; today date := (now() at time zone 'utc')::date;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if p_match_id is null then raise exception 'invalid match ID'; end if;
  delete from match_sessions where created_at<now()-interval '2 days';
  insert into match_session_usage(guest_id,usage_day,sessions) values(auth.uid(),today,1)
    on conflict(guest_id,usage_day) do update set sessions=match_session_usage.sessions+1
    where match_session_usage.sessions<40 returning sessions into n;
  if n is null then return false; end if;
  insert into match_sessions(match_id,guest_id) values(p_match_id,auth.uid())
    on conflict do nothing returning true into reserved;
  if reserved is null then
    update match_session_usage set sessions=sessions-1 where guest_id=auth.uid() and usage_day=today;
    return false;
  end if;
  return true;
end;
$$;
revoke all on function public.reserve_match_session(uuid) from public,anon;
grant execute on function public.reserve_match_session(uuid) to authenticated;

create or replace function public.reserve_ranked_match_session(p_match_id uuid,p_category text,p_time_limit integer default 600)
returns boolean language plpgsql security definer set search_path=public
as $$
declare n integer; reserved boolean; today date := (now() at time zone 'utc')::date;
begin
  if auth.uid() is null or p_match_id is null or p_category not in ('ai','developer') or p_time_limit<>600 then raise exception 'invalid ranked match'; end if;
  delete from match_sessions where created_at<now()-interval '2 days';
  insert into match_session_usage(guest_id,usage_day,sessions) values(auth.uid(),today,1)
    on conflict(guest_id,usage_day) do update set sessions=match_session_usage.sessions+1 where match_session_usage.sessions<40 returning sessions into n;
  if n is null then return false; end if;
  insert into match_sessions(match_id,guest_id,category,time_limit) values(p_match_id,auth.uid(),p_category,p_time_limit)
    on conflict do nothing returning true into reserved;
  if reserved is null then update match_session_usage set sessions=sessions-1 where guest_id=auth.uid() and usage_day=today; return false; end if;
  return true;
end;
$$;
revoke all on function public.reserve_ranked_match_session(uuid,text,integer) from public,anon;
grant execute on function public.reserve_ranked_match_session(uuid,text,integer) to authenticated;

create or replace function public.reserve_local_match_session(p_match_id uuid,p_black_guest uuid,p_time_limit integer)
returns boolean language plpgsql security definer set search_path=public
as $$
declare n integer; reserved boolean; today date := (now() at time zone 'utc')::date;
begin
  if auth.uid() is null or p_match_id is null or p_black_guest is null or auth.uid()=p_black_guest then raise exception 'invalid local match identities'; end if;
  if p_time_limit not in (300,600,900) then raise exception 'invalid time control'; end if;
  if not exists(select 1 from guests where id=p_black_guest) then raise exception 'second guest profile missing'; end if;
  delete from match_sessions where created_at<now()-interval '2 days';
  insert into match_session_usage(guest_id,usage_day,sessions) values(auth.uid(),today,1)
    on conflict(guest_id,usage_day) do update set sessions=match_session_usage.sessions+1 where match_session_usage.sessions<40 returning sessions into n;
  if n is null then return false; end if;
  insert into match_sessions(match_id,guest_id,black_guest,category,time_limit) values(p_match_id,auth.uid(),p_black_guest,'multiplayer',p_time_limit)
    on conflict do nothing returning true into reserved;
  if reserved is null then update match_session_usage set sessions=sessions-1 where guest_id=auth.uid() and usage_day=today; return false; end if;
  return true;
end;
$$;
revoke all on function public.reserve_local_match_session(uuid,uuid,integer) from public,anon;
grant execute on function public.reserve_local_match_session(uuid,uuid,integer) to authenticated;

create or replace function public.reserve_local_move(p_match_id uuid,p_ply integer)
returns boolean language plpgsql security definer set search_path=public
as $$
declare s match_sessions%rowtype; claimed boolean; n integer;
begin
  if auth.uid() is null or p_ply not between 0 and 399 then raise exception 'invalid local move'; end if;
  select * into s from match_sessions where match_id=p_match_id and category='multiplayer';
  if not found or auth.uid()<>(case when p_ply%2=0 then s.guest_id else s.black_guest end) then raise exception 'wrong local player turn'; end if;
  delete from engine_move_claims where created_at<now()-interval '2 days';
  insert into engine_usage(guest_id,usage_day,calls) values(auth.uid(),(now() at time zone 'utc')::date,1)
    on conflict(guest_id,usage_day) do update set calls=engine_usage.calls+1 where engine_usage.calls<120 returning calls into n;
  if n is null then return false; end if;
  insert into engine_move_claims(guest_id,match_id,ply) values(auth.uid(),p_match_id,p_ply) on conflict do nothing returning true into claimed;
  if claimed is null then update engine_usage set calls=calls-1 where guest_id=auth.uid() and usage_day=(now() at time zone 'utc')::date; return false; end if;
  return true;
end;
$$;
revoke all on function public.reserve_local_move(uuid,integer) from public,anon;
grant execute on function public.reserve_local_move(uuid,integer) to authenticated;

-- Vercel's signed Stockfish endpoint calls this through the user's JWT.
-- 120 engine requests/day limits anonymous resource abuse.
create or replace function public.reserve_engine_call(p_match_id uuid,p_ply integer)
returns boolean language plpgsql security definer set search_path=public
as $$
declare n integer; claimed boolean;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if p_match_id is null or p_ply not between 0 and 399 then raise exception 'invalid engine position'; end if;
  if not exists(select 1 from match_sessions where match_id=p_match_id and guest_id=auth.uid()) then raise exception 'unreserved match'; end if;
  delete from engine_move_claims where created_at<now()-interval '2 days';
  insert into engine_usage(guest_id,usage_day,calls) values(auth.uid(),(now() at time zone 'utc')::date,1)
  on conflict(guest_id,usage_day) do update set calls=engine_usage.calls+1
    where engine_usage.calls<120 returning calls into n;
  if n is null then return false; end if;
  insert into engine_move_claims(guest_id,match_id,ply) values(auth.uid(),p_match_id,p_ply)
    on conflict do nothing returning true into claimed;
  if claimed is null then
    update engine_usage set calls=calls-1 where guest_id=auth.uid() and usage_day=(now() at time zone 'utc')::date;
    return false;
  end if;
  return true;
end;
$$;
revoke all on function public.reserve_engine_call(uuid,integer) from public,anon;
grant execute on function public.reserve_engine_call(uuid,integer) to authenticated;

-- Private transactional writer. Only submit-match (service role) can execute it.
drop function if exists public.apply_match_result(uuid,text,uuid,uuid,text,text,text[],integer);
drop function if exists public.apply_match_result(uuid,text,uuid,uuid,text,text,text[],integer,integer);
create or replace function public.apply_match_result(
  p_match_id uuid,p_category text,p_white_guest uuid,p_black_guest uuid,
  p_result text,p_pgn text,p_san_moves text[],p_bot_rating integer,p_engine_moves integer,p_time_limit integer default 600
) returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  inserted_id uuid; white_rating integer; black_rating integer;
  white_score numeric; black_score numeric; white_expected numeric;
  black_expected numeric; white_delta integer; black_delta integer;
begin
  if p_category not in ('developer','ai','multiplayer') or p_result not in ('white','black','draw') then raise exception 'invalid match'; end if;
  if p_category='multiplayer' then
    if p_white_guest is null or p_black_guest is null or p_white_guest=p_black_guest or p_time_limit not in (300,600,900) then raise exception 'invalid multiplayer participants'; end if;
  elsif (p_white_guest is null)=(p_black_guest is null) then raise exception 'AI/Developer match must have exactly one guest'; end if;
  if exists(select 1 from matches where id=p_match_id) then return jsonb_build_object('duplicate',true); end if;
  if p_category='multiplayer' then
    if not exists(select 1 from match_sessions where match_id=p_match_id and category='multiplayer' and guest_id=p_white_guest and black_guest=p_black_guest and time_limit=p_time_limit) then raise exception 'local match session mismatch'; end if;
    if p_engine_moves is null or p_engine_moves<>cardinality(p_san_moves) or (select count(*) from engine_move_claims where match_id=p_match_id and guest_id in (p_white_guest,p_black_guest))<>p_engine_moves then raise exception 'local move claims do not match'; end if;
  else
    if not exists(select 1 from match_sessions where match_id=p_match_id and guest_id=coalesce(p_white_guest,p_black_guest) and category=p_category) then raise exception 'match ID is not owned by the guest'; end if;
    if p_engine_moves is null or p_engine_moves<1 or (select count(*) from engine_move_claims where match_id=p_match_id and guest_id=coalesce(p_white_guest,p_black_guest))<>p_engine_moves then raise exception 'engine move claim count does not match'; end if;
  end if;
  insert into matches(id,category,white_guest,black_guest,result,pgn,san_moves)
    values(p_match_id,p_category,p_white_guest,p_black_guest,p_result,p_pgn,p_san_moves)
    on conflict(id) do nothing returning id into inserted_id;
  if inserted_id is null then return jsonb_build_object('duplicate',true); end if;
  if p_white_guest is not null then
    insert into player_ratings(guest_id,category) values(p_white_guest,p_category) on conflict do nothing;
  end if;
  if p_black_guest is not null then
    insert into player_ratings(guest_id,category) values(p_black_guest,p_category) on conflict do nothing;
  end if;
  -- Acquire both rating row locks in a stable order to avoid deadlocks in repeat pairings.
  perform 1 from player_ratings where category=p_category and guest_id in (p_white_guest,p_black_guest) order by guest_id for update;
  if p_white_guest is not null then select rating into white_rating from player_ratings where guest_id=p_white_guest and category=p_category; end if;
  if p_black_guest is not null then select rating into black_rating from player_ratings where guest_id=p_black_guest and category=p_category; end if;
  white_score:=case p_result when 'white' then 1 when 'draw' then 0.5 else 0 end;
  black_score:=1-white_score;
  if p_white_guest is not null then
    white_expected:=1/(1+power(10::numeric,((coalesce(black_rating,p_bot_rating,1200)-white_rating)::numeric/400)));
    white_delta:=round(24*(white_score-white_expected));
    white_delta:=greatest(100,least(4000,white_rating+white_delta))-white_rating;
    update player_ratings set rating=greatest(100,least(4000,rating+white_delta)),games=games+1,
      wins=wins+(case when white_score=1 then 1 else 0 end),losses=losses+(case when white_score=0 then 1 else 0 end),
      draws=draws+(case when white_score=0.5 then 1 else 0 end),updated_at=now()
      where guest_id=p_white_guest and category=p_category;
  end if;
  if p_black_guest is not null then
    black_expected:=1/(1+power(10::numeric,((coalesce(white_rating,p_bot_rating,1200)-black_rating)::numeric/400)));
    black_delta:=round(24*(black_score-black_expected));
    black_delta:=greatest(100,least(4000,black_rating+black_delta))-black_rating;
    update player_ratings set rating=greatest(100,least(4000,rating+black_delta)),games=games+1,
      wins=wins+(case when black_score=1 then 1 else 0 end),losses=losses+(case when black_score=0 then 1 else 0 end),
      draws=draws+(case when black_score=0.5 then 1 else 0 end),updated_at=now()
      where guest_id=p_black_guest and category=p_category;
  end if;
  update matches set white_rating_delta=coalesce(white_delta,0),black_rating_delta=coalesce(black_delta,0) where id=p_match_id;
  delete from engine_move_claims where match_id=p_match_id;
  delete from match_sessions where match_id=p_match_id;
  return jsonb_build_object('duplicate',false,'white_delta',white_delta,'black_delta',black_delta);
end;
$$;
revoke all on function public.apply_match_result(uuid,text,uuid,uuid,text,text,text[],integer,integer,integer) from public,anon,authenticated;
grant execute on function public.apply_match_result(uuid,text,uuid,uuid,text,text,text[],integer,integer,integer) to service_role;
