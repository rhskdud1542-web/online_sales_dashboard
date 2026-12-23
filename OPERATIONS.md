# Profit, Promotions and Agenda

## Routes

The main dashboard uses three large-number KPIs with compact daily sparklines: selected-period net sales,
sales on the day before the selected end date, and selected-period unique orders. The previous-day KPI's
sparkline uses exactly seven dates ending on that day, with the same platform/product/status/region filters.
Its date range is separate and explicit; no trend points or growth percentages are invented.
The existing full monthly sales chart remains unchanged.
Small KPI changes compare selected net sales/orders against the entire selected range shifted back
seven days; previous-day sales compare that specific day with the same weekday one week earlier.
Both the percentage and sparkline use red for increases, blue for decreases and gray for unchanged
or unavailable comparisons. Zero baselines do not produce a fabricated growth percentage.

- `/profit`: profit analysis, comparison, cost rules, actual expenses and accounting basis.
  The comparison-period button opens a two-month calendar. First click chooses the start,
  second click chooses the end (reverse clicks are normalized); Apply refreshes the comparison.
  Cancel keeps the previous period; the previous-equal-length shortcut restores automatic comparison.
  Comparison is optional and defaults to off. The calendar's "비교 안 함" or the clear icon disables it.
  The API receives `compare=none` and returns null comparison data without analyzing a second period.
  When enabled, the summary shows the current date range with four metrics, followed by the comparison
  date range with its own four metrics. Signed changes and percentage changes appear separately below
  those rows (margin rate in percentage points). Each period's provisional labels are independent.
  Zero baselines have no invented growth rate; missing comparison data is not treated as a confirmed zero.
  The metric-selectable graph overlays current solid and comparison dashed lines by ordinal day/week/month,
  retains each source date in its tooltip, and leaves out-of-period points null instead of extending them with zeros.
  Unequal period lengths and provisional costs on either side are identified explicitly.
- `/profit#fee-settlements`: confirmed fee/settlement entry, editing, platform/period filters and revision history.
  Successful saves refresh the profit analysis. This uses the original `/api/fees` and fee ledger unchanged.
- `/fees`: compatibility redirect to `/profit#fee-settlements`; no separate navigation item.
  Management panels are collapsed initially. Navigation shortcuts and matching URL fragments open
  the requested panel, including the legacy `/fees` redirect. Existing editors retain their state when collapsed.
  Shared missing inputs/warnings are consolidated with current/comparison-period attribution.
  New actual fee entries use the settlement manager; previously saved expense-kind fees remain editable
  and retain their calculation behavior. Default percentage rules remain in cost settings.
- `/promotions`: manual events, inline statuses, month calendar and mapped spreadsheet import.
- `/agenda`: task board/list, completion history, due flags and promotion links.

All routes and their APIs use the existing administrator authentication middleware.
No sample records are inserted into production.

## Storage

Cloud: `hoonjang_storage_revisions`, row `collection=confirmed_fees`, JSON metadata namespace `businessOperations`.
This existing private server-only table was chosen to keep installation compatible with migration 004.
No new SQL is required for the current configured Supabase project.
Existing fee RPC writes preserve this namespace; both paths increment the same database revision.
Writes use compare-and-swap and return conflict errors instead of silently overwriting another user's edits.
Original sales, confirmed fee payloads and product mappings are not modified by these tabs.

Local mode: `work/local-data/business-operations.json`, guarded by a file lock and atomic rename.
Records have revisions, timestamps and an append-only before/after audit ledger.
Do not upload local data or environment files to GitHub.
Include this additional namespace/file in private backups; the source ZIP contains none of the operational records.

## Profit Basis

1. Start with the effective existing `netSales` after price corrections and manual claims. Existing refunds are not deducted again.
2. Each platform has a seller-discount setting: already included, subtract once, or unconfirmed. New selfmall imports use unit sale price times quantity as dashboard sales. The item additional, final coupon and final app discounts are stored separately, with discountIncludedInSales explicitly false. Profit analysis deducts them once regardless of the global discount setting; fee-rate bases use this discounted revenue. Earlier selfmall rows marked true retain their already-discounted interpretation; absent markers keep the legacy settings behavior. Order dates still come from order-number prefixes. Order groups with any confirmed zero total payment are fully excluded from both dashboard and profit; total payment is not used as sales, missing/invalid totals are quarantined, and missing formula columns are reported. Upload preview/results show unpaid-order and row exclusions separately. Existing stored sales are not migrated automatically.
3. New Toss imports retain the original order amount as paidAmount. Dashboard netSales equals that original amount minus cancellations/refunds, without deducting the fixed discount or commission. Profit analysis alone deducts the fixed 1000 sale discount and displays its total separately as tossDiscount (already reflected in profit revenue, not charged again as a cost). Commission uses the discounted amount: 0% benefit .033, 6% benefit .099, no benefit .121. The export label `수수료 0% (상품 광고)` is an explicit alias for the 0% bracket; unknown/blank benefits are quarantined. Order-item granularity and order-timestamp dates are unchanged. The legacy feeDeductedFromSales field is retained as a compatibility marker alongside platformFeeRate; marked historical items are normalized on read to the current dashboard basis, not rewritten in production. The profit engine charges the calculated or higher-priority actual fee once. Price corrections and claims preserve this separation. Refund limits use discounted customer payment. Amounts below 1000 require confirmation; fractional won fees are preserved with floating-point noise normalized to six decimal places. Unmarked historical rows are unchanged.
   Unconfirmed nonzero discounts leave existing revenue unchanged and mark the result provisional.
3. Product identity is the canonical product ID plus the exact trimmed option/specification.
4. Cost rules have effective dates, platform/product scopes, and quantity, pack, or source-item-row units.
   A source-item row is not a unique order; shipping/packaging rules do not claim to be order-level costs.
5. Fee precedence: directly entered actual fee, fully included confirmed-fee period, original row fee, default percentage rule.
   Default percentage rules always make results provisional.
   Partially selected confirmed-fee periods are not prorated silently.
   Overlapping actual entries suppress an overlapping confirmed-fee-period amount, with a warning to reconcile gaps.
6. A confirmed-fee-period total is charged on its period end date and retained as an unallocated product cost.
   Align report periods with the statement period when comparing confirmed costs.
7. Other actual expenses use the entered recognition date, not upload date.
   Common expenses remain unallocated by default. Users can explicitly choose same-date net-revenue or quantity allocation.
   Allocation denominators use all eligible same-date sales before dashboard filters, so filters do not redistribute costs.
   Costs outside a selected product/platform's allocation are shown separately and are not arbitrarily charged to it.
8. Missing unit costs, fees, shipping, packaging, advertising or other expenses make results provisional.
   Explicit zero-expense confirmations may cover a date range. Nonzero costs use a single recognition date.
9. Overall margin rate is total margin / total net revenue, not the mean of item percentages. Zero revenue produces a null rate.
10. VAT display can be included or excluded. Conversion only occurs when a VAT rate is known.
    Sales currently use one explicitly selected rate for the entire report. For mixed taxable/exempt goods, keep VAT-inclusive reporting.
    Per-expense/per-rule VAT basis is stored separately. Unconfirmed conversions stay provisional.

Promotion seller-cost values are planning records, NOT automatically deducted as real expenses.
Register realized costs in profit analysis to prevent planned/actual double charging.

## Promotions and Import

- Proposal and confirmation are independent statuses.
- End dates are inclusive in month-calendar rendering; events spanning months appear in both months.
- Unproposed events due within three days are flagged; passed deadlines are separate.
- Manual and imported events share the same collection.
- Upload supports XLSX/XLS/CSV, worksheet/header-row selection and arbitrary column mappings.
- Standard date normalization is reused. Missing required mappings, invalid dates, money and statuses are reported per row.
- Valid rows may be saved while invalid rows remain in the import results.
- Duplicate identity is platform + event title + dates + target product/spec pairs.
- Add / update / skip can be selected globally or per existing duplicate.
- Updates recheck previewed record IDs and revisions. Changes since preview abort the import without partial writes.
- Current safeguards: file <= 4 MB, <= 10,000 worksheet rows.
- The supplied 9-column promotion template is supported: platform, title, application start/deadline,
  event start/end, proposal, confirmation and notes. Blank formatted rows are ignored.
- `26.10.19` is interpreted as `2026-10-19` (two-digit years mean 2000-2099).
- Application dates are stored separately from event dates. Confirmation `대기` and legacy `미정`
  both map to the existing undecided state. Notes are not guessed to be linked products.

## Agenda

- States: todo, doing, done; priority: low, normal, high.
- Completion timestamp is server-generated and displayed in Asia/Seoul dates.
- Reopening clears the current completion timestamp; the old value remains in audit history.
- Completed tasks are retained and searchable; no automatic deletion.
- Linked promotion navigation opens that event's detail editor.
- A linked promotion cannot be deleted until task links are removed.

## Verification

- `work/verify-operations.cjs`: local durable CRUD, revisions, task completion/reopening, links, calendar spans,
  real SheetJS workbook parsing with nonstandard column layouts, date errors, partial valid import,
  add/update/skip and stale preview protection, weighted profit, refunds/discount deduplication,
  missing costs, allocations, fees, VAT, zero revenue and comparison/grouping.
- `work/verify-operations-cloud.cjs`: isolated PostgreSQL schema, metadata persistence, CAS conflicts,
  existing fee-RPC compatibility and anonymous access denial. No production test writes.
- `work/verify-promotion-template.cjs <path>`: actual supplied template, four dates, state values,
  blank rows, notes, legacy compatibility, duplicate detection and calendar inclusion.
- `work/verify-profit-comparison-ui.cjs`: actual React summary rendering, signed differences,
  optional comparison, zero/missing baselines, provisional values and unequal period warnings.
- Profit API on/off, incomplete comparison parameters and null-padding alignment are covered in operations tests.
- The actual workbook was also selected and previewed in the live local UI: 1 valid row, 0 errors.
  Saving the real event remains a user action; preview does not write production records.
- Existing KPI and daily-sales regression tests passed.
- Next.js production build and TypeScript strict checking passed.
- Live read-only pages and registration dialogs were inspected. The separate test server was not browser-reachable;
  real production save/delete was deliberately not used for visual QA.

## Deployment

### Settlement Management

- The overview is intentionally compact: upload lives in a modal opened by the header button; four summary values appear above one primary period/status/search row; date basis, kind, linkage and unknown-date inclusion are collapsed under the advanced-filter icon. The main table has five columns (product, basis, total fee, net, status). Clicking a row or its keyboard-accessible product button opens all original identifiers, fee components, dates and linkage. Upload history remains a separate internal tab.
- Updating money or settlement status clears absent dates instead of copying a prior financial snapshot's completion date. Existing dates may be retained only when all financial values and status are unchanged. Regression coverage verifies a changed pending amount is excluded from completed totals, and deleting that update restores the earlier completed snapshot.

- `/settlements` is a separate sidebar view after Profit. The first supported format is Naver PaySettleDetail, with independent product/shipping rows, explicit settlement statuses and nullable original settlement dates. No payment/order dates are inferred from IDs or blank settlement cells. Monthly filters exclude missing dates; custom ranges can explicitly include them. Summary amounts exclude both before- and after-settlement cancellations, and the completed figure only includes rows with an explicit completion date, not an assertion of bank receipt.
- Daily settlement totals use the same filtered current rows and date basis as the summary. Month mode displays every calendar date with empty amounts as dashes; undated rows remain separate rather than receiving inferred dates. Both cancellation statuses remain inspectable but never enter daily financial totals. The daily section and period-wide product list start collapsed; each dated row expands to its own product/shipping details. Daily totals and their undated group reconcile to the period summary. Long all-period date lists and expanded product lists are paginated.
- Settlement commits archive the unmodified upload before writing the ledger, using the existing private `hoonjang-upload-originals` bucket (local mode: `work/local-data/upload-originals/<sha256>/source`). Bucket creation uses the existing server-only Supabase admin credentials; no new SQL migration is required. Public buckets are rejected. Storage failure prevents the ledger commit; a later ledger conflict may leave an unreferenced hash object for safe reuse on retry. No public or signed URLs are exposed: the existing administrator middleware protects `GET /api/settlements?original=<upload-id>`, which checks the ledger and hash before streaming a private/no-store attachment. Duplicate hashes reuse the same object. Historical records show `원본 미보관`; reuploading the exact original can attach it without adding settlement rows. Soft deletion of an upload retains its audit original and download access; permanent object deletion is not implemented.
- Upload up to five xlsx/xls/csv files (10 MB each, 30 MB combined), preview before saving, choose update or skip for existing item settlements, inspect row errors and download errors as CSV. Amounts retain their signed source values; fee cost equals zero minus Npay, linked-sales and installment fees. Invalid identifiers, unknown statuses, conflicting rows and missing columns are not guessed. Buyer names and contract numbers are not retained.
- `confirmed_fees` revision metadata has an isolated `naverSettlements` namespace, following the operations storage pattern; local mode uses `work/local-data/naver-settlements.json`. No SQL migration, extra project or secret is needed. Optimistic revisions protect concurrent writes and preserve operations/reports and manual fee records. Same-file retries make no write. History retains batch financial rows; deleting a batch requires confirmation and reveals earlier values for the same item key instead of deleting sales orders.
- Current settlement keys combine platform, row kind and product-order ID. Exact product-order linkage is reevaluated when reading, including older raw Naver IDs. Shipping linkage uses order number and requires one unambiguous original order date. Missing/ambiguous links remain visible. No sales order, sales amount or sales date is written by importing settlements.
- `readOperations()` adds transient settlement rows only for calculation. Matched general product fees replace source-item fees; direct actual fees and applicable period-level confirmed fees keep their existing priority. Cancelled settlement rows do not add fees; when original sales still appear active, profit remains provisional with a cancellation reconciliation warning. Shipping fees are separate platform-level, unallocated costs on original order dates, never arbitrarily assigned to products. An overlapping platform-wide actual/period fee replaces shipping details too, so no amount is deducted twice. Saved reports remain frozen until explicitly refreshed.
- Validation: `work/verify-settlements.cjs` uses the supplied workbook without modifying it; `work/verify-settlements-cloud.cjs` checks real isolated PostgreSQL persistence, concurrent conflicts, metadata preservation, delete/restore and authenticated storage boundaries. `work/verify-settlements-ui.cjs` exercises the real React page with isolated server state and verifies desktop/mobile screenshots. The provided workbook is not automatically imported into production; use the new screen to confirm and save it.

### Profit Loading

Profit requests use a consistent, read-only scope for only the selected and optional comparison dates. All channels/products in those dates are retained until calculation so shared-cost allocation does not change with filters. Financial source columns, recovery supplements, price corrections, claims, actual fees and operations metadata are preserved; upload history/errors, buyer data and unrelated historical orders are not loaded. Comparison-off does not read a comparison interval. Local-file storage retains its existing path.

The operations product selector reads only product ID, name and option, not full orders. Profit calculation starts alongside this selector request, rather than waiting for it. The first selector response does not restart calculation; subsequent cost/settings updates still refresh profit and stale filter requests are aborted. No schema migration or production data rewrite is needed.

Read-only live measurement on October 27, 2026, for October 1-27 without comparison: the old sequential initial data flow took 15,873 ms and the new concurrent flow 8,252 ms (48% reduction); operations, product choices and all profit results matched, and storage revisions were unchanged. This is a single network-dependent sample, not a latency guarantee. Profit-only wide-period measurements were still about 8-9 seconds; product selection measured 962 ms, versus a 29,061 ms full-ledger read that encountered a timeout/fallback. Use `work/benchmark-profit-read.cjs --no-compare --flow` for full-flow checks, or `--profit-only` for calculation-path checks. `work/verify-scoped-cloud.cjs` covers period/no-comparison scopes and slim product lists; `work/verify-profit-loading.cjs` covers initial concurrency, no duplicate initial fetch, post-edit refresh and cancellation without network access.

### Profit Discount Presentation

Selfmall legacy recovery stores only absent financial columns in `profitSourceSupplement`, with source filename/hash/row/time provenance. Original raw rows, paid amounts, item IDs, upload history and correction fingerprints are unchanged. The profit reader merges the supplement transiently; compact reads include the same financial supplement. `buildSelfmallRecovery` requires exact order/product/option/quantity/unit-price matches, sufficient source occurrences and identical financial values across candidate duplicates. Conflicts are skipped; repeated recovery is idempotent. The recovery command backs up the complete snapshot before one revision-checked delta write and verifies all persisted rows afterward. Backups remain under ignored `work/local-data/backups`, never deployment source.

Existing uploaded rows are resolved at query time by `profit-sources.ts`, without production ledger rewrites: Coupang 11.66%, Toss recognized benefit rates and fixed sale discount, raw Naver/eBay/Talkstore fee fields when stored fees are missing, and selfmall's raw item/coupon/app discounts when all source columns exist. Unknown benefits and missing selfmall columns remain explicit provisional issues; confirmed actual fees keep priority. Dashboard profit summaries project only whitelisted financial raw fields, with quoted PostgREST JSON keys for spaces, never whole source rows or buyer fields. Read-only live reconciliation confirmed full and scoped results match with stable storage revisions.

Profit revenue is displayed as sales before additional seller discounts (label: 매출액). Discounts not already reflected in source sales are computed automatically as costs.discount, included in confirmed cost totals and all date/channel/product breakdowns. Margin is sales minus discount and other costs. netRevenue retains discounted sales as the margin-rate denominator, percentage-fee basis and shared-expense allocation basis, preserving margins and rates. Already-included source discounts are not deducted again or guessed. Toss's fixed discount is included here alongside selfmall's item/coupon/app discounts. Discount is calculation-only, not a new manually editable expense kind; storage schemas and dashboard sales are unchanged. Historical frozen report snapshots remain unchanged.

New Coupang imports calculate 11.66% of the existing mapped product sales amount as a separate commission. Dashboard sales do not deduct this fee; profit analysis charges it once, with actual fees taking priority. There is no fixed 1000 discount. Original dates and amounts are retained; feeDeductedFromSales/platformFeeRate remain compatibility markers. Price edits recalculate the fee. Unmarked historical records are not automatically migrated. Fractional won fees are preserved.

### Weekly reports from the dashboard

- The dashboard header opens `/agenda/reports` directly. Task Management is removed from desktop/mobile navigation and its report subnavigation is hidden. `/agenda` and existing tasks remain available by direct URL for historical compatibility; no task or report data is deleted.
- Each report can directly store current-week work (up to 20) and next-week plans (up to 10), with title, description, owner, status and an optional planned due date. These entries live in `input.manualCompleted` and `input.manualPlanned`, not the shared task ledger. Old reports default to empty direct-entry arrays. Existing task selection is retained; direct entries and selected snapshots appear together in preview and print, with the owner filter applied. Editing direct work does not refresh saved financial snapshots.
- Default reporting period is the previous Monday through Sunday. Each report covers seven days and compares with the preceding seven days.
- The owner filters task/promotion candidates, not sales attribution. The separately selected platform scopes revenue and advertising. Both scopes are printed.
- All completed tasks in the reporting period are automatically included, grouped by owner when no owner is selected. Completion dates use Korea time. Duplicate task IDs are included once; distinct tasks with identical titles are retained. Select up to five planned/in-progress/overdue tasks and three active promotions as before.
- Advertising is manually entered per platform. Blank is missing, zero is confirmed zero. Total ROAS is withheld until all scoped platform ad costs and attributed sales are entered; zero spend never produces an infinite ratio. Ad-attributed sales are not added to order revenue.
- Reports are frozen snapshots in `businessOperations.reports`, with optimistic revisions and audit history, in the existing storage namespace. No new SQL or credentials are required. Report advertising does not modify the sales or cost ledgers.
- Reopening a report retains its saved sales and selected task text. Notes-only edits preserve that snapshot. Explicitly reload sources to refresh sales or choose other tasks before saving again.
- Save before printing. Standard reports fit one A4 landscape page; menus/editors are excluded. All current-week task titles and descriptions are preserved in screen and print output; lengthy task lists may continue on additional pages instead of being clipped. Planned-task/event abbreviations are unchanged. Comments are capped at 250 characters and six explicit lines per field.
- The heading is `온라인 주간 운영 보고서`, with the supplied transparent logo from `public/brand/hoonjang-logo.png`. Header comparison dates and platform-scope text are omitted without altering calculations or filters. Only a selected owner is shown. Chart line-style explanation appears below the chart in both media.
- Existing saved reports keep their historical snapshots. Reload sources and save to apply automatic full-task inclusion and task descriptions to an older report. Task storage and database schemas are unchanged; descriptions are an optional, backward-compatible report snapshot field.
- `work/verify-weekly-report.cjs`: calculation and snapshot tests plus a maximum-selection, maximum-comment one-page PDF check.
- `work/verify-weekly-report-browser.cjs`: real React/Playwright and isolated API save, reopen, edit, refresh, ad entry and confirmed deletion.
- Initial report loading returns the saved-report list with the preview in one request. Operations, fees and sales are read concurrently inside the same weekly snapshot; list/open endpoints omit derived settlement rows and never recalculate financial sources. Superseded client reads are aborted, and a metadata-only list fallback keeps saved reports accessible when live preview fails. `work/verify-weekly-report-loading.cjs` verifies request/read counts and concurrency without production access.
- `work/verify-operations-cloud.cjs` also verifies report persistence and fee-RPC compatibility in isolated PostgreSQL.

Changes are local until the updated source is pushed to the connected GitHub repository and Vercel redeploys.
Existing four cloud environment variables remain the same. No extra Supabase project or API key is necessary.
After deployment, verify all three pages and create a real business entry, refresh and confirm persistence.
Configure real product/spec costs, shipping/packaging basis, actual expenses and discount/VAT treatment before relying on final margins.
