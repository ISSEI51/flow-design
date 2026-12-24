# Install, update, and remove the Flow Design Skill

The Skill is one ordinary folder, `skills/flow-design/`, published with the tag `agent-skills-v0.1.1`. It is separate from the Registry tags `v0.1.0` to `v0.1.3`. Commit `bdb3cdbd0049eb18463ef3a3ea85ffc29494975a`, the Registry `v0.1.3` release commit, holds the documents and the Registry version that the Skill links to; it is older than the Skill and cannot be used to install it.

| Scope | Shared folder | Claude Code |
| --- | --- | --- |
| Project | `.agents/skills/flow-design/` | `.claude/skills/flow-design/` |
| User | `~/.agents/skills/flow-design/` | `~/.claude/skills/flow-design/` |

[compatibility.md](compatibility.md) lists what was checked for each agent. Put the Skill into one scope only. With a copy in both scopes, Claude Code `2.1.334` loaded the user copy, and Codex CLI `0.173.0` listed both copies, injected neither body for `$flow-design`, and read the project copy.

## Install with the skills installer

In the root of the project:

```sh
npx skills@1.12.2 add https://github.com/ISSEI51/flow-design/tree/agent-skills-v0.1.1/skills/flow-design --agent universal claude-code --copy
```

The installer is [vercel-labs/skills](https://github.com/vercel-labs/skills); version `1.12.2` needs Node.js 22.20 or later, and it uses Git. `universal` is its name for the shared folder. Leave out `claude-code` if Claude Code is not used.

The following was observed with `1.12.2` on 2026-12-23, on macOS, in empty projects and with a temporary home directory:

- **Questions.** The command asks for the scope (Project or Global) and shows a summary to confirm. After the installation it can offer its own Skill `find-skills` once; Flow Design does not use it. A script has no terminal to answer in: add `-y` for the project, or `-g -y` for the user scope. `-y` also accepts the replacement of an existing folder.
- **Inside a coding agent.** When the installer finds the environment variable of an agent (seen with `CLAUDECODE=1` and `AI_AGENT`), it prints "Agent detected - installing non-interactively", asks nothing, and uses the project scope. It then also replaces an existing `flow-design` folder without a question. Save your own changes before you let an agent run the command.
- **Result.** Both folders are equal to `skills/flow-design` at the tag. A project gets `skills-lock.json` with the tag and its commit; the user scope records them in `~/.agents/.skill-lock.json`.
- **An existing `flow-design` folder.** The summary names it with `overwrites:`. After Yes, with `-y`, or inside a coding agent, the whole folder is replaced, including files that the Skill does not have. After No, nothing changes.
- **`--copy`.** Without it, `.claude/skills/flow-design` is a symbolic link to `.agents/skills/flow-design`. With it, both are real folders.
- **Without `--agent`.** The installer asks for the agents. With `-y` in an empty project, it reported "Installing to all 78 agents", and wrote `.agents/skills/flow-design` and a link in `.claude/skills/`; it skipped 20 agents that have no folder in the project. The command above names the two folders, so the result does not depend on the project.
- **Telemetry.** The installer sends usage data, which its [documentation](https://github.com/vercel-labs/skills/blob/main/docs/troubleshooting.md#telemetry) describes as anonymous, with the repository and Skill name of a public GitHub source, and asks a service for a security audit of the source. `DISABLE_TELEMETRY=1` or `DO_NOT_TRACK=1` turns off both.

## Copy it manually

This needs Git, and Node.js for the check. Set `dest` to one of the four folders in the table above:

```sh
src=$(mktemp -d)
dest=.agents/skills/flow-design
git clone --depth 1 --branch agent-skills-v0.1.1 https://github.com/ISSEI51/flow-design.git "$src" &&
if [ -e "$dest" ]; then echo "Already exists: $dest"; else mkdir -p "$dest" && cp -R "$src/skills/flow-design/." "$dest" && node "$dest/scripts/check-package.mjs"; fi
```

The check must report `"status": "pass"`. Run it on the copy, as above: in the shallow clone it also looks for the files of the Registry commit, which a shallow clone does not have, and reports `fail`. The `&&` after `git clone` matters: without it, a failed clone leaves an empty folder, and the next run ends with `Already exists`. Copy the whole folder, not only `SKILL.md`; the five references and the license belong to the Skill.

## Use it

Start a new session. Then name the Skill (`/flow-design` at the start of the request in Claude Code, `$flow-design` in the request in Codex), or ask in ordinary words, such as "Use Flow Design to review this screen". A copied folder does not prove that the agent found the Skill; look at the agent's own list of Skills.

- **Gemini CLI** reads the Skills of a project only after the project folder is trusted. The [documentation of Zed](https://zed.dev/docs/ai/skills) states the same for Zed (not tried).
- **Claude Code, user scope, print mode:** `2.1.334` loaded `SKILL.md` but denied reads of `references/`, because they are outside the working directories. Start it with `--add-dir <Skill folder>`. The interactive prompt was not tested. If `CLAUDE_CONFIG_DIR` is set, the client reads user Skills from `$CLAUDE_CONFIG_DIR/skills/`.
- **Codex:** in the sandbox of `0.173.0`, `~/.npm` was not writable, so a Registry install needed a package cache in a writable directory.

## Update and remove

- **Update:** run the install command with the new tag. From `agent-skills-v0.1.0` this replaces the whole Skill folder; `v0.1.1` also moves the pinned Registry from `v0.1.2` to `v0.1.3`. A project that stays on Registry `v0.1.2` can keep `agent-skills-v0.1.0`. In the check, a second `add` with another ref replaced both folders completely and changed the ref and commit in `skills-lock.json`. `skills update` stays on the recorded tag. Save your own changes first, then check that the agent still lists the Skill.
- **Keep a version:** the installed folder does not change by itself. Do not install from a branch.
- **Remove:** `npx skills@1.12.2 remove flow-design`, with `-g` for the user scope. It removed both folders and the entry in the lock file, and left another Skill in `.claude/skills/` in place. For a manual copy, delete only the `flow-design` folder, not the `skills` folder around it.

An update of the Registry is separate and can need another item version.

## Install a published Registry item

This is separate from installing the Skill. The Skill is pinned to Registry `v0.1.3`, published on 2026-12-24. Its release manifest records shadcn CLI `4.23.1` (`cli`) as the tested version ([published Registry distribution](../web/registry-gallery/distribution.md)). The fixed `catalog.json` can describe an item as `status: verified` while its `install` field is `null`; this is the case for `button`. Therefore, do not claim the catalog supplies a verified install command. Confirm that the requested item exists in the fixed catalog and that `/r/v0.1.3/<item>.json` returns a JSON item. Compare the downloaded catalog and item SHA-256 values with `versions.v0.1.3.files["catalog.json"]` and `versions.v0.1.3.files["<item>.json"]` in the [repository manifest](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/registry/releases/manifest.json). A missing item, failed request, or hash mismatch stops the installation.

For Button, request the two files from `https://issei51.github.io/flow-design/r/v0.1.3/`, require HTTP 200 and JSON, inspect the catalog entry's `name` and `status`, and calculate both files' SHA-256 values with `shasum -a 256`. Compare the results with the manifest at the release commit above. In the 2026-12-24 public check of `v0.1.3`, `button.install` was `null`; the catalog and item both matched the manifest. Record the HTTP results and hashes with the consuming project's installation evidence.

The consumer project needs React, Tailwind CSS v4, and a valid shadcn `components.json`. Configure the fixed namespace without changing unrelated registry settings:

```json
{
  "registries": {
    "@flow-design": "https://issei51.github.io/flow-design/r/v0.1.3/{name}.json"
  }
}
```

With the exact item verified, the installation shape for Button is `npx shadcn@4.23.1 add @flow-design/button`. A direct fixed URL is also an address accepted by the CLI: `npx shadcn@4.23.1 add https://issei51.github.io/flow-design/r/v0.1.3/button.json`. Before applying either command, run it with `add <item> --dry-run` to see the files it adds or changes, then inspect a planned file with `--diff <planned file path>`, as in step 3 of [registry.md](../../skills/flow-design/references/registry.md), and check the item's dependencies; do not silently overwrite existing files. A file marked `overwrite` means that another version is installed or that the project changed the file: decide on the update first, because adding only the new files mixes two versions. These examples describe a configuration using the fixed item address and tested CLI version, not a command read from `catalog.json.install`. A newer shadcn CLI is a separate compatibility check.
