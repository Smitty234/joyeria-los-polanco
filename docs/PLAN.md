# Joyería Los Polanco: Sales and Inventory Web App

## Context
Joyería Los Polanco, a jewellery shop in Nicaragua, records every sale and every stock change on paper. We want a free (or nearly free) private web app the staff can use on a laptop or a phone, with:
- **Owner/Manager**: full access. Sales dashboard by category and payment type for a chosen day, week, month or year. Inventory dashboard with stock counts per category. Manages categories and employee accounts.
- **Employee**: records a sale only (category, optional product name, quantity, price, currency, cash or card).
- Everything is tracked by **category**, never by individual product. Categories have **no preset prices**.
- **The UI is in Spanish. Code, comments and docs are in English.**

Decisions already made: Supabase for the backend. A sale subtracts its quantity from the category's stock. Both C$ (NIO) and USD are supported. Each employee has their own login.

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

## Data model (`supabase/migrations/0001_init.sql`)
- `profiles`: `id` (= auth user id), `full_name`, `username`, `role` ('owner' | 'employee'), `active`
- `categories`: `id`, `name`, `sort_order`, `active`, `stock_qty int default 0`. Seeded with: Anillos, Cadenas, Aretes, Pulseras, Dijes, Relojes, Otros. The owner can edit the list.
- `sales`: `id`, `created_at`, `category_id`, `product_name` (nullable), `quantity` (default 1), `amount` (total charged, numeric), `currency` ('NIO' | 'USD'), `payment_method` ('cash' | 'card'), `seller_id`, `voided`, `voided_by`, `voided_at`, `void_reason`
- `inventory_movements`: `id`, `created_at`, `category_id`, `delta`, `reason` ('sale' | 'restock' | 'adjustment' | 'void'), `sale_id`, `user_id`, `note`. This is the audit trail. A trigger keeps `categories.stock_qty` in sync.

**RPC functions (security definer, atomic):**
- `record_sale(...)`: inserts the sale and its −qty movement together. Stock may go negative, which shows as a warning in the UI because the starting counts may be imperfect.
- `void_sale(id, reason)`: owner only. Marks the sale as voided and restores the stock.
- `adjust_stock(category_id, delta, reason, note)`: owner only. Used for restocks and corrections.
- `sales_summary(from, to)`: returns totals grouped by category × payment method × currency (count, quantity, sum).

**Row-Level Security:**
- Employees can read categories, record sales through the RPC, and read **their own** sales.
- The owner can read and write everything.
- `is_owner()` is a helper function.
- Times are reported in **America/Managua** (UTC−6). Weeks start on Monday.

**Logins:** staff log in with a **username + password**. Internally the username maps to `username@lospolanco.app` with email confirmation turned off, because older staff may not have email. The Edge Function `create-user` lets the owner create and deactivate employees from the app. It checks that the caller is the owner and uses the service key on the server, never in the browser.

## Screens (Spanish UI, strings centralized in `src/i18n/es.ts`)
- **Iniciar sesión** (log in): username and password.
- **Nueva venta** (employee and owner, home screen for employees). Big touch-friendly category tiles, then optional "Nombre del producto (opcional)", quantity stepper, price, C$/USD toggle, **Efectivo / Tarjeta** buttons, then "Registrar venta". A confirmation toast follows. Below the form: "Mis ventas de hoy", the employee's own sales for today.
- **Ventas** (owner dashboard):
  - Period selector (Día / Semana / Mes / Año) with a date picker and ◀ ▶ navigation.
  - Summary cards per currency: total, number of sales, cash vs card.
  - Table of categories × Efectivo/Tarjeta, with totals per currency.
  - Bar chart by category and pie chart of cash vs card.
  - Sales list with a seller filter, an "Anular" (void) action and a CSV export.
- **Inventario** (owner dashboard): stock count per category with a low/negative warning, a grand total, "Agregar stock" and "Ajustar" dialogs, and the movement history.
- **Administración** (owner): manage categories (add, rename, reorder, deactivate) and users (create employees, reset passwords, deactivate).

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
5. **Nueva venta** screen and "Mis ventas de hoy".
6. **Ventas** dashboard: period picker, summary cards, table, charts, void, CSV export.
7. **Inventario** dashboard: stock list, restock and adjust, history.
8. **Administración:** categories plus the users Edge Function.
9. **Deploy:** GitHub Actions to Pages, keep-alive cron, repo secrets for the Supabase URL and key.
10. **Polish:** PWA icons and install, phone layout pass, Spanish staff guide. Later, if the shop's internet is unreliable: an offline sale queue.

## Verification
- `npm run dev` and open the app in the built-in browser pane, at both desktop and mobile viewport sizes.
- Log in as an owner and an employee test account:
  - The employee only sees Nueva venta.
  - Trying an owner RPC or another person's sales as the employee is rejected (RLS check).
- Record sales in several categories, currencies and payment types. Confirm that:
  - The dashboard totals match by hand for Día, Semana, Mes and Año.
  - Stock goes down after a sale and comes back after a void.
- Check that a sale made at 11:30 pm Managua time lands on the correct day.
- `npm run build` succeeds, then after a push to `main` the GitHub Pages URL loads and works on a real phone.
