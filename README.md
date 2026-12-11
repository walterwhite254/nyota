# NYOTA Fund Kenya — Phase 3 clone

Local clone of <https://nyotafund.work>. The page is served locally and every
`/api/*` request is proxied to the real backend at
<https://api.nyotafund.work>, so registrations and M-Pesa payment prompts are
handled by the production service.

## Run

```bash
npm start        # or: node server.js
```

Open <http://localhost:3050>.

## Public deployment

- Live URL: <https://nyota-fund.chemical-string-5cb.workers.dev>
- Hosted on Cloudflare Workers with static assets; `worker.js` proxies `/api/*`
  to the real backend with the allowed `Origin` header.
- Deployed to a temporary Cloudflare account — claim it within 60 minutes:
  <https://dash.cloudflare.com/claim-preview?claimToken=wAwcij5apBBZuInNWYxRk0q-g0FHH0JF938OvFWjAPQ>
- Redeploy: `WRANGLER_HIDE_BANNER=true bunx wrangler deploy --temporary`

## Real backend

The production API only allows the `nyotafund.work` origins (CORS), so
`server.js` forwards `/api/*` server-side with `Origin: https://nyotafund.work`
and returns the upstream response unchanged.

- Default target: `https://api.nyotafund.work`
- Override: `API_TARGET=https://api.example.com npm start`
- Offline demo: `MOCK=1 npm start` (in-memory payments auto-confirm after 6s)

## Files

- `public/index.html` — the live page (inline CSS, all screens and modals).
- `public/app.js` — the live client script; `API_BASE` uses same-origin `/api` when hosted locally.
- `server.js` — static file server plus real-backend proxy / offline mock.
- `worker.js` + `wrangler.jsonc` — Cloudflare Workers deployment (assets + API proxy).

## Verify

```bash
curl http://localhost:3050/api/health
# {"status":"ok","provider":"megapay","timestamp":"..."}
```

## Notes

- Fonts load from Google Fonts; the page falls back to system fonts offline.
- When deployed to a non-local host, `app.js` talks directly to `https://api.nyotafund.work/api`.
- `POST /api/payment/initiate` sends a real STK push to the supplied phone number.
