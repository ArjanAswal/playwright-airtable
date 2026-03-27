# Airtable Scraping Workflow

## Why cookie-based scraping exists
- Airtable row activity endpoint `/readRowActivitiesAndComments` is an internal web endpoint.
- OAuth tokens from the public API flow are not accepted by that endpoint.
- Browser session cookies are required for revision scraping.

## Current UI flow
1. Connect Airtable session.
2. Click `Refresh Bases`.
3. The app auto-selects first base and first entity.
4. Rows are loaded automatically for the selected entity.
5. In scraper panel, run browser login and optional MFA only when prompted.
6. Validate cookies.
7. Sync revisions.
8. Click any row to open modal and inspect complete row data + revision history.

## Important behavior updates
- There is no separate `Load rows` action anymore.
- `Sync` returns latest DB rows and grid updates immediately after upsert.
- Scraper controls are vertical and compact for easier scanning.
- Row modal hides `Attachment Summary` and renders object-like values (for example Assignee) in readable key/value lines.

## Security notes
- Credentials are entered by user at runtime and used in-memory for browser automation.
- Passwords are not persisted by backend flows.
- Cookie validity is checked before revision sync; invalid cookies require re-authentication.
