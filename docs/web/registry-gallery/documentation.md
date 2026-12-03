# Documentation implementation

Status: Phase 2 review candidate. The site and Registry are not formally published.

## Purpose and sources

The Docs routes cover the established 39 Components, 27 Patterns, and 20 Pages, plus Get Started, Design Tokens, Registry, and Changelog. `docs/web/components/`, `docs/web/patterns/`, and `docs/web/pages/` remain the design specification and implementation source. The site route manifest supplies localized route identity and editorial overviews; it does not copy product code or create another Registry inventory.

## Boundaries

`site/content/pages.json` owns localized URLs, titles, summaries, and paired Japanese/English usage decisions for all 86 items. The established design documents remain the detailed specification. The Docs view reads its route and shows that decision guidance, source references, and a preview adapter when available. Implementation-file links are taken from the existing specification and checked against files in `registry/`. The Preview worker supplies `ComponentPreview` for Button, Badge, Avatar, and Separator, including their variant, size, and code controls; other entries use `ManagedPreview` and the existing demo's own interactions. Docs chooses preview width and brand and resolves the site's system theme before passing it to the adapter. There is no invented shared state list for all 86 items. Docs never render a copy of the product implementation. The install UI reads the generated `r/catalog.json`, matches by `document`, and displays `install.command` only when the Registry worker has recorded a verified install. No command is inferred from an item name. The site build creates static localized HTML at each route; JavaScript adds interaction. Search indexes the same route manifest, English guidance headings and identifiers, and source Markdown headings.

The build parses the linked Registry files into per-item API indexes with exported symbols, literal Props declarations, and defaults explicitly declared in exported function parameters. The UI points to the complete source type for inherited props and union alternatives instead of treating every listed declaration as unconditionally required. Defaults inferred from internal state or indirect wrappers are not claimed.

`site/content/docs-guidance.en.json` holds English detail guidance keyed by the existing Japanese specification path. Each of the 86 items identifies four or five source sections and presents the corresponding usage, variants, behavior, accessibility, state, or integration decisions in English; the page does not create another item catalog. The Button entry includes a complete TSX usage example. The static localized HTML contains the same English guidance as the interactive page. Full source tables and validation records remain in their established documents.

The shared shell and global navigation belong to Website. Gallery is a separate experience and route owner. Changelog reads the generated `r/changelog.json`, which contains only released entries from `registry/releases/manifest.json`. GitHub Release notes are generated from that same manifest; no release text is maintained twice.

## Validation and remaining work

`npm run site:typecheck`, `npm run site:build`, `npm run site:verify`, and `npm run site:test` check the local Docs implementation. The Docs inventory test compares exact Component/Pattern/Page source lists and preview IDs against the established catalogs, requires paired usage copy, and checks every linked implementation file. The English guidance test requires all 86 source paths, four or five sections each, and an actual source heading for every section. Full repository verification uses the shared exclusive `full-pair.sh` protocol. The English page shows concise guidance and source declarations; the complete tables and validation evidence remain in the linked Japanese document. Preview interaction, CLI installation, fixed versions, Next.js, and formal publication must be verified with the respective owner implementation before those claims appear on the site.
