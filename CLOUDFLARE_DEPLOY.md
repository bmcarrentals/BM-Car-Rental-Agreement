# BM Car Rental Agreement — Cloudflare Pages Production Deployment Guide

This guide walks through deploying the **BM Car Rental Agreement** app to **Cloudflare Pages** with:
- **Cloudflare Pages Functions** (`/functions/api/*`) for authentication, settings, email verification, agreement management, and 2-factor customer signing
- **Cloudflare D1** (SQLite at the edge) for staff users, sessions, settings, verification codes, customer access links, signatures, agreements, and audit logs
- **Private Cloudflare R2** (`BM_R2`) for customer signatures, uploaded ID/document photos, and large documents (no public bucket access)
- **Real Email Delivery** via **Brevo** or **Resend** for 6-digit password change / recovery email codes and 15-minute password reset links

---

## 1. Prerequisites
- A free or paid **Cloudflare** account
- Your repository pushed to **GitHub** (ensure `data/`, `.wrangler/`, `.dev.vars`, and `*.db`/`*.sqlite*` stay ignored — already configured in `.gitignore`)
- A **Brevo** (free tier available) or **Resend** account with a verified sender email / domain
- Node.js 20+ installed locally (only needed if running CLI commands)

---

## 2. Create the Cloudflare D1 Database & Run Migrations
In the **Cloudflare Dashboard**:
1. Go to **Storage & Databases → D1 SQL Database → Create**.
2. Name it **`bm-car-rental-db`** and choose the closest region (e.g., Middle East / Europe).
3. Copy the **Database ID** (UUID).
4. Paste it into `wrangler.toml` replacing `REPLACE_WITH_D1_DATABASE_ID`.

### Apply BOTH SQL migrations (`0001_init.sql` and `0002_security_upgrade.sql`)
**Option A — Cloudflare CLI (recommended):**
```bash
npx wrangler login
npx wrangler d1 migrations apply bm-car-rental-db --remote
```
**Option B — Cloudflare Dashboard Console:**
1. Open your D1 database **`bm-car-rental-db` → Console**.
2. Run the full SQL from `migrations/0001_init.sql`, then run the full SQL from `migrations/0002_security_upgrade.sql`.

---

## 3. Create the Private Cloudflare R2 Bucket
1. In the **Cloudflare Dashboard**, go to **Storage & Databases → R2 Object Storage → Create bucket**.
2. Name it **`bm-car-rental-private`**.
3. **Important security step:** Leave **Public Access / r2.dev subdomain DISABLED** and do **not** attach a public custom domain. All files are served strictly through authenticated Pages Function proxies (`/api/agreements/:id/assets/:assetId` for staff, and signature-only `/api/customer/assets/:assetId` for verified customers).

---

## 4. Create the Cloudflare Pages Project & Connect GitHub
1. Go to **Workers & Pages → Create → Pages → Connect to Git**.
2. Select your GitHub repository.
3. Configure the **Build settings**:
   - **Framework preset:** `None` (or `Vite`)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Click **Save and Deploy** for the initial build.

---

## 5. Bind D1, R2, and Secrets in Cloudflare Pages
After the first build completes, open your Pages project → **Settings**:

### A. Bindings (`Functions → D1 database bindings` & `R2 bucket bindings`)
Configure these **exact** variable names for **Production** (and **Preview** if desired):
- **D1 Database binding:** Variable name `DB` → Database `bm-car-rental-db`
- **R2 Bucket binding:** Variable name `BM_R2` → Bucket `bm-car-rental-private`

### B. Environment Variables & Secrets (`Variables and Secrets`)
Generate a random HMAC secret locally first:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Add these values for **Production**:
| Name | Type | Value / Example |
|---|---|---|
| `INITIAL_ADMIN_PASSWORD` | **Secret** | Strong initial staff password (10+ chars, upper/lower/number) |
| `RECOVERY_EMAIL` | **Secret** | Owner's recovery email (used for reset links & OTP codes) |
| `ACCESS_CODE_SECRET` | **Secret** | 32+ random bytes hex (signs 4-digit customer codes & OTPs with HMAC-SHA256) |
| `EMAIL_PROVIDER` | Text | `brevo` or `resend` |
| `BREVO_API_KEY` | **Secret** | Your Brevo API key (if using Brevo) |
| `RESEND_API_KEY` | **Secret** | Your Resend API key (if using Resend) |
| `EMAIL_FROM` | Text | Verified sender address (e.g., `no-reply@yourdomain.om`) |
| `EMAIL_FROM_NAME` | Text | `BM Car Rental` |
| `APP_ORIGIN` | Text | `https://bm-car-rental.pages.dev` (or your custom domain) |
| `SIGN_TOKEN_TTL_HOURS` | Text | `24` (default customer link validity) |
| `SESSION_TTL_HOURS` | Text | `24` (default staff session timeout) |

> **First login tip:** After signing in with `INITIAL_ADMIN_PASSWORD`, open the **Settings (gear icon) → Account & Security** panel to change your password using a 6-digit email verification code. Changing the password immediately invalidates the temporary password banner and all existing sessions.

> **Email security:** If `EMAIL_FROM` or the email provider API key is missing, password resets, password changes, and recovery email changes safely return **503** instead of bypassing verification.

5. Trigger a **Retry deployment** (or push a commit) so all bindings and secrets take effect.

---

## 6. Migrating Any Legacy Local JSON Data (Optional)
If you previously stored agreements in a local `data/agreements.json` file during testing, do **not** commit that folder to Git. Export any needed agreements manually and re-enter or import them through the authenticated API (`POST /api/agreements`) using your staff session so assets are securely moved into private R2.

---

## 7. Local Wrangler Testing (Optional)
```bash
cp .dev.vars.example .dev.vars
# Edit .dev.vars with your local test secrets and email key

npm run build
npm run cf:migrate:local
npm run cf:dev
```
Open `http://127.0.0.1:8788` to test the exact Cloudflare Pages Functions + local D1 + local R2 runtime.

---

## 8. Post-Deployment Security Checklist
- `GET /api/health` returns `{"ok":true,"storage":"d1+r2"}`.
- `GET /api/agreements`, `GET /api/settings`, `GET /api/audit-logs` all return **401** when signed out.
- Sign in on your phone using `INITIAL_ADMIN_PASSWORD`, verify the **Settings** gear icon opens all 4 tabs (*Account & Security*, *Customer Access*, *Company*, *Audit Log*).
- Change the password in Settings via 6-digit email verification code; confirm all devices are signed out.
- Test **Forgot Password** from the login screen; verify the reset link works once and expires after 15 minutes.
- Generate a customer signing link; confirm the modal displays the URL and a **separate 4-digit access code** (code is never inside the URL).
- Open the signing link in an incognito browser; verify **zero customer/vehicle info** is shown before entering the 4-digit code.
- Enter a wrong code 5 times; verify the link locks (**423**) for 30 minutes.
- Regenerate the access code; verify the old link and old code stop working immediately.
- Enter the valid code, review the contract, sign once, download the 4-page PDF, and confirm trying to re-sign is blocked (**409**).
- Click **Revoke Access** in Agreement History; verify the customer session is rejected immediately.
- Confirm **R2 public access** remains **disabled** and `X-Robots-Tag: noindex, nofollow` is present on responses.
- Back up D1 periodically: `npx wrangler d1 export bm-car-rental-db --remote --output=backup.sql` (store outside Git!).
