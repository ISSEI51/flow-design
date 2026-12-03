# Documentation implementation

Status: Phase 2 review candidate. The site and Registry are not formally published.

## Purpose and sources

The Docs routes cover the established 39 Components, 27 Patterns, and 20 Pages, plus Get Started, Design Tokens, Registry, and Changelog. `docs/web/components/`, `docs/web/patterns/`, and `docs/web/pages/` remain the design specification and implementation source. The site route manifest supplies localized route identity and editorial overviews; it does not copy product code or create another Registry inventory.

## Boundaries

`site/content/pages.json` owns localized URLs, titles, summaries, and paired Japanese/English usage decisions for all 86 items. The established design documents remain the detailed specification. The Docs view reads its route and shows that decision guidance, source references, and a preview adapter when available. Implementation-file links are taken from the existing specification and checked against files in `registry/`. The preview is supplied by the Preview worker through `ManagedPreview`; Docs never render a copy of the product implementation. The install UI reads the generated `r/catalog.json`, matches by `document`, and displays `install.command` only when the Registry worker has recorded a verified install. No command is inferred from an item name. The site build creates static localized HTML at each route; JavaScript adds interaction. Search indexes the same route manifest and source Markdown headings.

The build parses the linked Registry files into per-item API indexes with exported symbols and literal Props declarations. The UI points to the complete source type for inherited props and union alternatives instead of treating every listed declaration as unconditionally required.

The shared shell and global navigation belong to Website. Gallery is a separate experience and route owner. Changelog reads the generated `r/changelog.json`, which contains only released entries from `registry/releases/manifest.json`. GitHub Release notes are generated from that same manifest; no release text is maintained twice.

## Validation and remaining work

`npm run site:typecheck`, `npm run site:build`, `npm run site:verify`, and `npm run site:test` check the local Docs implementation. The Docs inventory test compares exact Component/Pattern/Page source lists and preview IDs against the established catalogs, requires paired usage copy, and checks every linked implementation file. Full repository verification uses the shared exclusive `full-pair.sh` protocol. Detailed English state tables are not yet translated; the English page labels the Japanese detailed specification, shows source declarations, and links directly to the product code. Preview interaction, CLI installation, fixed versions, Next.js, and formal publication must be verified with the respective owner implementation before those claims appear on the site.
