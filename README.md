# TalaRide

Offline-first car-care PWA for a single owner in the Philippines. Log services, odometer readings, parts and shops on your phone with no signal; everything is stored on the device first, syncs to Supabase when you are back online, and drives a maintenance schedule with daily push/email reminders.

## Stack

Next.js 16 (App Router, static client pages) · React 19 · Tailwind 4 · Dexie (IndexedDB) · Supabase (Postgres, Auth email OTP, Storage) · hand-written service worker (`public/sw.js`) · Web Push + Resend · Vercel (hosting + cron) · Vitest · Playwright.

## Local setup

1. `source ~/.nvm/nvm.sh && nvm use` (Node 24, from `.nvmrc`), then `npm install`.
2. `npx supabase start`. Ports in `supabase/config.toml` are moved to `553xx` (API `55321`, DB `55322`) because another project on this machine uses the default `543xx`. Revert them if you do not have that clash.
3. `cp .env.example .env.local` and fill it. `npx supabase status -o env` gives `API_URL` (`NEXT_PUBLIC_SUPABASE_URL`), `ANON_KEY` and `SERVICE_ROLE_KEY`. Local mail (Mailpit) is at `MAILPIT_URL` in the same output.
4. `npm run dev`, then open http://localhost:3000. Local sign-in emails land in Mailpit.

## Tests

- `npm test`: unit tests (Vitest).
- `npm run test:int`: integration tests against local Supabase (must be running).
- `npx playwright test`: browser e2e. It builds and serves the app on port 3100 and needs local Supabase. `e2e/offline-sync.spec.ts` logs a service offline, reloads, syncs, and checks the schedule. It creates and deletes a throwaway user per run.

## VAPID keys (push)

`npx web-push generate-vapid-keys`. Public key goes in `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, private in `VAPID_PRIVATE_KEY`; `VAPID_SUBJECT` is `mailto:you@yourdomain`.

## Google Cloud (nearby shops)

Create a project, enable **Places API (New)** and **Maps Embed API**, then make two keys:

- Server key (`GOOGLE_PLACES_API_KEY`): restrict to Places API (New) only, and set a daily quota cap on that API.
- Embed key (`NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY`): restrict to Maps Embed API and to your app's HTTP referrer (`https://your-app.vercel.app/*`). It is public by design, so the referrer restriction is what protects it.

## Resend (email fallback)

Add and verify a sender domain in Resend (DNS records), create an API key (`RESEND_API_KEY`), and set `REMINDER_FROM_EMAIL` to an address on that domain, e.g. `TalaRide <reminders@yourdomain>`.

## Supabase production

1. Create a project at supabase.com.
2. `npx supabase link --project-ref <ref>`, then `npx supabase db push` to apply `supabase/migrations`.
3. Auth > Email Templates: the app asks for a 6-digit code, so put `{{ .Token }}` in the **Magic Link** and **Confirm signup** templates (for example "Your TalaRide code: {{ .Token }}"). The default templates only send a link.
4. Auth > URL Configuration: set the Site URL to your Vercel URL, and add `<your Vercel URL>/sign-in` under Redirect URLs (Google and Apple sign-in return there).
4a. Optional, Google sign-in: in Google Cloud, create an OAuth client (type "Web application") with the redirect URI Supabase shows under Authentication → Sign In / Providers → Google, then paste its Client ID and secret there and turn Google on. Until it is on, the app's Google button says the option isn't set up.
4b. Optional, Apple sign-in: needs a paid Apple Developer account. Create a Services ID and key as Supabase's Apple provider page describes, then turn Apple on. Same fallback message until then.
4c. Passwords are optional: a user signs in with an email code once, then sets a password in Settings. "Forgot password" means signing in with a code and setting a new one.
5. **After you sign in the first time, turn OFF Authentication → Sign In / Providers → Allow new users to sign up in Supabase.** The app lets anyone request a sign-in code (that is how the owner creates the account once); leaving sign-up open lets strangers create accounts and fill your database and Storage. Migration `0005_storage_limits.sql` also caps receipt uploads to images of 10 MB or less.

## Vercel deploy

**Release order: run `npx supabase db push` first, then deploy the client.** The new client syncs `pre_trip_checks`, which the old `apply_change` rejects (migration `0006` adds it). The client tolerates a lag (a rejected row is parked, a missing table is skipped on pull), but those changes will not sync until the migration is applied.

**Google Cloud:** set a daily quota cap for the Places API (including Place Photos) under APIs & Services > Quotas, because `/api/places` and the photo proxy bill per request.

Import the repo, then set these environment variables (Production). Server-only ones must never use the `NEXT_PUBLIC_` prefix:

| Variable | Scope |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | public |
| `NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY` | public (referrer-restricted) |
| `NEXT_PUBLIC_APP_URL` | public |
| `SUPABASE_SERVICE_ROLE_KEY` | server-only |
| `VAPID_PRIVATE_KEY` | server-only |
| `VAPID_SUBJECT` | server-only |
| `RESEND_API_KEY` | server-only |
| `REMINDER_FROM_EMAIL` | server-only |
| `GOOGLE_PLACES_API_KEY` | server-only |
| `CRON_SECRET` | server-only |

`CRON_SECRET` is any long random string (`openssl rand -hex 32`). Vercel sends it as `Authorization: Bearer` to the cron route, which rejects anything else.

`vercel.json` schedules `/api/cron/send-reminders` at `0 0 * * *`: 00:00 UTC, which is 08:00 in Manila. The Hobby plan allows one cron run per day, which is all this needs. After deploying, confirm it under Project > Settings > Cron Jobs and use "Run" once to check delivery.

## iPhone notifications

Needs iOS 16.4 or later. Open the site in Safari, Share > **Add to Home Screen**, open it from the home screen icon, then allow notifications from Settings in the app. Push does not work from a normal Safari tab.

## Known limitations

- Most pages have no browser e2e yet; only sign-in/shell and the offline log-and-sync path are covered end to end.
- The Nearby map embeds a generic Google Maps search, not pins for the exact results listed.
- Reminders are batched once a day (08:00 Manila), not real time.
- "Use without an account" keeps records only in that browser (no sync, reminders, push or nearby search). Signing in later moves them into the account and uploads them.
- Local sign-in emails carry the 6-digit code (`supabase/templates/otp.html`); read them in Mailpit at http://127.0.0.1:55324. Open the app at http://127.0.0.1:3000, the address local Supabase redirects to.
