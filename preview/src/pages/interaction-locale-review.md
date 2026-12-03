# Interaction Preview translation review, second pass

Baseline Draft PR #32 head: `978b4486c52f6d1246a02916378aa42b797b50d0`. The full [entry ledger](interaction-locale-review.tsv) records all 1,319 generated dictionary entries in catalog screen order, the Japanese source, effective English after precedence, and the first current source location. A source location is a static pointer, not evidence that the state was rendered in a browser.

## Registration audit

- 1,120 entries occur as literal `i18nText()` arguments; 197 occur elsewhere in current page source and may reach the translator through a variable or template; 2 have no current source occurrence. The 2 orphan entries are the unescaped `role="alert"` copy variant and `日 契約の内容を更新した`. They remain in the generated dictionary but have no verified render path.
- The AST audit of 44 target TSX files found 0 missing literal translation keys. This checks registration, not translation meaning.
- 308 dynamic `i18nText()` call sites consist of 187 member expressions, 107 identifiers, 9 calls, 2 templates, 2 optional member expressions, and 1 logical expression. The source locations and arguments were enumerated; indirect values and state branches require runtime confirmation.

## Meaning review

- This pass corrected 440 distinct generated keys or effective overrides, including the two High findings in the independent review: the customer-registration completion notice and the company-name katakana field, required error, and format error. It also corrected the 25th-invoice failure, setup registration step, and a company-name mistranslation.
- Changes to dynamic rendering preserve Japanese option values and IDs: weekday checkbox values remain Japanese while full weekday labels translate; the character-limit error is formatted as one sentence; customer edit, import count, invoice progress, and contract-renewal labels use locale-aware word order.
- The ledger distinguishes entries corrected here from direct literal entries compared without a change and source-only entries whose dynamic render path still requires confirmation. The independent review and this static pass do not establish that every state and accessible announcement is correct at runtime.

## Screen-order source and review counts

| Page source | Generated entries | Direct literal | Corrected | Dynamic calls |
| --- | ---: | ---: | ---: | ---: |
| `button-page.tsx` | 86 | 66 | 27 | 7 |
| `forms/input-page.tsx` | 22 | 19 | 9 | 0 |
| `forms/textarea-page.tsx` | 20 | 15 | 5 | 3 |
| `forms/label-page.tsx` | 26 | 23 | 8 | 0 |
| `forms/select-page.tsx` | 21 | 17 | 7 | 12 |
| `forms/checkbox-page.tsx` | 42 | 35 | 14 | 4 |
| `forms/radio-group-page.tsx` | 15 | 10 | 6 | 4 |
| `forms/switch-page.tsx` | 25 | 17 | 7 | 2 |
| `forms/field-page.tsx` | 21 | 21 | 7 | 0 |
| `forms/customer-form-page.tsx` | 31 | 16 | 7 | 24 |
| `feedback/badge-page.tsx` | 26 | 25 | 11 | 0 |
| `feedback/avatar-page.tsx` | 41 | 41 | 11 | 3 |
| `feedback/tooltip-page.tsx` | 29 | 29 | 9 | 1 |
| `feedback/alert-page.tsx` | 37 | 29 | 12 | 3 |
| `feedback/toast-page.tsx` | 38 | 36 | 16 | 0 |
| `feedback/skeleton-page.tsx` | 16 | 14 | 3 | 4 |
| `feedback/progress-page.tsx` | 40 | 40 | 12 | 2 |
| `feedback/billing-page.tsx` | 25 | 16 | 7 | 8 |
| `overlays/dialog-page.tsx` | 73 | 68 | 20 | 7 |
| `overlays/alert-dialog-page.tsx` | 42 | 39 | 18 | 7 |
| `overlays/popover-page.tsx` | 30 | 26 | 8 | 12 |
| `overlays/dropdown-menu-page.tsx` | 32 | 31 | 12 | 7 |
| `overlays/sheet-page.tsx` | 35 | 30 | 7 | 30 |
| `overlays/drawer-page.tsx` | 33 | 28 | 16 | 6 |
| `navigation/sidebar-page.tsx` | 49 | 45 | 20 | 5 |
| `navigation/tabs-page.tsx` | 68 | 60 | 16 | 7 |
| `navigation/breadcrumb-page.tsx` | 29 | 24 | 11 | 2 |
| `navigation/card-page.tsx` | 41 | 38 | 15 | 7 |
| `navigation/accordion-page.tsx` | 37 | 29 | 10 | 2 |
| `navigation/separator-page.tsx` | 38 | 35 | 18 | 7 |
| `navigation/app-page.tsx` | 29 | 24 | 8 | 38 |
| `patterns-integration/pi-import.tsx` | 11 | 9 | 2 | 2 |
| `patterns-integration/pi-context.tsx` | 12 | 4 | 3 | 2 |
| `patterns-integration/pi-customers.tsx` | 51 | 39 | 23 | 19 |
| `patterns-integration/pi-notify.tsx` | 11 | 7 | 7 | 7 |
| `patterns-integration/pi-analysis.tsx` | 17 | 12 | 4 | 15 |
| `patterns-integration/pi-app.tsx` | 17 | 17 | 8 | 5 |
| `patterns-integration/pi-verify.tsx` | 27 | 24 | 12 | 8 |
| `patterns-integration/pi-customer.tsx` | 42 | 37 | 19 | 18 |
| `patterns-integration/pi-account.tsx` | 22 | 21 | 4 | 9 |
| `overlays/discard-alert.tsx` | 4 | 4 | 0 | 0 |
| `navigation/app-sidebar.tsx` | 6 | 0 | 1 | 5 |
| `orphan` | 2 | 0 | 0 | 0 |

## Verification boundary

- Fixed Node LTS v26.14.0 checks after the second pass: `npm run typecheck`, `npm run preview:build`, `npm run site:typecheck`, `npm run site:build`, `npm run site:verify`, and `git diff --check` all exited 0. The static translation audit found 0 missing literal keys across 44 target TSX files; its two values containing Japanese are intentional full-width katakana/legal-name examples.
- The local browser and Playwright remain deferred until the shared test slot is assigned. Keyboard, focus, live-region, narrow-width, and shared Registry rendering require integrated runtime verification.
- `ExportDialog.locale` depends on Forms & Workflows commit `065ac380ceafd15e268728cd4477febbea315c07`; `ImportResultSummary.locale` depends on Data Management commit `8edd20a693527bbca41661bc32804460992cc07b`; `NotificationCenter.locale` depends on Gallery commit `ba88c9f89dc4eba1b56006464406129f2b6bba75`; the managed Toaster English close label depends on Preview shared commit `425880df3214dc8290cddb3793e4dfc0c93f2a94`. These commits are not ancestors of the isolated PR head and must be integrated before claiming all English interactions complete.
