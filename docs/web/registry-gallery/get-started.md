# Get Started

Flow Design は、Foundation、Components、Patterns、Pages の順に必要な範囲を選んで導入する。画面をそのまま製品に接続する場合も、認証、認可、データ取得、変更 API、ルーターは製品が用意する。

## 導入前に確認すること

1. [Technology Stack](../stack.md) で React、Tailwind CSS、Base UI の前提を確認する。
2. [Design Tokens](../tokens.md) で Foundation とブランド色、ダークモードの扱いを確認する。
3. [Components](../components/README.md)、[Patterns](../patterns/integration-review.md)、[Pages](../pages/overview.md) から必要な実装を選ぶ。
4. 対象アイテムの Docs で利用判断、公開 API、依存関係を確認する。
5. Registry の生成と CLI 導入の検品を終えたアイテムだけ、表示される導入コマンドを使う。未検品のアイテムには導入コマンドを表示しない。

## 導入

公式サイトの Get Started と同じ手順。shadcn CLI のバージョンは `registry/releases/manifest.json` の `cli` と同じにする。

1. React と Tailwind CSS v4 のプロジェクトを shadcn で作る。`components.json` がある既存のプロジェクトでは不要。

   ```sh
   npx shadcn@4.23.1 init -t vite -b base -p nova -n my-app --no-monorepo
   cd my-app
   ```

2. Flow Design の Registry を登録する。

   ```sh
   npx shadcn@4.23.1 registry add "@flow-design=https://issei51.github.io/flow-design/r/{name}.json"
   ```

3. アイテムを追加する。各アイテムのコマンドは Docs の「導入」にある。

   ```sh
   npx shadcn@4.23.1 add @flow-design/button
   ```

4. グローバル CSS で Foundation を読み込む。新しいプロジェクトでは `src/index.css` を次の内容にする。既存のプロジェクトでは、shadcn が生成した `:root` と `@theme inline` を削除し、`theme.css` をグローバル CSS からの相対パスで `@import` する（Next.js の `app/globals.css` からは `../flow-design/foundation/theme.css`）。Foundation はライトテーマの値だけなので、`.dark` は残す（[Distribution](distribution.md#consumer-compatibility-and-updates)）。

   ```css
   @import "tailwindcss";
   @import "tw-animate-css";
   @import "shadcn/tailwind.css";
   @import "./flow-design/foundation/theme.css";
   ```

## 製品への接続

Component は製品のフォームや画面の状態を props で受け取る。Pattern は操作の順序、保留、失敗、権限などを製品の API に接続する。Page は型付きのデータ、コールバック、状態を受け取り、模擬のバックエンドを含まない。具体的な境界は [Pages の共通契約](../pages/reference-contract.md) を参照する。

## 検品

導入先では、型検査、操作、キーボード、レスポンシブ、ライト・ダーク、権限、失敗の表示を確認する。この 4 手順は、2026-12-14 に shadcn CLI 4.23.1 と公開 URL で、空のディレクトリから `npm run build` まで確認した。CI の `registry-install`（`scripts/quality/install-candidate.mjs`）は、`npm create vite@9.4.0` で作ったプロジェクトに `components.json` を直接編集して導入を検査し、手順 1 と手順 2 のコマンドそのものは実行しない。固定バージョンの URL、既存 shadcn/ui との共存、Next.js App Router はこの手順とは別の検品対象であり、この手順の実行だけで保証しない。
