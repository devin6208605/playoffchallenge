-- Playoff Challenge — initial schema
-- Times are timestamptz (UTC). Points are numeric(9,2).

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  is_admin      boolean NOT NULL DEFAULT false,
  disabled      boolean NOT NULL DEFAULT false,
  time_zone_pref text NOT NULL DEFAULT 'local' CHECK (time_zone_pref IN ('local','eastern')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower ON users (lower(email));

CREATE TABLE sessions (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE password_resets (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

CREATE TABLE scoring_configs (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  config      jsonb NOT NULL,
  is_system   boolean NOT NULL DEFAULT false,
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE seasons (
  id            serial PRIMARY KEY,
  slug          text NOT NULL UNIQUE,
  year          int  NOT NULL,           -- NFL season year (2026 = 2026–27 postseason)
  name          text NOT NULL,
  is_demo       boolean NOT NULL DEFAULT false,
  is_active     boolean NOT NULL DEFAULT false,  -- the default season shown to users
  provider      text NOT NULL CHECK (provider IN ('espn','demo','manual')),
  sim_now       timestamptz,             -- demo only: simulated clock
  scoring_config_id int NOT NULL REFERENCES scoring_configs(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (is_demo OR sim_now IS NULL)
);
CREATE UNIQUE INDEX one_active_real_season ON seasons ((true)) WHERE is_active AND NOT is_demo;

CREATE TABLE rounds (
  id           serial PRIMARY KEY,
  season_id    int NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  number       int NOT NULL CHECK (number BETWEEN 1 AND 4),
  name         text NOT NULL,
  short_name   text NOT NULL,
  starts_on    date,
  ends_on      date,
  bye_lock_at  timestamptz,      -- round 1 only: lock time for bye-team players
  UNIQUE (season_id, number)
);

CREATE TABLE teams (
  id            serial PRIMARY KEY,
  season_id     int NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  external_id   text NOT NULL,
  abbr          text NOT NULL,
  location      text NOT NULL,
  name          text NOT NULL,
  conference    text NOT NULL CHECK (conference IN ('AFC','NFC')),
  seed          int CHECK (seed BETWEEN 1 AND 7),
  color         text NOT NULL DEFAULT '1f2937',
  alt_color     text NOT NULL DEFAULT '9ca3af',
  logo_url      text,
  UNIQUE (season_id, external_id),
  UNIQUE (season_id, abbr)
);

CREATE TABLE players (
  id            serial PRIMARY KEY,
  external_id   text NOT NULL UNIQUE,   -- provider id; DEF units use 'DEF:<team external id>'
  full_name     text NOT NULL,
  first_name    text,
  last_name     text,
  position      text NOT NULL CHECK (position IN ('QB','RB','WR','TE','K','DEF')),
  headshot_url  text,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX players_name ON players (lower(full_name));

-- Season roster: which players belong to which playoff team this season
CREATE TABLE season_players (
  season_id     int NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  player_id     int NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  team_id       int NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  position      text NOT NULL CHECK (position IN ('QB','RB','WR','TE','K','DEF')),
  jersey        text,
  injury_status text,           -- NULL | Questionable | Doubtful | Out | IR
  depth_rank    int,            -- lower = more prominent (used for default sort)
  -- regular-season PPR summary (computed with the season's default scoring)
  reg_games     int NOT NULL DEFAULT 0,
  reg_points    numeric(9,2) NOT NULL DEFAULT 0,
  reg_stats     jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (season_id, player_id)
);
CREATE INDEX season_players_team ON season_players(team_id);

CREATE TABLE games (
  id            serial PRIMARY KEY,
  season_id     int NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  round_id      int NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  external_id   text NOT NULL,
  home_team_id  int NOT NULL REFERENCES teams(id),
  away_team_id  int NOT NULL REFERENCES teams(id),
  neutral_site  boolean NOT NULL DEFAULT false,
  kickoff_at    timestamptz,                     -- NULL = TBD
  status        text NOT NULL DEFAULT 'scheduled'
                CHECK (status IN ('scheduled','in_progress','final','postponed','canceled')),
  home_score    int,
  away_score    int,
  period        int,
  clock         text,
  status_detail text,
  final_at      timestamptz,                     -- first time we saw it final
  last_synced_at timestamptz,
  UNIQUE (season_id, external_id),
  CHECK (home_team_id <> away_team_id)
);
CREATE INDEX games_round ON games(round_id);
CREATE INDEX games_kickoff ON games(season_id, kickoff_at);

-- Raw offensive / kicking statistics. One row per player per game (upserted).
CREATE TABLE player_game_stats (
  game_id        int NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_id      int NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  team_id        int NOT NULL REFERENCES teams(id),
  pass_att int NOT NULL DEFAULT 0, pass_cmp int NOT NULL DEFAULT 0,
  pass_yds int NOT NULL DEFAULT 0, pass_td int NOT NULL DEFAULT 0, pass_int int NOT NULL DEFAULT 0,
  rush_att int NOT NULL DEFAULT 0, rush_yds int NOT NULL DEFAULT 0, rush_td int NOT NULL DEFAULT 0,
  targets  int NOT NULL DEFAULT 0, rec int NOT NULL DEFAULT 0,
  rec_yds  int NOT NULL DEFAULT 0, rec_td int NOT NULL DEFAULT 0,
  two_pt_pass int NOT NULL DEFAULT 0, two_pt_rush int NOT NULL DEFAULT 0, two_pt_rec int NOT NULL DEFAULT 0,
  fumbles int NOT NULL DEFAULT 0, fumbles_lost int NOT NULL DEFAULT 0,
  ret_td  int NOT NULL DEFAULT 0,
  xp_made int NOT NULL DEFAULT 0, xp_att int NOT NULL DEFAULT 0,
  fg_made_0_39 int NOT NULL DEFAULT 0, fg_made_40_49 int NOT NULL DEFAULT 0, fg_made_50_plus int NOT NULL DEFAULT 0,
  fg_att int NOT NULL DEFAULT 0,
  manual_override boolean NOT NULL DEFAULT false,
  source        text NOT NULL DEFAULT 'provider',
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, player_id)
);
CREATE INDEX pgs_player ON player_game_stats(player_id);

-- Raw team defense / special teams statistics. One row per team per game.
CREATE TABLE defense_game_stats (
  game_id        int NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_id        int NOT NULL REFERENCES teams(id),
  sacks          numeric(4,1) NOT NULL DEFAULT 0,
  interceptions  int NOT NULL DEFAULT 0,
  fumble_recoveries int NOT NULL DEFAULT 0,
  def_td         int NOT NULL DEFAULT 0,
  st_td          int NOT NULL DEFAULT 0,
  safeties       int NOT NULL DEFAULT 0,
  blocked_kicks  int NOT NULL DEFAULT 0,
  points_allowed_total int NOT NULL DEFAULT 0,   -- opponent's full score
  points_allowed_nondef int NOT NULL DEFAULT 0,  -- opponent points scored by its own D/ST (excluded by default)
  manual_override boolean NOT NULL DEFAULT false,
  source        text NOT NULL DEFAULT 'provider',
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, team_id)
);

-- Regular-season box-score lines per player per week (source for PPR season totals)
CREATE TABLE regular_season_stats (
  season_id   int NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  player_id   int NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  week        int NOT NULL,
  game_external_id text NOT NULL,
  stats       jsonb NOT NULL,
  PRIMARY KEY (season_id, player_id, week)
);

-- Derived cache: base fantasy points per player per round per scoring config.
CREATE TABLE player_round_scores (
  scoring_config_id int NOT NULL REFERENCES scoring_configs(id) ON DELETE CASCADE,
  round_id      int NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  player_id     int NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  game_id       int REFERENCES games(id) ON DELETE CASCADE,
  base_points   numeric(9,2) NOT NULL,
  breakdown     jsonb NOT NULL DEFAULT '[]'::jsonb,
  computed_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scoring_config_id, round_id, player_id)
);

CREATE TABLE entries (
  id          serial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season_id   int NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, season_id)
);
CREATE INDEX entries_season ON entries(season_id);

-- Marks that round lineup was initialised (carried over) for an entry
CREATE TABLE entry_rounds (
  entry_id    int NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  round_id    int NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  carried_over_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entry_id, round_id)
);

CREATE TABLE lineup_selections (
  id            serial PRIMARY KEY,
  entry_id      int NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  season_id     int NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  round_id      int NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  slot          text NOT NULL CHECK (slot IN ('QB','RB1','RB2','WR1','WR2','TE','K','DEF')),
  player_id     int NOT NULL REFERENCES players(id),
  consecutive_rounds int NOT NULL CHECK (consecutive_rounds BETWEEN 1 AND 4),
  multiplier    int NOT NULL CHECK (multiplier BETWEEN 1 AND 4),
  selected_at   timestamptz NOT NULL DEFAULT now(),
  source        text NOT NULL DEFAULT 'user' CHECK (source IN ('user','carryover','admin')),
  locked_at     timestamptz,       -- set once the player's game kicks off
  UNIQUE (entry_id, round_id, slot),
  UNIQUE (entry_id, round_id, player_id)
);
CREATE INDEX lineup_round_player ON lineup_selections(round_id, player_id);

-- Append-only history of lineup edits (for support / disputes)
CREATE TABLE lineup_events (
  id          bigserial PRIMARY KEY,
  entry_id    int NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  round_id    int NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  slot        text NOT NULL,
  action      text NOT NULL CHECK (action IN ('add','remove','carryover','admin')),
  player_id   int REFERENCES players(id),
  actor_user_id uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lineup_events_entry ON lineup_events(entry_id, round_id);

CREATE TABLE leagues (
  id            serial PRIMARY KEY,
  season_id     int NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  name          text NOT NULL,
  description   text,
  commissioner_id uuid NOT NULL REFERENCES users(id),
  invite_code   text NOT NULL UNIQUE,
  scoring_config_id int NOT NULL REFERENCES scoring_configs(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE league_members (
  league_id   int NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  entry_id    int NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  joined_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (league_id, entry_id)
);
CREATE INDEX league_members_entry ON league_members(entry_id);

CREATE TABLE sync_runs (
  id          bigserial PRIMARY KEY,
  season_id   int REFERENCES seasons(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  status      text NOT NULL CHECK (status IN ('running','ok','error','skipped')),
  trigger     text NOT NULL DEFAULT 'cron',
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  message     text,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX sync_runs_season ON sync_runs(season_id, started_at DESC);

CREATE TABLE sync_state (
  season_id   int NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  key         text NOT NULL,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (season_id, key)
);

-- Demo / replay script consumed by the DemoProvider
CREATE TABLE demo_scripts (
  season_id   int PRIMARY KEY REFERENCES seasons(id) ON DELETE CASCADE,
  payload     jsonb NOT NULL
);

CREATE TABLE admin_audit (
  id          bigserial PRIMARY KEY,
  admin_user_id uuid REFERENCES users(id),
  action      text NOT NULL,
  target      text,
  reason      text,
  before      jsonb,
  after       jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Locked selections are immutable unless an admin override is active
-- in the current transaction (SET LOCAL app.admin_override = 'on').
CREATE FUNCTION protect_locked_selection() RETURNS trigger AS $$
BEGIN
  IF OLD.locked_at IS NOT NULL
     AND coalesce(current_setting('app.admin_override', true), 'off') <> 'on' THEN
    -- allow the lock timestamp itself to be re-asserted and score-neutral no-ops
    IF TG_OP = 'UPDATE' AND NEW.player_id = OLD.player_id AND NEW.slot = OLD.slot
       AND NEW.multiplier = OLD.multiplier AND NEW.consecutive_rounds = OLD.consecutive_rounds THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'selection % is locked', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER lineup_selections_lock_guard
  BEFORE UPDATE OR DELETE ON lineup_selections
  FOR EACH ROW EXECUTE FUNCTION protect_locked_selection();
