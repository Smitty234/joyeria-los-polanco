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

### Create the owner account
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

### Install on a phone
- **Android (Chrome):** open the link → menu ⋮ → **Instalar app** / **Agregar a pantalla principal**.
- **iPhone (Safari):** open the link → Share button → **Agregar a inicio**.

The app opens full-screen with the JP icon. After a new version is published, it updates itself the next time it's opened.
