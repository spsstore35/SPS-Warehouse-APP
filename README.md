# SPS Warehouse

The internal app of the St. Paul Scouts (SPS) store team. It tracks the warehouse
stock, runs the public store, and manages the team's day-to-day work.

## What it is

One project powers three things:

1. **The warehouse app** (staff only) — stock and variants, photos, bookings,
   approvals, calendar and tasks, budgeting, analytics, and audit history.
   Staff sign in with their own account; what each person can see and do depends
   on their role and team.
2. **The public store** (`/website`) — the customer storefront. It is a separate
   small project (the `SPS-Store` repo) that this app serves at
   `https://sps-warehouse.vercel.app/website` through a rewrite in `vercel.json`.
3. **The public order form** (`/order`) — a simple order page for direct links,
   built into this app. Both public pages send orders through the same
   `public-order` Supabase edge function, so every order lands in the same
   bookings list in the warehouse app.

## How it is used

- Customers browse `/website` or open `/order`, pick items, and send an order.
  Payment is Instapay or cash, confirmed over WhatsApp; pickup is from the church.
- Staff open the app on their phones (it is installable as a PWA), manage stock
  and orders, and send requests to their team admins when something needs approval.
- Team admins review requests in the approval queue and keep an eye on analytics
  and the audit log.

The full plain-words guide to every screen, role and rule lives in
[docs/APP_GUIDE.md](docs/APP_GUIDE.md).

## Setup (for developers)

Needs Node.js 18+ and a Supabase project.

```bash
npm install
cp .env.example .env   # fill in the values (ask the team lead)
npm run dev
```

`npm run build` builds for production, `npm run lint` type-checks.

Environment variables are listed in `.env.example` — the Supabase URL and anon
key for the app, plus VAPID keys for web push. Never commit a real `.env`.

## Project structure

- `src/` — the app itself (React + TypeScript).
  - `src/components/` — screens and UI pieces.
  - `src/services/` — data access and helpers.
- `supabase/functions/` — edge functions (public orders, auth gate, push, admin users).
- `supabase/migrations/` — database changes, applied in order.
- `api/` and `server.ts` — the small dev/push server used by `npm run dev`.
- `docs/` — longer guides (app guide, auth/RLS setup, production rollout).
- `public/` — icons, flags and images shipped as-is.

## Deploy

The app is hosted on Vercel. Pushes to `main` deploy automatically; changes go
through pull requests. The public store has its own repo and deploy
(`sps-store.vercel.app`), proxied under `/website` here.

## House rules

- No secrets in the repo — ever. Keys live in the team's password manager.
- Database changes are migration files in `supabase/migrations/`, never by hand
  in production.
- Public item names stay in English (no Arabic product names).
