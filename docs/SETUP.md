# Setup Guide (developer)

One-time setup for Joyería Los Polanco. Everything here is free.

## 1. Install tools on your laptop

Run in PowerShell (or download the installers from the websites if `winget` is blocked):

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install GitHub.cli
```

Close and reopen the terminal/Claude app afterwards, then check:

```powershell
node -v; npm -v; git --version; gh --version
```

Then log in to GitHub from the CLI: `gh auth login` (choose GitHub.com → HTTPS → login with browser).

## 2. Create the Supabase project

1. Go to https://supabase.com → Sign in with GitHub → **New project**.
2. Name: `joyeria-los-polanco`. Region: **East US (North Virginia)** (closest to Nicaragua). Set a strong database password and save it somewhere safe.
3. Wait ~2 minutes for the project to start.

### Auth settings
Dashboard → **Authentication → Sign In / Providers**:
- **Email** provider: enabled.
- **Confirm email**: OFF (staff log in with a username; no real emails are sent).
- **Allow new users to sign up**: OFF (only the owner creates accounts).

### Run the database schema
Dashboard → **SQL Editor → New query** → paste the whole content of each file below, **in order**, → **Run**.
Each should say "Success. No rows returned".
1. `supabase/migrations/0001_init.sql`
2. `supabase/migrations/0002_grants.sql`
3. `supabase/migrations/0003_metals_materials.sql`. It must run before any sale is recorded.

Later migrations (0004 onward) are applied by the **Deploy Supabase** workflow (section 5), so you no longer paste them by hand.

### Create the owner account
Only the **first** owner is made this way. After that, the owner creates every other account in the app under
**Administración → Usuarios** (this needs the Edge Function from section 5).

1. Dashboard → **Authentication → Users → Add user → Create new user**
   - Email: `<username>@lospolanco.app` (e.g. `polanco@lospolanco.app`; the part before `@` is the login username)
   - Password: choose one
   - Tick **Auto Confirm User**
2. SQL Editor → run (replace the values):
   ```sql
   update public.profiles
      set role = 'owner', active = true, full_name = 'Nombre del dueño'
    where username = 'polanco';
   ```

### Gold and silver prices
Once the app is running, the owner sets the C$ price per gram for each purity and the exchange rate under
**Administración → Precios**. Until then, gold and silver sales have no suggested price, and the seller types the price by hand.

### Copy the API keys
Dashboard → **Project Settings → API** (or "Data API"/"API Keys"):
- **Project URL** → `VITE_SUPABASE_URL`
- **anon / publishable key** → `VITE_SUPABASE_ANON_KEY`

These two values are safe to use in the browser (Row-Level Security protects the data).
**Never** put the `service_role` / secret key in the frontend or the repo.

## 3. Create the GitHub repository

```powershell
gh repo create joyeria-los-polanco --public --source . --remote origin
```

(Public is required for free GitHub Pages. No secrets are stored in the code.)

## 4. Publish with GitHub Pages

Done once; after that every push to `main` publishes automatically (`.github/workflows/deploy.yml`).

1. Save the two public Supabase values as repo secrets. Each command reads the value from `.env.local`:
   ```powershell
   (Select-String '^VITE_SUPABASE_URL=(.*)' .env.local).Matches.Groups[1].Value | gh secret set VITE_SUPABASE_URL
   (Select-String '^VITE_SUPABASE_ANON_KEY=(.*)' .env.local).Matches.Groups[1].Value | gh secret set VITE_SUPABASE_ANON_KEY
   ```
2. Turn on Pages with GitHub Actions as the source:
   ```powershell
   gh api -X POST repos/Smitty234/joyeria-los-polanco/pages -f build_type=workflow
   ```
3. Push to `main` (or run the workflow from the Actions tab). The app is live at
   **https://smitty234.github.io/joyeria-los-polanco/**

### Install as an app (phone or computer)
- **Computer (Chrome or Edge on Windows/Mac):** open the link. Click **Instalar app** in the app's header (or on the
  login page), or the install icon at the right end of the address bar. In Edge it's also in menu ⋯ → **Aplicaciones →
  Instalar este sitio como una aplicación**. It gets its own window, a Start-menu/Dock entry, and can be pinned to the
  taskbar or desktop.
- **Android (Chrome):** open the link → **Instalar la app en este dispositivo** on the login page, or menu ⋮ →
  **Instalar app** / **Agregar a pantalla principal**.
- **iPhone/iPad (Safari only):** open the link → Share button → **Agregar a inicio**. The login page shows this hint.

The app opens full-screen with the JP icon. After a new version is published, it updates itself the next time it's opened.

## 5. Deploy the database changes and the users function (once)

`.github/workflows/supabase.yml` runs on every push to `main` that changes `supabase/`. It applies new migrations
(`supabase db push`) and deploys the `create-user` Edge Function, which lets the owner create users, reset
passwords and deactivate accounts from the app. It needs two secrets that **you** type in (never paste them into a chat):

1. **Access token:** supabase.com → your avatar → **Account preferences → Access Tokens → Generate new token**
   (name it `github-actions`). Limit it to this project only, start from **No access**, and turn on:
   - Project settings, API keys, API key secrets: **Read only** (for `supabase link`)
   - Connection pooling: **Read only** (GitHub has no IPv6, so the CLI needs the IPv4 pooler address)
   - Edge Functions: **Read and write** (to deploy `create-user`)

   Expiry: up to 1 year. When it expires, make a new one the same way. Copy it, then run and paste it when asked:
   ```powershell
   gh secret set SUPABASE_ACCESS_TOKEN
   ```
2. **Database password:** the one chosen when the project was created. If you don't have it, reset it under
   **Project Settings → Database → Reset database password**. Then:
   ```powershell
   gh secret set SUPABASE_DB_PASSWORD
   ```
3. Run the workflow: GitHub → **Actions → Deploy Supabase → Run workflow** (or `gh workflow run supabase.yml`).

The first run records 0001–0003 as already applied (they were pasted by hand), applies 0004, and deploys the function.
Without the secrets the workflow only prints a warning.

**Without GitHub secrets (manual alternative):** paste `supabase/migrations/0004_users_function_and_ping.sql` into the SQL Editor, then
Dashboard → **Edge Functions → Deploy a new function → Via editor**, name it `create-user`, paste
`supabase/functions/create-user/index.ts`, turn **off** "Verify JWT" (the function checks the caller itself), and deploy.

## 6. Make Susan the developer (once)

The `developer` role (one person) can do everything the owner can, and is the only one who creates owners. Owners
create employees. Accounts can't be promoted from the app, so this is done once by hand:
1. In the app, the owner creates Susan's account in **Administración → Usuarios** (it starts as an employee), e.g.
   username `susan`.
2. Supabase → **SQL Editor**:
   ```sql
   update public.profiles set role = 'developer' where username = 'susan';
   ```
3. Susan logs out and in again. She now sees every screen, and new accounts she creates are owners. In
   **Usuarios → Editar** she can also change a username, switch owner ↔ employee, and delete an account.

## 7. Keep Supabase awake

Supabase pauses a free project after 7 days without activity (e.g. a holiday closure). `.github/workflows/keepalive.yml`
calls `public.ping()` every day at 08:00 Managua time with the public key. It needs migration 0004 (section 5).
GitHub disables scheduled workflows after 60 days with no commits; if that happens, re-enable it under **Actions**.
If the project does pause, open the Supabase dashboard and click **Restore project**: no data is lost.

