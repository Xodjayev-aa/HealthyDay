-- HealthyDay: persist the user's local calendar day alongside daily progress.
-- Run this in the Supabase SQL editor before relying on cloud sync.
alter table public.healthyday_state
  add column if not exists day_key text not null default '';
