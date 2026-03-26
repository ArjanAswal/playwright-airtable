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
- Airtable OAuth is the only authentication flow used.
- Start auth with `GET /api/auth/airtable/start`.
- On callback, backend stores Airtable tokens and sets an HTTP-only session cookie used for subsequent sync calls.
- `AUTH_DEFAULT_USER_ID` is only a bootstrap identifier for first-time local OAuth initiation before a cookie exists.

## Frontend setup
1. Start frontend:
   - `npm run dev:frontend`
2. Open `http://localhost:4200/airtable-integration`.

## Implemented backend endpoints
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
- Frontend relies on backend HTTP-only cookie session established by Airtable OAuth callback.
