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

The following table tracks the 20 established Pages and Reference Application. The image column records 19 English Page JPEGs retained from fixed `71dee1f`, one Record Detail JPEG from fixed `039f34e`, and the English Reference Application PNG previously recaptured at fixed `ae363e5`; it does not assert that every interactive, error, and accessibility state passed a page-specific browser review. “Pending” in the managed iframe column refers to that wider review. The focused Home/Gallery browser checks and the capture-time screen checks have narrower scopes. Demo organization, person, and customer names are mock data and may remain Japanese proper names.

| Existing preview ID | Area | English source and adapter | English managed iframe | English listing image |
| --- | --- | --- | --- | --- |
| `reference-app` | Reference Application | Common shell, both dashboards, and all six Page groups integrated; pending wider browser check | Pending | Current Home English PNG; capture rechecked |
| `pages-strategic-dashboard` | Dashboard | Implemented; chart and error copy added | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-operational-dashboard` | Dashboard | Implemented; jobs, issues, errors, chart, and accessible names added | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-data-list` | Data Management | Integrated from PR #30; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-record-detail` | Data Management | Integrated from PR #30; wider browser review pending | Limited ja/en capture and DOM check passed at `039f34e`; wider review pending | Replaced from fixed `039f34e` single-target English run; image hash checked |
| `pages-record-create` | Data Management | Integrated from PR #30; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-record-edit` | Data Management | Integrated from PR #30; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-analysis-overview` | Analytics | Integrated from PR #28; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-comparison-report` | Analytics | Integrated from PR #28; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-drill-down-detail` | Analytics | Integrated from PR #28; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-contract-registration` | Workflows | Integrated from PR #30; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-import` | Workflows | Integrated from PR #30; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-profile-settings` | Settings | Integrated from PR #28; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-organization-settings` | Settings | Integrated from PR #28; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-notification-settings` | Settings | Integrated from PR #28; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-sign-in` | Authentication | Integrated from PR #26; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-sign-up` | Authentication | Integrated from PR #26; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-account-recovery` | Authentication | Integrated from PR #26; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-initial-setup` | Authentication | Integrated from PR #26; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-member-management` | Administration | Integrated from PR #26; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |
| `pages-role-management` | Administration | Integrated from PR #26; pending browser check | Pending | Captured at `71dee1f`; current JPEG checked |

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

The present 41 JPEGs comprise 39 files retained byte-for-byte from the `71dee1f` capture adopted at `180787f`, and the two Record Detail files replaced from fixed `039f34e` single-target runs. Their run IDs, manifest/network/image SHA-256, 1440×761 dimensions, and current 41-file digest are in the [media provenance review](media-provenance-review.md#顧客詳細-2-jpeg-の限定再撮影と現行-tree). Each new run selected one locale and one managed Preview iframe; the outer Gallery detail page also requested the then-current local old JPEG. The saved new JPEG is the iframe screen, not that outer-page asset. A separate limited DOM check confirmed fixture customer `cus_0002`, an empty phone, the `未登録` / `Not registered` display, and absence of the old phone. These checks do not establish comprehensive Gallery browser acceptance. The 21+20-file `apply-gallery-capture.mjs` workflow below remains for complete runs; it was not used for this two-file replacement.

The full Japanese run captures all 21 Gallery items. `node site/scripts/capture-gallery.mjs en` captures the 20 established Page previews as `-en.jpg` files. The English Reference Application feature card is the explicit exception: it uses Website's `site/public/images/reference-application-dashboard-en.png`, so the English list still has 21 image slots. The script starts the built Gallery on loopback port 5199 (or the isolated `GALLERY_CAPTURE_PORT`), uses its managed iframe at a 1440px desktop width, and signs in to the Reference Application through the normal fictional demo form for the Japanese feature image. It uses only the existing in-process mock data.

Every capture run removes the previous `site/dist`, builds the Site from its clean fixed HEAD, saves build stdout and the digest and per-file hashes of the new output, and verifies the served output and HEAD again after capture. Untracked files that could enter the build are rejected; the dependency `node_modules` directory or symlink is the only allowed untracked path. The run writes `manifest.json`, `stdout.log`, `network.jsonl`, `build.log`, `build-files.json`, `vite.log`, and staged JPEGs under an ignored `site/screenshots/gallery-capture-evidence/<run-id>/` directory. Set `GALLERY_CAPTURE_EVIDENCE_DIR` to use a separate output root; paths through symlinks into public or build directories are rejected. The manifest records the Git head, exact commands, Node version, mock fixture/catalog hashes, each item and its page/frame route, image dimensions and SHA-256, request/failure counts, and the English feature exception with its existing PNG hash. `network.jsonl` records each browser request and response with the Gallery item ID, resource type, status or failure. The script blocks HTTP and WebSocket traffic outside the loopback origin and requests for the unverified `avatars/landscape.png` and `portrait.png`; any such request fails the run. Capturing never writes to `site/public/gallery-images/`.

After reviewing both complete runs, the separate apply command requires the same fixed HEAD and output digest in Japanese and English. It verifies that all five required nonempty evidence files belong to each run, match their hashes, and contain a nonempty build output list matching the recorded digest. It checks item counts, dimensions and image hashes before reading or staging JPEGs. It then prepares all 41 JPEGs outside `site/public` and replaces the image directory with rollback on an application error. The apply record is prepared before the replacement; if the final record write fails after a successful replacement, the command reports the completed application and the audit recovery path without treating the images as a failed partial update. The English Page listing image paths were connected in `site/content/pages.json` at `180787f`; the 39 retained JPEGs match the capture images and adoption commit; the two Record Detail paths instead match the later fixed `039f34e` runs. This file connection and image check do not replace wider interactive or accessibility review.

The initial 21 Japanese JPEGs were added in commit `02f0d73` from the then-existing standalone Preview at 1280 × 800. Their capture stdout, network requests, and capture-time head were not retained, so that old acquisition cannot be reconstructed. The previous 21 Japanese and 20 English JPEGs were captured from the local managed Preview at fixed `71dee1f9584ddd6162b05063823040bef2a69bf4` and adopted in `180787f`. Their manifest, five referenced evidence files per run, 41 image hashes, and 492 local request/response pairs were rechecked for the [media provenance review](media-provenance-review.md#再撮影の原証拠と現行ファイル); failures, blocked requests, and HTTP errors were zero. The two Record Detail images now have the later fixed `039f34e` origin; the other 39 still match `180787f`. The former English Flow Business card used the separately recaptured Home PNG from fixed `ae363e5`. Original old JPEG bytes remain in public feature-branch Git trees; the current captures do not determine permission for that history. Other review screenshots belong in the ignored `site/screenshots/` directory.

## Verification

`npm run site:verify` checks 21 Gallery routes, catalog IDs, source Pattern links, generated image files, localized HTML, sitemap inclusion, and search entries. `site/tests/gallery.spec.ts` checks the list count, category filter, localized detail route, viewport and theme controls, fullscreen URL, Docs link, language switch, regular Reference Application login, English Dashboard content, and reset. At the media candidate, the focused `site/tests/website.spec.ts` and `site/tests/gallery.spec.ts` run passed 18 tests against the same Home image and code blobs recorded in the [media review](media-provenance-review.md#既存の-18-件の検品と今回の作業-tree). This does not establish all Page-specific states or a formal full-pair result; the coordinator owns any remaining shared-lock browser gate.
