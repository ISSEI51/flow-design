---
name: flow-design
description: Apply Flow Design to plan, build, or review a user interface, including component and pattern selection. Use for Japanese requests such as「Flow Designで画面を設計・実装・レビューして」and English requests such as “design, implement, or review this UI with Flow Design.” Also use when the user asks which Flow Design Registry item fits a task. Do not activate for unrelated backend work.
license: MIT
metadata:
  version: "0.1.1"
  registry-version: "0.1.3"
---

# Flow Design

Design the journey from the user's purpose to a completed action. Apply this skill to a requested UI design, implementation, component choice, or review. Follow the user's requested scope and the host project's instructions.

## Working order

Use **purpose → users → structure → sequence → interactions → visual design → implementation → verification** (目的 → ユーザー → 構造 → 順序 → 操作 → 見た目 → 実装 → 確認). For a small request, make each decision briefly; do not invent product requirements. Identify the goal and the user's context before choosing components. Arrange information in the order users need it, define actions and states, then decide visual emphasis. Check the result against the goal and the project's tests.

**MUST:** Preserve the user's authorization and existing product behavior. A review-only request produces findings and evidence without edits. Do not independently change backend behavior, authentication, authorization, database schema, business policy, or the published Flow Design Registry. Ask for a decision if the UI depends on an unknown product rule. Distinguish verified behavior from a proposed design or an untested install.

**SHOULD:** Prefer familiar controls and plain labels that describe the result of an action. Use space and type hierarchy before adding boundaries or decoration. Do not add text that explains what the UI and its behavior already show. Keep necessary functions, error recovery, accessibility, and reduced-motion behavior. Verify the result with the host application's relevant checks.

**MAY:** Adapt tokens, composition, and examples to the host product where its constraints and the user's request warrant it. Explain consequential departures from the published guidance.

## Read only what the task needs

The five local references contain task-specific guidance. Open the relevant file when the decision requires it; do not load all five by default.

| Need | Read |
| --- | --- |
| Philosophy, principles, or evaluating a design decision | [Philosophy](references/philosophy.md) |
| Information structure, sequence, interactions, or visual language | [Design](references/design.md) |
| Choosing a component or pattern, dependency, version, or installation | [Registry](references/registry.md) |
| Coding a UI with Flow Design and integrating it into a product | [Implementation](references/implementation.md) |
| Review or verification criteria and evidence | [Review](references/review.md) |

For an ordinary Button decision, read **Registry** and the Button specification if it is locally available. Do not read Pages just because Button appears on a page. Read a Page specification when the task concerns a complete business screen or its integration.

## Select implementation assets before coding

For a new screen or substantial workflow change, inspect the host's components and `components.json`, then read [Registry](references/registry.md) and query the fixed catalog `<registry>/catalog.json` ([Registry pin](#registry-pin)) before writing UI. Consider a Page first, then Patterns and Components. A Page can guide the composition while a smaller published item supplies the implementation. Reuse an existing suitable asset. If the host is compatible and no suitable asset is installed, plan the smallest fitting Registry addition, preview it with a dry run, install it, and use the actual installed component or pattern in the screen. Confirm the consuming import and rendered behavior. If no item fits or a required install is blocked, name the candidates and the reason before taking a permitted fallback, and repeat them in the final report. Reading a Page specification alone does not establish that the Registry was used.

## Before finishing

For an implementation request, **MUST** open the changed screen in a browser before reporting completion. At a narrow width (320–390 CSS px) and a wide width, exercise the primary task and the changed states with pointer and keyboard. At the narrow width, also open everything in the changed part that opens or expands (such as a note, tooltip, popover, menu, or dialog), even if only its text changed. Check in each of these states:

- **Width:** the page does not scroll horizontally (`document.documentElement.scrollWidth` is not larger than the viewport width), and everything that opens has its left and right edges inside the viewport (`getBoundingClientRect()`; a part cut off on the left does not change `scrollWidth`).
- **Contrast:** take the text and background color pairs from every color or background declaration the diff adds or changes, including media-query and state rules, and from the computed styles of the rendered text. Each unrounded ratio is at least 4.5 (3 for large text as defined by WCAG). In the final report, write one line for every pair with both colors and its ratio, such as `#1f3a5f` on `#ffffff`: 11.48. A range, a minimum, or examples do not replace a line.
- **Stable layout:** show a pending state only inside the affected control (an icon, or a spinner in a button that keeps its size and accessible name) or as placeholder content in reserved space, never as a visible sentence, and announce it with `aria-busy` or a visually hidden status message. At the narrow width, measure the height of each field, control, or status area whose content changes between states or that appears only in some of them (such as a button that clears the filters, which can share a row that is always shown), or the top of the element after it, in the initial, pending, and each result state (success, empty, error, unknown), and reserve space so the value does not change. A list, table, or panel whose length depends on the data keeps its height while pending (a placeholder with the expected number of rows) and then takes the height of its result; do not give it a fixed height, an inner scroll area, or blank space to keep one height in every state.

If no browser can be used, report these rendered checks as not done; still search the changed CSS for widths, `min-width`, or fixed sizes larger than the narrow width, compute the ratio of each pair from the diff, and report both as a source check only. For a review-only request, follow the browser check in [Review](references/review.md#rendered-inspection).

Then **MUST** list every visible sentence, subtitle, caption, note, tooltip, and status message in the part of the screen the request covers, including existing text and text shown during or after an action, and decide for each whether it stays before rewording any of it. Keep an item only if you can name the decision, action, or recovery it changes in that state, or if [Text and states](references/philosophy.md#text-and-states--文言と状態の表示) keeps it. Delete the rest, including a visible sentence for a pending state (checking, loading, sending, saving) or its steps, and text that repeats a heading, label, selected value, unit, comparison basis, or result; says what the screen lets users do; or only prevents a minor misreading, such as a note that the compared months have different numbers of days. Delete such text entirely: do not reword it, move it into a tooltip or a collapsed section, or replace it with new explanation. Do not show a notice or label text that marks the screen or a result as a demo or not connected unless the request says the screen is shown to users as a demo; state it in the final report and the code instead. Offer a supplement that only some users need, such as how a value is calculated, as an optional detail next to its context. In the final report, list the deleted and the kept text, each with its reason.

## Minimum guidance when the source repository is absent

Flow Design has four layers: Foundation tokens, Components, Patterns, and reference Pages. Choose the smallest layer that satisfies the goal. A Button runs an action; use a link for navigation. Choose its `default` variant for the main action in a group, `secondary` for a usual supporting action, `outline` when a visible boundary matters, `ghost` for quiet repeated actions, `link` in text, and `destructive` for a dangerous action. Label an action by its result. For a form or workflow, account for loading, empty, error, confirmation, and permission states as applicable. Reference Pages demonstrate composition; they do not provide a product's backend, authentication, router, or business rules.

When choosing an item or install command, prefer available local copies of the source documents and Registry. For complete specifications, use the [fixed source tree](https://github.com/ISSEI51/flow-design/tree/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs) and [fixed Button specification](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/components/button.md). Machine retrieval uses the same SHA at `https://raw.githubusercontent.com/ISSEI51/flow-design/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/<path>`. A failed network request or absent local source means that source remains unverified; proceed only with decisions supported by available material and report the limit.

For full installation, confirm the item exists in `<registry>/catalog.json` and `<registry>/<item>.json`, then compare both downloaded files' SHA-256 values with the release manifest ([Registry pin](#registry-pin)). A catalog `install: null` is not a verified command. Check the host project's package and alias setup. Run the tested CLI with its version in the command, as in `npx shadcn@4.23.1 add @flow-design/<item> --dry-run`, if `components.json` registers `<registry>/{name}.json` for `@flow-design`; otherwise use the direct fixed item URL. `--diff` and `--view` take the path of a planned file (`--diff <path>`); an item address written after them is read as that path, and the command plans nothing. Inspect proposed files and dependency changes before applying them, and do not silently overwrite existing components. If the dry run marks an existing file `overwrite`, do not run `add` before the user has chosen what to do: the file is from another version, or the product changed it. Follow step 3 of the installation section in [Registry](references/registry.md).

## Registry pin

This Skill version uses Flow Design Registry `v0.1.3`; later Registry versions are not validated with it. `<registry>` in this Skill means `https://issei51.github.io/flow-design/r/v0.1.3`. The authoritative SHA-256 list is [the release manifest](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/registry/releases/manifest.json). The tested shadcn CLI version is `4.23.1`; a newer CLI version requires a separate check.
