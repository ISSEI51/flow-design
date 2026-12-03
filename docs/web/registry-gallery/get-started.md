# Get Started

Flow Design は、Foundation、Components、Patterns、Pages の順に必要な範囲を選んで導入する。画面をそのまま製品に接続する場合も、認証、認可、データ取得、変更 API、ルーターは製品が用意する。

## 導入前に確認すること

1. [Technology Stack](../stack.md) で React、Tailwind CSS、Base UI の前提を確認する。
2. [Design Tokens](../tokens.md) で Foundation とブランド色、ダークモードの扱いを確認する。
3. [Components](../components/README.md)、[Patterns](../patterns/integration-review.md)、[Pages](../pages/overview.md) から必要な実装を選ぶ。
4. 対象アイテムの Docs で利用判断、公開 API、依存関係を確認する。
5. Registry の生成と CLI 導入の検品を終えたアイテムだけ、表示される導入コマンドを使う。未検品のアイテムには導入コマンドを表示しない。

## 現時点で実行できる確認

```sh
git clone https://github.com/ISSEI51/flow-design.git
cd flow-design
npm ci
npm run typecheck
npm run preview:build
npm run preview:dev
```

`preview:dev` はローカルの既存プレビューを起動する。Registry 配信の公開 URL や名前空間を設定する手順は、Registry 担当の CLI 検品が完了した後、検品済みカタログから表示する。この手順は製品への導入を意味しない。

## 製品への接続

Component は製品のフォームや画面の状態を props で受け取る。Pattern は操作の順序、保留、失敗、権限などを製品の API に接続する。Page は型付きのデータ、コールバック、状態を受け取り、模擬のバックエンドを含まない。具体的な境界は [Pages の共通契約](../pages/reference-contract.md) を参照する。

## 検品

導入先では、型検査、操作、キーボード、レスポンシブ、ライト・ダーク、権限、失敗の表示を確認する。Registry の CLI 導入、固定バージョン、既存 shadcn/ui との共存、Next.js App Router は公開前の独立した検品対象であり、この手順の実行だけで保証しない。
