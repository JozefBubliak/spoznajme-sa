-- Lokálna napodobenina tabuliek Herd Vote (podľa src/integrations/supabase/types.ts).
-- Len na skúšky: nikdy nespúšťaj na produkcii.
drop schema if exists public cascade;
create schema public;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create table public.user_profiles (
  id uuid primary key, email text not null, paid_access boolean default false,
  daily_questions_date date, daily_questions_used int default 0
);

create table public.herd_categories (
  id uuid primary key default gen_random_uuid(), name text not null unique, slug text,
  description text, description_sk text, icon text, group_tag text, source_hint text,
  display_order int not null default 100, sort_order int not null default 100,
  is_active boolean not null default true, lang text not null default 'sk', locale text default 'sk',
  created_at timestamptz not null default now()
);
create table public.herd_questions (
  id uuid primary key default gen_random_uuid(), category text not null default '',
  category_id uuid references public.herd_categories(id),
  question_text text not null, answer_a text not null, answer_b text not null, answer_c text not null, answer_d text not null,
  correct_answer text not null, fun_fact text, difficulty text, locale text default 'sk',
  classic boolean not null default true, junior boolean not null default false, teenager boolean not null default false,
  created_at timestamptz not null default now()
);
create view public.herd_categories_with_counts as
  select c.id, c.name, c.slug, c.is_active, c.display_order, count(q.id)::int as count
  from public.herd_categories c left join public.herd_questions q on q.category_id = c.id group by c.id;

create table public.herd_games (
  id uuid primary key default gen_random_uuid(), code text not null unique, owner_id uuid,
  phase text default 'lobby', status text not null default 'waiting', settings jsonb not null default '{}',
  total_rounds int default 0, active_round_index int default 0, lobby_locked boolean default false,
  prep_seconds int, question_seconds int, scoring_mode text, timer_deadline timestamptz,
  created_at timestamptz not null default now()
);
create table public.herd_players (
  id uuid primary key default gen_random_uuid(),
  game_code text not null references public.herd_games(code) on delete cascade,
  name text not null, score int not null default 0, joined_at timestamptz not null default now()
);
create table public.herd_rounds (
  id uuid primary key default gen_random_uuid(),
  game_code text not null references public.herd_games(code) on delete cascade,
  idx int, category uuid not null, count int not null default 0, settings jsonb not null default '{}',
  status text default 'setup', q_index int default 0, prep_seconds int, question_seconds int,
  scoring_mode text, timer_deadline timestamptz, created_at timestamptz not null default now()
);
create table public.herd_answers (
  id uuid primary key default gen_random_uuid(), game_code text, player_id uuid, round_id uuid,
  q_index int, answer text, answered_at timestamptz, ts timestamptz default now()
);
create table public.herd_events (
  id bigserial primary key, game_code text not null, kind text not null,
  payload jsonb not null default '{}', created_at timestamptz not null default now()
);

-- Testovacie otázky: správna odpoveď je vždy v texte možnosti označená interne v DB, nie v UI.
insert into public.herd_categories (name, slug, icon, group_tag, description_sk, sort_order) values
  ('Skúšobná veda', 'veda', '🔬', 'veda', 'Testovacie otázky z vedy', 10),
  ('Skúšobný šport', 'sport', '⚽', 'sport', 'Testovacie otázky zo športu', 20),
  ('Malá kategória', 'mala', '🐜', 'funny', 'Len 3 otázky', 30),
  ('Prázdna kategória', 'prazdna', '🕳️', 'funny', 'Bez otázok', 40);
insert into public.herd_questions (category, category_id, question_text, answer_a, answer_b, answer_c, answer_d, correct_answer, fun_fact)
select c.name, c.id, c.name || ': otázka číslo ' || i || '?', 'Možnosť A' || i, 'Možnosť B' || i, 'Možnosť C' || i, 'Možnosť D' || i,
  (array['A','B','C','D'])[1 + i % 4], 'Zaujímavosť číslo ' || i
from public.herd_categories c
cross join lateral generate_series(1, case c.slug when 'veda' then 12 when 'sport' then 8 when 'mala' then 3 else 0 end) i;
