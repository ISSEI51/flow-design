# Web 実装への適用

設計をコードにする依頼で読む。レビューのみならコードを変えない。安全、権限、検証条件と、固定版の資料が必須とする内容を **MUST**、通常の設計判断を **SHOULD**、状況依存の選択を **MAY** とする。適用先の既存スタックと業務要件を先に調べる。

## 実装前に確かめること

1. **MUST** 目的、利用者、達成条件、扱うデータと操作、製品の認証・認可、画面の状態、既存 UI とブランドを把握する。不明な業務方針は作らず、必要な部分だけ確認を求める。
2. **SHOULD** 目的 → ユーザー → 構造 → 順序 → 操作 → 見た目 → 実装 → 確認で進める。Page をそのまま採用する前に、情報の順序と業務モデルが一致するか確認する。小さな操作は Component から選んでよい。選定は [registry.md](registry.md)。
3. **MUST** 実装範囲、変更可能なファイル、製品の API 契約を確かめる。バックエンド、認証、DB、業務方針、公開 Registry を独断で変更しない。既存の画面やテーマを導入作業のために無断で置き換えない。

## コードと接続

- **SHOULD** TypeScript と React の既存構成に合わせる。Flow Design の基準は Tailwind CSS v4、shadcn/ui、Base UI、Lucide、CSS Variables。[Web 技術スタック](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/stack.md)と[トークン](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/tokens.md)を参照する。既存の別スタックを変更する必要は要件ごとに判断する。
- **MUST** コピーした Page の型付き props、イベント、コールバックを製品の実データと実 API に接続する。`preview/` の模擬バックエンドや架空の fixture を本番の処理として持ち込まない。Registry の Page は特定の router、API、認証処理を含まない。[Pages の責務](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/pages/overview.md)を参照する。実 API が存在しない場合、表示例と未接続の操作を最終報告とコードで明示し、保存・送信・取り込みの成功を装わない。画面上の通知や「デモ」の表記は、依頼がその画面をデモとして利用者に見せると述べる場合にだけ置く。
- **MUST** 認可はサーバー側の契約で確認し、画面でも操作可能性と非公開データの表示を一致させる。ログイン中の利用者、組織、権限が変わったら古い結果を使い回さない。認可を再確認できない間は保護情報の表示と更新を止める。[Permission States](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/patterns/permission-states.md)を参照する。
- **MUST** 非同期操作で読み込み、空、検索結果なし、取得失敗、保存失敗、結果不明、部分成功を区別する。結果不明の更新を新しい操作として無条件に再送しない。操作 ID や状態照会は製品 API の契約に合わせる。古いリクエストの応答で新しい対象・条件・画面を上書きしない。[System States](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/patterns/system-states.md)と[Data States](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/patterns/data-states.md)を参照する。
- **MUST** キーボード操作、アクセシブルな名前、エラーと説明の関連付け、開閉後と移動後のフォーカスを確認する。処理中や権限変更でフォーカスを失わせない。色だけで状態を伝えず、`prefers-reduced-motion` を尊重する。[Button](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/components/button.md)と[App Shell](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/patterns/app-shell.md)など、使う項目の資料に従う。
- **SHOULD** 既存の `components.json`、import alias、CSS 変数、Lucide の規則、Base UI と Radix UI の併存を確認する。新規 CSS の既定値はブランドを上書きしうる。明暗両テーマで背景、文字、操作、フォーカス、コントラストを確かめる。Flow Design の `theme.css` の import と製品の上書き順序を明示する。
- **MAY** 要件に合う場合だけ Recharts、TanStack Table、Motion を使う。単純な表示に複雑な依存を追加しない。

## 確認と報告

**MUST** 変更した画面に関係する型検査、ビルド、操作検査を実行し、実行できない検査は未確認と記録する。導入した Registry 項目名と固定版、資料、追加ファイル・依存、製品 API との接続、上書きの有無を報告する。画面の主要操作に対して、成功、失敗、結果不明、権限変更、キーボードとフォーカス、狭い画面、明暗テーマを対象にする。テストの失敗は原因を調べ、期待値の緩和や skip/retry 追加で合格にしない。[共通の検品規約](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/pages/reference-contract.md#全件の検品)に従う。
