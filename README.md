# RCS Test Console (Phase 1)

A test application that sends RCS text and media messages from an agent-side web UI via the **Vonage Messages API** and receives customer replies through **webhooks**.

Phase 1 focuses on agent ↔ customer bidirectional text and rich media messaging. Phase 2 is planned to add LLM-based auto-replies (e.g. Google Gemini) to evolve the console into a chatbot.

---

## Overview

- **Purpose**: Verify RCS send/receive behavior end-to-end on a real test device before building a production chatbot.
- **Agent side**: A React web console with login, a conversation view, message composer, customer number settings, and a raw webhook log.
- **Customer side**: A real RCS-capable test device (sender ID and test device are assumed to be already provisioned in the Vonage dashboard).
- **Webhook exposure**: Cloudflare Tunnel provides a public HTTPS URL for local development.

Key features:

- Send RCS text messages from the browser (max 3072 characters).
- Send RCS image (JPG/PNG), video (MP4/WebM/M4V), and PDF attachments from the browser.
- Display inbound media (image, video, audio, file) inline in the conversation.
- Receive inbound messages via the Vonage Inbound Message webhook.
- Track delivery status (`submitted` → `delivered`, `rejected`, etc.) via the Message Status webhook.
- Set/change the customer destination number from the UI (no need to hardcode it in `.env`).
- Simulate inbound messages locally when no device is available (`ENABLE_INBOUND_SIMULATION=true`).
- Optional auto-reply echo for smoke testing (`AUTO_REPLY_ON_INBOUND=true`).
- Simple cookie-based login gate for the agent console (`DEMO_GATE_USER` / `DEMO_GATE_PASS`).

---

## Architecture

```
┌──────────────────────┐        HTTPS (webhooks)       ┌──────────────────────┐
│  Customer RCS device │ ────────────────────────────▶ │  Cloudflare Tunnel   │
└──────────────────────┘                                └──────────┬───────────┘
           ▲                                                       │
           │ RCS (Vonage Messages API)                             │ forwards
           │                                                       ▼
┌──────────┴───────────┐        send / receive          ┌──────────────────────┐
│  Vonage Messages API │ ◀────────────────────────────▶ │  Express server      │
└──────────────────────┘                                │  (Node.js, port 3000)│
                                                        │                      │
┌──────────────────────┐        JSON API / polling      │  /api/*              │
│  Agent web console   │ ◀────────────────────────────▶ │  /webhooks/*         │
│  (React + Vite)      │                                │  /_/health           │
└──────────────────────┘                                └──────────────────────┘
```

### Components

| Layer | Path | Responsibility |
| --- | --- | --- |
| Backend entry | `server/index.js` | Express app, static hosting of `dist/`, `/_/health`, VCR port support |
| Config | `server/config.js` | Loads `.env`, normalizes numbers, resolves private key path, builds webhook URLs |
| Vonage client | `server/vonageClient.js` | JWT auth client (Application ID + private key) |
| Send | `server/send.js` | Sends RCS text/media through the Messages API and records the outbound message |
| Media | `server/media.js` | Upload validation (MIME/extension), local storage under `uploads/`, public `/media/*` URLs |
| Webhooks | `server/routes/webhooks.js` | Handles `POST /webhooks/inbound-message` and `POST /webhooks/message-status` |
| API | `server/routes/api.js` | Auth, config, messages, media upload/send, inbound media proxy, customer number |
| Auth | `server/auth.js` | In-memory cookie sessions (`rcs_session`, 8h TTL) |
| Signature check | `server/verifySignature.js` | Optional webhook JWT verification when a signature secret is set |
| Store | `server/store.js` | In-memory messages (max 300) and raw events (max 100) |
| Frontend | `src/App.jsx`, `src/styles.css` | Login, chat UI, media composer, customer number panel, webhook log |
| Dev proxy | `vite.config.js` | Proxies `/api`, `/webhooks`, and `/media` from Vite (5173) to Express (3000) |

### Data flow

**Outbound**

1. Agent types a message in the React UI and clicks **Send RCS**.
2. `POST /api/messages` → `sendRcsText()` → Vonage Messages API.
3. The message is added to the in-memory store with status `submitted`.
4. Vonage calls the Status webhook (`POST /webhooks/message-status`) and the stored status is updated.

**Outbound media**

1. Agent selects an image/video/PDF and clicks **Send media**.
2. `POST /api/media` stores the file under `uploads/` and returns a public `/media/<file>` URL.
3. `POST /api/messages/media` → `sendRcsMedia()` → Vonage Messages API (`image`, `video`, or `file`).
4. Vonage fetches the public media URL, so it must be reachable over HTTPS (`PUBLIC_BASE_URL` or the VCR URL).

**Inbound**

1. Customer replies on the RCS device.
2. Vonage calls `POST /webhooks/inbound-message`.
3. The payload is normalized (`server/normalize.js`) and stored; media metadata is kept.
4. The React UI polls `GET /api/messages` every 2 seconds and renders text or media.
5. Inbound media from Vonage is proxied through `GET /api/media/inbound` so it also works with Enhanced Inbound Media Security.

> **Webhook HTTP method: both Inbound Message and Message Status endpoints are `POST`.** They are registered as `router.post(...)` in `server/routes/webhooks.js`, and the server returns `200` with `{ "ok": true }` so Vonage does not retry.

### Rich media notes

- Outbound types: `image` (JPG/PNG), `video` (MP4/WebM/M4V), `file` (PDF). RCS `audio` is **inbound-only** via the Vonage Messages API.
- Uploaded files are stored under `UPLOAD_DIR` (default `./uploads`) and served at `/media/<file>` with `MAX_UPLOAD_MB` (default 25 MB) as the size limit.
- Vonage requires a publicly reachable HTTPS media URL. Locally, set `PUBLIC_BASE_URL` to your Cloudflare Tunnel URL (or deploy to VCR).
- On VCR the local filesystem is ephemeral: uploaded media disappears on redeploy or restart. For durable media, use object storage (S3/GCS) and send the public URL.
- Inbound media is proxied through `/api/media/inbound?url=...`, which only allows HTTPS `*.vonage.com` / `*.nexmo.com` hosts and adds JWT/Basic auth when needed.

---

## Requirements

- Node.js 24 (or a recent LTS)
- A Vonage account with:
  - An Application with the **Messages** capability enabled
  - RCS sender ID provisioned
  - An RCS-capable test device
- [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) (`cloudflared`)

---

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Create `.env`

```bash
cp .env.example .env
```

Fill in the values (verify them in the Vonage dashboard):

```dotenv
# Server
PORT=3000
PUBLIC_BASE_URL=https://your-tunnel.trycloudflare.com

# Vonage application / Messages API
VONAGE_APPLICATION_ID=00000000-0000-0000-0000-000000000000
VONAGE_API_KEY=12345678
VONAGE_API_SECRET=your_api_secret
# VONAGE_API_SIGNATURE_SECRET=your_signature_secret

# Private key path (relative to the project root or absolute)
VONAGE_PRIVATE_KEY_PATH=./keys/private.key

# RCS sender ID (optional initial customer number)
RCS_SENDER_ID=YourAgentName
# CUSTOMER_NUMBER=819012345678

# Demo cookie auth (set both to enable login)
DEMO_GATE_USER=demo
DEMO_GATE_PASS="change-me"
# SESSION_COOKIE_NAME=rcs_session

# Development flags
ENABLE_INBOUND_SIMULATION=true
AUTO_REPLY_ON_INBOUND=false
```

Notes:

- `CUSTOMER_NUMBER` is optional. The customer number can be set from the web UI and is kept in memory; `.env` is only used as the initial value.
- `DEMO_GATE_USER` and `DEMO_GATE_PASS` must **both** be set to enable the login screen. If either is empty, the console is open (a warning is logged at startup).
- If the password contains `#`, always wrap it in quotes, e.g. `DEMO_GATE_PASS="your#password"`. `dotenv` treats an unquoted `#` as the start of a comment, so unquoted `your#password` is loaded as `your`.
- Set `VONAGE_API_SIGNATURE_SECRET` to enforce webhook signature verification. Without it, verification is skipped.

### 3. Place the private key

```bash
mkdir -p keys
# Put the private key downloaded from the dashboard at keys/private.key
```

`.env`, `keys/`, and `private.key` are excluded by `.gitignore`. **Never push them to a Git remote.**

### 4. Start the app

Development (Express + Vite with HMR):

```bash
npm run dev
```

- UI: <http://localhost:5173>
- API / Webhooks: <http://localhost:3000>

Production-like build:

```bash
npm run build
npm start
# UI is also served at http://localhost:3000
```

---

## Testing with Cloudflare Tunnel

Vonage webhooks must reach a public **HTTPS** URL. Use Cloudflare Tunnel to expose your local server.

### 1. Start the app

```bash
npm run dev
# or: npm run build && npm start
```

Make sure Express is listening on port `3000` (or set `PORT` and adjust the tunnel URL accordingly).

### 2. Start Cloudflare Tunnel

In a separate terminal:

```bash
cloudflared tunnel --url http://localhost:3000
```

Look for a line like:

```
Your quick Tunnel has been created! Visit it at:
https://random-words-1234.trycloudflare.com
```

> Quick tunnels get a new random URL on each launch. If the URL changes, update both `PUBLIC_BASE_URL` and the Vonage dashboard webhooks.

### 3. Register webhooks in the Vonage dashboard

1. Open <https://dashboard.vonage.com> → **Applications** → your application.
2. Enable the **Messages** capability.
3. Set the two webhook URLs (**both are `POST`**):

| Field | URL |
| --- | --- |
| Inbound URL | `https://random-words-1234.trycloudflare.com/webhooks/inbound-message` |
| Status URL | `https://random-words-1234.trycloudflare.com/webhooks/message-status` |

4. Save the application.

The same URLs are shown in the UI under **Webhook setup** (derived from `PUBLIC_BASE_URL`).

### 4. Verify connectivity

```bash
# Health check through the tunnel
curl https://random-words-1234.trycloudflare.com/_/health
# => {"status":"ok"}

# Simulate a Vonage POST to the inbound webhook
curl -X POST https://random-words-1234.trycloudflare.com/webhooks/inbound-message \
  -H 'Content-Type: application/json' \
  -d '{"channel":"rcs","message_type":"text","from":"819012345678","to":"YourAgentName","text":"hello from curl","message_uuid":"test-1","timestamp":"2026-01-01T00:00:00.000Z"}'
# => {"ok":true}
```

### 5. End-to-end test procedure

1. Open the UI (e.g. <http://localhost:3000> or the Vite URL), sign in with `DEMO_GATE_USER` / `DEMO_GATE_PASS`.
2. Set the **Customer number** in the side panel (E.164 without `+` or `00`, e.g. `819012345678`) and click **Save**.
3. Type a message and click **Send RCS**. Confirm it arrives on the test device.
4. Watch the status badge change from `submitted` to `delivered` as the Status webhook arrives.
5. Reply from the test device. The message should appear under **Conversation** and the raw payload under **Webhook log**.
6. If you have no device, use **Simulate inbound** (requires `ENABLE_INBOUND_SIMULATION=true`) to inject a fake customer reply.

### Troubleshooting

| Symptom | Checks |
| --- | --- |
| No inbound webhook | Tunnel running? URL matches the dashboard exactly? Dashboard shows `POST`? |
| `401 invalid_signature` | `VONAGE_API_SIGNATURE_SECRET` must match the dashboard's signature secret. Unset it to skip verification during local tests. |
| No status updates | Status URL registered? `200` returned by `/webhooks/message-status`? |
| Send fails with private key error | `VONAGE_PRIVATE_KEY_PATH` correct and the file exists? |
| Login screen does not appear | Both `DEMO_GATE_USER` and `DEMO_GATE_PASS` set? Restart the server after editing `.env`. |
| `invalid_credentials` | Check username/password typos. If the password contains `#`, quote it in `.env` as `DEMO_GATE_PASS="your#password"` and restart the server. |

---

## Deploy to Vonage Cloud Runtime (VCR)

The repo includes a VCR manifest (`vcr.yml`), a build script (`build.sh`), and `.vcrignore` (excludes `.env`, `keys/`, `node_modules/`).

### Prerequisites

- VCR CLI installed (`vcr --version`) and configured (`vcr configure`).
- The Vonage Application in `vcr.yml` (`application-id`) is the same one used by the Messages API.

### Application credentials

VCR injects `VCR_PORT`, `VCR_PRIVATE_KEY`, `VCR_API_APPLICATION_ID`, `VCR_API_ACCOUNT_ID`, `VCR_API_ACCOUNT_SECRET`, and `VCR_INSTANCE_PUBLIC_URL` automatically. The app reads `VCR_PRIVATE_KEY`, so you do **not** need to upload the private key as a secret (`PRIVATE_KEY` is a reserved name in the VCR manifest).

If the deploy fails with `apiApplicationId: credentials not found for application`, the application was not created through VCR. Generate the key pair once:

```bash
vcr app generate-keys --app-id 12eaadf6-6888-4057-8d1e-03368c3811c5
```

Then redeploy. The console password is the only secret you normally manage:

```bash
vcr secret create --name DEMO_GATE_PASS --value "your-console-password"
# or update it if it already exists
vcr secret update --name DEMO_GATE_PASS --value "your-console-password"
```

> `vcr app generate-keys` rotates the application key pair. The local `private.key` then stops working for JWT auth. To keep local development working, set `VONAGE_AUTH_MODE=api_key` in `.env` (uses `VONAGE_API_KEY` / `VONAGE_API_SECRET`) or issue a new key pair and update both local and VCR consistently. VCR deployments keep the default JWT mode.

### Deploy

```bash
vcr deploy --project-name rcs-test-app --instance-name dev
```

`build.sh` forces a full install (`npm ci --include=dev`) because VCR builds with `NODE_ENV=production`, runs `npm run build`, then prunes dev dependencies from the runtime image.

### After deploy

1. Copy the instance URL from the deploy output, e.g. `https://rcs-test-app-dev.<region>.runtime.vonage.cloud`.
2. Update the Vonage Dashboard webhooks (both `POST`):
   - Inbound URL: `https://<vcr-url>/webhooks/inbound-message`
   - Status URL: `https://<vcr-url>/webhooks/message-status`
3. Verify:
   ```bash
   curl https://<vcr-url>/_/health
   # => {"status":"ok"}
   ```
4. Open the console, sign in, set the customer number, and run the E2E test from the Cloudflare section.

> `PUBLIC_BASE_URL` is not required on VCR: the app falls back to the injected `VCR_INSTANCE_PUBLIC_URL`, so the webhook URLs shown in the UI follow the VCR URL automatically.

### PoC limitations on VCR

- Sessions, messages, and the customer number are **in memory**. A restart/redeploy clears them, and more than one replica would split state (`vcr.yml` sets `max-scale: 1`).
- `DEMO_GATE_PASS` is compared in plain text; use the Plan 2 hardening checklist before production.
- VCR injects `API_ACCOUNT_ID` / `API_ACCOUNT_SECRET`; the app only uses them for config display, while Messages API auth uses the application ID + private key JWT.

---

## API

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/config` | Public | Non-secret config, webhook URLs, auth state |
| GET | `/api/auth/me` | Public | Current session state |
| POST | `/api/auth/login` | Public | `{ "user", "pass" }` → sets session cookie |
| POST | `/api/auth/logout` | Public | Destroys the session |
| GET | `/api/messages` | Public | Message history and raw webhook events |
| POST | `/api/messages` | Required | `{ "text": "..." }` → send RCS text |
| POST | `/api/media` | Required | `multipart/form-data` with `file` → store and return `{ url, path, type, ... }` |
| POST | `/api/messages/media` | Required | `{ "url", "type", "fileName", "mimeType", "size" }` → send RCS media |
| GET | `/api/media/inbound` | Required | Proxy inbound Vonage media (`?url=https://...vonage.com/...`) |
| GET | `/api/customer` | Public | Current customer number |
| POST | `/api/customer` | Required | `{ "customerNumber": "..." }` → set destination |
| POST | `/api/simulate-inbound` | Public (flag-gated) | `{ "text": "..." }` → inject a fake inbound message |
| POST | `/webhooks/inbound-message` | Vonage | Inbound Message webhook |
| POST | `/webhooks/message-status` | Vonage | Message Status webhook |
| GET | `/_/health` | Public | Health check (Vonage Cloud Runtime) |

---

## Security notes

This is a **demo** application. Before production use, consider:

- Hashing passwords (bcrypt/argon2) instead of plain comparison.
- Persisting sessions in a shared store (Redis) and rotating secrets.
- CSRF protection for cookie-authenticated state-changing endpoints.
- Rate limiting and stricter input validation.
- Always keeping `.env`, `keys/`, and `private.key` out of version control.

---

## Notes

- Messages are kept in memory and are lost on server restart.
- Uploaded media is stored on local disk (`uploads/`). On VCR this is ephemeral; use object storage for durable media.
- `AUTO_REPLY_ON_INBOUND=true` echoes inbound text messages (useful for smoke tests).
- On Vonage Cloud Runtime, `VCR_PORT`, `VCR_PRIVATE_KEY`, `VCR_API_APPLICATION_ID`, `VCR_API_ACCOUNT_ID`, `VCR_API_ACCOUNT_SECRET`, and `VCR_INSTANCE_PUBLIC_URL` are injected automatically and used when the `VONAGE_*` equivalents are not set.
- **Phase 2**: insert LLM response generation between inbound handling in `server/routes/webhooks.js` and sending in `server/send.js` (e.g. call Google Gemini, then `sendRcsText(reply)`).
