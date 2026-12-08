# Demo avatar image fixtures

`public/avatars/landscape.png` (320×200) and `portrait.png` (200×320) are original geometric test fixtures created for this repository. They use fixed colors, rectangles, and two letters drawn from pixel matrices declared in `scripts/generate-demo-avatars.mjs`. The generator reads no images, fonts, or other external assets.

Regenerate with Node.js 26.14.0 from the repository root:

```sh
node preview/scripts/generate-demo-avatars.mjs
node preview/scripts/generate-demo-avatars.mjs --check
```

The existing Preview uses these paths for successful image loading, a missing URL for fallback, and fixed layout while loading. The public site build uses initials instead and does not copy or request these images. The filenames, paths, RGB PNG format, and dimensions stay the same.

The earlier files had SHA-256 `15abca6e2ab18abf426912b32b647525b6325d8813e76edc70797f20c2955e46` (`landscape.png`) and `359cf01c26c793c5edca5edcae5dc3df6d1371fb87de3ced7216ad320b5eef4c` (`portrait.png`). Those bytes have no documented provenance and must not be used in a release archive.

The new fixtures incorporate no third-party material or license. The root `LICENSE` and the scoped [avatar fixture notice](AVATAR_LICENSE.md) record the MIT terms for the generator and the new images (Copyright (c) 2026 ISSEI KUNIMASA).
