# Outage Intelligence

A public, read only board that shows what technology vendors report about their own services: outages, degraded service, scheduled maintenance and the CISA Known Exploited Vulnerabilities catalog, all in one place. It was built for managed service providers and is shared as open source by [The KAB Group](https://www.getkab.com). See it running at [outages.getkab.com](https://outages.getkab.com).

Everything shown comes from each vendor's own official status page or feed. The board never tests services itself and never adds its own judgment about severity or cause.

## What you need

1. A [Supabase](https://supabase.com) project. It holds the data and runs the collector. The free plan is enough to start.
2. A [Vercel](https://vercel.com) account to host the website. The free plan is enough to start.
3. Node.js 22 or later, for running it on your own computer. The Supabase CLI is optional.

## Setup

### 1. Copy the code

Fork this repository, or use it as a template, then clone your copy.

### 2. Create the database

Create a new Supabase project. Open its SQL Editor and run this once, with your own project address:

```sql
select vault.create_secret('https://YOUR-REF.supabase.co', 'project_url', 'Base address used by the scheduled collector calls');
```

The scheduled jobs read the collector's address from that secret, so no project address is written into the code.

Then, still in the SQL Editor, run each file in `supabase/migrations` in filename order, and finally `supabase/seed.sql`, which loads the starting vendor list. If you use the Supabase CLI and know it well, pushing the migrations with it gives the same result.

The migrations create a random collector secret inside the database vault. It never leaves the database and you never need to see it.

### 3. Deploy the collector

With the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started), from the repository folder:

```
supabase login
supabase functions deploy collect --remote=YOUR-REF --no-verify-jwt --use-api
supabase secrets set --remote=YOUR-REF COLLECTOR_CONTACT_URL=https://your-site.example.com
```

Without the CLI, create an edge function named `collect` in the Supabase dashboard, paste in `supabase/functions/collect/index.ts`, and turn off "Verify JWT" for it.

JWT verification is off because the function checks its own shared secret on every call. The contact address is optional: it tells vendors who is reading their status feeds.

The database scheduler calls the collector every 5 minutes. Within 15 minutes the `collector_runs` table should show successful runs and the board will fill in.

### 4. Deploy the website

Import your repository into Vercel as a Next.js project and add the variables listed in `.env.example`:

| Variable | Required | What it is |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Your Supabase project address |
| `NEXT_PUBLIC_SUPABASE_KEY` | Yes | Your Supabase publishable key. Never the secret or service role key. |
| `NEXT_PUBLIC_SITE_NAME` | No | Name in the top bar and browser tab. Defaults to Outage Intelligence. |
| `NEXT_PUBLIC_SITE_URL` | No | Public address of your board, used for the sitemap and link previews |
| `NEXT_PUBLIC_ORG_NAME` | No | Your organization's name, shown in the footer and About page |
| `NEXT_PUBLIC_TERMS_URL` | No | Link to your terms of use. Hidden when empty. |
| `NEXT_PUBLIC_PRIVACY_URL` | No | Link to your privacy notice. Hidden when empty. |

Deploy. The pages read the database while they build, so finish steps 2 and 3 first.

### 5. Choose your vendors

The vendor list lives in two tables. `vendors` holds the name, category and priority. `vendor_sources` holds the official status page and the feed the collector reads. Add, change or disable rows there; the collector picks up changes on its next run. The supported feed types are Atlassian Statuspage (`statuspage_v2`), RSS, Atom, and a few vendor specific JSON formats handled in `parseCustom` in the collector.

Only add addresses that the vendor itself publishes. The collector refuses redirects to other hosts and anything that is not https.

## Running it locally

```
cp .env.example .env.local    # then fill in your Supabase values
npm install
npm run dev
```

`npm run check` runs the type check and lint. The same checks run on every push through GitHub Actions.

## How it works

1. A collector runs inside Supabase as the edge function `collect`. The database scheduler calls it every 5 minutes, and it checks each source at that source's own interval (5 or 15 minutes).
2. It reads only the addresses stored in `vendor_sources`, which is the approved source registry.
3. Each result is written through the database function `ingest_source`, which updates source health, vendor status, components, incidents and incident updates in one transaction.
4. The website reads the database through row level security with the publishable key. It never contacts a vendor and holds no privileged credential.

## Data rules

1. Official vendor sources only.
2. A vendor with no public source is shown as "No public source" and is never counted as operational.
3. A source that stops succeeding is shown as stale with its last known status.
4. The health figure counts only vendors with live data.

## Security model

1. The publishable key can read only the columns the board shows, through column level grants, and holds no write privilege on any table. New tables start with no public access, so every new table needs an explicit `grant select (...)` in its migration.
2. The collector writes only through `security definer` database functions that only the service role may run, and authenticates its scheduled calls with a secret kept in the database vault.
3. The collector follows redirects only to https addresses on the source's own host, stops reading any response over 6 MB, and stores only plain https links.
4. The site sends a Content Security Policy that limits scripts, styles, fonts and data requests to the site itself and forbids framing.

Never put the service role key or the collector secret in the website, in Vercel, or in this repository.

## Data retention

1. Collector run history: 30 days.
2. Resolved incidents and their updates: 90 days.
3. Finished maintenance windows: 2 days after they end.
4. Vendor components missing from the vendor's status page: deleted after 7 days.
5. Feed incidents missing from a working feed for 24 hours are marked resolved.
6. Health snapshots: 30 days.

## Repository layout

1. `app`, `components`, `lib`: the Next.js website. Branding settings are in `lib/site.ts`.
2. `supabase/functions/collect/index.ts`: the collector.
3. `supabase/migrations`: the database schema, functions and scheduled jobs, applied in filename order.
4. `supabase/seed.sql`: the starting vendor and source list.

## Support

This project is shared as is, without support or warranty, under the MIT License in `LICENSE`. Vendor names belong to their owners, and listing a vendor implies no relationship with them. Issues and suggestions are welcome, but responses are not guaranteed.
