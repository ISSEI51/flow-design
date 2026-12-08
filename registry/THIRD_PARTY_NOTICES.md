# Third-party notices for copied Registry source

## shadcn/ui

Some Registry component files include code adapted from shadcn/ui. Until file-by-file provenance is confirmed, include this notice whenever distributing files under `registry/components/ui/`, `registry/lib/utils.ts`, or `registry/hooks/use-mobile.ts`. This conservative distribution rule does not assert that every file in that scope originated from shadcn/ui. The original source is available at https://github.com/shadcn-ui/ui and is licensed under the MIT License. Retain this notice and the following license text when distributing substantial portions of adapted files.

MIT License

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

Other dependencies remain under their own licenses in the receiving project's package installation. In particular, `lucide-react` is ISC, `class-variance-authority` is Apache-2.0, and `@base-ui/react`, `@tanstack/react-table`, and `recharts` are MIT. This file does not replace notices shipped with those packages.

## @base-ui/react (modified)

Registry items install `@base-ui/react` from `base-ui-react-1.9.0-flow.6036.1.tgz`, published with each Registry version next to its item JSON. This is the npm package `@base-ui/react` 1.9.0 with one modification: the upstream change https://github.com/mui/base-ui/pull/6036 (commit `bd3f1494d0e5f66a4775c166eb3c2cf016a77556`) is applied to `floating-ui-react/components/FloatingFocusManager.js` and `floating-ui-react/components/FloatingFocusManager.mjs`. All other files, including the MIT `LICENSE` (Copyright (c) 2019 Material-UI SAS), are unchanged and remain in the package.
