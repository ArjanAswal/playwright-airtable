# Architecture and Data Flow

This document describes the project architecture and the end-to-end flow for OAuth, Playwright-based scraping, and sync.

## System overview
- Frontend: Angular app for Airtable integration and sync controls.
- Backend: Express + TypeScript API handling OAuth, Airtable API reads, browser-automation auth, and Mongo persistence.
- Storage: MongoDB collections for integration state, pages, and revisions/comments.

## Why Playwright scraping is needed
- Airtable row activity/comments endpoint (`/readRowActivitiesAndComments`) is a private web endpoint.
- Airtable OAuth access tokens from the public API cannot call that private endpoint.
- A valid Airtable browser session cookie is required, so the backend can automate login via Playwright and reuse session cookies for revision sync.

## OAuth flow
1. User starts OAuth from frontend.
2. Frontend opens backend route `GET /api/auth/airtable/start`.
3. Backend generates OAuth state and redirects to Airtable authorization.
4. Airtable redirects back to `GET /api/auth/airtable/callback`.
5. Backend exchanges code for tokens and stores integration details in Mongo.
6. Backend sets an HTTP-only session cookie so later sync calls are linked to the authenticated integration.
7. Frontend can check current auth with `GET /api/auth/airtable/me`.

## Sync flow (API data)
1. Frontend requests bases with `POST /api/sync/bases`.
2. Frontend requests tables with `POST /api/sync/tables` and selected base ID.
3. Frontend triggers entity sync (`POST /api/sync/tickets` or `POST /api/sync/users`).
4. Backend calls Airtable API and handles offset-based pagination until exhausted.
5. Backend upserts normalized records into `airtable_pages`.
6. Backend returns the latest records so frontend updates the grid immediately.

## Playwright scraping flow (revisions/comments)
1. User provides Airtable browser credentials at runtime in scraper panel.
2. Backend runs browser automation flow (`airtable-browser-automation.service.ts`) to authenticate.
3. Optional MFA is completed only when prompted by Airtable.
4. Backend validates revision cookies and stores only required session context.
5. Revision sync uses cookie-authenticated requests to scrape row activities/comments.
6. Parsed revision/comment data is stored in revision/comment collections.
7. Frontend row modal displays full row payload plus revision history.

## Frontend behavior notes
- Refreshing bases auto-selects first base and first entity.
- Rows are loaded automatically after entity selection.
- No separate manual "load rows" step is needed.
- Sync response contains newest DB state and refreshes grid directly.

## Security and operational notes
- User credentials for browser automation are handled in-memory for runtime login.
- Password values are not persisted by backend flows.
- Revision scraping is gated by cookie validity; expired cookies require re-authentication.
- OAuth session is maintained through backend-issued HTTP-only cookie.
