# Gallery and Flow Business

Status: Phase 2 review candidate. The official site is not published.

## Purpose and routes

The Gallery presents the working Flow Business application first, followed by the 20 established Reference Pages. The list links to language-specific details at `/flow-design/{ja|en}/gallery/<slug>/`. Categories filter the list in the browser; filtering does not start a Page application. Direct detail URLs are generated as static HTML by `site/scripts/postbuild.mjs`, then hydrated by the site app. Each localized route, title, description, and source path is held in `site/content/pages.json`, following the Phase 1 route contract.

Flow Business has a dedicated fullscreen presentation at `/flow-design/{ja|en}/gallery/flow-business/?fullscreen=1`. The Gallery toolbar remains available to change viewport, theme, color, or reset the current demo. Reset clears the current demo and custom brand tokens, so the color control returns to Neutral; it retains the selected locale, theme, and width. Exiting fullscreen preserves the same detail route. Gallery uses the global site language selector and does not alter saved site preferences when resetting a demo.

## Product and preview boundary

The Gallery does not copy Registry Page components or the mock backend. Every `gallery.previewId` is checked against the established `preview/src/reference/pages/<group>/catalog.ts` entries by `npm run site:verify`. The Preview owner supplies `site/src/managed-preview.tsx`; Gallery loads it only when a detail is opened. Its `ManagedPreview` receives the existing `pages-*` or `reference-app` ID, locale, theme, brand, and width. It owns the sandboxed iframe, connection lifecycle, ready/error state, and reset through the Phase 1 `site/src/preview-contract.ts`. Gallery controls the surrounding responsive viewport and links. The 20 Page previews retain independent mock backends. Flow Business retains one mock backend across its pages. A state selector will be added only for states that the Preview adapter actually supports; passing generic state names does not change the existing Page behavior.

The fixed Preview frame URL and its sandbox permissions are Preview implementation details, defined in the shared contract. Gallery does not construct a second iframe protocol or change sandbox permissions. Gallery passes no account data, user content, credential, or untrusted URL into the Preview channel.

The existing `ReferenceApplication` and Page previews accept an optional `locale` prop, defaulting to Japanese. The Preview frame passes the Gallery locale to the same catalog Page. The English Flow Business Home uses the same mock backend and Strategic Dashboard route, with localized App Shell, Getting Started, dashboard controls, metric labels, date display, and yen currency. Operational Dashboard and the notification center use the same routes and backend in both languages. The other Page groups provide locale-aware route factories while retaining their existing Japanese route exports.

## English screen acceptance

The following table tracks the 20 established Pages and Flow Business. “Implemented, pending browser check” means source localization and type checking are complete, but the English managed iframe has not yet passed the shared browser validation slot. The Page groups remain subject to their owners' independent checks before Gallery integration. Each item needs review of visible copy, controls, validation and error states, accessible names, and the matching listing image. Demo organization, person, and customer names are mock data and may remain Japanese proper names.

| Existing preview ID | Area | English source and adapter | English managed iframe | English listing image |
| --- | --- | --- | --- | --- |
| `reference-app` | Flow Business | Common shell, both dashboards, Data Management, Workflows, Analytics, and Settings integrated; Authentication and Administration pending | Pending | Verified English dashboard source from Website |
| `pages-strategic-dashboard` | Dashboard | Implemented; chart and error copy added | Pending | Pending capture |
| `pages-operational-dashboard` | Dashboard | Implemented; jobs, issues, errors, chart, and accessible names added | Pending | Pending capture |
| `pages-data-list` | Data Management | Integrated from PR #30; pending browser check | Pending | Pending capture |
| `pages-record-detail` | Data Management | Integrated from PR #30; pending browser check | Pending | Pending capture |
| `pages-record-create` | Data Management | Integrated from PR #30; pending browser check | Pending | Pending capture |
| `pages-record-edit` | Data Management | Integrated from PR #30; pending browser check | Pending | Pending capture |
| `pages-analysis-overview` | Analytics | Integrated from PR #28; pending browser check | Pending | Pending capture |
| `pages-comparison-report` | Analytics | Integrated from PR #28; pending browser check | Pending | Pending capture |
| `pages-drill-down-detail` | Analytics | Integrated from PR #28; pending browser check | Pending | Pending capture |
| `pages-contract-registration` | Workflows | Integrated from PR #30; pending browser check | Pending | Pending capture |
| `pages-import` | Workflows | Integrated from PR #30; pending browser check | Pending | Pending capture |
| `pages-profile-settings` | Settings | Integrated from PR #28; pending browser check | Pending | Pending capture |
| `pages-organization-settings` | Settings | Integrated from PR #28; pending browser check | Pending | Pending capture |
| `pages-notification-settings` | Settings | Integrated from PR #28; pending browser check | Pending | Pending capture |
| `pages-sign-in` | Authentication | Assigned to Authentication / Administration | Pending | Pending capture |
| `pages-sign-up` | Authentication | Assigned to Authentication / Administration | Pending | Pending capture |
| `pages-account-recovery` | Authentication | Assigned to Authentication / Administration | Pending | Pending capture |
| `pages-initial-setup` | Authentication | Assigned to Authentication / Administration | Pending | Pending capture |
| `pages-member-management` | Administration | Assigned to Authentication / Administration | Pending | Pending capture |
| `pages-role-management` | Administration | Assigned to Authentication / Administration | Pending | Pending capture |

## Content and installation links

The route manifest holds localized Gallery titles and the existing Page design document path. The Flow Business installation link resolves the Docs Get Started item from that same manifest when it is present; until the Docs branch is integrated, it leads to the Docs landing page. Page detail links resolve the matching Docs Page item when available. Pattern links resolve existing Pattern Docs items. These lookups do not maintain a second Gallery-specific route table.

The Flow Business data and accounts are fictional. The mock backend performs no external authentication, billing, mail sending, or notification delivery. The application view must display that distinction to users in both languages.

## Published images

`site/public/gallery-images/<previewId>.jpg` contains one listing image per Gallery item. Regenerate images through the built Gallery and its `ManagedPreview` adapter:

```sh
npm run site:build
node site/scripts/capture-gallery.mjs
npm run site:build
```

The script starts a loopback server on port 5199, loads each localized Gallery detail in Chromium with reduced motion, and captures its managed iframe as JPEG. `node site/scripts/capture-gallery.mjs en` selects the English route and adds `-en` to each image name. For Flow Business it signs in through the regular demo form and captures its dashboard. It fails if either unverified `preview/public/avatars/landscape.png` or `portrait.png` is requested during a capture. The 21 Japanese JPG files are current listing assets. The English Gallery feature reuses Website's verified screenshot at `site/public/images/flow-business-dashboard-en.png`; its manifest path is shared by static HTML and the hydrated list. Other review screenshots belong in the ignored `site/screenshots/` directory. The remaining Page listing images use Japanese until their existing Pages have verified English rendering.

## Verification

`npm run site:verify` checks 21 Gallery routes, catalog IDs, source Pattern links, generated image files, localized HTML, sitemap inclusion, and search entries. `site/tests/gallery.spec.ts` checks the list count, category filter, localized detail route, viewport and theme controls, fullscreen URL, Docs link, language switch, regular Flow Business login, English Dashboard content, and reset. The Preview owner verifies frame rendering and lifecycle; final integration verifies Gallery at desktop and mobile widths. Run full browser validation under the repository-wide shared lock after coordinating with the orchestrator.
