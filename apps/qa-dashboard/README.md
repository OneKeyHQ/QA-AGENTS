# OneKey QA Dashboard

Independent application under `apps/qa-dashboard`. This is the code-only self-hosted port of the QA regression workspace, including the Jira case library and structured Jira tables, folder management, drag ordering, batch execution, independent task results, and progress overview.

The public repository contains no live Jira descriptions, task snapshots, accounts, execution history, database dump, Google/Jira credentials, or company-specific runtime configuration.

## Deployment

Requirements: Docker/Compose, HTTPS reverse proxy, dedicated Google Workspace OAuth web client, a writable persistent SQLite volume, and offline backup storage. Deploy **one application replica** with SQLite WAL; do not share a SQLite file across separate hosts or scale replicas without a different database design.

1. Review the PR and merge through the existing repository process. The independent **QA Dashboard** workflow runs tests and a Docker build only when its paths change.
2. Ops can build from the reviewed commit:

   ```sh
   cd apps/qa-dashboard
   docker build -t qa-dashboard:local .
   cp .env.example .env
   mkdir -p content
   ```

   Or manually dispatch the **QA Dashboard** workflow from `main` after configuring the `qa-dashboard` GitHub environment. The publish job builds and pushes a commit-tagged **code-only** GHCR image. Configure package permissions as needed. It does not connect to a company server. Set `QA_DASHBOARD_IMAGE` for Compose to the verified image digest rather than a mutable tag. No secret or private data is needed to build the image.

3. Configure the following using Ops' secret manager or a permission-restricted `.env` (never commit it):

   | Setting | Purpose |
   | --- | --- |
   | `PUBLIC_ORIGIN` | Exact HTTPS deployment origin, without a path |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Dedicated Google OAuth web client |
   | `ALLOWED_EMAIL_DOMAIN` | Google Workspace domain |
   | `QA_ALLOWED_EMAILS` | Explicit comma-separated authorized QA emails |
   | `QA_ADMIN_EMAILS` | Explicit subset allowed to manage the case library |
   | `QA_SESSION_IDLE_DAYS`, `QA_SESSION_ABSOLUTE_DAYS` | Idle and maximum session durations |
   | `JIRA_WEB_BASE` | Jira Cloud web origin; also enables Jira links |
   | `JIRA_API_BASE`, `JIRA_PROJECT_KEY`, `JIRA_TEST_TYPE_ID`, `JIRA_READ_TOKEN` | Optional scoped read-only Jira integration. The API base is the Atlassian scoped Jira API URL; the token must have only necessary read scopes. Restricted Jira issues are not imported. Leave token empty until authorized. |
   | `QA_LEGACY_MEMBER_MAP_JSON` | Explicit privately verified mapping of Google email to imported historical member ID (only when migrating) |

   Register the authorized redirect URI as `${PUBLIC_ORIGIN}/api/auth/callback`. Use exact HTTPS origin, verified Workspace email/hosted domain, and the explicit QA allowlist; the domain by itself is insufficient. Session cookies are secure, HttpOnly, SameSite=Lax. OAuth uses state, nonce and PKCE. Server-side session identity determines the API role, never headers supplied by the browser.

4. Run `docker compose up -d`. Compose binds localhost:3000 and keeps the database in a named persistent volume. Route the HTTPS reverse proxy to that port; ensure TLS, restrict access to the approved corporate audience, and do not expose the container port directly. `GET /healthz` is a minimal health probe. Actual Google login is verified in staging after Ops supplies the client and DNS. No live credentials are included.

## Migrate the existing workspace (separate private handoff)

**Deploying this code alone starts with an empty library.** To preserve the current workspace, prepare an authorized consistent export of its existing database and a matching private legacy content bundle. Do not commit either to this repository or store them in the container image or public CI artifacts.

Required data export format `onekey-qa-legacy-d1-v2`:

```json
{
  "format": "onekey-qa-legacy-d1-v2",
  "counts": {"members":0,"runs":0,"run_snapshot_parts":0,"qa_library_tree":0,"qa_library_cases":0,"results":0,"result_history":0,"assignments":0},
  "tables": {"members":[],"runs":[],"run_snapshot_parts":[],"qa_library_tree":[],"qa_library_cases":[],"results":[],"result_history":[],"assignments":[]}
}
```

This is a schema illustration, not an importable live export: a real export must include exactly one directory tree, every row, complete JSON/parts, and the verified counts. For migration of previous source-format tasks, also privately mount the matching `data.json`, `device-scope.json`, `allocation.json`, `designs.json`, `display-config.json`, optional `designs/*.png`, and `captured-documents.json` under `content/`. They supply the exact historical catalog, display overlays and rich-content captures. They are loaded from the private mount, not from Git. The server refuses to start with legacy runs and no matching catalog. Captures are never served as static files.

Use an **empty staging database**, with no active application instance or login flows while importing. For local validation:

```sh
# after npm ci, on a trusted operator host
node company/import-legacy.mjs --file /secure/source-export.json --db /secure/staging.sqlite
node company/import-legacy.mjs --file /secure/source-export.json --db /secure/staging.sqlite --apply
```

The first command dry-runs and rolls back. The second writes atomically. It rejects incomplete/truncated rows, missing compressed snapshot parts, incompatible schemas, active cases without a directory, cycles, count mismatches, foreign-key errors, and nonempty targets. Archived associations can legitimately point to removed folders. Imported run IDs, scenario IDs, task classification, ownership, versions, checks, assignments, results, and history stay intact. Configure the approved member mapping before those users first sign in; never guess identities from display names.

Use the staging SQLite file and private content mount with the reviewed image. Test authorized/unauthorized sign-in, directory/case counts, representative rich Jira tables, original links, task progress and past results, execution writes, large 250-case snapshots, batch operations, and relaunch persistence. Verify that actual Jira sync is available only after read-only authorization.

Before production cutover, take a final consistent source export after writers are paused, compare staged import counts and checks, back up the destination, and agree on the switch with QA. Keep the original hosted workspace intact until company QA accepts the migrated instance. Never blindly restore an older dump over a populated destination. Use encrypted/off-host backups and retain a rollback image and database snapshot. SQLite WAL backups must use an online backup or a clean shutdown and include the complete database state.

## Local tests

```sh
npm ci --ignore-scripts
npm test
```

Tests use synthetic fixtures, simulated Google claims, and isolated SQLite databases; they do not log in to real accounts, call Jira, or modify the hosted QA workspace. The newest UI uses lightweight version-checked state polling for library tasks, lazy legacy content, and progressive case-list rendering.
