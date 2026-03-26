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
3. Start backend:
   - `npm run dev:backend`

## Frontend setup
1. Start frontend:
   - `npm run dev:frontend`
2. Open `http://localhost:4200/airtable-integration`.

## Implemented backend endpoints
- `GET /api/auth/airtable/start?userId=...`
- `GET /api/auth/airtable/callback`
- `POST /api/sync/bases` with `{ userId }`
- `POST /api/sync/tables` with `{ userId, baseId }`
- `POST /api/sync/tickets` with `{ userId, baseId, tableIdOrName }`
- `POST /api/sync/users` with `{ userId, baseId }`

## Notes
- Airtable records use offset-based pagination until no offset is returned.
- Ticket/User records are upserted into `airtable_pages` collection.
