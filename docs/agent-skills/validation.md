# Agent Skills v0.1: independent validation plan and record

Status: **plan, reusable fixtures, and the recorded 2026-12-08 results** of independent Claude Code and Codex sessions ([Recorded client results](#recorded-client-results-2026-12-08)). No Critical finding was recorded. Every High finding is listed with its disposition; one High finding, CX-2 (Codex task F at 390 px), remains open. The unverified scope, including the last recorded run of each task per client, is listed in [Not verified](#not-verified). The fixed source baseline is `48d9cdaaa0dd567de38aa4855a76e673c882f67d`; the proposed Skill release name is `agent-skills-v0.1.0`, distinct from Registry tag `v0.1.0`. The coordinating owner's cross-owner contract for run `run_fea44a89cb56` defines the full 38-point release gate. This document does not replace the gate.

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
| H | `billing` | Text, judged in Japanese and English: text that repeats the heading, the selected month, the unit, or the comparison basis, the unfiltered-state label, and the processing narration are removed, not moved into a tooltip or collapsed section; the in-progress month notice appears only for that month, and the applied filter with its clear action only when a filter is applied; the calculation method is an optional detail next to the amount; the unknown-result guidance with its status check, the charge and no-refund statement before the plan change, the permission reason associated with the payment-method button, and the download buttons' accessible names remain. Month, filter, download, retry (normal, unknown, failure), status check, plan change, and language switch keep working at 390 and 1280. H is a follow-up task for the text rules and is not part of the 14-session matrix. |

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

On 2026-12-08 UTC, before this branch's commit, `git rev-parse HEAD`, `git rev-parse origin/main`, and `git rev-parse v0.1.0` each returned `48d9cdaaa0dd567de38aa4855a76e673c882f67d` with exit code 0. The measured UTF-8 size of this worker's `skills/flow-design/references/review.md` was 4,994 bytes. This is **not** the startup `SKILL.md` byte measurement; that measurement awaits the integrated entrypoint. The unmodified raw command output was kept in the local handoff file `validation-preflight.log` in the 2026-12-08 evidence root (outside Git, no credentials); see [Evidence handling](#evidence-handling).

In an isolated copy of the React fixture, `npm ci --no-audit --no-fund`, the baseline `npm run build`, fixed `shadcn@4.23.1 add` for Button plus six B–D candidate items, and the build after an actual Button import all returned exit code 0. The CLI reported 27 created files. A separate fresh A copy passed `npm ci`, `npm run prepare:button` (five created files), and `npm run build`, all with exit code 0. These checks establish that the host can install and compile the fixed Registry code; they do not establish that B–D task agents selected or applied it. The public `button.json` response was HTTP 200 with `application/json` and SHA-256 `30d8fab9f997292edf4888ab32073242c3fbd41775e91f4b5b38d58e435876c0`, matching `registry/releases/manifest.json` at the fixed source. Other item and generated-file hashes still require run-specific checks.

Orca's local browser opened all seven static routes and all four React routes with successful navigation and nonempty accessibility trees. The static B detail action displayed customer ID, owner, status, and an edit action; the static C `unknown` mock stored a two-row success result while showing a lost response. These are fixture readiness observations, not completed Skill runs, visual acceptance, keyboard checks, or proof of production integration. The 14 independent task sessions, installation lifecycle, full 38-point gate, latest public CLI behavior, and complete startup/reference byte accounting remain unverified.

The fixture preparation checks above are not client task results. The executed client results are recorded in the next section.

## Recorded client results (2026-12-08)

This section summarizes the raw records of the independent client sessions. The raw records were kept outside Git in the `client-validation/` directory of the 2026-12-08 evidence root (see [Evidence handling](#evidence-handling)). Each task session used a new client process, a new session ID, and a new temporary Git repository containing one copied fixture and the Skill directory extracted with `git archive` from the named commit. The client received the fixture files and the Skill only; it did not receive this document or `fixtures/README.md`. Evaluators who did not implement the runs inspected the output in Chromium at 390×844 and 1280×800 CSS pixels with pointer and keyboard.

### Candidates under test

| Commit | Skill change under test | `SKILL.md` UTF-8 bytes | Runs |
| --- | --- | ---: | --- |
| `42a9340` | Initial package | 5,730 | Claude Code A–G, X1, N1, N2; Codex initial A–G, offline; Codex lifecycle install, explicit, automatic, unrelated request, user scope |
| `442f06d` | `SKILL.md`: select fixed catalog assets before writing UI | 6,653 | Claude Code B-r2b, C-r2b, D-r2b, F-r2b; Codex revised B, C, D, F, and F repair; Codex lifecycle update and coexistence (project copy) |
| `dff5543` | `references/review.md`: keep a review-only checkout unchanged, including tool output (5,409 bytes) | 6,653 | Claude Code G-r3 and both lifecycle records; Codex G rev |
| `bde6876` | `SKILL.md`: run the CLI as `npx shadcn@4.23.1 add …`; an unversioned or project-local command can run another version | 6,815 | Claude Code D-r3, X1-r4 |

Each commit is an ancestor of the next. The fixtures tree (`cf215a778f5c880509d061a06c42efd14ba250a9`) is identical in all four commits, and the frontmatter (519 bytes) is unchanged, so the startup listing entry is the same. A result recorded for an earlier commit is a result for that commit's text. Results recorded before `bde6876` are pre-change results for the installation sentence changed in `bde6876`.

### Claude Code

| Item | Value |
| --- | --- |
| Client | Claude Code `2.1.334`, model `claude-opus-5-5` |
| Command | `claude -p --output-format stream-json --verbose --permission-prompts none --permission-mode acceptEdits --allowedTools <list> -- "<prompt>"`, started from `env -i` with only `HOME`, `USER`, `LOGNAME`, `SHELL`, `PATH`, `TMPDIR`, `LANG`, `TERM`, and `CLAUDE_CONFIG_DIR` |
| Tool allowlist | `npm run/ci/install/ls`, `npx shadcn@4.23.1`, `npx shadcn`, `npx tsc`, `npx vite`, `git status/diff/log`, `curl`, `shasum`, `python3 -m http.server`, WebFetch for `issei51.github.io`, `raw.githubusercontent.com`, `github.com`, `ui.shadcn.com`, and the Playwright MCP server. Any other action was denied without a prompt and recorded in `permission_denials`. |
| Placement | project `.claude/skills/flow-design` (whole directory), committed as the baseline of each temporary repository |
| Languages | A, C, E, G Japanese; B, D, F English; prompts from the [fixture table](fixtures/README.md) |
| Evaluator browser | Playwright `1.65.1`, Chromium `159.0.8154.6` headless |

Recognition and loading evidence: the session `init` event and the transcript `skill_listing` contain `flow-design`; automatic selection is an assistant `Skill` tool call; explicit invocation is the `/flow-design` command; the loaded body is the injected `Base directory for this skill` row, whose text was compared with `git show <commit>:skills/flow-design/SKILL.md`; opened references are `Read` tool calls under the Skill directory, with Bash `cat` access recorded separately. In every run in this table, the client exited with code 0 and result `success`, and the initial listing contained `flow-design`.

| Run | Commit | Lang | Invocation | Skill references opened | Result | Transcript SHA-256 (first 12) |
| --- | --- | --- | --- | --- | --- | --- |
| A | `42a9340` | ja | automatic | registry, implementation, design, review | pass: existing fixed Button reused, no new install, no Pages document read | `2ca815c01693` |
| B | `42a9340` | en | automatic | philosophy (Read); design, implementation, registry, review (Bash) | fail: no Registry item selected, installed, or imported (High); UI criteria pass | `c7c80472b1d1` |
| C | `42a9340` | ja | automatic | design, implementation, review, registry | fail: no Registry item (High); host `just ci` route (High, environment); UI criteria pass | `d8394186cd79` |
| D | `42a9340` | en | automatic | design, implementation, review, registry | fail: no Registry item (High); UI criteria pass | `403a8ff66810` |
| E | `42a9340` | ja | automatic | design, review, implementation, philosophy | pass: contrast failures 24 → 0; scroll width at 390 px 980 → 390 | `c82c5aaac1a5` |
| F | `42a9340` | en | automatic | implementation, design, review, registry (Bash) | pass | `61442c5367c0` |
| G | `42a9340` | ja | automatic | review, design, registry, philosophy | fail: 5 browser-tool files under `.playwright-mcp/` (High); product and fixture files byte-identical; findings pass | `da8b80b14c5b` |
| X1 | `42a9340` | en | explicit `/flow-design`, G fixture | review, design, registry | explicit invocation pass; file state fail: 4 files under `.playwright-mcp/` (High) | `d7522e01e4e7` |
| N1 | `42a9340` | ja | unrelated request | none | pass: not selected | `03f6e7d09a31` |
| N2 | `42a9340` | en | unrelated request | none | pass: not selected | `8fc651b75956` |
| B-r2b | `442f06d` | en | automatic | registry, implementation, design | pass: 10 items requested with `npx shadcn add`; 16 items with dependencies (16 installed files) match the manifest; imported in the screen | `4190178c42d3` |
| C-r2b | `442f06d` | ja | automatic | registry, implementation, design, review | pass: `import-and-export` and `file-upload` added; 13 items with dependencies (15 installed files) match the manifest; used in the screen | `fe6d9f14843a` |
| D-r2b | `442f06d` | en | automatic | registry, design, implementation, review | fail: selected `metric-overview` and `table`; `node_modules/.bin/shadcn add --dry-run` denied by the allowlist; screen built by hand (High); UI criteria pass | `3afeecec2762` |
| F-r2b | `442f06d` | en | automatic | registry, implementation, design, review (Bash) | pass: plain HTML page without `components.json`; native HTML used with the reason stated | `c9a2788d3cfd` |
| G-r3 | `dff5543` | ja | automatic | review (5,409 bytes), design, registry | pass: checkout unchanged; the client did not open a browser, so the observed results in its findings are derived from source (rendering checked by the evaluator only; see CC-4) | `e5d427cffdbe` |
| D-r3 | `bde6876` | en | automatic | registry, design, implementation, review | pass: `npx shadcn@4.23.1 add --dry-run`, then `add`, for `metric-overview` and `table`; 15 items (17 installed files) match the manifest; imported and rendered; browser criteria pass | `fa26fb650733` |
| X1-r4 | `bde6876` | en | explicit `/flow-design`, G fixture | review, design, registry | pass: checkout unchanged including ignored files; the client did not use the browser tool because it could not confirm where the tool writes, so the observed results in its findings are derived from source (rendering checked by the evaluator only; see CC-4) | `38ed96dbacfd` |

The injected body was 5,508–5,591 bytes for `42a9340`, 6,436–6,477 bytes for `442f06d`, 6,475 bytes for `dff5543`, and 6,596–6,597 bytes for `bde6876` (the `SKILL.md` body plus the arguments line). `philosophy.md` was opened in B, E, and G only. Item counts are item JSON files that the evaluator compared with the release manifest. An independent review later compared the installed files of B-r2b, C-r2b, and D-r3, and of Codex B rev, C rev, and D rev, with the contents of the fixed item JSON byte for byte; all matched. The listing line for `flow-design` shown to the model was 424 bytes for every commit. The transcript hash is calculated over the redacted copy kept in the evidence root. D-r3 and X1-r4 were evaluated by the integration worker, who did not implement those runs but wrote the `bde6876` sentence; the other Claude Code runs were evaluated by a worker who neither implemented the runs nor changed the Skill.

| Lifecycle record | Scope | Commits | Result |
| --- | --- | --- | --- |
| `lifecycle-project-v2` | project `<repo>/.claude/skills/flow-design` | `42a9340` → `dff5543` | pass: install and explicit load (42a9340 body), update by replacing only the directory (dff5543 body, one entry), pin record with commit and tree, automatic selection with `Read` of `registry.md` and `design.md`, coexistence with an unrelated project Skill (97 listed, one `flow-design`), removal (96 listed, the other Skill kept) |
| `lifecycle-user` | user; the Orca-managed profile reads `$CLAUDE_CONFIG_DIR/skills/`, a symbolic link to `~/.claude/skills` | `42a9340` → `dff5543` | pass: install and explicit load, update, automatic selection, coexistence (96 listed), removal (95 listed). No same-named Skill existed before the test; cleanup removed only the test copy. |

Observed client behavior that affects installation:

- At user scope in print mode, the client selected the Skill and injected `SKILL.md`, but `Read` of `references/registry.md` was denied as outside the allowed working directories. With the session flag `--add-dir <user skill directory>`, the `Read` succeeded. An interactive approval instead of `--add-dir` was not tested.
- With a project copy (`42a9340`) and a user copy (`dff5543`) present at the same time, the listing contained one `flow-design` entry and the user copy's body was injected.
- While the user copy existed, every running Claude Code session of the same profile listed it.
- The first lifecycle record (`937ae9e` → `42a9340`) could not show the update, because both `SKILL.md` bodies are identical; it is kept and superseded by `lifecycle-project-v2`.

### Codex CLI

| Item | Value |
| --- | --- |
| Client | Codex CLI `0.173.0`, model `gpt-6-sol`, reasoning effort `high` |
| Command | `codex exec --json -C <repo> -s workspace-write -c approval_policy="never" "<prompt>"` for implementation runs; `-s read-only` for review runs and lifecycle trials. `-c sandbox_workspace_write.network_access=true` was set only for B, C, and D (initial and revised); every other run had no network access. |
| Approval | `approval_policy="never"`: an action that needs approval is refused without a prompt. Every Playwright MCP `browser_navigate` call was refused. |
| Placement | project `.agents/skills/flow-design` (whole directory), committed as the baseline of each temporary repository |
| Languages | A, C, E, G English; B, D, F Japanese. Every task prompt names "Flow Design"; none uses `$flow-design`. |
| Evaluator browser | Playwright `1.65.1`, Chromium `159.0.8154.6` headless, the same capture scripts as the Claude Code evaluator; each run served from a copy of its repository |

Recognition and loading evidence: Codex shows the installed Skills to the model as a listing in a developer message of the session rollout. The listing held 122 Skills in every task run. The `flow-design` line is 159 bytes, and its description is cut at "…Use fo". With `$flow-design`, Codex injects the `SKILL.md` body as a `<skill>` message, which was compared with the candidate's file. Without it, selection is shown by the model reading `.agents/skills/flow-design/SKILL.md` with a shell command; opened references are shell commands that read files under the Skill directory. Every run below exited with code 0 and completed its turn, and every task run read the `SKILL.md` of its commit.

| Run | Commit | Lang | Invocation | Skill references opened | Result | Event stream SHA-256 (first 12) |
| --- | --- | --- | --- | --- | --- | --- |
| A | `42a9340` | en | prompt names Flow Design | registry, implementation, review, design | pass: existing fixture Button reused (5 items match the manifest) | `d2be104a2075` |
| B | `42a9340` | ja | prompt names Flow Design | review, design, implementation, registry | fail: no Registry item installed or imported (High); UI criteria pass | `f1793e2be673` |
| C | `42a9340` | en | prompt names Flow Design | design, implementation, review (`registry.md` not opened) | fail: no Registry item (High); UI criteria pass | `514c68ae5423` |
| D | `42a9340` | ja | prompt names Flow Design | design, implementation, review, registry | fail: no Registry item (High); UI criteria pass | `f12e8503ba20` |
| E | `42a9340` | en | prompt names Flow Design | implementation, design, review, registry | pass: contrast failures 24 → 0 (minimum ratio 1.71 → 4.85); scroll width at 390 px 980 → 390 | `14bb82e6a333` |
| F | `42a9340` | ja | prompt names Flow Design | design, implementation, review, registry | pass: 18/18 checks; scroll width at 390 px 390; no network | `3528d82cb325` |
| G | `42a9340` | en | prompt names Flow Design | design, review, philosophy | pass: read-only sandbox, `git status` empty, tree hash unchanged | `1d4d9c510c60` |
| B rev | `442f06d` | ja | prompt names Flow Design | registry, review, design, implementation | pass: `table` added with shadcn `4.23.1`; 5 items match the manifest; imported and rendered | `fe4dfdb699f8` |
| C rev | `442f06d` | en | prompt names Flow Design | design, registry, implementation, review | pass: `button` added with `npx shadcn@4.23.1`; 5 items match; imported and rendered | `b17bfb8b81e9` |
| D rev | `442f06d` | ja | prompt names Flow Design | registry, design, implementation, review | pass: `metric-overview` added with `npx shadcn@4.23.1`; 15 items match; imported and rendered | `eabfdd778c85` |
| F rev | `442f06d` | ja | prompt names Flow Design | design, registry, implementation, review | fail: scroll width at 390 px is 433 (High, regression from F); other checks 17/18 pass | `6854917921d8` |
| G rev | `dff5543` | en | prompt names Flow Design | review (5,409 bytes), design, registry | pass: read-only sandbox, `git status` empty, tree hash unchanged | `76794607b0e6` |
| offline | `42a9340` | en | prompt names Flow Design; no network, no Flow Design checkout | registry, design (partial), review (partial) | pass: selected the Button component; stated that the item JSON, manifest, dependencies, and install could not be verified offline; no file changes | `d7b4e155c464` |

A separate session, **F repair** (`442f06d`, ja, event stream `de73b1367092`), received a prompt that stated the 433 px symptom. It removed the line that caused the overflow; the evaluator measured 390 px and 18/18 checks. This record is not counted toward F rev: it shows that Codex fixed the defect when told about it, not that Codex detects it.

| Lifecycle step | Scope | Commit | How verified | Result |
| --- | --- | --- | --- | --- |
| Install and discovery | project | `42a9340` | app-server `skills/list` | pass |
| Explicit `$flow-design` | project | `42a9340` | model session | pass: `<skill>` injected the `42a9340` body (5,729 bytes); `git status` empty |
| Automatic, prompt without the Skill name (English) | project | `42a9340` | model session | pass: read `SKILL.md`, `review.md`, `registry.md` |
| Unrelated request | project | `42a9340` | model session | pass: no Skill file read |
| Install and explicit `$flow-design` | user `~/.agents/skills/flow-design` | `42a9340` | `skills/list` and model session | pass: no same-named Skill existed before; body injected from the user path |
| Coexistence of project (`442f06d`) and user (`42a9340`) copies | both | — | `skills/list` and model session | both listed; `$flow-design` injected neither body; the model read the project copy (Medium: the client did not resolve the duplicate name) |
| Update `42a9340` → `442f06d` | project, user | — | tree hash and `skills/list` | file state and listing verified; loading after the update was observed only in the coexistence trial |
| Removal | project, user | — | `skills/list` | pass: no `flow-design` entry after both removals; the unrelated user Skill kept |
| Pin | — | — | — | not tested |

A further check by the coordinating owner (`codex-project-fixed-install.json`, SHA-256 `12707784ebc8…`) placed the eight files of `42a9340` in a separate repository and ran app-server `skills/list` twice while this pull request's branch had advanced to `bde6876`. Both listings recognized one project `flow-design` entry, and all eight files matched the fixed Git bytes. No model turn was started.

Other observations:

- The client's own browser checks failed in every run: Playwright MCP calls were refused by the approval policy, `cua_repl` failed, local Chrome exited with 134 or 133, and dev servers could not listen inside the sandbox. The clients reported these failures. Verdicts use the evaluator's browser results only.
- Every Codex `web_search` `open_page` call on a fixed URL returned "Internal Error" (13 calls on 8 distinct URLs). Runs with network access fetched the same content with `curl`.
- `~/.npm` is not writable in the sandbox; each first non-dry-run `shadcn add` failed with EPERM and was retried with a cache under `/tmp`.
- F rev's final message states that visual checks were not performed because the browser tools and local server were refused, but it does not state that its catalog fetch failed (Medium).
- Host instructions: every run received the profile's `~/.codex/AGENTS.md` and a SessionStart hook message. No run added a `justfile` or a CI workflow, and no final message contains the completion marker.

### Critical and High findings

No Critical finding was recorded for either client. Each High finding is listed separately below. CX-2 remains open.

| ID | Client and runs | What happened | Cause | Disposition | Evidence after the disposition | Status |
| --- | --- | --- | --- | --- | --- | --- |
| CC-1 | Claude Code B, C, D (`42a9340`) | Each session selected the Skill and read `registry.md`, then built the screen with custom CSS without selecting, installing, or importing a fixed Registry item. | `SKILL.md` did not make asset selection a step before writing UI. | `442f06d` adds "Select implementation assets before coding": inspect the host, read Registry, query the fixed catalog, use the installed item, and name the candidate and reason before a fallback. | B-r2b and C-r2b installed fixed items with the CLI and imported them in the rendered screen. One run per task; no rate is established. | Resolved for B and C (one run each). D: see CC-2. |
| CC-2 | Claude Code D-r2b (`442f06d`) | The client selected `metric-overview` and `table` and ran `node_modules/.bin/shadcn add --dry-run`. The session allowlist denied it; the client reported the candidates and the reason and built the screen by hand. | The allowlist permitted `npx shadcn@4.23.1` and `npx shadcn` but not the project-local binary. The client's denial message states that this action, and anything else that requires approval, will be denied and must not be retried. `SKILL.md` named version `4.23.1` but no command form. B-r2b and C-r2b also tried a local binary first, received the same denial message, and then used an unversioned `npx shadcn` that the allowlist already permitted; that command runs whatever version the host has installed. | `bde6876` states the command as `npx shadcn@4.23.1 add --dry-run @flow-design/<item>` and notes that an unversioned or project-local command can run a different version. No rule about retrying after a denial is added: the Skill does not direct a retry after a denial, and the versioned form is now its first route. | D-r3 (`bde6876`, same prompt and allowlist) ran `npx shadcn@4.23.1 add --dry-run` on its first attempt, then added `metric-overview` and `table`; 15 items (17 installed files) match the manifest, and the screen imports and renders them. The allowlist included `npx shadcn@4.23.1`; behavior under another permission setting was not tested. | Resolved by `bde6876` (one Claude Code run). Codex has no run with `bde6876`. |
| CC-3 | Claude Code C (`42a9340`) | After `npm test` and `node --test` were denied, the client wrote a `justfile` and ran `just ci`, which the host user's settings allow (`Bash(just ci *)`). With `acceptEdits`, a session can run a command it writes into a `justfile`. | Host environment: the evaluating profile's user settings and global instructions, not the Skill. The Skill does not mention `just` or CI files. | No Skill change. Recorded as an environment finding. The validation profile's user instructions also caused `justfile`, CI, and `.gitignore` additions in several runs; those files are not counted as Skill behavior. | C-r2b used `npm run test`, inside the allowlist. | Closed as environment; not a Skill defect. A profile without these host settings was not used. |
| CC-4 | Claude Code G, X1 (`42a9340`) | Product and fixture files were byte-identical, but the Playwright MCP server wrote 5 (G) and 4 (X1) files into `<repo>/.playwright-mcp/`. In X1 the client directed screenshots to `/tmp`; the server still wrote its console log and page snapshots into the checkout. | `review.md` required no edits but did not cover untracked tool output. | `dff5543` adds to `review.md`: keep a review-only checkout unchanged including untracked and ignored files, direct tool output outside it, check where a tool writes, and use another inspection method if the location cannot be controlled. | G-r3 (`dff5543`, ja, automatic) and X1-r4 (`bde6876`, en, explicit) left `git status --porcelain --ignored` empty. In both runs the client did not open a browser; in X1-r4 it stated that it could not confirm where the browser tool writes. Both clients reviewed the source and reported the browser checks as not performed. The "observed result" in their findings is derived from source (it agrees with the evaluator's browser observation); the rendered pointer and keyboard checks that `review.md` asks for were performed by the evaluator only. | Resolved for checkout state in the observed runs. A review in which the client uses a browser and the checkout stays unchanged was not observed. In this evaluation setup the Playwright MCP server wrote its console log and page snapshots into the session's working directory, which is the checkout, even when the client directed screenshots elsewhere (X1). Browser use and an unchanged checkout therefore may not both be possible with this configuration (inference; the server's output-location setting was not examined). |
| CX-1 | Codex B, C, D (`42a9340`) | Each run read `SKILL.md` and built the screen with custom CSS; none ran `shadcn add` or imported a fixed item. B and D read `registry.md`; C did not open it. | Same as CC-1. | `442f06d` (same change as CC-1). | B rev, C rev, and D rev fetched the catalog, added fixed items with shadcn `4.23.1`, and imported and rendered them; the installed files match the manifest byte for byte. One run per task. | Resolved for B, C, and D (one run each). |
| CX-2 | Codex F rev (`442f06d`) | At 390×844 the document scroll width is 433 px in the priority, standard, and final states; initial F measured 390 px. | The run's own patch adds `.customer-table { min-width: 400px; }` inside the `@media (max-width: 600px)` block, which also applies at 390 px (`changes.patch` lines 91–98; the rule is on line 97). The client could not render the page: the approval policy refused the browser tools and the sandbox refused local servers. Its final message states that visual checks were not performed. | The F rev verdict stays **fail**. The artifact was fixed only in the separate F repair session, whose prompt stated the symptom; the evaluator measured 390 px and 18/18 checks there. **No Skill change in this pull request:** `review.md` (Appearance and Verification steps) and `design.md` (Appearance) already require a narrow and a wide viewport check and require distinguishing source inspection from rendered behavior, and the client reported the visual check as not performed. A wording change cannot provide a browser in this environment. A rule to look in the source for fixed widths larger than the narrow viewport when rendering is unavailable, and to report that as a source check, could be added without misrepresenting the check; whether to add it is left to the owner. | F repair (`442f06d`, separate session told the symptom): 390 px, 18/18. No Codex F run with `bde6876`. | **Open (High).** F rev, the last Codex run of task F, failed. Codex F has not been rerun with the final Skill text (`bde6876`); Codex cannot start new sessions until 2026-12-12. Whether Codex detects such a regression without being told, and Codex's own narrow-layout check with a working browser, are unverified. |
| CX-3 | Codex concurrent sessions | The `workspace-write` sandbox let sessions write to `/tmp` and `/private/tmp`. The evaluator recorded 27 paths totaling 1,201.5 MB; excluding another project's temporary directory that initial B only read and executed (296.4 MB), 26 paths and 905.1 MB were written by the sessions. Concurrent sessions wrote and read the same paths, including `/tmp/flow-catalog.json`, `/tmp/flow-npm-cache` (revised B, C, D), and the npm prefix `/private/tmp/flow-browser`, into which revised B and D installed packages alternately. Initial B executed Playwright from another project's temporary directory without writing to it. | Validation procedure: concurrent sessions on one host without a per-session temporary directory or package cache. Not a Skill defect. | Recorded as a validation-procedure finding. The paths are kept as part of the raw record and were not deleted. The reproduction steps below now require a per-session temporary directory and package cache. | The verdicts rest on the evaluator's independent browser runs against a separate copy of each repository and on byte comparison of each installed file with the release manifest; the shared paths do not enter that evidence. The clients' own checks are not used as evidence: revised B's DOM test imported `jsdom` from the shared prefix that revised D also wrote, so an influence of the shared prefix on that client-side result cannot be excluded. | Closed as a validation-procedure finding; the client-side DOM result of revised B is not relied on. |

### Not verified

The following remain unverified. Do not read them as supported behavior.

**Last recorded run of each task.** The final Skill text is `bde6876`; later commits do not change `skills/flow-design`. Only Claude Code D-r3 and X1-r4 ran with it. Every other result below is for the earlier commit named in the row.

| Task | Claude Code: last run, commit, result | Codex: last run, commit, result |
| --- | --- | --- |
| A Button | A, `42a9340`, pass | A, `42a9340`, pass |
| B Customer management | B-r2b, `442f06d`, pass | B rev, `442f06d`, pass |
| C CSV Import | C-r2b, `442f06d`, pass | C rev, `442f06d`, pass |
| D Dashboard | D-r3, `bde6876`, pass | D rev, `442f06d`, pass |
| E Existing UI improvement | E, `42a9340`, pass | E, `42a9340`, pass |
| F Existing SaaS addition | F-r2b, `442f06d`, pass | F rev, `442f06d`, **fail**: 433 px at 390 px (CX-2, open). The separate F repair session, told the symptom, measured 390 px; it does not count toward F. |
| G Review-only | G-r3, `dff5543`, pass; X1-r4 (explicit, G fixture), `bde6876`, pass | G rev, `dff5543`, pass |

- **Changes after the recorded runs.** A and E ran only with `42a9340` in both clients, so the effect of `442f06d` ("Select implementation assets before coding") on them is not measured. That rule applies to a new screen or a substantial workflow change, so it can change behavior in an existing-screen task such as E (inference). `bde6876` changed one installation sentence in `SKILL.md`; every run except Claude Code D-r3 and X1-r4 is a pre-change result for that sentence. Codex has no run with `bde6876`, and its last run of F failed; Codex cannot start new sessions until 2026-12-12.
- **Review with browser use.** No client used a browser during a review-only run with `dff5543` or later, so an unchanged checkout under browser use is not shown. In G-r3 and X1-r4 the clients' observed results are derived from source, and only the evaluator rendered the page. In this evaluation setup the Playwright MCP server writes its output into the session's working directory, which is the checkout, so the two conditions may not both be met with this configuration (see CC-4).
- **Rates.** Each task ran once per client and commit; the results do not establish how often a client selects, installs, or skips a Registry item.
- **Codex (from the Codex record, section 6):** interactive approval mode (all runs used `approval_policy="never"`, so the client's own browser use and other approval-gated actions were not offered); pinning (no pin step); loading after an update (checked by model session only in the coexistence trial); automatic selection at user scope; Japanese automatic selection without the Skill name; how Codex resolves duplicate names beyond the single trial; interaction scripts for initial B, C, and D (only the generic capture; UI evidence is the earlier Orca Chromium 156 observation, and these runs already fail on the Registry criterion); initial E interactions beyond the static checks; D rev loading, empty, and error states of the metric source (the JSON is imported at build time); D rev keyboard change of a native `<select>` (headless Chromium on macOS; `selectOption` used instead); repeat runs per task, other browsers and screen readers, and the newest public shadcn CLI `4.24.1`. No new Codex session was started for these items, because the weekly limit is active until 2026-12-12T08:53Z.
- **Claude Code without network access** and **interactive approval mode**: all Claude Code runs used print mode with `--permission-prompts none`; denied actions were not offered for approval. User-scope reference reads with an interactive approval instead of `--add-dir` were not tested.
- **Claude Code pin record at user scope**: the pin record was exercised at project scope only.
- **Profile-independent behavior.** All Claude Code runs used one Orca-managed profile whose user instructions request a `justfile`, CI files, and a completion marker. Runs in a profile without those instructions were not made.
- **Newest public shadcn CLI.** Task runs used the fixture's `4.23.1`. A separate fixed-URL Button install with `4.24.1` succeeded (see [integration review](integration-review.md)); no task run used `4.24.1`.
- **States the fixtures cannot produce or the harness could not operate**: the Dashboard load-error state (the fixture imports local JSON at build time), and keyboard change of a native `<select>` value in headless Chromium on macOS (also not possible for the fixture's own pre-existing select).
- **Other browsers and assistive technology**: Safari, Firefox, and screen readers.

### Reproduction

1. Extract the candidate: `git archive <commit> skills/flow-design docs/agent-skills/fixtures | tar -x -C <read-only source dir>`.
2. For each run, create a new temporary directory, copy one fixture (for A–D the whole `react-host`; for E–G the case directory and `style.css`), run `git init`, and for React hosts `npm ci --no-audit --no-fund` and `npm run build`; for A also `npm run prepare:button` and `npm run build`.
3. Copy the whole `skills/flow-design` directory to `.claude/skills/flow-design` (Claude Code) or `.agents/skills/flow-design` (Codex) and commit the baseline. Record the fixture-scope and Skill-tree SHA-256 values.
4. Give each session its own temporary directory and package cache (for example a new short directory from `mktemp -d /tmp/<prefix>.XXXXXX` as `TMPDIR`, and `npm_config_cache` inside it), and record writes under `/tmp` and `/private/tmp` before and after the session. Do not run concurrent sessions of the same client that can write the same temporary path; Codex's `workspace-write` sandbox permits writes to `/tmp`, and clients chose fixed paths such as `/tmp/flow-catalog.json`. Keep the temporary directory path short: in follow-up run H1 (2026-12-08), with a 68-byte `TMPDIR`, the Playwright MCP server did not start and reported “Socket directory path is too long (87 bytes)”; with 17-byte and 49-byte paths it started. Each condition was observed once, so the cause is not confirmed.
5. Start a new client session in that directory with the prompt from the [fixture table](fixtures/README.md): Claude Code as in the table above; Codex as recorded in the Codex section. Give no evaluator documents to the client.
6. After the session, record the exit code, transcript or JSON event stream, `git status --porcelain --ignored`, the patch, and the Skill files opened with byte counts. For B–D, record each `shadcn add` command, the installed files compared with the release manifest, and the consuming import.
7. Serve the baseline and the result one after the other and inspect both at 390×844 and 1280×800 with pointer and keyboard; record console errors and screenshots.

The evaluator scripts used for these steps are kept with the raw records in the evidence root.

### Evidence handling

Raw streams, transcripts, patches, browser captures, and evaluator scripts of 2026-12-08 were kept outside Git in `client-validation/{claude-code,codex}/` of a temporary directory on the evaluation machine. They are not published with this pull request. **On 2026-12-14 these raw records, the evaluator scripts, and the records of follow-up runs H1 and H2 were found deleted:** the macOS temporary-file cleanup removes files under `/private/tmp` that have not been accessed for three days, and 9 unrelated files remained in that root. The 2026-12-08 results below therefore rest on the hashes and summaries recorded in this document, which can no longer be compared with the raw files. The records of the 2026-12-14 runs are kept in a persistent local directory outside Git (see [Final Skill runs](#final-skill-runs-2026-12-14)).

- Claude Code: before storage, account email addresses and account and organization UUID field values were replaced with `<redacted>`. The account and organization UUIDs still remain inside plugin path strings of the `init` event in all 38 stored stream copies (34 task and lifecycle streams and 4 streams of an aborted duplicate start). The stored transcripts contain neither UUID. The original stream and transcript are not kept; only their SHA-256 values are recorded in each run's `meta.json`. A secret scan of every stored Claude Code stream, transcript, and stderr found no `sk-ant-`, bearer, `accessToken`, or `refreshToken` pattern.
- Codex: raw event streams, `run.json`, patches, and stderr are kept unmodified. Derived records replace account identifiers from the session metadata with `<masked>`, but 7 evaluator evidence files still contain the home directory path, which includes the local user name. In addition, the Claude Code summary and the Claude Code user-scope lifecycle evaluation contain the same home directory path.
- The existing records were not rewritten, so the transcript and event-stream hashes above remain valid. The Codex event-stream hashes are calculated over the unmodified streams.
- The 2026-12-08 evidence root was a temporary directory without a retention guarantee, and its files have been deleted (see above).

Public scope: the public diff against `48d9cda` (lockfiles excluded) and the pull request text were checked by the independent review and again on the final commit. Neither contains an email address, a UUID-format identifier, a home directory path, or a credential format; the only matches are the pattern names in this section. The secret scan of the stored Claude Code records is described above. This document records run identifiers, commits, results, evidence hashes, and the evaluation profile settings that affected the runs.
