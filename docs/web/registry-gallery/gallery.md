# Gallery and Reference Application

Status: Phase 2 review candidate. The official site is not published.

## Purpose and routes

The Gallery presents the working Reference Application first, followed by the 20 established Reference Pages. The list links to language-specific details at `/flow-design/{ja|en}/gallery/<slug>/`. Categories filter the list in the browser; filtering does not start a Page application. Direct detail URLs are generated as static HTML by `site/scripts/postbuild.mjs`, then hydrated by the site app. Each localized route, title, description, and source path is held in `site/content/pages.json`, following the Phase 1 route contract.

Reference Application has a dedicated fullscreen presentation at `/flow-design/{ja|en}/gallery/reference-application/?fullscreen=1`. The Gallery toolbar remains available to change viewport, theme, color, or reset the current demo. Reset clears the current demo and custom brand tokens, so the color control returns to Neutral; it retains the selected locale, theme, and width. Exiting fullscreen preserves the same detail route. Gallery uses the global site language selector and does not alter saved site preferences when resetting a demo.

## Product and preview boundary

The Gallery does not copy Registry Page components or the mock backend. Every `gallery.previewId` is checked against the established `preview/src/reference/pages/<group>/catalog.ts` entries by `npm run site:verify`. The Preview owner supplies `site/src/managed-preview.tsx`; Gallery loads it only when a detail is opened. Its `ManagedPreview` receives the existing `pages-*` or `reference-app` ID, locale, theme, brand, and width. It owns the sandboxed iframe, connection lifecycle, ready/error state, and reset through the Phase 1 `site/src/preview-contract.ts`. Gallery controls the surrounding responsive viewport and links. The 20 Page previews retain independent mock backends. Reference Application retains one mock backend across its pages. A state selector will be added only for states that the Preview adapter actually supports; passing generic state names does not change the existing Page behavior.

The fixed Preview frame URL and its sandbox permissions are Preview implementation details, defined in the shared contract. Gallery does not construct a second iframe protocol or change sandbox permissions. Gallery passes no account data, user content, credential, or untrusted URL into the Preview channel.

The existing `ReferenceApplication` and Page previews accept an optional `locale` prop, defaulting to Japanese. The Preview frame passes the Gallery locale to the same catalog Page. The English Reference Application Home uses the same mock backend and Strategic Dashboard route, with localized App Shell, Getting Started, dashboard controls, metric labels, date display, and yen currency. Operational Dashboard and the notification center use the same routes and backend in both languages. The other Page groups provide locale-aware route factories while retaining their existing Japanese route exports.

## English screen acceptance

The following table tracks the 20 established Pages and Reference Application. The image column records the 20 English Page JPEGs captured at fixed `9052a9d` on 2026-12-14 and the English Reference Application PNG captured at fixed `232ed2f`; it does not assert that every interactive, error, and accessibility state passed a page-specific browser review. “Pending” in the managed iframe column refers to that wider review. The focused Home/Gallery browser checks and the capture-time screen checks have narrower scopes. Demo organization, person, and customer names are mock data and may remain Japanese proper names.

| Existing preview ID | Area | English source and adapter | English managed iframe | English listing image |
| --- | --- | --- | --- | --- |
| `reference-app` | Reference Application | Common shell, both dashboards, and all six Page groups integrated; pending wider browser check | Pending | Current Home English PNG; captured at `232ed2f` |
| `pages-strategic-dashboard` | Dashboard | Implemented; chart and error copy added | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-operational-dashboard` | Dashboard | Implemented; jobs, issues, errors, chart, and accessible names added | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-data-list` | Data Management | Integrated from PR #30; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-record-detail` | Data Management | Integrated from PR #30; wider browser review pending | Limited ja/en capture and DOM check passed at `039f34e`; wider review pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-record-create` | Data Management | Integrated from PR #30; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-record-edit` | Data Management | Integrated from PR #30; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-analysis-overview` | Analytics | Integrated from PR #28; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-comparison-report` | Analytics | Integrated from PR #28; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-drill-down-detail` | Analytics | Integrated from PR #28; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-contract-registration` | Workflows | Integrated from PR #30; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-import` | Workflows | Integrated from PR #30; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-profile-settings` | Settings | Integrated from PR #28; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-organization-settings` | Settings | Integrated from PR #28; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-notification-settings` | Settings | Integrated from PR #28; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-sign-in` | Authentication | Integrated from PR #26; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-sign-up` | Authentication | Integrated from PR #26; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-account-recovery` | Authentication | Integrated from PR #26; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-initial-setup` | Authentication | Integrated from PR #26; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-member-management` | Administration | Integrated from PR #26; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |
| `pages-role-management` | Administration | Integrated from PR #26; pending browser check | Pending | Captured at fixed `9052a9d`; image hash checked |

## Content and installation links

The route manifest holds localized Gallery titles and the existing Page design document path. The Reference Application installation link resolves the Docs Get Started item from that same manifest when it is present; until the Docs branch is integrated, it leads to the Docs landing page. Page detail links resolve the matching Docs Page item when available. Pattern links resolve existing Pattern Docs items. These lookups do not maintain a second Gallery-specific route table.

The Reference Application data and accounts are fictional. The mock backend performs no external authentication, billing, mail sending, or notification delivery. The application view must display that distinction to users in both languages.

## Published images

`site/public/gallery-images/<previewId>.jpg` contains one listing image per Gallery item. Capture through the Gallery and its `ManagedPreview` adapter from a clean, fixed Git HEAD:

```sh
node site/scripts/capture-gallery.mjs ja
node site/scripts/capture-gallery.mjs en
# Review both manifest.json files, their network logs, and all staged images.
node site/scripts/apply-gallery-capture.mjs <Japanese evidence run> <English evidence run>
npm run site:build
npm run site:verify
```

The present 41 JPEGs were all captured at fixed `b2151ed` (21 Japanese and 20 English targets) and applied together with `apply-gallery-capture.mjs` on 2026-12-14. Each is 1440×755 and ends on a clean boundary (see the framing below). The [media provenance review](media-provenance-review.md#掲載画像の下端の調整2026-12-14) records both run IDs, manifest/network SHA-256, request counts, the build/served digest, every new and previous image SHA-256, the current 41-file digest and the visual comparison of all 41 pairs: 26 images changed and 15 are byte-identical to the previous capture. The previous capture at fixed `9052a9d` ([earlier section](media-provenance-review.md#常時表示の文の削減に伴う全件の再撮影2026-12-14)) showed the always-visible text removed for Issue #50 and the Gallery frame changed in PR #51, but ended each image at the frame's bottom edge, often in the middle of a table row, a form field, a metric row or a chart. These checks do not establish comprehensive Gallery browser acceptance.

The full Japanese run captures all 21 Gallery items. `node site/scripts/capture-gallery.mjs en` captures the 20 established Page previews as `-en.jpg` files. The English Reference Application feature card is the explicit exception: it uses Website's `site/public/images/reference-application-dashboard-en.png`, so the English list still has 21 image slots. The script starts the built Gallery on loopback port 5199 (or `GALLERY_CAPTURE_PORT` 5198 or 5200; the preview frame accepts only these local origins), uses its managed iframe at a 1440px desktop width, and signs in to the Reference Application through the normal fictional demo form for the Japanese feature image. It uses only the existing in-process mock data.

Each listing image keeps the managed frame's size, so every Gallery card shows it at the same scale, and ends on a clean boundary. Before the screenshot, the script finds each scrolled area whose bottom edge is the frame's bottom edge (the document, or an inner scroll container such as the AppShell main region). In each area, `galleryFrameCut` in `site/scripts/gallery-capture-evidence.mjs` moves a line up from that edge until it crosses no text line, control, graphic or bordered or filled box up to 220px tall, and either leaves at least 16px of empty space before the next content or lies on a table-row boundary. A chart that would be cut, or a section that would show only its heading, moves the line above that section. The area's content below the line is hidden with `visibility: hidden`, so the layout does not change. Fixed and sticky elements and other areas, such as the Settings side panel, are not changed. If the line would leave less than 35% of the area, the area is left as it is. The manifest records, per item, each area's bottom edge, the line, the steps that moved it and the number of hidden elements.

Every capture run removes the previous `site/dist`, builds the Site from its clean fixed HEAD, saves build stdout and the digest and per-file hashes of the new output, and verifies the served output and HEAD again after capture. Untracked files that could enter the build are rejected; the dependency `node_modules` directory or symlink is the only allowed untracked path. The run writes `manifest.json`, `stdout.log`, `network.jsonl`, `build.log`, `build-files.json`, `vite.log`, and staged JPEGs under an ignored `site/screenshots/gallery-capture-evidence/<run-id>/` directory. Set `GALLERY_CAPTURE_EVIDENCE_DIR` to use a separate output root; paths through symlinks into public or build directories are rejected. The manifest records the Git head, exact commands, Node version, mock fixture/catalog hashes, each item and its page/frame route, image dimensions and SHA-256, request/failure counts, and the English feature exception with its existing PNG hash. `network.jsonl` records each browser request and response with the Gallery item ID, resource type, status or failure. The script blocks HTTP and WebSocket traffic outside the loopback origin and requests for the unverified `avatars/landscape.png` and `portrait.png`; any such request fails the run. Capturing never writes to `site/public/gallery-images/`.

After reviewing both complete runs, the separate apply command requires the same fixed HEAD and output digest in Japanese and English. It verifies that all five required nonempty evidence files belong to each run, match their hashes, and contain a nonempty build output list matching the recorded digest. It checks item counts, dimensions and image hashes before reading or staging JPEGs. It then prepares all 41 JPEGs outside `site/public` and replaces the image directory with rollback on an application error. The apply record is prepared before the replacement; if the final record write fails after a successful replacement, the command reports the completed application and the audit recovery path without treating the images as a failed partial update. The English Page listing image paths were connected in `site/content/pages.json` at `180787f`; current image provenance is the 2026-12-14 recapture above. This file connection and image check do not replace wider interactive or accessibility review.

The initial 21 Japanese JPEGs were added in commit `02f0d73` from the then-existing standalone Preview at 1280 × 800. Their capture stdout, network requests, and capture-time head were not retained, so that old acquisition cannot be reconstructed. The previous 21 Japanese and 20 English JPEGs were captured from the local managed Preview at fixed `71dee1f9584ddd6162b05063823040bef2a69bf4` and adopted in `180787f`. Their manifest, five referenced evidence files per run, 41 image hashes, and 492 local request/response pairs were rechecked for the [media provenance review](media-provenance-review.md#再撮影の原証拠と現行ファイル); failures, blocked requests, and HTTP errors were zero. The two Record Detail images have the later fixed `039f34e` origin. At that stage the other 39 matched `180787f`; the 2026-12-07 rename subsequently replaced 15 of the 41 JPEGs (captured at fixed `5bd955f`), the 2026-12-14 recapture at fixed `9052a9d` replaced all 41, and the 2026-12-14 capture at fixed `b2151ed` changed the framing of 26 of them (the other 15 are byte-identical). The former English Flow Business card used the separately recaptured Home PNG from fixed `ae363e5`; the current card uses the renamed Home PNG from fixed `232ed2f`. Original old JPEG bytes remain in public feature-branch Git trees; the current captures do not determine permission for that history. Other review screenshots belong in the ignored `site/screenshots/` directory.

## Verification

`npm run site:verify` checks 21 Gallery routes, catalog IDs, source Pattern links, generated image files, localized HTML, sitemap inclusion, and search entries. `site/tests/gallery.spec.ts` checks the list count, category filter, localized detail route, viewport and theme controls, fullscreen URL, Docs link, language switch, regular Reference Application login, English Dashboard content, and reset. At the media candidate, the focused `site/tests/website.spec.ts` and `site/tests/gallery.spec.ts` run passed 18 tests against the same Home image and code blobs recorded in the [media review](media-provenance-review.md#既存の-18-件の検品と今回の作業-tree). This does not establish all Page-specific states or a formal full-pair result; the coordinator owns any remaining shared-lock browser gate.
