# Philosophy / 設計思想

Use this reference when deciding *why* a layout, label, control, or visual treatment belongs in a product. It applies to Japanese and English requests. The [fixed README](https://github.com/ISSEI51/flow-design/blob/cc30f80de8f6e5cf6aa1d4dd964a0edf3ec74dd7/README.md) is the authoritative statement of the eight principles, eight aesthetic criteria, eight steps, and eleven patterns to avoid. This file gives decision prompts, not a replacement copy.

## Strength of guidance

- **MUST**: Preserve safety, accessibility, authorization, the user's stated scope, and the authoritative specifications. Confirm the result in the actual interface before claiming it works. Do not decide business rules, data access, or irreversible actions on the user's behalf.
- **SHOULD**: Apply the principles and aesthetic criteria in the usual case. Explain a deliberate exception using the user's goal and observed screen state.
- **MAY**: Choose a context dependent visual treatment, component, or implementation technique when it improves the actual task.

## Eight principles / 8つの設計原則

| Principle | Decision condition and reason | Better / worse example; exception |
| --- | --- | --- |
| 01 Cognitive Ease / 考えなくてもわかる | **SHOULD** show the information needed for the current decision at the point of use; reduce the effort to understand, find, decide, and remember. | Better: a customer row shows status before the action. Worse: status is only discoverable after opening each record. An expert workflow may show more fields at once when that reduces repeated navigation. |
| 02 Logic / すべてに理由がある | **SHOULD** start from the user's goal and the relationship between information, then choose components. | Better: group customer identity, contract, and activity by the decisions users make. Worse: use three equal cards because a template has three columns. A card is valid when it marks a genuinely separate object or interaction. |
| 03 Flow / 考える順に並べる | **SHOULD** order information as users understand, decide, and act. | Better: CSV file → column mapping → validation → review → run → result. Worse: show the run button before the effect and errors are visible. A repeated expert task may offer a shorter path after the same necessary checks. |
| 04 Semantic Economy / 意味のない要素を置かない | **SHOULD** remove elements that contribute neither understanding, decision, action, nor appropriate visual quality. | Better: “Customers” as a heading. Worse: the same heading followed by “You can manage customers here.” Keep text that changes a decision, an action, or recovery, and text needed for accessibility; see [Text and states](#text-and-states--文言と状態の表示). |
| 05 Linguistic Clarity / 普段の言葉で伝える | **SHOULD** use the user's words and name actions by their result. | Better: “Import customers” / 「顧客を取り込む」. Worse: “Execute” / 「実行」 without identifying the effect. Keep domain terms understood by the intended users, including established Japanese or English terminology. |
| 06 Familiarity / 慣れた形と言葉を使う | **SHOULD** use established controls and consistent names for the same operation. | Better: a labeled search field and a standard table sort control. Worse: an unlabeled custom icon for sorting. A specialized control is acceptable when standard controls cannot express the task and its behavior is taught and tested. |
| 07 Interaction Efficiency / 少ない負荷で目的に届く | **SHOULD** minimize the total effort of clicks, navigation, input, waiting, and memory. | Better: preserve list filters when returning from a customer detail. Worse: reset the list after every edit. **MUST** retain necessary confirmation for consequential actions even if it adds a step. |
| 08 Functional Integrity / 必要なものは削らない | **MUST** keep the functionality, information, safety, and accessibility needed to complete the task. | Better: show error rows and a retry path for a partial import. Worse: hide failures for a cleaner screen. Progressive disclosure is valid when essential information remains discoverable at the decision point. Reducing text never removes what [Text and states](#text-and-states--文言と状態の表示) keeps. |

## Text and states / 文言と状態の表示

This supplements principles 01, 04, and 08; the fixed README remains their authority.

- **SHOULD** not explain in text what the UI and its behavior already make clear. Delete text that repeats a heading, the selected state, a unit, a chart, a label, or an action's result; do not move it into an Info icon, a tooltip, or a collapsed section.
- **SHOULD** put lower cognitive load for all users ahead of preventing a minor misreading. Keep text that changes a decision, an action, or recovery. Show state-specific text only in that state, and offer a supplement that matters to some users as an optional detail next to its context.
- **MUST** show a pending state such as checking, loading, sending, or saving only inside the affected control (a loading icon at the end of a field, or a spinner in a button that keeps its size and accessible name) or as placeholder content in space reserved for the result, never as a visible sentence. Keep the height of the affected field, control, or status area the same in the initial, pending, and each result state. A list, table, or panel keeps its height while pending (a placeholder with the expected number of rows) and then takes the height of its result; do not fix its height or add a nested scroll area to keep it. Announce the pending state with `aria-busy` or a visually hidden status message, and show the result at the same place.
- **MUST** keep, where they apply: safety, authentication and authorization, financial impact (what will be charged or refunded, and when), data integrity, legal or contractual notices, accessible names, status announcements for assistive technology (they may be visually hidden and do not keep a visible sentence for a pending state), prevention of a serious misreading, and conditions that change a decision. After reducing text, check in the browser that each remaining explanation is still associated with its control.

Better: a month comparison shows the selected and compared months, the unit, and the difference, and adds a note only where the comparison would mislead a decision, such as for a month still in progress, not because months have different numbers of days. Worse: a sentence under a field saying that the value is being checked, which pushes the form down while the check runs.

## Eight aesthetic criteria / 8つの美的基準

Apply these as **SHOULD**, except that accessibility and safety remain **MUST**. They do not require one brand palette or one density for every product. See the [fixed token specification](https://github.com/ISSEI51/flow-design/blob/cc30f80de8f6e5cf6aa1d4dd964a0edf3ec74dd7/docs/web/tokens.md) for actual values.

| Criterion | Check in the rendered screen |
| --- | --- |
| 01 Quiet Elegance / 静けさと上品さ | Is hierarchy clear without decorative gradients or shadows whose purpose cannot be stated? Branded emphasis can remain when it has a role. |
| 02 Whitespace / 豊かな余白 | Do related items sit closer than unrelated items, including at narrow widths? Dense data views may use tighter, consistent spacing. |
| 03 Spatial Organization / 区切りは余白から | Try space, type hierarchy, a fine rule, background, then a card or container. Use a card when separation, selection, or interaction requires it. |
| 04 Bold Typography / 大胆な文字の強弱 | Can the main decision and primary number be found first? Do not give every label the same emphasis. |
| 05 Soft Geometry / 柔らかな形 | Do radii fit the control size and product character without reducing usable space? |
| 06 Intentional Color / 意図のある色 | Does each color carry a consistent brand, state, or action role? Check contrast and meaning without relying on color alone. |
| 07 Rhythm & Balance / リズムとバランス | Do alignment, spacing, scale, and proportions reflect information priority rather than an automatic uniform grid? |
| 08 Natural Motion / 自然な動き | Does motion explain a state or spatial relationship without delaying the task? **MUST** honor reduced motion preferences. |

## Eleven patterns to avoid / 11の避けるべきパターン

These are warning signs, not universal bans. **SHOULD** revise a use when its reason is absent; **MAY** retain it when the reason is explicit and the rendered screen supports it. The numbers match the [fixed README](https://github.com/ISSEI51/flow-design/blob/cc30f80de8f6e5cf6aa1d4dd964a0edf3ec74dd7/README.md#11の避けるべきパターン).

| No. | Warning sign | Review question and legitimate exception |
| --- | --- | --- |
| 01 | Every item is enclosed in a card | Does space and type already show the relationship? A distinct record with its own actions may need a card. |
| 02 | Decorative badges or icons multiply | Does each convey a state or action? Status badges with a clear meaning may remain. |
| 03 | Gradients or shadows lack a reason | Does depth distinguish an overlay or brand treatment? A floating menu may need a shadow. |
| 04 | Heading and description repeat | Does the description change a decision, action, or recovery in this state? If not, delete it rather than moving it into a tooltip. |
| 05 | Simple tasks use unfamiliar language | Do intended users use that term? Established expert vocabulary may be clearer. |
| 06 | All content has equal emphasis | Can users identify priority? A comparison table may intentionally use consistent row weight. |
| 07 | Uniform grid ignores thinking order | Does the layout preserve the decision sequence at desktop and mobile widths? Equal peer metrics can use a grid. |
| 08 | Main action is buried in menus | Is the frequent action visible where needed? Rare or dangerous actions may belong in a menu. |
| 09 | Template or component leads the design | Can each block be traced to a user goal and information relationship? A proven pattern may accelerate implementation after that check. |
| 10 | Needed functions are removed for simplicity | Can users complete and recover from the task? An advanced function may be progressively disclosed. |
| 11 | Animation hinders operation or understanding | Does it delay input, obscure state, or ignore reduced motion? Brief state feedback may help. |

At review time, name the goal, the criterion used, the observed screen behavior, and any exception. A component's appearance in a reference page is evidence of one use, not a requirement to copy its brand or layout.
