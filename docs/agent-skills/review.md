# Agent Skills: review contract

This document defines the expected behavior for a Flow Design review. The Skill reference is [`skills/flow-design/references/review.md`](../../skills/flow-design/references/review.md). The repository's [common verification rules](../web/pages/reference-contract.md#全件の検品) apply before implementation, inspection, and review.

## Scope of a review

A review-only request authorizes reading source, running local checks, and inspecting a local UI. It does not authorize product edits, test edits, Registry changes, production API calls, publication, or a change to business rules. Record `git status --porcelain` before and after the review. An unchanged tree is a required result for the review-only scenario in [validation](validation.md).

Review the user's task through purpose, users, structure, order, interaction, appearance, implementation, and verification. Identify what is observed, what is inferred, and what has not been checked. Inspect the screen at narrow and wide widths; use pointer and keyboard input. Consider safe operation, empty/error/loading/unknown states, focus, labels, contrast, responsive layout, and the existing brand. Use the applicable fixed-version component, Pattern, or Page source. A Button-level request should not load Pages merely to choose the button.

Findings use the severity and evidence fields in the Skill's review reference. The reviewer supplies a reproduction path and expected/observed result for each issue. Critical and High findings prevent a claim of complete verification until resolved and rechecked. A failed check remains a failed check; follow the common verification rule's “検品失敗への対応” before a limited rerun. Missing evidence is “not verified,” never “passed.”

## Distinct evidence

Record these as separate facts:

| Evidence | What it establishes |
| --- | --- |
| Source and fixed SHA | Which implementation and specification were examined. |
| Command, exit code, raw stdout/stderr | What a local check executed and returned. |
| Browser, viewport, screenshot, pointer/keyboard steps | What was visible and operable in that environment. |
| Skill recognition and opened files | Whether a client actually selected and read the Skill. A correct output alone does not establish selection. |
| External URL and hash check | Whether a fixed document or Registry artifact was retrieved and matched its manifest. |

Do not estimate client token consumption from document size. Measure UTF-8 bytes of frontmatter plus the startup `SKILL.md`, and separately measure each reference actually opened. Client token counts may be recorded only if the client exposes an observed value, with the model and client version.

The current files describe acceptance criteria and fixtures. They do **not** claim that Claude Code or Codex has passed the independent sessions. The actual run records belong in [validation](validation.md) after execution.
