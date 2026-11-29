# NaukriSayAzadi – PSX Trading Signals Platform

- `public/` – the website (plain HTML/CSS/JavaScript, no build step). Cloudflare Pages output directory.
- `supabase/schema.sql` – database, security rules and calculations. Run once in Supabase SQL Editor.
- `supabase/make-admin.sql` – creates the first administrator.
- `tests/` – local tests (PostgreSQL 16 + a stand-in for Supabase's endpoints): `sh tests/run.sh`, then `python3 tests/ui.py` and `python3 tests/pwa.py`.
- Installable app: `public/manifest.webmanifest`, `public/sw.js`, `public/icons/`. After changing files, raise the cache name in `sw.js`.

Only edit `public/config.js` (Project URL and publishable key). Never commit a secret or service_role key.
