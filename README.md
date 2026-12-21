# HealthyDay

A calm, mobile-first daily health, sleep, and schedule companion. Built with Next.js App Router and Tailwind CSS, ready to deploy to Vercel.

## Run locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Guest mode works immediately: the demo schedule and your updates are stored in this browser's `localStorage` and stay on this device. No login is required.

## Features

- **Reverse sleep planner:** enter tomorrow's first event and preparation/commute time; bedtime suggestions count back 7.5 and 9 hours (five or six 90-minute cycles) and a caffeine cutoff eight hours before the 7.5-hour bedtime suggestion.
- **Daily timeline & notifications:** add custom classes, meetings, tasks, and personal events. Daily completion resets at the device's local calendar date; recent local daily nutrition/hydration summaries are retained for up to 90 days. On supported HTTPS browsers, enable notifications with the bell button. Scheduled reminders can appear while the website or installed PWA is open; vibration depends on device/browser support. Notifications after the app/browser is fully closed require a configured Web Push backend and are not claimed as available yet.
- **Meal snapshot:** analyze a meal description or photo using Groq Vision, or enter calories and macros manually. AI results are estimates, not medical advice.
- **Calendar export:** downloads a standard `.ics` file containing the day's reminders and display alarms, which can be imported into a calendar/watch ecosystem.
- **Theme toggle:** light and dark themes.
- **Installable PWA:** standalone web app manifest, scalable SVG app icons, and a small offline shell service worker. Use **Install App** in a supported browser; on iPhone/iPad Safari, tap Share → Add to Home Screen.
- **Doctor / Caregiver View:** a wide-screen clinical summary of hydration progress, taken/missed/upcoming pills, daily meal and macro log, and planned-versus-observed bedtime. Export a shareable JSON snapshot or print the report; import a HealthyDay snapshot JSON to review another day. Meal history starts empty and reflects only entries the user adds.
- **Optional Google sign-in & Supabase sync:** stay in Guest Mode by default, or sign in with Google to associate water, reminders, and the first event with your Supabase user ID.

## Groq meal estimates

Create a Groq API key, then add it to `.env.local`:

```dotenv
GROQ_API_KEY=your_key
```

Restart the dev server after changing environment variables. The key is used only by `/api/analyze-meal` and is never sent to the client. If it is missing or the service is unavailable, the app opens the manual estimate form.

## Optional Supabase sync and Google sign-in

Set the Supabase project URL and **anon/public** key in `.env.local`:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_anon_key
```

Create the table below in the Supabase SQL Editor if it does not exist. For an existing table, run the `ALTER TABLE` statement below (do not paste the file path into the SQL Editor). The same statement is also stored in `supabase/migrations/20261220_add_day_key.sql`:

```sql
create table public.healthyday_state (
  id text primary key,
  water_ml integer not null default 0,
  reminders jsonb not null default '[]'::jsonb,
  first_event text not null default '08:00',
  updated_at timestamptz not null default now(),
  meals jsonb not null default '[]'::jsonb,
  actual_bedtime text not null default '',
  prep_minutes integer not null default 45
);
-- If you created the table before Google sign-in was added:
alter table public.healthyday_state add column if not exists first_event text not null default '08:00';
alter table public.healthyday_state add column if not exists day_key text not null default '';
alter table public.healthyday_state add column if not exists meals jsonb not null default '[]'::jsonb;
alter table public.healthyday_state add column if not exists actual_bedtime text not null default '';
alter table public.healthyday_state add column if not exists prep_minutes integer not null default 45;

alter table public.healthyday_state enable row level security;
create policy "Guest can save demo snapshot" on public.healthyday_state
  for all to anon using (id = 'guest') with check (id = 'guest');
create policy "Users manage their own snapshot" on public.healthyday_state
  for all to authenticated using (auth.uid()::text = id) with check (auth.uid()::text = id);
```

Guest Mode remains the default. When Supabase is configured, **Sign in with Google** uses Supabase OAuth (new users are created automatically); the signed-in name/email appears in the header and profile. HealthyDay automatically upserts `water_ml`, `reminders`, `first_event`, `meals`, `actual_bedtime`, and `prep_minutes` to the `healthyday_state` row whose `id` is the authenticated user's ID. For an existing Supabase project, apply `supabase/migrations/20261221_sync_full_daily_state.sql` in the SQL Editor before deploying this update; the migration adds columns without deleting existing data. The manual sync button saves to that account when signed in, or to the shared `guest` row otherwise. The guest row is a public demo convenience, not a private account; do not put sensitive data there. RLS restricts authenticated rows to `auth.uid()`. For Google OAuth, enable the Google provider in Supabase **Authentication → Providers**, configure the Google OAuth credentials, and add both local and deployed app origins to Supabase **Authentication → URL Configuration → Redirect URLs** (the OAuth callback URL shown by Supabase belongs in Google Cloud Console).

## Deploy to Vercel

Import the repository into Vercel and deploy with the default Next.js settings. Add `GROQ_API_KEY` and, optionally, the two Supabase variables to the Vercel project's Environment Variables, then redeploy. No database is required to use the app in Guest Mode.
