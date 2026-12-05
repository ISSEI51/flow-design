# Interaction Preview translation review, second pass

Baseline Draft PR #32 head: `978b4486c52f6d1246a02916378aa42b797b50d0`. The full [entry ledger](interaction-locale-review.tsv) records all 1,319 generated dictionary entries in catalog screen order, the Japanese source, effective English after precedence, and the first current source location. `␠` represents a significant leading or trailing space in a translation. A source location is a static pointer, not evidence that the state was rendered in a browser.

## Registration audit

- 1,120 entries occur as literal `i18nText()` arguments; 178 are exact literals elsewhere in current page source; 19 are source substrings or intentional Japanese JSX samples without an active dictionary call; 2 have no current source occurrence. The 2 orphan entries are the unescaped `role="alert"` copy variant and `日 契約の内容を更新した`. They remain in the generated dictionary but have no verified render path.
- The AST audit of 44 target TSX files found 0 missing literal translation keys. This checks registration, not translation meaning.
- 306 current dynamic `i18nText()` call sites consist of 188 member expressions, 104 identifiers, 9 calls, 2 templates, 2 optional member expressions, and 1 logical expression. The source locations and arguments are listed in [interaction-dynamic-review.tsv](interaction-dynamic-review.tsv); indirect values and state branches require runtime confirmation.

## Meaning review

- This pass corrected 501 distinct generated keys or effective overrides, including the two High findings in the independent review: the customer-registration completion notice and the company-name katakana field, required error, and format error. It also corrected the 25th-invoice failure, setup registration step, and a company-name mistranslation.
- Changes to dynamic rendering preserve Japanese option values and IDs: weekday checkbox values remain Japanese while full weekday labels translate; the character-limit error is formatted as one sentence; customer edit, import count, invoice progress, and contract-renewal labels use locale-aware word order.
- The ledger distinguishes corrected entries, direct literal entries compared without a change, exact source literals inspected without a change, and inactive source fragments. Dynamic rendering still requires browser confirmation. The independent review and this static pass do not establish that every state and accessible announcement is correct at runtime.

## Imported dynamic data

- The second pass also checked 162 Japanese literals in `preview/src/data/business.ts`, `customers.ts`, `industries.ts`, `patterns-integration/model.ts`, and `patterns-integration/server.ts`. A separate source audit found 0 uncovered literals: each has a dictionary value or a date/count/JPY formatter. The concatenated long customer note has a complete-value translation.
- The integration model constructs 48 customer names from 24 fixed company bases and two forms (`株式会社…` and `…九州`). The English formatter recognizes only those fixed bases and retains the original names, IDs, and stored records. Server error values are translated at page call sites. User-entered values in the customer registration result remain verbatim.

## Screen-order source and review counts

| Page source | Generated entries | Direct literal | Corrected | Dynamic calls |
| --- | ---: | ---: | ---: | ---: |
| `button-page.tsx` | 80 | 66 | 38 | 7 |
| `forms/input-page.tsx` | 21 | 19 | 9 | 0 |
| `forms/textarea-page.tsx` | 19 | 15 | 5 | 3 |
| `forms/label-page.tsx` | 24 | 23 | 8 | 0 |
| `forms/select-page.tsx` | 20 | 17 | 8 | 12 |
| `forms/checkbox-page.tsx` | 42 | 35 | 15 | 4 |
| `forms/radio-group-page.tsx` | 15 | 10 | 6 | 4 |
| `forms/switch-page.tsx` | 23 | 17 | 8 | 2 |
| `forms/field-page.tsx` | 21 | 21 | 7 | 0 |
| `forms/customer-form-page.tsx` | 29 | 16 | 10 | 23 |
| `feedback/badge-page.tsx` | 26 | 25 | 11 | 0 |
| `feedback/avatar-page.tsx` | 41 | 41 | 11 | 3 |
| `feedback/tooltip-page.tsx` | 29 | 29 | 9 | 1 |
| `feedback/alert-page.tsx` | 37 | 29 | 16 | 3 |
| `feedback/toast-page.tsx` | 37 | 36 | 16 | 0 |
| `feedback/skeleton-page.tsx` | 16 | 14 | 3 | 4 |
| `feedback/progress-page.tsx` | 41 | 40 | 12 | 0 |
| `feedback/billing-page.tsx` | 24 | 16 | 7 | 8 |
| `overlays/dialog-page.tsx` | 73 | 68 | 22 | 8 |
| `overlays/alert-dialog-page.tsx` | 40 | 39 | 18 | 7 |
| `overlays/popover-page.tsx` | 30 | 26 | 8 | 12 |
| `overlays/dropdown-menu-page.tsx` | 33 | 31 | 12 | 7 |
| `overlays/sheet-page.tsx` | 38 | 30 | 7 | 30 |
| `overlays/drawer-page.tsx` | 34 | 28 | 18 | 6 |
| `navigation/sidebar-page.tsx` | 48 | 45 | 23 | 5 |
| `navigation/tabs-page.tsx` | 71 | 60 | 18 | 7 |
| `navigation/breadcrumb-page.tsx` | 28 | 24 | 10 | 2 |
| `navigation/card-page.tsx` | 42 | 38 | 16 | 7 |
| `navigation/accordion-page.tsx` | 38 | 29 | 14 | 2 |
| `navigation/separator-page.tsx` | 38 | 35 | 18 | 7 |
| `navigation/app-page.tsx` | 30 | 24 | 8 | 39 |
| `patterns-integration/pi-import.tsx` | 10 | 9 | 2 | 1 |
| `patterns-integration/pi-context.tsx` | 11 | 4 | 9 | 2 |
| `patterns-integration/pi-customers.tsx` | 51 | 39 | 25 | 19 |
| `patterns-integration/pi-notify.tsx` | 13 | 7 | 11 | 7 |
| `patterns-integration/pi-analysis.tsx` | 19 | 12 | 7 | 15 |
| `patterns-integration/pi-app.tsx` | 17 | 17 | 8 | 5 |
| `patterns-integration/pi-verify.tsx` | 29 | 24 | 14 | 8 |
| `patterns-integration/pi-customer.tsx` | 46 | 37 | 24 | 18 |
| `patterns-integration/pi-account.tsx` | 22 | 21 | 5 | 9 |
| `overlays/discard-alert.tsx` | 4 | 4 | 0 | 0 |
| `navigation/app-sidebar.tsx` | 7 | 0 | 5 | 5 |
| `orphan` | 2 | 0 | 0 | 0 |

## Verification boundary

- Fixed Node LTS v26.14.0 checks after the imported-data changes: `npm run typecheck`, `npm run preview:build`, `npm run site:typecheck`, `npm run site:build`, `npm run site:verify`, and `git diff --check` all exited 0. The static translation audit found 0 missing literal keys across 44 target TSX files; its two values containing Japanese are intentional full-width katakana/legal-name examples.
- The local browser and Playwright remain deferred until the shared test slot is assigned. Keyboard, focus, live-region, narrow-width, and shared Registry rendering require integrated runtime verification.
- `ExportDialog.locale` depends on Forms & Workflows commit `065ac380ceafd15e268728cd4477febbea315c07`; `ImportResultSummary.locale` depends on Data Management commit `8edd20a693527bbca41661bc32804460992cc07b`; `NotificationCenter.locale` depends on Gallery commit `ba88c9f89dc4eba1b56006464406129f2b6bba75`; the managed Toaster English close label depends on Preview shared commit `425880df3214dc8290cddb3793e4dfc0c93f2a94`. These commits are not ancestors of the isolated PR head and must be integrated before claiming all English interactions complete.
