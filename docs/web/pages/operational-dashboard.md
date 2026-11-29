# Operational Dashboard

業務の処理の状況を確かめ、対応が必要な事項と処理の対象に、すぐ取りかかれるようにする画面。

- 状態：実装済み（2026-11-29。Pages v0.1 の担当 01。Integration Review の前）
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
| — | Page Header | 題名。接続を確認できている間は「10:00 に更新」だけを示す。確認していない間と切断の間は、接続の状態（「接続を確認しています」「接続できません」）。自動の更新の切り替えと「最新の情報に更新」 | `PageHeader`、`SystemStatusIndicator`、Switch、Button |
| 1 異常 | 対応が必要な事項 | 重大（切断、機能の停止と一部の障害、結果を確認できない処理）→ 注意（動作の遅れ、メンテナンス、失敗、一部の失敗）の順。事項ごとの操作（再接続を試す、結果を照会、取り込みの結果を確認）。接続と処理の状況を確認するまでは「対応が必要な事項があるかは分かりません」と示し、「ありません」と示さない | `AnalysisRegion`、`DrillDownLink` |
| 2 状況と進捗 | 今日の処理 | 今日処理した申込（業務の実績）と 1 日の目標、処理を待っている申込、今日受け付けた申込。業務時間の経過（別の文）。経過に比例すると仮定した目安（仮定であると明記）。システムの処理（処理中、待機中、確認が必要。業務の実績に含めない）。直近 7 日の件数の棒 | `MetricGroup`、`Metric`、`MetricTarget`、`DashboardDailyBars` |
| 3 処理の対象 | 処理を待っている申込 | 申込ごとの承認と却下（確認の後）。処理の結果、結果が不明の照会。新しく届いた申込は件数のボタンで示す | `RestrictedAction`、`ConfirmActionDialog`、Button |
| 4 詳細 | 処理の状況 | ジョブの状態、実際の進捗、開始の時刻と始めた人、結果の件数。キャンセル（できる場合だけ）、結果が不明の照会、取り込みの結果への移動。新しく届いた処理は件数のボタンで示す | `JobStatusList`、`JobStatusItem` |

モバイルでも、対応が必要な事項と今日の進捗が最初に来る（DOM の順と表示の順を同じにしている）。

## Registry の API

```tsx
<OperationalDashboard
  connection={{ status, checking, onCheck, lastConfirmedLabel }}       // useConnectivity
  updates={{ auto, onAutoChange, onRefresh, updatedLabel, refreshing }}
  services={{ status, data: { items: [{ id, label, health, impact }] }, … }}
  workload={{ status, data: { dayLabel, received, processed, pending, inReview, dailyTarget, businessHours, asOfLabel, days, jobs }, unavailable, … }}
  queue={{ status, data: { rows, total }, unavailable, … }}
  queueActions={{ presentation, reason, onApprove, onReject, onCheck }}
  jobs={{ status, data: { items }, unavailable, … }}
  held={{ queue: { count, onShow }, jobs: { count, onShow } }}
  focusJob={{ id, status: "found" | "missing" }}
/>
```

| 型 | 内容 |
| --- | --- |
| `OperationalRegion<T>` | `DashboardRegionData<T>` に `unavailable`（その領域が使う機能の障害）を加えたもの。障害の間は、その領域の内容を示さず、障害を示す |
| `OperationalWorkload` | 業務の実績（`processed`）と、ジョブの件数（`jobs`）を別の項目で持つ。`dailyTarget` の `null` は目標なし（0 ではない） |
| `QueueRow` | `processedLabel`（この画面を開いた後に処理された。行を消さずに結果を示す）、`operation`（`saving`、`unknown`、`checking`、`failed`） |
| `OperationalJob` | `state` は示す状態（`displayJobState` の結果）。`onCancel` はキャンセルできる場合だけ渡す。`check` は結果が不明の照会 |
| `queueActions.onReject` | 確認の Dialog から呼ぶ。結果が不明の場合は `{ unknown }` を返す（Dialog は再実行のボタンを置かない） |

## 使用条件

- 業務の処理を進める画面に使う。経営の判断は [Strategic Dashboard](strategic-dashboard.md)。
- 更新の頻度、接続の確認、障害の監視、ジョブの実行は製品が決める。この Page は、渡された状態を示す。
- 独立した Job History の画面は作らない（ジョブの一覧はこの Page の詳細の領域）。

## 状態

| 状態 | 表示 |
| --- | --- |
| 接続を確認していない（unknown、connecting） | 「接続を確認しています」。「対応が必要な事項はありません」と示さない |
| 切断（offline） | 重大な事項「サービスに接続できません」と「再接続を試す」。承認、却下、照会、キャンセルの操作を止める。回復したら、認可と各領域を取得し直す（更新の要求は送り直さない） |
| 機能の障害（outage、maintenance） | その機能を使う領域だけに「申込：停止中」と、ほかの領域が使えること。対応が必要な事項にも示す |
| 機能の状態を取得できない | 対応が必要な事項の領域に warning を示し、接続と処理の状況から分かる事項は示し続ける |
| 結果が不明のジョブ | 「結果を確認できません」。失敗と示さない。「結果を照会」は `jobs.get`（再実行しない）。照会の結果（「10:00 に照会しました。まだ結果を確認できません。」）を示す |
| キャンセルを要求した | 「キャンセルを要求しました」（停止の確認ではない）。サーバーが停止を確かめたら「キャンセルしました」 |
| 申込の処理の結果が不明 | 「処理されたかを確認できません。もう一度処理せずに、結果を照会してください。」と「処理されたかを照会」（同じ `operationId` で `operations.status`）。承認と却下のボタンを置かない |
| 新しく届いた申込、処理 | 一覧へすぐに差し込まず、「新しい申込を表示（1件）」。押したときに加え、加えた項目の操作へフォーカスを移す。表示中の行の値（処理済み）はその場で書き換える |
| 自動の更新を止めた | 知らせを受けても取得しない。「最新の情報に更新」で取得する |
| 処理の権限がない | 承認と却下を Focusable Disabled にし、理由を一覧の下に 1 回だけ示す（`RestrictedAction`） |
| 指定された処理がない | 「指定された処理は見つかりません。削除されたか、この組織の処理ではありません。」 |

## レスポンシブ

- 最大幅 1440px。1 列の縦の流れで、狭い画面でも順は同じ。
- 申込の行の操作は、狭い幅では行の内容の下に折り返す。ページの横のスクロールはない（320px で検品）。

## アクセシビリティ

- 対応が必要な事項は、色とアイコンだけでなく「重大」「注意」の文字で示す。
- 申込の処理の結果は `role="status"`、結果が不明と失敗は `role="alert"`。ジョブの状態の変化は `JobStatusList` の読み上げの領域で 1 回だけ伝える。
- 却下の確認は Alert Dialog（初期フォーカスはキャンセル）。
- 新着を加えたときは、押したボタンがなくなるため、加えた項目の操作へフォーカスを移す（body に落とさない）。新着が届いただけでは、フォーカスと位置を動かさない。

## 接続の契約（プレビュー）

| 事項 | 方式 |
| --- | --- |
| 認可 | `useAccess`。閲覧は `resolveContentAccess(access, { view: ["analytics.view", "applications.view"] })`。処理は実行の直前に `decideAccess(access.latest(), { permissions: ["applications.process"] })`、キャンセルは `imports.run` |
| 接続 | `useConnectivity({ probe: system.probe, retry: { maxAttempts: 1 } })`。`system` の知らせで確かめ直す。1 回の失敗で切断として示し、利用者が「再接続を試す」を押すか、接続の変化の知らせで確かめ直す |
| 機能の状態 | `system.status`。`outage`、`maintenance` の機能を使う領域は、要求を送らない（模擬のサービスは応答しないため） |
| 取得 | `analytics.operations`、`applications.list`、`jobs.list`。業務データとジョブの知らせで取得し直す（自動の更新を止めた間は取得しない） |
| 申込の処理 | `applications.decide`（`operationId` を申込ごとに 1 つ作り、結果が確定するまで保持する。`expectedVersion` を渡す）。結果が不明は `operations.status` で照会する。`applied` は処理済み、`rejected` は処理されていない、`not-found` は届いていない（同じ `operationId` でもう一度処理できる） |
| ジョブ | `jobs.cancel`（取り込みで、始めた本人か所有者だけ。サーバーも拒否する）。結果が不明は `jobs.get` で照会する |
| 移動 | 取り込みのジョブは `workflow.import`（`jobId`）。申込の顧客は `data.detail`（`customerId`） |

## アンチパターン

| 避ける | 理由 | この Page の方式 |
| --- | --- | --- |
| 接続を確認する前に「問題はありません」と示す | 確認していない状態を正常と誤認する | 確認するまで「分かりません」 |
| ジョブの件数を、業務の処理件数に含める | システムの処理は業務の実績ではない | 別の指標として示す |
| 処理した件数を、業務時間の経過で比べて「遅れ」と判定する | 処理は時間に比例しない | 目標、実績、経過を別に示し、目安は仮定と明記する |
| キャンセルの要求の直後に「キャンセルしました」と示す | 処理は止まっていない | `cancel-requested` |
| 結果が不明の処理に「再実行」を置く | 二重に処理される | 照会だけを置く |
| 新着を一覧の先頭に差し込む | 読んでいる位置とフォーカスが動く | 件数を示し、押したときに加える |
| 1 つの機能の障害で、画面全体をエラーにする | 使える業務まで止まる | 障害の機能の領域だけ |

## 製品の責務

更新の頻度と方式（ポーリング、通知）、接続の確認、障害の監視と通知、ジョブの実行と停止、申込の処理の規則と権限、業務時間と目標の設定。

## 検品

`preview/tests/pages-dashboard-operational.spec.ts`（Chromium と WebKit、Desktop と Mobile）、`pages-dashboard-ssr.spec.ts`。内容は [dashboard.md の「検品」](dashboard.md#検品)。
