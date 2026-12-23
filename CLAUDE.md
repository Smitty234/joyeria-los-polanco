# Joyería Los Polanco: sales and inventory app

A private web app (PWA) for a jewellery shop in Nicaragua. It replaces the paper notes staff use today.
The full approved plan is in [docs/PLAN.md](docs/PLAN.md). Account setup steps are in [docs/SETUP.md](docs/SETUP.md).

## Language rule
- **The UI is 100% Spanish.** All user-facing text lives in `src/i18n/es.ts`. Never hard-code Spanish strings in components.
- **Code, identifiers, comments, commits and docs are in English.**
- Format money and dates with `Intl` and locale `es-NI`. Currencies are `NIO` (shown as C$) and `USD` (shown as US$). The time zone is `America/Managua` (UTC−6, no DST). Weeks start on Monday.

## Key decisions (already agreed with the user)
- **Stack:** Vite + React + TypeScript, Tailwind, React Router (HashRouter), `vite-plugin-pwa`, Recharts.
- **Backend:** Supabase free tier (Postgres, Auth, RLS, and one Edge Function `create-user` for owner-managed accounts).
- **Hosting:** GitHub Pages through GitHub Actions on push to `main`, plus a daily keep-alive cron so Supabase doesn't pause. **Cost must stay at $0.**
- **Tracking is per category only.** There are no individual products and no preset prices. The product name on a sale is optional.
- **Each sale has a material: gold, silver or other** (added 2026-12-17). Each category lists the materials it offers, and the owner can change them.
  - The owner sets a **price per gram in C$ per purity** (gold 10K/14K/18K, silver 925; more can be added) and a **C$-per-US$ exchange rate**.
  - A gold or silver sale asks for purity + grams and suggests grams × price (÷ the rate for US$). The price stays editable, with ±5/10/15/20 % chips on the suggested price.
  - An "other" sale is a typed price.
- **Stock is per category × material.** A sale subtracts its quantity. The owner adds stock when buying ("Agregar stock"). Only the owner can void a sale, which restores the stock. "Servicio y reparación" has `tracks_stock = false`.
- **A sale can have several items, a past date, and gifts** (added 2026-12-19). Items bought together share `sales.ticket_id` (one row per item; stock, corrections and voids stay per item). `sales.sold_at` is the day the sale belongs to: always filter and report by it, not by `created_at` (when it was typed in). Amount 0 = gift ("Regalo"): it moves stock and isn't counted as a paid sale. The date always defaults to today and returns to today after each sale.
- **The owner sees "Caja de hoy"**, today's cash and card totals per currency, so the drawer can be counted.
- **Cash outs ("Salidas de caja")** (added 2026-12-23): anyone registers cash taken from the drawer with a required note; it is subtracted in "Caja de hoy" and listed in Ventas. Only the owner or developer voids one.
- **Services** (categories with `tracks_stock = false`) don't need grams; they are optional, and the purity is asked only when grams are typed.
- **A third role, `developer` (Susan, only one), added 2026-12-19:** everything the owner can do, and she alone creates owners; owners create employees. `is_owner()` in the database means owner or developer; in the app use `isManager(role)` / `MANAGER_ROLES` from `lib/types.ts`.
- **Each staff member has their own login:** a username mapped to `<username>@lospolanco.app`, with email confirmation off and public sign-up off.
- **Roles:**
  - `owner` has access to everything: the sales dashboard ("Caja de hoy", then Día/Semana/Mes/Año by category × material × payment × currency), the inventory dashboard, and admin for metal prices and the exchange rate, categories and users.
  - `employee` can use "Nueva venta", see their own sales for today in full ("Mis ventas"), look at the stock without changing it, and register cash outs (changed 2026-12-23).

## Status (last updated 2026-12-23)
- Done:
  - `supabase/migrations/0001_init.sql`, the full schema, RLS, RPCs (`record_sale`, `void_sale`, `adjust_stock`, `sales_summary`) and seed categories. It has been run on the Supabase project `wvpjvqffasflhaoegpye`.
  - `supabase/migrations/0002_grants.sql` grants table access to `authenticated`. This newer Supabase project doesn't grant it by default: anon got `42501 permission denied`. The user has run it.
  - `supabase/migrations/0003_metals_materials.sql` adds materials, `metal_prices`, `app_settings` (exchange rate), `stock` per category × material and the new category list, and rewrites `record_sale`, `void_sale`, `adjust_stock` and `sales_summary`. It was tested locally in PGlite with a Supabase auth stub (41 checks), and the user has run it. New tables need explicit grants, as in 0002.
  - Build step 4, auth:
    - `src/auth/AuthProvider.tsx` and `useAuth.ts`: session plus profile; an inactive or missing profile is signed out with a notice.
    - `RequireRole.tsx`: route guard. `homePath` sends the owner to `/ventas` and employees to `/venta`.
    - `pages/Login.tsx`: the login screen.
    - `components/AppLayout.tsx`: black header with the JP logo top-left, user and logout top-right, and owner tabs.
    - The user has logged in as the real owner `frankpolanco`. Dashboard-created accounts start inactive and need the `update public.profiles` SQL; accounts made in Administración → Usuarios (Edge Function) start active.
  - Build step 5:
    - `pages/NewSale.tsx`: the owner and employees use it. Category → material → purity + grams → suggested price + % chips → quantity, name, payment. "Mis ventas de hoy" sits below it on phones and beside it on desktop.
    - `pages/owner/Admin.tsx` + `PricesSection.tsx`: C$/g per purity, the active toggle, adding a purity, and the exchange rate.
    - Data access is in `lib/api.ts`, pricing in `lib/pricing.ts` (it mirrors `record_sale`'s rounding), and Managua day ranges in `lib/periods.ts`.
  - Build steps 6–8 (written 2026-12-18, tested only against the dev mock so far):
    - `pages/owner/SalesDashboard.tsx` (/ventas): "Caja de hoy" (today's cash/card per currency), Día/Semana/Mes/Año picker (`lib/periods.ts`, Managua time, Monday weeks), per-currency cards with a cash/card split bar, ranked bars by category and by material, the sales list with a seller filter, Anular (void dialog) and CSV export (`lib/csv.ts`, UTF-8 BOM for Excel).
    - `pages/owner/Inventory.tsx` (/inventario): stock table per category × material (⚠ at ≤ 2, ⛔ when negative), "Agregar stock" and "Ajustar conteo" dialogs (`adjust_stock`), last 50 movements.
    - `pages/owner/Admin.tsx` has tabs at /admin/precios, /admin/categorias (`CategoriesSection`: rename, reorder, active, materials, tracks stock, add) and /admin/usuarios (`UsersSection`: create, reset password, activate/deactivate).
    - `supabase/functions/create-user/index.ts`: owner-only Edge Function (actions `create`, `reset_password`, `set_active`). It is deployed with `--no-verify-jwt` and checks the caller itself. Creating a user with `app_metadata.role` makes the trigger create an active profile.
    - `supabase/migrations/0004_users_function_and_ping.sql`: grants for `service_role` (this project grants none by default) and `public.ping()` for the keep-alive. Tested in PGlite.
    - Workflows: `.github/workflows/supabase.yml` (db push + function deploy with `--remote --yes`; repo secrets `SUPABASE_ACCESS_TOKEN` (scoped to this project; permissions in docs/SETUP.md section 5, incl. Connection pooling read, because runners have no IPv6) and `SUPABASE_DB_PASSWORD` are set. First successful run 2026-12-18: 0001–0003 marked applied, 0004 applied, `create-user` deployed; ping and the keep-alive run verified) and `keepalive.yml` (daily ping at 08:00 Managua).
    - `components/Modal.tsx`: a `<dialog>` wrapper. Show errors inside dialogs, not in a toast (the toast sits behind the modal's top layer). Use `data-autofocus`, not `autoFocus`.
  - Stakeholder updates (written 2026-12-19, tested against the dev mock and PGlite; not yet deployed when written):
    - `supabase/migrations/0005_developer_edits_password_help.sql`: developer role, `sale_edit_requests` + `request_sale_edit` / `review_sale_edit`, `password_requests` + `request_password_help` (anon) / `dismiss_password_request`, `pending_notices()`, `void_sale` now reverses the net stock of a sale. Direct profile updates are revoked: accounts change only through the Edge Function.
    - Edge Function: role of a new account follows the caller (developer → owner, owner → employee); reset/deactivate/rename only on accounts the caller may manage (anyone may reset their own password or rename themself); a password reset marks that person's pending `password_requests` done; new action `set_name`.
    - UI: welcome banner + "Hola, {nombre}" in the header (`firstName()`); `components/SaleForm.tsx` (shared by Nueva venta and `EditSaleDialog`); "Corregir" on staff's own sales (pending/rejected/corrected tags) and in the owner's Ventas list (applies at once); `pages/owner/Notices.tsx` (/avisos) with a badge polled every minute (`LayoutContext.refreshNotices` via the outlet context; App.tsx passes it through the nested outlet); "¿Olvidó su contraseña?" on the login page; "Instalar app" button (`lib/install.ts`, `beforeinstallprompt`) and an iPhone hint.
    - Susan must be promoted once by SQL (docs/SETUP.md section 6).
  - Developer account admin (2026-12-19): `0006_developer_user_admin.sql` (`profiles.deleted_at`, `user_has_history()` for the service role, service-role grants on username/role/deleted_at). Edge Function actions `set_username` (also changes the login email), `set_role` (owner ↔ employee) and `delete_user`, developer only and never on herself. Delete removes the auth user when nothing references the person; otherwise it "retires" them (banned, username suffixed `.borrado.<id>` to free it, hidden via `deleted_at`), so old sales keep the name. Usuarios has one "Editar" dialog per row (name for everyone; username, type and delete for the developer).
  - Tickets, dates and gifts (2026-12-19): `0007_tickets_dates_gifts.sql` (`record_ticket`, `void_ticket`, `p_sold_on` on `request_sale_edit`, `tickets`/`gift_items` in `sales_summary`; `record_sale` stays for phones still on the old version). UI: the cart, date and "Es un regalo" in `components/SaleForm.tsx`; list helpers in `lib/tickets.ts`; Ventas groups the list by day with totals. Day/week/month/year totals were checked against an independent count in the mock and in PGlite. When a migration changes what the app selects, push it and let "Deploy Supabase" finish before pushing the frontend.
  - Change calculator (2026-12-19): `components/ChangeCalculator.tsx` + `cashChange()` in `lib/pricing.ts`, shown on cash sales in Nueva venta. Customer pays in US$, C$ or both; change is in C$. It is optional; when typed, `0008_cash_received.sql` saves it and `cash_drawer()` gives the real cash per currency for "Caja de hoy" (sales + exchange, where C$ 1,000 paid with US$ 50 and C$ 830 back is an exchange of +50 US$ and −1,830 C$). Left empty, a sale counts as paid in its own currency.
  - Live-test changes (2026-12-23): `0009_cash_outs_services_staff_stock.sql` (`cash_outs`, `record_cash_out`, `void_cash_out`, `cash_out` in `cash_drawer()`, optional grams for services in `record_sale` / `request_sale_edit`, stock readable by employees). UI: employee tabs in `AppLayout`, `pages/MySales.tsx` (/mis-ventas), `components/CashOutDialog.tsx` (button in Nueva venta), `useMySales`, read-only `Inventory.tsx`, "Salidas de caja" per period in Ventas.
  - **Dev mock:** `src/dev/mockSupabase.ts` is an in-memory Supabase. Open the dev server with `?mock` (e.g. `http://localhost:5173/?mock#/login`) and log in as `susan` (developer), `dueno` (owner), `maria` (employee) or `inactivo`. Any password works except `mal`. It uses a separate storage key and URL, never touches the real project, and is excluded from production builds. Use it to verify UI work, because Claude has no real credentials. It seeds ~45 days of made-up sales and stock, and mocks every RPC plus `/functions/v1/create-user`. Extend it when new screens need new tables or RPCs.
  - Logo: the user's uploads are resized into `src/assets/logo-mark.png` (transparent JP mark), `src/assets/logo-full-dark.png` (full logo on black, used on the login screen), and `public/favicon.png`, `apple-touch-icon.png` and `pwa-*.png`. Brand gold is in `@theme` in `src/index.css` (`gold-200`…`gold-700`).
  - `docs/SETUP.md`.
  - Build step 2, the scaffold: Vite 8, React 19, TypeScript 7, Tailwind 4 (`@tailwindcss/vite`), `react-router` 8 (HashRouter), `vite-plugin-pwa` 2, `@supabase/supabase-js`, Recharts and oxlint. Vite `base` is `./`. The Supabase keys are in `.env.local`, which is gitignored.
  - `src/lib/format.ts`: `es-NI` Intl output is `C$1,250.00` / `USD 1,250.00`, so `formatMoney` builds `C$ 1,250.00` / `US$ 45.00` itself.
- Tools are installed on this laptop with winget (Node v26.15.0, Git, gh). Use `--source winget`, because the msstore source fails with a certificate error here. gh is logged in.
- The repo's git identity is set locally to the GitHub noreply address, not the global config.
- Dev server: `.claude/launch.json` has the config `dev` on port 5173.
- **Next steps:**
  1. After 0005 deploys: the owner creates Susan's account, the user runs the one-line SQL in docs/SETUP.md section 6, and tests corrections, Avisos and "¿Olvidó su contraseña?" with a real employee.
  2. The user sets real prices, records real sales, and checks Ventas and Inventario against them (the first test of steps 6–8 on the real database).
  3. Step 10 polish: a Spanish staff guide (`docs/GUIA_USUARIO.md`); an offline sale queue only if the shop's internet is unreliable.
- GitHub repo: https://github.com/Smitty234/joyeria-los-polanco (public, `main` pushed).
- **Live app:** https://smitty234.github.io/joyeria-los-polanco/. `.github/workflows/deploy.yml` lints, builds and publishes on every push to `main`. Repo secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set. The Claude browser pane can't register service workers (even an empty one fails), so check PWA install and offline behaviour on a real phone, not in the pane. App updates (2026-12-19): `registerType: 'prompt'` + `src/lib/pwa.ts` checks for a new version on start, every 30 min and when the app returns to the screen; `UpdateBanner` shows "Hay una versión nueva · Actualizar" (no automatic reload, so a sale being typed is never lost). Closing every app window also switches versions.
