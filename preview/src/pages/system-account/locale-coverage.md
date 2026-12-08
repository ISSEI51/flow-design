# System & Account Preview locale coverage

The Japanese Preview is the default. English copy is selected by
`PreviewLocaleProvider` and `usePreviewLocale()`. Mock server identifiers,
permissions, job states, and transitions retain their existing values; display
copy is translated at the page boundary.

| Catalog Pattern | English display and actions covered | Remaining verification |
| --- | --- | --- |
| Authentication | Sign-in, sign-up, email validation, MFA methods and code guidance, password reset, session states, sample destinations, and accessible labels | Interactive transitions and focus behavior need the assigned browser verification slot. Mock customer company names remain Japanese data. |
| Settings | Personal and organization categories, search, save states, conflicts, policy and plan guidance, notification settings, and destructive actions | Interactive save races, permission changes, and responsive layout need browser verification. |
| Onboarding | First-screen decision, organization creation, invitations, checklist, sample customers, empty states, and recovery controls | Multi-step persistence and simulated server outcomes need browser verification. |
| Permission States | Action restrictions, access pages, permission matrix, role changes, request states, read-only states, and denial reasons | Role changes and focus recovery need browser verification. |
| System States | Connection, incidents, maintenance, offline registration, job status, recovery, dates, and announcements | Job announcements depend on the shared Registry API in commit `4364a1b`; live transitions need browser verification. |
| Notifications | Center and list operations, unread states, navigation, delivery lifecycle, browser permission, dates, and product-specific notification titles | Internal center labels depend on Gallery commit `ba88c9f`; new-item and scope transitions need browser verification. |
| Account App | Shared authentication, settings, onboarding, permissions, system, and notification views; integrated route labels and notices | It reads `window` during initial render and cannot be rendered with Node SSR. Its integrated route and state transitions need browser verification. |

The six documentation pages were rendered in English with Node SSR at the
initial implementation head. The independent review at `4e7a19282ec9081ae399956927077a34e10e346f`
identified additional composed strings and accessible names. The follow-up
localized notification deletion outcomes, permission request and role-change
outcomes, revoked-permission actions, settings policy reasons, maintenance,
and the smaller account, onboarding, and notification captions. Japanese
branches and operation decisions retain their existing behavior.

The independent recheck at `d8dbd868f64d8f59de098033c7151a514c74194f`
found three remaining Permission States display strings. The follow-up now
formats the expanded plan explanation, customer and export counts, and the
simulated administrator's request in both locales. Node 26 Vite SSR module
evaluation passed 12 assertions covering the original Japanese sentences,
English plan feature list, and English zero, singular, and plural counts.

The organization security panel also uses the existing English labels for
Organization SSO, Required, and Optional. Node 26 SSR checked the standard
and business plan branches, MFA and SSO required/optional states, Japanese
default text, and adjacent entitlement, audit, and contact copy; the English
panel output contained no Japanese characters in those states.

Shared dependencies remain separate from this page-only branch: Compare labels
`425880df3214dc8290cddb3793e4dfc0c93f2a94`, Job Status labels and
announcements `4364a1b57244f2e4bf33da21ecfea115f5d52952`, Notification
Center labels `ba88c9f89dc4eba1b56006464406129f2b6bba75`, and AppLink's
new-tab accessible name `f43ff866bc5c73be83ffa94fe05c03e64279644e`.
These commits are not duplicated here. Browser verification of interactive
states and integrated Account App routes remains pending an assigned slot.
