# Gallery and Flow Business

Status: Phase 2 review candidate. The official site is not published.

## Purpose and routes

The Gallery presents the working Flow Business application first, followed by the 20 established Reference Pages. The list links to language-specific details at `/flow-design/{ja|en}/gallery/<slug>/`. Categories filter the list in the browser; filtering does not start a Page application. Direct detail URLs are generated as static HTML by `site/scripts/postbuild.mjs`, then hydrated by the site app. Each localized route, title, description, and source path is held in `site/content/pages.json`, following the Phase 1 route contract.

Flow Business has a dedicated fullscreen presentation at `/flow-design/{ja|en}/gallery/flow-business/?fullscreen=1`. The Gallery toolbar remains available to change viewport, theme, color, or reset the current demo. Exiting fullscreen preserves the same detail route. Gallery uses the global site language selector and does not alter saved site preferences when resetting a demo.

## Product and preview boundary

The Gallery does not copy Registry Page components or the mock backend. Every `gallery.previewId` is checked against the established `preview/src/reference/pages/<group>/catalog.ts` entries by `npm run site:verify`. The Preview owner supplies `site/src/managed-preview.tsx`; Gallery loads it only when a detail is opened. Its `ManagedPreview` receives the existing `pages-*` or `reference-app` ID, locale, theme, brand, and width. It owns the sandboxed iframe, connection lifecycle, ready/error state, and reset through the Phase 1 `site/src/preview-contract.ts`. Gallery controls the surrounding responsive viewport and links. The 20 Page previews retain independent mock backends. Flow Business retains one mock backend across its pages. A state selector will be added only for states that the Preview adapter actually supports; passing generic state names does not change the existing Page behavior.

The fixed Preview frame URL and `sandbox="allow-scripts"` are Preview implementation details, defined in the shared contract. Gallery does not construct a second iframe protocol or grant more sandbox permissions. Gallery passes no account data, user content, credential, or untrusted URL into the Preview channel.

## Content and installation links

The route manifest holds localized Gallery titles and the existing Page design document path. Detail links lead to the Docs landing page for installation and to the source Page specification for design rationale. Pattern links point to the established Pattern documents. Once Documentation adds stable localized item routes, the final integration can map the existing source paths to those routes without maintaining a second Gallery-specific route table.

The Flow Business data and accounts are fictional. The mock backend performs no external authentication, billing, mail sending, or notification delivery. The application view must display that distinction to users in both languages.

## Published images

`site/public/gallery-images/<previewId>.jpg` contains one listing image per Gallery item. Regenerate images through the built Gallery and its `ManagedPreview` adapter:

```sh
npm run site:build
node site/scripts/capture-gallery.mjs
npm run site:build
```

The script starts a loopback server on port 5199, loads each localized Gallery detail in Chromium with reduced motion, and captures its managed iframe as JPEG. For Flow Business it signs in to the fictional backend through the existing test control and captures its dashboard. It fails if either unverified `preview/public/avatars/landscape.png` or `portrait.png` is requested during a capture. The 21 JPG files are publication assets. Other review screenshots belong in the ignored `site/screenshots/` directory. The current image set is Japanese; English live previews depend on the Preview owner's locale adapter.

## Verification

`npm run site:verify` checks 21 Gallery routes, catalog IDs, source Pattern links, generated image files, localized HTML, sitemap inclusion, and search entries. `site/tests/gallery.spec.ts` checks the list count, category filter, localized detail route, viewport control, fullscreen URL, Docs link, and language switch. The Preview owner verifies actual frame rendering and state/reset semantics; final integration must verify those behaviors with Gallery at desktop and mobile widths. Run the full browser validation under the repository-wide shared lock only after coordinating with the orchestrator.
