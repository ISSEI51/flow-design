# Agent Skills v0.1 overview

Flow Design Agent Skills applies the published design philosophy and Registry to UI planning, implementation, and review in another repository. The skill does not add a runtime dependency to a product. The single entry point is [`skills/flow-design/SKILL.md`](../../skills/flow-design/SKILL.md); five local references provide detail only when a task needs it. The skill supports a natural Japanese or English request as well as an explicit `flow-design` invocation. Its description excludes unrelated backend work.

The decision sequence is purpose, users, structure, sequence, interactions, visual design, implementation, verification. A review-only request returns findings without editing files. UI work remains within the user's authorization; authentication, authorization, backend logic, database schema, and business rules remain product decisions. The released Registry is read-only for skill users.

The fixed foundation is `ISSEI51/flow-design` commit `825ce4427ea4ca5b928672f6bac0c7926ec516eb` (the Registry `v0.1.2` release commit) and published Registry `v0.1.2`. The Skill's release tag is `agent-skills-v0.1.0`, created at publication on the `main` commit that merges it; it is separate from the Registry tags `v0.1.0`, `v0.1.1`, and `v0.1.2`. This change creates no tag or GitHub Release. Source documents and release manifest remain authoritative. The skill includes enough guidance to choose an ordinary component without downloading the repository. Complete implementation detail requires the fixed source documents or locally available copies.

## Source hierarchy

| Need | Authoritative source |
| --- | --- |
| Philosophy, principles, eight steps | [README at fixed commit](https://github.com/ISSEI51/flow-design/blob/825ce4427ea4ca5b928672f6bac0c7926ec516eb/README.md) |
| Component decision and API | [Components source documents](https://github.com/ISSEI51/flow-design/tree/825ce4427ea4ca5b928672f6bac0c7926ec516eb/docs/web/components) |
| Pattern decision | [Patterns source documents](https://github.com/ISSEI51/flow-design/tree/825ce4427ea4ca5b928672f6bac0c7926ec516eb/docs/web/patterns) |
| Complete reference screens | [Pages source documents](https://github.com/ISSEI51/flow-design/tree/825ce4427ea4ca5b928672f6bac0c7926ec516eb/docs/web/pages) |
| Installable Registry inventory and bytes | [v0.1.2 files](https://github.com/ISSEI51/flow-design/tree/825ce4427ea4ca5b928672f6bac0c7926ec516eb/registry/releases/v0.1.2) and [manifest SHA-256 values](https://github.com/ISSEI51/flow-design/blob/825ce4427ea4ca5b928672f6bac0c7926ec516eb/registry/releases/manifest.json) |

See [architecture](architecture.md) for loading and ownership, [installation](installation.md) for distribution and removal, and [compatibility](compatibility.md) for tested clients and evidence. The Japanese and English site page is `/docs/agent-skills/`, linked from the Docs index and Get Started. Merging this change publishes that page at the next Pages deployment of `main`.
