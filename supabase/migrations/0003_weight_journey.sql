-- IronMate: weight journey. Each person has their own goals, food log and daily numbers.
-- Both people in the family can read them. Only the owner can change them.
-- Already applied to the live project. Kept here so you can rebuild the database from zero.

-- ---------------------------------------------------------------- tables

create table if not exists public.wl_profiles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  family_id  uuid not null references public.families (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb, -- goal weight, daily calorie target, reminder times
  updated_at timestamptz not null default now()
);
create index if not exists wl_profiles_family on public.wl_profiles (family_id);

-- One row per person per day: weight, steps, sleep, calories burned and so on.
-- data.manual lists the numbers the person typed by hand. The health app never replaces those.
create table if not exists public.wl_stats (
  user_id    uuid not null references auth.users (id) on delete cascade,
  family_id  uuid not null references public.families (id) on delete cascade,
  day        date not null,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
create index if not exists wl_stats_family on public.wl_stats (family_id, day);

create table if not exists public.wl_food (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  family_id  uuid not null references public.families (id) on delete cascade,
  day        date not null,
  slot       text not null default 'other' check (slot in ('breakfast', 'mid', 'lunch', 'snack', 'dinner', 'other')),
  name       text not null check (char_length(name) between 1 and 60),
  qty        text check (char_length(qty) <= 40),
  kcal       integer not null check (kcal between 0 and 5000),
  protein    numeric(5, 1) check (protein is null or (protein >= 0 and protein <= 300)),
  created_at timestamptz not null default now()
);
create index if not exists wl_food_family on public.wl_food (family_id, day);

-- The private key of a person's phone shortcut. Only a hash of the key is stored.
create table if not exists public.wl_sync (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  family_id  uuid not null references public.families (id) on delete cascade,
  key_hash   text not null unique,
  created_at timestamptz not null default now(),
  last_at    timestamptz,
  last_note  text,
  last_raw   text -- start of the last message from the phone, to help fix a shortcut that sends odd data
);

-- Single records from Android Health Connect. The phone sends only new or changed records,
-- so they are kept here by id and the day totals are worked out from them.
create table if not exists public.wl_health_records (
  user_id uuid not null references auth.users (id) on delete cascade,
  rec_id  text not null,
  kind    text not null,
  day     date not null,
  at      timestamptz,
  val     numeric not null,
  primary key (user_id, rec_id)
);
create index if not exists wl_health_records_day on public.wl_health_records (user_id, day);

drop trigger if exists wl_profiles_touch on public.wl_profiles;
create trigger wl_profiles_touch before update on public.wl_profiles for each row execute function public.ij_touch();

-- ---------------------------------------------------------------- helpers

-- Shared by the two functions below. p_by_hand = true: the person typed the numbers.
create or replace function public.wl_merge_stats(p_user uuid, p_family uuid, p_day date, p_patch jsonb, p_by_hand boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur jsonb;
  man jsonb;
  k   text;
  v   jsonb;
begin
  insert into public.wl_stats (user_id, family_id, day) values (p_user, p_family, p_day)
  on conflict (user_id, day) do nothing;
  select data into cur from public.wl_stats where user_id = p_user and day = p_day for update;
  man := coalesce(cur -> 'manual', '[]'::jsonb);
  for k, v in select key, value from jsonb_each(coalesce(p_patch, '{}'::jsonb)) loop
    if k not in ('weight', 'steps', 'sleepMin', 'activeKcal', 'exerciseMin', 'distanceKm', 'restingHr') then continue; end if;
    if p_by_hand then
      if jsonb_typeof(v) = 'null' then
        cur := cur - k;
        man := man - k;
      elsif jsonb_typeof(v) = 'number' then
        cur := jsonb_set(cur, array[k], v);
        if not (man ? k) then man := man || to_jsonb(k); end if;
      end if;
    elsif jsonb_typeof(v) = 'number' and not (man ? k) then
      cur := jsonb_set(cur, array[k], v);
    end if;
  end loop;
  if jsonb_array_length(man) > 0 then cur := jsonb_set(cur, '{manual}', man); else cur := cur - 'manual'; end if;
  update public.wl_stats set data = cur, updated_at = now() where user_id = p_user and day = p_day;
  return cur;
end $$;

-- The app calls this when a person types numbers. null removes a number.
create or replace function public.wl_save_stats(p_day date, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  fid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select family_id into fid from public.family_members where user_id = auth.uid();
  if fid is null then raise exception 'not in a family'; end if;
  if p_day is null or p_day > current_date + 1 or p_day < current_date - 400 then raise exception 'day out of range'; end if;
  return public.wl_merge_stats(auth.uid(), fid, p_day, p_patch, true);
end $$;

-- The health-sync function calls this with numbers from the phone.
create or replace function public.wl_ingest_stats(p_user uuid, p_day date, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  fid uuid;
begin
  select family_id into fid from public.family_members where user_id = p_user;
  if fid is null then return null; end if;
  if p_day is null or p_day > current_date + 1 or p_day < current_date - 60 then return null; end if;
  return public.wl_merge_stats(p_user, fid, p_day, p_patch, false);
end $$;

-- Makes a new private key for the phone shortcut and returns it once. An older key stops working.
create or replace function public.wl_sync_create() returns text
language plpgsql security definer set search_path = public as $$
declare
  fid uuid;
  k   text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select family_id into fid from public.family_members where user_id = auth.uid();
  if fid is null then raise exception 'not in a family'; end if;
  k := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.wl_sync (user_id, family_id, key_hash)
  values (auth.uid(), fid, encode(sha256(convert_to(k, 'UTF8')), 'hex'))
  on conflict (user_id) do update
    set key_hash = excluded.key_hash, family_id = excluded.family_id, created_at = now(), last_at = null, last_note = null, last_raw = null;
  return k;
end $$;

create or replace function public.wl_sync_remove() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.wl_sync where user_id = auth.uid();
  delete from public.wl_health_records where user_id = auth.uid();
  return true;
end $$;

revoke all on function public.wl_merge_stats(uuid, uuid, date, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.wl_ingest_stats(uuid, date, jsonb) from public, anon, authenticated;
revoke all on function public.wl_save_stats(date, jsonb) from public, anon;
revoke all on function public.wl_sync_create() from public, anon;
revoke all on function public.wl_sync_remove() from public, anon;
grant execute on function public.wl_save_stats(date, jsonb) to authenticated;
grant execute on function public.wl_sync_create() to authenticated;
grant execute on function public.wl_sync_remove() to authenticated;
grant execute on function public.wl_ingest_stats(uuid, date, jsonb) to service_role;

-- ---------------------------------------------------------------- row level security

alter table public.wl_profiles       enable row level security;
alter table public.wl_stats          enable row level security;
alter table public.wl_food           enable row level security;
alter table public.wl_sync           enable row level security;
alter table public.wl_health_records enable row level security; -- no policies: the health-sync function only

revoke all on public.wl_profiles, public.wl_stats, public.wl_food, public.wl_sync, public.wl_health_records from anon, authenticated;
grant all on public.wl_profiles, public.wl_stats, public.wl_food, public.wl_sync, public.wl_health_records to service_role;

grant select, insert, update on public.wl_profiles to authenticated;
grant select on public.wl_stats to authenticated; -- changes go through wl_save_stats
grant select, insert, delete on public.wl_food to authenticated;
grant select (user_id, created_at, last_at, last_note) on public.wl_sync to authenticated; -- never the key hash

drop policy if exists wl_profiles_read on public.wl_profiles;
create policy wl_profiles_read on public.wl_profiles for select to authenticated
  using (family_id = public.ij_family_id());
drop policy if exists wl_profiles_insert on public.wl_profiles;
create policy wl_profiles_insert on public.wl_profiles for insert to authenticated
  with check (user_id = auth.uid() and family_id = public.ij_family_id());
drop policy if exists wl_profiles_update on public.wl_profiles;
create policy wl_profiles_update on public.wl_profiles for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and family_id = public.ij_family_id());

drop policy if exists wl_stats_read on public.wl_stats;
create policy wl_stats_read on public.wl_stats for select to authenticated
  using (family_id = public.ij_family_id());

drop policy if exists wl_food_read on public.wl_food;
create policy wl_food_read on public.wl_food for select to authenticated
  using (family_id = public.ij_family_id());
drop policy if exists wl_food_insert on public.wl_food;
create policy wl_food_insert on public.wl_food for insert to authenticated
  with check (user_id = auth.uid() and family_id = public.ij_family_id());
drop policy if exists wl_food_delete on public.wl_food;
create policy wl_food_delete on public.wl_food for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists wl_sync_own on public.wl_sync;
create policy wl_sync_own on public.wl_sync for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------- live updates

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['wl_profiles', 'wl_stats', 'wl_food', 'family_members'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
