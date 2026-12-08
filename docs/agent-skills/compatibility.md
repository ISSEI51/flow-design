# Agent Skills v0.1 compatibility and verification

## Supported test targets

| Target | Directory | Current local client | Status at foundation commit |
| --- | --- | --- | --- |
| Claude Code project skill | `.claude/skills/flow-design/` | `2.1.334` | Package source prepared; recognition and behavior require full five-reference integration. |
| Claude Code user skill | `~/.claude/skills/flow-design/` | `2.1.334` | Requires a serialized real-client test without replacing an existing same-named skill. |
| Codex CLI project skill | `.agents/skills/flow-design/` | `0.173.0` | Package source prepared; recognition and behavior require full five-reference integration. |
| Codex CLI user skill | `~/.agents/skills/flow-design/` | `0.173.0` | Requires a serialized real-client test without replacing an existing same-named skill. |

These are test targets, not claims that recognition has already succeeded. No compatibility guarantee is made for other agents, IDEs, or versions. The [Agent Skills specification](https://agentskills.io/specification) defines the directory, required frontmatter, and progressive disclosure. [Claude Code's skill guide](https://code.claude.com/docs/en/skills) documents project and user discovery. [Codex's current host roots source](https://github.com/openai/codex/blob/main/codex-rs/ext/skills/src/host_roots.rs) identifies repository `.agents/skills` and user `~/.agents/skills`. The cited Codex source follows `main` for explaining current behavior; release validation must use the actual client version named above.

## Registry compatibility

The Registry's released `v0.1.0` manifest records shadcn CLI `4.23.1`, and that version is the installation baseline. The public npm version observed on 2026-12-08 is `4.24.1`; its behavior must be tested separately before claiming it works with this Registry. [shadcn CLI](https://ui.shadcn.com/docs/cli) and [namespace configuration](https://ui.shadcn.com/docs/registry/namespace) are the official behavioral references. A fixed namespace uses `/r/v0.1.0/{name}.json`. The manifest, not a copied hash in this document, supplies each published artifact's SHA-256.

## Required evidence before a compatibility claim

Run Button, customer management, CSV Import, Dashboard, existing UI improvement, existing SaaS addition, and review-only independently in **both** clients. Use natural Japanese and English requests across the matrix. Record the exact request, client version, skill scope and package commit, the loaded entry and reference file names and bytes, artifact or diff, tests, network requests, exit codes, and whether an unauthorized file changed. Review-only must leave the worktree unchanged. Button selection must not load Pages. Test explicit and automatic invocation, installation recognition in all four roots, update, pin, removal, and coexistence with another skill. A failed or missing run remains unverified; do not substitute package validation for behavior.

For each run, preserve a small machine-readable record with `task`, `client`, `clientVersion`, `skillCommit`, `scope`, `requestLanguage`, `startedAt`, `endedAt`, `command`, `exitCode`, `loadedFiles`, `network`, `artifactPaths`, `testResults`, `verdict`, and `limitations`. Keep raw command logs and diffs alongside it. The shared repository verification rule in [reference-contract.md](../web/pages/reference-contract.md#全件の検品) applies. Diagnose test failures from logs and traces before retrying; do not change expectations, add retries, or skip tests merely to produce a pass.

The Agent Skills release is incomplete until the five references, both clients' seven-task evidence, Japanese and English site Docs and Get Started connection, installation lifecycle evidence, and all Critical/High findings have been resolved. A foundation package check alone is a narrower result.
