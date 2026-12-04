# Interaction Preview locale coverage (draft)

Second-pass translation findings and per-entry source mapping are recorded in [interaction-locale-review.md](interaction-locale-review.md), [interaction-locale-review.tsv](interaction-locale-review.tsv), and the 306-call [dynamic path audit](interaction-dynamic-review.tsv). The second pass corrected the independent review's High findings and 501 generated or effective translation keys. A separate audit covered 162 Japanese literals in five imported data modules, including generated company names and server errors. Registration counts and semantic review status are recorded separately; browser confirmation and shared API integration remain pending.

Base: `bc43b28cf0507b3ea6e3062c9e128909d41e54fd`. The catalog in `preview/src/catalog.ts` points to the page components below. `patterns-integration` is a hidden verification application; its modules are listed separately because each route has distinct operations. The English strings are selected by `usePreviewLocale()` through `useInteractionText()` in the page components. With no locale, Japanese remains the default. IDs, option values, form data, and server calls remain unchanged.

This records **implementation scope and static confirmation**, not publication readiness. For every row below, the page source and its catalog entry were checked, the English branch was added to visible labels/copy in the indicated states, and fixed Node LTS `typecheck` and `preview:build` completed. No browser or Playwright confirmation was performed because the shared Registry test slot was unavailable. The generated translation dictionary has not received a full editorial review, and interaction behavior in English remains unverified in a browser.

Final local checks with Node `v26.14.0`: `npm run typecheck`, `npm run preview:build`, `npm run site:typecheck`, `npm run site:build`, and `git diff --check` all exited 0. An AST audit of 44 assigned TSX files found 0 Japanese string literals passed to `i18nText()` without a dictionary entry. One English dictionary value intentionally contains the full-width katakana example required by the existing input rule. This audit does not establish semantic translation quality or cover dynamic strings and shared Registry output.

The Japanese text in explicitly labeled Japanese examples (including Button, Input, Label, Select, Checkbox, Radio Group, Switch, Badge, Breadcrumb, Accordion, Tabs, and Card comparisons) remains Japanese in the English Preview and uses `lang="ja"` where the component accepts it. Those examples demonstrate the component with Japanese copy; surrounding instructions and controls are localized.

| Catalog page / file | English scope added | Confirmation still required |
| --- | --- | --- |
| `button` / `button-page.tsx` | Variants, size notes, button names, loading and submission status, accessible names, comparison copy | Click, Enter submit, loading and focus |
| `input` / `forms/input-page.tsx` | Labels, placeholders, values, states, messages and comparison copy | Input, readonly, disabled, validation |
| `textarea` / `forms/textarea-page.tsx` | Labels, limits, live count, readonly and comparison copy | Limit and resize behavior |
| `label` / `forms/label-page.tsx` | Label examples, help text, states and accessible copy | Association and keyboard focus |
| `select` / `forms/select-page.tsx` | Items and selected values while preserving option IDs, labels, status and help | Selection, keyboard and long labels |
| `checkbox` / `forms/checkbox-page.tsx` | Option labels, selected states and help | Checked and mixed states |
| `radio-group` / `forms/radio-group-page.tsx` | Legends, option labels, selected/error states | Arrow-key selection and error |
| `switch` / `forms/switch-page.tsx` | Labels and visible saving/success/failure states; internal Japanese status keys retained | Toggle, failed save and recovery |
| `field` / `forms/field-page.tsx` | Labels, descriptions, required/optional and errors | Error association and focus |
| `customer-form` / `forms/customer-form-page.tsx` | Fields, options, validation, error summary, live region and submitted result; validation rules unchanged | Invalid submit, error focus and valid submit |
| `badge` / `feedback/badge-page.tsx` | Badge labels, counts and descriptions | State variants |
| `avatar` / `feedback/avatar-page.tsx` | Names, initials and accessible labels | Image failure and fallback |
| `tooltip` / `feedback/tooltip-page.tsx` | Triggers, tooltip content and accessible labels | Hover, focus and dismiss |
| `alert` / `feedback/alert-page.tsx` | Alert title/description, dynamic error and instructions | Dynamic announcement |
| `toast` / `feedback/toast-page.tsx` | Actions, notification title/description, aggregation count and duration | Toast actions, aggregation, timeout and close label from shared Toaster API |
| `skeleton` / `feedback/skeleton-page.tsx` | Loaded row names, state and loading descriptions | Load completion and accessible state |
| `progress` / `feedback/progress-page.tsx` | Progress labels, counts and state text | Progress updates and announcement |
| `billing` / `feedback/billing-page.tsx` | Invoice filters, rows, JPY values, send progress, success/failure and alert counts | Filter, send, failure and empty state |
| `dialog` / `overlays/dialog-page.tsx` | Triggers, forms, selected values, nested state and close controls | Open, close, form and focus restoration |
| `alert-dialog` / `overlays/alert-dialog-page.tsx` | Confirmation title/body/actions, status and accessible labels; exact Japanese confirmation input remains invariant | Delete, exact-name confirmation and focus |
| `popover` / `overlays/popover-page.tsx` | Filter choices, selection count, result states and contact actions | Apply/reset, checkbox and keyboard |
| `dropdown-menu` / `overlays/dropdown-menu-page.tsx` | Visible menu items and action feedback; original Japanese action IDs retained | Menu selection, Sheet action and checkbox items |
| `sheet` / `overlays/sheet-page.tsx` | Trigger, form, selected row, save/delete results and dimensions | Open, save, delete and nested menus |
| `drawer` / `overlays/drawer-page.tsx` | Triggers, messages, notes and save feedback | Open, save, dismiss and focus |
| `sidebar` / `navigation/sidebar-page.tsx` | User, group names, controlled state, menu and descriptions through `app-sidebar.tsx` | Expand, collapse, mobile and keyboard |
| `tabs` / `navigation/tabs-page.tsx` | Tab titles, selected value, loading/aggregation feedback | Selection, keyboard and controlled tab |
| `breadcrumb` / `navigation/breadcrumb-page.tsx` | Crumbs, overflow count, current page and accessible copy | Overflow navigation and focus |
| `card` / `navigation/card-page.tsx` | Card title, invoice rows, states and actions | Card links and selected actions |
| `accordion` / `navigation/accordion-page.tsx` | FAQ, expansion instructions, dated activity and form labels | Single/multiple expansion and focus |
| `separator` / `navigation/separator-page.tsx` | Semantic labels, dates and descriptions | Semantic/decorative accessibility |
| `app` / `navigation/app-page.tsx` | Sidebar, customer and contract filters, selected options, facts and dates | Filter, navigation, responsive sidebar and details |
| `patterns-integration` / `pi-app.tsx` | Shell, access state, unsaved changes labels and route entry | Cross-route navigation and discard flow |
| `patterns-integration` / `pi-account.tsx` | Sign-in, account, step labels, validation and status | Authentication and step transitions |
| `patterns-integration` / `pi-analysis.tsx` | Conditions, stale summary, metrics, dates, JPY, customer counts and drill-down | Filter, refresh, stale result and position restore |
| `patterns-integration` / `pi-customer.tsx` | Detail, facts, edit, contact, save/undo/delete and English confirmation props | Permission, stale save, undo and deletion |
| `patterns-integration` / `pi-customers.tsx` | Table, filters, selection, bulk action and export feedback | Filtering, selection, bulk action and export |
| `patterns-integration` / `pi-import.tsx` | File picker, rejection errors, row count and shared result summary locale | CSV select, partial result and unknown result |
| `patterns-integration` / `pi-notify.tsx` | Feed titles, scope/target labels, settings and shared notification center locale | Incoming notice, read-all scope and setting save |
| `patterns-integration` / `pi-verify.tsx` | Verification controls and results | Verification cases and server state |

The following files are shared within these page families and have no standalone catalog entry: `navigation/app-sidebar.tsx` (sidebar and app menu labels), `overlays/discard-alert.tsx` (discard confirmation), `patterns-integration/pi-context.tsx` (access and connection states), and `patterns-integration/pi-parts.tsx` (breadcrumb/facts display). They were statically inspected with their callers. Shared Registry components are owned by other workers; this branch passes their optional locale/label props where available and depends on those commits being integrated. In particular, `ImportResultSummary` and `NotificationCenter` need their new locale API, and the Toaster needs its English close label from the managed Preview frame. The cross-owned `ExportDialog.locale` is supplied by Forms & Workflows commit `065ac380ceafd15e268728cd4477febbea315c07`; this branch passes `locale` and translates its column labels while preserving column IDs and exported row values.

The follow-up review of Patterns Integration separated saved free text from fixed UI values. `pi-parts.tsx` now renders `Facts.value` verbatim; its three callers were checked. `pi-customer.tsx` explicitly localizes contract status, region, plan, and monthly amount, while its note, email, and phone remain saved values. `pi-customers.tsx` explicitly localizes the Sheet's status and monthly amount, while email and phone remain saved values. The contact list renders each saved record verbatim, including a value that matches a translation key. The empty-list message and fact labels remain localized. `preview/tests/interaction-user-text.verify.mjs` stores `商談中` and `2026-12-03` through the mock server and checks raw saved values plus default Japanese, explicit Japanese, and English server-rendered output; the same strings used as fixed UI labels/date are localized only in English. Browser operation and permission transitions remain for the shared verification slot.

A further review separated mock customer names from names entered through editing or CSV import. `PiCustomer.nameOrigin` is `fixture` for the seeded 24 names and `input` for imported rows, changed names, or names entered in the edit form even when the saved spelling is unchanged. The form's existing `isInteracted("name")` supplies that last signal; unrelated saves, status changes, list snapshots, and detail fetches retain the provenance. The page helper localizes only `fixture` names; input names remain verbatim even when equal to a seeded name or a dictionary key. Its callers cover list text and selection labels, the Sheet title and bulk messages, detail and edit headings, breadcrumbs, status/undo and save notices, the contact Drawer, and analysis detail links. Form input, search, sorting, CSV values, and access checks still use the stored name. `preview/tests/interaction-customer-name.verify.mjs` uses the mock server and SSR to check seed, edit, unchanged spelling entered by the user, same-name import, list/detail snapshots, selection labels, breadcrumbs, notices, and Japanese default/explicit Japanese/English results. Browser focus, announcements, and full verification remain pending.
