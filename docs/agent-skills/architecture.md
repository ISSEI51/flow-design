# Agent Skills v0.1 architecture

## Package and loading

`skills/flow-design/` is an ordinary Agent Skill directory, with one `SKILL.md`, its MIT `LICENSE`, five reference Markdown files, and a small offline package checker. No generated installer, plugin descriptor, or alternative entry point is needed. The `SKILL.md` frontmatter is the discovery surface. Its body is the initial instruction load. The five references are read on demand:

| Reference | Read when |
| --- | --- |
| `philosophy.md` | The task asks for principles or evaluation of the design approach. |
| `design.md` | Structure, order, interaction, or visual design requires detailed guidance. |
| `registry.md` | The task needs item selection, dependencies, versions, or installation. |
| `implementation.md` | The task asks for product code or integration. |
| `review.md` | The task asks for review or verification. |

For an ordinary Button task, `registry.md` and a locally available Button specification are sufficient; the agent must not load Pages merely because Button appears in a screen. For a complete business screen, Pages may be relevant. The concise Button variant guidance in `SKILL.md` supports a basic choice in a different repository without fetching the full Flow Design repository.

## Fixed references and trust

The **Registry pin** statement at the end of `SKILL.md` names the Registry version, its served path, and the release commit; the frontmatter `registry-version` repeats the version. Every other Registry address in the package is written as `<registry>/…`. Use GitHub blob links at the release commit for human reading and `raw.githubusercontent.com` with the same commit for machine retrieval, so that each linked document matches the Registry version. `check-package.mjs` rejects a source link at any other commit and a versioned Registry path outside the pin. The release manifest at that commit owns the published SHA-256 values; the package does not carry a second handwritten inventory or copy all source documents. Check a downloaded item against the manifest before treating it as the fixed publication. Reuse a local source checkout when its SHA is known. If a source cannot be reached, record the failed request and limit the claim to available information.

The host project owns product rules and tests. Registry Pages supply typed UI examples, not production authentication, authorization, data access, mutation APIs, or routes. A user request for UI work does not authorize changing those systems or changing the released Registry. A review-only request is read-only.

## Evidence and size

Measure discovery metadata and initial body separately from conditional references. `node skills/flow-design/scripts/check-package.mjs` reports UTF-8 bytes for the discovery metadata, initial instruction body, and each reference. It resolves package links offline. In the Flow Design checkout, it also checks the Registry catalog and Button hashes and verifies pinned source paths against the fixed Git tree. The command is offline and has no write operations. With `--foundation-only`, it verifies the owned entry point before the five reference files are integrated; the default mode requires all five. Record the command, exit code, output, exact package commit, and the reference files actually opened in each behavioral test. Byte counts are reproducible; client-specific token counts are estimates unless a client exposes measured values.

## Package size

The final Skill (`ac563f6`, `skills/flow-design` tree `4b1d0a5f46ed85aa4a6c0353c571d6d605b3c884`) contains 519 UTF-8 bytes of frontmatter and 8,490 bytes of instruction body. Clients may expose only part of the frontmatter during discovery.

| On-demand reference | UTF-8 bytes |
| --- | ---: |
| Philosophy | 10,309 |
| Design | 9,139 |
| Registry | 6,603 |
| Implementation | 5,381 |
| Review | 5,843 |
| All references | 37,275 |

The sum gives the upper bound for reading every full reference once. Use the observed access per task in the validation record to distinguish a targeted load from that upper bound.

## Behavioral checks

The seven behavioral tasks are Button, customer management, CSV Import, Dashboard, an existing UI improvement, integration in an existing SaaS, and review-only. Task H (billing text) is a follow-up task for the text rules and is outside the seven-task matrix. Run each independently in Claude Code and Codex. Each run records the natural Japanese or English request, the artifact, the references read, validation, and any network access. A test that did not run or did not produce evidence is unverified, even if the package checker passes.
