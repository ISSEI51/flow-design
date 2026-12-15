# Import

CSV のファイルから、顧客をまとめて登録する。ファイルの選択 → 項目の対応付け → データの検証 → 内容の確認（ここで取り込む）→ 処理の結果。

- 状態は **Pages v0.1 確定**。初期実装は 2026-11-29。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- 実装：[`registry/pages/workflows/import.tsx`](../../../registry/pages/workflows/import.tsx)（`ImportPage`） ・ route：`workflow.import`（`jobId`） ・ プレビュー：`#/pages-import` ・ グループ：[Workflows](workflows.md)

## 目的と利用者

- 目的：多くの顧客を 1 件ずつ入力せずに登録する。取り込む前に、何が登録され、何が登録されないかを件数と行番号で確かめ、登録済みの顧客を意図せず変えない。
- 利用者：顧客を取り込む権限（`imports.run` と `customers.create`。上書きには `customers.edit`）を持つ利用者。顧客の一覧の Page Header の「CSV から取り込む」から開く（Data List の担当が置く入口）。処理の完了の通知からは、`jobId` で結果を開く。
- 取り込むのは顧客だけである。契約は登録しない（MRR は変わらない）。

## 目的を達成するまでの流れ

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-workflows-import-dark.svg">
  <img alt="取り込みの手順の図。1 ファイル（選ぶと読み込む。行番号を保つ）、2 対応付け（列は位置の key。曖昧な列は選ばせる）、3 検証（全行をサーバーで。行番号、項目、直し方）、4 確認（件数と除く行。検証した行だけを送る）、5 結果（実際の進捗、照合した件数）。取り込みは内容の確認で始め、始めた後は前の手順へ移れない。ファイルを替えたら前のファイルの対応付けと検証を使わず、対応付けを変えたら検証をやり直し、遅れて届いた古い応答は使わない。ジョブは模擬の時計で数行ずつ処理し、待機中・処理中から、キャンセルを要求しました（停止の確認ではない）、キャンセルしました（処理済みの行は残る）へ進む。終わった後の結果は reconcileImportResult で送った行と照合し、成功（顧客の一覧へ。契約は変わらない）、一部失敗・失敗（再試行できる行だけを再処理。すべて正常な場合だけの方式と方式がわからないジョブは、すべての失敗が再試行できる時だけ。失敗した行を保存できる）、結果が不明（行の結果、件数が欠けた。再処理せず状態を確認）、応答の矛盾だけ（件数で判定し、成功の形にしない。矛盾を一覧で示す）に分かれる。下の文に、登録するのは顧客だけで MRR は変わらず、終わったら始めた利用者に処理の完了の通知を作り、通知からは jobId でこの結果を開く、とある。" src="../../diagrams/pages-workflows-import-light.svg">
</picture>

1. ファイルの選択：File Upload のドロップゾーン。形式、サイズ、行数の上限を示す。選ぶとすぐに読み込み、「N行を読み込みました」と示す（登録はしない）。テンプレートと、見本のファイル（模擬のデータ）を用意する。
2. 項目の対応付け：列ごとに、見出し、位置（「N 列目」）、値の例（先頭の 3 行）、登録先。見出しが名前か別名と一致する列は自動で対応付ける。同じ見出しの列（見本の「メモ」が 2 つ）は曖昧として、利用者が選ぶまで次へ進めない。
3. データの検証：手順に入ると、すべての行をサーバーで検証する。登録できる、確認が必要（登録済みの顧客と同じ会社名）、エラーの件数。行番号（元のファイルの行）、項目、原因、直し方。エラーがあれば、最初にエラーで絞り込む。重複の扱い（既定は「登録しない」）と、エラーの行がある場合の方式（既定は「正常な行だけ」）を選ぶ。
4. 内容の確認：新規に登録、登録しない（重複）か更新、取り込まない（エラー）、処理の対象の件数。実行のボタンに件数と除く行を書く（「5件を取り込む（エラーの 3件と重複の 1件を除く）」）。
5. 処理の結果：処理中は、処理した行 / 対象の行と Progress、「取り込みをキャンセル」。終わったら、照合した件数と、取り込めなかった行（原因。再処理の操作を置ける場合は、再処理できるか）。顧客の一覧へ、または別のファイルを取り込む。

## 使用条件

- 多くの記録を、ファイルからまとめて登録する業務がある場合。1 件ずつの登録は Record Create を使う。
- 行どうしが独立した記録（顧客）は「正常な行だけ」、行どうしが関係する記録は「すべて正常な場合だけ」を既定にする。
- 取り込みが長く続き、画面を離れても処理を続けられる場合（サーバーのジョブ）。結果は、処理の完了の通知から開ける。

## バリエーション

| 入口 | 表示 |
| --- | --- |
| 一覧の Page Header から（`jobId` なし） | 5 つの手順。始めた後は、結果の手順（この画面で送った行と照合する） |
| 通知、処理の状況から（`jobId` あり） | 結果だけ（件数で照合する。元のファイルと対応付けは、この画面にない） |
| 失敗した行の再処理の後 | 再処理のジョブの結果と、前の処理の結果の要約（「最初の取り込み：新規登録 4件、スキップ 1件、失敗 1件」） |

## 構成

| 部分 | 部品 | 仕様 |
| --- | --- | --- |
| ページ | `PageLayout width="standard"`（960px）、`PageHeader` | 見出し「顧客の取り込み」 |
| 手順 | `useStepFlow`、`Stepper`（`currentLabel="hidden"`、「取り込みの手順」） | 始めた後は、Stepper から前の手順へ移れない（`onSelect` を渡さない） |
| ファイル | `FileUploadDropzone`、`FileUploadItem` | 読み込み中、読み込んだ行数、読み込めなかった理由 |
| 対応付け | `createImportColumns`、`useColumnMapping`、`ColumnMappingList` | 対応付けの状態のキー（`mapping.key`）と、検証の結果を組で持つ |
| 検証の結果 | `ImportValidationSummary`、`ImportIssueTable`（`TableScrollArea` で囲む） | 先頭の 20 件と全体の件数。エラーと要確認の行は CSV で保存できる |
| 方式 | Radio Group | 重複の扱い（登録しない、登録済みの顧客を更新する）、エラーの行がある場合（正常な行だけ、すべて正常な場合だけ） |
| 確認 | `dl` | 件数と方式 |
| 処理中 | `JobStatusList`、`JobStatusItem`（`displayJobState`） | 実際の進捗（処理した行）。キャンセルの要求の後は「キャンセルを要求しました」 |
| 結果 | `reconcileImportResult`、`ImportResultSummary`、Table（取り込めなかった行） | 照合の結果で判定する。失敗した行は CSV で保存できる |

## Registry の API

```tsx
<ImportPage
  copy={{ title: "顧客の取り込み", recordName: "顧客", dropTitle: "CSV ファイルをドロップ", duplicateLegend: "登録済みの顧客と会社名が同じ行", fileNote: "Excel で直接開くと…" }}
  access={{ status: "granted", restriction: null, overwriteRestriction: null, verified: true }}
  jobId={params.jobId ?? null}                // 表示するジョブ（URL の条件）
  job={jobLoad}                               // loading | ready（ImportJob）| not-found | error
  fields={importFields}                       // Registry の ImportField（id、label、required、aliases）
  accept=".csv,text/csv" maxBytes={1024 * 1024} fileDescription="CSV（UTF-8、BOM 付きも可）、1 MB まで…"
  sample={{ label: "見本のファイル（模擬のデータ）を使う", create: () => new File([csv], "sample.csv") }}
  readFile={(file, signal) => parse(file)}    // { headers, rows: [{ row, cells }] }。row は元のファイルの行番号
  validate={(rows, signal) => api.validate(rows)}   // 行ごとの state と issues（field、level、message、fix）
  onStart={(input) => api.start(input)}       // started（jobId）| rejected。例外は結果が不明
  onRetryFailed={(jobId) => api.retry(jobId)} // 同じ
  onCheckStart={() => api.status(operationId)}// started（jobId か null）| not-started | rejected
  onStarted={(jobId) => setJobParam(jobId)}
  onCancelJob={(jobId) => api.cancel(jobId)}  // requested | rejected。応答は要求の受け付け
  onCheckStatus={(jobId) => api.recheck(jobId)}   // まだ確かめられない行（unknownRows）
  onDownload={({ name, text }) => save(name, text)}
  now={() => clockNow()}
  onCancel={() => back()} onStartOver={() => openImport()} onOpenList={() => openList()}
/>
```

| 型 | 内容 |
| --- | --- |
| `ImportSource` | `headers` と `rows`（`row`：元のファイルの行番号、`cells`） |
| `ImportRowCheck` | `row`、`state`（`valid`、`review`、`error`）、`issues` |
| `ImportStartInput` | 送る行（検証でエラーではなかった行。対応付けの後の値）、`duplicates`（`skip`、`overwrite`）、`mode`（`partial`、`atomic`）、`fileName` |
| `ImportJob` | `id`、`name`、`state`（Registry の `JobState`）、`progress`、`total`、`done`、`counts`（サーバーが返した件数のまま。欠けた件数を 0 にしない）、`rows`（行ごとの結果。返さない API では null）、`retryableRows` |
| `ImportCopy` | `title`、`recordName`、`dropTitle`、`duplicateLegend`、`fileNote`。既定は汎用の文 |
| `ImportAccess` の `granted` | `restriction`（開始、再処理、キャンセルを止める理由。確認の手順と結果の手順に示す）、`overwriteRestriction`（上書きを選べない理由）、`verified`（false の間は、ジョブの結果と前の結果の要約を表示しない）、`onRetry`（再確認に失敗した場合の「権限を確かめ直す」） |
| `ImportJob.rows[].retryable` | サーバーが再試行できるとした行だけ true。省略は、再試行できない |
| `ImportJob.mode` | 取り込みの方式（サーバーが返した値。プレビューは `imports.get` の `mode`）。`partial` と示されたジョブだけ、一部の行を再処理できる。`atomic` と、方式がわからないジョブ（省略）は、すべての失敗が再試行できる場合だけ再処理できる（制約の強い側）。手順の中の結果は、省略された場合は開始のときに選んだ方式を使う |
| `ImportFileError` | `readFile` と `validate` が、利用者に示す理由を伝える例外。それ以外の例外は、決まった文を示す |

- `ImportAccess` の `granted` の `restriction` と `verified`：認可の再確認の間は、`verified` を false にし、`restriction` に理由を渡す（プレビューの接続）。結果の手順は、結果を隠し、確認中は Skeleton と読み上げ用の「権限を確認しています」、`onRetry` がある場合（再確認の失敗）は「権限を確認できませんでした」と「権限を確かめ直す」を示す。`verified` が false で `restriction` を渡さない場合も、Page は「権限を確認しています…」を理由として、開始、再処理、キャンセルを止める。認可を確かめた後も残る制限（再処理やキャンセルの権限がないなど）は、`verified` を true にして `restriction` を渡す。結果を表示したまま、再処理とキャンセルの操作を置かず、処理の結果の先頭（再処理の後は、前の結果の要約の後）に `restriction` の文を示す。
- `readFile` は、ファイルを選んだ後に Page の effect が呼ぶ。別のファイルを選んだ場合、ファイルを外した場合、Page がアンマウントされた場合は、`signal` を中断する（読み込みが終わった後も中断する）。読み込み中に中断した場合、その結果は使わない。読み込みが終わっただけでは中断しない。React が effect の cleanup と setup を再び実行した場合、読み込み中なら、`signal` を中断した後、同じファイルでもう一度 `readFile` を呼ぶ（読み込み中のまま残さない）。
- Page は、表示するジョブ（`jobId`）と異なる ID のジョブを受け取った場合、読み込み中として扱う（前のジョブの結果を、次のジョブの結果として示さない）。
- Page は、この画面で始めたジョブ（送った行がわかる）の結果を、送った行と行ごとに照合する。この画面で始めていないジョブ（通知から開いた）は、件数で照合し、結果だけを示す（元のファイルと対応付けは、この画面にない）。
- 取り込みを始めると、Page は `onStarted(jobId)` を呼ぶ。製品は、表示するジョブを `jobId` にする（プレビューは `router.replaceParams`。画面は作り直されず、URL から同じ結果を開ける）。

## 状態

| 状態 | 表示 |
| --- | --- |
| 選択済みのファイル、読み込み中、読み込み済み、読み込めない | `FileUploadItem` の状態と文。形式とサイズが合わないファイルは、選ぶ時点で理由を示す |
| 対応付けの問題 | 必須の項目の不足、重複、曖昧な列。理由は次へのボタンの説明 |
| 検証中、検証の失敗 | 「N行を検証しています」と Skeleton。失敗は `DataRegionError`（「もう一度検証」） |
| すべて正常な場合だけの方式でエラーがある | 確認の手順で warning の Alert。実行のボタンは押せない |
| 開始中 | ボタンの読み込み中。戻る、キャンセルを止める |
| 開始の結果が不明 | 「取り込みを始められたかを確認できていません」と「確認」。実行のボタンと戻るは押せない |
| 待機中、処理中、キャンセルを要求しました | `JobStatusItem`。進捗率は実際の処理の件数から |
| 成功、一部失敗、失敗、結果が不明、応答の矛盾 | `ImportResultSummary`（照合の結果）。再処理は確定した失敗のうち再試行できる行だけ。結果が不明は「状態を確認」 |
| キャンセルしました | 処理した行の件数の内訳と、取り込んでいない残りの行数 |
| 権限がない、権限の確認中 | `AccessState`（契約プランの機能がない場合を含め、理由を示す）。確認中は、開始と再処理を止める |
| 通知から開いたジョブが見つからない | 「この取り込みは見つかりません」と「ファイルを選んで取り込む」 |

## 書き出す CSV と、CSV Injection の対策の範囲

| ファイル | 列 | 対策 |
| --- | --- | --- |
| エラーと要確認の行 | 行、状態、項目、原因、直し方 | すべてのセルを `escapeCsvCell`（`"spreadsheet"`）。BOM 付きの UTF-8 |
| 失敗した行（この画面で始めた取り込み） | 行、元のファイルの列（すべて）、原因 | 同じ。元の値のうち `=`、`+`、`-`、`@` などで始まる値には `'` が付く。画面の表の下に、このことを示す（取り込み直す前に、利用者が外す必要がある） |
| 失敗した行（通知から開いた結果） | 行、原因 | 同じ |
| テンプレート | 項目の名前 | 同じ |

- エラーと要確認の行、失敗した行のファイル名は `exportFileName`（「顧客の取り込み_失敗した行_20261125-1000.csv」）。日時は、製品が渡す `now`（プレビューは模擬の時計）で決める。テンプレートは「顧客の取り込み_テンプレート.csv」（日時を含めない）。BOM 付きの UTF-8 にするのは、製品の `onDownload` である。
- 元の値を含む CSV は、Excel で直接開くと電話番号の先頭の 0 が消えることがある。画面に示す（[import-and-export.md の「ファイルの形式と安全」](../patterns/import-and-export.md#ファイルの形式と安全)）。実際の表計算ソフトでの表示は確かめていない。
- 取り込む値の先頭の 0 は、文字列のまま送る（数値に変えない）。

## レスポンシブ

- 960px の幅を、狭い画面では画面の幅に合わせる。対応付けの各列は、狭い領域で縦に並ぶ（`ColumnMappingList` の Container Query）。
- 問題の表と取り込めなかった行の表は、横に収まらない場合に `TableScrollArea` で横にスクロールする（ページ全体は横にスクロールしない）。
- 操作のボタンは、フォームの末尾（固定しない）。

## アクセシビリティ

- 手順を移ると、手順の見出しへフォーカスを移す。
- 認可の確認の間に外れたフォーカスは、確認の後に、次のとおりに戻す。どの場合も、フォーカスが本文（body）にある場合だけ移し、確認の間に利用者が移したフォーカスは奪わない。確認の間に示す内容は変えない（`checking` の間は、結果が不明の開始と再処理の Alert と照会の結果の文を除いて手順を隠し、`verified` が false の間はジョブの結果と前の結果の要約を示さない）。
  - 結果が不明の開始と再処理の Alert と「確認」：ジョブの結果の領域の外に置き（`JobArea` が、ジョブの状態の表示と別の位置に置く）、再確認（`verified` が false）、`checking` に戻した間、結果を取得し直す間（取得の失敗と、ジョブが見つからない場合を含む）の前後で、同じ要素のまま示し続ける（作り直さず、隠さない）。そのため、フォーカスは「確認」から外れず、キーボードで続けて「確認」を押せる。`checking` の間は、手順のほかの要素だけを隠す（`:has()` を使えないブラウザでは、手順の全体を隠す。その場合は、手順を再び示した時に、下の「手順を隠しても残る要素」の規則で「確認」へ戻す）。
  - 結果の手順の、そのほかの操作（ジョブの結果の領域と、その下の操作の行のボタン：「取り込みをキャンセル」、「失敗した N件だけを再処理」、「再処理できる N件だけを再処理」、「失敗した行をダウンロード」、「状態を確認」、「（`recordName`）の一覧で確かめる」、「別のファイルを取り込む」、「（`recordName`）の一覧へ」）：再確認の間、`checking` に戻した間、結果を取得し直す間は、ジョブの結果の領域と操作の行を示さないため、これらの操作はなくなり、フォーカスは本文へ外れる。外れる時にフォーカスがあった操作は、次にジョブの結果の領域と操作の行を示した時に、同じ操作へ戻す。同じ操作は、`data-testid` で見分ける。`data-testid` がない 4 つの操作（`JobStatusItem` の「取り込みをキャンセル」と、`ImportResultSummary` の「失敗した N件だけを再処理」、「失敗した行をダウンロード」、「状態を確認」）は、操作を囲む `data-slot` と表示名の組で見分ける。示した結果に同じ操作がない場合（確認の後に残る制限で再処理のボタンを置かない、結果を取得し直して件数が変わり「失敗した N件だけを再処理」の表示名が変わった、など）は、フォーカスを移さない（ほかの操作へは移さない）。「再処理できる N件だけを再処理」は `data-testid` で見分けるため、件数が変わって表示名が変わっても、同じ操作へ戻す。戻すのは、領域を再び示した時の 1 回だけ。
  - 手順を隠しても残る要素（手順の見出しなど、ジョブの結果の領域の外の要素）：手順を示した後に `access` を `checking` に戻した場合は、結果が不明の Alert と照会の結果の文を除いて、手順を隠す（ブラウザは、隠した要素からフォーカスを外す）。隠す時に手順の中にあったフォーカスは、`granted` で手順を再び示した時に、同じ要素へ戻す。その要素が作り直されていた場合は、同じ id の要素へ戻し、ない場合は、手順の見出しへ移す。
  - 確認が、権限を確認できない（`error`）、権限がない（`forbidden`）、結果の取得の失敗で終わった場合は、結果を示さないため、フォーカスを移さない（本文のまま）。その後に結果を示した時（権限を確かめた後、または結果を取得し直した後）に、フォーカスがまだ本文にあれば、上の規則で戻す。
- 対応付けの Select は、列の位置を含む名前（「7 列目「メモ」の登録先」）。同じ見出しの列を区別する。
- 次へと実行のボタンは、無効の間も Tab で移れ、理由を `aria-describedby` で説明にする。
- 検証の状態は、アイコンと文字で示す。絞り込みは `aria-pressed`。
- 結果は、成功が `role="status"`、それ以外が `role="alert"`（`ImportResultSummary`）。処理中から終わった状態への変化は、この Alert だけが伝え、キャンセルの完了は Job Status の読み上げの領域が伝える（重ねて読み上げない）。
- 結果が不明の開始と再処理の Alert（`role="alert"`）と、その照会の結果の文（`role="status"` または `role="alert"`）は、認可の再確認（`verified` が false、`checking`）と、その後の結果の取得し直しの前後で、同じ要素のまま示し続ける。DOM へ入れ直さず、隠さない（入れ直すと、または隠して再び示すと、支援技術が同じ警告をもう一度読み上げる場合がある）。認可の版が変わると、ジョブの結果を取得し直す（取得したデータのスコープに認可の版を含めるため。参照の実装では、再確認のたびに認可の版が進むため、毎回取得し直す）。この間も、Alert は示したまま残る。再確認の後に結果を再び示した時は、結果の Alert（`ImportResultSummary`）を DOM へもう一度入れる（認可を確かめていない間と、結果を取得している間は、結果を DOM に置かないため）。結果の取得に失敗した場合は、取得の失敗の Alert（`DataRegionError`）を DOM へ入れる。

## アンチパターン

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| ファイルを選んだだけで登録を始める | 確かめる前にデータが変わる | 対応付け、検証、確認の後に、件数を書いたボタンで始める |
| 検証の後に、送る行を後から広げる | 確かめていない行が登録される | 検証した行だけを送る（サーバーも、要求で対象を固定する） |
| 前の対応付けの検証の応答を使う | 別の項目の値で登録される | 対応付けの状態のキーと組で持ち、古い応答は捨てる |
| サーバーの件数をそのまま成功として示す | 欠けた件数を 0 として成功させる | `reconcileImportResult` で照合する |
| 結果が不明な行を再処理する | 2 件登録される | 状態を確認し、確かめられない行を示す |
| すべての失敗を再処理できるように示す | 直さなければ登録できない行が、また失敗する | サーバーが再試行できるとした行だけ。件数を分けて示す |
| キャンセルの要求を、停止として示す | 処理が続いていることに気付かない | 「キャンセルを要求しました」。停止はサーバーの状態で示す |
| 取り込みで契約を作る | 顧客の登録だけで MRR が増える | 顧客だけを登録する |

## 製品側の責務

- ファイルの解析（文字コード、引用符の中の改行）、サーバーでの内容・形式・サイズの検証。
- 行の検証の規則、重複の判定（会社名）、直し方の文。
- 取り込みの API、対象の行の固定、トランザクション（すべて正常な場合だけの方式）、冪等キー、実際の進捗、行ごとの結果、再試行できる失敗の判断、キャンセル。
- 結果が不明な行の照会（共通の模擬の API には、行ごとの照会がない。[workflows.md の「未解決の事項」](workflows.md#未解決の事項)）。
- 処理の完了の通知（共通の模擬のサービスが、始めた利用者に作る）。

## 接続の契約（プレビュー：`import-preview.tsx`）

| Page の props | 模擬の API と route |
| --- | --- |
| `access` | `useAccess`。`imports.run` と `customers.create`、機能 `import` がなければ `forbidden`（理由は `restrictionText`）。`customers.edit` がなければ `overwriteRestriction` |
| `jobId`、`job` | route の条件 `jobId`。`api.imports.get`（ジョブの知らせ `useReferenceSignal` で取得し直す。取得したデータのスコープに認可の版を含める） |
| `fields` | `importFields` |
| `readFile` | `parseCsv`（共通の基盤の入口から import する。実体は `preview/src/reference/csv.ts`）と、同じ規則での行番号の対応。1,000 行を超えるファイルは `ImportFileError` |
| `validate` | `api.imports.validate`。`issues[].code` から直し方の文を決める |
| `onStart`、`onRetryFailed` | `decideAccess(access.latest())` → `api.imports.start`、`api.imports.retryFailed`（`operationId`。内容の指紋が同じで照会が `not-found` なら同じ値） |
| `onCheckStart` | `api.operations.status` |
| `onStarted` | `router.replaceParams(destination("workflow.import", { jobId }))` |
| `onCancelJob` | `api.jobs.cancel` |
| `onCheckStatus` | `api.imports.get` で取得し直し、結果が不明の行を返す |
| `onDownload`、`now` | BOM 付きの UTF-8 の Blob、模擬の時計 |
| `onCancel`、`onStartOver`、`onOpenList` | `router.back(data.list)`、`router.navigate(workflow.import)`、`router.navigate(data.list)` |

プレビューは `followRealTime` で、模擬の時計を実時間に合わせて進める（ジョブが進む）。

## 検品の例

- 検証用の操作（枠の `VerificationPanel` の details）は、取り込みの画面の取得（権限の確認）が終わってから開き、開いたことを確かめる（`pages-workflows-import.spec.ts` の `openVerification`）。取得中の表示（Skeleton）は取得した内容より低く、狭い画面では、取得が終わると、その下の details が下へ動く（macOS の WebKit で取得の応答を保留して測ると、393×659 では summary が 282.8px 下へ動き、1280×900 では動かなかった）。取得の完了が押下の途中（mousedown の後、mouseup の前）に起きると、mousedown は summary に届き、mouseup と click は summary の外に届くため、details は開かない。修正の前は、Linux の WebKit の CI（webkit-mobile。run 48410076678、49277298353）で、この形の失敗があった（課題 42）。取得の完了は details を作り直さず、開いた状態を戻さない（取得中に押し終えた場合は、開いたまま）。
- 見本のファイル：9 行を読み込み、7 列目と 8 列目の「メモ」は曖昧。検証は 登録できる 5、確認が必要 1、エラー 3（7、9、10 行目）。送る行は 2〜6 行目と 8 行目。2 ステップで終わり、新規登録 5、スキップ 1。顧客が 5 件増え（`source: "import"`）、契約は変わらない。佐藤 花子に処理の完了の通知が 1 件（`pages-workflows-import.spec.ts`）。
- `control.imports.rowOutcomes.set(3, "failed")`：一部失敗。「失敗した 1件だけを再処理」で、3 行目だけの新しいジョブ。
- `rowOutcomes.set(4, "unknown")`：結果が不明。再処理のボタンも「顧客の一覧へ」も出ない。「状態を確認」で「4 行目（株式会社やまびこ物流）は、登録されたかを確かめられません」と「顧客の一覧で確かめる」。
- `imports.responseMode = "incomplete"`：件数が欠けるため、結果が不明。
- `failNext("imports.start", "network-after")`：開始の結果が不明。「確認」でジョブを示し、ジョブは 1 件だけ。
- 通知から `jobId=job_0001`：一部失敗の結果だけを示す。サーバーは方式 `partial` を返すため、「再処理できる 1件だけを再処理」（11 行目だけの新しいジョブ。名前は「…の再処理」）と、10 行目の「ファイルを直す」を示す。方式を返さないジョブ（入力が残っていない記録）では、一部の行だけの再処理は出さない（「取り込みの方式を確かめられないため…」）。方式が返るジョブで、すべての失敗が再試行できる場合は、通知から開いても再処理できる（新しいジョブ。行はサーバーが決める）。入力が残っていない取り込み（方式が `null`）は、サーバーが再処理を拒否する。
- すべての行が正常な場合だけの方式で、エラーの行がある（実行の時点の検証で）：サーバーは、ほかの行も再試行できない行として返す。再処理の操作を出さず、「すべての行が正常な場合だけ取り込む方式のため、この取り込みでは、どの行も登録していません。失敗した行の原因を確かめてください。」を示す。一時的な理由（`rowOutcomes.set(n, "failed")`）だけで止まった場合は、すべての行を再処理できる（全体を 1 つのジョブで処理し直す）。全体を再処理した後の元のジョブは、行が再試行できない行になる。通知から開くと、同じ注記を示し、再処理の操作は出さない（API は行が再処理済みかを返さない）。再処理の結果が不明の間（照会中を含む）と、再処理が始まっていたがジョブを示せないとわかった後（lost）は、注記を示さない。
