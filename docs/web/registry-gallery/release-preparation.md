# v0.1.0 publication preparation (local candidate)

This is an execution procedure for the coordinator after all review and verification conditions are met. It does not authorize a tag, GitHub Release, Pages settings change, deployment, or public URL test. The local implementation candidate began at `029a26db655854651f5a0a999d5def3ca44aae2d`; the eventual publication SHA must be the **final** commit containing the reviewed archive and manifest. For v0.1.0, the [publication finding decision](quality-release.md#publication-decision-for-verification-findings) requires initiating and preserving a formal Linux run, but publication need not wait for its completion or an approved exception for every failure. CI candidate `12454a7` changes only the v0.1.0 Pages gate to the latest same-SHA Quality attempt's four successful short jobs; the existing full-run review remains available as optional evidence. This document retains the publication sequence and rights checks.

## Gates before the release commit

1. Review the rights and notices for all source assets under their existing conditions. The earlier two avatar PNGs were reproduced byte-for-byte from a background color and two ellipses, but their actual creation, acquisition, and publication permission at the time remain unverified. The reviewed material contains no evidence of unauthorized copying of a third-party work or a specific rights-holder claim. The owner's decision is not to hold v0.1.0 solely because those creation records are missing. Public `main` and the candidate already retain independently generated replacement PNGs. At the exact final publication SHA, run `node scripts/quality/check-source-archive.mjs` to exclude the two earlier content fingerprints from tracked files, including renamed copies. Scan any proposed Release attachments before upload. After publication, scan every file extracted from the final [automatically generated source zip and tarball](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) and every uploaded attachment. Run `npm run quality:artifact` on the final `site/dist`, then scan every file in the actual Pages upload artifact and compare it with the checked `site/dist`. The source and Pages checks cover different outputs. Git ancestors, pull-request refs, clones, and caches can still expose the earlier bytes; reassess history only if a concrete infringement concern appears, and seek separate approval for any rewrite. The isolated rewrite trial changed 677 of 688 public commits and 103 refs and removed 34 commit signatures; no public rewrite was performed. Other asset rights and the package-license review remain required; the package inventory does not establish provenance for repository assets. See [media provenance review](media-provenance-review.md).
2. Finalize the manifest's real publication date and compare `affectedItems` to the public entries of the final generated catalog. The earlier draft at `/tmp/flow-design-release-prep-20261203.dhTgnI/release-notes-template.json` had an empty date and matched 87 then-public entries; use the final catalog rather than assuming that count still applies. Fixed `d73255c` already has a provisional `2026-12-06` manifest date. The Release operator will set the actual publication date in a separate, date-only commit; do not combine it with documentation, CI, notes, or archive changes. The manifest remains the source of the Japanese/English generated release-note body. Add reviewed known verification limits and Issue/fix-PR guidance as a separate GitHub Release supplemental section, without representing them as fixed items in the manifest or changelog. The date-only [byte proof and limited-check conditions](quality-release.md#publication-decision-for-verification-findings) apply only after the fixed base has a formal Linux run and assessed findings; otherwise verify the new product candidate in full.
3. Review the final Node/npm lockfile and installation results. Repeat the [development dependency audit](#development-dependency-audit) on the final lockfile.

## Development dependency audit

The original PR #25 audit reported one Critical entry for `cross-spawn` and four Moderate entries for `minimatch` and its dependents `@ts-morph/common`, `ts-morph`, and `shadcn`. The corresponding production-only audit reported zero.

- `shadcn@4.23.0` resolved `cross-spawn@7.0.6` through `execa@9.6.1` and independently through `@dotenvx/dotenvx@1.75.1` → `execa@5.1.1`. The upstream advisory covers command injection on Windows when spawning a batch file with untrusted arguments. In this project the dependency is used by Node tooling during development and CLI installation. The static site and Registry JSON do not ship or execute it. The 7.x fix starts at 7.1.0. The lockfile resolves both paths to 7.1.2. [Upstream advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)
- `shadcn@4.23.0` resolved `minimatch@10.2.6` through `ts-morph@26.0.0` → `@ts-morph/common@0.27.0`. The integrated lockfile resolves `shadcn@4.23.1` → `ts-morph@28.0.0` → `@ts-morph/common@0.29.1` → `minimatch@11.0.10`, above the fixes for both underlying reports. [Pattern amplification advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249), [Pattern escaping advisory](https://github.com/advisories/GHSA-c859-jr93-m5j4)

Under Node 26.14.0, the integrated candidate passed `npm ci` and reported zero findings in the full and production-only npm audits. The pinned shadcn CLI 4.23.1 installed all 86 installable items in fresh Vite and Next.js projects. Record the full and production-only audit results and repeat the CLI check on the final release candidate.

## Isolated archive and manifest stage

Use a clean checkout at the intended source commit, official Node 26.14.0, a finalized notes JSON, and a **new** temporary path. The command creates a detached local worktree, generates Registry JSON, runs the Registry verifier, calls the Registry owner's `archive.mjs`, fills a **local staging manifest** with `status: released`, `latest: v0.1.0`, the verified CLI 4.23.1, and the finalized bilingual notes. It then builds the static site once, checks the artifact, and serves only that local artifact over loopback for exact fixed/latest JSON, SHA-256, schema, dependency URL, MIME, and 404 checks. It leaves logs and rendered notes in the sibling `.evidence` directory. It never commits, tags, creates a Release, modifies Pages settings, or deploys.

```sh
node scripts/quality/prepare-release-stage.mjs /tmp/flow-release-v0.1.0-stage <source-HEAD-40-hex> <finalized-notes.json>
```

The isolated HTTP result is not a test of `issei51.github.io`. Review the `registry/releases/v0.1.0/` bytes and manifest hashes before incorporating them into the release branch. `render-release-notes.mjs v0.1.0` produces the manifest-derived bilingual body; a clearly marked supplemental GitHub Release section may follow it. Commit the archive and manifest only after the source-archive asset issue is resolved and the coordinator accepts the content. Independently review the integrated candidate and initiate one formal Linux run, preserving its raw result as it becomes available. Publication may proceed while it runs; assess each result when available. A successful macOS two-run pair can support the assessment but is not a v0.1.0 prerequisite. An actual later publication-date-only commit may use the documented byte proof and limited checks instead of repeating product/browser runs; final-candidate static, site-browser, registry-install, rights, installation, and artifact checks remain required. All other changes require verification on the new final HEAD. A failed raw Linux run remains failed, even if its findings do not block the initial release. The optional `preview-full-review`/`preview-full` decision continues separately from the `12454a7` v0.1.0 Pages gate.

## v0.1.0 archive regeneration before first publication

On 2026-12-07 the v0.1.0 archive was regenerated once as the candidate for its first publication, so that the first published v0.1.0 ships the [vendored `@base-ui/react` tarball](distribution.md#vendored-npm-tarball-base-uireact-with-6036) with the Drawer focus fix (mui/base-ui#6036). Immediately before publication, the usual check of existing tags, GitHub Releases, and Pages deployments is repeated ([publication order](#manual-pages-workflow-and-publication-order)).

- **Measured publication state (2026-12-07 UTC):**
  - At 06:11, HTTP GET of `https://issei51.github.io/flow-design/` and five Registry paths (`/r/catalog.json`, `/r/changelog.json`, `/r/drawer.json`, `/r/v0.1.0/catalog.json`, `/r/v0.1.0/drawer.json`) returned HTTP 404 (`text/html`, 9115 bytes). No other `/r/` path was requested.
  - At the same time, the GitHub API returned an empty list for `repos/ISSEI51/flow-design/releases` and for `repos/ISSEI51/flow-design/git/matching-refs/tags`, and HTTP 404 for `repos/ISSEI51/flow-design/pages`.
  - A later read-only check on the same day found no v0.1.0 tag or Release, HTTP 404 from the Pages API, and 0 deployments for `environment=github-pages`.
- **Limit of these checks:** they show what the requested URLs and the GitHub API returned at those times. They do not prove that the earlier v0.1.0 bytes were never served or obtained; a deployment that the API no longer lists, a copy outside GitHub, and a cache are outside their scope.
- **Internal `released` label is not publication:** `status: "released"`, `latest: "v0.1.0"`, `cli`, and the `release` notes in `registry/releases/manifest.json` record the release review of the local candidate ([isolated stage](#isolated-archive-and-manifest-stage)). External publication is the tag, the GitHub Release, and the Pages deployment ([publication order](#manual-pages-workflow-and-publication-order)); the checks above found none of them for v0.1.0.
- **Reason:** 29 items that import Base UI, `registry.json`, and `catalog.json` change their dependency from `@base-ui/react@1.9.0` to `@base-ui/react@https://issei51.github.io/flow-design/r/v0.1.0/base-ui-react-1.9.0-flow.6036.1.tgz`. `third-party-notices.json` adds the modification notice. The archive adds the tarball and its SHA-256/SRI under `packages`.
- **Method:** `archive.mjs` is unchanged and still refuses an existing version. The v0.1.0 record and directory were removed, `archive.mjs v0.1.0` archived the new candidate output, and the reviewed `status`, `release`, `latest`, and `cli` values were restored unchanged. 81 of the 113 JSON files are byte-identical; 32 changed as listed below.
- **Limit of this exception:** it applies only to v0.1.0 before its first publication. After a version has a tag, a GitHub Release, or a Pages deployment, its archive must not be regenerated; a change goes into a new version.

| File in `registry/releases/v0.1.0/` | Reason | SHA-256 at `325c1a4` | SHA-256 at `6b395b1` |
| --- | --- | --- | --- |
| `accordion.json` | `@base-ui/react` dependency → fixed tarball URL | `6fdc7968b14c39f32a01cdf31a4a5667057859dddafbd8ca620fe4e9014c43d9` | `d829f68d3f6071bf321589d4da881bc0ce61ead3b1ce93cbf249a72664ed72bd` |
| `alert-dialog.json` | `@base-ui/react` dependency → fixed tarball URL | `10f611a366725362f69a14f1be331b71e443fbd466df6370917c79790565ca24` | `108834c9518837fda6ad342999298c61f0f67c3a1dac1110bbd9fb931cbb7311` |
| `app-shell.json` | `@base-ui/react` dependency → fixed tarball URL | `35140d22092076ffbe72c2f604f488cadd2c87052dfebffaa4f1576f177b38bd` | `2d446aeb938ac8e287d0be8f35451e087ea44223126643ccec5c863aba9e565b` |
| `avatar.json` | `@base-ui/react` dependency → fixed tarball URL | `1a736458d6be949a194231453f1dba575c35c4578569a48d3a66b8d8d8a7dd2a` | `979dc0e28ae2f3e6fb08fe6f9c0edd77e2dff8ebc0a3936c7d9b70d2f0cf2478` |
| `badge.json` | `@base-ui/react` dependency → fixed tarball URL | `b95e68dd6b0ce58dbd00bbaa5c74c6ca12b89f1266a8902166640785eaa7a94a` | `1d60e7c48de6147baf669de0c868d5db818b9d5daa3d15241395c8d25dfa18b9` |
| `breadcrumb.json` | `@base-ui/react` dependency → fixed tarball URL | `b5eff661159be849c55653ab4b2a7777b4a934c81c6c3e0324a6f11fc3dce9d0` | `b7029036aeedcde44e34f25a24cabdb50649549750cb15b126bd97882fc4bfd8` |
| `button.json` | `@base-ui/react` dependency → fixed tarball URL | `6d649797d79ad0b709bbbea99409edc4a1c4974eae2e405c53beaf544b5da6ed` | `30d8fab9f997292edf4888ab32073242c3fbd41775e91f4b5b38d58e435876c0` |
| `catalog.json` | `@base-ui/react` dependency → fixed tarball URL | `96713fee729f4c7980a90f6a03991763cb2d9661617dd11a978be388a62f197d` | `f23d05b0bccf4b7d1cbdec1fb1746b07dbfc0bc2b553fcd74383ac769541a510` |
| `checkbox.json` | `@base-ui/react` dependency → fixed tarball URL | `55e3cfa5553fc0d66523fbd4b0295fe1e453e7e71ea296117002b96fc096e3ab` | `19c23b4a807b3d1f40e5ef0a22d5f92dd848e4970cd6ca96f7cdd8ebe5a86c5e` |
| `combobox.json` | `@base-ui/react` dependency → fixed tarball URL | `065b690eb9e2d3ebc423caed026a77c00c7dbb875f219864af1882a973723ae2` | `ede3ad5fdc4cd7bde822e3532eb47c70007aa26fdb09f92b25e9050c9e6a4e7a` |
| `command.json` | `@base-ui/react` dependency → fixed tarball URL | `5a30b51cedfd3320b932cfaf2e7053c57c99f281b4d9401122d2f57d84f1ef96` | `e5ef3af2810bafa36a62bc10104b5f3675c4e30e185581631d1cc63451144388` |
| `dialog.json` | `@base-ui/react` dependency → fixed tarball URL | `f55a4441e312d1bd5e13f424c2cc7c8eb0dcbe4597608ef60b21e2436eef6e20` | `7826fb6a10f7cf5fe4982cd54e67a6c99a3589130e11f56ab99a4185e4bca773` |
| `drawer.json` | `@base-ui/react` dependency → fixed tarball URL | `902a924a069d9c53aee1db0688c8ee8abd09668fa200b8de7c04a2e158d6c56d` | `d9436d74fc6c01d65183fb45784ed92c7d1de76996bfb45e5b40a01c5d81e627` |
| `dropdown-menu.json` | `@base-ui/react` dependency → fixed tarball URL | `ba19fc245c145cb610d499c9e104214fc0185b46fba15792187b5a3e662ba5a3` | `bc78e8f63295e529c198727631061c9962e8ac07293d697a409571836039a9f2` |
| `field.json` | `@base-ui/react` dependency → fixed tarball URL | `41a530da08ac2cb03b804310446005f62f7447a016ecb1b5347dc4e72580e5eb` | `a17aa82840cba2a1fff92f2322ade138cdd903155ae2be8164b49cb327d310c4` |
| `input.json` | `@base-ui/react` dependency → fixed tarball URL | `93edd193f9a9f6700cdf199d56661f99d6f073dd60adfb2f4c4ed47b11ff6bf8` | `293e3ede5b58cbc95f1872c889bb5a15386f5b8727ec4c7ec3f0129d49d4bd08` |
| `multi-select.json` | `@base-ui/react` dependency → fixed tarball URL | `1b76fe432544fd67da25f6313008727810e551182e0c6d3ffe6dc24a0d69e046` | `2b4e927b93b0218b46a1590c4fad4d077ef3c71e6d39ab0887427ce90cc6b7d0` |
| `navigation.json` | `@base-ui/react` dependency → fixed tarball URL | `dcfca45b6fcad617dc888b2f8fe4d3d332f62c660073e895688340fb4421aa91` | `c3a085237b6a3af2046d3a575ed0d88ccf3b953bcfd7ad75f172b2325609fce8` |
| `popover.json` | `@base-ui/react` dependency → fixed tarball URL | `9d603107f1cb74886b99bd62858681319845618539b61c4b62847f53175e1993` | `7a8431065fb15ba3b71226f82650813b6bc6c6ae4f578a76a6c6a89670a56006` |
| `progress.json` | `@base-ui/react` dependency → fixed tarball URL | `dc9dc70ca0f01c56d1acf8c76389bb876de76e611088e020ed33f934d79a831c` | `f2f914544a564e061ea0735f80147b17cd02703d0070406d4045028fd9338198` |
| `radio-group.json` | `@base-ui/react` dependency → fixed tarball URL | `9b7ed250020fd5c2b37d8de18c86e7ff1378868da159ed23b253cbe9461fb97b` | `626530fc5bf99e30757f35114ada2eaff0d302de6d5ac4f38dafb37a905a6eb2` |
| `registry.json` | `@base-ui/react` dependency → fixed tarball URL | `c26869c802f7ec532f703ad9a94eab877fbbb164bf644c3101c722b8c482068c` | `17eae9ceac7d350db7cfa6ba8a67aaf643a7b47daa13a53a09cad6734590ba8f` |
| `select.json` | `@base-ui/react` dependency → fixed tarball URL | `3af9917f5caedc2f8971f5a1f18574e551c32a20d50da77203fde3b7c6fbe6ce` | `c0037cc10d81d3f2828c6e758d006ce0c976a398ed16312db565d929dd4a09b2` |
| `separator.json` | `@base-ui/react` dependency → fixed tarball URL | `7168b7d37f52f5aa6a760cb1eedcb2a0e7a0b798d60bb3f12c760a4f07209617` | `8b43cfb8535e466afd75245a40e5d88b0ab81605da67a64dd2cf515ee57ecf8b` |
| `sheet.json` | `@base-ui/react` dependency → fixed tarball URL | `e015e7001e372f0eebac3b883a7775d60190ca1a2baf45af1bf42fcfa1ced545` | `75342a519a34db643261f137df4ebf3d14ca94e2daee6b3ac8fffbd48f1e8942` |
| `sidebar.json` | `@base-ui/react` dependency → fixed tarball URL | `f34b84ac740b8783b99271813c4ba9c4338f64ecc912f433fb93c63efdbbfbac` | `1fdb319b53751d6f61b9baeed2b47ba927537c620cac5001e5fa86760fc42a64` |
| `switch.json` | `@base-ui/react` dependency → fixed tarball URL | `08b7eafdb25f7e3f9471ae42a573da63d11aed8ce97f1f1dfff5c51fbbc20699` | `d5401ee3d8b013c3d9f8f7063342fdc7770b2ab215bc2e5d44b98850a36c68aa` |
| `tabs.json` | `@base-ui/react` dependency → fixed tarball URL | `f56090e4066ac83bed5f4e87aa0a08d25c5417ffbf70f77ca7539c0c56495ae1` | `816bbdba35e1531de73b21c7de703b4b581c93ebe5a36c309e3e1bf295cfefd3` |
| `textarea.json` | `@base-ui/react` dependency → fixed tarball URL | `ba673b6902ad77421b4ebfb71d7843a7c789c45d3c1c32d770ae5de239074911` | `9296d07604e968d9f926ca0ccc92194a5deddc0b43ac101d7b5c168f1be59c0a` |
| `third-party-notices.json` | Modification notice for `@base-ui/react` | `45817ca6429f1c9296fbb752cc58b9dcee433a621b8df1e02d0da8fcd55bc930` | `018de2550d7fae616cca6f9cadc1f0cb3c23d3bcb28c19fd7798b2f5884c3dc2` |
| `toast.json` | `@base-ui/react` dependency → fixed tarball URL | `da0b2e490b8e3e6fc3c8983a23b583b46879b0e8f5490c8ca069b4e3d2d5bf78` | `7236a10cd96e83887554d1f947c189df28e24c563d71c674e8a268717a12e145` |
| `tooltip.json` | `@base-ui/react` dependency → fixed tarball URL | `019ee4e503e88f428f4ecd30a9d646af9cb126d6834198474845a4d53a4c7c5e` | `21abff1758136a49477dc911c0339e781d94fddcb10d4c6a02f169cd4bd0fc64` |
| `base-ui-react-1.9.0-flow.6036.1.tgz` | Added tarball (SRI `sha512-9xYfIb7f+ppoOSQoMNKOxwg22Ly80P6TzkB58JDLbY4H1ob2ZtogeTAyEYVCSJaOHFI7fhT1HZHRGm7mrxXm2Q==`) | — | `34084f780c1b7970eb682546c4cbb16123b29e51c2ed953bffc5f4d760f720c3` |
| `registry/releases/manifest.json` | `files` hashes above and `packages` | `45ac377102a25c340f290e08f821760af03dd4e390208d1c0594a34a7eb07a28` | `97d620cb68285c0ba94bf5c5e42a5d739a8dd3585c358fc0be12e53ddc526c5a` |

## Manual Pages workflow and publication order

`.github/workflows/pages-manual.yml` has only `workflow_dispatch`. GitHub requires a manually dispatched workflow to exist on the default branch ([manual workflow documentation](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)). The build job has `contents: read` and `actions: read`; the separate deploy job has only `pages: write` and `id-token: write`, which [GitHub's deploy action requires](https://github.com/actions/deploy-pages/blob/main/README.md). The `github-pages` environment should restrict deployment to `main` and require an independent reviewer ([environment settings](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)). Configure Pages to use GitHub Actions only after the publication conditions are met ([Pages publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)).

Before uploading an artifact, the workflow must verify the canonical repository, manual `main` ref, input SHA equal to the checked-out HEAD and current remote `main`, a published non-prerelease v0.1.0 Release, and the tag's **peeled commit** equal to that SHA. CI candidate `12454a7` checks the latest `main` push Quality run and attempt for that exact SHA: `plan`, `static`, `site-browser`, and `registry-install` must each be completed successfully. It does not require the full Linux job, its optional protected-Environment review, or the overall Quality run to finish. The formal Linux run still starts and its unaltered raw record is retained when available; the old review's JSON contract remains usable as optional additional evidence. The manifest must record released v0.1.0; a branch dispatch, draft Release, different tag commit, moved main, missing short job, or tracked uncleared avatar blocks publication. The build checks dependencies, source/license/Registry/site/artifact outputs and uploads only the checked `site/dist`; deployment uses that upload without rebuilding or including `preview/dist`. This follows [GitHub's Pages artifact/deploy contract](https://github.com/actions/upload-pages-artifact/blob/main/README.md).

After the final release commit, the coordinator must check the latest same-SHA Quality attempt's four short jobs and assess known raw findings without waiting for the formal Linux run to finish. The required short type, site build, representative primary-operation, clean Vite/Next installation/build, license/source/archive, and asset-rights checks must be complete; a serious defect must be corrected or its feature safely excluded. Then create the exact v0.1.0 tag and publish the Release with the manifest-rendered bilingual notes and a separately reviewed supplemental section for known verification limits and Issue/fix-PR guidance. Confirm the tag's peeled commit is the reviewed final SHA; download its automatically generated source zip and tarball and any attached files, and scan every contained file for the two earlier avatar fingerprints. Retain the raw Linux result when available and, for a date-only commit, its base evidence and final byte proof. Only then set Pages source and dispatch the workflow on `main` with `approved_sha=<exact-final-commit>`. No automatic push deployment exists. Confirm the current tag, Release, and Pages state immediately before these actions; older observations do not establish the current state.

## v0.1.1 publication condition

Owner decisions of 2026-12-11: v0.1.1 publishes the `registry/releases/v0.1.1/` archive merged in PR #48 without change, and the Pages gate uses the v0.1.0 Quality condition described above. When the manual workflow runs with `release_version=v0.1.1`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same checks as v0.1.0 for the manual dispatch, canonical repository, `main` ref, approved SHA equal to `GITHUB_SHA`, the checked-out HEAD, and remote `main`, the manifest (`latest` is `v0.1.1` and v0.1.1 is `released`), the shadcn CLI version, a published non-draft, non-prerelease v0.1.1 Release, and the v0.1.1 tag's peeled commit equal to the approved SHA.
- Preservation of v0.1.0: the manifest still records v0.1.0 as `released`; the v0.1.0 Release ID is 473146679 and its target commit is `48d9cdaaa0dd567de38aa4855a76e673c882f67d`; the v0.1.0 tag's peeled commit is that commit; the `registry/releases/v0.1.0/` tree entries at the approved SHA equal those at that commit; and the v0.1.0 manifest record equals the record at that commit.
- In the latest attempt of the newest `main` push Quality run for the approved SHA, exactly one job each named `plan`, `static`, `site-browser`, and `registry-install`, each completed with `success` and each with the run ID, attempt, and head SHA of that run.

The gate does not read `preview-full-run1`, `preview-full-review`, or `preview-full`, and it does not wait for the overall Quality run to finish. Before this decision, the gate additionally required, for v0.1.1, a successful `preview-full`, a completed `preview-full-run1`, and a successful `preview-full-review` after a raw failure. That requirement is removed, and `scripts/quality/publication-gate.test.mjs` fails if it is restored. As for v0.1.0, a successful macOS `full-pair.sh` two-run pair is not a v0.1.1 publication prerequisite.

The complete Linux run is still started on the approved SHA, and its raw record is retained when available, as for v0.1.0. The gate does not check that this run started. Before the tag is created, confirm that the latest attempt of the newest `main` push Quality run for the approved SHA has `preview-full-run1` jobs that were not skipped, or, since 2026-12-14, a successful `preview-full` whose `verdict.json` has `decision: "reused-full"`. In the second case the browser lanes (`preview-full-lane`) were skipped because `preview-full-reuse` showed that an earlier accepted full result (`raw-pass`) of a `main` push run inspected the same lane inputs (a `main` push never reuses the result of a pull request run): the same Git tree, or a tree that differs only in `registry/releases/manifest.json` and the release notes ([CI verification](../../quality/ci-verification.md#全件の結果の再利用preview-full-reuse)). The verdict names that source run, and its raw record stands for the approved SHA. That record (the source run's verdict and lane artifacts) is kept for 7 days from the source run, not from the approved SHA's run, and the search accepts a source whose verdict artifact is kept at least 6 more hours. Download the source verdict and lane artifacts named in the `reused-full` verdict, or record their artifact IDs and SHA-256 digests, before the tag is created and before they expire. If `preview-full` failed with `decision: "reused-full"`, use "Re-run all jobs": a re-run attempt does not reuse and runs all browser lanes, while "Re-run failed jobs" repeats the same reuse judgement, which passes only if its cause is gone. If the lanes were skipped otherwise, the coordinator decides how to start a full run for the final commit before the tag is created. A failed stage or test stays failed; it is not changed to success and is not treated as approved. Each failure of the final `main` run is recorded and disclosed as a known item in the separately reviewed supplemental section of the v0.1.1 GitHub Release. If, before the Pages deployment, the final full run shows a serious product, safety, security, data-integrity, accessibility, or rights defect, or a failure whose cause is unknown, the publication steps that have not been done are not performed, and the owner decides. If such a result is obtained after the Pages deployment, it is added to the Release supplement, and the owner decides the response. The Registry source changes merged in `main` after PR #48 (PRs #57, #59, #60, and #61) are not in the v0.1.1 archive. The same supplement lists the issues that they address as known items that were already present in v0.1.0, and those changes are planned to ship in v0.1.2.

The publication window starts early in a UTC day, and the owner announces a freeze of `main` from the final merge until the Pages deployment; the gate rejects the dispatch when remote `main` differs from the approved SHA. For v0.1.1, the owner decided that the `github-pages` environment stays without a required reviewer, instead of the reviewer recommended above.

## v0.1.2 publication condition

Owner decision of 2026-12-21: v0.1.2 is published with the same Quality condition as v0.1.1, and the site is deployed in the same step. When the manual workflow runs with `release_version=v0.1.2`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same dispatch, repository, `main` ref, approved SHA, manifest, shadcn CLI, Release, and tag checks as v0.1.1, with v0.1.2 as the `latest` and `released` version.
- Preservation of both earlier versions. For each version, the manifest records it as `released`; its Release ID and target commit are the published ones; its tag's peeled commit is that commit; its `registry/releases/<version>/` tree entries at the approved SHA equal those at that commit; and its manifest record equals the record at that commit.

  | Version | Release ID | Commit |
  | --- | --- | --- |
  | v0.1.0 | 473146679 | `48d9cdaaa0dd567de38aa4855a76e673c882f67d` |
  | v0.1.1 | 481067558 | `71450a721da79e70b43154c321a6428b0f9d9eb3` |

- In the latest attempt of the newest `main` push Quality run for the approved SHA, exactly one job each named `plan`, `static`, `site-browser`, and `registry-install`, each completed with `success` and each with the run ID, attempt, and head SHA of that run.

The gate does not read `preview-full-run1`, `preview-full-review`, or `preview-full`. The handling of the complete Linux run is the one described for v0.1.1 above: it is started on the approved SHA, its raw record is retained, its failures are not changed to success, and each failure is disclosed in the supplemental section of the v0.1.2 GitHub Release. The `main` freeze from the final merge until the Pages deployment also applies.

`registry/releases/v0.1.2/` was generated from the Registry sources of `main` after PR #138. A change to `registry/` source files merged after the archive was generated is not in v0.1.2. `scripts/registry/tests/release-v012.test.mjs` compares the archive with the manifest hashes, and compares the affected items in the notes with the items whose files differ from v0.1.1. `scripts/registry/tests/release-v011.test.mjs` keeps the v0.1.0 and v0.1.1 records and archived bytes fixed.

## v0.1.3 publication condition

v0.1.3 is published with the same Quality condition as v0.1.2, and the site is deployed in the same step. When the manual workflow runs with `release_version=v0.1.3`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same dispatch, repository, `main` ref, approved SHA, manifest, shadcn CLI, Release, and tag checks as v0.1.2, with v0.1.3 as the `latest` and `released` version.
- Preservation of the three earlier versions, with the checks listed for v0.1.2 above for each version.

  | Version | Release ID | Commit |
  | --- | --- | --- |
  | v0.1.0 | 473146679 | `48d9cdaaa0dd567de38aa4855a76e673c882f67d` |
  | v0.1.1 | 481067558 | `71450a721da79e70b43154c321a6428b0f9d9eb3` |
  | v0.1.2 | 493772690 | `825ce4427ea4ca5b928672f6bac0c7926ec516eb` |

- The same four jobs of the same Quality run and attempt as for v0.1.2.

The gate does not read `preview-full-run1`, `preview-full-review`, or `preview-full`. The complete Linux run and the `main` freeze are handled as for v0.1.2, and each failure is disclosed in the supplemental section of the v0.1.3 GitHub Release.

`registry/releases/v0.1.3/` contains the Registry sources of the `main` commit from which it was generated. A change to `registry/` source files merged after that is not in v0.1.3. `scripts/registry/tests/release-v013.test.mjs` compares the archive with the manifest hashes, and compares the affected items in the notes with the items whose files differ from v0.1.2. `scripts/registry/tests/release-v011.test.mjs` and `release-v012.test.mjs` keep the records and archived bytes of v0.1.0, v0.1.1, and v0.1.2 fixed.

## v0.1.4 publication condition

v0.1.4 is published with the same Quality condition as v0.1.3, and the site is deployed in the same step. When the manual workflow runs with `release_version=v0.1.4`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same dispatch, repository, `main` ref, approved SHA, manifest, shadcn CLI, Release, and tag checks as v0.1.3, with v0.1.4 as the `latest` and `released` version.
- Preservation of the four earlier versions, with the checks listed for v0.1.2 above for each version.

  | Version | Release ID | Commit |
  | --- | --- | --- |
  | v0.1.0 | 473146679 | `48d9cdaaa0dd567de38aa4855a76e673c882f67d` |
  | v0.1.1 | 481067558 | `71450a721da79e70b43154c321a6428b0f9d9eb3` |
  | v0.1.2 | 493772690 | `825ce4427ea4ca5b928672f6bac0c7926ec516eb` |
  | v0.1.3 | 495598602 | `bdb3cdbd0049eb18463ef3a3ea85ffc29494975a` |

- The same four jobs of the same Quality run and attempt as for v0.1.2.

The gate does not read `preview-full-run1`, `preview-full-review`, or `preview-full`. The complete Linux run and the `main` freeze are handled as for v0.1.2, and each failure is disclosed in the supplemental section of the v0.1.4 GitHub Release.

`registry/releases/v0.1.4/` contains the Registry sources of the commit from which it was generated. A change to `registry/` source files merged after that is not in v0.1.4. `scripts/registry/tests/release-v014.test.mjs` compares the archive with the manifest hashes, and compares the affected items in the notes with the items whose files differ from v0.1.3. `release-v011.test.mjs`, `release-v012.test.mjs`, and `release-v013.test.mjs` in the same directory keep the records and archived bytes of v0.1.0 to v0.1.3 fixed.

v0.1.4 reaches `main` in two pull requests:

1. The first one contains everything except the release metadata: the sources, the documents, both gates, and the archive. The manifest records v0.1.4 as `candidate`, and `latest` stays v0.1.3. While v0.1.4 is a candidate, `release-v014.test.mjs` builds the archive again from the sources of the checkout and requires the same files, and checks that the site, the changelog, the published files, and both gates do not offer v0.1.4. A site update is not possible in this state. `check-release-http.mjs` checks the released versions and requires HTTP 404 for the files of the candidate.
2. The second one changes only `registry/releases/manifest.json` and `registry/releases/v0.1.4-release-notes.md`. These are the only two paths that `scripts/quality/full-reuse.mjs` treats as release metadata, so its Quality runs can reuse the complete Linux result of the first pull request on `main`. The run of the second commit on `main` reuses it only under these conditions, otherwise all lanes run again:

   - `main`'s own run of the first pull request passed without a failed test. The run of the pull request itself is not enough, and a failure that was reviewed and accepted is not a pass.
   - The runner image is the same, and the result is less than 7 days old.
   - The Preview builds of both commits are identical. For the Preview, Tailwind CSS reads the text files in `preview/` and `registry/`, including the notes and the manifest. A class name in the notes that is used nowhere else therefore changes the Preview build.

   Do not run the Quality run of the first pull request on `main` again after the merge: the reuse does not notice a new attempt that has no result yet. Before the publication, check that its latest attempt is the reused one, completed and successful.

## v0.1.5 publication condition

v0.1.5 is published with the same Quality condition as v0.1.4, and the site is deployed in the same step. When the manual workflow runs with `release_version=v0.1.5`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same dispatch, repository, `main` ref, approved SHA, manifest, shadcn CLI, Release, and tag checks as v0.1.4, with v0.1.5 as the `latest` and `released` version.
- Preservation of the five earlier versions, with the checks listed for v0.1.2 above for each version. The Release IDs and commits of v0.1.0 to v0.1.3 are in the table for v0.1.4. The Release ID of v0.1.4 is 496863675, and its commit is `e2f1ac2a8444e05842c8246bd1fed2e4ad3757f3`.
- The same four jobs of the same Quality run and attempt as for v0.1.2.

The complete Linux run, the `main` freeze, the disclosure of failures, and the two pull requests are handled as for v0.1.4, with these files: `registry/releases/v0.1.5/`, `registry/releases/v0.1.5-release-notes.md`, and `scripts/registry/tests/release-v015.test.mjs`. While v0.1.5 is a candidate, `latest` stays v0.1.4. `release-v014.test.mjs` now keeps the record and archived bytes of v0.1.4 fixed.

## v0.2.0 publication condition

v0.2.0 is published with the same Quality condition as v0.1.5, and the site is deployed in the same step. When the manual workflow runs with `release_version=v0.2.0`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same dispatch, repository, `main` ref, approved SHA, manifest, shadcn CLI, Release, and tag checks as v0.1.5, with v0.2.0 as the `latest` and `released` version.
- Preservation of the six earlier versions, with the checks listed for v0.1.2 above for each version. The Release IDs and commits of v0.1.0 to v0.1.3 are in the table for v0.1.4. The Release ID and commit of v0.1.4 are in the section for v0.1.5. The Release ID of v0.1.5 is 497349740, and its commit is `d4b2204baf16601c15bd75fda65285a0206ec140`.
- The same four jobs of the same Quality run and attempt as for v0.1.2.

The complete Linux run, the `main` freeze, the disclosure of failures, and the two pull requests are handled as for v0.1.4, with these files: `registry/releases/v0.2.0/`, `registry/releases/v0.2.0-release-notes.md`, and `scripts/registry/tests/release-v020.test.mjs`. While v0.2.0 is a candidate, `latest` stays v0.1.5. `release-v015.test.mjs` now keeps the record and archived bytes of v0.1.5 fixed.

## v0.2.1 publication condition

v0.2.1 is published with the same Quality condition as v0.2.0, and the site is deployed in the same step. When the manual workflow runs with `release_version=v0.2.1`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same dispatch, repository, `main` ref, approved SHA, manifest, shadcn CLI, Release, and tag checks as v0.2.0, with v0.2.1 as the `latest` and `released` version.
- Preservation of the seven earlier versions, with the checks listed for v0.1.2 above for each version. The Release IDs and commits of v0.1.0 to v0.1.3 are in the table for v0.1.4. The Release ID and commit of v0.1.4 are in the section for v0.1.5. The Release ID and commit of v0.1.5 are in the section for v0.2.0. The Release ID of v0.2.0 is 497651489, and its commit is `388323b954509d230d79d00c21ff98424a1aade8`.
- The same four jobs of the same Quality run and attempt as for v0.1.2.

The complete Linux run, the `main` freeze, the disclosure of failures, and the two pull requests are handled as for v0.1.4, with these files: `registry/releases/v0.2.1/`, `registry/releases/v0.2.1-release-notes.md`, and `scripts/registry/tests/release-v021.test.mjs`. While v0.2.1 is a candidate, `latest` stays v0.2.0. `release-v020.test.mjs` now keeps the record and archived bytes of v0.2.0 fixed.

## v0.2.2 publication condition

v0.2.2 is published with the same Quality condition as v0.2.1, and the site is deployed in the same step. When the manual workflow runs with `release_version=v0.2.2`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same dispatch, repository, `main` ref, approved SHA, manifest, shadcn CLI, Release, and tag checks as v0.2.1, with v0.2.2 as the `latest` and `released` version.
- Preservation of the eight earlier versions, with the checks listed for v0.1.2 above for each version. The Release IDs and commits of v0.1.0 to v0.1.3 are in the table for v0.1.4. The Release ID and commit of v0.1.4 are in the section for v0.1.5. The Release ID and commit of v0.1.5 are in the section for v0.2.0. The Release ID and commit of v0.2.0 are in the section for v0.2.1. The Release ID of v0.2.1 is 499008217, and its commit is `e869385301ab3a981854129a12750012508796ea`.
- The same four jobs of the same Quality run and attempt as for v0.1.2.

The complete Linux run, the `main` freeze, the disclosure of failures, and the two pull requests are handled as for v0.1.4, with these files: `registry/releases/v0.2.2/`, `registry/releases/v0.2.2-release-notes.md`, and `scripts/registry/tests/release-v022.test.mjs`. While v0.2.2 is a candidate, `latest` stays v0.2.1. `release-v021.test.mjs` now keeps the record and archived bytes of v0.2.1 fixed.

## v0.2.3 publication condition

v0.2.3 is published with the same Quality condition as v0.2.2, and the site is deployed in the same step. When the manual workflow runs with `release_version=v0.2.3`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same dispatch, repository, `main` ref, approved SHA, manifest, shadcn CLI, Release, and tag checks as v0.2.2, with v0.2.3 as the `latest` and `released` version.
- Preservation of the nine earlier versions, with the checks listed for v0.1.2 above for each version. The Release IDs and commits of v0.1.0 to v0.1.3 are in the table for v0.1.4. The Release ID and commit of v0.1.4 are in the section for v0.1.5. The Release ID and commit of v0.1.5 are in the section for v0.2.0. The Release ID and commit of v0.2.0 are in the section for v0.2.1. The Release ID and commit of v0.2.1 are in the section for v0.2.2. The Release ID of v0.2.2 is 499376380, and its commit is `a00016e7ad8b8203fe9c4e08926bf2d0dc673e2b`.
- The same four jobs of the same Quality run and attempt as for v0.1.2.

The complete Linux run, the `main` freeze, the disclosure of failures, and the two pull requests are handled as for v0.1.4, with these files: `registry/releases/v0.2.3/`, `registry/releases/v0.2.3-release-notes.md`, and `scripts/registry/tests/release-v023.test.mjs`. While v0.2.3 is a candidate, `latest` stays v0.2.2. `release-v022.test.mjs` now keeps the record and archived bytes of v0.2.2 fixed.

## v0.2.4 publication condition

v0.2.4 is published with the same Quality condition as v0.2.3, and the site is deployed in the same step. When the manual workflow runs with `release_version=v0.2.4`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same dispatch, repository, `main` ref, approved SHA, manifest, shadcn CLI, Release, and tag checks as v0.2.3, with v0.2.4 as the `latest` and `released` version.
- Preservation of the ten earlier versions, with the checks listed for v0.1.2 above for each version. The Release IDs and commits of v0.1.0 to v0.1.3 are in the table for v0.1.4. The Release ID and commit of v0.1.4 are in the section for v0.1.5. The Release ID and commit of v0.1.5 are in the section for v0.2.0. The Release ID and commit of v0.2.0 are in the section for v0.2.1. The Release ID and commit of v0.2.1 are in the section for v0.2.2. The Release ID and commit of v0.2.2 are in the section for v0.2.3. The Release ID of v0.2.3 is 500134355, and its commit is `f588d5799dc94bd5ada2548277c581f35a59d764`.
- The same four jobs of the same Quality run and attempt as for v0.1.2.

The complete Linux run, the `main` freeze, the disclosure of failures, and the two pull requests are handled as for v0.1.4, with these files: `registry/releases/v0.2.4/`, `registry/releases/v0.2.4-release-notes.md`, and `scripts/registry/tests/release-v024.test.mjs`. While v0.2.4 is a candidate, `latest` stays v0.2.3. `release-v023.test.mjs` now keeps the record and archived bytes of v0.2.3 fixed.

## v0.2.5 publication condition

v0.2.5 is published with the same Quality condition as v0.2.4, and the site is deployed in the same step. When the manual workflow runs with `release_version=v0.2.5`, `scripts/quality/publication-gate.mjs` requires all of the following:

- The same dispatch, repository, `main` ref, approved SHA, manifest, shadcn CLI, Release, and tag checks as v0.2.4, with v0.2.5 as the `latest` and `released` version.
- Preservation of the eleven earlier versions, with the checks listed for v0.1.2 above for each version. The Release IDs and commits of v0.1.0 to v0.1.3 are in the table for v0.1.4. The Release ID and commit of v0.1.4 are in the section for v0.1.5. The Release ID and commit of v0.1.5 are in the section for v0.2.0. The Release ID and commit of v0.2.0 are in the section for v0.2.1. The Release ID and commit of v0.2.1 are in the section for v0.2.2. The Release ID and commit of v0.2.2 are in the section for v0.2.3. The Release ID and commit of v0.2.3 are in the section for v0.2.4. The Release ID of v0.2.4 is 502255233, and its commit is `d2713604f67127946b650a4b70f4839995e3806e`.
- The same four jobs of the same Quality run and attempt as for v0.1.2.

The complete Linux run, the `main` freeze, the disclosure of failures, and the two pull requests are handled as for v0.1.4, with these files: `registry/releases/v0.2.5/`, `registry/releases/v0.2.5-release-notes.md`, and `scripts/registry/tests/release-v025.test.mjs`. While v0.2.5 is a candidate, `latest` stays v0.2.4. `release-v024.test.mjs` now keeps the record and archived bytes of v0.2.4 fixed.

After v0.2.5 is published, the next version needs the v0.2.5 Release ID and commit in `publication-gate.mjs` and `site-update-gate.mjs`, and its own version in the lists of these two files, `site-update-artifact.mjs`, and `pages-manual.yml`.

## After deployment and stopping publication

After the site is live, run `node scripts/quality/check-release-http.mjs published` against the official host using the final local `site/dist` and manifest. It verifies every fixed JSON against the manifest SHA-256, latest copies against the fixed version, pinned internal dependencies, catalog/changelog bytes, JSON MIME, each archived npm tarball's HTTP status, absence of redirects, allowed tarball MIME, SHA-256, SRI and bytes, and actual missing-item HTTP 404. It repeats a request only after HTTP 408, 502, 503 or 504 or a broken connection, at most 3 times (after 2, 5 and 15 seconds), and writes each repeat and the total to the log. The answer to a repeat passes the same checks, and every other failure stops the check at once. The check also fails when more than 3 files need a repeat. The isolated mode does not repeat. Also request the Pages paths that could serve the two earlier Avatar PNGs and record their HTTP status and, for any file response, SHA-256; record separately that old commit and PR URLs can still serve historical bytes. This checks the old-image publication routes without adding a new requirement to request every site URL. Record the exact final SHA, peeled tag commit, Release source/archive and attached-asset scan, actual Pages upload scan, public URLs, and results. Then, in a coordinated browser slot, run `QUALITY_INSTALL_MODE=published QUALITY_RELEASE_VERSION=<the manifest's latest, for example v0.1.5> QUALITY_INSTALL_OUT=<new-empty-evidence-directory> npm run quality:install-candidate`. Without `QUALITY_RELEASE_VERSION`, the check uses v0.1.0 and stops when the manifest's `latest` is another version. It reads the four install steps from the public Get Started pages (Japanese and English, which must list the same steps) and runs steps 1 to 4 as shown in a new project. Step 1 copies the upstream shadcn template of that time; `versions.json` records the upstream `HEAD` commit from `git ls-remote` before and after step 1, with the times (`template`). The `https://ui.shadcn.com` responses and npm's resolution are those of that time; the pinned set of the candidate check (`scripts/quality/shadcn-pin/`) is not used, and `versions.json` records the installed `shadcn`, `vite`, `tailwindcss`, `react`, and `typescript` of each project (`projects`). The HTTP check and the two page requests of this command repeat temporary failures with the same limits as `check-release-http.mjs`; the requests of the shadcn CLI and npm are not repeated by it. It then runs steps 2 to 4 in an existing Vite project and in an existing Next.js project without `src/`, and keeps the normal TypeScript builds, Next SSR/hydration, representative controls, Flow computed tokens, and byte-identical notice checks. The new project and the Vite project register the public latest `/r/{name}.json`; the Next.js project registers `/r/<QUALITY_RELEASE_VERSION>/{name}.json`; all use the manifest's reviewed shadcn 4.23.1. Record the command, exact HEAD, HTTP results, CLI/version output, logs, and screenshots. Never treat the local isolated HTTP result as this live-host result. The namespace and CLI behavior follow the [official shadcn documentation](https://ui.shadcn.com/docs/registry/namespace) and [CLI reference](https://ui.shadcn.com/docs/cli).

Before dispatch, stop by leaving the manual workflow unstarted. While queued or running, the coordinator can cancel the run or reject the protected environment deployment ([cancel workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/cancel-a-workflow-run), [review deployments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/review-deployments)). After a first deployment, there is no earlier approved version to roll back to; the coordinator can [unpublish the Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/unpublishing-a-github-pages-site), which removes the current deployment without deleting repository settings. A later version rollback must retain every released fixed archive and change only the approved `latest` selection in a newly verified complete artifact.
