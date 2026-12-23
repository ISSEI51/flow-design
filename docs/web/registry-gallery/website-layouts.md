# Website layouts — Phase 2 proposal

The source of page routes and localized metadata remains `site/content/pages.json`. The design below uses the existing site header, language and theme preferences, and search. Docs and Gallery owners supply their own page content; this proposal describes their shared visual frame and connection points.

## Visual system

- **Palette:** use Foundation's `--background`, `--foreground`, `--muted-foreground`, and `--border` tokens. The official site's existing dark semantic values remain scoped to `.dark`. No brand accent, gradient, or decorative shadow is introduced.
- **Type:** system sans for Japanese and English body copy. A large, compact display line carries the confirmed tagline. Text widths stay within about 70 characters; section headings are substantially smaller than the hero.
- **Layout:** a left-aligned editorial column within the existing 1440 px site width. Section relationships use space first and a thin rule where grouping needs a persistent boundary. Real product screenshots are presented at their own aspect ratio with a neutral frame.
- **Motion:** no automatic entrance animation. Existing controls retain their own response to interaction. Reduced-motion preferences continue to disable smooth scrolling.

The large tagline is specific to Flow Design's journey-first philosophy. The screenshot gives visitors direct evidence of the existing product work. Counts and layer names are factual navigation aids, not decoration.

## Home

```text
Header: wordmark | Philosophy Docs Gallery Agent Skills GitHub | Search Language Theme

Confirmed tagline                           Get Started / Gallery
One short sentence explaining the purpose

Understanding → Decision → Action → Goal    (journey from README)

Real Reference Application screen                    context and Gallery link

Foundation / Components / Patterns / Pages   four ordered layers

Browse Components / Patterns / Pages         Docs and Gallery entrances

Get Started                                  installation status and Docs link
GitHub / documentation                       closing actions
```

Up to 60em wide (960 px at the normal font size of the browser), the menu button replaces the links and lists them in the same order. Agent Skills keeps its address `/docs/agent-skills/`; on that page only its own entry is current, not Docs.

The image is captured from the repository's `#/reference-app` preview. It is labeled as a reference application, with no implication that it is live customer data. The image must be reviewed before inclusion and must not be replaced by generated screen art.

## Philosophy

```text
Page heading and one-sentence definition
Purpose → Understanding → Decision → Action → Goal
Eight principles, in the README order
Eight aesthetic standards, in the README order
Eight design steps, in the README order
Eleven patterns to avoid, in the README order
Link to the full source and the Gallery
```

The README remains the canonical detailed explanation. The website provides bilingual summaries and uses the repository's real diagrams only where they can be linked without broken paths. Section numbering represents the source's actual ordering.

## Docs landing — connection contract for Documentation owner

```text
Documentation heading + first action (Get Started)
Sidebar: Get Started, Tokens, Components, Patterns, Pages,
         Registry, Theme Builder, Changelog
Main: selected document and code examples
Contents: headings within the selected document
```

At tablet width, the contents moves below the article or into a disclosure. At mobile width, the sidebar becomes a page index above the article. The Documentation owner keeps documents and translated routes in the site manifest and uses the existing generated search index; the Website shell supplies global navigation, theme, and locale. The current Phase 1 Docs overview remains until the Documentation owner supplies localized content.

## Gallery landing — connection contract for Gallery owner

```text
Gallery heading + Reference Application introduction
One large, real application screenshot
Reference Application / Dashboard / Data Management / Analytics /
Workflows / Settings / Authentication & Onboarding / Administration
Image-led detail links, with only verified captures
```

Images use real existing previews. The Gallery owner maps detail pages from the shared manifest and connects preview adapters from Registry or preview ownership. At mobile width, screenshots occupy the available width and text follows beneath. The current Phase 1 Gallery overview remains until its complete localized page set is supplied.

## Review states

Inspect Home and Philosophy in Japanese and English at 1440, 1280, 768, 390, and 320 px; inspect light, dark, language selection, search, and mobile navigation. Inspect Docs and Gallery overview integration without treating their Phase 1 overviews as final Phase 2 pages. Use Chromium, WebKit, and Firefox where available, and record any untested combination.
