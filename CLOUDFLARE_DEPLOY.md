# BM Car Rental Agreement — Cloudflare Pages Deployment Guide (Free Plan: D1 + Workers KV)

This app runs **100% on the Cloudflare Free plan** — **no R2 subscription, no paid add-ons, and no credit card required**:
- **Pages Project:** `bm-car-rental-agreement` (`https://bm-car-rental-agreement.pages.dev`)
- **Cloudflare Pages Functions:** `/functions/api/*` (auth, settings, email OTP, agreements, 2FA customer signing)
- **Cloudflare D1 (`DB`):** `bm-car-rental-db` (`b0a914fe-2835-409f-baad-3c3fa30fec34`) — stores staff users, sessions, settings, verification codes, customer access links, signatures, agreements, and audit logs
- **Cloudflare Workers KV (`BM_KV`):** `bm-car-rental-storage` (`282cd8b5eff24636a3447d66ab24c4b8`) — stores private customer signatures and uploaded document images using immutable versioned keys (never publicly exposed)
- **Real Email Delivery:** Brevo or Resend for 6-digit verification codes and 15-minute password reset links

---

## 1. Run All 3 D1 Database Migrations
All three migrations are included in `/migrations/` and pre-configured in `wrangler.toml`:
1. `migrations/0001_init.sql` — core tables (`staff_users`, `staff_sessions`, `agreements`, `agreement_assets`, `auth_rate_limits`)
2. `migrations/0002_security_upgrade.sql` — settings, email OTP verifications, password resets, 2FA customer access links, customer sessions, signatures, audit logs
3. `migrations/0003_kv_storage.sql` — migrates asset metadata column from `r2_key` to `kv_key` and adds `storage_version`

### Option A — Cloudflare CLI (recommended)
```bash
npx wrangler login
npx wrangler d1 migrations apply bm-car-rental-db --remote
```
Or using the npm script:
```bash
npm run cf:migrate:remote
```

### Option B — Cloudflare Dashboard Console
1. Open **Storage & Databases → D1 SQL Database → `bm-car-rental-db` → Console**.
2. Paste and execute `migrations/0001_init.sql`.
3. Paste and execute `migrations/0002_security_upgrade.sql`.
4. Paste and execute `migrations/0003_kv_storage.sql`.

---

## 2. Bind D1 & Workers KV in Cloudflare Pages
In **Workers & Pages → `bm-car-rental-agreement` → Settings → Bindings** (Production & Preview):
- **D1 Database binding:**
  - Variable name: `DB`
  - Database: `bm-car-rental-db` (`b0a914fe-2835-409f-baad-3c3fa30fec34`)
- **KV Namespace binding:**
  - Variable name: `BM_KV`
  - Namespace: `bm-car-rental-storage` (`282cd8b5eff24636a3447d66ab24c4b8`)

No R2 bucket is required. All files are served exclusively through authenticated backend proxy routes (`/api/agreements/:id/assets/:assetId` for staff, `/api/customer/assets/:assetId` for verified customers).

---

## 3. Configure Secrets & Environment Variables
In **Pages → `bm-car-rental-agreement` → Settings → Variables and Secrets**, add:

| Name | Type | Example / Notes |
|---|---|---|
| `INITIAL_ADMIN_PASSWORD` | **Secret** | Strong initial staff password (10+ chars, upper/lower/number/symbol) |
| `RECOVERY_EMAIL` | **Secret** | Owner email address for password resets & verification codes |
| `ACCESS_CODE_SECRET` | **Secret** | Random 32+ byte hex (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `EMAIL_PROVIDER` | Text | `brevo` or `resend` |
| `BREVO_API_KEY` | **Secret** | Your Brevo API key (if using Brevo) |
| `RESEND_API_KEY` | **Secret** | Your Resend API key (if using Resend) |
| `EMAIL_FROM` | Text | Verified sender email address |
| `EMAIL_FROM_NAME` | Text | `BM Car Rental` |
| `APP_ORIGIN` | Text | `https://bm-car-rental-agreement.pages.dev` |
| `SIGN_TOKEN_TTL_HOURS` | Text | `24` |
| `SESSION_TTL_HOURS` | Text | `24` |

After saving bindings and secrets, trigger a **Retry deployment** in Cloudflare Pages.

---

## 4. Build Settings in Cloudflare Pages
- **Framework preset:** `None` (or `Vite`)
- **Build command:** `npm run build`
- **Build output directory:** `dist`

---

## 5. Free-Plan Storage Limits & Reliability Notes
- Signatures are validated to **max 1 MB**; ID/document photos and PDFs to **max 4 MB**.
- Every upload writes to a **new immutable versioned KV key** (`v1/{folder}/{agreementId}/{assetId}/{randomVersion}.{ext}`), preventing stale overwrites under KV eventual consistency.
- File reads automatically retry briefly if a newly uploaded object is still propagating across Cloudflare's edge.
- Oversized uploads return **HTTP 413**; KV quota/rate-limit errors return **HTTP 507** with a clear message.
- Keep local `data/` excluded from Git (already configured as `/data/` in `.gitignore` so `src/data/` stays tracked!).

---

## 6. Local Wrangler Testing
```bash
cp .dev.vars.example .dev.vars
# Edit .dev.vars with test secrets

npm run build
npm run cf:migrate:local
npm run cf:dev
```
Check `GET http://127.0.0.1:8788/api/health` → `{"ok":true,"storage":"d1+kv","kvBound":true}`.
