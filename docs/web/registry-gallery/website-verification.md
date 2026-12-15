# Website verification — Phase 2

## Build and behavior

Base: `89d65c7cc89bd3aa324cbb3b29607149ba061b21` (`origin/main`, PR #16 merged). Website view commit: `afb609ff15f5907e884c8b3125d16b9950015da6`. Static HTML connection commit: `22f73451fec45d7143f40674a2ab1567957555b2`.

- `npm run site:typecheck`, `npm run site:build`, and `npm run site:verify`: passed after the Website changes.
- `npm run site:test`: 11 passed, 0 failed on the built site at port 5200 in the final run. An earlier attempt stopped before any test because a server in another worktree occupied port 5200. A temporary copy of the same site Playwright config with port 5199 ran 11 tests successfully while the shared port was occupied; that temporary config was removed.
- `npm run site:test:dev`: 2 passed, 0 failed at port 5198, including the byte-equivalent preview artifacts and managed iframe protocol.
- The direct HTML regression first failed because `postbuild.mjs` emitted the hero but not the new sections. The same test passed after the shared static renderer was connected. The test checks localized content and rejects the other language's section text. Existing head, search, locale routing, theme, and preview protocol tests passed.
- No full-pair browser verification was run by this Website worker. The change is limited to the official site; the coordinator controls the shared full-pair lock and any required integration run.

## Source images and visual review

The original `site/public/images/flow-business-dashboard.png` and `flow-business-dashboard-mobile.png` were captures of the existing `preview/#/reference-app?route=dashboard.strategic` screen after signing in as the fixture user `usr_sato` and dismissing the completion notice. The application displays simulated data. The captures contain initials from the built-in Avatar fallback and contain no `preview/public/avatars/landscape.png` or `portrait.png` asset. No generated product screen or external image is included.

The first English Home captures, introduced in `8c5833d`, used separate paths at `site/public/images/flow-business-dashboard-en.png` and `flow-business-dashboard-en-mobile.png`; the Japanese Home kept its original files. Those first English images came from the actual `/flow-design/en/gallery/flow-business/` managed preview in an isolated capture worktree combining Website `6c0992b8e9291bf5fa26f0d3c12470010dadbc0d`, Gallery `464352dad7b73b7c042750c1f96b5ef65c383d52`, and Preview `e4fba155c5bdff04cf99da84cdb0b6665a9ba38e` (local integration head `63016ba3fefe006becdb9a190f59736dcd3b2aeb`). `site:typecheck`, `site:build`, and `site:verify` passed on that integration. The capture used the displayed demo account for normal sign-in, the headquarters sales workspace Home, and the Strategic Dashboard after `Business overview` and the MRR value `~¥97.4M` appeared. The completion notice was closed. The Gallery page screenshot was not used because its 1440 px iframe was clipped at the right edge; Playwright captured only the application iframe at 1440 px desktop and 390 px mobile widths. The mobile session remained signed in with the same App Shell after scrolling the Gallery page away from and back to the frame. Temporary capture styles increased only the iframe height so the PNGs include the application through its metrics; they did not change application text or graphics. The images show the real English interface with the Japanese workspace and user names from the demo data, and use only the Avatar fallback. The shared verification lock was acquired and released for each capture, with no listener remaining on port 5198. The first English capture's complete network log and manifest are unavailable, so this paragraph is a contemporary production record rather than a reconstructed request audit.

The 2026-12-04 candidate `6dcd2de1015b91ecec9aa8a1012a07d755032566` replaced both English PNG bytes from a standalone Preview capture at fixed `ae363e5dfbc6e2f5a1dc1f5da037a2d54a3a5b6e`. Its manifest, network log, and all four image hashes were rechecked for the [media provenance review](media-provenance-review.md#再撮影の原証拠と現行ファイル): 12 local requests and 12 HTTP 200 responses across Japanese and English desktop/mobile, with no blocked, failed, external, or old Avatar requests. That candidate’s English desktop file was 1440×901 (SHA-256 `760954b5c82859905f7aa30092070bcfb5e137c88edd026680cf14438b31e165`); mobile is 390×1201 (SHA-256 `e4cd5d7b1c774267917a103ac8367c0e9543522623d9b0cfcfa096fbe998ac35`). Its Japanese pair matched the same capture byte-for-byte. This technical evidence does not close the separate permission review for visible content.

The current public name is **Reference Application**. At fixed `232ed2f476bf29bb8c1a743a1f2b4a504a5f7e83`, a standalone Preview capture produced four renamed Home PNGs with run ID `2026-12-07T02-36-34-718Z-ba8efca1`. Manifest SHA-256 is `c6b47238c5cbf26bc1dfd62721c779354e1f9703b44a2df66b906312bc256fbd`; network SHA-256 is `9ee3be947d5482059b846c3215d6a2aacd79fe8573bedcdf3f3e718a5f6004d2`. All five evidence file hashes match the manifest, with 12 local GET and 12 HTTP 200 responses, no external, blocked or old Avatar requests. The paths and image hashes of that capture are in the [media provenance review](media-provenance-review.md#現行公開名への変更と限定採用2026-12-07). The Japanese and English desktop pixels changed to show the new name; the two mobile PNGs were renamed but remained byte-identical to the previous captures. The Home and Gallery image references, alt text, route, sitemap and search sources use the new name. The old URL and file names in the preceding paragraphs describe historical captures and are not current public routes or assets. The internal Preview ID `reference-app` stays unchanged. Historical release notes retain the former name as a record of that release.

On 2026-12-15 all eight Home PNGs (Japanese and English, light and dark, desktop and mobile) were recaptured from the Gallery's managed preview at fixed `d6082ecc86c9ccbbb4f76ee24636d55167d6121c`, run ID `2026-12-15T04-28-19-663Z-home-f6f8f9b8`. The previous PNGs showed text that the Pages no longer render: 「模擬のデータです。」 / "Demo data." and the note under the key metrics that the change against the previous month is not shown. Each desktop PNG is 1440×900 and each mobile PNG is 390×1200; the previous English PNGs were 1440×901 and 390×1201, because the iframe was at a fractional position. The dark PNGs show the site's Dark palette (`site/src/preview-theme.css`); the four previous dark PNGs, added in `b06473c`, had no capture record. The run, its request counts and every current and previous image hash are in the [media provenance review](media-provenance-review.md#カードの右側の切れの解消と-home-の再撮影2026-12-15).

After the Home source switch, `site:typecheck`, `site:build`, and `site:verify` passed on the Website branch; `site:verify` checked 8 localized HTML pages, 206 search entries, and 1,744 Markdown headings. The two targeted `website.spec.ts` tests passed: direct HTML selects separate English and Japanese image paths, and the browser loads the English image at 1440 px and 390 px. The latter test checks the decoded image and `currentSrc`, so a missing or wrong responsive source fails.

Site screenshots are ignored by Git under `site/screenshots/`. The following were inspected visually:

- `home-en-1440-light-final.png`, `home-ja-320-light-final.png`
- `philosophy-en-1280-light-final.png`, `philosophy-ja-390-dark-final.png`
- `website-webkit-ja-home-320-light.png`, `website-webkit-ja-philosophy-390-dark.png`
- `website-firefox-ja-home-320-light.png`, `website-firefox-ja-philosophy-390-dark.png`
- `docs-en-1280-overview.png`, `gallery-ja-390-overview.png` (Phase 1 overviews; final content belongs to the Documentation and Gallery owners)

Across these captures, the page did not exceed the viewport width. The 320 px review found and fixed a wrapped mobile menu label and overly large Japanese hero type. The screenshots show the source application at desktop and mobile widths, with labels identifying it as a test preview. Keyboard focus, mobile navigation, locale switching, and theme switching are covered by site Playwright tests.

## Laboratory performance

Lighthouse 13.7.0, mobile simulated throttling, Chrome for Testing 159, local built preview at `127.0.0.1:5209`, English Home, one run after the accessibility correction:

| Measurement | Result | Target |
| --- | ---: | ---: |
| LCP | 1.65 s | ≤ 2.5 s |
| CLS | 0 | ≤ 0.1 |
| Performance score | 100 | — |
| Accessibility score | 100 | 100 |
| SEO score | 100 | 100 |
| Total Blocking Time | 0 ms | — |

The first Lighthouse run found an unnamed search button at mobile width: its visible text was hidden by CSS. Adding an accessible label raised the button-name audit and Accessibility score from 94 to 100 on the second run. Local values do not establish production LCP or INP. INP requires field interaction data; after publication, measure it with real-user telemetry. The Home's initial JavaScript is 247.52 kB raw / 79.07 kB gzip, and its screenshot is loaded with `loading="lazy"`. The mobile and desktop screenshots are 80 kB and 132 kB on disk. Home imports no Reference Application module.

The Lighthouse JSON is in the ignored `site/screenshots/lighthouse-home-en-mobile-after.json` for local review. Desktop, other languages and routes, and production traffic were not measured with Lighthouse in this worker run. The static renderer uses [Vite's documented SSR middleware mode](https://vite.dev/guide/ssr) and closes its loader on success and failure. [web.dev's INP guidance](https://web.dev/articles/inp) describes why the production target needs interaction data from real visits.

## Independent review follow-up for PR #22

The PR #22 independent review found that Philosophy sections were absent from site search and that the page lacked a visual diagram. Both findings were addressed from the existing `site/src/website-content.tsx` content arrays: the section headings and all 35 items per language now generate 80 Philosophy search entries, with section and item anchors in the same view. The site test checks every generated entry's localized HTML label and anchor, then searches for “Quiet elegance” and “必要なものは削らない” and follows each result to the correct language and item.

Philosophy now displays the established `docs/diagrams/journey-light.svg` and `journey-dark.svg`. `site/public/diagrams/` contains relative symlinks to those source files; the Vite build copies the SVG contents into the static output, with matching SHA-1 digests. The figure includes localized explanatory text and alternative text. The original SVG contains Japanese detailed notes and English stage labels; the English page states this and supplies the complete five-stage sequence in text. At 390 px the diagram itself scrolls horizontally inside a labeled, keyboard-focusable region, while the document width stays within the viewport. The figure was visually inspected in Chromium and WebKit in Japanese and English, light and dark, at 1280 px and 390 px; local captures are `site/screenshots/philosophy-diagram-*.png`.

The first post-change `site:test` run passed 13 of 14 tests. Its sole failure was a test that read the dark SVG's `naturalWidth` before the image entered the viewport; the image has `loading="lazy"`, so it had not loaded. The test now scrolls the figure into view and waits for image decoding, and that targeted test passed. This was a test wait condition, with no change to the product's lazy loading. The final `site:test` run passed 14 of 14, `site:test:dev` passed 2 of 2, and `site:typecheck`, `site:build`, and `site:verify` passed. The build verified 8 localized HTML pages, 206 search entries, and 1,744 Markdown headings.

After the review changes, a new Lighthouse 13.7.0 mobile lab run on English Home at the local built preview reported Performance, Accessibility, and SEO scores of 100, LCP 0.91 s, CLS 0, and TBT 0 ms. This run is in ignored `site/screenshots/lighthouse-home-en-mobile-review-followup.json`; it does not establish production results or INP.

The same Lighthouse setup on English Philosophy reported Performance, Accessibility, and SEO scores of 100, LCP 1.58 s, CLS 0, and TBT 0 ms. Its ignored report is `site/screenshots/lighthouse-philosophy-en-mobile-review-followup.json`.

At the PR #22 review stage, English Home still displayed a Japanese Flow Business screenshot; the replacement was an open condition then. The English captures introduced in `8c5833d` addressed the display-language condition, and fixed candidate `6dcd2de` used the rechecked standalone captures described above at that stage. The first English capture's missing raw communication record and the visible-content permission decision remain separate provenance limits.
