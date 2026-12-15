-- GREENERY: accounts, plants and photos.
-- Run once in your Supabase project: SQL Editor > New query > paste all of this > Run.
-- It is safe to run again; it never deletes existing data.

-- One row per person. Passwords are not here: Supabase Auth keeps them, hashed.
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null check (octet_length(data::text) < 300000),
  updated_at timestamptz not null default now()
);

create table if not exists public.plants (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  data       jsonb not null check (octet_length(data::text) < 1000000),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.uploads (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  data       jsonb not null check (octet_length(data::text) < 1000000),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- The server stamps every change, so devices can tell what is new.
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists touch on public.profiles;
create trigger touch before insert or update on public.profiles for each row execute function public.touch_updated_at();
drop trigger if exists touch on public.plants;
create trigger touch before insert or update on public.plants for each row execute function public.touch_updated_at();
drop trigger if exists touch on public.uploads;
create trigger touch before insert or update on public.uploads for each row execute function public.touch_updated_at();

-- Privacy: people can only ever read or change their own rows.
alter table public.profiles enable row level security;
alter table public.plants   enable row level security;
alter table public.uploads  enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "own plants" on public.plants;
create policy "own plants" on public.plants for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own uploads" on public.uploads;
create policy "own uploads" on public.uploads for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.profiles, public.plants, public.uploads from anon;
grant select, insert, update, delete on public.profiles, public.plants, public.uploads to authenticated;

-- "Delete account" removes the signed-in person and, through the links above, all their data.
create or replace function public.delete_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
