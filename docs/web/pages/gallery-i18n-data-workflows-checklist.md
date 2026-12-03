# Gallery English: Data Management and Workflows checklist

Base: `defd4a4e2051e25a8fad6f943f036a4fdbb97654`. The existing routes and Japanese default are retained. English is selected through an optional `locale: "ja" | "en"` prop. Currency remains JPY.

| Public Page | Representative operations to inspect in both locales | Copy and data to inspect |
| --- | --- | --- |
| Customer list (`data.list`) | Search, filter, sort, paginate, choose columns, select rows, bulk archive/restore/owner change, export, open detail, open create sheet | Heading, menus, applied filters, selection and pagination announcements, stale/empty/forbidden/loading states, confirmation, progress, partial failure and unknown result, dates, counts, JPY, region/plan/status labels |
| Customer detail (`data.detail`) | Open from list, switch sections, view contracts/history, archive/restore, inspect deletion impact, confirm delete, navigate to edit/contract registration | Breadcrumb, actions, permission and missing record states, unknown delete resolution, activity/contract labels, dates and JPY |
| Customer create (`data.create`) | Fill required and optional fields, validate name/email/phone, submit, check unknown result, cancel with unsaved changes | Heading, field labels and accessible names, validation, owner/region options, save blocker, success/failure notices |
| Customer edit (`data.edit`) | Change fields, encounter conflict, resolve, save, check unknown result, cancel with unsaved changes | Heading, field labels and accessible names, conflict/stale/forbidden states, validation, notifications |
| Contract registration (`workflow.contract-registration`) | Select customer/plan/term/start date, navigate steps, review JPY quote, submit, check unknown result | Step names/status announcements, validation and save blocker, review, success/failure, date and JPY |
| Customer import (`workflow.import`) | Load sample CSV, map columns, validate, review duplicate and error policy, start, cancel/check status, retry failed rows, download failure CSV | Step names/status announcements, mapping/validation/result tables, row errors, notifications, counts, sample field labels and regions |

English display keeps customer and member proper names from the shared fictional fixture. Their IDs, submitted values, permissions, scope, and business transitions are unchanged. The English sample CSV uses recognized English headers and English notes; customer names and canonical region values remain as fixture data so the same duplicate and validation cases remain observable.

## Verification record

- Node 26.14.0 `npm run typecheck`: passed after localization changes.
- Node 26.14.0 `npm run preview:build`: passed after localization changes.
- Node 26.14.0 `node scripts/tokens/check-contrast.mjs`: passed, 0 failed checks.
- Node 26.14.0 `npm run site:typecheck` and `npm run site:build`: blocked by the fixed base's unresolved `site/src/managed-preview` import. The fixed base `site/src/gallery.tsx` already imports this absent file; the Preview/Gallery integration owns it.
- In the dedicated integration worktree combining Gallery, Preview, and this branch, Node 26.14.0 `npm run typecheck`, `npm run site:typecheck`, and `npm run site:build` passed. `ReferenceApplication` calls `createDataManagementRoutes(locale)` and passes `locale` to the contract and import Screens there.
- `git diff --check`: passed.
- Source literal check: English translation of extracted Data Management and Workflows copy leaves no Japanese characters.
- Fixture activity check: all 2,926 customer and contract event summaries in `createReferenceFixture()` were converted in English; no Japanese remains in their explanatory text. Owner names retain their original values. Only monthly fees and known plan values are converted in change values. Free-input values and user-entered cancellation reasons remain unchanged. The Japanese conversion preserves the original summary and change values.
- Browser scenarios: on Gallery `11e870a` with this branch through `b4243e3`, the dedicated integration worktree ran the English and default Japanese customer-list create/detail, import sample mapping/validation/atomic block/partial run, and import job progress/cancellation/live announcement scenarios. The final run passed 6/6 under Node 26.14.0, port 5198, and the shared immediate flock. Evidence: `/tmp/flow-i18n-data-workflows-20261203-5198-run4.log` and `/tmp/flow-i18n-data-workflows-20261203-5198-run4-lock-events.log`. The test-only integration head was `68d4a9189d68437227fa589816b8fcb7d9a9ebe2`; its product code included Gallery `11e870a` and this branch's `b4243e3`.
- The first attempt stopped before browser startup because nested `npx` inherited npm execution variables. The second attempt passed 4/6; two list tests used a mobile-only filter selector on the desktop layout. After correcting that test selector, the list-only rerun passed 2/2 and the final combined run passed 6/6. The lock was released and port 5198 had no listener after the final run. Formal full-pair remains with the coordinator.
