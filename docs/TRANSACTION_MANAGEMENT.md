# Transaction management — 2026-11-07

2026-11-10: milestone review fixes the distinction
between no spending activity and spending fully offset by refunds. Browser
regression asserts exact gross/refund/net/cash outcomes through local SQL/RLS;
no accounting or financial write behavior changed.

2026-11-08: [UX review and evidence](UX_REVIEW_2026-11-08.md) supersedes the
visual polish below. The live page now restores the reference sidebar/topbar,
first-screen entry, compact rows, real full-month category donut/table and a
full-screen financial entry sheet. Existing RPC financial semantics stay intact.

UI polish reuses the existing Supabase transaction implementation: neutral
workspace headers, exact balance cards, grouped account/transaction actions,
secondary category buttons and the shared month-input/button components.
Transaction rows stack with visible field labels below 1100px; all details and
actions fit at 1440, 1024, 768, 390 and 320px without horizontal scrolling.
Browser regression first reproduced overflow at 768px, then passed after the fix.
Browser testing also reproduced a rapid typing/Backspace caret race: restoring
selection in a layout effect now completes before the next keystroke instead of
applying an obsolete animation-frame position. Existing CRUD, retry, conflict
and identity/privacy browser checks pass with both changes.

2026-12-13 update (owner UI/UX brief P0-3): amount boxes now format as `Rp2.600.000` (id-ID dots, negative `−Rp1.000`), identical to report display. Pasted comma-grouped input still normalizes; decimals, mixed separators and exponents stay rejected. Integer storage and validation unchanged; see tests/unit/amount-input.test.ts.

Follow-up fixes: live amount boxes format typing as `Rp 2,600,000`, including
opening balances. Caret editing stays beside the edited digit. Explicit supported
grouping/prefix normalization precedes integer validation; malformed pasted input
and decimals stay invalid. Storage/RPC money stays exact integer strings.
New workspaces have no income category by default: the form now explains empty
typed lists and offers nested category creation without discarding the transaction
draft. A newly created matching category is selected automatically. Tests cover
empty income recovery, category selection, dynamic typing/caret editing, signed
openings, exact serialization and malformed-input rejection.

The direct transaction-management brief authorizes local financial write UI,
superseding prior read-only scope. No hosted migrations, deployment or real-data
changes are authorized. Existing ledger semantics remain authoritative.

## Implementation plan

- Extend existing RPC decoders with account availability, categories, transaction
  postings and revisions. Keep integer money strings; use existing exact SQL
  balances and monthly reports. Test SDK transport and hostile responses.
- Add validated account/category/transaction/void commands and a verified-session
  Server Action. Reuse public atomic RPCs, operation UUIDs and expected versions.
  Test invalid inputs before implementation; retain database-role security tests.
- Add workspace-keyed forms, edit/void confirmation, pending/error states and
  month-scoped keyset pagination. Root/account/transaction entry points lead to
  authenticated workspace discovery. No sample fallback on database failure.
- Verify CRUD balance effects, transfer neutrality, opening neutrality, shared
  single counting, retry/conflict and isolation against actual local migrations.
- Run unit/database tests, lint, typecheck, production build and HTTP integration.

## Decisions and limits

IDR whole rupiah, signed openings including zero; future dates rejected using
Jakarta today. Transactions default to expense. Notes optional. Delete means
audited void with reason, retaining history. Types stay immutable on edits per
the existing RPC; void/re-enter to change type. Shared accounts use their own
opening funds; no personal-funded household flow or automatic split.

Forms are responsive but never show optimistic financial success. An uncertain
write retains a frozen command for exact retry. A changed draft starts a new
operation only after the previous outcome is resolved. Conflict requires reload.
No private draft persistence in storage or URLs. Identity/workspace changes
discard forms through existing privacy boundary and keyed components.

On blur, private views and their dialog/select portals are concealed and inert.
Open drafts reauthorize through a verified-session, workspace-scoped server read
without replacing form state. Temporary verification failures keep drafts hidden
and expose an accessible retry. Identity/access changes discard them. Restored
drafts label displayed records potentially stale; writes still check their original
revision. Modal focus/pointer trapping is suspended while concealed. Pending or
uncertain operations guard navigation/reload; session actions are exempt from that guard.
Drafts remain in memory only: confirmed departure/browser termination loses them.
Existing shared payer attribution survives edits; no payer/split workflow added.

## Acceptance evidence

Implemented on `/w/[workspaceId]`, with authenticated entry through `/workspaces`.
Root, `/accounts`, `/transactions` redirect to discovery. Existing sample
budgets/goals/settings stay separate and labeled. No new dependencies or migration.

Verification (local, 2026-11-07):

- `npm test`: 34 passing unit tests. Includes strict SDK decoding, money/date/form
  validation, preserved shared payer, write outcomes and sanitized failures.
- `npm run test:db`: 18 passing, one skipped native multi-connection test.
  Actual migrations, PostgreSQL roles/RLS, form-command CRUD balance reconciliation,
  account/date changes, atomic transfer edit/void, openings excluded from income,
  exact huge aggregates, shared single counting and 50-row keyset pagination.
- `npm run test:e2e`: production Next.js plus isolated loopback Auth/HTTP adapter
  and real ledger SQL/RLS. Two browser identities; account/category setup,
  expense default, income/transfer, date/amount edits, void, month empty state,
  invalid-input draft retention, committed-but-lost-response retry, stale conflict,
  concealed portals, failed access recheck/recovery, identity-change draft clearing,
  shared visibility/single counting and 320px reflow. No hosted Auth/OAuth claim.
- Lint, strict typecheck/RPC contract check and production build pass.
- Production HTTP smoke verifies entry redirects, no-store headers, signed-out
  reads and direct workspace/financial Server Action POSTs, and fixed callback.

Browser test requires an existing Playwright installation/browser; no package was
added. Set `PLAYWRIGHT_MODULE` to its absolute `index.mjs` path if not resolvable,
and optionally `CHROME_PATH` to an installed Chrome executable. Run after build.
Tests use ports 3142/3143 and synthetic `.invalid` identities only. Native
concurrency needs dedicated loopback `TEST_DATABASE_URL`; unavailable this run.

Review reproduced and fixed blur-related retry loss and portal concealment/recovery
bugs; new browser regressions cover them. Hosted RPC deployment remains blocked
as recorded in the integration audit; no remote changes, hosted financial writes,
commit or deployment occurred. Full roadmap milestones remain unchecked: refund/correction
entry, category lifecycle, broader search and release gates are outside this brief.

Provider references: [Supabase RPC](https://supabase.com/docs/reference/javascript/rpc),
[Next.js mutations](https://nextjs.org/docs/app/getting-started/mutating-data).

## Update 2026-12-13 — account and category lifecycle (remediation slice 2)

Supersedes "category lifecycle … outside this brief" above. Account rows open **Edit account**:
rename, change type, partner visibility, archive/restore (Rp0 rule, see
[DECISIONS](DECISIONS.md#2026-12-13--account-archive-requires-a-zero-balance-remediation-slice-2)).
Since 2027-01-01 **Delete account** removes an account added by mistake, with its opening balance (migration 011);
an account with any entry, removed ones included, or goal reservation is refused and can only be archived.
The opening date and balance stay as recorded in the edit dialog. Category chips on Accounts open
**Edit category**: rename and archive/restore; kind stays fixed; Uncategorized has no controls.
Every account/category edit sends its expected version and an explicit `archived` flag (N1);
validation refuses an edit without it. Conflicts use the existing "Reload and compare" UI.
The shared workspace has no edit controls. Playwright `1.66.0` is now a devDependency (see README).

## Update 2026-12-13 — newest first, search and filters (remediation slice 3)

Lists are newest first: economic date, then entry time, then ID (migration 006). Overview shows the month's
latest five. Transactions has a filter form: search notes (literal, case-insensitive, ≤100 characters),
account, category (refunds follow their expense) and type, all inside the chosen month; "Next page" keeps the
filters. Each account row has a **History** link to its filtered list, where every row shows the exact account
balance after that entry (computed in SQL).

Search text never enters a URL (owner decision 2026-12-13): the form posts to
`/w/<id>/transactions/search`, which sets cookie `fp_search` (httpOnly, Secure, SameSite=Lax, no max-age,
path `/w/<id>/transactions`, value `{u: user id, q}`) and 303-redirects with `Cache-Control: private, no-store`
to a URL holding only month and account/category/type IDs. The list reads `q` from that cookie only and
ignores it for another user; a `q` in the URL is ignored. Empty search or **Clear filters** deletes it;
sign-out deletes it while still signed in. Paging and month changes keep it. Tests: `tests/unit/ledger-days.test.ts`,
`scripts/http-smoke.mjs` (signed-out POST), `tests/e2e/transactions.mjs` (cookie attributes, paging, sign-out).

## Update 2026-12-15 — live budgets and six-month trend (remediation slice 4)

`/w/<id>/budgets` (personal only; shared redirects to its monitor) lists every expense category for the chosen
month: plan, net spent (refunds lower it), and remaining = plan − net spending, labelled "not guaranteed cash".
Unset reads "Unset / No plan" and is never Rp0; Rp0 is a real plan. Over plan is stated in text ("Over plan by
Rp…") as well as colour. Set/edit uses `FinancialDialog` (`save_financial_record` entity `budget`, revision
checked; a duplicate plan from a stale page is a conflict); **Clear plan** uses `clear_budget` (migration 007).
Archived categories show their plan and spending read-only while either exists. Totals cover planned categories
only; unbudgeted spending is shown separately (R25). Overview shows a Budgets summary when at least one plan is set.

C7: the Budgets page shows six months of income vs net spending, one `monthly_report` per month, as a chart plus an
exact table. A month with no income, expense or refund entry reads "No entries", never Rp0; values beyond the safe
integer range drop the chart and keep the table. The prototype `/budgets` sample, its screen and the sample trend
were removed (G5, budgets only); `/budgets` redirects to `/workspaces`. Mobile tabs: Overview, Transactions,
Budgets, Accounts (workspace switching stays in the top bar and account menu).

Evidence: `tests/db/budgets.test.mjs`, `tests/unit/trend.test.ts`, `tests/unit/transaction-input.test.ts`,
`tests/unit/transaction-write.test.ts`, `tests/unit/finance-reader.test.ts`, `tests/e2e/transactions.mjs` (Demo Day 5–6).

## Update 2026-12-16 — refunds, reconcile and history (remediation slice 5)

- **C3 Record refund**: an active expense's edit dialog offers "Record refund". The form reads the remaining
  refundable amount (`read_refundable`, migration 008) and shows it; `save_transaction` kind `refund` with
  `original_expense_id` enforces the cumulative cap and a date on/after the expense (23514 → a plain message).
  A refund lowers net spending in its own month and is not income. Removing an expense that has refunds keeps
  today's "Remove any refunds for it first".
- **C5 Reconcile**: an active account's edit dialog offers "Reconcile". The user types the real balance; the
  exact signed difference shows live; confirming records `save_transaction` kind `correction` dated today with a
  required reason. A zero difference records nothing (button disabled; the validator also refuses). The server
  re-reads the balance first and returns a conflict when it changed since the form opened. Corrections stay out
  of income and spending.
- **D11 History**: edit/remove dialogs offer "Show history" (`read_record_history`, 50 per page, "Show more").
  Each event reads as sentences: You / Another member (no emails or IDs), Jakarta time (WIB), the changed amount,
  date, category, account and notes, or "Removed. Reason: …". No raw JSON.
- Evidence: `tests/db/refunds-history.test.mjs` (cap, refund month/net spending, exact negative correction,
  workspace-scoped history, denials), unit tests (`transaction-input`, `history`, `finance-reader`), e2e
  transactions (refund over cap refused then saved, net spending −Rp100.000 with income unchanged, history
  sentences, reconcile −Rp12.345 exact, zero difference disabled).

## Update 2026-12-17 — goals, CSV export, first run and dark theme (remediation slice 7)

- **N1 for goals** (migration 009): `save_financial_record`'s goal branch keeps the stored archive state when
  `archived` is omitted and sets `archived_at` only on active→archived, as accounts and categories do since 006.
  The goal form always sends `archived` (edits without it are refused by the validator).
- **M08 Goals** (`/w/<id>/goals`): add or edit a goal (name, positive target, optional deadline that may be in the
  future); **Set aside** (`allocate_goal` reserve, capped by the account's balance minus everything already set aside
  in it) and **Release** (only from this goal's own per-account pools, which `read_workspace` lists from 009);
  **Archive goal** (`archive_goal`, releases every pool in the same step; restoring sets nothing aside). Progress is
  set aside ÷ target, exact, and can pass 100%. Setting aside is not spending: no transaction, no report change.
  When a later expense leaves an account below what is set aside in it, the page names that account as underfunded
  and marks the goals that reserve from it, without guessing which goal "lost" money. On phones Goals sits under the
  Budgets tab with a Budgets/Goals switch so the four bottom tabs still fit 320px. The `/goals` prototype sample is
  removed (the route now 404s; settings stays a dev-only sample).
- **D9 CSV export** (Transactions → Export CSV, `GET /w/<id>/transactions/export`): every transaction of the personal
  workspace, oldest first, removed ones included with Status "Removed"; exact integer rupiah (corrections signed),
  stored Jakarta dates, account/category names, notes. `Cache-Control: private, no-store`; file name
  `finance-planner-transactions-<today>.csv` (no workspace or person names); cells starting with = + - @ get a
  leading apostrophe. Shared workspaces and other identities get 404. A failed page returns an error, never part of
  a file. Limit 100.000 rows (`shortcut:` comment).
- **D10 First run**: while a personal workspace has no account, no own category or nothing recorded, the Overview
  shows "Get started": 1. first account (opening date today = today's balance, not income) → 2. starter categories
  (Food, Transport, Shopping, Bills, Health, Salary; existing names in any case are skipped, so a retry never
  duplicates) or your own → 3. first expense. Each step says Done / Next / After step N in text.
- **E2 Dark theme**: follows `prefers-color-scheme`; all colours are tokens in `globals.css` (category/chart hues
  are `--chart-1…8`). `tests/unit/theme-contrast.test.ts` reads the CSS and checks both themes: text and amounts
  ≥ 4.5:1 on every surface, chart hues ≥ 4.5:1 on the surface, white on filled buttons and the hero ≥ 4.5:1, lines
  and borders ≥ 3:1.

## Simpler screens (2026-12-17)

Owner brief: Valen (non-IT) found the app complex. Supersedes the placement notes above; no feature, RPC or rule changed.

- **Launch**: `/` (manifest `start_url`, logo, sign-in page) opens the personal workspace. A waiting invitation, a missing
  session or an error goes to `/workspaces`. The manifest `id` stays `/workspaces` so existing installs keep their identity.
- **Overview**: no account list (it has its own tab), biggest-spend line or second month title.
- **Transactions**: search box plus **Filter**, which holds account, category, type, Apply and Export CSV. The header names
  the active account, category and type.
- **Budgets**: one summary card; row buttons read "Set plan" / "Edit" (full name for screen readers); an unset plan reads
  "No plan"; the six-month table opens under "Exact amounts" (open by default when the chart is omitted).
- **Accounts**: a row opens that account's transactions this month; **Edit** opens the form.
- **Dialogs**: **More** holds Record refund and history (transactions), Reconcile and archive (accounts).

Checks: `tests/e2e/transactions.mjs` covers launch, the invitation case, hidden-until-opened actions and every moved control.

## Phone reliability and shorter flows (2026-12-22)

Owner brief: fix the 25 findings of the 22 December audit; the app is used mostly as a home-screen PWA. Supersedes the
placement and wording notes above. No ledger rule, report formula or existing RPC changed.

- **Drafts**: leaving the app and returning keeps the open form, what was typed and the focus. Access is always rechecked
  first. Coming back offline shows "You’re offline" and retries on reconnection. A cold start offline still shows the
  browser's error page (needs a service worker, O07).
- **Saving offline**: nothing is sent and the form stays editable. After an unconfirmed save the retry lock stays.
- **Back** closes the top sheet only. With something typed it asks first ("Leave without saving?"); a second Back leaves.
  Tapping outside no longer closes a form. Cancel inside Remove/Refund/Correct returns one step.
- **Search**: applies only when the URL has `search=1`, so an old search never sticks to another page. The text is shown in
  the header. A first search covers all months (`all=1`); account links open that account's whole history.
- **Months** follow you across tabs; a new entry from a past month starts on its last day and the toast names the date.
- **Budgets**: "Copy N budgets from <last month>" copies only categories without a budget this month. One audited save each; a retry
  never adds twice. It is not a rollover of unspent money (D10).
- **Words**: Total balance (was Closing cash / All accounts / Balances today), Spending (net spending, "after refunds" stated
  once), Budget (was plan), Set aside (was Reserved), Not enough money (was Underfunded), Correct balance (was Reconcile).
  Code and RPC names are unchanged. The app stays English until O08 is decided.
- **Overview** hides removed entries; Transactions keeps them. Refunds, corrections and removed entries open as read-only details.
- **Add transaction** is on every personal page, a round + on phones; without an account it opens Add account.
- **Forms**: every amount uses the number keyboard, with a "Make it negative" button where a balance may be below zero. The
  server's rules run in the browser first, and focus moves to the first wrong field.
- **Account menu**: Export all transactions (CSV) and Change password.
- **Balance correction**: a retry of a correction that was already saved is confirmed, not reported as a conflict.

Code: `forms.tsx` keeps state and fields; titles, sentences and toasts are in `form-text.ts`, history in `record-history.tsx`. The
sample prototype (`src/features/prototype`, `/settings`) and its unused CSS are deleted.
Checks: `tests/e2e/transactions.mjs` (now also in CI, and fails on any CSP report), `tests/unit/ledger-days.test.ts`, `tests/unit/trend.test.ts`,
`scripts/http-smoke.mjs`. Not verified: physical phones, Safari, screen readers, hosted.
