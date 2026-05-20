# 🍯 DecoyDNA

**Honey File Canary Token System** — Blue-team breach detection via decoy files that phone home when attackers open them.

## Features

- 5 realistic decoy file types: HTML, PDF, XLSX, DOCX, ENV
- Multi-layer beaconing: OpenAction / invisible link annotations / WebRTC real-IP leak / fetch + image fallbacks
- GeoIP via ip-api.com (free, no key), VPN/proxy/hosting detection
- Realtime Socket.io alerts pushed to the dashboard
- Per-token breach **trail** (timeline + travel map)
- Risk classification: `low` / `medium` / `high` / `critical`
- CSV export, filter by token / country / risk / date range

## Quick Start (no Docker)

```bash
# 1. Install deps
cd backend && npm install
cd ../frontend && npm install

# 2. Postgres — already running? Otherwise:
sudo service postgresql start
sudo -u postgres psql -c "CREATE DATABASE decoydna;"
sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD 'password';"

# 3. Prisma
cd ../backend
npx prisma generate
npx prisma db push

# 4. Run both
cd ..
bash start.sh
# Frontend: http://localhost:3000
# Backend:  http://localhost:3001
```

## Expose beacon publicly (ngrok)

```bash
ngrok http 3001
# copy the https URL, e.g. https://abc123.ngrok.io
# set in backend/.env:
#   BEACON_BASE_URL=https://abc123.ngrok.io
# restart the backend
```

## Architecture

```
┌──────────┐  JWT   ┌──────────────┐  Socket.io  ┌────────────┐
│ React UI │ ─────▶ │ Express API  │ ──────────▶ │ Dashboard  │
└──────────┘        └──────────────┘             └────────────┘
                        │
                        ▼
                  PostgreSQL (Prisma)
                        ▲
                        │
 attacker opens file    │
       ▼                │
 /beacon/:tokenId ──────┘   +  WebRTC / fingerprint POST
```

## License

Blue-team educational / authorized use only.
