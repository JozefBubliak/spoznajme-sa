-- Herd Vote: zabezpečenie a jedinečnosť. Dá sa spustiť opakovane.
-- Aplikácia funguje aj bez tejto migrácie; tá zatvára priamy prístup k databáze
-- verejným kľúčom (správne odpovede!) a bráni zdvojeným odpovediam a menám.
-- Číta a zapisuje len server (service_role), telefóny hráčov databázu priamo nepoužívajú.
-- POZOR na poradie: spusti až po nasadení novej verzie hry. Stará by potom moderátorovi hlásila „Hra nenájdená“.
begin;

do $$
declare t text;
begin
  foreach t in array array[
    'herd_games', 'herd_players', 'herd_rounds', 'herd_answers',
    'herd_questions', 'herd_game_runs', 'herd_question_usage', 'herd_events'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on public.%I from anon, authenticated', t);
      execute format('grant all on public.%I to service_role', t);
    end if;
  end loop;
end $$;

-- Jeden hráč = jedna odpoveď na otázku (nechá sa najstaršia).
delete from public.herd_answers a
using public.herd_answers b
where a.round_id = b.round_id and a.player_id = b.player_id and a.q_index = b.q_index
  and (coalesce(a.answered_at, 'infinity'), a.id) > (coalesce(b.answered_at, 'infinity'), b.id);
create unique index if not exists herd_answers_once_uq
  on public.herd_answers (round_id, player_id, q_index);
create index if not exists herd_answers_game_idx on public.herd_answers (game_code);

-- Jedno meno v hre len raz. Staré duplicity dostanú poradové číslo.
with ranked as (
  select id, row_number() over (partition by game_code, lower(name) order by joined_at, id) as n
  from public.herd_players
)
update public.herd_players p set name = p.name || ' #' || r.n || '-' || left(p.id::text, 4)
from ranked r where r.id = p.id and r.n > 1;
create unique index if not exists herd_players_name_uq
  on public.herd_players (game_code, lower(name));

create index if not exists herd_questions_category_idx on public.herd_questions (category_id);

commit;
