# Operational Dashboard

業務の処理の状況を確かめ、対応が必要な事項と処理の対象に、すぐ取りかかれるようにする画面。

- 状態は **Pages v0.1 確定**。初期実装は 2026-11-29。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- Registry：[`registry/pages/dashboard/operational-dashboard.tsx`](../../../registry/pages/dashboard/operational-dashboard.tsx)（`OperationalDashboard`）。共通の部品は [`dashboard-parts.tsx`](../../../registry/pages/dashboard/dashboard-parts.tsx)
- 個別のプレビュー：`#/pages-operational-dashboard`（[`preview/src/reference/pages/dashboard/operational-preview.tsx`](../../../preview/src/reference/pages/dashboard/operational-preview.tsx)）
- route の ID：`dashboard.operational`（条件 `jobId`：示す処理）
- グループの資料：[dashboard.md](dashboard.md)

## 目的と利用者

| 項目 | 内容 |
| --- | --- |
| 目的 | 異常（接続、機能の障害、結果を確認できない処理）を最初に知り、今日の処理の進み具合を確かめ、処理を待っている申込を処理し、システムの処理（ジョブ）の結果を確かめる |
| 利用者 | 申込を処理する担当者、業務の管理者（`analytics.view` と `applications.view`。処理には `applications.process`） |
| 目的を達成するまでの流れ | 対応が必要な事項を確かめる（結果が不明の処理は照会する）→ 今日の進捗を確かめる → 処理を待っている申込を承認・却下する → 処理の状況から、取り込みの結果などへ移る |

## 構成

領域の順と構成の図は [strategic-dashboard.md の「構成」](strategic-dashboard.md#構成) にある（2 つの Page を並べた図）。

| 順 | 領域 | 内容 | 使う部品 |
| --- | --- | --- | --- |
| — | Page Header | 題名。接続を確認できている間は「10:00 に更新」だけを示す（読み上げない）。確認していない間と切断の間は、接続の状態（「接続を確認しています」「接続できません」）。自動の更新の切り替えと「最新の情報に更新」 | `PageHeader`、`SystemStatusIndicator`、Switch、Button |
| 1 異常 | 対応が必要な事項 | 重大（切断、機能の停止と一部の障害、結果を確認できない処理。この画面で送った処理の結果が不明なものを含む）→ 注意（動作の遅れ、メンテナンス、失敗、一部の失敗）の順。事項ごとの操作（再接続を試す、状態を確認、取り込みの結果を確認、一覧に加えて確かめる）。一覧に加えていない新着の処理も含める。接続、機能の状態、システムの処理の状況のどれかを確認できていない間は「対応が必要な事項があるかは分かりません」と示し、「ありません」と示さない | `AnalysisRegion`、`DrillDownLink` |
| 2 状況と進捗 | 今日の状況 | 今日処理した申込（業務の実績）と 1 日の目標、処理を待っている申込、今日受け付けた申込。業務時間の経過（別の文。1 日の目標に対する割合と同じ％で示し、経過に比例すると仮定した目安の件数は示さない）。システムの処理（処理中、待機中、確認が必要。業務の実績に含めない。見出しで分け、説明の文は既定では置かない）。直近 7 日の件数の棒 | `MetricGroup`、`Metric`、`MetricTarget`、`DashboardDailyBars` |
| 3 処理の対象 | 処理を待っている申込 | 申込ごとの承認と却下（確認の後）。処理の結果、結果が不明の「状態を確認」。新しく届いた申込は「新着 N 件を表示」で示す | `RestrictedAction`、`ConfirmActionDialog`、Button |
| 4 詳細 | システムの処理の状況 | ジョブの状態、実際の進捗、開始の時刻と始めた人、結果の件数。キャンセル（できる場合だけ）、結果が不明の「状態を確認」、取り込みの結果への移動。新しく届いた処理は「新着 N 件を表示」で示す | `JobStatusList`、`JobStatusItem` |

モバイルでも、対応が必要な事項と今日の進捗が最初に来る（DOM の順と表示の順を同じにしている）。

## Registry の API

```tsx
<OperationalDashboard
  labels={{ queue: "処理を待っている申込", item: "申込", … }}                // 省略可（既定は申込の例）
  connection={{ status, checking, onCheck, lastConfirmedLabel }}       // useConnectivity
  updates={{ auto, onAutoChange, onRefresh, updatedLabel, refreshing }}
  services={{ status, data: { items: [{ id, label, health, impact }] }, … }}
  workload={{ status, data: { dayLabel, received, processed, pending, inReview, dailyTarget, businessHours, asOfLabel, days, jobs }, unavailable, … }}
  queue={{ status, data: { rows, total }, unavailable, … }}
  queueActions={{ presentation, reason, onApprove, onReject, onCheck }}
  jobs={{ status, data: { items, held }, unavailable, … }}
  held={{ queue: { count, onShow }, jobs: { count, onShow } }}
  focusJob={{ id, status: "found" | "missing" }}
/>
```

| 型 | 内容 |
| --- | --- |
| `OperationalRegion<T>` | `DashboardRegionData<T>` に `unavailable`（その領域が使う機能の障害）を加えたもの。障害の間は、その領域の内容を示さず、障害を示す |
| `OperationalWorkload` | 業務の実績（`processed`）と、ジョブの件数（`jobs`）を別の項目で持つ。`dailyTarget` の `null` は目標なし（0 ではない） |
| `QueueRow` | `detail`（状態と日時の後の説明。プラン、担当者など。配列で渡すと、部分の間に区切りを入れる。行の説明は状態、日時、説明の部分の間で折り返し、部分の途中では折り返さない（部分が 1 行より長い場合を除く）。人の名前は、名前の途中で改行しないよう、ほかの語と分けた部分にする（「担当 伊藤 大輔」/ "Assigned to 伊藤 大輔"））、`receivedLabel`（受け付けた日時。状態と同じ語を繰り返さない）、`version`（却下の確認を開いた時点の版として送る）、`processedLabel`（この画面を開いた後に処理された。行を消さずに結果を示す）、`operation`（`saving`、`unknown`、`checking`、`failed`、`notice`。`notice` は確定した結果の知らせで、処理の操作を戻す） |
| `OperationalJob` | `state` は示す状態（`displayJobState` の結果）。`onCancel` はキャンセルできる場合だけ渡す（要求している間は渡さない）。`check` は結果が不明の状態の確認。`message` は、示したときのジョブの状態のままの間だけ渡す |
| `OperationalJobs.held` | 一覧に加えていない（保留中の）処理。一覧には示さず、対応が必要な事項の判定に含める |
| `OperationalLabels` | 領域の題名、処理の対象の名前（「申込」）、システムの処理の説明（`systemNote`。既定では置かない）、日ごとの件数のグラフの名前。製品の業務に合わせて替える（既定は申込の例） |
| `queueActions.onReject(id, version)` | 確認の Dialog から呼ぶ。`version` は確認を開いた時点の版。結果が不明の場合は `{ unknown }` を返す（Dialog は再実行のボタンを置かない） |
| `OperationalJobs.attention` | 一覧の件数の外にある、対応が必要な処理（製品が状態で絞って取得する）。事項の判定と、確かめた結果の文に使う |

## 使用条件

- 業務の処理を進める画面に使う。経営の判断は [Strategic Dashboard](strategic-dashboard.md)。
- 更新の頻度、接続の確認、障害の監視、ジョブの実行は製品が決める。この Page は、渡された状態を示す。
- 独立した Job History の画面は作らない（ジョブの一覧はこの Page の詳細の領域）。

## 状態

| 状態 | 表示 |
| --- | --- |
| 最初の読み込み | 対応が必要な事項は、機能の状態、処理対象、システムの処理のすべてが届くまで読み込み中とする。その下の領域の操作と内容は、上の領域の読み込みが終わるまで Skeleton にする（`revealOrder`）。見出しの右の更新の時刻は、取得の前は同じ形の文（`updates.updatedPlaceholder`）で大きさを決めた Skeleton にする。読み込みが終わっても、承認と却下、「自動で更新」、「最新の情報に更新」は動かない（v0.1.2） |
| 接続を確認していない（unknown、connecting） | 「接続を確認しています」。「対応が必要な事項はありません」と示さない。承認、却下、状態の確認を止め（Focusable Disabled）、キャンセルは置かない。理由（「接続を確認しています。確認できるまで、処理できません。」）は、操作のある領域ごとに、操作の近くに示し、止めた操作から同じ領域の理由を `aria-describedby` で参照する |
| 切断（offline） | 重大な事項「サービスに接続できません」と「再接続を試す」。変更の操作を止める。回復したら、認可と各領域を取得し直す（更新の要求は送り直さない） |
| システムの処理の状況、機能の状態を取得できない | 対応が必要な事項の領域に warning（両方が失敗した場合は両方を 1 つの文で）。機能の状態の再取得の失敗は「前に取得した機能の状態を表示しています」。「ありません」と示さない |
| 一覧の件数の外の、対応が必要な処理 | 製品が状態で絞って取得し（`jobs.data.attention`）、対応が必要な事項に含める |
| 同じ条件の取得し直しの失敗 | 前の結果を残し、見出しの右に「更新失敗」を示す。押すと「〜を更新できませんでした」と再試行を示す（warning。内容と下の領域を動かさない。v0.1.2 の次の版から）。対応が必要な事項の領域も同じ。機能の状態かシステムの処理の状況を 1 度も取得できていない場合は、内容の場所に示す |
| 認可の再確認中 | 前の認可で取得した値を表示しない（読み込みの状態）。確認の間に外れた操作のフォーカスは h1 に置き、成功したら、元の操作と、読んでいた場所へ戻す（`accessChecking`。[list-and-detail.md](../patterns/list-and-detail.md) の `RecheckReturn`。v0.1.2 の次の版から） |
| 権限を確認できない（通信の失敗、前の権限の再確認の失敗） | 「権限を確認できませんでした」と「もう一度確認」。業務の情報は表示しない |
| 機能の障害（outage、maintenance） | その機能を使う領域だけに「申込：停止中」と、ほかの領域が使えること。対応が必要な事項にも示す |
| 機能の状態を取得できない | 対応が必要な事項の領域に warning を示し、接続と処理の状況から分かる事項は示し続ける |
| 結果が不明のジョブ | 「結果を確認できません」。失敗と示さない。「状態を確認」は `jobs.get`（再実行しない）。確認の結果（「10:00 に確認しました。まだ結果を確認できません。」）を示し、状態が変わったら消す |
| キャンセルを要求した | 「キャンセルを要求しました」（停止の確認ではない）。サーバーが停止を確かめたら「キャンセルしました」 |
| 申込の処理の結果が不明 | 「処理されたかを確認できません。もう一度処理せずに、状態を確認してください。」と「状態を確認」（同じ `operationId` で `operations.status`）。承認と却下のボタンを置かない。対応が必要な事項にも重大として示す。確認の結果が「届いていない」の場合は「処理されていませんでした。もう一度処理できます。」と示し、処理の操作を戻す（却下の確認は、開くたびに新しい確認にする） |
| 競合（ほかの利用者が先に処理した） | 「ほかの利用者が先に変更しました。最新の状態を表示します。」と、一覧の取得し直し |
| 新しく届いた申込、処理 | 一覧へすぐに差し込まず、見出しの行の右に「新着 N 件を表示」（行の高さと幅を最初から確保する。狭い画面でも、ボタンが現れたときに下の項目が動かない）。一覧ごとに件数を読み上げる。押したときに加え、加えた項目の名前（処理のボタンではない）へフォーカスを移す。表示中の行の値（処理済み）はその場で書き換える |
| 処理の操作を示さない利用者（`presentation` が hidden） | 一覧は示し、行の操作だけを除く |
| 自動の更新を止めた | 知らせを受けても取得しない。「最新の情報に更新」で取得する |
| 処理の権限がない | 承認と却下を Focusable Disabled にし、理由を一覧の下に 1 回だけ示す（`RestrictedAction`） |
| 指定された処理 | 項目に「指定された処理」（`focusJobLabel`）と示し、`aria-current` を付ける（色だけで示さない） |
| 指定された処理がない | 「指定された処理は見つかりません。削除されたか、この組織の処理ではありません。」 |

## レスポンシブ

- 最大幅 1440px。1 列の縦の流れで、狭い画面でも順は同じ。
- 申込の行の操作は、狭い幅では行の内容の下に折り返す。ページの横のスクロールはない（320px で検品）。

## アクセシビリティ

- 対応が必要な事項は、色とアイコンだけでなく「重大」「注意」の文字で示す。
- 処理の結果、ジョブへの要求の結果、新着の件数は、ページに常に置いた 1 つの読み上げの領域（`ops-live`）で、変化だけを伝える。結果が不明と失敗は `role="alert"`。ジョブの状態の変化は `JobStatusList` の読み上げの領域で 1 回だけ伝える。
- 押したボタンが結果の文に置き換わった場合（承認、状態の確認）は、同じ項目の結果の文へフォーカスを移す。項目がなくなった場合（最後の対応が必要な事項が解消した場合を含む）は、領域の見出しへ移す（`useFocusKeeper`）。却下は、確認の Dialog を閉じた後に、確認をやめた場合は却下のボタンへ、確定した場合は同じ行の結果へ移す（`finalFocus`）。処理中のボタンは `loading` と Focusable Disabled にし、フォーカスを保つ。行の状態ごとに要素を作り直し、消えたボタンのフォーカスが別のボタンに残らないようにする。
- 結果が不明と失敗の `role="alert"` は、却下の確認の Dialog が同じ内容を示している間は、行では読み上げない。ジョブの状態の確認で状態が変わった場合は、`JobStatusList` が変化を伝えるため、確認の文を重ねて示さない。
- 承認、却下のボタンの名前は、対象を含める（「株式会社〜の申込を承認」。見える文「承認」を含む）。取り込みの結果へのリンクも、処理の名前を含む名前にする。
- 却下の確認は Alert Dialog（初期フォーカスはキャンセル）。
- 新着を加えたときは、押したボタンがなくなるため、加えた項目の操作へフォーカスを移す（body に落とさない）。新着が届いただけでは、フォーカスと位置を動かさない。

## 接続の契約（プレビュー）

| 事項 | 方式 |
| --- | --- |
| 認可 | `useAccess`。閲覧は `resolveContentAccess(access, { view: ["analytics.view", "applications.view"] })`。処理は実行の直前に `decideAccess(access.latest(), { permissions: ["applications.process"] })`、キャンセルは `imports.run`。認可の取得に失敗した場合は、理由と「もう一度確認」を示す |
| 接続 | `useConnectivity({ probe: system.probe, retry: { maxAttempts: 1 } })`。`system` の知らせで確かめ直す。1 回の失敗で切断として示し、利用者が「再接続を試す」を押すか、接続の変化の知らせで確かめ直す |
| 機能の状態 | `system.status`。`outage`、`maintenance` の機能を使う領域は、要求を送らない（模擬のサービスは応答しないため） |
| 取得 | `analytics.operations`、`applications.list`（500 件まで）、`jobs.list`（50 件まで）。業務データとジョブの知らせで、同じ条件のまま `reload` する（自動の更新を止めた間は取得しない。再開したときと「最新の情報に更新」で取得し直す） |
| 業務時間 | `settings.getOrganization`（`settings.org.view` の権限がある場合だけ）。ない場合は範囲を示さずに経過の割合を示す |
| 申込の処理 | 接続を確認できていない間は送らない。`applications.decide`（`operationId` は、申込、決定、版の組ごとに 1 つ作り、結果が確定するまで保持する。`expectedVersion` を渡す）。結果が不明は `operations.status` で照会する。`applied` は処理済み、`rejected` は処理されていない、`not-found` は届いていない（同じ内容なら、同じ `operationId` でもう一度処理できる） |
| ジョブ | `jobs.cancel`（取り込みで、始めた本人か所有者だけ。サーバーも拒否する）。確定した失敗と結果不明を分ける。キャンセルの結果が不明の後も、処理が続いていれば、同じ `operationId` でもう一度送れる。結果が不明のジョブは `jobs.get` で状態を確かめる。一覧の外の処理を確かめた場合は、その処理を一覧に加え、確かめるたびに状態を更新する |
| 対応が必要な処理 | `jobs.list` を状態（`unknown`、`failed`、`partial`）で絞って別に取得する（一覧の 50 件の外も事項に含める） |
| 指定された処理（`jobId`） | 一覧の上位 50 件にない場合は `jobs.get` で確かめ、ある場合は一覧に加える。ない場合だけ「見つかりません」 |
| 移動 | 取り込みのジョブは `workflow.import`（`jobId`）。申込の顧客は `data.detail`（`customerId`） |

## アンチパターン

| 避ける | 理由 | この Page の方式 |
| --- | --- | --- |
| 接続を確認する前に「問題はありません」と示す | 確認していない状態を正常と誤認する | 確認するまで「分かりません」 |
| ジョブの件数を、業務の処理件数に含める | システムの処理は業務の実績ではない | 別の指標として示す |
| 処理した件数を、業務時間の経過で比べて「遅れ」と判定する | 処理は時間に比例しない | 目標、実績、経過を別に示す。経過に比例すると仮定した目安は示さない |
| キャンセルの要求の直後に「キャンセルしました」と示す | 処理は止まっていない | `cancel-requested` |
| 結果が不明の処理に「再実行」を置く | 二重に処理される | 照会だけを置く |
| 新着を一覧の先頭に差し込む | 読んでいる位置とフォーカスが動く | 件数を示し、押したときに加える |
| 1 つの機能の障害で、画面全体をエラーにする | 使える業務まで止まる | 障害の機能の領域だけ |

## 製品の責務

更新の頻度と方式（ポーリング、通知）、接続の確認、障害の監視と通知、ジョブの実行と停止、申込の処理の規則と権限、業務時間と目標の設定。

## 検品

`preview/tests/pages-dashboard-operational.spec.ts`（Chromium と WebKit、Desktop と Mobile）、`pages-dashboard-ssr.spec.ts`。内容は [dashboard.md の「検品」](dashboard.md#検品)。
