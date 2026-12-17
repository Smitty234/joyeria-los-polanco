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
- **A sale subtracts its quantity from the category's stock.** Only the owner can void a sale, which restores the stock.
- **Each staff member has their own login:** a username mapped to `<username>@lospolanco.app`, with email confirmation off and public sign-up off.
- **Roles:**
  - `owner` has access to everything: the sales dashboard (Día/Semana/Mes/Año, by category × payment × currency), the inventory dashboard, and admin for categories and users.
  - `employee` can only use "Nueva venta" and see their own sales for today.

## Status (last updated 2026-12-17)
- Done:
  - `supabase/migrations/0001_init.sql`, the full schema, RLS, RPCs (`record_sale`, `void_sale`, `adjust_stock`, `sales_summary`) and seed categories. It has been run on the Supabase project `wvpjvqffasflhaoegpye`.
  - `supabase/migrations/0002_grants.sql` grants table access to `authenticated`. This newer Supabase project doesn't grant it by default: anon got `42501 permission denied`. **The user still has to run it.**
  - `docs/SETUP.md`.
  - Build step 2, the scaffold: Vite 8, React 19, TypeScript 7, Tailwind 4 (`@tailwindcss/vite`), `react-router` 8 (HashRouter), `vite-plugin-pwa` 2, `@supabase/supabase-js`, Recharts and oxlint. Vite `base` is `./`. The Supabase keys are in `.env.local`, which is gitignored.
  - `src/lib/format.ts`: `es-NI` Intl output is `C$1,250.00` / `USD 1,250.00`, so `formatMoney` builds `C$ 1,250.00` / `US$ 45.00` itself.
- Tools are installed on this laptop with winget (Node v26.15.0, Git, gh). Use `--source winget`, because the msstore source fails with a certificate error here. gh is logged in.
- The repo's git identity is set locally to the GitHub noreply address, not the global config.
- Dev server: `.claude/launch.json` has the config `dev` on port 5173.
- **Next steps:**
  1. The user runs `0002_grants.sql` and creates the owner account (SETUP.md).
  2. `gh repo create` (SETUP.md section 3) and push.
  3. Build step 4: Auth (login page, session, role-based routing).
