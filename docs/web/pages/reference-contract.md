# Pages の共通の契約

20 種類の Reference Pages の担当（01〜07）と、Integration Review（08）が共有する、型、import path、route の ID、模擬の API、検品の方式をまとめる。Pages の分類と進め方は [overview.md](overview.md) にある。

- 状態：実装済み（2026-11-29）。20 種類の Page は含まない
- ブランチ：`feat/pages-foundation`。基点は `origin/main` の `aa8063c`（Patterns v0.1 の統合。PR #5）
- コード：`preview/src/reference/`（プレビュー専用。Registry には含めない。Registry から import しない）
- 検品：`npm run test:pages`（`preview/tests/pages-*.spec.ts`）
- 後続の担当（01〜08）が最初に読む要点は、[19 章「後続の担当への引き継ぎ」](#19-後続の担当への引き継ぎ)にまとめている

指示書と、Patterns v0.1 の確定した仕様が異なる場合は、確定した仕様（[Patterns Integration Review](../patterns/integration-review.md)）を優先している。この資料は、確定した仕様の hook と API を、Pages でどう接続するかを定める。確定した仕様そのものは変えていない。

## 1. import path

後続の担当は、次の 2 つの入口だけから import する（個別のファイルを直接 import しない）。

| 入口 | 内容 | React |
| --- | --- | --- |
| `preview/src/reference`（`index.ts`） | 型、fixture、模擬のバックエンド、集計、route、結果の変換 | 使わない（Node.js の単体の検品から読み込める） |
| `preview/src/reference/adapter`（`adapter/index.ts`） | Provider、セッション、ルーター、個別のプレビューの枠、検証用の操作 | 使う |

```ts
// preview/src/reference/pages/<グループ>/ のファイルから
import { createOperationId, toFormSaveResult, type CustomerRow, type RequestScope } from "../.."
import { ReferencePreview, useAccessSignal, type ReferencePageContext } from "../../adapter"
// preview/tests/ のファイルから
import { createReferenceBackend, WORKSPACE_HQ } from "../src/reference"
```

| ファイル（`preview/src/reference/`） | 内容 |
| --- | --- |
| `model.ts` | 業務モデルの型、権限の一覧、スコープのキー |
| `fixture.ts` | 種付きの初期のデータの生成（`createReferenceFixture`）、契約プラン、検証用の利用者 |
| `clock.ts`、`dates.ts` | 模擬の時計、日付の計算 |
| `metrics.ts` | 集計の業務ルール（指標の定義と計算） |
| `results.ts`、`pattern-adapters.ts` | 要求の結果の型と例外、Registry の hook が受け取る形への変換 |
| `transport.ts`、`core.ts` | 通信の模擬（保留、失敗）、認証・認可・スコープの検証、冪等な変更、業務イベントと通知 |
| `services/*.ts` | 模擬の API（認証、顧客と契約、分析、取り込みとジョブ、メンバーとロール、設定、通知、初回のセットアップ） |
| `backend.ts` | `createReferenceBackend`（`api`、`control`、`clock`、`subscribe`、`demo`） |
| `routes.ts` | 20 種類の移動先の定義と、URL との変換 |
| `samples.ts` | 取り込みの検証用の、小さなサンプルの CSV |
| `adapter/` | React の接続 |
| `pages/<グループ>/` | 各担当の、個別のプレビューと `catalog.ts`（担当ごとに編集する） |
| `pages/foundation/` | 共通の基盤の検証画面（`foundation-page.tsx`。接続の例）と、枠とルーターの検品用の画面（`harness-page.tsx`） |

## 2. 業務モデル

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-data-model-dark.svg">
  <img alt="共通の業務モデル。利用者は組織をまたぐ。組織は、データと認可の境界で、メンバー、ロール、招待、設定、顧客、契約、目標、申込、ジョブ、業務イベント、通知を持つ。顧客は複数の契約を持つ。集計（MRR、契約企業数、解約）は、契約から計算する。申込は顧客を任意で参照し、ジョブは取り込みで顧客を登録し、業務イベントは顧客と契約を対象として発生した時点の値を保存し、通知は業務イベントと宛先の組に 1 件だけ作る。" src="../../diagrams/pages-data-model-light.svg">
</picture>

| 型（`model.ts`） | 意味 | 注意 |
| --- | --- | --- |
| `Workspace` | 組織。データと認可の境界 | 画面の文言では「組織」と書く。タイムゾーン、週の始まり、会計年度の開始月、業務時間、プランごとの原価率を持つ |
| `User` | 利用者（アカウント）。複数の組織に所属できる | 個人の表示の設定は、利用者の単位 |
| `Member`、`Role`、`Invitation` | 組織での所属、ロール（権限の集合）、招待 | ロールは製品のデータであり、Registry はロールの名前と権限を固定しない。`kind` が `system` のロールは読み取り専用 |
| `Customer` | 顧客（取引先の企業） | `status` は記録の状態（`active`、`archived`）。契約の状態ではない。`restricted` は閲覧を限った顧客。担当者（`ownerId`）は、その顧客を閲覧できる有効なメンバーだけ |
| `Contract` | 契約。月額の変更の履歴（`segments`）を持つ | `startDate` の日から有効で、`endDate` の日から無効（半開区間）。未来の `endDate` は解約の予定。登録、プランの変更、解約の日付は、今日の 31 日前から 1 年後まで |
| `Application` | 申込。業務の処理の対象 | 業務の実績（処理した件数）は、この記録から数える |
| `Job` | システムの処理（取り込み、請求データの作成、レポート） | 状態は Registry の `JobState`。ジョブの件数は、業務の実績ではない |
| `Target` | 目標（月の売上、月末の MRR、解約率の上限、1 日の処理件数） | 設定のない期間は、記録がない（欠損）。値 0 は「0 を目標にする」設定 |
| `BusinessEvent` | 業務イベント（業務の履歴と監査の記録） | `summary`、`changes`、`target.label`、`actorName` は、発生した時点の値。後から書き換えない |
| `NotificationRecord` | 通知 | `eventId` と宛先の組に 1 件。`read`（閲覧の状態）は、業務の対応の状態とは別 |
| `TargetRef` | 通知と業務イベントの対象 | 種類（`customer`、`contract`、`job`、`member`、`role`、`application`、`settings`）、ID、発生した時点の名前（`label`）。`job` は種類（`jobKind`）、`contract` は顧客の ID を持つ |

顧客と契約は別の entity で、ライフサイクルも別である。

- 顧客の登録、変更、アーカイブ、取り込みは、契約を変えない。MRR、契約企業数、解約は変わらない。
- 契約の登録、プランと席数の変更、解約だけが、集計を変える。
- 1 つの顧客が複数の契約を持つ。契約の 1 件を解約しても、ほかの契約が有効な顧客は、解約した企業に数えない。
- 契約の記録がある顧客は、削除できない（過去の集計が変わるため。`has-contracts`）。アーカイブはできる。

### ID と版

- ID は、種類ごとの接頭辞と連番である：`ws_`（組織）、`usr_`、`mem_`、`rol_`、`inv_`、`cus_`、`con_`、`app_`、`job_`、`ntf_`、`evt_`。種付きの記録と、実行時に登録した記録が、同じ規則で採番される（毎回同じ結果になる）。
- `version`：1 つの記録が変わるたびに 1 増える。変更の要求は `expectedVersion` を渡し、一致しなければ競合として拒否される。
- `authzRevision`：組織の認可（メンバーのロール、ロールの権限、所属の状態）が変わるたびに 1 増える。データの版とは連動しない。
- `dataVersion`：組織の業務データが変わるたびに 1 増える。集計の応答の `meta` に含まれる。

### fixture の制約

`createReferenceFixture({ seed })` は、1 つの乱数の種から、決まった手順ですべてのデータを作る。同じ種からは、毎回同じデータになる。呼ぶたびに、独立した新しいオブジェクトを返す。

- 既定の種（`REFERENCE_SEED`）と基準日は、Data Analysis の検証画面と同じである。契約の記録は、既存の生成器（`preview/src/data/data-analysis/subscriptions.ts` の `generateAccounts`）を使う。生成器の 1 件の記録（企業と契約が 1 対 1）を、顧客 1 件と契約 1 件に分け、追加の契約、解約の後の再契約、契約のない顧客を加えている。
- 生成器への変更は、乱数の種と基準日を引数にしたこと（`generateAccounts({ seed, today })`）と、プランの月額の定数の export だけである。既定の引数の結果（Data Analysis の検証画面のデータ）は変わらない。
- 集計の関数は、既存の `subscriptions.ts` のものを使っていない。既存の関数は、モジュールの固定のデータと固定の基準日に結び付いている。共通の基盤では、変更の後のデータと、模擬の時計の今日で計算し直す必要があるため、同じ業務ルールを `metrics.ts` に書いた。
- 顧客は 1 つの組織だけに属する。地域が九州・沖縄の顧客は「九州支店」、それ以外は「本社営業部」に属する（Data Analysis の検証画面では、本社がすべての地域を含んでいた。共通の基盤では、組織の間でデータを重ねない）。
- 閲覧を限った顧客の担当者は、`customers.view-restricted` の権限を持つメンバーだけである（担当者が、自分の担当の顧客を閲覧できない状態を作らない）。
- 招待のリンクの値（`Invitation.token`）は、乱数の種と番号から決まる（毎回同じ）が、招待の ID からは求められない（`inv-` と 16 桁の 16 進数）。検品は、値を組み立てずに、`control.data().invitations` か `control.outbox(email)` から読む。
- 下の表の値は、`pages-foundation-fixture.spec.ts` が検品で固定している（生成器、fixture、集計のどれかを変えると失敗する）。

既定の種の、初期の状態（2026 年 11 月 25 日 10:00、日本時間）：

| | 本社営業部（`ws_hq`） | 九州支店（`ws_kyushu`） |
| --- | --- | --- |
| 組織の契約プラン | ビジネス（ロールの作成と変更ができる） | スタンダード（ロールの作成と変更ができない） |
| 顧客 | 961 件（有効 937、アーカイブ済み 24） | 69 件（有効 69） |
| 閲覧を限った顧客 | 59 件 | 3 件 |
| 契約のない顧客 | 36 件（うち、取り込みで登録した顧客 20 件） | 8 件（うち、取り込みで登録した顧客 6 件） |
| 契約 | 1,005 件（複数の契約を持つ顧客 80 件） | 66 件（同 5 件） |
| 今日の契約企業数、契約数、MRR | 618 社、660 件、97,430,000 円 | 52 社、54 件、7,288,600 円 |
| 原価率の設定 | あり（粗利を算出できる） | なし（粗利と粗利率は欠損） |
| 目標 | 売上（2024 年 1 月〜）、月末の MRR と解約率の上限（2026 年度）、1 日の処理件数 12 件 | 売上（2026 年 4 月〜）だけ |
| 申込 | 68 件（未処理 7 件） | 10 件（未処理 5 件） |
| ジョブ | 5 件（一部失敗、完了、処理中、待機中、結果不明） | 1 件（完了） |

検証用の利用者（`demoAccounts`。パスワードはすべて `DEMO_PASSWORD`。実際の認証情報ではなく、画面に示してよい）：

| 利用者 | 本社営業部 | 九州支店 | 備考 |
| --- | --- | --- | --- |
| 佐藤 花子（`usr_sato`） | 所有者 | 閲覧者 | 組織ごとにロールが異なる |
| 鈴木 一郎（`usr_suzuki`） | 管理者 | — | 多要素認証あり（コードは `DEMO_VERIFICATION_CODE`。先頭が 0） |
| 高橋 健（`usr_takahashi`） | メンバー | — | |
| 田中 美咲（`usr_tanaka`） | 閲覧者 | — | |
| 伊藤 大輔（`usr_ito`） | 営業リーダー（組織が作ったロール） | メンバー | |
| 小林 直樹（`usr_kobayashi`） | メンバー（利用を停止） | — | 検証用の利用者の一覧には含めていない |
| 渡辺 さくら（`usr_watanabe`）、山本 翔（`usr_yamamoto`） | — | 所有者、メンバー | |
| 中村 葵（`usr_nakamura`） | — | — | 組織に所属していない（初回のセットアップが必要） |

所有者、管理者、メンバー、閲覧者は例である。権限の一覧（`permissionAreas`。業務の領域 × 操作）も製品のデータで、存在する組み合わせだけを定義している。前提の権限（`requires`）を満たさない組み合わせは、模擬のサービスが保存を拒否する。

## 3. 模擬の時計と日付

- 業務の時刻（登録日時、通知の発生時刻、セッションと確認コードの期限、ジョブの進行、集計の「今日」）は、すべて模擬の時計（`backend.clock`）から求める。実際の時刻を使わない。
- 初期時点は固定である：`REFERENCE_INITIAL_TIME`（2026-11-25 10:00:00、日本時間）。`clock.advance(ms)`、`clock.advanceTo(epochMs)` で進める。戻せない。
- 時間が進む検品は、実時間で待たない。`clock.advance` で進める（ジョブは `JOB_STEP_MS` ごとに進む）。個別のプレビューで、実時間に合わせて進めたい場合だけ、`ReferencePreview` の `followRealTime` を使う。
- 応答の遅延（`control.latency`）は通信の模擬で、実時間のタイマーを使う。`createReferenceBackend` の既定は 0（タイマーを使わない）、`ReferencePreview` の既定は 120ms である。応答の順序は、遅延ではなく、保留と解放で決める（7 章）。
- 日付だけの値は `"YYYY-MM-DD"` の文字列で受け渡す。時刻から日付を求めるときは、組織のタイムゾーンを使う（`dateStringIn`）。
- 集計の文脈（`api.analytics.context` と、集計の応答の `meta`）は、タイムゾーン、週の始まり、会計年度の開始月、今日、集計済みの時刻（`asOf`）、取得した時刻（`fetchedAt`）を返す。`toPeriodContext` で、Registry の `PeriodContext` にする。
- 種付きの 2 つの組織は、日本時間、月曜始まり、会計年度は 4 月始まりである。組織の設定で変えると、集計の文脈が変わる。

## 4. スコープ

| 値 | 作り方 | 使う場所 |
| --- | --- | --- |
| 要求のスコープ（`RequestScope`） | `{ userId, workspaceId }` | 模擬の API のすべての要求の第 1 引数。操作を始めた時点の利用者と組織 |
| 画面のスコープのキー | `referenceScopeKey(scope)`（`usr_sato@ws_hq`） | `useAccess`、`useScopeGuard`、`useFormState`、`useBulkSelection` の `scopeKey`、画面とフォームの `key` |
| 取得したデータのスコープのキー | `referenceDataScopeKey({ ...scope, authzRevision })` | `useBrowseData`、`useNotificationFeed` の `scopeKey`、一覧の記録（`initialData.scope`、`router.records`） |

- 画面とフォームの `key` には、認可の版を含めない（権限の変更だけで、関係のない未保存の変更を失わないため）。取得したデータのスコープには、認可の版を含める（認可が変わったら、前の認可で取得したデータを表示しない）。
- 模擬のサービスは、要求ごとに、セッションの利用者と要求の `userId` の一致、組織への有効な所属、権限、対象の組織、版を確かめる（5 章、6 章）。UI での非表示と無効化は、この検証の代わりにならない。
- ほかの組織の ID と、閲覧を限った顧客（権限がない場合）は、「見つかりません」として扱う（取得は `null`、変更は `not-found`）。存在を知らせない。
- 処理済みの要求の結果（同じ `operationId` の再送信への応答）は、同じ利用者、同じ組織、同じ種類、同じ内容の要求にだけ返す。組織を切り替えた後に、前の組織で処理した結果を成功として返さない（6 章）。
- 知らせ（`backend.subscribe`）は内容を含まない。知らせを受けた画面は、現在のスコープで取得し直す。通知の内容は、`api.notifications.subscribe(scope, listener)` で、購読したセッションの利用者と組織あてのものだけが届く。

## 5. 認証と認可

- `api.auth.session()` が、現在のセッション（利用者、所属している組織、`needsSetup`）を返す。ログインしていない場合は `null`。
- セッションは模擬の時計で 8 時間（`SESSION_TTL_MS`）。期限切れ、失効、別の利用者でのログインの後の要求は、認証の失効として拒否する（取得は 401 の例外、変更は `rejected` の `unauthenticated`）。
- `api.access.get(scope)` が、現在の認可（`permissions`、`features`、`revision`、ロール）を返す。応答の `scope` は `referenceScopeKey(scope)` と一致する。`useAccess` の `fetcher` に渡す。
- 認可が変わると、`access` の知らせが届く。`useAccessSignal(workspaceId)` の値を `useAccess` の `revision` に渡すと、取得し直す。
- 閲覧は `resolveContentAccess`、操作は実行の直前に `decideAccess(access.latest(), …)` で判断する（Patterns の確定した仕様）。認可の失効と、別の利用者への切り替えは、`releaseAll()` の後に移動する（`ReferencePreview` が行う）。
- 契約プランの機能（`features`）は、認可とは別である。九州支店では、ロールの作成と変更が `entitlement` で拒否される。
- 重要な操作（所有者のロールの付与と解除、パスワードの変更）は、直近の再認証（`api.auth.reauthenticate`。10 分）が必要で、なければ `reauthentication-required` で拒否する。再認証は、セッションを変えない（未保存の入力を捨てる理由にならない）。
- 認証の画面は、アカウントの存在を応答から区別できない（ログインの失敗、登録、再設定の申請は、登録の有無で応答を変えない）。パスワードと確認コードは、要求の記録に残さない。URL にも含めない。
- 確認コードと招待のリンクは、模擬の送信の記録にだけ残る（`backend.demo.lastMessage(email)`、`control.outbox()`）。実際のメールは送らない。画面は、模擬であることを明記し、実際の認証情報の入力を求めない。
- 招待のリンクの値（`token`）と、パスワードの再設定の手続きの値（`ticket`）は、持っていることが資格になる値である。連番ではない、推測できない値にしている。招待による登録は、招待のリンクの値を持つことを、メールアドレスの確認として扱う。

### サーバーが応答から除くもの

権限のない利用者には、値そのものを返さない（UI で隠すだけにしない）。Page は、`null`（確認できない）と、0 件や「契約なし」を区別して表示する。

| 対象 | 必要な権限 | 権限がない場合 |
| --- | --- | --- |
| 閲覧を限った顧客（`restricted`） | `customers.view-restricted` | 一覧、詳細、明細、書き出し、一括操作の対象、重複の確認に含めない。ID を指定した取得は `null`、変更は `not-found` |
| 顧客の、契約から求めた項目（`CustomerRow` の `standing`、`mrr`、`activeContracts`、`planIds`）と、詳細の契約の一覧 | `contracts.view` | `null` を返す。契約の状態とプランでの絞り込み、月額と契約の状態での並べ替えは、403（`missing-permission`）で拒否する（黙って別の条件にしない） |
| 業務の履歴（`customers.activity`）の、契約の業務イベント（月額、プラン、解約の理由を含む） | `contracts.view` | 顧客の業務イベントだけを返す |
| 通知 | 宛先が、対象を閲覧できること | 作らない（閲覧を限った顧客の通知を、閲覧できない宛先に作らない。契約の通知は、`contracts.view` のない宛先に作らない） |
| 取り込みの行の結果 | 始めた利用者が、重複した既存の顧客を閲覧できること | その顧客の ID を結果に含めない。上書きを選んでいても、更新しない（行は、登録できなかった行になる） |
| 分析の明細（`analytics.details`） | `customers.view-restricted` | 行を含めない（`hiddenCount`）。集計値には含まれる（9 章） |

### サーバーが拒否する規則

模擬のサービスが、UI の状態にかかわらず拒否する規則（Administration）：

| 規則 | `code` |
| --- | --- |
| 自分のロールは変更できない。自分が持つロールの権限は変更できない | `self-role-change`、`own-role` |
| 所有者のロールの付与と解除は、所有者だけができる | `owner-required` |
| 最後の所有者のロールの変更、利用の停止、所属の解除はできない | `last-owner` |
| 自分が持たない権限を含むロールを、付与・作成・変更できない（所有者を除く） | `escalation` |
| 標準のロールは変更・削除できない | `system-role` |
| 使用中のロールは、移行先を指定した場合だけ削除できる | `role-in-use` |
| 前提の権限が足りない組み合わせは保存できない | `missing-requirements` |
| 影響を確かめた後で、影響を受けるメンバーが変わったロールの変更（件数が同じでも拒否する） | `impact-changed` |
| メンバーと同じメールアドレス、招待中のメールアドレスは招待できない。期限が切れた招待の送り直しでも同じ | `duplicate-member`、`duplicate-invitation` |
| すでに所属している組織の招待は、受け入れられない（所属を 2 件にしない） | `duplicate-member` |

組織からの除外（`members.remove`）は、アカウントの削除ではない。利用者のアカウントと、ほかの組織の所属は残る。

そのほかの規則：

| 規則 | `code` など |
| --- | --- |
| 顧客の担当者にできるのは、その顧客を閲覧できる有効なメンバーだけ（選べるメンバーは `customers.owners`。`canViewRestricted` が false のメンバーは、閲覧を限った顧客の担当者にできない） | `validation` |
| 取り込みの開始には `imports.run` と `customers.create`、上書き（`duplicates: "overwrite"`）には `customers.edit` も必要。行の処理は、始めた利用者の、処理の時点の権限で行う（開始の後に権限を失うと、残りの行を処理しない） | `missing-permission` |
| ジョブのキャンセルは、始めた利用者か所有者だけができる。取り込みではないジョブと、始めた利用者のないジョブ（システムの処理）は、キャンセルできない。終了したジョブもキャンセルできない | `not-job-owner`、`job-not-cancellable`、`job-not-active` |
| 契約の登録、プランの変更、解約の日付は、今日の 31 日前から 1 年後まで（それより前の月の集計値は、契約の操作では変わらない） | `validation` |
| 再設定の確認コードは 1 回だけ使える（2 回目の照合は `used`）。照合に成功すると、そのメールアドレスの前の手続き（`ticket`）を無効にする。再設定が終わると、残りの手続きもすべて無効になる（`resetPassword` は `expired`） | 認証の応答の `status` |
| 組織の標準の通知の設定（`settings.setNotificationDefault`）は、項目ごとの版を `ifMatch` で照合する | `version-mismatch`（`conflict`） |

## 6. 要求の結果

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-request-result-dark.svg">
  <img alt="変更の要求は、受け付け、検証（セッション、所属、権限、対象の組織、版）、実行、応答の順に処理される。呼び出した側は、確定した失敗（戻り値 rejected。処理されていない）、成功（戻り値 succeeded）、複数の対象の結果（戻り値 batch。一部だけ成功した場合を含む）、結果が不明（例外。処理されたかはわからない）のどれかを受け取る。結果が不明の場合は、自動で再実行せず、同じ operationId と現在の認可で operations.status を照会する。照会の結果は、applied（処理されていた）、rejected（拒否されていた）、not-found（届いていない。もう一度送れる）のどれかになる。" src="../../diagrams/pages-request-result-light.svg">
</picture>

| 事象 | 模擬のサービスの表し方 |
| --- | --- |
| 成功 | 戻り値 `{ outcome: "succeeded", value, replayed }` |
| 確定した失敗（処理されていない） | 戻り値 `{ outcome: "rejected", reason, code, message, fieldErrors?, current? }`。`reason` は `invalid`、`forbidden`、`conflict`、`not-found`、`unauthenticated`、`precondition`、`failed` |
| 部分的な結果 | 戻り値 `{ outcome: "batch", summary, items }`（一括操作、複数の設定の保存）。`items` に対象ごとの結果 |
| 結果が不明 | 例外。`ReferenceNetworkError`（応答が届かない）、`ReferenceRequestError` の `unavailable`（503）、`AbortError`（待機の中止） |

- 取得の要求（一覧、詳細、集計）は、確定した失敗も例外（`ReferenceRequestError`。401、403、422）で返す。存在しない対象は `null` を返す。
- 例外を受け取った変更の要求を、処理されなかったと断定しない。`classifyReferenceError(error)` と `isDefiniteFailure(error)` で区別する。
- 競合の `current` は、現在保存されている値と版である（閲覧できる場合だけ）。最新の内容を示し、利用者が選んだ値で、新しい版を付けて保存し直す。

### operationId（冪等キー）と照会

- 変更の要求は `{ operationId }` を必ず渡す。`createOperationId()` で、要求の内容を決めた時点で 1 回作る。
- 同じ内容の再送信（結果が不明の後の再実行）には、同じ `operationId` を使う。処理済みの場合、模擬のサービスは処理し直さずに、前の結果を `replayed: true` で返す。
- 内容を変えた要求には、新しい `operationId` を作る。処理済みの `operationId` を、別の内容、別の種類、別の利用者、別の組織の要求に使うと、`operation-id-reused` で拒否する（前の結果を、別の要求の結果として返さない）。
- 処理済み（`applied`）の記録は、後の要求で書き換わらない。拒否された要求は副作用がないため、同じ `operationId` でも処理し直す。
- 前の結果を返す前に、現在のセッションを確かめる（組織に属さない要求も同じ）。
- 結果が不明の要求は、`api.operations.status(scope, operationId)` で照会する。応答の `state` は、`applied`（処理されていた。そのときの応答 `result` つき）、`rejected`、`not-found`（サーバーが受け付けていない。同じ `operationId` でもう一度送ってよい）のどれかである。照会にも、現在のセッション、スコープ、処理に必要だった権限が必要である。
- 組織に属さない要求（プロフィール、個人の設定、組織の作成）は、`api.operations.status({ userId }, operationId)` で照会する。
- 結果が確定したら（成功、確定した失敗、照会の `applied` と `rejected`）、次の要求には新しい `operationId` を使う。`not-found` の場合だけ、同じ `operationId` で送り直す。

### Registry の hook への変換

| 模擬のサービスの結果 | `useFormState` | `useInstantSettings`、`useSettingsForm`、`useInstantSave` | `useBulkAction` |
| --- | --- | --- | --- |
| 変換 | `toFormSaveResult(result)` | `unwrap(result)`（確定した失敗は例外） | `toBulkItemResults(result)` |
| `succeeded` | `success` | 値（版つきは `withVersion`） | 行の `succeeded` |
| `rejected`：`invalid`、`precondition` | `invalid`（項目のエラー、またはフォームの文） | `invalid` | 行の `failed` |
| `rejected`：`conflict` | `invalid`（フォームの文。入力は残る） | `conflict` | 行の `failed` |
| `rejected`：`forbidden`、`unauthenticated`、`not-found`、`failed` | `failed` | `forbidden`、`failed` | 行の `failed`（再試行しない） |
| 例外（応答が届かない、503、中止） | そのまま投げる（hook が `unknown` にする） | そのまま投げる（`unknown`、`aborted`） | そのまま投げる（`unknown`） |

`ReferenceRequestError` の `status`、`code`、`outcome` は、Settings の `classifySaveError` がそのまま分類できる値にしている。

```tsx
// 編集のフォーム（useFormState の save）。応答が届かなかった場合の例外は捕まえない（hook が結果不明として扱う）。
// operationId は、要求の内容を決めた時点で 1 回作る（描画のたびに作らない）。結果が確定するまで、同じ値を使う
const operation = useRef<string | null>(null)
const save = async (values: CustomerValues) => {
  operation.current ??= createOperationId()
  const result = await backend.api.customers.update(scope, { id, expectedVersion: version, patch: values }, { operationId: operation.current })
  // ここに来るのは、結果が確定した場合（成功、確定した失敗）だけである。次の保存は、別の要求
  operation.current = null
  if (result.outcome === "succeeded") setVersion(result.value.version)
  return toFormSaveResult(result)
}
// 結果不明（save が例外を投げた）の後の照会。operation.current は、照会が終わるまで保持している
const confirm = async () => {
  const status = await backend.api.operations.status(scope, operation.current!)
  // applied（保存されていた）と rejected（拒否されていた）：結果が確定した。次の保存は、別の要求
  // not-found（届いていない）：同じ operationId のまま、もう一度送れる
  if (status.state !== "not-found") operation.current = null
  return status
}
```

結果が不明の場合の画面の流れ（同じ `operationId` を保持し、「登録されたかを確認」で照会する）の、動く例は `pages/foundation/foundation-page.tsx` にある。

## 7. シナリオの制御（control）

`backend.control` は、検証用の操作と検品だけが使う（製品の UI から呼ばない）。個別のプレビューでは、表示中のバックエンドが `window.__fdReference` にある。

| 操作 | 内容 |
| --- | --- |
| `hold(kind, stage)`、`unhold(kind)`、`release(filter)`、`held()` | その種類の要求を保留し、解放する。`before-respond`（既定）は実行した後で応答を保留する。`before-execute` は実行そのものを保留する（解放した順に実行される）。保留した要求は `AbortSignal` に従わない |
| `failNext(kind, mode, times)`、`failAlways(kind, mode)` | 失敗を起こす。`network-before`（届かない。処理されない）、`network-after`（処理された後で応答が届かない）、`unavailable`（503）、`rejected`、`conflict`、`forbidden`、`invalid` |
| `setConnection(online)`、`setServiceHealth(component, health)`、`health(component)` | オフラインと復旧（画面へ知らせる）、機能ごとの障害（`outage`、`maintenance` の間、その機能の要求は応答しない）、機能の現在の状態 |
| `signInAs(userId)`、`expireSession()`、`clearRecentAuthentication()` | 別の利用者への切り替え、セッションの失効、再認証の記録の消去 |
| `setMemberRole`、`setMemberStatus`、`setRolePermissions` | ほかの管理者による認可の変更（認可の版が進む） |
| `updateCustomer`、`deleteCustomer`、`setTarget`、`setCostRate`、`receiveApplications`、`pushNotification`、`redeliverNotification`、`setJobState` | ほかの利用者による業務データの変更、目標 0 と欠損、新着の通知、同じイベントの再配信（通知は増えない）、ジョブの状態の変更（処理中のほかの取り込みの入力は保つ） |
| `setHiddenCountPolicy(policy)` | 閲覧できない明細の件数を応答に含めるか（`hide` の場合、`hiddenCount` は常に `null`） |
| `customers.setItemOutcome`、`imports.rowOutcomes`、`imports.unknownApplied`、`imports.responseMode`、`settings.setKeyOutcome` | 一括操作、取り込み、複数の設定の保存の、対象ごとの結果（失敗、結果不明、件数の欠落） |
| `requests(kind)`、`operations()`、`outbox(email)`、`data()`、`snapshot()` | 受け付けた要求、処理した要求、模擬の送信、現在のデータ（検品用。画面の表示に使わない） |
| `reset()` | 初期の状態に戻す（データ、時計、セッション、要求の記録、失敗と保留の設定）。検証用の UI と検品だけが呼ぶ |

要求の種類（`kind`）は、`<サービス>.<操作>` の形である（`customers.list`、`customers.update`、`contracts.create`、`analytics.values`、`imports.start`、`settings.preferences.set`、`notifications.set-read`、`auth.sign-in` など）。`control.requests()` で確かめられる。

```ts
// 検品：A → B → A。応答の順序は、保留と解放で決める（遅延を長くしない）
await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
// …組織を切り替える…
await page.evaluate(() => window.__fdReference!.control.release({ workspaceId: "ws_kyushu" }))
```

## 8. 模擬の API

すべて `backend.api` の下にある。第 1 引数は `RequestScope`（認証と、組織に属さない設定を除く）。取得は `{ signal }`、変更は `{ operationId, signal? }` を最後の引数に取る。

| サービス | 主な操作 | 主な担当 |
| --- | --- | --- |
| `auth` | `session`、`signIn`、`verifyMfa`、`resendMfa`、`signOut`、`reauthenticate`、`changePassword`、`invitation`、`signUp`、`verifyEmail`、`resendVerification`、`acceptInvitation`、`requestRecovery`、`verifyRecoveryCode`、`resetPassword` | 06、05 |
| `access` | `get` | すべて |
| `customers` | `list`、`matchingIds`、`get`、`states`、`checkName`、`owners`、`activity`、`create`、`update`、`deletionImpact`、`archive`、`restore`、`delete`、`bulk`、`export` | 02、04 |
| `contracts` | `list`、`create`、`changePlan`、`cancel` | 04、02 |
| `analytics` | `context`、`values`、`series`、`breakdown`、`bridge`、`details`、`targets`、`operations` | 01、03 |
| `imports` | `validate`、`start`、`get`、`retryFailed` | 04 |
| `jobs`、`applications` | `list`、`get`、`cancel`／`list`、`decide` | 01、04 |
| `members` | `list`、`impact`、`invite`、`revokeInvitation`、`resendInvitation`、`changeRole`、`bulkChangeRole`、`deactivate`、`reactivate`、`remove` | 07 |
| `roles` | `list`、`get`、`impact`、`create`、`update`、`delete` | 07 |
| `settings` | `getProfile`、`updateProfile`、`getPreferences`、`setPreference`、`getOrganization`、`updateOrganization`、`setPolicy`、`setNotificationDefault`、`getNotifications`、`setNotificationChannel`、`setNotificationChannels`、`updateNotificationSchedule` | 05 |
| `notifications` | `list`、`setRead`、`markAllRead`、`subscribe` | 08、05 |
| `onboarding` | `createWorkspace`、`checklist`、`setChecklistVisibility` | 06 |
| `system` | `status`、`probe` | 01、08 |
| `operations` | `status` | すべて |

担当ごとの要点：

- **01 Dashboard**：KPI、推移、内訳、MRR の増減は `analytics.values`、`series`、`breakdown`、`bridge`。目標は `analytics.targets`（欠損は `null`）。業務の実績（申込の処理件数）とジョブの件数は `analytics.operations` が別の項目で返す。ジョブの一覧は `jobs.list`、結果不明のジョブの確認は `jobs.get`（再実行ではなく照会）。キャンセルは `jobs.cancel`（応答は要求の受け付けで、停止の確認ではない。できる人とできるジョブは 5 章の表）。新着の保留は、`useDataSignal` の知らせを受けて、画面が取得し直す時期を決める。プランで絞った MRR の増減は、プランの変更による出入り（`transferIn`、`transferOut`）を、新規と解約とは別の項目で返す（9 章）。
- **02 Data Management**：一覧は `customers.list`（要求したページが最後のページより後の場合は、最後のページを `pageIndex` で返す）。`CustomerRow` の契約から求めた項目は、`contracts.view` がなければ `null` である（5 章の表。「確認できません」と、0 件や「契約なし」を区別して表示する）。全件の選択の対象は `customers.matchingIds` で固定する。一括操作は `customers.bulk`（対象の ID を渡す。検索条件を渡さない）、結果不明の対象は `customers.states` で照会する。書き出しは `customers.export`（選んだ ID か、検索条件のどちらか）。会社名の重複の確認は `customers.checkName`。担当者に選べるメンバーは `customers.owners`。業務の履歴は `customers.activity`。削除の前の影響は `customers.deletionImpact`。
- **03 Analytics**：期間と比較期間は、画面が Registry の `analysis-period.ts` で解決し、`"YYYY-MM-DD"` の期間を渡す。区間は `buildBuckets` で作って `analytics.series` に渡す。明細は `analytics.details` に、集計に使った指標、期間、条件をそのまま渡す。選んだ内訳の区分は、条件に混ぜずに `member: { dimension, keys }` で渡す（「その他」は、実際の区分の集合を渡す）。全体の条件と選んだ区分が重ならない場合、応答は `conflict: true`、`rows` は空、`value` は `null` になる（全件の明細にしない）。応答の `value` と `base` で、明細の件数と指標の母集団の違いを示す。閲覧を限った顧客の行は、権限がなければサーバーで除く（`hiddenCount`）。担当者の条件と内訳は、担当者が未設定の顧客を `UNASSIGNED_OWNER`（`"unassigned"`。表示は「未設定」）として扱う。不正な条件と期間は、422 で拒否する（黙って別の条件にしない）。
- **04 Workflows**：契約の登録は `contracts.create`（月額はサーバーが `quoteFee` で求める。`expectedCustomerVersion` で、手続きの途中の顧客の変更を検出する。開始日は、今日の 31 日前から 1 年後まで）。プランと月額の表示は `referencePlans` と `quoteFee`。取り込みは `imports.validate` → `imports.start` → `imports.get`（`reconcileImportResult` と `importOutcome` で照合する）→ `imports.retryFailed`（再試行できる確定した失敗だけ。行は、サーバーが保持している元の入力から決まる）。必要な権限と、閲覧できない顧客の扱いは 5 章の表。列の対応付けは `importFields` と Registry の `autoMapColumns`。サンプルは `sampleImportCsv`。
- **05 Settings**：保存の単位と hook の対応は `services/settings.ts` の冒頭の表にある。即時保存は `ifMatch` に最後に確認できた版を渡す（組織の標準の通知の設定 `setNotificationDefault` も、項目ごとの版を照合する）。通知の配信は、個人の値（`user`）と、実際に適用される値（`effective`）、強制（`enforced`、理由つき）を分けて返す。パスワードの変更は `auth.changePassword`（再認証が必要）。メールアドレスの変更、外部の認証、ファイルのアップロードは提供していない（偽の操作を置かない）。
- **06 Authentication & Onboarding**：ログインの後の復帰先は `parseReturnTo`（11 章）。組織に所属していない利用者（`needsSetup`）だけが Initial Setup へ進む。招待から登録した利用者は、既存の組織に参加し、Initial Setup を通らない。招待のリンクの値と再設定の手続きの値の扱いは 5 章。確認待ちのアカウントと同じメールアドレスで登録し直した場合は、最後の登録の内容（パスワード）を採用し、新しい確認コードを送る。Getting Started は `onboarding.checklist`（完了は実際のデータから求める。権限のない作業は `available: false`）。セッションを失ったときの再認証の画面は、`ReferencePreview` の `sessionLost` で接続する（12 章）。
- **07 Administration**：5 章の規則。影響の確認は `members.impact`、`roles.impact`（`impactKey` を `roles.update` の `expectedImpactKey` に渡す）。認可の変更は、`control.setMemberRole` などで外から起こせる。変更の結果は、対象の利用者の次の要求から反映される（Data Management と Analytics の保護の検品に使える）。メンバーの通知の移動先は、`admin.members` の `open`（簡易の詳細を開くメンバー）で対象を示す。

## 9. 集計の業務ルール

計算は `metrics.ts` にある。KPI、グラフ、比較値、内訳、明細は、同じ顧客と契約の記録から計算する。画面ごとに固定の数値を持たない。

| 規則 | 内容 |
| --- | --- |
| MRR（時点の値） | その日に有効な契約の月額の合計 |
| 期間の売上（累積の値） | 日ごとの MRR × 12 ÷ 365 の合計 |
| 契約数と契約企業数（時点の値） | 契約数は有効な契約の件数。契約企業数は、有効な契約を 1 件以上持つ顧客の数 |
| 解約した契約と解約した企業 | 契約は、`endDate` が期間に含まれる件数。企業は、有効な契約が 1 件以上から 0 件になった顧客の数（同じ日に別の契約が始まる場合は数えない） |
| 解約率 | 期間に解約した件数 ÷ 期間の初日の前日の件数。契約の解約率と、企業の解約率を分ける。分母が 0 の場合は `null` |
| 粗利と粗利率 | 売上 − 原価（月額 × 組織のプランごとの原価率）。原価率の設定がないプランの売上を含む場合は `null` |
| MRR の増減の内訳 | 期首 + 新規 + 移入 + 増額 − 減額 − 解約 − 移出 = 期末（顧客の単位。`analytics.bridge`）。移入（`transferIn`）と移出（`transferOut`）は、プランの条件で絞った場合だけ値を持つ。契約は続いているが、プランの変更で、条件の対象に入った月額と、対象から出た月額である（新規と解約に含めない）。プランの条件がなければ 0 |
| 契約の操作の日付 | 登録、プランの変更、解約の日付は、今日の 31 日前から 1 年後まで。それより前の月の集計値は、契約の操作では変わらない |
| データの範囲 | `dataStart`（2023-01-01）から今日まで。範囲の外を一部でも含む期間の値は `null`（0 にしない） |
| 業務の処理件数とジョブの件数 | 処理件数は、承認か却下を記録した申込の件数。ジョブの件数は、システムの処理の状態ごとの件数。別の指標 |

- 指標の定義は `metricCatalog` にある（`kind`：`point`、`cumulative`、`ratio`。`additive`：内訳を足すと全体になるか）。時点の指標は「同じ時点」と、累積の指標は「同じ経過日数」などと比べる（Period Comparison の比較の方式を、指標の種類に合わせて選ぶ）。率と、重なりのある数（契約企業数など）は、内訳どうしを足し合わせない。
- 条件（`MetricFilters`）は、地域、プラン、契約期間、担当者。空の配列は「制限なし」（Registry の `scopeFilters` の契約と同じ）。組織の境界は条件ではなく、データの分割である（外せない）。
- 担当者の条件（`ownerIds`）には、担当者が未設定の顧客を表す `UNASSIGNED_OWNER`（`"unassigned"`）を含められる。担当者による内訳は、未設定の顧客がある場合に「未設定」の区分を含む（加算できる指標は、内訳の合計が全体と一致する）。
- 応答の `meta` は、実際に集計に使った期間と条件、タイムゾーン、週の始まり、会計年度の開始月、今日、集計済みの時刻、取得した時刻、データの版、認可の版を持つ。Drill-down は、`meta` の期間と条件を引き継ぐ。
- 閲覧を限った顧客の契約は、権限にかかわらず集計値に含まれる。明細の行は、権限がなければ含まれない。集計値の公開の範囲（少数の集計の単位からの推測など）は、Registry と共通の基盤では判断しない（[data-analysis.md の「集計値と権限」](../patterns/data-analysis.md)）。

## 10. 業務イベントと通知

- 業務イベントは、処理が成功した後にだけ記録する。失敗した処理、届かなかった要求は、イベントも通知も作らない。
- 通知は、業務イベントから作る。同じイベントと宛先の組からは 1 件だけ作る（再送信しても増えない）。
- 宛先のアプリ内の配信が無効な種類の通知は、作らない（通知の設定が、通知センターに反映される）。無効にできない通知（アプリ内のセキュリティの通知）と、組織のポリシーで強制された通知は、個人の設定で無効にできない。
- 宛先が、組織の有効なメンバーでない場合と、通知の対象を閲覧できない場合は、作らない（閲覧を限った顧客の名前を、閲覧できない宛先に知らせない。契約の通知は、`contracts.view` のある宛先だけに作る）。
- 通知の種類は、業務、処理の完了、セキュリティ、システム、製品のお知らせ。配信のチャネルは、アプリ内、メール、プッシュ通知（メールとプッシュ通知は模擬の設定だけで、配信しない）。

| 業務イベント | 通知の宛先 | 種類 |
| --- | --- | --- |
| 顧客の担当者の設定と変更 | 新しい担当者（操作した本人を除く） | 業務 |
| 契約の登録、解約 | 顧客の担当者（操作した本人を除く） | 業務 |
| 取り込みの終了（完了、一部失敗、失敗、結果不明、キャンセル） | 取り込みを始めた利用者 | 処理の完了 |
| ロールの変更、ロールの権限の変更、ロールの削除による移行 | 変更された利用者（操作した本人を除く） | セキュリティ |
| パスワードの変更 | 本人 | セキュリティ |

- 通知の対象（`target`）は、`destinationForTarget(target)` で移動先にする。対象が削除されても通知は残り、移動先の画面が「見つかりません」を示す（`customers.get` が `null` を返す）。取り込みのジョブは `workflow.import`（`jobId`）、ほかのジョブは `dashboard.operational`（`jobId`）、メンバーは `admin.members`（`open`）、契約は `data.detail`（`tab: "contracts"`）へ移る。
- 通知の既読（`read`）は、利用者ごとの閲覧の状態である。対象の業務の状態（申込の処理、取り込みの失敗）は変えない。
- `api.notifications.list` の応答は、Registry の `NotificationPage`、`setRead` と `markAllRead` の応答は `ReadUpdateReport` の形である（`useNotificationFeed` に、そのまま渡せる）。

## 11. 画面の移動の契約

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-routes-dark.svg">
  <img alt="20 種類の移動先。ログインの前（public）に開く Sign In、Sign Up、Account Recovery。ログインの後（session）に開く Initial Setup。ログインと、組織への有効な所属（workspace）が必要な 16 種類：Dashboard の 2 種類、Data Management の 4 種類、Analytics の 3 種類、Workflows の 2 種類、Settings の 3 種類、Administration の 2 種類。ログインすると、招待から登録すると、または組織を作成すると、組織への所属が必要な画面へ移る。組織に所属していない利用者（招待のない登録を含む）は、Initial Setup で組織を作成する。" src="../../diagrams/pages-routes-light.svg">
</picture>

移動先（`ReferenceDestination`）は、route の ID と、その route の型付きの条件である。Registry の Page は、route とルーターに依存しない（移動は、製品が渡すコールバックで行う）。プレビューが、コールバックを移動先に対応させる。

| route の ID | 条件（`ReferenceRouteParams`） | 利用の条件 | 画面を開くために必要な権限 |
| --- | --- | --- | --- |
| `dashboard.strategic` | 分析の条件、`metric` | workspace | `analytics.view` |
| `dashboard.operational` | `jobId` | workspace | `analytics.view`、`applications.view` |
| `data.list` | `search`、`status`、`standing`、`regions`、`ownerIds`、`plans`、`sort`、`desc`、`page`、`size`、`open` | workspace | `customers.view` |
| `data.detail` | `customerId`（必須）、`tab` | workspace | `customers.view` |
| `data.create` | なし | workspace | `customers.create` |
| `data.edit` | `customerId`（必須） | workspace | `customers.edit` |
| `analytics.overview`、`analytics.comparison` | 分析の条件、`metric` | workspace | `analytics.view` |
| `analytics.drill-down` | `metric`、`from`、`to`（必須）、条件、`dimension`、`members`、`source` | workspace | `analytics.view`、`customers.view` |
| `workflow.contract-registration` | `customerId` | workspace | `contracts.manage` |
| `workflow.import` | `jobId` | workspace | `imports.run` |
| `settings.profile`、`settings.notifications` | なし | workspace | なし |
| `settings.organization` | なし | workspace | `settings.org.view` |
| `auth.sign-in` | `returnTo`、`reason` | public | — |
| `auth.sign-up` | `invitation` | public | — |
| `auth.recovery` | なし | public | — |
| `auth.initial-setup` | なし | session | — |
| `admin.members` | `search`、`roleIds`、`statuses`、`open`（簡易の詳細を開くメンバー） | workspace | `members.view` |
| `admin.roles` | `roleId`、`mode` | workspace | `roles.view` |

分析の条件（`AnalysisParams`）：`period`（相対期間の ID）、`from`、`to`、`comparison`、`compareFrom`、`compareTo`、`basis`（比較の方式。Registry の `ComparisonBasis`）、`target`（目標との比較を示すか）、`granularity`、`dimension`（内訳の区分）、`view`（`chart`、`table`）、`regions`、`plans`、`terms`、`ownerIds`。期間、集計の単位、比較、内訳の区分、指標、表示の方式は、別の項目である（1 つの項目に混ぜない）。Drill-down へは、実際に集計に使った期間と条件（応答の `meta`）を渡す。

- route の ID は変えない。画面の見出しの文言（`title`）は例で、各ページの担当が確定する。
- `destination(route, params)` で作り、`serializeDestination`、`parseDestination`、`toHref(base, destination)`、`parseHref(base, hash)` で URL と変換する。URL は、既存の規約に従い `#/<プレビューのページの ID>?route=<route の ID>&…` の形である。
- URL には、定義した項目だけを書き出す。解釈するとき、定義にない項目と、形式が正しくない値は捨てる。必須の項目が欠けた URL と、不明な route は、移動先として解釈しない（`null`）。
- 利用者が入力した秘密（パスワード、確認コード）は、条件にしない（URL に含めない）。招待の値（`invitation`）は、模擬の招待のリンクの値で、利用者が入力する秘密ではない。
- 利用の条件：`public`（ログインの前）、`session`（ログインの後。組織への所属は不要）、`workspace`（ログインと、組織への有効な所属）。`decideRoute(id, state)` が、画面を開けるかを返す。画面の表示の判断であり、認可の代わりにならない。
- ログインの後の復帰先（`returnTo`）は、`serializeDestination` の値である。`parseReturnTo` は、`workspace` の移動先だけを受け付ける（外部の URL、認証の前の画面、解釈できない値は `null`）。復帰先の認可は、ログインの後に、現在の権限で確かめる。
- 通知と業務イベントの対象は、`destinationForTarget(target)` で移動先にする（対応は 10 章）。
- 認証の前の画面（public）を、ログイン済みの利用者が開いた場合の移動は、認証の画面（06）と Reference Application（08）が決める。個別のプレビューの枠は、移動させない。

### ルーターと、未保存の変更、戻る・進む、位置の復元

`useReferenceRouter`（`adapter/reference-router.ts`）は、既存の Patterns の方式に従う（[unsaved-changes.md の「ルーターとの接続」](../patterns/unsaved-changes.md)、[list-and-detail.md の「一覧への復帰」](../patterns/list-and-detail.md)）。同じ仕組みを、Pages の側で作り直さない。

| 事項 | 方式 |
| --- | --- |
| アプリの中の移動（リンク、ボタン、通知、Drill-down） | `router.navigate(destination)` と `router.linkProps(destination)`。`confirmNavigation` を通してから移動する。画面の状態は、確認が許可された後にだけ変わる |
| ブラウザの戻る・進む | 未保存の変更がある場合は、元の履歴の項目に戻してから確かめ、許可されたら改めて移動する。未保存の変更の有無は、`confirmNavigation` の戻り値（操作の時点の登録）で判断する |
| 利用者が URL を書き換えた場合 | 新しい履歴の項目として扱う（`arrival` は `push`。一覧の記録を復元しない）。未保存の変更の確認は、戻る・進むと同じ |
| 認可の失効、別の利用者への切り替え | `releaseAll()` の後に移動する（`ReferencePreview` が行う）。確認なしの移動（`router.force`）は、この場合だけ使う |
| 利用者の操作による組織の切り替え | 画面が受け取る `setWorkspace(workspaceId, { onCancel })` を呼ぶ。未保存の変更がある場合は、確認を通してから切り替える。やめた場合は `onCancel` を呼ぶ（組織の選択の表示を、元に戻す） |
| ほかの場所で起きた組織の変更（別のタブでの切り替え、検証用の操作） | 確認を通さない。`cancelNavigation()` で、表示中の移動の確認を取り消す（前の組織で求めた移動を、新しい組織で行わない。`ReferencePreview` が行う） |
| 戻る操作 | `router.back(fallback)`。アプリの中から開いた画面は履歴を 1 つ戻り、直接開いた画面は `fallback` へ移動する |
| 画面の作り直し | 画面は、スコープ、route、履歴の項目ごとに作り直される。同じ route を新しい履歴の項目で開いた場合（リンク、別の顧客の詳細）に、前の画面の状態を持ち越さない。同じ履歴の項目のままの条件の変更は、`router.navigate(destination, { replace: true })` で行う。この場合は作り直さず、新しい `params` を渡す（条件の変更のたびに、履歴を増やさない） |
| 一覧に戻る場合と、新しく開く場合の区別 | `router.entry.arrival`。`pop`（戻る・進む）のときだけ、記録を復元に使う。`push` と `replace`（Sidebar、リンクから開いた）は、新しい状態から始める |
| 条件、スクロール、フォーカス、選択の記録 | `router.records.write(name, scope, value)` と `read(name, scope)`。履歴の項目ごとに、記録したときのスコープと組でメモリに持つ。スコープが一致する記録だけを返す。スコープには `referenceDataScopeKey` を使う。離れる直前に書き、戻ったときに読む。記録は、その履歴の項目に残る（進む・戻るで、もう一度復元できる） |
| 位置の復元そのもの | Registry の `captureListPosition`、`useListPositionRestore`、`captureAnalysisPosition`、`useAnalysisPositionRestore` |

これらの分岐は、検品用の画面（`#/pages-foundation-harness`。`pages/foundation/harness-page.tsx`）と `pages-foundation-harness.spec.ts` で確かめている。画面の側の書き方の最小の例として参照できる。

## 12. プレビューの接続（adapter）

| 名前 | 内容 |
| --- | --- |
| `ReferencePreview` | 個別のプレビューの枠。独立した模擬のバックエンド、`UnsavedChangesProvider`、ルーター、スコープ、検証用の操作を用意する |
| `ReferenceProvider`、`useReferenceBackend` | バックエンドのインスタンスを渡す（Reference Application は、1 つのインスタンスを渡す） |
| `useReferenceSession` | 現在のセッション。利用者が変わったら、取得し直す前から、前の利用者の情報を表示しない |
| `useAccessSignal`、`useDataSignal`、`useReferenceEvents` | 認可とデータの変更の知らせ（内容を含まない） |
| `useMockNow` | 模擬の時計の現在の時刻（相対時刻、「取得した時刻」の表示） |
| `useReferenceRouter` | 型付きの移動先のルーター |
| `UnconnectedDestination` | 接続していない移動先の、検証用の表示 |
| `VerificationPanel` | 検証用の操作（利用者と組織、時計、接続、サービスの状態、初期化） |

個別のプレビューは、次の形で作る。`ReferencePreview` が、接続していない移動先を検証用の表示にするため、無反応のボタンと架空の画面は残らない。未統合のほかの担当の Page を import しない。

```tsx
// preview/src/reference/pages/data-management/data-list-preview.tsx
import { DataList } from "@/pages/data-management/data-list" // Registry の Page（担当が作る）

import { destination, referenceScopeKey, type RequestScope } from "../.."
import { ReferencePreview, useAccessSignal, type ReferencePageContext } from "../../adapter"

export function DataListPreview() {
  return (
    <ReferencePreview
      base="pages-data-list"
      initial={destination("data.list")}
      routes={{
        // この個別のプレビューが接続する route。scope が null（組織に所属していない）の場合は、枠が別の移動先を示す
        "data.list": (context) => context.scope && <DataListScreen {...context} scope={context.scope} />,
      }}
    />
  )
}

// プレビューの側の画面：模擬のバックエンドとルーターを、Registry の Page の props（データとコールバック）に対応させる
function DataListScreen({ params, backend, router, scope }: ReferencePageContext<"data.list"> & { scope: RequestScope }) {
  const scopeKey = referenceScopeKey(scope)
  // …Registry の hook（useAccess、useBrowseData など）で、backend.api から取得する…
  return (
    <DataList
      /* 型付きのデータと状態 */
      onOpenCustomer={(customerId) => router.navigate(destination("data.detail", { customerId }))}
      onCreate={() => router.navigate(destination("data.create"))}
    />
  )
}
```

`ReferencePreview` の props：

| props | 内容 |
| --- | --- |
| `base` | プレビューのページの ID（catalog の `id` と同じ値。URL の基点） |
| `initial` | URL に移動先がない場合に開く移動先。URL を、この移動先の URL に置き換える（履歴の項目は増やさない） |
| `routes` | この個別のプレビューが接続する route と、その描画。接続していない route は、検証用の表示（`UnconnectedDestination`）になる |
| `signedInAs` | 最初からログイン済みにする利用者と組織。既定は、佐藤 花子（本社営業部の所有者）。`null` は、ログインしていない状態から始める（認証の画面） |
| `backendOptions` | 模擬のバックエンドの設定（乱数の種、応答の遅延。既定の遅延は 120ms） |
| `followRealTime` | 模擬の時計を、実時間に合わせて進める（既定は、止めたまま） |
| `sessionLost` | 認証の後の画面を表示している間にセッションを失った場合に、ログインの画面の移動先の代わりに表示する画面（再認証）。`previous`（失う前の利用者）、`destination`（表示していた移動先）、`backend`、`router` を受け取る。同じ利用者がログインし直すと、元の移動先の画面を作り直す。入力の保持と復元は、この画面を渡す側が行う |
| `main` | 画面の内容を `main` の landmark で囲む（既定は true）。Page が自分で `main` を持つ場合（Registry の `AppShellMain` を使う場合）は false にする |
| `home` | URL に移動先がない場合に表示する、20 種類の route に含まれない画面（共通の基盤の検証画面が使う。通常は `initial` を使う） |

枠の動作：

- 画面は、スコープ（利用者と組織）、route、履歴の項目ごとに作り直される（`ReferencePreview` が `key` を付ける。11 章）。認可の版は `key` に含まれない。
- セッションの確認が終わるまでと、別の利用者に切り替わった直後は、保護された画面を描画しない（前の利用者の情報を表示しない）。
- セッションを失った場合は、未保存の変更を確かめずに（`releaseAll`）、保護された画面を外す。`sessionLost` があればその画面、なければログインの画面の移動先（復帰先つき）を示す。
- 選んでいる組織の所属を失った場合は、別の組織へ自動で切り替えない。「この組織を利用できなくなりました」と、利用できるほかの組織の選択を示す。
- 認証の後の画面を、ログインしていない状態で開いた場合は、ログインの画面の移動先に置き換える。組織に所属していない利用者は、Initial Setup の移動先に置き換える。置き換えた理由を、画面に示す。
- 表示中のバックエンドは `window.__fdReference` にある（検品用）。
- Registry の Page には、`backend`、`router`、`scope` を渡さない。プレビューの側の画面（上の例の `DataListScreen`）が、Registry の hook（`useAccess`、`useBrowseData`、`useFormState` など）でバックエンドに接続し、Page には型付きのデータとコールバックを渡す。接続の動く例は、検証画面 `pages/foundation/foundation-page.tsx`（権限の判断、取得、結果不明の照会、位置の復元）と、検品用の画面 `pages/foundation/harness-page.tsx`（ルーター、未保存の変更、組織の切り替え、再認証）にある。
- App Shell（Sidebar、Header、通知センター、組織の切り替え）は、Reference Application（08）が接続する。個別のプレビューで Shell との関係を確かめる場合は、担当が Registry の `AppShell` を直接使う（`main={false}` にする）。
- 模擬のデータは、ページのメモリの中だけに持つ（LocalStorage などに保存しない。再読み込みで初期の状態に戻る）。初期化は、検証用の操作と検品だけが行う。

## 13. 検品

### test:pages

```sh
npm run test:pages                                   # Pages の検品（preview/tests/pages-*.spec.ts）
npm run test:pages -- --project=desktop              # project を絞る
npx playwright test -c preview/playwright.config.ts tests/pages-dashboard   # 1 つのグループだけ
```

- `test:pages` は、ファイルの名前が `preview/tests/pages-` で始まる spec を実行する。**担当別の検品は、`preview/tests/pages-<グループ>-<内容>.spec.ts` を追加するだけで、`test:pages`、`test:components`、全件の検品に含まれる**（`package.json` と `full-pair.sh` を編集しない）。
- Playwright の絞り込みは、ファイルの絶対パスに対する正規表現である。`test:pages` は `tests/pages-` で絞り込むため、worktree のディレクトリの名前（`pages-dashboard` など）とは一致しない。worktree のディレクトリの名前に、`ssr`、`app-structure`、`data-browsing`、`forms-workflows`、`data-analysis`、`system-account`、`patterns-integration` を含めない（`test:ssr`、`test:patterns` が、すべての spec に一致してしまう）。
- ブラウザを使わない単体の検品は、`desktop` の project だけで実行する（既存の方式。`test.skip(info.project.name !== "desktop", …)`）。WebKit でも実行する検品には `@webkit` を付ける。
- ページを開く spec は、`collectPageErrors(test)` を呼ぶ（`preview/tests/page-errors.ts`）。既知の環境の事象の条件を広げない。
- 応答の順序は、`control.hold` と `control.release` で決める。時間は `clock.advance` で進める。固定の時間の待機（`waitForTimeout`）を書かない。

共通の基盤の検品（後続の担当が、期待値の例として参照できる）：

| ファイル | 内容 |
| --- | --- |
| `pages-foundation-fixture.spec.ts` | 時計、日付、種付きの再現性、参照整合性、顧客と契約の分離、集計の業務ルール |
| `pages-foundation-service.spec.ts` | 認証、認可、スコープの隔離、操作の結果と集計の整合、競合、結果不明、冪等な再送信、保留と解放、取り込み、通知、設定、メンバーとロール、初期化 |
| `pages-foundation-routes.spec.ts` | route の ID、URL との変換、復帰先、利用の条件 |
| `pages-foundation-preview.spec.ts` | 検証画面（`#/pages-foundation`）でのブラウザの検品、スクリーンショット |
| `pages-foundation-harness.spec.ts` | 個別のプレビューの枠とルーター（`#/pages-foundation-harness`）：URL の置き換え、移動の確認、戻る・進むの取り消しと再開、一覧の記録とスコープ、画面の作り直し、利用者と組織の切り替え、セッションを失ったときの保護 |
| `pages-foundation-registry.spec.ts` | Registry と preview の責務の分離（下の「Registry の Page の規則」） |
| `pages-foundation-ssr.spec.ts` | SSR と Hydration |

### Registry の Page の規則

`pages-foundation-registry.spec.ts` が、すべての担当の `registry/pages/` を対象に、次を確かめる（担当ごとに同じ検品を書かない）。

- `registry/` のファイルは、`preview/` のファイルを import しない。相対の import は、`registry/` の中に解決される。
- `registry/components`、`registry/patterns`、`registry/lib`、`registry/hooks` は、`registry/pages` を import しない（下の層が、上の層に依存しない）。
- `registry/pages` の `.tsx` は、hook、Context、関数の props（`onClick={…}` など）を使う場合に、ファイルの先頭で `"use client"` を宣言する。使わない場合は宣言しない（Components と Patterns と同じ規則）。
- `registry/pages` は、プレビュー専用の名前（`createReferenceBackend`、`ReferencePreview`、`useReferenceBackend`、`__fdReference`）を参照しない。

### SSR の検品の追加

`test:ssr` は、ファイルの名前に `ssr` を含む spec を実行する。Pages の SSR の検品は、`test:ssr` と `test:pages` の両方に含まれる名前にする。

| ファイル | 内容 |
| --- | --- |
| `preview/src/ssr/pages-<グループ>-fixture.tsx` | Registry の Page を、固定の props で描画する画面 |
| `preview/src/ssr/pages-<グループ>-client.tsx` | その画面を Hydration する入口 |
| `preview/tests/pages-<グループ>-ssr.spec.ts` | 検品。`createSsrServer("pages-<グループ>-ssr", workerInfo)` を使う |

`pages-foundation-fixture.tsx`、`pages-foundation-client.tsx`、`pages-foundation-ssr.spec.ts` を写して作る。サーバーでは、セッションとデータを取得しない。最初の描画は、保護された情報を含まない。

### プレビューの一覧への登録

`preview/src/catalog.ts` は編集しない。自分のグループの `preview/src/reference/pages/<グループ>/catalog.ts` に追加する。プレビューの上部の一覧の「Pages」の分類に表示される。

```ts
// preview/src/reference/pages/dashboard/catalog.ts
export const dashboardPages: PagesCatalogEntry[] = [
  { id: "pages-strategic-dashboard", name: "Strategic Dashboard", page: StrategicDashboardPreview, fullscreen: true },
]
```

- `id` は `pages-` で始める。プレビューの URL は `#/<id>` で、`ReferencePreview` の `base` に同じ値を渡す。
- 検品用の画面は `hidden: true` にする。
- Reference Application（08）は、`preview/src/reference/pages/app/` を作り、`pages/catalog.ts` に加える。

### 図

`scripts/diagrams/gen_pages_<グループ>.py` を追加する。`scripts/diagrams/build.sh` は、`gen_pages_*.py` を名前の順にすべて実行する（`build.sh` は編集しない）。図の名前は `pages-<グループ>-<内容>` にする。書き方は `gen_pages_foundation.py` と同じで、`sa_common.py` の部品を使う。出力は決定的でなければならない（2 回生成して、差分がないこと）。

```sh
scripts/diagrams/build.sh pages-dashboard-flow    # 図を指定して、.drawio とライト用・ダーク用の SVG を書き出す
```

### スクリーンショット

各グループの検品に、既存の方式の `screenshots` の検品を置く（`preview/screenshots/<project>/` に保存する。Git の管理外）。ファイルの名前は `pages-<グループ>-<内容>.png` にする。最低限の範囲は、Desktop 1440 と 1280、Mobile（Pixel 7）、幅 320px、Chromium と WebKit である。撮影だけで完了とせず、目視で確かめる。

### 検品のポート

検品のサーバーは worktree ごとに分ける。ほかの worktree のサーバーを再利用しない（`reuseExistingServer: false`）。

| 担当 | `PREVIEW_TEST_PORT`（検品） | `PREVIEW_PORT`（手動の `preview:dev`） |
| --- | --- | --- |
| 00 共通の基盤 | 5480 | 5180 |
| 01 Dashboard | 5481 | 5181 |
| 02 Data Management | 5482 | 5182 |
| 03 Analytics | 5483 | 5183 |
| 04 Workflows | 5484 | 5184 |
| 05 Settings | 5485 | 5185 |
| 06 Authentication & Onboarding | 5486 | 5186 |
| 07 Administration | 5487 | 5187 |
| 08 Integration Review | 5488 | 5188 |

同じ担当が、検品の専用の worktree を別に作る場合は、上の値に 10 を足す（00 は 5490、01 は 5491、02 は 5492）。

### 全件の検品

```sh
caffeinate -i -s scripts/verify/full-pair.sh <新しい空の出力先> <PREVIEW_TEST_PORT>
```

- 1 回の起動で、次の 7 段階を 2 回続けて実行する：`typecheck` → `preview:build` → `test:tokens` → `test:ssr` → `test:patterns` → `test:pages` → `test:components`。
- `test:components` は、すべての spec を実行する（`test:ssr`、`test:patterns`、`test:pages` の検品を含む）。
- 判定は、`verdict.json` と終了コードで行う。`summary.jsonl` の 14 行（7 段階 × 2 回）がすべて成功し、失敗、flaky、中断、未実行、製品の例外、Vite の再読み込み、環境の異常が 0 件で、各回の前後で HEAD が同じで、作業ツリーに変更がないこと。
- 守ること（Patterns Integration Review の 12 章と同じ）：Playwright は 3 ワーカー。排他ロック（`flow-design-verify.lock`）は、同じリポジトリのすべての worktree が共有する。同じマシンで全件の検品を同時に実行しない。出力先は空のディレクトリにし、再利用しない。検品中に対象のコードを変更しない。AC 電源に接続する。正式な Node.js の LTS を使う。
- 環境の異常で中断した実行は、成功に数えない。

## 14. 担当ごとのファイル

並行する担当が同じファイルを編集しないよう、次のように分ける。

| 種類 | 担当が作る・編集するファイル | 編集しないファイル |
| --- | --- | --- |
| Registry の Page | `registry/pages/<グループ>/<page>.tsx` | `registry/patterns/`、`registry/components/`（不具合は報告する） |
| 個別のプレビュー | `preview/src/reference/pages/<グループ>/*` | `preview/src/reference/` の直下と `services/`、`adapter/`（共通の基盤） |
| プレビューの一覧 | `preview/src/reference/pages/<グループ>/catalog.ts` | `preview/src/catalog.ts`、`pages/catalog.ts` |
| 検品 | `preview/tests/pages-<グループ>-*.spec.ts` | `package.json`、`preview/playwright.config.ts`、`scripts/verify/full-pair.sh` |
| SSR の検品 | `preview/src/ssr/pages-<グループ>-*.tsx`、`preview/tests/pages-<グループ>-ssr.spec.ts` | 既存の `ssr-*.spec.ts` |
| 図 | `scripts/diagrams/gen_pages_<グループ>.py`、`docs/diagrams/pages-<グループ>-*` | `build.sh`、ほかの担当の生成スクリプト |
| 資料 | `docs/web/pages/<グループの資料>.md`、`<page>.md` | `overview.md`、`reference-contract.md`、README（実装の状態は、グループの資料と `catalog.ts` への登録で示す。統合の後に、08 が `overview.md` と README を更新する） |

グループのディレクトリの名前：`dashboard`、`data-management`、`analytics`、`workflows`、`settings`、`authentication`、`administration`。

## 15. 共通の基盤への追加の依頼

共通の基盤が定めた型、route、データ、イベントの契約を、担当が独自に変更しない。次の場合は、再現の方法、理由、影響の範囲を Orchestrator に報告し、共通の基盤の担当か統合の担当が調整する。並行する worktree に、同じ機能を重ねて実装しない。

- 模擬の API に、必要な取得や変更がない（指標、内訳の区分、条件、一覧の列、検証の規則など）。
- route の条件に、必要な項目がない。
- fixture に、必要な状態の記録がない（`control` で作れない場合）。
- 既存の Registry の API（Components、Patterns）に不足や不具合がある。

担当の側で対処してよいもの：画面の文言、Page の props の型、プレビューの側の接続（`preview/src/reference/pages/<グループ>/` の中のコード）、`control` を使った検品の状態の再現。

## 16. 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| 組織の境界 | 組織（`Workspace`）を 1 階層だけ持ち、データと認可の境界にした | System & Account のプレビューの「ワークスペース（組織）」と同じ対応。階層（組織の中のワークスペース）は、20 種類の Page の要求にない |
| 顧客の組織への割り当て | 地域で分け、組織の間でデータを重ねない | 「ワークスペース間でデータが混ざらない」ことを、データの構造で保証するため |
| 既存の集計の関数を使わない | 同じ業務ルールを `metrics.ts` に書いた | 既存の関数は、固定のデータと基準日に結び付いている。変更の後のデータと、模擬の時計で計算し直す必要がある |
| 変更の結果を戻り値で返す | 確定した失敗は戻り値（`rejected`）、結果不明は例外にした | 例外を「処理されたかわからない」の意味だけに使うと、hook の既定の分類（`FormSaveError` ではない例外は `unknown`）と一致する |
| 拒否された要求を、同じ `operationId` で処理し直す | 処理済み（`applied`）の要求だけを、再送信として扱う | 拒否は副作用がない。入力を直した再送信で、前の拒否を返さないため |
| 模擬の時計を、既定で止める | 個別のプレビューでも、`followRealTime` を指定しない限り進まない | 相対時刻とジョブの進行が、検品の実行時間に依存しないため |
| App Shell を共通の基盤に含めない | 個別のプレビューの枠は、画面の内容と検証用の操作だけを配置する | 共有の App Shell、Sidebar、通知センターの接続は、Integration Review（08）の責務 |
| 閲覧を限った顧客の集計値 | 集計値に含め、明細の行だけを除く | Data Analysis の確定した仕様と同じ。集計値の公開の範囲は、製品の責務 |
| `full-pair.sh` の段階 | `test:pages` を加え、段階の一覧（`STEPS`）から判定の行数を求める | Pages の検品を、全件の検品に含めるため。既存の 6 段階は変えていない |
| 画面を、履歴の項目ごとに作り直す | 枠の `key` に、スコープ、route、履歴の項目の位置を含めた | list-and-detail.md の「一覧の画面は、履歴の項目のキーごとに作り直す」と同じ。同じ route の別の対象（別の顧客の編集）に、前の画面の状態を持ち越さない |
| 戻る・進むの確認の判断 | `confirmNavigation` の戻り値で判断する（`hasUnsavedChanges` の値を使わない） | `hasUnsavedChanges` は React の state で、入力の直後は、次の描画が終わるまで前の値のままである。検品用の画面で、入力の直後の戻る操作が、確かめずに移動する場合があった。確定済みの `forms-router.ts` の検証画面では、同じ操作を 5 回行い、5 回とも確認が出た（再現しなかった。変更していない） |
| 許可した移動の印を 1 秒後に解く | `forms-router.ts` と同じにした | 確定した方式（unsaved-changes.md の「ルーターとの接続」）と同じ動作にするため。許可の後に移動が起きなかった場合、その 1 秒の間の戻る・進むは確認を通らない |
| 同じ方式のルーターを、もう 1 つ持つ | `forms-router.ts`、`pi-router.ts` を共通化せず、`reference-router.ts` を加えた | 型付きの移動先、履歴の項目ごとの記録、スコープの照合を持つ必要があり、確定済みの検証画面のルーターは変更しないため |
| 検証用の操作での組織の切り替え | 未保存の変更の確認を通さない | 別のタブでの切り替え（ほかの場所で起きた変更）を再現する操作であるため。利用者の操作による切り替えは、`setWorkspace` で確認を通す |
| 確認待ちのアカウントの登録のやり直し | 最後の登録の内容を採用し、新しい確認コードを送る | 確認コードを受け取れる人（メールアドレスの持ち主）が、最後に設定した値で有効になる。最初の登録の内容を保つと、他人が先に登録したパスワードが残る |
| 閲覧できない明細の件数 | 既定では応答に含める（`hiddenCount`）。`control.setHiddenCountPolicy("hide")` で、常に `null` にできる | 件数の公開の可否は、製品の方針による（data-analysis.md）。両方の方針を検品できるようにした |

## 17. 独立レビューの記録

実装に関与していないレビュー担当（3 つの観点）が、差分と仕様の場所だけを受け取って確かめた。

### 1 回目（対象：`aa8063c..38758a8`）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A：安全性、状態、データの整合 | 0 | 5 | 6 | 8 |
| B：UI/UX、アクセシビリティ、資料 | 0 | 2 | 6 | 8 |
| C：Registry との責務の分離、契約、検品 | 0 | 2 | 6 | 9 |
| 合計 | 0 | 9 | 18 | 25 |

B の報告は Low を 9 件（B-9〜B-17）と数えているが、B-17 は「B-4 に含めたため、独立した指摘はない」という記載であり、ここでは 8 件と数えた。

High（9 件。すべて修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| A-1 | 処理済みの `operationId` の記録が、後の拒否された要求で上書きされ、再送信が二重に処理される | 処理済みの記録を書き換えない。検品を追加した |
| A-2 | 組織を切り替えた後の、同じ `operationId` の要求に、前の組織で処理した結果を成功として返す | 利用者、組織、種類、内容が一致する場合だけ、前の結果を返す。それ以外は `operation-id-reused` |
| A-3 | 取り込みが、始めた利用者が閲覧・編集できない顧客を上書きし、その顧客の ID を結果で返す | 開始と上書きに必要な権限を加えた。行は、始めた利用者の、処理の時点の権限で処理する。閲覧できない顧客は上書きせず、ID を返さない |
| A-4 | 通知が、閲覧を限った顧客の名前を、閲覧できない宛先に届ける | 宛先が対象を閲覧できない場合は、通知を作らない。担当者にできるメンバーを、その顧客を閲覧できる人に限った（fixture も同じ） |
| A-5 | 業務の履歴が、`contracts.view` のない利用者に、契約の業務イベント（月額、解約の理由）を返す | `contracts.view` がある場合だけ返す |
| B-1 | 操作の後にボタンが無効になり、フォーカスが `body` に移る | 操作できない状態は `RestrictedAction`（フォーカスを受け取れる無効の表示）で示し、処理の間は `loading` で示す。フォーカスは、ボタンに残る |
| B-2 | 結果が不明の後の流れが、仕様と異なる（照会せずに送り直せる） | 同じ `operationId` を保持し、「登録されたかを確認」で照会する。届いていない場合だけ、同じ `operationId` で送り直す |
| C H-1 | 個別のプレビューの枠とルーターの分岐に、検品がない | 検品用の画面と `pages-foundation-harness.spec.ts` を追加した。この検品で、不具合を 2 件見つけて直した（入力の直後の戻る操作が確認を通らない場合がある。同じ route を新しく開いた画面が、前の画面の状態を持ち越す） |
| C H-2 | `contracts.view` のない利用者に、契約から求めた値（契約の状態、月額、プラン）を返す | `null` を返す。契約の状態とプランでの絞り込み、月額での並べ替えは 403 で拒否する |

Medium（18 件。すべて修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| A-6 | `control.setJobState` が、処理中のほかの取り込みの入力を消し、処理せずに完了にする | 入力を保つ |
| A-7 | 期限が切れた招待の送り直しと受け入れで、同じ利用者の所属が 2 件になる | 参加と送り直しで、既存の所属と招待を確かめて拒否する |
| A-8 | 招待のリンクの値が、招待の ID から推測できる | 種付きの乱数から作る、推測できない値にした。再設定の手続きの値（`ticket`）も同じ扱いにした |
| A-9 | 再設定の確認コードから、手続きを何回でも発行でき、再設定の後も残りの手続きを使える | コードは 1 回だけ使える。発行と再設定の時点で、前の手続きを無効にする |
| A-10 | 組織の標準の通知の設定に、版の照合がない | 項目ごとの版と `ifMatch` を加え、業務イベントを記録する |
| A-11 | 選んでいる組織の所属を失うと、知らせずに別の組織へ切り替わる | 自動で切り替えず、知らせと、ほかの組織の選択を示す |
| B-3 | 前段の取得の失敗を、結果が不明として表示する | 取得の失敗（処理されていない）として表示する |
| B-4 | 検証画面が、`decideAccess` と `RestrictedAction` を使っていない | `useAccess`、`presentAction`、`RestrictedAction` で接続した |
| B-5 | 置き換えた移動先（ログイン、組織の作成）に、理由の表示がない | 理由を表示する |
| B-6 | 接続していない移動先から戻ったときに、フォーカスが復元されない | `captureListPosition` と `useListPositionRestore` で復元する |
| B-7 | `main` の landmark がない | 枠が `main` で囲む（`main` の props で外せる） |
| B-8 | 読み込み中の表示がない | `LoadingReveal` と `Skeleton` を使う |
| C M-1 | プランで絞った MRR の増減の内訳が、プランの変更を新規と解約に数える | 移入と移出（`transferIn`、`transferOut`）を別の項目にした |
| C M-2 | 担当者が未設定の顧客を、条件と内訳で表せない。明細に、選んだ区分を渡せない | `UNASSIGNED_OWNER`、明細の `member` と `conflict` を加えた |
| C M-3 | 分析の route の条件に、比較の方式、目標、内訳の区分、表示の方式がない | `basis`、`target`、`dimension`、`view` を加えた |
| C M-4 | 並行の担当が、`build.sh` と overview.md の同じ行を編集する | `build.sh` は `gen_pages_*.py` をすべて実行する。overview.md の「状態」の列をなくした |
| C M-5 | Registry の Page の依存と `"use client"` を確かめる、共通の検品がない | `pages-foundation-registry.spec.ts` を追加した |
| C M-6 | セッションを失うと、枠が画面を必ず作り直す（再認証の画面を接続できない） | `sessionLost` の props を加えた |

Low（25 件。20 件を修正した。5 件（A-18、A-19、B-12、C L-4、C L-5）は、一部を変更しないと判断した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| A-12 | 組織の切り替えが、未保存の変更の確認を通らない | 利用者の操作による切り替え（`setWorkspace`）は、確認を通す |
| A-13、C L-9 | 組織に属さない要求が、セッションを確かめる前に、前の結果を返す。catalog の ID の型で `reference-app` を使えない | セッションを先に確かめる。型に `reference-app` を加えた |
| A-14 | 解約とプランの変更の日付に、過去の側の制限がない | 登録と同じく、31 日前までに限った |
| A-15 | 拒否の前に、空の設定の記録を作る箇所がある | 保存の直前にだけ作る |
| A-16 | 取り込みの開始の、内容の照合が、行の値を含まない | 行の値を含めた |
| A-17 | 要求の記録の `executed` が、サービスの停止中の要求でも true になる | false にした |
| A-18 | 戻る・進むの処理：URL の書き換えで位置がずれる。許可した移動の印が最大 1 秒残る | 書き換えは、新しい履歴の項目として扱う。印の 1 秒は、確定した方式（`forms-router.ts`）と同じであり、変更していない（16 章） |
| A-19 | 認証の模擬：登録のやり直しでパスワードを上書きする。確認コードの再送で試行の回数が 0 に戻る。ほかの人のジョブをキャンセルできる | 再送で回数を戻さない。キャンセルは、始めた利用者か所有者に限った。登録のやり直しは、最後の登録の内容を採用する動作のままにした（16 章） |
| B-9 | 日付の書式がそろっていない | 「2026/11/25時点」にそろえた |
| B-10 | 用語が既存の資料と食い違う（権限のラベル、ジョブ） | 「顧客を編集」「監査ログを閲覧」「長時間の処理」にそろえた |
| B-11 | 業務イベントの文の形がそろっていない | 対象の名前を含めない形（「顧客をアーカイブ」など）にそろえた |
| B-12 | 検証用の操作のパネル：WebKit で select の高さが 22px。狭い幅で選択肢が切れる。summary のフォーカスの表示。左端が本文の列とそろわない | 高さ、幅、フォーカスの表示を直した。左端は、画面ごとに本文の列の幅が異なるため、枠の幅のままにした |
| B-13 | 320px で指標が不ぞろいに折り返す。「顧客」の件数のラベルが曖昧。表の見出しが英語 | 列の数、ラベル（「有効な顧客」）、見出しを直した |
| B-14 | Live Region の role を、文を入れるのと同時に切り替えている | status と alert の領域を、あらかじめ分けて置いた |
| B-15 | 資料の実装例、ポートの例、章の番号 | 直した |
| B-16 | 図と本文の食い違い（batch、ジョブと業務イベントの参照、招待からの登録） | 図を直した |
| C L-1 | 同じイベントと宛先の通知を 1 件にする判定が、検品されていない | `control.redeliverNotification` と検品を追加した |
| C L-2 | 初期の数値の表が、検品で固定されていない | fixture の検品で固定した |
| C L-3 | SSR の検品の MRR が正規表現だけ。A → B → A の検品が、最初の A の遅れた応答を確かめていない | 値を固定した。最初の A の要求も保留する |
| C L-4 | ジョブの移動先が、種類にかかわらず取り込みの画面になる。メンバーと申込の移動先が、対象の ID を失う | ジョブは種類で分ける。メンバーは `open` で示す。申込は、対象を個別に示す画面がないため、変更していない |
| C L-5 | ルーターの base の判定が、前方一致である。1 秒のタイマー、3 つ目の同じ方式のルーター | 完全一致にした。タイマーとルーターの数は、変更していない（16 章） |
| C L-6 | 所属を失ったときの自動の切り替え。routes.ts の説明と枠の動作の食い違い | A-11 と同じ。説明を直した |
| C L-7 | 資料の `operationId` の例が、描画のたびに ID を作り、照会の後に作り直さない | 例を直した |
| C L-8 | `addMonths` の名前と意味。control に `setOffline` と `setConnection` が並ぶ | `startOfMonthAfter` に変えた。control からは `setOffline` を外した |

## 18. 未対応の事項

| 事項 | 状況 |
| --- | --- |
| 共有の App Shell、通知センター、組織の切り替え、画面の間の実際の接続 | Integration Review（08）で接続する |
| 将来の対象の 10 種類目の Page の名前 | 未確定（指示書に名前がない。overview.md）。名前を推測で補っていない |
| 再認証の後の作業の復元（同じ利用者、同じスコープ） | 枠は、セッションを失うと保護された画面を外し、`sessionLost` の画面を表示する。入力の保持と、復元の判断（`planReauthentication`、`decideReauthenticationRestore`）は、06 と 08 が接続する |
| 申込の登録と割り当ての画面 | 申込は、Operational Dashboard の業務の実績と処理の対象のために、一覧と処理（承認、却下）だけを提供している |
| ジョブの種類 | 取り込みだけが、実際の行の処理を行う。請求データの作成とレポートは、件数だけが進む（Operational Dashboard の表示のため） |
| 実際のルーター（React Router、TanStack Router、Next.js App Router）での接続 | 未検証（Registry & Gallery） |
| 実機、スクリーンリーダー、実際の IME、パスワードマネージャー | 未検証（公開前） |

## 19. 後続の担当への引き継ぎ

01〜07 の担当と、08 の Integration Review が、作業を始める前に確かめること。

1. **基点**：`origin/main` の、共通の基盤を統合した後のコミットから、自分のブランチを切る。`PREVIEW_TEST_PORT` と `PREVIEW_PORT` は、13 章の表の値を使う。
2. **import**：`preview/src/reference`（型、fixture、バックエンド、route）と `preview/src/reference/adapter`（React の接続）の 2 つの入口だけを使う（1 章）。
3. **作るファイル**：14 章の表のとおり。`registry/pages/<グループ>/`、`preview/src/reference/pages/<グループ>/`、`preview/tests/pages-<グループ>-*.spec.ts`、`docs/web/pages/` の自分の資料、`scripts/diagrams/gen_pages_<グループ>.py`。共有のファイル（`catalog.ts` の上位、`package.json`、`full-pair.sh`、`build.sh`、`overview.md`、この資料）は編集しない。
4. **Registry の Page**：型付きのデータ、コールバック、状態だけを受け取る。模擬のデータ、route、ルーター、`backend` を含めない。`"use client"` の規則と、`preview/` を import しないことは、`pages-foundation-registry.spec.ts` が確かめる（13 章）。
5. **プレビュー**：`ReferencePreview` に、自分の route を接続する（12 章）。ほかの担当の route は接続しない（検証用の表示になる）。プレビューの一覧には、自分のグループの `catalog.ts` で登録する。
6. **スコープ**：要求には `RequestScope`、画面とフォームの `key` には `referenceScopeKey`、取得したデータには `referenceDataScopeKey` を使う（4 章）。
7. **権限**：閲覧は `resolveContentAccess`、操作は実行の直前に `decideAccess(access.latest(), …)`。サーバーは、権限のない値を `null` で返すか、応答から除く（5 章の表）。`null` を、0 件や「契約なし」と同じ表示にしない。
8. **変更の要求**：`operationId` を、要求の内容を決めた時点で 1 回作る。例外は、結果が不明である（処理されなかったと断定しない）。`operations.status` で照会する（6 章の例）。
9. **移動**：`router.navigate`、`router.linkProps`、`router.back` を使う。条件の変更は `replace: true`。画面は、履歴の項目ごとに作り直される。一覧の条件と位置は、離れる直前に `router.records` に書き、`arrival` が `pop` のときだけ復元する（11 章）。
10. **検品**：応答の順序は `control.hold` と `control.release`、時間は `clock.advance` で決める。固定の時間の待機を書かない。ページを開く spec は `collectPageErrors(test)` を呼ぶ（13 章）。
11. **集計**：値を画面に固定で持たない。`analytics.*` の応答と `meta` だけを表示する。既定の種の初期の値は 2 章の表にある（検品の期待値に使える）。
12. **不足**：模擬の API、route の条件、fixture に不足がある場合は、自分の worktree で共通の基盤を変更せず、Orchestrator に報告する（15 章）。

担当ごとの要点は 8 章、サーバーが拒否する規則は 5 章にある。
