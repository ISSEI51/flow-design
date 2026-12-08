# Theme Builder

Theme Builder is the product-specific editor for the existing Flow Design CSS variables. It is available at `/flow-design/{ja,en}/theme-builder/` in the static site build. This route remains `noindex` until Phase 2 integration and publication review.

## Source and state

`registry/foundation/theme.css` is the source of token names and light values. The Registry foundation defines no dark palette. The initial dark palette is the shared Dark palette in `site/src/preview-theme.css`, including the status, chart, and sidebar roles, which the managed previews also use in Dark. The builder does not change `registry/foundation/theme.css` or the official site's root styles. The selected preview receives only the current mode's allowlisted variables through the managed iframe adapter.

The browser stores the editable light and dark colors, an explicit edit list for each mode, a base radius, and a font choice under `flow-design-theme-builder-v1`. Earlier saved settings without the edit list are read by comparing their colors with the original defaults. Storage access may fail without stopping editing. Stored data is validated before use. Colors are six-digit hexadecimal values, font values come from a fixed list, and radius values are bounded. Reset removes this stored item, restores defaults, and creates a fresh isolated preview with those defaults; it does not clear the site's language or theme preference.

Radius adjustment scales the six existing `--fd-radius-*` values from their original proportions and keeps `--radius` aligned with `--fd-radius-lg`. Spacing, typography hierarchy, control sizes, and motion durations retain their established values.

## Export and validation

Copy and download produce the same CSS, with a `:root` light block and `.dark` block. Import it after the existing Flow Design theme. No CSS text from the user is evaluated. Unedited Registry references, such as `--sidebar-primary: var(--primary)`, remain references in the exported CSS. The preview receives the resolved values through the existing `PreviewTokens` allowlist so it shows the same result without changing the parent site. The editor and `scripts/tokens/check-contrast.mjs` share the 61 contrast pairs, opacity composition, ten chart-series pairs, CIEDE2000 calculations, and thresholds. Failed rows identify a concrete hexadecimal candidate and the pairs checked for that candidate. This is a color check, not an accessibility certification. Chart designs must also distinguish series with labels, markers, line styles, or a data table.

The selected preview uses the Registry item IDs `button`, `search-filter`, `pages-strategic-dashboard`, and `reference-app`. These are representative views from Components, Patterns, Pages, and Reference Application; the item inventory remains with the Registry and preview catalogs. The preview adapter owns iframe lifecycle and unmount cleanup.

The current preview adapter applies `locale` to the iframe document and protocol, but much of `preview/src` still contains Japanese-only copy. English preview content is a Preview-owner dependency and remains open; the Theme Builder does not duplicate Registry views or replace text after rendering.

## Verification and remaining review

Use `npm run site:typecheck`, `npm run site:build`, `npm run site:verify`, and the focused `site/tests/theme-builder.spec.ts`. Run the shared full-pair verification only after coordinating its repository-wide lock. The public launch review must also verify the published origin, mobile devices, keyboard and assistive technology, and browser combinations described in the Phase 2 specification.

### Human device and assistive technology checklist

| Priority / launch impact | Environment | Steps | Expected result and failure record |
| --- | --- | --- | --- |
| High / blocks launch | iOS Safari and Android Chrome on a physical phone | Open Japanese and English routes; edit primary and dark status colors; change preview target and width; download CSS; reload | Controls remain visible above the software keyboard and safe area, there is no horizontal overflow, and settings persist. Record device, OS/browser version, URL, mode, viewport, steps, and a screen recording for a failure. |
| High / blocks launch | macOS VoiceOver and Windows NVDA | Navigate by headings and controls without a pointer; edit a hex field with an invalid value; review the contrast warning; use reset and copy | Every control has a name, focus is visible, errors and status changes can be found, and focus is not lost on mode or preview changes. Record screen reader/browser versions, spoken output, focused element, and reproduction steps. |
| High / blocks launch | Japanese IME with a physical keyboard | Enter values in color text fields and use language, theme, and preview selectors while composing text | Composition does not trigger an unrelated shortcut or discard input. Record the IME, exact input sequence, and a screen recording if it fails. |
| Medium / assess before launch | Windows and Linux desktop browsers; macOS Safari | Inspect 1440px, 1280px, 390px, and 320px; switch languages and builder modes; inspect the chart preview | Japanese glyphs, symbols, labels, and contrast results remain legible. Record browser/OS, screenshot, width, and the overflowing element or incorrect glyph. |

Playwright viewport emulation is recorded separately from physical-device verification. A local lab build can measure LCP, CLS, accessibility and SEO, but INP requires field data after publication. The Theme Builder is loaded only on its route so Home does not load editor or Registry preview code during initial navigation.
