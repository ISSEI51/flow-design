# Agent Skills v0.1 compatibility and verification

The Skill follows the [Agent Skills specification](https://agentskills.io/specification), and its text names no agent. This document separates what was run, what was only listed, and what is only documented. An agent that appears only in the table of the [installer](https://github.com/vercel-labs/skills/blob/main/docs/agents.md) is not counted.

## Tasks run

| Agent | Version | Folder | Result |
| --- | --- | --- | --- |
| Claude Code | `2.1.354` | `.claude/skills/` | Tasks A to H ran once each on 2026-12-24, and every task criterion was met. H and B ran again on the final Skill text, with the same result. |
| Codex CLI | `0.179.0` | `.agents/skills/` | Tasks A to H ran once each on 2026-12-24. In H the opened note was cut off at the left edge of a narrow screen (finding CX-10, Medium). After a correction of the Skill, H and B ran again: the note is inside the screen at narrow and wide widths, but between 601 and about 800 px the page still scrolls sideways with the note open. The reports of A, C, and H do not list every contrast pair (finding CX-9, Low). |

One run of a task is one observation, not a rate. The [validation record](validation.md#final-skill-runs-2026-12-24-registry-v013) has the settings, the results, and the runs of `agent-skills-v0.1.0` and of earlier candidates with Claude Code `2.1.334` and Codex CLI `0.173.0`, including user scope, update, removal, and coexistence. Its section [Not verified](validation.md#not-verified) lists what remains open.

## Listed by the agent, no tasks run

Checked on 2026-12-24 on macOS with the Skill files of `0.1.1`, with the same result as for `agent-skills-v0.1.0` on 2026-12-23. Each agent ran with a temporary home directory, without signing in, and no request was sent to a model. "Listed" means that the agent's own list of Skills contains `flow-design`.

| Agent | Version | How | Project `.agents/skills/` | Project `.claude/skills/` | User `~/.agents/skills/` |
| --- | --- | --- | --- | --- | --- |
| Gemini CLI | `0.74.1` | `gemini skills list` | Listed in a trusted folder; not listed in an untrusted one | Not listed | Listed |
| GitHub Copilot CLI | `1.0.129` | `copilot skill list` | Listed | Listed | Listed |
| OpenCode | `1.19.6` | `opencode debug skill` | Listed | Listed | Listed |
| Qwen Code | `0.31.0` | command list of an ACP session (`qwen --acp`) | Listed | Not listed | Listed |

With both project folders present, as the install command creates them, each of the four listed one `flow-design`.

**Cursor CLI** `2026.12.15-99da7c2` was not checked: it opens no session without signing in. No documentation of Cursor for this folder was found either: on 2026-12-23, `https://cursor.com/docs/skills` redirected to a page of the Grok Build documentation (`https://docs.grok.com/build/agents-window/skills`). That page names `.agents/skills/`, but describes Grok Build and not Cursor. The installer lists Cursor for `.agents/skills/`.

## Documented by the agent, not tried

| Agent | Its documentation |
| --- | --- |
| Goose | [Using skills](https://goose-docs.ai/docs/guides/context-engineering/using-skills/): `.agents/skills/` and `~/.agents/skills/` |
| Kiro CLI `3.7.1` or later | [Agent Skills](https://kiro.dev/docs/skills/): `.agents/skills/` and `~/.agents/skills/` |
| Zed | [Skills](https://zed.dev/docs/ai/skills): `.agents/skills/`, only in a trusted project, and `~/.agents/skills/` |

The documentation of [Codex](https://developers.openai.com/codex/skills), [Gemini CLI](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/skills.md), [GitHub Copilot](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills), [OpenCode](https://opencode.ai/docs/skills/), and [Qwen Code](https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/skills.md) names `.agents/skills/`, and that of [Claude Code](https://code.claude.com/docs/en/skills) names `.claude/skills/`. The page of [Cline](https://docs.cline.bot/customization/skills) did not name `.agents/skills/` on 2026-12-23, although the installer lists Cline for that folder.

## Registry compatibility

The Skill is pinned to Registry `v0.1.3`, published on 2026-12-24, and links the Flow Design documents at its release commit `bdb3cdbd0049eb18463ef3a3ea85ffc29494975a`. In a project with files of another Registry version, it tells the agent to stop when the dry run marks an existing file `overwrite`, and to ask whether to update; the dry run shows this only if a planned file differs between the versions. The Registry's released `v0.1.3` manifest records shadcn CLI `4.23.1`, and that version is the installation baseline. The Skill states the command with its version, `npx shadcn@4.23.1 add …`, because an unversioned or project-local `shadcn` command runs whatever version the host has installed. The public npm version observed on 2026-12-08 is `4.24.1`; its behavior must be tested separately before claiming it works with this Registry. [shadcn CLI](https://ui.shadcn.com/docs/cli) and [namespace configuration](https://ui.shadcn.com/docs/registry/namespace) are the official behavioral references. A fixed namespace uses `/r/v0.1.3/{name}.json`. The manifest, not a copied hash in this document, supplies each published artifact's SHA-256.

## Required evidence before a claim that tasks run

Run Button, customer management, CSV Import, Dashboard, existing UI improvement, existing SaaS addition, and review-only independently in **both** clients. Use natural Japanese and English requests across the matrix. Record the exact request, client version, skill scope and package commit, the loaded entry and reference file names and bytes, artifact or diff, tests, network requests, exit codes, and whether an unauthorized file changed. Review-only must leave the worktree unchanged. Button selection must not load Pages. Test explicit and automatic invocation, installation recognition in all four roots, update, pin, removal, and coexistence with another skill. A failed or missing run remains unverified; do not substitute package validation for behavior.

For each run, preserve a small machine-readable record with `task`, `client`, `clientVersion`, `skillCommit`, `scope`, `requestLanguage`, `startedAt`, `endedAt`, `command`, `exitCode`, `loadedFiles`, `network`, `artifactPaths`, `testResults`, `verdict`, and `limitations`. Keep raw command logs and diffs alongside it. The shared repository verification rule in [reference-contract.md](../web/pages/reference-contract.md#全件の検品) applies. Diagnose test failures from logs and traces before retrying; do not change expectations, add retries, or skip tests merely to produce a pass.

The release of `0.1.0` required the five references, both clients' evidence for the eight tasks A to H, Japanese and English site Docs and Get Started connection, installation lifecycle evidence, and resolution of all Critical/High findings. As of 2026-12-14, no Critical finding was recorded, and the disposition of each High finding is in the [validation record](validation.md#critical-and-high-findings). High findings CX-2 (Codex task F at 390 px) and CX-5 (contrast without a browser) are resolved by changes to **Before finishing**, one run per candidate. CX-4 (Codex task H keeps text that the text rules remove), which the owner directed to be fixed before publication, is resolved by `ac563f6` (3 of 3 Codex runs). Every task A to H ran on the candidate `ac563f6` in both clients, where Medium finding CX-6 (Codex task E, two placeholders below 4.5:1) was found; `0e1cbc1` and `47e446f` change the contrast check, and every task A to H ran on the final Skill in both clients; one run, Codex H, failed the width criterion (CX-8, Medium) ([validation record](validation.md#final-skill-runs-2026-12-23-registry-v012)). High finding CX-7 (Codex B and D on `1c2a86e` installed no Registry item) led to `11389bb`, verified by the B–D runs on that tree. A foundation package check alone is a narrower result.
