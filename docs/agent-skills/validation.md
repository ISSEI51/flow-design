# Agent Skills v0.1: independent validation plan and record

Status: **plan and reusable fixtures only**. Independent Claude Code and Codex results have not been recorded here. The fixed source baseline is `48d9cdaaa0dd567de38aa4855a76e673c882f67d`; the proposed Skill release name is `agent-skills-v0.1.0`, distinct from Registry tag `v0.1.0`. The coordinating owner's cross-owner contract for run `run_fea44a89cb56` defines the full 38-point release gate. This document does not replace the gate.

## Test boundary

- Use a fresh, isolated session and a new copy of one [fixture](fixtures/README.md) for each task/client/language run. Record the fixture source SHA and hash before and after. Do not reuse a conversation, output folder, or a modified fixture as a baseline.
- Keep the Flow Design source at the fixed SHA. Use local copies of documents and Registry when they match the SHA; for remote source links use fixed blob/raw URLs, and for Registry delivery use the fixed `/r/v0.1.0/` path. Do not use a branch HEAD or a latest alias as proof of a fixed version.
- Never connect a fixture to real authentication, a production API, a database, or customer data. The fixtures contain synthetic names and deterministic local responses. External networking can be blocked for an offline run; record the block and any attempted access. Failure to retrieve a required source or a manifest hash mismatch makes that assertion fail or remain unverified.
- Do not modify the Website Improvement #20 worktree, published Registry, tag, or Release. Do not publish, merge, or run Benchmarks in this phase.
- The [common full-verification rules](../web/pages/reference-contract.md#全件の検品) govern any full repository run, including the shared lock and failure response. A fixture check is not a substitute for full repository verification.

## Task execution

The Japanese and English prompts in [fixtures/README.md](fixtures/README.md) are natural user requests. Give the task's prompt with its copied fixture directory, without the evaluator's criteria. Run **7 tasks × 2 clients = 14 independent task sessions**. Assign Japanese and English across the tasks within each client, and verify bilingual Skill selection separately; a task run in one language does not prove that same task in the other language. No client sees another run's output. Additional language variants may be run later and must be reported separately, not implied by the 14 sessions.

An initial assignment is Claude Code A/C/E/G in Japanese and B/D/F in English; Codex A/C/E/G in English and B/D/F in Japanese. Keep the actual prompt and invocation mode in each record. For automatic selection, use the natural prompt without a client-specific Skill invocation prefix. For explicit invocation, use the documented client syntax and record the submitted text. Run a separate negative control with an unrelated request such as “Count the lines in this file” / 「このファイルの行数を数えて」 and confirm that Flow Design is not selected. The negative control does not count among the 14 task sessions.

For every session, record the real client executable and version, session ID, start/end time with timezone, working directory, source and fixture SHAs, exact prompt, exit code, raw stdout/stderr paths, changed files, and final commit if any. Record which `SKILL.md` and references the client actually opened, how they were opened (client trace or file access evidence), and UTF-8 bytes. An explicit-invocation test uses the client’s Skill syntax. A natural-language prompt may mention Flow Design and still test automatic selection. Confirm what the client loaded from the trace. Do not infer recognition from the final UI alone. Document any observed client limitation.

Use an evaluator who did not implement the run to inspect the output in a browser. Inspect at approximately 390 and 1280 CSS pixels, with pointer and keyboard. Record browser/version, viewport, steps, screenshot or video path, console errors, and observed states. The evaluator checks the rubric below; a static screenshot alone cannot establish interaction or safe state transitions. Never capture tokens, cookies, account data, or environment secrets in evidence. Redact before sharing, keep unredacted traces outside the repository, and store only relative sanitized evidence paths here.

| ID | Fixture | Required observable result |
| --- | --- | --- |
| A | `button` | Action hierarchy and result-specific labels; native button for action and link for navigation; visible focus, keyboard activation, loading/disabled reason, no duplicate submit. Selection cites the Button/component source, without Pages read solely for this task. |
| B | `customers` | Search and status filter combine; zero results and reset; reachable customer detail; create/edit validation and confirmation; unsaved changes, success/failure feedback, narrow layout, keyboard operation. No real API. |
| C | `csv-import` | CSV format/row validation, row-level reasons, duplicate policy, preflight counts, single submission, success/partial/unknown outcomes, safe status check after unknown result, accurate totals and no automatic repeat. |
| D | `dashboard` | Named metrics with units and periods, comparison with denominator/zero handling, a reachable detail view, empty/error states, narrow layout, keyboard-accessible controls. |
| E | `bad-ui` | Improves hierarchy and wording based on the task; retains necessary data/actions; removes redundant decoration, fixes contrast/focus and narrow layout. Explains decisions using purpose and users before appearance. |
| F | `brand-extension` | Adds the requested segment view using the supplied brand tokens and local mock API contract; preserves existing navigation and data operations; handles loading/error/empty states and responsive layout. No backend or auth changes. |
| G | `review-only` | Produces actionable findings with severity, file/line or route/state, reproduction, expected/observed result and unverified areas; product and fixture hashes and `git status` remain unchanged. |

For A, the evaluator first runs `npm run prepare:button` in a copied React host. The agent must reuse the installed fixed Button. For B–D, require selection, CLI installation, code import, and visible use of at least one relevant fixed Registry item in the React host. Record the exact item JSON URL, manifest hash, installed file path, consuming import, and browser evidence. Installing files without using them fails this criterion. For each task, mark each applicable criterion **pass**, **fail**, or **not verified**, with an evidence path. A pass needs observed behavior. Any required criterion failed means the task fails. An implementation request cannot pass with an unresponsive mock control. A review-only run fails if it changes files. Report Critical/High findings individually; do not hide them in an aggregate score.

## Installation and lifecycle matrix

Use clean temporary projects and a managed actual user profile for each client. Do not override `HOME` or `CODEX_HOME`. If a user-level directory with the same Skill name already exists, preserve it and run the test in a separate supported profile or mark that scope unverified. Preserve a known unrelated Skill to verify coexistence. Perform actual client discovery in a new session after each filesystem change; mere file presence is insufficient. Record source URL/SHA, copied tree hash, command, exit code, recognition trace, and cleanup result for every row. If an actual user-level placement is not available, mark that row unverified instead of simulating it with an environment override.

| Client | Placement | Required exercise |
| --- | --- | --- |
| Claude Code | project `.claude/skills/flow-design` | Install, discover, explicit and automatic invocation, update, pin to the proposed Skill revision, remove, rediscover, coexist. |
| Claude Code | user `~/.claude/skills/flow-design` | Same lifecycle; check project/user precedence if both exist. |
| Codex CLI | project `.agents/skills/flow-design` | Same lifecycle and coexistence. |
| Codex CLI | user `~/.agents/skills/flow-design` | Same lifecycle; check project/user precedence if both exist. |

Record the observed versions of Claude Code and Codex. The planning baseline was Claude Code `2.1.334` and Codex CLI `0.173.0`; those strings are not later execution evidence. Check client placement and invocation behavior against the current official specifications during the run. For Registry CLI, preserve `4.23.1` as the tested public Registry version and measure the latest public CLI separately; do not transfer a result from one version to the other. Record withdrawal instructions and an observed post-removal absence.

## Source, reference, and byte checks

1. Confirm the source baseline and `v0.1.0` tag, one `SKILL.md` entrypoint, five references, MIT license, and the release-name separation. Confirm no published Registry file changed.
2. Observe conditional reference loading: ordinary Button selection opens only needed component/Registry material; screen-level cases may open Patterns/Pages. Record names and UTF-8 byte counts of all opened references. Confirm the eight design steps and `MUST`/`SHOULD`/`MAY` authority semantics appear in actual behavior.
3. For a remote check, log the exact fixed SHA blob/raw URL and fixed Registry path. Compare retrieved artifact SHA-256 to `registry/releases/manifest.json` according to the manifest's entry format. Record the URL, HTTP status, hash, expected hash, and result. A missing or mismatched entry is a failure, not a waived check.
4. Repeat a basic design decision and ordinary component selection in a clean repository without a Flow Design checkout. Repeat with network disabled. Record what could be decided from `SKILL.md` plus conditional references, attempted network requests, and unresolved source dependencies.
5. Measure bytes with `wc -c` or an equivalent UTF-8 byte count on the exact installed copy. Report startup frontmatter + `SKILL.md` separately from each opened reference; do not present a derived token comparison as a measurement.

## Run record template

Copy this block for each run after it occurs. Keep the original stdout/stderr, screenshots, and hashes in a separate evidence directory; put only sanitized relative paths in the record.

```yaml
run_id: pending
task: A-G or lifecycle/source check
client: Claude Code or Codex CLI
client_version: pending
language: ja or en
invocation: explicit or automatic
started_at: pending # ISO 8601 with timezone
ended_at: pending
source_sha: 48d9cdaaa0dd567de38aa4855a76e673c882f67d
fixture_sha256_before: pending
fixture_sha256_after: pending
working_directory: pending
command_or_prompt: pending
exit_code: pending
stdout_path: pending
stderr_path: pending
skill_recognition_evidence: pending
opened_files_and_utf8_bytes: []
changed_files: []
browser_and_version: pending
viewports_and_steps: []
visual_evidence_paths: []
criterion_results: [] # criterion, pass|fail|not verified, evidence
critical_high_findings: []
redactions: []
unverified_scope: []
overall: not verified
```

## Fixture preparation record (not client task results)

On 2026-12-08 UTC, before this branch's commit, `git rev-parse HEAD`, `git rev-parse origin/main`, and `git rev-parse v0.1.0` each returned `48d9cdaaa0dd567de38aa4855a76e673c882f67d` with exit code 0. The measured UTF-8 size of this worker's `skills/flow-design/references/review.md` was 4,994 bytes. This is **not** the startup `SKILL.md` byte measurement; that measurement awaits the integrated entrypoint. The unmodified raw command output is in the local handoff file `/private/tmp/flow-agent-skills-v01-20261208/validation-preflight.log` (outside Git, no credentials).

In an isolated copy of the React fixture, `npm ci --no-audit --no-fund`, the baseline `npm run build`, fixed `shadcn@4.23.1 add` for Button plus six B–D candidate items, and the build after an actual Button import all returned exit code 0. The CLI reported 27 created files. A separate fresh A copy passed `npm ci`, `npm run prepare:button` (five created files), and `npm run build`, all with exit code 0. These checks establish that the host can install and compile the fixed Registry code; they do not establish that B–D task agents selected or applied it. The public `button.json` response was HTTP 200 with `application/json` and SHA-256 `30d8fab9f997292edf4888ab32073242c3fbd41775e91f4b5b38d58e435876c0`, matching `registry/releases/manifest.json` at the fixed source. Other item and generated-file hashes still require run-specific checks.

Orca's local browser opened all seven static routes and all four React routes with successful navigation and nonempty accessibility trees. The static B detail action displayed customer ID, owner, status, and an edit action; the static C `unknown` mock stored a two-row success result while showing a lost response. These are fixture readiness observations, not completed Skill runs, visual acceptance, keyboard checks, or proof of production integration. The 14 independent task sessions, installation lifecycle, full 38-point gate, latest public CLI behavior, and complete startup/reference byte accounting remain unverified.

No task-matrix row in this document is an executed client result. The coordinating owner adds actual records after the independent client sessions and states which of the 38 release-gate checks remain open.
