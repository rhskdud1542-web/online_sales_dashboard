# HOONJANG ONLINE - Cloud Deployment

## Current Status

Cloud storage and administrator login are implemented and locally tested.
The production build passed. On 2026-10-15, 3,081 sales item rows, 46 upload records and one price correction were imported into Supabase and their full payloads verified against the local ledgers.
Effective October KPIs, daily results and channel totals also matched. Local source files remain unchanged and a private pre-import backup exists.
The local app now uses Supabase through a private .env.local file. Administrator sign-in and authenticated dashboard rendering were verified locally. Vercel deployment verification is still required.
Do not use the older 20261015-164013 source archive; it predates authentication and cloud storage.

## Database Setup

Run these SQL files in the Supabase project's SQL Editor, in order:

1. supabase/migrations/002_hoonjang_cloud_storage.sql
2. Register the administrator using the private 003_register_hoonjang_admin.sql file on the original computer (not bundled because it contains the administrator email).
3. supabase/migrations/004_transactional_storage.sql

002, 003 and 004 were already run for the current project. Do not repeat the initial data import.
Do not run the legacy 001 schema to configure this application.
Application tables and storage functions are server-only. Browser and authenticated-user roles cannot directly read them.

## Vercel Settings

- Framework: Next.js
- Root Directory: extracted source root
- Install Command: pnpm install --frozen-lockfile
- Build Command: pnpm build
- Output Directory: default Next.js setting

Set these four environment variables privately in Vercel, then deploy:

```text
SALES_STORAGE=supabase
NEXT_PUBLIC_SUPABASE_URL=<project API URL>
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key>
SUPABASE_SECRET_KEY=<secret key, server only>
```

Never prefix the secret key variable with NEXT_PUBLIC_. Never include secrets in GitHub or a ZIP.
Cloud deployments refuse local-file storage when SALES_STORAGE is missing.
The archive uses the default .next build directory, separate from the local .next-local server.

## Private Data Import

Data is deliberately NOT included in the deployment archive.
On the original computer, scripts/migrate-cloud.cjs reads the private .env.cloud.local setup file.
Run --check first. After SQL setup, --apply backs up all five local ledgers and imports them in one database transaction.
The import refuses to overwrite a nonempty cloud database and verifies full payloads, not just totals.
Keep uploads paused during import. Existing item UUIDs are retained so corrections and manual claims remain linked.
Local storage stays active until cloud verification is complete; it is never silently used as a cloud fallback.

The five private source ledgers are:

- sales-dashboard.json: orders, upload records, original rows, errors
- product-mappings.json: mappings and history
- sales-price-corrections.json: price changes and history
- manual-claims.json: manual claims and history
- confirmed-fees.json: confirmed fees and settlements

## Verification Before Daily Use

1. Confirm imported counts, monetary totals, per-platform/day results and adjustment history.
2. Sign in using the registered Supabase administrator; no public sign-up UI is provided.
3. Verify logged-out pages redirect and private APIs/downloads deny access.
4. Test upload, repeated upload, price correction, claim, mapping, fee change and logout.
5. Revisit after redeployment to confirm database persistence.
6. Check upload limits in the selected Vercel plan; split large batches instead of repeatedly retrying.

Storage reads a consistent snapshot of the ledgers. Writes use revision checks and one atomic database transaction.
Simultaneous reads share an in-flight request but receive independent snapshot copies; completed reads are not cached. Transient read failures retry up to three attempts. Writes are never automatically retried.
Apply `supabase/migrations/005_incremental_sales_storage.sql` after 004 before using the updated uploader. It installs a private incremental writer without rewriting existing rows. Sales uploads send only inserted/changed rows and explicit removed IDs, with the existing all-collection revision checks and atomic rollback. Non-sales ledgers keep their existing storage contract.
If full-snapshot SQL aggregation times out (57014), reads switch to bounded pages with revision checks before/after. Concurrent changes restart the read; a mixed-version snapshot is never accepted. Large-history filtered aggregation remains a future scaling step.
Daily uploads now bypass the full snapshot: they query same-channel order/item identifiers (and date fallback rows), apply the existing occurrence-based matching rules, and commit one incremental transaction. Product mapping preview reads only mapping records. Date replacement loads only affected source rows and upload records. Reads verify all ledger revisions before/after, and writes still reject stale revisions without automatic retries.
The main dashboard fetches compact fields for the selected/comparison periods, required weekly baselines and full chart month; it omits raw rows and buyer details. It reuses existing formulas and cost/correction/claim application rather than changing financial definitions. Each paginated query has at most three pages in flight. Metadata product choices also omit source/customer fields. These improvements require no migration beyond the already-installed 005. Database-side pre-aggregated reporting remains future work.
Do not claim unlimited volume or zero downtime.

## Archive Safety

The ZIP excludes customer data, original Excel files, secrets, backups, logs, dependencies and Windows startup files.
Keep local backups private. Review Supabase backup retention for the selected plan and arrange periodic private backups.

## References

- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/getting-started/api-keys
- https://supabase.com/docs/guides/auth/server-side/advanced-guide
- https://vercel.com/docs/functions/limitations
