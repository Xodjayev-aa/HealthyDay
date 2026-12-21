-- HealthyDay: sync complete daily progress across signed-in devices.
-- Apply this migration in Supabase SQL Editor before deploying the matching app update.
alter table public.healthyday_state
  add column if not exists meals jsonb not null default '[]'::jsonb,
  add column if not exists actual_bedtime text not null default '',
  add column if not exists prep_minutes integer not null default 45;

-- Keep legacy rows valid and ensure existing nulls cannot break app restores.
update public.healthyday_state
set meals = coalesce(meals, '[]'::jsonb),
    actual_bedtime = coalesce(actual_bedtime, ''),
    prep_minutes = coalesce(prep_minutes, 45)
where meals is null or actual_bedtime is null or prep_minutes is null;
