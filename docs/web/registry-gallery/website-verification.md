# Website verification — Phase 2

## Build and behavior

Base: `89d65c7cc89bd3aa324cbb3b29607149ba061b21` (`origin/main`, PR #16 merged). Website view commit: `afb609ff15f5907e884c8b3125d16b9950015da6`. Static HTML connection commit: `22f73451fec45d7143f40674a2ab1567957555b2`.

- `npm run site:typecheck`, `npm run site:build`, and `npm run site:verify`: passed after the Website changes.
- `npm run site:test`: 11 passed, 0 failed on the built site at port 5200 in the final run. An earlier attempt stopped before any test because a server in another worktree occupied port 5200. A temporary copy of the same site Playwright config with port 5199 ran 11 tests successfully while the shared port was occupied; that temporary config was removed.
- `npm run site:test:dev`: 2 passed, 0 failed at port 5198, including the byte-equivalent preview artifacts and managed iframe protocol.
- The direct HTML regression first failed because `postbuild.mjs` emitted the hero but not the new sections. The same test passed after the shared static renderer was connected. The test checks localized content and rejects the other language's section text. Existing head, search, locale routing, theme, and preview protocol tests passed.
- No full-pair browser verification was run by this Website worker. The change is limited to the official site; the coordinator controls the shared full-pair lock and any required integration run.

## Source images and visual review

`site/public/images/flow-business-dashboard.png` and `flow-business-dashboard-mobile.png` are captures of the existing `preview/#/reference-app?route=dashboard.strategic` screen after signing in as the fixture user `usr_sato` and dismissing the completion notice. The application displays simulated data. The captures contain initials from the built-in Avatar fallback and contain no `preview/public/avatars/landscape.png` or `portrait.png` asset. No generated product screen or external image is included.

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

The first Lighthouse run found an unnamed search button at mobile width: its visible text was hidden by CSS. Adding an accessible label raised the button-name audit and Accessibility score from 94 to 100 on the second run. Local values do not establish production LCP or INP. INP requires field interaction data; after publication, measure it with real-user telemetry. The Home's initial JavaScript is 247.52 kB raw / 79.07 kB gzip, and its screenshot is loaded with `loading="lazy"`. The mobile and desktop screenshots are 80 kB and 132 kB on disk. Home imports no Flow Business application module.

The Lighthouse JSON is in the ignored `site/screenshots/lighthouse-home-en-mobile-after.json` for local review. Desktop, other languages and routes, and production traffic were not measured with Lighthouse in this worker run. The static renderer uses [Vite's documented SSR middleware mode](https://vite.dev/guide/ssr) and closes its loader on success and failure. [web.dev's INP guidance](https://web.dev/articles/inp) describes why the production target needs interaction data from real visits.
