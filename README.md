# Sredio Airtable Integration Starter

## Stack
- Node.js v22
- Backend: Express + TypeScript + MongoDB
- Frontend: Angular 19 + Angular Material + Material Icons + AG Grid/Charts

## Folders
- `backend`: Airtable OAuth, API client, pagination and manual sync endpoints.
- `frontend`: Angular integration UI to connect Airtable and trigger sync.

## Backend setup
1. Copy `backend/.env.example` to `backend/.env` and fill Airtable and Mongo credentials.
2. Install dependencies:
   - `npm install`
3. Start MongoDB in Docker:
   - `docker compose up -d mongo`
3. Start backend:
   - `npm run dev:backend`

## Authentication Context
- API routes use JWT user context (`sub` claim becomes `userId`).
- Pass token via `Authorization: Bearer <jwt>` or rely on auth cookie.
- For local development, `AUTH_ALLOW_DEV_FALLBACK=true` enables:
   - `POST /api/auth/airtable/dev-login` to issue a dev token/cookie.
   - fallback to `AUTH_DEFAULT_USER_ID` when no token is present.
- For production, set `AUTH_ALLOW_DEV_FALLBACK=false` and provide IdP-issued JWTs.

## Frontend setup
1. Start frontend:
   - `npm run dev:frontend`
2. Open `http://localhost:4200/airtable-integration`.

## Implemented backend endpoints
- `POST /api/auth/airtable/dev-login` (development only)
- `GET /api/auth/airtable/start`
- `GET /api/auth/airtable/me`
- `GET /api/auth/airtable/callback`
- `POST /api/sync/bases` with `{}`
- `POST /api/sync/tables` with `{ baseId }`
- `POST /api/sync/tickets` with `{ baseId, tableIdOrName }`
- `POST /api/sync/users` with `{ baseId }`

## Notes
- Airtable records use offset-based pagination until no offset is returned.
- Ticket/User records are upserted into `airtable_pages` collection.
- Frontend stores dev token in `localStorage` key `sredio_auth_token` and sends it as Bearer token.
