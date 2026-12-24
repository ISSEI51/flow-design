# Registry の選定と導入

画面構成や部品を選ぶ依頼で読む。思想だけ、またはレビューだけの依頼では、必要になった場合に限って読む。選定は **Page → Pattern → Component → 独自実装** の順に候補を調べる。単一の小さな操作や入力欄なら Component から始める。既存製品では最初に導入済みのコードと既存の UI を調べ、必要なものだけ追加する。

## 固定 catalog を使った検索

- 候補検索には固定 catalog `<registry>/catalog.json`（[SKILL.md の Registry pin](../SKILL.md#registry-pin)）の `items` の `name`、`layer`、`title`、`summary`、`aliases`、`document` を使う。`auxiliary: true` は補助依存であり、直接の画面候補ではない。
- 用途、使わない場面、代替、状態、操作、アクセシビリティは、`document` が示す資料の記載で判断する。Component は [`docs/web/components/`](https://github.com/ISSEI51/flow-design/tree/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/components)、Pattern は [`docs/web/patterns/`](https://github.com/ISSEI51/flow-design/tree/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/patterns)、Page は [`docs/web/pages/`](https://github.com/ISSEI51/flow-design/tree/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/pages)。Page 資料を通常の Button 選定のためには読まない。
- ファイル配置、npm 依存、Registry 依存は同じ catalog と、選んだ項目の `<registry>/{name}.json` で確かめる。ハッシュは Registry pin の release manifest に記録された値と比べる。ローカルに固定ソースと同じ SHA の repo があれば、先にその資料を読む。別 repo でネットが使えないときは、この節の通常の選定を行い、取得できなかった詳細と導入未実施を明記する。
- `catalog.json` の `install` が `null` でも、固定版の配信可否は公開 URL と manifest で確かめる。`status` や概要だけから導入成功を推定しない。固定項目の取得 URL は `<registry>/{name}.json`。最新版 alias `/r/{name}.json` を固定版の根拠に使わない。

## よく使う判断

| 要求 | 最初に調べる候補 | 判断と代替 |
| --- | --- | --- |
| 処理の実行 | Component `button` | 保存・送信などに使う。ページ移動は `<a>`。処理中は `loading` と結果を示す。 |
| 一件の登録・編集 | Page `record-create` / `record-edit`、Pattern `create-and-edit` | 顧客の参照画面なら Page。別の業務対象なら Pattern と既存フォームを確認する。 |
| 検索付き一覧と詳細 | Page `data-list` / `record-detail`、Pattern `list-and-detail` / `search-and-filter` | 顧客以外や既存一覧には Pattern を適用する。単純な静的な表は `table`。 |
| CSV 取り込み | Page `import`、Pattern `import-and-export` | Page は顧客の 5 手順。別のデータや短い処理なら Pattern と `file-upload` を検討する。実際の検証・ジョブ・再処理は製品側の API が必要。 |
| ダッシュボード | Page `operational-dashboard` / `strategic-dashboard`、Pattern `dashboard-layout` / `metric-overview` | 業務処理の優先順位と経営判断を区別する。単一指標や小さなグラフには Pattern / `chart`。指標定義は製品の業務要件に従う。 |
| 権限・セッション・障害 | Pattern `permission-states` / `authentication` / `system-states` | UI の状態表現に使う。認可・認証の判定と再確認は製品側で行う。 |

各候補の **使わない場面と代替** は対応する `document` の Usage / Anti-patterns まで確認する。名前が似ているだけで選ばない。適した候補がなければ独自実装とその理由を記録する。未公開の将来 Page を現行の導入対象に含めない。

## 固定版の導入判断

1. 製品の `components.json`、React/TypeScript、Tailwind CSS v4、既存コンポーネント、import alias、テーマ、テストを調べる。Flow Design の配布先は `src/flow-design/`。既存の `src/components/ui/` や `src/lib/` を自動で置換しない。[配布仕様](https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/docs/web/registry-gallery/distribution.md)を参照する。
2. 固定 JSON と manifest の SHA-256 を比較し、対象の `registryDependencies`、`dependencies`、`files[].target` を確認する。依存は CLI が解決するが、追加ファイルと npm パッケージを導入前に確認する。特に Base UI の固定 tarball と第三者通知を含む項目がある。
3. `components.json` が有効な製品で、まず `add <項目> --dry-run` で追加と変更のファイルを確かめ、既存ファイルとの差分は `--diff <計画されたファイルのパス>` で確かめる。`@flow-design` の登録がない場合や、登録の URL が `<registry>/{name}.json` と違う場合（版のない最新版の URL を含む）は、登録を変えずに固定項目の URL で追加し、登録すべき URL を最終報告に書く。dry run が既存ファイルを `overwrite` と表示したら、別の版のファイルか、製品が変更したファイルである。`add` を実行せずに `--diff` で差分を読み、ファイルと差分を示して、ユーザーに選択を求める。(a) 別の版の場合: 導入済みの項目を固定版にそろえてから追加する。導入済みの版のほうが新しい場合は、古い版に戻ることを伝える（手順 5）。(b) 製品が変更した場合: そのファイルを残し、ほかのファイルだけを追加する（手順 4）。答えを得られない場合は、(a) と (b) のどちらも自分で選ばない。その項目を追加せず、該当するファイルと (a)、(b) を最終報告に書き、追加が不要な作業だけを続ける。衝突する `registries`、配布先、CSS 変数、npm 依存があれば差分を検討してから導入する。
4. 依頼された画面に必要な項目だけを `add` する。`--overwrite` を付けず、変更済みの配布ファイルを自動上書きしない。手順 3 の (b) では `yes n | npx shadcn@4.23.1 add <項目>` を使い、上書きの質問にすべて no と答える。質問に答えずに実行すると、npm 依存と一部のファイルだけを追加し、exit 0 で終わる。追加した後に、dry run が示したファイルがそろっていることと型検査を確かめる。`foundation/theme.css` は自動で製品の CSS に import されない。ブランドの変数と dark theme を確認し、製品が意図して import と上書きを決める。
5. 更新時は製品に記録した導入版と固定版の変更履歴を調べ、`add <項目> --dry-run --diff <計画されたファイルのパス>` で製品側の修正を確認する。必要な差分だけ取り込み、型検査、ビルド、操作、フォーカス、ブランド色を検証する。shadcn CLI は導入済み項目の版を追跡しない。

公開 Registry の manifest は CLI `4.23.1` を検証済み版として記録する。CLI の `--dry-run`、`--diff`、namespace は [公式 CLI](https://ui.shadcn.com/docs/cli) と [公式 namespace](https://ui.shadcn.com/docs/registry/namespace) に従う。MCP、API、独自 CLI は必須ではない。
