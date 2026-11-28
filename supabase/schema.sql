CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE OR REPLACE FUNCTION get_ist_date()
RETURNS DATE
LANGUAGE SQL
STABLE
AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date; $$;

CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone_number TEXT UNIQUE,
  pin_hash TEXT,
  google_id TEXT UNIQUE,
  face_descriptor JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_no INTEGER NOT NULL,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  station_code TEXT NOT NULL,
  queue_date DATE NOT NULL DEFAULT get_ist_date(),
  checkin_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'RESERVED'
    CHECK (status IN ('RESERVED', 'CONFIRMED', 'EXPIRED', 'SERVED')),
  selfie_taken_at_checkin BOOLEAN NOT NULL DEFAULT FALSE,
  confirmed_at TIMESTAMPTZ,
  CONSTRAINT unique_user_station_day UNIQUE (user_id, station_code, queue_date),
  CONSTRAINT unique_token_no_station_day UNIQUE (station_code, queue_date, token_no)
);

CREATE INDEX IF NOT EXISTS idx_tokens_station_date
  ON public.tokens (station_code, queue_date, token_no);

CREATE TABLE IF NOT EXISTS public.queue_sessions (
  station_code TEXT NOT NULL,
  queue_date DATE NOT NULL DEFAULT get_ist_date(),
  confirm_window_open BOOLEAN NOT NULL DEFAULT FALSE,
  window_opened_at TIMESTAMPTZ,
  PRIMARY KEY (station_code, queue_date)
);

CREATE OR REPLACE FUNCTION public.issue_tatkal_token(
  p_user_id UUID,
  p_station_code TEXT
)
RETURNS public.tokens
LANGUAGE plpgsql
SECURITY DEFINER
AS $$ DECLARE v_station TEXT := UPPER(TRIM(p_station_code)); v_today DATE := get_ist_date(); v_existing public.tokens; v_next_no INTEGER; v_created public.tokens; BEGIN PERFORM pg_advisory_xact_lock(hashtext(v_station \vert{}\vert{} '_' \vert{}\vert{} v_today::text));    SELECT * INTO v_existing FROM public.tokens WHERE user_id = p_user_id AND station_code = v_station AND queue_date = v_today;    IF FOUND THEN RETURN v_existing; END IF;    INSERT INTO public.queue_sessions (station_code, queue_date, confirm_window_open) VALUES (v_station, v_today, FALSE) ON CONFLICT (station_code, queue_date) DO NOTHING;    SELECT COALESCE(MAX(token_no), 0) + 1 INTO v_next_no FROM public.tokens WHERE station_code = v_station AND queue_date = v_today;    INSERT INTO public.tokens ( token_no, user_id, station_code, queue_date, checkin_time, status, selfie_taken_at_checkin ) VALUES ( v_next_no, p_user_id, v_station, v_today, now(), 'RESERVED', TRUE ) RETURNING * INTO v_created;    RETURN v_created; END; $$;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read tokens"
  ON public.tokens FOR SELECT
  USING (true);

CREATE POLICY "Public read queue_sessions"
  ON public.queue_sessions FOR SELECT
  USING (true);

ALTER PUBLICATION supabase_realtime ADD TABLE public.tokens;
ALTER PUBLICATION supabase_realtime ADD TABLE public.queue_sessions;
