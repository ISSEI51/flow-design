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

The six documentation pages were rendered in English with Node SSR. The
remaining Japanese strings in that initial render are mock proper names and
shared Preview labels. Compare's Use/Avoid labels are provided by shared commit
`425880d`. AppLink's new-tab accessible label is awaiting the Preview
foundation owner's shared change. The shared commits are not duplicated in
this page-only branch.
