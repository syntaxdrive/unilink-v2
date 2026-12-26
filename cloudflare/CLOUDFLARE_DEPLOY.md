# Deploying UniLink 2.0 on 100% Cloudflare

UniLink 2.0 runs entirely on Cloudflare's free-tier-friendly stack with no VM or server to maintain:

- **Frontend (React PWA):** Cloudflare Workers Static Assets (`./dist`)
- **API:** Cloudflare Workers (`cloudflare/worker.ts`)
- **Database:** Cloudflare D1 (SQLite, `cloudflare/migrations/0001_initial_d1.sql`)
- **Media Uploads:** Cloudflare R2 (`unilink-media`, with HTTP Range `206` streaming for mobile video/audio)
- **Live Chat, Presence & Study Rooms:** Cloudflare Durable Objects (`RealtimeHubDO` with WebSocket Hibernation)
- **Email Verification & Resets:** Resend (`RESEND_API_KEY`)
- **Android APK Asset Links:** Built-in `/.well-known/assetlinks.json` route for PWABuilder

---

## 1. Sign in to Cloudflare & Create Resources

Run these commands once from the project root:

```bash
npx wrangler login

# 1. Create the D1 SQLite database (copy the printed database_id into wrangler.toml)
npx wrangler d1 create unilink-db

# 2. Create the R2 bucket for images, videos, voice notes, and PDFs
npx wrangler r2 bucket create unilink-media
```

Paste the `database_id` from step 1 into `wrangler.toml` under `[[d1_databases]]`.

---

## 2. Apply the D1 Database Schema

```bash
# Test locally first (optional):
npm run cf:db:migrate:local

# Apply to live Cloudflare D1:
npm run cf:db:migrate
```

On the very first request to the live app, UniLink automatically seeds the Nigerian universities, faculties, departments, courses, and initial sample campus data into D1.

---

## 3. Add Your Secrets

```bash
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ADMIN_PASSCODE
npx wrangler secret put RESEND_API_KEY
# Optional AI study helper:
npx wrangler secret put GEMINI_API_KEY
```

*(For `SESSION_SECRET`, generate a random string with `openssl rand -hex 32`.)*

If you use Resend for emails, make sure `unilink.ng` is verified in Resend (SPF/DKIM records added in Cloudflare DNS as **DNS only / Grey Cloud**).

---

## 4. Build & Deploy

```bash
npm run build
npm run cf:deploy
```

In the Cloudflare Dashboard (**Workers & Pages → unilink-app → Settings → Domains & Routes**), attach your custom domain **`unilink.ng`** (and `www.unilink.ng`). Cloudflare handles HTTPS/SSL and WebSockets automatically.

Verify health:
```bash
curl https://unilink.ng/api/health
```
You should see `"runtime": "cloudflare-workers"`, `"storage": "d1+r2"`, and `"realtime": "durable-objects"`.

---

## 5. Package Your Free Android `.apk` with PWABuilder

1. Go to **[pwabuilder.com](https://www.pwabuilder.com)** and enter `https://unilink.ng`.
2. Download the **Android** package (`.apk` for direct campus sharing, plus `.aab` saved for when you want Google Play later).
3. Copy the `assetlinks.json` content PWABuilder gives you into Cloudflare **Variables** (`ASSETLINKS_JSON`) or `wrangler.toml` and redeploy so Android opens UniLink full-screen without a browser bar.
4. Upload the `.apk` to your R2 bucket (or website) and share the direct download link with students.

---

## Local Development

- **AI Studio / Node preview:** `npm run dev` (still uses Express + local `.data/` store on port `3000`).
- **Local Cloudflare emulation:** `npm run build && npm run cf:dev` (runs Workers + local D1 + R2 + Durable Objects).
