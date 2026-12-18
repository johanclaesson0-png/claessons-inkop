# Claessons inköp

Familjens gemensamma inköpslista. Webbapp (PWA) på Vercel med Upstash Redis.

- `public/` – appen (ren HTML/CSS/JS, ingen byggprocess). `public/parse.js` är en kopia av `shared/parse.js`.
- `api/state`, `api/op` – appens API.
- `api/add` – enkel ingång för Siri-genvägar: `POST /api/add?key=…` med `{"text":"mjölk och ägg","by":"Johan"}`.
- `api/mcp` – MCP-server för Claude/ChatGPT: `https://<app>/api/mcp?key=…`.

Miljövariabler: `HOUSEHOLD_KEY` (familjekoden), `KV_REST_API_URL`, `KV_REST_API_TOKEN` (från Upstash-integrationen).

Lokalt: `node dev-server.mjs` och öppna `http://localhost:3000/#k=dev`.
