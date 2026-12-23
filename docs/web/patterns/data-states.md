# Data States

データの読み込み、再取得、未登録、検索結果 0件、取得失敗、部分的な失敗を区別して伝える。

状態：v0.1 確定（2026-11-28。Patterns Integration Review の最終承認） ・ 実装：[`registry/patterns/browse-data.ts`](../../../registry/patterns/browse-data.ts)、[`registry/patterns/data-states.tsx`](../../../registry/patterns/data-states.tsx) ・ 全体：[Data Browsing](data-browsing.md)

## 目的

利用者が、表示されている内容が現在の条件の最新の結果かどうかを、考えなくても判断できるようにする（原則 01）。古いデータを最新と誤認させず、失敗や欠損を 0 や空として示さない（原則 08）。

## 使用条件

サーバーやデバイスから取得するすべての領域（項目、Section、Chart、Table、ページ全体）に適用する。

## 構成

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/data-state-transitions-dark.svg">
  <img alt="Data States の状態遷移の図。初回読み込み（Skeleton を表示する。200ms 未満なら表示しない）から、取得成功（データを表示する）、未登録（Empty、登録の操作）、検索結果 0件（Empty、条件の変更と解除）、取得失敗（Error、再取得）の 4 つの状態に分かれる。取得成功から、条件の変更や再読み込みで再取得中（既存のデータと更新中を表示し、古いデータへの操作を制限する）に進む。再取得中は、成功すると取得成功に戻り、同じ条件での失敗は再取得の失敗（既存のデータと Alert、最終取得時刻を表示）になり、条件を変えた後の失敗は取得失敗（古い条件のデータを表示しない）になる。部分的な失敗（利用できるデータと、失敗した領域の Alert）は別の状態として示される。どの状態からでも、アカウントやワークスペースを切り替えるとデータを破棄して初回読み込みに戻る。下の帯に、操作の制限はすぐに行い、読み込みの表示だけを 200ms 遅らせる、と書かれている。" src="../../diagrams/data-state-transitions-light.svg">
</picture>

| 状態 | 表現 | 部品 |
| --- | --- | --- |
| 初回の読み込み | 表示予定の構造に合わせた Skeleton | `useBrowseData` の `loading`、`LoadingReveal`、`DataTable` の `status="loading"` と `loadingRowCount` |
| 再取得 | 既存のデータと、更新中の表示 | `refreshing`、`DataRefreshIndicator`、`DataTable` の `status="refreshing"` |
| 取得成功 | 通常のデータの表示 | `ready` |
| 未登録 | Empty | `getBrowseViewState` の `empty`、`DataTableMessage` |
| 検索結果 0件 | Empty と、条件の変更・解除 | `no-results` |
| 取得失敗 | Error と、必要な再取得の操作 | `error`、`DataTableMessage status="error"`、`DataRegionError` |
| 再取得の失敗 | 既存のデータと、warning の Alert、取得した時刻。分析の領域は、見出しの右の「更新に失敗」（v0.1.2 の次の版から。[Dashboard Layout](dashboard-layout.md)） | `refreshFailed`、`DataRegionError variant="warning"`、`AnalysisRegion` の `error` |
| 部分的な失敗 | 利用できるデータと、失敗した領域の Alert | 領域ごとの `useBrowseData` と `DataRegionError` |

## 判断基準

### useBrowseData が守ること

- 最新の要求の応答だけを反映する。古い要求の成功・失敗で、現在の状態を上書きしない（要求ごとの番号）。新しい要求を始めたら、前の要求を `AbortController` で中止する。
- 条件を変えた直後の描画から、前の条件のデータを「最新の結果」として返さない（`status` は同じ描画で `refreshing` か `loading` になる）。
- `scopeKey`（アカウント、ワークスペース、権限）が変わったら、同じ描画から前のデータを返さず、初回の読み込みに戻す。
- 同じ条件の再取得に失敗したときは、前のデータを残し、`refreshFailed` で区別する。条件を変えた後の取得に失敗したときは、`status` を `error` にする（前の条件のデータを結果として表示しない）。
- 同じ条件の再取得の失敗でも、前のデータを表示し続けてはいけない失敗（権限の喪失を示す 403、対象の削除を示す 404 など）は、`discardOnError` で破棄する。`discardOnError(error)` が `true` を返すと、前のデータを返さず、`status` を `error` にする（`refreshFailed` にしない）。省略した場合は、従来どおりすべての失敗で前のデータを残す。
- `reload()` を呼んだ描画から `refreshing` にする（reload の回数も要求の条件に含める）。効果が走る前の描画で、`ready` と `canOperate: true` を返さない。
- `initialData` は、`initialData.scope` が `scopeKey` と一致する場合だけ使う。一致しない場合は使わず、初回の読み込みにする。
- 引数（`fetcher`、`query`、`keepPreviousData`、`discardOnError`）は、描画の中ではなく `useLayoutEffect` で内部の参照に記録する。commit されなかった描画の値で要求しない。
- 特定のデータ取得のライブラリに依存しない。キャッシュを持つライブラリを使う製品は、この hook を使わずに、同じ規則で状態を対応させる。

### 初回の読み込み

- 表示予定の構造に合わせた Skeleton を使う。数、高さ、幅は、実際に表示する領域から決める。
- 取得する件数やページサイズが既知の場合は、Data Table の `loadingRowCount` に渡す。すべての画面で機械的に 50 行の Skeleton を表示しない。
  - 同じスコープと条件の総件数がわかっている場合（取得の失敗の後の再試行など）は、そのページに表示する行数（`min(ページサイズ, 総件数 − 先頭の位置)`、1 以上）にする。最後のページで、ページサイズの分の Skeleton から少ない行に変わり、下の内容（Pagination）が大きく移動することを防ぐ。
  - 総件数がわからない初回の読み込みは、ページサイズにする。別のスコープの総件数は使わない。
  - 検証画面の顧客の一覧（`CompanyBrowser`）と、Data Table のプレビューのサーバー側の表（`CustomerTable`、表示件数 50）は、この規則で行数を決める。
- 読み込みの前後で、領域の高さをできるだけ保つ。

### 再取得

- 原則として既存のデータを残す。
- 更新中であることを示す（`DataRefreshIndicator`）。
- 古い結果を最新の結果と誤認させない。件数などは薄い色にする。
- 古いデータに依存する一括操作と変更の操作を、すぐに制限する（Data Table の locked、`DataTableSelectionBar` の `disabled`、行の操作の `useDataTableStatus().locked`）。
- 検索の条件と選択は残す。
- アカウント、ワークスペース、権限が変わった場合は、古いデータを表示し続けない（`scopeKey`）。

### 短時間の読み込み

- 200ms を目安に、Skeleton と Spinner のちらつきを抑える。`useDelayedFlag(active, 200)` は、`active` が 200ms 続いたときだけ `true` を返す。
- 読み込みの状態そのもの（`status`）と、視覚的な読み込みの表示の開始を区別する。
- 操作の制限など、安全性に必要な処理は 200ms 遅らせない（`status` で判断する）。
- 取得が終わった後に、演出のために待たせない。最低の表示時間を設けない（`active` が `false` になったら、すぐに `false` を返す）。
- タイマーは、状態の変化とアンマウントで解除する。
- `LoadingReveal` は、200ms の間 Skeleton を `visibility: hidden` にする。要素は最初から置くため、表示の前後で領域の高さが変わらない。`DataRefreshIndicator` も、表示していない間の場所を確保する。

### Empty

- 未登録と検索結果 0件を区別する（`getBrowseViewState` の `filtered`）。
- 未登録の場合は、必要に応じて登録の操作を示す。Page Header に同じ操作（「顧客を登録」）がある場合は、Empty に CTA を重複させない。
- 検索結果 0件の場合は、条件の変更と解除を示す。
- 未読の通知が 0 件など、追加の操作が不要な場合は、ボタンを置かない。
- 日付の範囲で表示の対象が決まる表示形式（Calendar）では、0 件を未登録とせず、範囲の中に該当がないと示す。

### Error

失敗した領域に対応する範囲で示す。

| 範囲 | 例 |
| --- | --- |
| 個別の項目 | `DataValue` の「取得できません」 |
| Section、Chart | Section の中の `DataRegionError` |
| Table | `DataTable` の `error`（`DataTableMessage status="error"`） |
| ページ全体 | 詳細ページの本文の `DataRegionError` |

- 一部の情報の取得に失敗した場合、ほかの利用できる情報を隠さない。
- 重要なエラーを Toast だけで伝えない。
- 再取得できる場合は、失敗した領域だけを再取得できるようにする（領域ごとの `useBrowseData` の `reload`）。
- 権限不足など、単純な再取得で解決しないエラーには、再試行を置かない（`DataRegionError` に `onRetry` を渡さない）。次にすべきこと（管理者への依頼など）を示す。
- エラーの文は、ほかの部品の状態を待たずに示す（v0.1.2）。再試行をまだ押せない間（上の領域の読み込み中で、領域の位置が決まっていないなど）は、`DataRegionError` の `retryBlocked` に理由を渡す。再試行は見えたまま押せる無効（`aria-disabled="true"`。[Button](../components/button.md) の「押せる無効」）になり、押すと実行せずに理由をボタンの後に示す。理由の場所は押す前から確保し、見せない（狭い画面で理由が次の行になる場合も、押したときにエラーの高さを変えない）。理由はボタンの説明（`aria-describedby`）にもする。押せるようになると理由を閉じる。

### 欠損値

次を区別する。欠損値と取得の失敗を 0 に変換しない。集計値と Chart も同じ。

| 状態 | `DataValue` の値 | 表示 |
| --- | --- | --- |
| 取得済みの値 | `{ status: "ready", value: 1200 }` | 1,200円 |
| 実際の 0 | `{ status: "ready", value: 0 }` | 0円 |
| 未登録 | `{ status: "ready", value: null }` | 「—」（支援技術には `emptyLabel`、既定「未登録」） |
| 取得できない | `{ status: "unavailable" }` | 「取得できません」 |
| 取得中 | `{ status: "loading" }` | 小さな Skeleton（支援技術には「読み込み中」） |

### 長時間の処理

- 実際の進捗を取得できる場合だけ Progress を使う。
- 時間がかかる場合は、必要に応じて状況の説明と中止を示す。
- データの鮮度が重要な場合だけ、最終更新の時刻を示す（再取得の失敗の Alert の「14:32 の時点の内容」など）。
- 架空の進捗率や更新の時刻を示さない。

## 状態管理

| 値 | 内容 |
| --- | --- |
| `status` | `idle`（`enabled: false`）、`loading`、`refreshing`、`ready`、`error` |
| `data`、`dataKey` | 表示するデータと、そのデータの条件のキー |
| `isCurrent` | `data` が現在の条件の結果として表示できる。同じ条件の再取得に失敗した場合も `true` |
| `canOperate` | `data` に依存する変更の操作を受け付けてよい。現在の条件の結果で、かつ最新の取得に成功している（再取得中、取得失敗、同じ条件の再取得の失敗では `false`） |
| `refreshFailed`、`error` | 同じ条件の再取得の失敗と、最新の要求の失敗（現在のスコープのもの） |
| `fetchedAt` | 取得した時刻（`Date.now()`）。サーバーで描画した値には含まれない |
| `reload()`、`setData()` | 同じ条件での再取得、保存の結果の反映 |
| `keepPreviousData` | 条件が変わったときに前のデータを残すか。一覧は `true`（既定）、詳細の別のレコードは `false` |
| `initialData` | サーバーで描画したデータや、一覧に戻ったときに製品が保持していたデータ（`{ data, key, fetchedAt, scope }`）。`scope` は取得したときの `scopeKey`。一致しない場合は使わない。履歴や保存した値から復元するデータには必ず入れる。省略した場合は現在のスコープのデータとして扱う（同じ要求の中でサーバーが描画したデータなど、スコープが変わりえない場合だけ省略する） |
| `discardOnError` | 同じ条件の再取得の失敗で、前のデータを破棄する失敗か（`(error) => boolean`）。省略した場合は破棄しない |

表示と操作を分ける。

- 表示には `data` と `status`、確定した件数と読み上げには `isCurrent` を使う。
- 一括操作、行の削除、編集の開始など、表示中のデータに依存する変更の操作には `canOperate` を使う。`isCurrent` や `status === "ready"` だけで操作を許さない（同じ条件の再取得に失敗した場合、どちらも成り立つ）。Data Table には `locked={!data.canOperate}` を渡す。
- 異なる条件のデータ（再取得中の前の条件のデータ）を、現在の条件の確定した結果として表示しない（件数を薄い色にする、読み上げない）。操作の対象にも使わない。

競合と境界：

- 古い要求の応答は、成功・失敗のどちらも反映しない（要求ごとの番号）。`AbortSignal` を無視する取得の処理でも同じ。
- 条件を変えて新しい要求を送る前の描画でも、前の条件の状態を返さない（最後に送った要求のキー `requestKey`）。
- スコープ（`scopeKey`）が変わったら、取得しない間（`enabled: false`）も含めて、同じ描画から前のスコープのデータを返さない。ワークスペースを A → B → A と素早く切り替えた場合も、最後の A の要求の結果だけを反映する。
- アンマウントの後に届いた応答は反映しない。`AbortSignal` はクライアントの待機の中止であり、サーバーでの処理の取り消しを保証しない。

ページ番号は Data Browsing の確定した仕様に従う（[data-browsing.md](data-browsing.md#ページ番号)）。同じ条件の再取得（`reload`）では、現在のページを維持する。

`getBrowseViewState({ status, count, filtered })` は、Table 以外の表示形式で、表示する内容（`loading`、`refreshing`、`ready`、`empty`、`no-results`、`error`）を決める。

- ページ番号が範囲の外になった場合（最後のページの行を一括で削除した場合、ほかの利用者が削除した場合）、サーバーは 0 行と 1 以上の総件数を返す。これを未登録や検索結果 0件として表示しない。検証画面では、0 行で `pageIndex > 0` の結果を受け取ったら、表を再取得中として表示し、最後のページ（総件数がわからない場合は前のページ）へ戻して取得し直す。
- `status` は、最後に送った要求の状態を表す。条件が変わり、新しい要求を送る前の描画でも、前の条件の成功・失敗・再取得中を返さない（`requestKey` で区別する）。

## レスポンシブ

- Skeleton の数と高さは、画面の幅ごとの表示予定の領域から決める（モバイルの Calendar は一覧の形の Skeleton）。
- 狭い画面でも、領域のエラーと再試行を隠さない。

## アクセシビリティ

| 用途 | 指定 |
| --- | --- |
| 読み込み中の領域 | `aria-busy="true"`（`DataTable`、詳細の本文、Kanban、Calendar、部分的に取得する指標） |
| Skeleton | 装飾（`aria-hidden`）。読み込みは `aria-busy` と状態の文で伝える |
| 後から表示する重要なエラー | `role="alert"`（`DataRegionError`、`DataTableMessage status="error"`） |
| 補足の状態 | `role="status"`（全件の選択の解除の知らせ、長時間の処理の説明） |
| 件数 | 結果が確定したときだけ読み上げる。再取得中は件数の読み上げの領域を空にし、古い件数を読み上げない。DataTable は再取得の開始時に「更新中」を 1 回読み上げる（Data Table v0.1 の仕様） |

- 読み込みが終わったときに、不必要にフォーカスを移さない。
- 動きを減らす設定（Reduced Motion）では、Skeleton の明滅（`motion-safe:animate-pulse`）と Spinner の回転（`motion-safe:animate-spin`）を止める。

## 実装例

```tsx
const data = useBrowseData({
  query: browse.query,
  fetcher: (q, { signal }) => api.listCustomers(q, { signal }),
  scopeKey: workspaceId,
})

{data.refreshFailed && (
  <DataRegionError
    variant="warning"
    title="最新の内容を取得できませんでした"
    description={`${time(data.fetchedAt)}の時点の内容を表示しています。`}
    onRetry={data.reload}
  />
)}
<DataRefreshIndicator active={data.status === "refreshing"} />
<LoadingReveal loading={data.status === "loading"}>
  {/* 行の選択と行の操作は、最新の取得に成功している間だけ受け付ける */}
  <DataTable table={table} status={data.status === "idle" ? "loading" : data.status} locked={!data.canOperate} loadingRowCount={pageSize} … />
</LoadingReveal>
```

```tsx
// 部分的な失敗：失敗した領域だけを示し、その領域だけを再取得する
const sales = useBrowseData({ query: "sales", fetcher: api.getSales })
<DataValue value={sales.status === "error" ? { status: "unavailable" } : sales.isCurrent ? { status: "ready", value: sales.data ?? null } : { status: "loading" }} format={yen} />
{sales.status === "error" && <DataRegionError title="今月の売上を取得できませんでした" description="ほかの指標は表示しています。" onRetry={sales.reload} />}
```

```tsx
// 権限の喪失（403）は、同じ条件の再取得の失敗でも前のデータを残さない
const data = useBrowseData({ query, fetcher, scopeKey: workspaceId, discardOnError: (e) => e instanceof ApiError && e.status === 403 })
```

プレビュー：`#/data-states`（「再取得で権限を失う」は `discardOnError` の例）、`#/browsing-app?page=customers`（応答の時間、取得の失敗、件数の有無、ワークスペースの切り替え）。Kanban と Calendar も、同じ条件の再取得の失敗を表と同じ文で示す。

## アンチパターン

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| 取得の失敗を 0 件や 0円として表示する | データがないと誤解される | Error と「取得できません」 |
| 未登録と検索結果 0件を同じ表示にする | 次にすべき操作が異なる | `empty` と `no-results` を分ける |
| 再取得のたびに表示を空にする | 内容が消えて読めない、領域が縮む | 既存のデータを残す |
| 再取得中に古いデータへの操作を受け付ける | 古い行に対して操作が行われる | すぐに制限する |
| 古い要求の応答で新しい結果を上書きする | 条件と結果が一致しない | 最新の要求の結果だけを反映する |
| アカウントを切り替えた後も前のデータを表示する | 別の範囲のデータを誤認する | `scopeKey` で破棄する |
| 保持していたデータを、記録したスコープを確かめずに `initialData` に渡す | 別のワークスペースの行を、現在の行として表示する | `initialData.scope` を入れる |
| 権限を失った再取得の失敗で、前のデータを表示し続ける | 閲覧できなくなった情報を表示し続ける | `discardOnError` で破棄する |
| すべての画面で 50 行の Skeleton | 実際の表示と高さが合わない | 表示予定の行数 |
| 短い読み込みでも Skeleton を一瞬表示する | ちらつく | 200ms 遅らせる |
| 読み込みの表示に最低表示時間を設ける | 不要な待ち時間 | すぐに内容を表示する |
| 操作の制限まで 200ms 遅らせる | その間に古いデータへ操作できる | 制限は状態そのものですぐに行う |
| 重要なエラーを Toast だけで伝える | 消えた後に確かめられない | 失敗した領域に残す |
| 権限不足に再試行のボタンを置く | 押しても解決しない | 次にすべきことを示す |
| 架空の進捗率や更新の時刻を示す | 判断を誤らせる | わかる場合だけ示す |
| 読み込みが終わるたびにフォーカスを移す | 操作の位置を失う | フォーカスを動かさない |

## 製品側の責務

- 取得の処理（API）と、エラーの種類の判別（権限不足など、再試行で解決しないもの）。
- データのキャッシュと、サーバーで描画したデータの受け渡し（`initialData`。保持していたデータは `scope` を入れる）。
- エラーの種類の判別と、前のデータを破棄する失敗の指定（`discardOnError`）。
- 実際の進捗の取得。
- 最終更新の時刻を示すかの判断。
