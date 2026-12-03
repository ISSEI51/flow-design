# License and provenance audit (2026-12-03)

Status: incomplete for public licensing. Flow Design intends MIT licensing, including commercial use, modification, and redistribution, with no product-screen credit requirement. The MIT text requires retaining the copyright notice and license text in copies or substantial portions ([OSI MIT text](https://opensource.org/license/mit)). The repository has no root `LICENSE` and no verified statement identifying the Flow Design copyright holder. Do not infer the holder from Git authorship or the GitHub account name. The rights holder must confirm the exact notice and authority to license the repository before a root MIT file is added or the project is described as MIT-licensed.

## Checked dependencies

The npm package inventory comes from installed package metadata at the lockfile versions. `npm run quality:licenses` records every installed package's declared license; `npm audit` checks known advisories. The macOS installation contained 322 packages with a license declaration; 59 lockfile entries marked optional were not installed on this platform, so Linux must be checked separately. The installed declarations were MIT 262, ISC 26, Apache-2.0 12, BSD-3-Clause 7, BSD-2-Clause 4, BlueOak-1.0.0 4, 0BSD 2, MPL-2.0 2, CC-BY-4.0 1, MIT OR CC0-1.0 1, and MIT AND ISC AND BSD-3-Clause 1. The last categories include build tooling (`lightningcss`, `caniuse-lite`) and `victory-vendor`; review their notices in any redistributed bundle. After the lockfile update, `npm audit --audit-level=high` reports 0 vulnerabilities. These declarations do not establish copyright clearance for copied source or media.

| Package or source | Declared license / evidence | Distribution treatment |
| --- | --- | --- |
| [shadcn/ui](https://github.com/shadcn-ui/ui/blob/main/LICENSE.md) | MIT; upstream notice `Copyright (c) 2023 shadcn` | Adapted Registry source must retain the complete notice in [THIRD_PARTY_NOTICES.md](../../../registry/THIRD_PARTY_NOTICES.md). File-by-file provenance is still being checked. |
| `@base-ui/react` | MIT ([package metadata](https://github.com/mui/base-ui/blob/master/packages/react/package.json)) | Runtime npm package retains its own license. |
| `lucide-react` | ISC ([upstream package](https://github.com/lucide-icons/lucide/blob/main/packages/lucide-react/package.json)) | Runtime npm package retains its own license; icon components are not copied into Registry source. |
| `recharts` | MIT ([upstream repository](https://github.com/recharts/recharts)) | Runtime npm package retains its own license. |
| `@tanstack/react-table` | MIT, installed package metadata | Runtime npm package retains its own license. |
| `class-variance-authority` | Apache-2.0, installed package metadata | Runtime npm package retains its own license and notice requirements. |
| All direct dependencies | 18 MIT, 3 Apache-2.0, 1 ISC in the current direct inventory; see `quality:licenses` for exact versions | Do not replace their licenses with Flow Design's intended MIT license. |

The conservative notice scope is `registry/components/ui/` (41 files), `registry/lib/utils.ts`, and `registry/hooks/use-mobile.ts`. This means the notice should accompany an installation containing a file from that scope. It does **not** assert that every file in the scope is adapted from shadcn/ui. Confirm each file against its source history before final publication; retain any additional upstream notices discovered.

## Media, fonts, diagrams, and brand

The repository contains `preview/public/avatars/portrait.png` and `preview/public/avatars/landscape.png`. No source or redistribution license for either image was found in the checked repository documentation. They are not in the current `site/dist` build; keep them out of the published artifact until provenance and permission are recorded or replace them with cleared assets. The current site CSS uses system fonts and has no bundled font file. Lucide icons come from its npm package. The draw.io diagrams and generated SVGs are repository assets, but their individual authorship and rights are not proven by the files themselves; confirm them with the rights holder before applying the root license.

The intended MIT code permission does not make a modified project an official Flow Design product. Publication text should distinguish code redistribution from official brand identification. No trademark registration is asserted here, and this audit does not add conditions to the MIT permission. The rights holder must approve final brand language.

## Publication blockers and checks

1. Confirm the Flow Design copyright holder and authority to apply MIT; add the root license with the approved exact notice.
2. Complete file-level provenance for copied UI source and deliver the canonical third-party notice through every applicable Registry item. Verify actual CLI output contains the notice file and text.
3. Clear or exclude the two avatar images and confirm rights for diagrams, generated SVG, new Gallery images, icons, fonts, and any later third-party material.
4. Re-run `quality:licenses` and `npm audit`, review transitive licenses in the lockfile and package distributions, and record exact versions at the final release head.
