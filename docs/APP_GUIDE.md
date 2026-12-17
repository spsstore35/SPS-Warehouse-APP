# SPS Warehouse: the complete guide (plain words)

This guide explains what the app is, who can do what, every screen, the public order page, how accounts and logins work, how photo requests and the stock audit work, what can be exported, how the database rules protect everything, and how a change gets from GitHub to the live site.

It contains no passwords, keys or secrets. Those live in Vercel, Supabase and the owner's vault, never in the repo.

Live site: https://sps-warehouse.vercel.app/ (Vercel). Database and logins: Supabase, production project ref `tvlfxyfbyhotqgigurec`.

Note on status: a few rules below are marked **(pending)**. They are written in code and in an SQL file in the repo but are not switched on in the live database yet, because the owner has not said OK to apply that SQL.

---

## 1. What the app is

A web app (also installable on a phone as a home-screen app) for the SPS scout store team. It tracks:

- the **catalog** of products (photos, sizes, colours, prices, how many pieces are in stock),
- **client orders** (bookings) with deposits and payments,
- **purchases / production** of items that are out of stock (vendors, stages, costs),
- **budgeting** (costs, margins, profit),
- **marketing** offers,
- a shared **calendar and team board**, and
- a **public order page** where scouts and parents order without an account.

Technology: React + TypeScript + Tailwind (front end, built by Vite), Supabase (PostgreSQL database, logins, Edge Functions), Vercel (hosting).

---

## 2. People, roles and teams

### Roles (what kind of account you are)

| Role (database) | Name in plain words | Meaning |
|---|---|---|
| `full_admin` | Full admin | Sees every screen and can do everything. Only role that creates accounts, sets passwords for others, and assigns teams. Cannot change their own role or teams. |
| `admin` | Team admin | Admin of one or more teams. Decides requests for that team. |
| `worker` | Staff | A normal member of one or more teams. Sends requests for things they cannot change directly. |
| `leader` | Leader | Sees products and prices only, never quantities. Nothing else. |

A staff member with **no team** only sees the Inventory catalog (and "My Adjustment Requests").

### Teams

There are six teams. A person can be in more than one.

| Team id | Name in the app | What the team does |
|---|---|---|
| `inventory` | Inventory | Owns the catalog and the stock counts. |
| `troops` | Scout Fera2 | Takes client orders. Sub-teams: Ashbal (boys kids), Zahrat (girls kids), Kashafeen (boys teens), Morshedat (girls teens), 3ashera 1, 3ashera 2. |
| `purchases` | Purchases | Vendors, purchase batches, production, receiving goods. |
| `budgeting` | Budgeting | Costs, margins, profit, payments check. Protected by an extra passcode. |
| `marketing` | Marketing | Offers, product photos and descriptions. |
| `calendar` | Calendar | Calendar and board only. |

### Which screens each person sees

| Screen | Who sees it |
|---|---|
| Inventory Catalog | Everyone (leaders see products and prices only) |
| Client Bookings | Full admin, Scout Fera2, Budgeting (Budgeting is read only) |
| Public Booking | Full admin and anyone in a team |
| Calendar & Tasks | Full admin and every team |
| Team Board | Full admin and every team |
| Sourcing & Operations | Full admin, Purchases, Budgeting (Budgeting is read only) |
| Budgeting | Full admin, Budgeting |
| Analytics & Production | Full admin, Budgeting |
| Marketing & Offers | Full admin, Marketing |
| Stock Approvals | Full admin, Inventory |
| Stock Audit Log | Full admin and Inventory admin. A Marketing admin only sees the "product photo requests" part. |
| Add product | Full admin, Inventory |
| Account Approvals | Full admin |
| My Adjustment Requests | Staff with no team |

The screen only decides what to show. The database is what really enforces access (section 9).

---

## 3. Every screen

### Inventory Catalog (home)
Cards for every product with photo, name, price, audience (Men, Women, Kids, Unisex), category, and per-size/colour quantities. Tap a card for the detail window (gallery, size chart, each size and colour with its count). Search and filters on top.

- **Stock numbers:** shown to people who may see stock (see section 7). Leaders never get them.
- **Request Count Adjustment:** a staff member asks for a new count. An Inventory admin approves in Stock Approvals. Inventory admin and full admin can adjust directly.
- **Edit Photos, Colours & Description:** see section 6.
- **Add product:** staff add as "Pending approval"; admins publish at once.
- **Export CSV:** full admin and the Inventory and Marketing teams can download the catalog (name, sizes, colours, prices, counts) as a CSV file.
- **Tiles at the top:** total units in stock, low stock and similar numbers (for people who may see stock).

### Client Bookings (Orders)
Client orders with quotation, items, deposit and payment tracking.

- Who starts or edits an order: full admin and Scout Fera2. Scout Fera2 staff send a request that the Scout Fera2 admin or a full admin approves.
- A user who belongs to a sub-team sees their own sub-team's orders first; changing another sub-team's order goes through a request.
- **Confirming a deposit or payment** (this also takes the pieces out of stock): full admin, Scout Fera2 admin, Budgeting admin. Staff of Scout Fera2 and Budgeting can send a payment-check request.
- After a deposit or payment is confirmed, the order's details, items and deletion are locked for everyone. Only status steps (for example Delivered) by the Scout Fera2 admin or full admin still work.
- If stock is short when a deposit is confirmed, the order takes what exists and remembers the missing pieces ("owed"). The "Needs action" box lists these.
- **Invoice / quotation print**, and **Send on WhatsApp** (opens the client's chat, then shares the PDF; the person taps Send).
- Task sharing: an order task can be shared with one more person.

### Public Booking
The back office of the public order page. Shows items opened for public ordering, incoming public orders (pending until payment is confirmed), counts and totals. Anyone in a team can look. Managing items and marking orders paid needs the Scout Fera2 admin or full admin.

### Calendar & Tasks
Events and tasks for the store, scout seasons (time frames), and tasks created from orders. Each item belongs to a team, several teams, or everyone. People only see items of their own team. A team member adds an event to his own team himself and it shows to the whole team and to the admins at once, with no approval step; a full admin can also put an event on every team. Tasks, edits and deletes still go through a request that the team admin approves. Only the item's team admin, the creator, the assigned person or a full admin can change or delete it. A phone calendar sync is available: each team has its own subscribe link (see "Team calendar on your phone" inside the Calendar page) that a phone calendar app can add once and refresh by itself. A team member sees only his own team's link; a full admin sees every team's link plus one combined feed.

### Team Board
Two tabs: the **board** (Upcoming, In Progress, Done) and **People & Teams** (directory with photos; tap a photo to enlarge it).

### Sourcing & Operations (Purchases)
Vendors, price history, purchase and production batches with their stages (for example supplier, packaging, stock-in), costs, steps, dates, and the "Needs action" box for orders waiting for stock and for low stock.

- Direct edits: Purchases admin and full admin. Purchases staff send a request. Budgeting only looks.
- **Start purchase** button (quantity prefilled with what the orders still need): Purchases admin and full admin.
- **Receiving goods** adds to stock. If orders were waiting for that item, the app first shows a notice ("20 of these 100 go to order #X, stock goes up by 80") and then saves.
- A purchase linked to an order cannot be smaller than what that order still needs.
- Delivery estimate for orders with missing stock, based on earlier batches of the same item.

### Budgeting
Unit costs, margin and pricing suggestions, hardship (subsidy) discounts, expenses, cash and seasonal revenue. Budgeting staff send price/cost/margin requests; the Budgeting admin or full admin approves. Opening this screen needs the **Budgeting passcode** (see section 8).

### Analytics & Production
Sales by period, product and branch demand, and a production aggregator (what to make, by sub-team, date range and status, including shortfalls). Counts only paid or deposit-accepted orders.

### Marketing & Offers
Promos, product discounts and offer campaigns with dates. Marketing admin and full admin manage them.

### Stock Approvals
Queue of staff stock-count requests and new product submissions. Inventory admin or full admin approves or rejects with a note.

### Stock Audit Log
Day-by-day list of every stock change: what changed, from what to what, who did it, when. See section 7.

### Account Approvals
Full admin only. Approve new sign-ups, create accounts directly, set a temporary password for someone, set teams and roles, delete accounts (never your own).

### My Adjustment Requests
Staff see the status of their own count requests.

### Account menu (top-right on a computer, "Account" on a phone)
My profile (photo, username, email, phone, and change password), notification test, and Log out. See section 4.

### Phone layout
On phones a bottom bar replaces the top tabs. The Account button opens the account menu.

### Notifications
Web push alerts (also with the app closed) for new activity, new count requests and new accounts waiting for approval. Each person can turn them on and send a test alert to their own device.

---

## 4. Accounts and login rules

- **Log in with** username, email or phone number, plus password. Email is optional on an account.
- **Sign up** creates a *pending* account. Nothing is visible until the full admin approves it in Account Approvals.
- **Passwords:** at least 8 characters. After the full admin sets a temporary password, the person must choose their own at first login, then is asked to add a phone number (so phone login works).
- **My profile** (account menu) is one window: profile photo (resized in the browser to a small picture), username, email, phone, and the **Change password** block (current password, new password, confirm new password; an eye icon on each field shows or hides what you typed). The current password is checked again before the new one is saved.
- **Phone numbers:** Egypt numbers are 11 digits. A country picker handles other countries.
- **Nobody changes their own role or teams.** Only a full admin does, and not for themselves.
- **Brute-force protection** (login goes through the `auth-gate` function): 5 wrong passwords on one account lock it for the rest of a 15 minute window, 20 wrong tries from one address block that address, a captcha appears after a few failures, and sign-ups are limited per address and per hour. Suspicious attempts are written to a security log table.
- The browser never talks to the password system directly; it goes through `auth-gate`.

---

## 5. The public order page (no login)

A separate page for scouts and parents to order the open items.

- Three steps: **1 Your details** (name, phone with country picker, sub-team such as 3ashera 1 or 3ashera 2, raht name), **2 Choose your items** (photo, price, size and colour, size chart, "Pay 50% now" badge), **3 Review and send** (payment method Cash or Instapay, send).
- It never shows stock, costs or other people's orders. It cannot look up or list orders.
- A new order is **pending**. Nothing is counted until an admin confirms the payment.
- Rate limits per address, per phone and per day, plus an optional captcha.
- Arabic / English toggle. Phone, tablet and desktop layouts (on a computer the order summary stays on the right).
- The link and its preview image (logo) are shared only by the owner. The link is not written in this guide.
- Behind it is the Edge Function `public-order` with two actions: `list` and `submit`.

---

## 6. Product photo requests

- Inventory staff and Marketing staff cannot change a product's photos, colours or description directly. They send a **photo request**.
- Inventory admin, Marketing admin and full admin change photos directly, and approve requests (either team's admin can approve either team's requests).
- Approving applies only photo, description, fabric details and colours. It never touches name, price, status or stock. New colours start at 0 pieces. A removed colour is deleted only if its stock is 0.
- Requests appear in the Team Requests panel and in the Stock Audit Log page for the admins who approve them.

---

## 7. Stock and the Stock Audit

How stock changes (always through checked database functions):

- **Order deposit confirmed:** takes pieces out of stock (full admin, Scout Fera2 admin, Budgeting admin, Inventory admin). If less is available, the rest is remembered as owed.
- **Goods received from a purchase:** adds pieces (Purchases admin, Inventory admin, full admin). Owed pieces are paid first, the rest goes to other waiting orders by earliest deposit, then to free stock.
- **Manual count:** Inventory admin or full admin. Extra pieces go first to waiting orders.
- Delivery or handover does not change stock.
- A count you type is the **physical** count (free + reserved for paid, not yet delivered orders).

**Stock Audit Log:** every change is written with who, when, before and after. Navigate day by day or by calendar, filter by type (direct adjustments, approved requests, catalog additions). Visible to the Inventory admin and full admin.

**Who sees stock numbers (pending).** Today the database lets every staff member and above read the counts, and leaders read a view without counts. The owner decided: full admin and every team member (Inventory, Marketing, Troops, Purchases, Budgeting) may see counts; leaders and staff without a team may not. Only full admin, Inventory, Marketing and Troops may send "Request Count Adjustment"; Purchases and Budgeting only view. This is prepared in `supabase/migrations/20261211_hide_stock_quantities.sql` and is applied only after the owner says OK.

---

## 8. Budgeting passcode

The Budgeting screen asks for a passcode. It is set by the owner as a server setting (`BUDGETING_PASSCODE`) and is never stored in the app. The server checks it: 5 wrong attempts within 60 seconds from one address lock that address for 5 minutes.

---

## 9. The database rules in plain words

The browser only decides what to show. The **database enforces everything** (Row Level Security, "RLS").

- RLS is on for every table. The public key alone can read nothing.
- A signed-in person only reads and writes what their role and team allow.
- Direct changes to a product's quantity: Inventory admin only. Everyone else goes through checked functions (for example `apply_stock_change`) that verify who you are, what kind of change it is, and that it makes sense.
- Guard triggers protect key columns: nobody edits their own role or teams, requests can only be decided by the right admin, a confirmed payment locks the order, a sub-team user cannot change another sub-team's order.
- Leaders cannot read the variants table at all; they read a view without quantities.
- The service key (which bypasses RLS) lives only inside Edge Functions and Vercel/Supabase settings, never in the website code.
- Admin-only actions (create account, set someone's password, delete account) go through the `admin-users` function, which only an active full admin can call.
- The `supabase/migrations` folder holds every change in date order. Each file says in its first lines what it does and how to undo it. Files are applied by hand, one at a time, only after the owner says OK.
- Undo for the big Auth/RLS switch exists (`20261202_auth_rls_v3_ROLLBACK.sql`) but is not to be used without the owner's decision.
- `docs/AUTH_RLS_SETUP.md` and `docs/PRODUCTION_ROLLOUT.md` describe the original rollout steps and test plan.

### Edge Functions (`supabase/functions`)
| Function | What it does |
|---|---|
| `auth-gate` | The only door for login and sign-up, with limits and optional captcha |
| `admin-users` | Create account, set password, delete account (full admin only) |
| `public-order` | The public order page: list open items, submit a pending order |
| `notify-push` | Sends web push notifications |

### Vercel server functions (`api/`)
`budgeting/status`, `budgeting/verify` and `budgeting/claim` for the Budgeting passcode.
`team-calendar` serves the per-team `.ics` feeds and tells a signed-in person which feed links he may use.

---

## 10. From a change to the live site (deploy flow)

1. A change is made on a **branch** in GitHub and opened as a **pull request** (PR). The assistant never merges a PR; the owner does.
2. Before pushing, the code is checked with `tsc` (types) and `vite build`.
3. When the owner **merges** into `main`, **Vercel deploys the front end automatically** (about a minute). Use the package manager lock file `bun.lock`; a committed `package-lock.json` breaks the build.
4. **Database changes** are SQL files in `supabase/migrations`. They are applied to production only after the owner's OK for that specific file, and only to the production project (ref `tvlfxyfbyhotqgigurec`). They are first tested on production inside a rolled-back transaction as each role. Order for rules that hide things: merge and deploy the app first, then apply the SQL.
5. **Edge Functions** are deployed from Supabase (dashboard or CLI). `auth-gate` and `public-order` run with "Verify JWT" off; `admin-users` and `notify-push` with it on.
6. **Settings** (never in the repo): Vercel environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY`, `BUDGETING_PASSCODE`, `SUPABASE_SERVICE_ROLE_KEY` for the team calendar feeds, optional `CALENDAR_FEED_SECRET`) and Supabase secrets (`ALLOWED_ORIGIN`, `TURNSTILE_SECRET_KEY`, push keys).
7. The Supabase plan is Free: no automatic restore. Take a backup before any risky SQL.

---

## 11. Where things are in the code

| Path | What is there |
|---|---|
| `src/App.tsx` | Main app: login state, data loading, all screens and modals |
| `src/components/` | One file per screen or window (for example `BookingsView`, `SourcingOperationsView`, `PublicOrderPage`, `MyContactModal`) |
| `src/utils/security.ts` | Who sees and can do what (screen rules; the database is the real guard) |
| `src/services/supabaseService.ts` | All database calls |
| `src/services/authService.ts` | Login, sign-up through `auth-gate` |
| `supabase/migrations/` | Database changes in date order |
| `supabase/functions/` | Edge Functions |
| `api/budgeting/` | Budgeting passcode server functions |
| `api/team-calendar.js` | Per-team `.ics` calendar feeds (subscribe from a phone) |
| `public/` | Logo, icons, country flags, service worker (`sw.js`), manifest |
| `docs/` | This guide and the rollout notes |
