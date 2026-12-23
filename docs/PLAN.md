# Joyería Los Polanco: Sales and Inventory Web App

## Context
Joyería Los Polanco, a jewellery shop in Nicaragua, records every sale and every stock change on paper. We want a free (or nearly free) private web app the staff can use on a laptop or a phone, with:
- **Owner/Manager**: full access. Sales dashboard by category and payment type for a chosen day, week, month or year. Inventory dashboard with stock counts per category. Manages categories and employee accounts.
- **Employee**: records a sale only (category, material, optional product name, quantity, grams for gold/silver, price, currency, cash or card).
- Everything is tracked by **category**, never by individual product. Categories have **no preset prices**.
- **Materials (added 2026-12-17):** every sale is **gold, silver or other**. Gold and silver are priced by weight. The owner keeps a **price per gram in C$** for each purity (gold 10K/14K/18K, silver 925; more can be added) and one **C$-per-US$ exchange rate**. A gold or silver sale asks for the purity and grams, and suggests `grams × price per gram`, converted to US$ if the sale is in US$. The price stays editable, with quick buttons **−20 −15 −10 −5 +5 +10 +15 +20 %** applied to the suggested price. An "other" sale is just a typed price.
- **The UI is in Spanish. Code, comments and docs are in English.**

Decisions already made: Supabase for the backend. A sale subtracts its quantity from the stock of its **category + material**. Both C$ (NIO) and USD are supported. Each employee has their own login.

## Architecture ($0/month)
| Layer | Choice | Why |
|---|---|---|
| Frontend | Vite + React + TypeScript, Tailwind CSS, React Router (HashRouter) | Fast, simple, static build |
| Install on phone/laptop | PWA via `vite-plugin-pwa` | "Add to home screen", feels like an app, no app store |
| Backend/DB/Auth | Supabase free tier (Postgres, Auth, Row-Level Security, 1 Edge Function) | Real roles and security. SQL makes the reports easy |
| Hosting | GitHub Pages, deployed by GitHub Actions on push to `main` | Free. Claude Code manages the repo |
| Charts | Recharts | Lightweight bar and pie charts |

**Free-tier caveats to know:**
1. GitHub Pages on a free GitHub account needs a **public** repo. That's acceptable: no secrets live in the code. The Supabase "anon" key is public by design, and Row-Level Security protects the data. If you'd rather keep the repo private, Cloudflare Pages and Netlify also deploy from GitHub for free, and switching is a one-step change.
2. Supabase pauses a free project after 7 days with no activity, for example if the shop closes for Semana Santa or Christmas. A small GitHub Actions cron job will ping it daily so that never happens.
3. Supabase free has no downloadable backups, so the owner gets an **"Exportar a CSV"** button.

## Data model (`supabase/migrations/0001`–`0005`)
`0001_init.sql` is the base. `0002_grants.sql` adds table privileges, which newer Supabase projects don't grant by default. `0003_metals_materials.sql` adds materials, metal prices and stock per material.
- `profiles`: `id` (= auth user id), `full_name`, `username`, `role` ('developer' | 'owner' | 'employee'; at most one developer), `active`. Only the Edge Function changes accounts.
- `categories`: `id`, `name`, `sort_order`, `active`, `materials text[]` (a subset of gold/silver/other; which material buttons the sale screen shows), `tracks_stock` (false for the repair service). Seeded with Collares, Aretes, Anillos, Pulseras, Relojes, Lentes de sol, Dijes (all three materials), Material de empaque (other only) and Servicio y reparación (all three, no stock). The owner can edit the list.
- `metal_prices`: `id`, `metal` ('gold' | 'silver'), `purity` ('10K', '14K', '18K', '925', …), `price_per_gram` (C$, null until set), `sort_order`, `active`, `updated_at`, `updated_by`. Every active user can read it; only the owner can change it.
- `app_settings` (single row): `exchange_rate` (C$ per 1 US$), `updated_at`, `updated_by`.
- `sales`: `id`, `created_at`, `category_id`, `material`, `product_name` (nullable), `quantity` (default 1), `amount` (total charged, numeric), `currency` ('NIO' | 'USD'), `payment_method` ('cash' | 'card'), `seller_id`, `voided`, `voided_by`, `voided_at`, `void_reason`. Gold/silver sales also store `metal_price_id`, `purity`, `grams`, and snapshots of `price_per_gram`, `exchange_rate` and `suggested_amount`, so the owner can see discounts and later price changes don't rewrite history.
- `stock`: `category_id`, `material`, `qty`. One row per category × material; a missing row means 0. A trigger keeps it in sync from the movements.
- `inventory_movements`: `id`, `created_at`, `category_id`, `material`, `delta`, `reason` ('sale' | 'restock' | 'adjustment' | 'void' | 'edit'), `sale_id`, `user_id`, `note`. This is the audit trail.
- `sale_edit_requests` (0005): a corrected copy of a sale's fields, `reason`, `status` ('pending' | 'approved' | 'rejected' | 'cancelled'), reviewer and note, and `previous` (the sale before an approved edit). One pending request per sale. `sales` gains `edited_at`, `edited_by`.
- 0007: `sales.sold_at` is the day the sale belongs to (summaries and lists use it; `created_at` is when it was typed in; a past-date sale gets noon Managua), `sales.ticket_id` groups items bought together (one row per item), and an item with `amount` 0 is a gift. `sale_edit_requests.sold_at` holds a corrected date.
- `password_requests` (0005): "forgot password" notices from the login page: `user_id`, `status` ('pending' | 'done' | 'dismissed'). One pending per user.

**RPC functions (security definer, atomic):**
- `record_sale(category_id, material, amount, currency, payment_method, quantity, product_name, metal_price_id, grams)`: checks that the category offers the material. For gold/silver it requires grams and a matching purity, and computes the suggested amount on the server from the current price. It inserts the sale and, if the category tracks stock, its −qty movement, together. Stock may go negative, which shows as a warning in the UI because the starting counts may be imperfect.
- 0008: `sales` also stores `received_usd`, `received_nio`, `change_nio`, `received_rate`, `paid_currency` and the resulting `exchange_usd`/`exchange_nio` (repeated on every item of the sale). `cash_drawer(from, to)` (owner only) returns per currency the cash `sales` and the `exchange`; their sum is the cash in the drawer.
- `cash_outs` (0009): `created_at`, `user_id`, `amount` (positive), `currency`, `note` (required), `voided`, `voided_by`, `voided_at`. `record_cash_out(amount, currency, note)`: any active user. `void_cash_out(id)`: owner only. `cash_drawer` also returns `cash_out`; the drawer is sales + exchange − cash_out.
- `record_ticket(items, currency, payment_method, sold_on, cash)`: what the app uses since 0007. Records 1–50 items as one sale, all or none, each through `record_sale`; `sold_on` null = today, never in the future.
- `void_ticket(ticket_id, reason)`: owner only. Voids every item of a sale that isn't voided yet.
- `void_sale(id, reason)`: owner only. Marks the sale as voided and reverses its stock movement, if there was one.
- `adjust_stock(category_id, material, delta, reason, note)`: owner only. Used for restocks ("upon buying") and corrections.
- `request_sale_edit(sale_id, …same fields as record_sale…, reason)`: staff may correct only their own sales and the request waits for approval; for the owner or developer it applies at once. `review_sale_edit(id, approve, note)` (owner/developer) approves or rejects; approving moves only the stock difference. `void_sale` reverses whatever stock the sale holds after edits.
- `request_password_help(username)`: callable without a session; answers the same for any username. `dismiss_password_request(id)` and `pending_notices()` serve the "Avisos" screen.
- `sales_summary(from, to)`: owner only. Returns totals grouped by category × material × payment method × currency (items, quantity, grams, sum), plus `tickets` (sales with something paid, counted once per currency) and `gift_items`.

**Row-Level Security:**
- Employees can read categories, metal prices, the exchange rate and the stock, record sales and cash outs through the RPCs, and read **their own** sales and cash outs.
- The owner can read and write everything. Changing the stock and reading the movements are owner-only.
- `is_owner()` means owner **or developer**; `is_developer()` and `can_manage_user(id)` (developer → owners and employees, owner → employees) are the other helpers.
- Times are reported in **America/Managua** (UTC−6). Weeks start on Monday.

**Logins:** staff log in with a **username + password**. Internally the username maps to `username@lospolanco.app` with email confirmation turned off, because older staff may not have email. The Edge Function `create-user` lets the owner create and deactivate employees from the app. It checks that the caller is the owner and uses the service key on the server, never in the browser.

## Screens (Spanish UI, strings centralized in `src/i18n/es.ts`)
- **Iniciar sesión** (log in): username and password.
- **Nueva venta** (employee and owner, home screen for employees):
  0. "Fecha de la venta": today by default, and again after each sale; a past date shows a notice.
  1. Big touch-friendly category tiles.
  2. **Oro / Plata / Otro** buttons, showing only the materials the category offers.
  3. For Oro/Plata: purity buttons (10K / 14K / 18K, or 925) and "Gramos". The screen shows "Precio sugerido" (grams × price per gram, converted with the exchange rate when US$ is selected).
  4. Price field, pre-filled with the suggestion and still editable, with chips **−20 −15 −10 −5 +5 +10 +15 +20 %** of the suggested price.
  5. Optional "Nombre del producto (opcional)", quantity stepper, C$/USD toggle, **Efectivo / Tarjeta**, then "Registrar venta".
  6. "Es un regalo" hides the price (amount 0, stock still goes down). "+ Agregar otro artículo" puts the item in the list "Artículos de esta venta" and clears the form for the next one. Each added item has "Editar" (loads it back in the form) and "Quitar" until the sale is registered; all items share date, currency and payment.
  7. With Efectivo, "Calcular vuelto": type what the customer hands over in US$, C$ or both and it shows the change in C$ (or what is missing), using the app's exchange rate. It is optional; when typed it is saved with the sale (0008) so "Caja de hoy" counts the cash that really moved.

  If the owner hasn't set the price for a purity yet (or the exchange rate for a US$ sale), the screen says so and the price is typed by hand. A confirmation toast follows. Below the form: "Mis ventas de hoy", the employee's own sales for today.
- **Mis ventas** (everyone; a tab for employees): the person's own sales of today with every detail, and their cash outs.
- **Salida de caja** (button in Nueva venta): amount, currency and a required note. Ventas lists them for the chosen period with "Anular", and "Caja de hoy" subtracts them.
- **Ventas** (owner dashboard):
  - **"Caja de hoy" card at the top, always showing today**: cash in C$ and in US$ (to count the drawer), card in C$ and in US$, and the number of sales.
  - Period selector (Día / Semana / Mes / Año) with a date picker and ◀ ▶ navigation.
  - Summary cards per currency: total, number of sales, cash vs card.
  - Table of categories × Efectivo/Tarjeta, with totals per currency and a breakdown by material (Oro / Plata / Otro, with grams sold).
  - Bar chart by category and pie chart of cash vs card.
  - Sales list with a seller filter and its total, grouped by day (with each day's total) outside the Día view, items of one sale shown together, an "Anular" (void) action and a CSV export. It shows grams, purity, and suggested vs charged price.
- **Inventario** (owner dashboard): stock per category, split into Oro / Plata / Otro, with a low/negative warning and totals. "Agregar stock" (restock when the owner buys pieces) and "Ajustar" dialogs both ask for category + material. Movement history.
- **Administración** (owner):
  - **Precios del oro y la plata**: price per gram in C$ for each purity (add a purity, deactivate one), and the exchange rate C$ per US$. Each shows when it was last updated.
  - Categories: add, rename, reorder, deactivate, choose which materials each offers, and whether it tracks stock.
  - Users: create accounts (the developer creates owners, owners create employees), change names, reset passwords, deactivate. The developer can also change a username, switch owner ↔ employee, and delete an account (people with sales are retired instead: no login, hidden, sales keep the name).
- **Avisos** (owner/developer, with a count badge on the tab): sale corrections to approve or reject (before/after table) and forgotten-password requests ("Darle contraseña nueva" clears the notice).
- After logging in, everyone sees "¡Hola, {nombre}! Buenos días/tardes/noches…"; the header keeps "Hola, {nombre}".

Formatting: `Intl.NumberFormat('es-NI')` shows `C$ 1,250.00` and `US$ 45.00`. Dates use the `es-NI` locale.

## Project structure
```
joyeria-los-polanco/
  src/
    main.tsx, App.tsx (routes + role guards)
    i18n/es.ts                 # all Spanish UI text
    lib/supabase.ts, lib/format.ts, lib/periods.ts (Managua date ranges)
    auth/AuthProvider.tsx, auth/RequireRole.tsx
    pages/Login.tsx, pages/NewSale.tsx
    pages/owner/SalesDashboard.tsx, Inventory.tsx, Categories.tsx, Users.tsx
    components/ (CategoryGrid, PeriodPicker, StatCard, Modal, ...)
  supabase/migrations/0001_init.sql
  supabase/functions/create-user/index.ts
  .github/workflows/deploy.yml, keepalive.yml
  .env.example                 # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
  docs/GUIA_USUARIO.md         # short Spanish how-to for staff
```
Note: the working folder is synced by OneDrive, and syncing `node_modules` can be slow or lock files. If that causes trouble, move the project to `C:\dev\`.

## Build steps (one at a time, checking each with you)
1. **Prerequisites (you):** install Node.js LTS and Git, create a free Supabase project and a GitHub repo. I'll give exact clicks.
2. **Scaffold:** Vite + React + TS + Tailwind + Router + PWA, the `es.ts` strings file, `git init`, and the first commit.
3. **Database:** write `0001_init.sql` (tables, triggers, RLS, RPCs, seed categories). You paste it into the Supabase SQL editor. Then create the owner account.
4. **Auth:** login page, session handling, role-based routing.
5. **Precios** admin (metal prices + exchange rate), then the **Nueva venta** screen with materials, grams, suggested price and % chips, then "Mis ventas de hoy".
6. **Ventas** dashboard: "Caja de hoy" card, period picker, summary cards, table, charts, void, CSV export.
7. **Inventario** dashboard: stock per category × material, restock and adjust, history.
8. **Administración:** categories (materials, tracks stock) plus the users Edge Function, deployed by `.github/workflows/supabase.yml`.
9. **Deploy:** GitHub Actions to Pages, the daily keep-alive ping (`keepalive.yml`), repo secrets for the Supabase URL and key.
10. **Polish:** PWA icons and install, phone layout pass, Spanish staff guide. Later, if the shop's internet is unreliable: an offline sale queue.

## Verification
- `npm run dev` and open the app in the built-in browser pane, at both desktop and mobile viewport sizes.
- Log in as an owner and an employee test account:
  - The employee only sees Nueva venta.
  - Trying an owner RPC or another person's sales as the employee is rejected (RLS check).
- Record sales in several categories, materials, currencies and payment types. Confirm that:
  - The dashboard totals and "Caja de hoy" match by hand for Día, Semana, Mes and Año.
  - Stock goes down for the right category + material after a sale and comes back after a void. A service sale doesn't touch stock.
  - A gold sale's suggested price equals grams × price per gram (÷ the exchange rate in US$), and the % chips give the expected amounts.
- Check that a sale made at 11:30 pm Managua time lands on the correct day.
- `npm run build` succeeds, then after a push to `main` the GitHub Pages URL loads and works on a real phone.
