# Install, update, pin, and remove the Flow Design skill

The skill is a normal directory. Obtain it from the Skill tag `agent-skills-v0.1.0` and place it under a client's skill root. There is no custom installer. The tag is created on the `main` commit that publishes the Skill; it is separate from the Registry tags `v0.1.0`, `v0.1.1`, and `v0.1.2`. Commit `825ce4427ea4ca5b928672f6bac0c7926ec516eb`, the Registry `v0.1.2` release commit, fixes the existing Flow Design documents and Registry `v0.1.2` that the Skill links to; it predates the Skill and cannot be used to install it.

## Obtain the ordinary directory

```sh
git clone https://github.com/ISSEI51/flow-design.git flow-design-skill-source
cd flow-design-skill-source
git checkout --detach agent-skills-v0.1.0
test -f skills/flow-design/SKILL.md
node skills/flow-design/scripts/check-package.mjs
```

Record `git rev-parse HEAD` and the command's output. A failed checkout, missing file, or failed package check stops installation. The GitHub checkout obtains the regular directory, including its references and license. GitHub's `gh skill install` is not used here because the tested local `gh` does not expose that command.

| Client | Project root | User root |
| --- | --- | --- |
| Claude Code | `<project>/.claude/skills/flow-design/` | `~/.claude/skills/flow-design/` |
| Codex CLI | `<project>/.agents/skills/flow-design/` | `~/.agents/skills/flow-design/` |

For a new installation, verify that the destination does not already contain a `flow-design` directory. Choose one intended scope and copy the checked `skills/flow-design` directory there. For example, enter the project root, create `.claude/skills`, then run `test ! -e .claude/skills/flow-design && cp -R /path/to/flow-design/skills/flow-design .claude/skills/flow-design` with the actual source path. Use the Codex project root for Codex. Do not copy just `SKILL.md`; the five references and license are part of the package. Restart or refresh the client according to its documented discovery behavior, then confirm that the skill is listed and can be explicitly invoked (Claude Code: begin the request with `/flow-design`; Codex CLI: include `$flow-design` in the request). Test automatic selection separately with a natural UI request. A file copy alone does not prove client recognition.

For a user-scope test on a shared machine, first check that no same-named skill already occupies the target. Serialize the placement with other tests, avoid changing authentication or global client settings, and remove only files created by that test. Do not alter `HOME` or `CODEX_HOME` to simulate user scope. Keep the original source and installation evidence outside the product repository if they are test artifacts.

Observed in the 2026-12-08 validation with Claude Code `2.1.334` (see [validation record](validation.md#claude-code)): the validation profile sets `CLAUDE_CONFIG_DIR`, and the client read user Skills from `$CLAUDE_CONFIG_DIR/skills/`. In print-mode sessions, the client loaded the user-scope `SKILL.md` but denied `Read` of its `references/` files because they were outside the session's working directories. The reads succeeded when the session was started with `--add-dir <user skill directory>`. Give the session read access to the installed Skill directory, or approve the reads when the client asks, so that the references are available. Approval at an interactive prompt was not tested.

Observed with Codex CLI `0.173.0`: the client listed a user Skill from `~/.agents/skills/` in the actual profile, and `$flow-design` injected its body. In the Codex sandbox, `~/.npm` was not writable, so a Registry install with the CLI needed a package cache in a writable directory.

## Update, pin, remove, and coexist

Record the selected skill commit or tag in the consuming project's change history. To update, obtain the new fixed identifier in a separate checkout, run the package check, compare the `skills/flow-design` directory against the installed one, back up any local customization, and replace only this skill directory after approval under the host project's normal change process. Re-run explicit recognition, one relevant natural-language selection, and product checks. A Registry update is separate and may require a different item version and CLI validation.

To remain pinned, keep the installed directory and its recorded commit; do not point it at a branch or a moving `latest` URL. To remove, delete only the `flow-design` directory at the scope where this installation was made after confirming its location and any local edits. Do not remove the entire `.claude/skills` or `.agents/skills` root. Other skills may coexist in adjacent directories. If multiple `flow-design` copies exist at different scopes, the client's own precedence rules apply; confirm which one the client loads before making a version claim. In the 2026-12-08 validation, Claude Code `2.1.334` listed one `flow-design` entry and loaded the user copy when a project copy and a user copy existed at the same time. Codex CLI `0.173.0` listed both copies, injected neither body for `$flow-design`, and the model read the project copy; keep one copy per name for Codex.

## Install a published Registry item

This is separate from installing the Skill. The Skill is pinned to Registry `v0.1.2`, published on 2026-12-23. Its release manifest records shadcn CLI `4.23.1` (`cli`) as the tested version ([published Registry distribution](../web/registry-gallery/distribution.md)). The fixed `catalog.json` can describe an item as `status: verified` while its `install` field is `null`; this is the case for `button`. Therefore, do not claim the catalog supplies a verified install command. Confirm that the requested item exists in the fixed catalog and that `/r/v0.1.2/<item>.json` returns a JSON item. Compare the downloaded catalog and item SHA-256 values with `versions.v0.1.2.files["catalog.json"]` and `versions.v0.1.2.files["<item>.json"]` in the [repository manifest](https://github.com/ISSEI51/flow-design/blob/825ce4427ea4ca5b928672f6bac0c7926ec516eb/registry/releases/manifest.json). A missing item, failed request, or hash mismatch stops the installation.

For Button, request the two files from `https://issei51.github.io/flow-design/r/v0.1.2/`, require HTTP 200 and JSON, inspect the catalog entry's `name` and `status`, and calculate both files' SHA-256 values with `shasum -a 256`. Compare the results with the manifest at the release commit above. In the 2026-12-23 public check of `v0.1.2`, `button.install` was `null`; the catalog and item both matched the manifest. Record the HTTP results and hashes with the consuming project's installation evidence.

The consumer project needs React, Tailwind CSS v4, and a valid shadcn `components.json`. Configure the fixed namespace without changing unrelated registry settings:

```json
{
  "registries": {
    "@flow-design": "https://issei51.github.io/flow-design/r/v0.1.2/{name}.json"
  }
}
```

With the exact item verified, the installation shape for Button is `npx shadcn@4.23.1 add @flow-design/button`. A direct fixed URL is also an address accepted by the CLI: `npx shadcn@4.23.1 add https://issei51.github.io/flow-design/r/v0.1.2/button.json`. Before applying either command, run it with `add <item> --dry-run` to see the files it adds or changes, then inspect a planned file with `--diff <planned file path>`, as in step 3 of [registry.md](../../skills/flow-design/references/registry.md), and check the item's dependencies; do not silently overwrite existing files. These examples describe a configuration using the fixed item address and tested CLI version, not a command read from `catalog.json.install`. A newer shadcn CLI is a separate compatibility check.
