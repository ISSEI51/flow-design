# Pages の共通の契約

20 種類の Reference Pages の担当（01〜07）と、Integration Review（08）が共有する、型、import path、route の ID、模擬の API、検品の方式をまとめる。Pages の分類と進め方は [overview.md](overview.md) にある。

- 共通の基盤は 2026-11-29 に実装した。初期 20 種類の Reference Pages と Reference Application は、この契約に基づいて **Pages v0.1 確定**。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- ブランチ：`feat/pages-foundation`。基点は `origin/main` の `aa8063c`（Patterns v0.1 の統合。PR #5）
- コード：`preview/src/reference/`（プレビュー専用。Registry には含めない。Registry から import しない）
- 検品：`npm run test:pages`（台帳のPages区分に登録したspec。SSR用specはSSR区分）
- 後続の担当（01〜08）が最初に読む要点は、[19 章「後続の担当への引き継ぎ」](#19-後続の担当への引き継ぎ)にまとめている

指示書と、Patterns v0.1 の確定した仕様が異なる場合は、確定した仕様（[Patterns Integration Review](../patterns/integration-review.md)）を優先している。この資料は、確定した仕様の hook と API を、Pages でどう接続するかを定める。確定した仕様そのものは変えていない。

## 1. import path

後続の担当は、次の 2 つの入口だけから import する（個別のファイルを直接 import しない）。

| 入口 | 内容 | React |
| --- | --- | --- |
| `preview/src/reference`（`index.ts`） | 型、fixture、模擬のバックエンド、集計、route、結果の変換、CSV の簡易な分割（`parseCsv`） | 使わない（Node.js の単体の検品から読み込める） |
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
| `csv.ts` | CSV の簡易な分割（`parseCsv`）。Forms & Workflows のプレビュー（`preview/src/data/forms-workflows/import-data.ts`）も、同じ関数を再び export している |
| `adapter/` | React の接続 |
| `pages/<グループ>/` | 各担当の、個別のプレビューと `catalog.ts`（担当ごとに編集する） |
| `pages/foundation/` | 共通の基盤の検証画面（`foundation-page.tsx`。接続の例）と、枠とルーターの検品用の画面（`harness-page.tsx`）、枠に Registry の App Shell を接続した検品用の画面（`shell-harness-page.tsx`） |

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
- 招待のリンクの値（`Invitation.token`。`inv-` と 16 桁の 16 進数）は、乱数の種と発行の順番から決まる（毎回同じ値になる）。招待の ID の文字列は含まない。検品は、値を組み立てずに、`control.data().invitations` か `control.outbox(email)` から読む。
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
| 渡辺 さくら（`usr_watanabe`） | — | 所有者 | |
| 山本 翔（`usr_yamamoto`） | — | メンバー | 検証用の利用者の一覧には含めていない（九州支店の取り込みのジョブを始めた利用者） |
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
| 画面のスコープのキー | `referenceScopeKey(scope)`（`usr_sato@ws_hq`） | `useAccess`、`useScopeGuard`、`useFormState`、`useBulkSelection` の `scopeKey`、画面とフォームの `key`、条件と位置の記録（`router.records`） |
| 取得したデータのスコープのキー | `referenceDataScopeKey({ ...scope, authzRevision })` | `useBrowseData`、`useNotificationFeed` の `scopeKey`、取得したデータの記録（`initialData.scope`） |

- 画面とフォームの `key` には、認可の版を含めない（権限の変更だけで、関係のない未保存の変更を失わないため）。取得したデータのスコープには、認可の版を含める（認可が変わったら、前の認可で取得したデータを表示しない）。
- 模擬のサービスは、要求ごとに、セッションの利用者と要求の `userId` の一致、組織への有効な所属、権限、対象の組織、版を確かめる（5 章、6 章）。UI での非表示と無効化は、この検証の代わりにならない。
- ほかの組織の ID と、閲覧を限った顧客（権限がない場合）は、「見つかりません」として扱う（取得は `null`、変更は `not-found`）。存在を知らせない。
- 処理済みの要求の結果（同じ `operationId` の再送信への応答）は、同じ利用者、同じ組織、同じ種類、同じ内容の要求にだけ返す。組織を切り替えた後に、前の組織で処理した結果を成功として返さない（6 章）。
- 条件と位置の記録（検索語、絞り込み、スクロール、フォーカス。`router.records`）のスコープには、認可の版を含めない。認可の版は、組織の中の認可の変更（ほかのメンバーのロールの変更、招待の受け入れを含む）のたびに進むため、含めると、関係のない変更で、検索語と位置を復元できなくなる。一覧の行（取得したデータ）を記録して、戻ったときに表示する場合だけ、その記録を、認可の版を含むキーで照合する（Registry の `useBrowseData` の `initialData.scope`。list-and-detail.md の「一覧への復帰」）。
- 知らせ（`backend.subscribe`）は内容を含まない（変わった記録、通知、ジョブの ID も含まない）。知らせを受けた画面は、現在のスコープで取得し直す。通知の内容は、`api.notifications.subscribe(scope, listener)` で、購読したセッションの利用者と組織あてのものだけが届く。

## 5. 認証と認可

- `api.auth.session()` が、現在のセッション（利用者、所属している組織、`needsSetup`）を返す。ログインしていない場合は `null`。
- セッションは模擬の時計で 8 時間（`SESSION_TTL_MS`）。期限切れ、失効、別の利用者でのログインの後の要求は、認証の失効として拒否する（取得は 401 の例外、変更は `rejected` の `unauthenticated`）。処理済みの要求の再送信は例外で、`unverifiable` の例外になる（6 章）。
- `api.access.get(scope)` が、現在の認可（`permissions`、`features`、`revision`、ロール）を返す。応答の `scope` は `referenceScopeKey(scope)` と一致する。`useAccess` の `fetcher` に渡す。
- 認可が変わると、`access` の知らせが届く。`useAccessSignal(workspaceId)` の値を `useAccess` の `revision` に渡すと、取得し直す。
- 閲覧は `resolveContentAccess`、操作は実行の直前に `decideAccess(access.latest(), …)` で判断する（Patterns の確定した仕様）。
- 利用者が変わった場合（セッションを失った、別の利用者に切り替わった）は、枠（`ReferencePreview`）が `releaseAll()` を呼び、保護された画面を外す。同じ利用者のまま権限を失った場合（ロールの変更、403）は、枠は何もしない。画面が、権限なしの状態を表示する。未保存の変更を確かめずに移動する必要がある場合は、画面が `releaseAll()` の後に `router.force` を呼ぶ。
- セッションの期限に達すると、要求がなくても、`session` の知らせ（`expired`）が届く（模擬の時計を進めただけで、保護された画面が残らない）。
- 契約プランの機能（`features`）は、認可とは別である。九州支店では、ロールの作成と変更が `entitlement` で拒否される。
- 重要な操作（所有者のロールの付与と解除、パスワードの変更）は、直近の再認証（`api.auth.reauthenticate`。10 分）が必要で、なければ `reauthentication-required` で拒否する。再認証は、セッションを変えない（未保存の入力を捨てる理由にならない）。
- 認証の画面は、アカウントの存在を応答から区別できない（ログインの失敗、登録、再設定の申請は、登録の有無で応答を変えない）。確認コードの照合の失敗の回数も、登録の有無にかかわらず、同じ規則で数える（登録のないメールアドレスの再設定と、登録済みのメールアドレスでの登録には、コードを発行しない。照合は常に失敗する）。パスワードと確認コードは、要求の記録に残さない。URL にも含めない。
- 上の「区別できない」の例外：確認を待っているアカウントに、登録したときのパスワードでログインすると、`verification-required` を返す（確認の手続きに戻れるようにするため）。このため、登録の申請（`signUp`）と、同じパスワードでのログイン（`signIn`）を組み合わせると、そのメールアドレスが登録済みかどうかを区別できる（16 章）。
- 確認コードと招待のリンクは、模擬の送信の記録にだけ残る（`backend.demo.lastMessage(email)`、`control.outbox()`）。実際のメールは送らない。画面は、模擬であることを明記し、実際の認証情報の入力を求めない。
- 招待のリンクの値（`token`）と、パスワードの再設定の手続きの値（`ticket`）は、持っていることが資格になる値である。招待による登録は、招待のリンクの値を持つことを、メールアドレスの確認として扱う。
- これらの値と確認コードは、模擬の値である。乱数の種と発行の順番から決まり（検品で同じ値を再現できる）、連番の文字列をそのまま含まないが、種と順番を知っていれば計算できる。暗号の強度はない。製品では、暗号論的な乱数で作る。検品は、値が推測できないことを前提にしない。
- 確認コードの照合の失敗の回数は、コードごとに数える。メールアドレスの確認とパスワードの再設定の再送は、新しいコードを発行するため、回数は 0 から数え直す。多要素認証の再送（`resendMfa`）は、同じコードを送り直すため、回数を戻さない。

### サーバーが応答から除くもの

権限のない利用者には、値そのものを返さない（UI で隠すだけにしない）。Page は、`null`（確認できない）と、0 件や「契約なし」を区別して表示する。

| 対象 | 必要な権限 | 権限がない場合 |
| --- | --- | --- |
| 閲覧を限った顧客（`restricted`） | `customers.view-restricted` | 一覧、詳細、明細、書き出し、一括操作の対象に含めない。ID を指定した取得は `null`、変更は `not-found` |
| 顧客の、契約から求めた項目（`CustomerRow` の `standing`、`mrr`、`activeContracts`、`planIds`）、詳細の契約の一覧、削除の影響（`customers.deletionImpact`）の契約の件数 | `contracts.view` | `null` を返す。契約の状態とプランでの絞り込み、月額と契約の状態での並べ替えは、403（`missing-permission`）で拒否する（黙って別の条件にしない）。削除できるか（`canDelete`）は、権限にかかわらず返す（削除の操作の結果からも分かるため） |
| メンバーが担当している顧客の件数（`members.impact` の `ownedCustomers`、`members.remove` の応答の `unassignedCustomers`） | `customers.view-restricted` | 操作した利用者が閲覧できる顧客だけを数える（件数の差から、閲覧を限った顧客の存在が分からない）。除外の処理は、すべての担当の顧客に行う。業務イベントの文、データの知らせ、データの版の進み方は、担当の顧客の有無で変わらない（閲覧を限った顧客だけを担当していた場合も、区別できない） |
| 処理済みの要求の、そのときの応答（照会 `operations.status` と、同じ `operationId` の再送信） | 処理した時点と同じ権限。応答が含む顧客を、現在も閲覧できること | 値を返さない（6 章。照会は `result: null`、再送信は `unverifiable` の例外）。処理されたことは返す |
| 業務の履歴（`customers.activity`）の、契約の業務イベント（月額、プラン、解約の理由を含む） | `contracts.view` | 顧客の業務イベントだけを返す |
| 通知 | 宛先が、対象を閲覧できること | 作らない（閲覧を限った顧客の通知を、閲覧できない宛先に作らない。契約の通知は、`contracts.view` のない宛先に作らない） |
| 取り込みの行の結果 | 始めた利用者が、重複した既存の顧客を閲覧できること | その顧客の ID を結果に含めない。上書きを選んでいても、更新しない（行は、登録できなかった行になる） |
| 分析の明細（`analytics.details`） | `customers.view-restricted` | 行を含めない（`hiddenCount`）。集計値には含まれる（9 章） |

会社名の重複の確認は、この表の例外である。会社名は、組織の中で重ならない（閲覧を限った顧客の会社名とも重ねられない）。`customers.checkName`、登録と編集の検証、取り込みの検証は、閲覧できない顧客との重複も「重複」として応答する。相手の顧客の ID、担当者、そのほかの項目は返さない。この規則から、その会社名の顧客が登録済みであることは分かる（一意の制約を守ることと、存在を知らせないことは両立しないため、一意の制約を優先した。16 章）。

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
| 顧客の担当者にできるのは、その顧客を閲覧できる有効なメンバーだけ（選べるメンバーは `customers.owners`。`canViewRestricted` が false のメンバーは、閲覧を限った顧客の担当者にできない）。取り込みで登録する顧客の担当者も同じ（行の検証のエラーになる） | `validation`、取り込みは `unknown-reference` |
| 初回のセットアップ（`onboarding.createWorkspace`）は、有効な所属のない利用者だけができる | `already-member` |
| 取り込みの開始には `imports.run` と `customers.create`、上書き（`duplicates: "overwrite"`）には `customers.edit` も必要。行の処理は、始めた利用者の、処理の時点の権限で行う（開始の後に権限を失うと、残りの行を処理しない） | `missing-permission` |
| 失敗した行の再処理（`imports.retryFailed`）は、確定した失敗のうち `retryable` が `true` の行だけを、新しいジョブで処理する。`retryable` の値がない行は、再試行できない行として扱う。成功した行、スキップした行、結果が不明の行は処理しない。再処理した行は、元のジョブから再び再処理できない。再試行できる行がない場合は拒否する | `not-retryable`（`precondition`） |
| すべての行が正常な場合だけ取り込む方式（`mode: "atomic"`）のジョブで、再試行できない失敗が 1 行でもある場合は、再試行できる行があっても、一部の行だけを再処理しない（画面の表示にかかわらず、サーバーが拒否する）。atomic のジョブで、再試行で解決しない理由（検証のエラー、上書きできない行、始めた利用者の権限がない）がある場合は、すべての行が `retryable: false`（理由は、その理由がある行に示す。ほかの行は、一時的な理由の指定がある行は「ほかの処理と重なったため…」、それ以外は「ほかの行を登録できなかったため…」）。すべての行が一時的な理由（ほかの処理との重なり）だけで止まった場合は、すべての行が `retryable: true` で、再処理は同じ方式で全体を処理し直す。上書きの可否（閲覧できない顧客、編集の権限、担当者が既存の顧客を閲覧できない）は、partial の行の処理と同じ規則で、atomic では処理の前に判定する（一部の行だけを登録しない） | `atomic-partial-retry`（`precondition`） |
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
| 結果が不明 | 例外。`ReferenceNetworkError`（応答が届かない）、`ReferenceRequestError` の `unavailable`（503）、`AbortError`（待機の中止）、`ReferenceRequestError` の `unverifiable`（処理済みの要求の再送信に、現在のセッションと認可では結果を返せない） |

- 取得の要求（一覧、詳細、集計）は、確定した失敗も例外（`ReferenceRequestError`。401、403、422）で返す。存在しない対象は `null` を返す。
- 例外を受け取った変更の要求を、処理されなかったと断定しない。`classifyReferenceError(error)` と `isDefiniteFailure(error)` で区別する。
- 競合の `current` は、現在保存されている値と版である（閲覧できる場合だけ）。最新の内容を示し、利用者が選んだ値で、新しい版を付けて保存し直す。

### operationId（冪等キー）と照会

- 変更の要求は `{ operationId }` を必ず渡す。`createOperationId()` で、要求の内容を決めた時点で 1 回作る。
- 同じ内容の再送信（結果が不明の後の再実行）には、同じ `operationId` を使う。処理済みの場合、模擬のサービスは処理し直さずに、前の結果を `replayed: true` で返す。
- 内容を変えた要求には、新しい `operationId` を作る。処理済みの `operationId` を、別の内容、別の種類、別の利用者、別の組織の要求に使うと、`operation-id-reused` で拒否する（前の結果を、別の要求の結果として返さない）。
- 処理済み（`applied`）の記録は、後の要求で書き換わらない。拒否された要求は副作用がないため、同じ `operationId` でも処理し直す。
- 前の結果を返す前に、現在のセッションを確かめる（組織に属さない要求も同じ）。
- 処理済みの要求の再送信を、確定した失敗（`rejected`。処理されていない）として答えない。再送信の時点で、セッションを失っている場合（失効、別の利用者のセッション）、操作の権限を失っている場合、利用者の権限が処理した時点と異なる場合（関係のない権限が増えた場合を含む。権限の一覧が同じかどうかで判定する）、応答が含む顧客を閲覧できなくなっている場合は、`unverifiable` の例外を返す（`outcome` は `unknown`。`isDefiniteFailure` は false）。画面は、結果が不明の状態を保ち、`operationId` を捨てない。ログインし直した後に照会するか、現在の認可で取得し直す（確定した失敗として扱って、新しい `operationId` で送り直すと、同じ処理が 2 回行われる）。
- 処理されていない要求は、これまでどおり、確定した失敗（`rejected` の `unauthenticated`、`forbidden`）として答える。
- `unverifiable` と、照会の `applied` は、その `operationId` の要求が処理済みであることだけを示す。送り直した内容が処理されたことは示さない（セッションを失っている間は、内容が同じかどうかを答えない）。結果が不明の間は、画面は、保存（送信）を止める（Registry の `useFormState` は、結果が不明の間、保存を止める。入力は変えられ、変えた値は未保存のまま残る。create-and-edit.md）。変えた内容を送るのは、照会で `rejected` か `not-found` を確かめた後である（新しい `operationId` を使う。`not-found` で内容を変えない場合は、同じ `operationId` で送り直す）。結果を確かめずに、内容を変えた要求を新しい `operationId` で送ると、登録のような操作では、同じ処理が 2 回行われる。照会が `applied` の場合は、処理済みである。別の内容にする必要があれば、その後に、新しい `operationId` で、別の変更として送る。
- 結果が不明の要求は、`api.operations.status(scope, operationId)` で照会する。応答の `state` は、`applied`（処理されていた）、`rejected`、`not-found`（サーバーが受け付けていない。同じ `operationId` でもう一度送ってよい）のどれかである。照会にも、現在のセッション、スコープ、処理に必要だった権限が必要である（権限を失っている場合は 403）。
- `applied` と `rejected` の `result` は、そのときの応答である。上の再送信と同じ条件（権限が変わった、応答が含む顧客を閲覧できない）では `null` になる。`null` の場合、画面は、処理されたことだけを示し、内容は現在の認可で取得し直す。
- 認証の変更（`auth.changePassword`、`auth.acceptInvitation`）も `{ operationId }` を受け取り、再送信と照会ができる。記録する要求の内容（`control.operations()`、`control.requests()`）に、パスワードと招待のリンクの値は含めない。同じ `operationId` で別のパスワードを送った場合は、記録に出ない照合用の値で見分け、`operation-id-reused` で拒否する（前の変更の結果を、成功として返さない）。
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
| 例外（応答が届かない、503、中止、`unverifiable`） | そのまま投げる（hook が `unknown` にする） | そのまま投げる（`unknown`、`aborted`） | そのまま投げる（`unknown`） |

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
  // not-found（届いていない）：同じ operationId のまま、同じ内容を、もう一度送れる
  if (status.state !== "not-found") operation.current = null
  // applied で result が null の場合：保存されているが、そのときの応答は表示できない。現在の認可で取得し直す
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

- **01 Dashboard**：KPI、推移、内訳、MRR の増減は `analytics.values`、`series`、`breakdown`、`bridge`。目標は `analytics.targets`（欠損は `null`）。業務の実績（申込の処理件数）とジョブの件数は `analytics.operations` が別の項目で返す。ジョブの一覧は `jobs.list`、結果不明のジョブの確認は `jobs.get`（再実行ではなく照会）。キャンセルは `jobs.cancel`（応答は要求の受け付けで、停止の確認ではない。できる人とできるジョブは 5 章の表）。新着の保留は、`useDataSignal` の知らせを受けて、画面が取得し直す時期を決める。集計の単位は、日、週、月、四半期、年（`referenceGranularities`）で、時間別は提供していない（9 章。期間「今日」「昨日」は、日別の 1 つの区間として表示する）。Registry の `useAnalysisQuery` には `allowedGranularities: referenceGranularities` を渡す（03 の項）。プランで絞った MRR の増減は、プランの変更による出入り（`transferIn`、`transferOut`）を、新規と解約とは別の項目で返す（9 章）。
- **02 Data Management**：一覧は `customers.list`（要求したページが最後のページより後の場合は、最後のページを `pageIndex` で返す）。`CustomerRow` の契約から求めた項目は、`contracts.view` がなければ `null` である（5 章の表。「確認できません」と、0 件や「契約なし」を区別して表示する）。検索語は、URL の条件にしない（11 章。`router.records` に持つ）。全件の選択の対象は `customers.matchingIds` で固定する。一括操作は `customers.bulk`（対象の ID を渡す。検索条件を渡さない）、結果不明の対象は `customers.states` で照会する。書き出しは `customers.export`（選んだ ID か、検索条件のどちらか）。会社名の重複の確認は `customers.checkName`。担当者に選べるメンバーは `customers.owners`。業務の履歴は `customers.activity`。削除の前の影響は `customers.deletionImpact`（契約の件数は、`contracts.view` がなければ `null`）。会社名の重複の扱いは 5 章。
- **03 Analytics**：期間と比較期間は、画面が Registry の `analysis-period.ts` で解決し、`"YYYY-MM-DD"` の期間を渡す。区間は `buildBuckets` で作り、`Bucket` の `from` と `to`（Date）を `toDateString`（`registry/lib/date.ts`）で `"YYYY-MM-DD"` にして `analytics.series` に渡す。区間は、日付の順で、重ならないこと。集計の単位は、Registry の `useAnalysisQuery` に `allowedGranularities: referenceGranularities` を渡して限る（data-analysis.md、analysis-filters.md の方式。選択肢、既定の単位、期間を変えたときの選び直しが、提供している単位の中で行われる）。Registry の `defaultGranularity`、`reconcileGranularity`、`availableGranularities` を直接呼ぶ場合は、1 日の期間（「今日」「昨日」）と 7 日以下の期間で `"hour"` が返るため、`toReferenceGranularity`（`"hour"` を `"day"` にする）を通し、選択肢から `"hour"` を除く。時間別の区間は、422（`invalid-buckets`）で拒否する。明細の表の並び順、ページ、開いている簡易の詳細は、route の条件（`sort`、`desc`、`page`、`size`、`open`）にある。明細の検索語は、URL に入れない。明細は `analytics.details` に、集計に使った指標、期間、条件をそのまま渡す。選んだ内訳の区分は、条件に混ぜずに `member: { dimension, keys }` で渡す（「その他」は、実際の区分の集合を渡す）。全体の条件と選んだ区分が重ならない場合、応答は `conflict: true`、`rows` は空、`value` は `null` になる（全件の明細にしない）。応答の `value` と `base` で、明細の件数と指標の母集団の違いを示す。閲覧を限った顧客の行は、権限がなければサーバーで除く（`hiddenCount`）。担当者の条件と内訳は、担当者が未設定の顧客を `UNASSIGNED_OWNER`（`"unassigned"`。表示は「未設定」）として扱う。不正な条件と期間は、422 で拒否する（黙って別の条件にしない）。
- **04 Workflows**：契約の登録は `contracts.create`（月額はサーバーが `quoteFee` で求める。`expectedCustomerVersion` で、手続きの途中の顧客の変更を検出する。開始日は、今日の 31 日前から 1 年後まで）。プランと月額の表示は `referencePlans` と `quoteFee`。取り込みは `imports.validate` → `imports.start` → `imports.get`（`reconcileImportResult` と `importOutcome` で照合する）→ `imports.retryFailed`（再試行できる確定した失敗だけ。行は、サーバーが保持している元の入力から決まる）。`imports.get` は、取り込みの方式（`mode`：`"partial"`、`"atomic"`。入力が残っていない取り込みは `null`）を返す。画面は、返された方式を使い、`null` の場合は atomic と同じに扱う（制約の強い側）。入力が残っていない取り込みは、`retryFailed` が `not-retryable` で拒否する（方式が `null` のジョブは再処理できない）。行の `retryable` は、`true` の行だけが再試行できる（値がない行は再試行できない）。再処理のジョブの名前は「〈元のジョブの名前〉の再処理」。再処理の規則（atomic の制約を含む）は 5 章の表。必要な権限と、閲覧できない顧客の扱いは 5 章の表。列の対応付けは `importFields` と Registry の `autoMapColumns`。サンプルは `sampleImportCsv`。CSV の簡易な分割は `parseCsv`（入口から import する。空白だけの行を飛ばす。引用符の中の改行は扱わない。引用符が閉じていない行の検出と、元のファイルの行番号の対応は、使う側で行う）。
- **05 Settings**：保存の単位と hook の対応は `services/settings.ts` の冒頭の表にある。即時保存は `ifMatch` に最後に確認できた版を渡す（組織の標準の通知の設定 `setNotificationDefault` も、項目ごとの版を照合する）。通知の配信は、個人の値（`user`）と、実際に適用される値（`effective`）、強制（`enforced`、理由つき）を分けて返す。パスワードの変更は `auth.changePassword`（再認証が必要。`{ operationId }` を渡す。結果を照会で確かめた後に、別のパスワードへ変える場合は、新しい `operationId` を使う）。結果が不明の間は、パスワードの変更の送信を止める（入力は変えられる。変えた内容を送るのは、照会の後。6 章）。ログアウトの手順は 11 章。設定の項目を直接示す場合は、route の条件 `item` を使う（11 章）。メールアドレスの変更、外部の認証、ファイルのアップロードは提供していない（偽の操作を置かない）。
- **06 Authentication & Onboarding**：ログインの後の復帰先は `parseReturnTo`（11 章）。組織に所属していない利用者（`needsSetup`）だけが Initial Setup へ進む。招待から登録した利用者は、既存の組織に参加し、Initial Setup を通らない。招待のリンクの値と再設定の手続きの値の扱いは 5 章。確認待ちのアカウントと同じメールアドレスで登録し直した場合は、最後の登録の内容（パスワード）を採用し、新しい確認コードを送る。組織の作成（`onboarding.createWorkspace`）は、有効な所属のない利用者だけができる。招待の受け入れ（`auth.acceptInvitation`）は `{ operationId }` を渡す。Getting Started は `onboarding.checklist`（完了は実際のデータから求める。権限のない作業は `available: false`。配置する Page は 18 章）。セッションを失ったときの再認証の画面は、`ReferencePreview` の `sessionLost` で接続する（12 章）。枠が、要求された移動先の代わりにログインの画面や Initial Setup を表示している場合（`replacedFrom` が null でない）は、完了の後に、枠が元の移動先を表示する。画面は、自分で移動しない（12 章）。
- **07 Administration**：5 章の規則。影響の確認は `members.impact`、`roles.impact`（`impactKey` を `roles.update` の `expectedImpactKey` に渡す）。認可の変更は、`control.setMemberRole` などで外から起こせる。変更の結果は、対象の利用者の次の要求から反映される（Data Management と Analytics の保護の検品に使える）。メンバーの通知の移動先は、`admin.members` の `open`（簡易の詳細を開くメンバー）で対象を示す。メンバーの検索語は、URL の条件にしない（11 章）。`members.impact` と `members.remove` の担当の顧客の件数は、操作した利用者が閲覧できる顧客だけを数える。一覧の並び順とページは、route の条件（`sort`、`desc`、`page`、`size`）にある。ロールの選択（`roleId`）と表示（`mode`）を、編集中に替える場合は、画面が未保存の変更を確かめてから `replaceParams` を呼ぶ（11 章）。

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
| データの範囲 | `dataStart`（2023-01-01）から今日まで。累積の指標と率は、期間が範囲の外を一部でも含む場合に `null`（0 にしない）。時点の指標（MRR、契約数、契約企業数）は、期間の最終日の値であり、最終日が範囲の中にあれば値を返す |
| 集計の単位 | 日、週、月、四半期、年。顧客と契約の記録は日付の単位のため、時間別は提供していない（`analytics.series` は、同じ日を 2 つの区間に含む要求を拒否する。区間が 1 つだけの要求は、区間の種類を判定できないため、1 日の値を返す。Registry は、時間別の区間が 2 つ未満になる期間では、時間別を選ばない） |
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
- 取得と購読は、通知の作成時だけでなく現在の対象認可と内容の必要権限（requires）を確認する。閲覧できない応答は withheld=true とし、title は空、target と groupKey は null にする。顧客の閲覧制限と組織も照合する。削除した顧客については名前を含まない閲覧判定用記録を残し、削除前から閲覧を制限された対象の通知を公開しない。現在の権限で閲覧できる削除済み顧客の通知は従来どおり残し、移動先で見つからないことを知らせる。
- UI は認可再確認中と対象データ再取得中を保護し、通知ごとの内容を現在の認可で制限する。詳細は [修正と限定検品](integration-review-fixes.md)。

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
| `data.list` | `status`、`standing`、`regions`、`ownerIds`、`plans`、`sort`、`desc`、`page`、`size`、`open` | workspace | `customers.view` |
| `data.detail` | `customerId`（必須）、`tab` | workspace | `customers.view` |
| `data.create` | なし | workspace | `customers.create` |
| `data.edit` | `customerId`（必須） | workspace | `customers.edit` |
| `analytics.overview`、`analytics.comparison` | 分析の条件、`metric` | workspace | `analytics.view` |
| `analytics.drill-down` | `metric`、`from`、`to`（必須）、条件、`dimension`、`members`、`source`、`sort`、`desc`、`page`、`size`、`open` | workspace | `analytics.view`、`customers.view` |
| `workflow.contract-registration` | `customerId` | workspace | `contracts.manage` |
| `workflow.import` | `jobId` | workspace | `imports.run` |
| `settings.profile`、`settings.notifications` | `item`（直接示す設定の項目） | workspace | なし |
| `settings.organization` | `item` | workspace | `settings.org.view` |
| `auth.sign-in` | `returnTo`、`reason` | public | — |
| `auth.sign-up` | `invitation` | public | — |
| `auth.recovery` | なし | public | — |
| `auth.initial-setup` | なし | session | — |
| `admin.members` | `roleIds`、`statuses`、`sort`、`desc`、`page`、`size`、`open`（簡易の詳細を開くメンバー） | workspace | `members.view` |
| `admin.roles` | `roleId`、`mode` | workspace | `roles.view` |

分析の条件（`AnalysisParams`）：`period`（Registry の `RelativePeriodId`）、`from`、`to`、`comparison`（`ComparisonMode`）、`compareFrom`、`compareTo`、`basis`（比較の方式。`ComparisonBasis`）、`target`（目標との比較を示すか）、`granularity`（`ReferenceGranularity`。Registry の `Granularity` から `"hour"` を除いたもの）、`dimension`（内訳の区分）、`view`（`chart`、`table`）、`regions`、`plans`、`terms`、`ownerIds`。型と、URL で受け付ける値は、Registry の定義から作っている。期間、集計の単位、比較、内訳の区分、指標、表示の方式は、別の項目である（1 つの項目に混ぜない）。Drill-down へは、実際に集計に使った期間と条件（応答の `meta`）を渡す。

- route の ID は変えない。画面の見出しの文言（`title`）は例で、各ページの担当が確定する。
- `destination(route, params)` で作り、`serializeDestination`、`parseDestination`、`toHref(base, destination)`、`parseHref(base, hash)` で URL と変換する。URL は、既存の規約に従い `#/<プレビューのページの ID>?route=<route の ID>&…` の形である。
- URL には、定義した項目だけを書き出す。解釈するとき、定義にない項目と、形式が正しくない値は捨てる。必須の項目が欠けた URL と、不明な route は、移動先として解釈しない（`null`）。
- 利用者が入力した秘密（パスワード、確認コード）は、条件にしない（URL に含めない）。招待の値（`invitation`）は、模擬の招待のリンクの値で、利用者が入力する秘密ではない。
- 個人情報を含みうる値も、条件にしない。**検索語は、URL に入れない**（顧客の検索は連絡先の氏名とメールアドレスに、メンバーの検索は氏名とメールアドレスに一致する。data-browsing.md、search-and-filter.md の規則）。検索語は、履歴の項目ごとの記録（`router.records`）に持ち、戻ったときに復元する。ログインの後の復帰先（`returnTo`）にも入らない。
- URL に書き出すときにも、解釈するときと同じ検証を行う（列挙値、日付、整数の範囲、長さ。解釈するときに捨てる値を、URL に残さない）。一覧の値（`regions`、`members` など）は、重複を除いて書き出す。区切りの文字（`,`）を含む値は、一覧の値にできない（書き出さない）。値の長さの上限は 400 文字、復帰先（`returnTo`）は 1,200 文字（`RETURN_TO_MAX_LENGTH`）である。`signInDestination` は、復帰先がこの長さを超える場合、途中で切らずに、復帰先を付けない（ログインの後は、既定の画面へ移る）。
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
| 条件の変更（絞り込み、並び順、ページ、表示の方式、開いている項目） | `router.replaceParams(destination)`。同じ履歴の項目を置き換える。画面を離れないため、未保存の変更の確認を通さない。画面は作り直されず、新しい `params` を受け取る。`router.entry.arrival` は変わらない。route、または対象（必須の項目。`data.detail` と `data.edit` の `customerId`、`analytics.drill-down` の `metric`、`from`、`to`）が異なる移動先を渡した場合は、画面の移動として扱う（`navigate(destination, { replace: true })` と同じ。確認を通し、画面を作り直す） |
| 利用者の操作によるログアウト | `router.navigate(signInDestination(null, "signed-out"), { onNavigated: () => void backend.api.auth.signOut() })`。未保存の変更を確かめてから、ログインの画面へ移動し、ログアウトする。確認を通さずに `signOut` を呼んだ場合、枠は、保護された画面を外し、ログインの画面の移動先（`auth.sign-in`。`reason` は `signed-out`、復帰先なし）へ移る（URL も置き換える）。同じ利用者がログインし直しても、前の画面には戻らない（ログインの後の移動は、ログインの画面が決める）。失効とは区別する（再認証の画面は出さない）。ログアウトの後に、保護された URL を開いた場合は、ログインしていない状態として、復帰先つきで置き換える |
| 別の利用者への切り替え、セッションの喪失 | 枠が `releaseAll()` を呼び、保護された画面を外す。別の利用者がログインした場合は、前の利用者が開いていた移動先を表示せず、最初の画面に置き換える（Registry の `decideReauthenticationRestore` と同じ判断） |
| 同じ利用者のまま権限を失った場合 | 画面の責務。確認なしの移動（`router.force`）は、`releaseAll()` の後にだけ使う |
| 利用者の操作による組織の切り替え | 画面が受け取る `setWorkspace(workspaceId, { onCancel })` を呼ぶ。未保存の変更がある場合は、確認を通してから切り替える。やめた場合は `onCancel` を呼ぶ（組織の選択の表示を、元に戻す） |
| ほかの場所で起きた組織の変更（別のタブでの切り替え、検証用の操作） | 確認を通さない。`cancelNavigation()` で、表示中の移動の確認を取り消す（前の組織で求めた移動を、新しい組織で行わない。`ReferencePreview` が行う） |
| 戻る操作 | `router.back(fallback)`。アプリの中から開いた画面は履歴を 1 つ戻り、直接開いた画面は `fallback` へ移動する |
| 画面の作り直し | 画面は、スコープ、route、対象（必須の項目）、履歴の項目ごとに作り直される。同じ route を新しい履歴の項目で開いた場合（リンク、別の顧客の詳細）と、同じ履歴の項目のまま対象を替えた場合に、前の画面の状態を持ち越さない。スコープは、画面の利用の条件に合わせる：`workspace` の画面は利用者と組織、`session` の画面（Initial Setup）は利用者、`public` の画面は作り直さない（ログインの成功、組織の作成の後の処理を、同じ画面で続けられる） |
| 移動の後のフォーカスとスクロール | 枠が内容を置き換えたとき（別の画面への移動、組織の選び直し、再認証の完了、対象の変更）に行う。別の履歴の項目へ移動した場合と、置き換えでフォーカスしていた要素がなくなった場合は、ページを先頭までスクロールする。フォーカスしていた要素がなくなった場合は、内容の先頭（`main`）へフォーカスを移す。未保存の変更の確認（`UnsavedChangesProvider` の Alert Dialog）を通った移動では、ダイアログが閉じた後に、同じ判定をする（ほかの Overlay は対象にしない）。フォーカスが内容の外（検証用の操作のパネル）にある場合は、スクロールもフォーカスも動かさない。戻る・進むで来た場合は、どちらも行わない（位置とフォーカスの復元は、画面が行う）。画面が自分でフォーカスを移した場合（見出しなど）は、変えない。最初の表示と、`replaceParams` では動かさない。`main={false}` の場合：内容の外側に `main` があり（`layout` の `AppShellMain`）、その `main` が前の表示から続いているときは、枠は、スクロールもフォーカスも動かさない（`AppShellMain` が、`pageKey` の変化で、見出しへのフォーカスとスクロールを行う）。外側の `main` が、その表示で新しく作られたとき（Minimal Shell の画面から App Shell の画面へ移った、再認証の後）は、`AppShellMain` は最初の表示として扱って動かさないため、枠が、その `main` へフォーカスを移す。内容の中に `main` がある（Registry の `MinimalShell`）ときは、枠が、その `main` へフォーカスを移す。既知の挙動：(a) 戻る・進むで、Minimal Shell の画面と App Shell の画面をまたいだ場合は、枠も `AppShellMain` も動かさないため、フォーカスは `body` に残る（位置とフォーカスを復元しない画面で、戻る・進むを行った場合も同じ）。(b) WebKit で、App Shell の中の、未保存の変更の確認を通った移動の後に、見出しではなく、新しい画面の最初の操作できる要素にフォーカスが移ることがある（18 章） |
| 一覧に戻る場合と、新しく開く場合の区別 | `router.entry.arrival`（その履歴の項目に来た経路）。画面を作るときに読む。`pop`（戻る・進む）のときだけ、記録を復元に使う。`push` と `replace`（Sidebar、リンクから開いた）は、新しい状態から始める。`replaceParams` では変わらない |
| 条件、スクロール、フォーカス、選択の記録 | `router.records.write(name, scope, value)` と `read(name, scope)`。履歴の項目ごとに、記録したときのスコープと組でメモリに持つ。スコープが一致する記録だけを返す。条件と位置（検索語、絞り込み、スクロール、フォーカス）の記録のスコープには `referenceScopeKey`（利用者と組織）を使う。取得したデータ（一覧の行）を記録する場合だけ、`referenceDataScopeKey`（認可の版を含む）で照合する（4 章）。離れる直前に書き、戻ったときに読む。記録は、その履歴の項目に残る（進む・戻るで、もう一度復元できる） |
| 位置の復元そのもの | Registry の `captureListPosition`、`useListPositionRestore`、`captureAnalysisPosition`、`useAnalysisPositionRestore` |

同じ画面の中の状態を、URL のどの操作で変えるか：

| 条件 | 操作 | 理由 |
| --- | --- | --- |
| 絞り込み、並び順、ページ、ページの件数、期間、比較、集計の単位、内訳の区分、指標、表示の方式（`view`） | `replaceParams` | 条件の変更のたびに履歴を増やさない（data-browsing.md、drill-down.md）。`analytics.drill-down` の指標と期間は、下の注記を参照 |
| 同じ画面の中の表示の状態：`open`（簡易の詳細）、`tab`、`mode`、`roleId`（Role Management の選択）、`item` | `replaceParams` | 新しい履歴の項目（`navigate`）にすると、画面全体が作り直される（一覧の状態、入力、スクロールを失う） |
| 別の対象の画面、別の route（一覧 → 詳細、詳細 → 編集、Drill-down の次の階層） | `navigate`、`linkProps` | 戻る操作で、前の画面に戻れる |
| route の条件にない状態（検索語、選択、スクロールの位置） | `router.records` | URL に入れない（検索語は個人情報を含みうる。位置は URL の条件ではない） |

`analytics.drill-down` の `metric`、`from`、`to` は、対象（必須の項目）である。これらを替えると、`replaceParams` を呼んでも、別の明細への移動として扱う（確認を通し、画面を作り直す。`arrival` は `replace` になり、明細の検索語、並び順、位置の記録は復元しない。先頭までスクロールする）。絞り込みの条件（`regions` など）、並び順、ページ、開いている簡易の詳細の変更は、同じ画面のまま行われる。

`replaceParams` は、未保存の変更を確かめない。未保存の変更がある状態で、編集中の対象を替える、または編集の表示を離れる条件の変更（Role Management の `roleId` と `mode`、編集中の `tab` と `item` など）は、画面が、`useNavigationGuard().confirmNavigation(() => router.replaceParams(...))` で確かめてから行う。これらの項目は必須ではないため、枠は画面を作り直さない。画面は、対象ごとの状態（入力、影響の確認）を、自分で対象に結び付ける（対象の ID を `key` にした部品に持つなど）。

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
| `initial` | URL に移動先がない場合に開く移動先。URL を、この移動先の URL に置き換える（履歴の項目は増やさない）。`initial` か `home` の、どちらか一方を必ず渡す |
| `routes` | この個別のプレビューが接続する route と、その描画。接続していない route は、検証用の表示（`UnconnectedDestination`）になる |
| `signedInAs` | 最初からログイン済みにする利用者と組織。既定は、佐藤 花子（本社営業部の所有者）。`null` は、ログインしていない状態から始める（認証の画面） |
| `backendOptions` | 模擬のバックエンドの設定（乱数の種、応答の遅延。既定の遅延は 120ms） |
| `followRealTime` | 模擬の時計を、実時間に合わせて進める（既定は、止めたまま） |
| `sessionLost` | 認証の後の画面を表示している間にセッションを失った場合に、ログインの画面の移動先の代わりに表示する画面（再認証）。`previous`（失う前の利用者）、`destination`（表示していた移動先）、`backend`、`router` を受け取る。同じ利用者がログインし直すと、元の移動先の画面を作り直す。別の利用者がログインした場合は、最初の画面に置き換える。入力の保持と復元は、この画面を渡す側が行う |
| `layout` | 画面の内容の外側に置く、移動しても保たれる画面（App Shell、Sidebar、通知センター）。`children`（画面の内容）、`destination`（表示中の移動先）、`pageKey`（表示している内容の識別子）、`router`、`session`、`scope`、`setWorkspace`、`backend` を受け取る。画面の内容は履歴の項目ごとに作り直されるが、`layout` は作り直されない。Reference Application（08）が使う。セッションの確認が最初に終わるまでは、`layout` を描画しない。`pageKey` と `destination` は、セッションの確認中は直前の値のままにする（確認の前後で内容が同じ場合に、移動として扱われない。Shell の種類を、確認の間に切り替えない。この間、`session` と `scope` は null である）。別の利用者に切り替わった直後は、`destination` を null にする（前の利用者の移動先を、新しい利用者の `session` と `scope` と一緒に渡さない）。`layout` は、現在地（Sidebar の選択、Shell の種類）の判定に、この `destination` を使う（`router.destination` は、URL の移動先であり、枠が置き換える前の値、前の利用者が開いていた値を含むため、使わない）。`destination` は、接続していない移動先の検証用の表示では、その移動先であり、`sessionLost` の画面、組織を利用できなくなった知らせ、定義にない URL の表示では null である。利用者と組織が変わると、`pageKey` は変わる（確定した検証画面の `AppShellMain` の使い方と同じ。検証用の操作のパネルで切り替えた場合も、`AppShellMain` は見出しへフォーカスを移す）。`layout` が `AppShellMain` を使う場合は、`main={false}` にし、`AppShellMain` の `pageKey` に、受け取った `pageKey` を渡す。戻る・進むで来た場合に位置を復元する画面では、`scrollOnNavigate` と `focusOnNavigate` を、`router.entry.arrival` が `pop` のときに働かせない設定にする（app-shell.md の「ページの移動の後のフォーカスとスクロール」） |
| `main` | 画面の内容を `main` の landmark で囲む（既定は true）。Page か `layout` が自分で `main` を持つ場合（Registry の `AppShellMain`、`MinimalShell` を使う場合）は false にする（`main` を入れ子にしない）。false の場合の、移動の後のフォーカスとスクロールの分担は、11 章の表のとおりである（外側の `AppShellMain` が前の表示から続いていれば、`AppShellMain` が行う。新しく作られた場合と、内容の中に `main` がある場合は、枠が、その `main` へフォーカスを移す） |
| `home` | URL に移動先がない場合に表示する、20 種類の route に含まれない画面（共通の基盤の検証画面が使う。通常は `initial` を使う） |

画面が受け取る値（`ReferencePageContext`）：`params`、`backend`、`router`、`scope`、`session`、`setWorkspace`、`replacedFrom`。`replacedFrom` は、枠が、要求された移動先の代わりにこの画面を表示している場合の、元の移動先である（それ以外は null）。

枠の動作：

- 画面は、スコープ、route、対象（必須の項目）、履歴の項目ごとに作り直される（`ReferencePreview` が `key` を付ける。11 章）。認可の版は `key` に含まれない。
- セッションの確認が終わるまでと、別の利用者に切り替わった直後は、保護された画面を描画しない（前の利用者の情報を表示しない）。
- セッションを失った場合は、未保存の変更を確かめずに（`releaseAll`）、保護された画面を外す。`sessionLost` があればその画面、なければログインの画面の移動先（復帰先つき）を示す。利用者が自分でログアウトした場合は、失効と区別する（`sessionLost` の画面を出さず、ログインの画面の移動先へ移る。`reason` は `signed-out`、復帰先なし。同じ利用者がログインし直しても、前の画面には戻らない。手順は 11 章）。
- 別の利用者がログインした場合は、前の利用者が開いていた移動先を表示せず、最初の画面（`initial`、または `home`）に置き換え、置き換えたことを知らせる（検証用の表示。次の移動で消える）。認証の前の画面（`public`）を表示している場合は、置き換えない（ログインの画面が、成功の後の処理と復帰先への移動を続ける）。
- 選んでいる組織の所属を失った場合は、別の組織へ自動で切り替えない。「この組織を利用できなくなりました」と、利用できるほかの組織の選択を示す（`home` の表示中も同じ）。利用できる組織が 1 つもなくなった場合は、組織に所属していない利用者として扱い（Initial Setup の移動先。`home` の表示中は、`scope` が null の `home`）、利用できる組織がなくなったことを知らせる。
- 認証の後の画面を、ログインしていない状態で開いた場合は、ログインの画面の移動先に置き換える。組織に所属していない利用者は、Initial Setup の移動先に置き換える。URL は、要求された移動先のままにする。置き換えた移動先の画面を接続している場合、その画面は `replacedFrom` で元の移動先を受け取る。ログイン、または組織の作成が終わると、枠が元の移動先を表示する（画面は、自分で移動しない。同じ移動先の履歴の項目を重ねないため）。このため、置き換えで表示している Initial Setup は、組織を作成した時点で外れる。組織の作成の後にも工程がある場合、画面は、組織を作成する前に、`router.navigate(destination("auth.initial-setup"), { replace: true })` で Initial Setup の移動先に移ってから続ける（URL の移動先として開いた Initial Setup は、組織の作成の後も外れない）。接続していない場合は、置き換えた理由と、次にできる操作を示す。
- 枠が内容を置き換えたときの、スクロールとフォーカスの扱いは、11 章の表のとおりである。置き換えで表示している Initial Setup から、移動先を移って工程を続ける場合のように、枠が内容を置き換えない操作で、押した要素がなくなるときは、画面が、続ける工程の見出しなどへフォーカスを移す（検品用の画面の「セットアップを続ける」）。
- 枠が画面を置き換えた理由の知らせ（別の利用者がログインした、利用できる組織がなくなった）は、内容の先頭の `role="status"` の領域（`reference-frame-status`）に、「検証用の表示：」を付けて表示する。次の移動で消える。`layout` を使う場合も、`children`（画面の内容）の中に表示される。製品としての知らせの文言と表示は、06 と 08 が決める（18 章）。
- 表示中のバックエンドは `window.__fdReference` にある（検品用）。
- Registry の Page には、`backend`、`router`、`scope` を渡さない。プレビューの側の画面（上の例の `DataListScreen`）が、Registry の hook（`useAccess`、`useBrowseData`、`useFormState` など）でバックエンドに接続し、Page には型付きのデータとコールバックを渡す。接続の動く例は、検証画面 `pages/foundation/foundation-page.tsx`（権限の判断、取得、結果不明の照会、位置の復元）と、検品用の画面 `pages/foundation/harness-page.tsx`（ルーター、未保存の変更、組織の切り替え、再認証）にある。
- App Shell（Sidebar、Header、通知センター、組織の切り替え）は、Reference Application（08）が `layout` に接続する。個別のプレビューで Shell との関係を確かめる場合も、担当が `layout` に Registry の `AppShell` を渡す（`main={false}` にする）。接続の動く例は、検品用の画面 `pages/foundation/shell-harness-page.tsx`（`#/pages-foundation-shell`。組織への所属が必要な画面は `AppShell` と `AppShellMain`、認証の画面は `MinimalShell`）にある。
- `layout` が `destination` で Shell の種類を選ぶ構成（検品用の画面 `shell-harness-page.tsx`）では、`destination` が null の間（別の利用者に切り替わった直後など）は、App Shell の側が表示される。直前の画面が Minimal Shell だった場合、この時点で App Shell が作られ、次の表示で、枠（新しく作られた `main` へ）と `AppShellMain`（見出しへ）が、続けてフォーカスを移す（最終のフォーカスは見出しである）。
- `main={false}` のプレビューで、接続していない移動先の検証用の表示（`UnconnectedDestination`）が、`main` を持たない `layout`（Minimal Shell の route）の中に表示される場合、その表示には `main` の landmark がない（検証用の表示であり、製品の画面ではない）。
- 模擬のデータは、ページのメモリの中だけに持つ（LocalStorage などに保存しない。再読み込みで初期の状態に戻る）。初期化は、検証用の操作と検品だけが行う。

## 13. 検品

### test:pages

```sh
npm run test:pages                                   # 台帳で Pages に登録された spec
npm run test:pages -- --project=desktop              # project を絞る
node node_modules/playwright/cli.js test -c preview/playwright.config.ts preview/tests/pages-dashboard-strategic.spec.ts --project=desktop   # 個別の限定再現
```

- `test:pages` は [`preview/test-ledger.json`](../../../preview/test-ledger.json) で Pages に登録されたspecだけを選ぶ。新しい `preview/tests/pages-<グループ>-<内容>.spec.ts` は命名だけでは選ばれない。台帳に所有区分を一つ登録し、[`preview-test-ledger.mjs`](../../../scripts/quality/preview-test-ledger.mjs) の `check` で漏れと重複がないことを確認する。SSR用specはSSRに登録し、Pagesと二重登録しない。4区分の和集合とscope判定は[CI検品の運用](../../quality/ci-verification.md)に記す。
- 入口の `test:pages` は台帳から生成したPlaywright `--test-list` で選択する。個別の限定再現では明示したspecパスまたはproject・ファイル・完全なタイトル階層を含む一時的な `--test-list` を使う。worktreeのディレクトリ名をテスト選択の条件にしない。
- ブラウザを使わない単体の検品は、`desktop` の project だけで実行する（既存の方式。`test.skip(info.project.name !== "desktop", …)`）。WebKit でも実行する検品には `@webkit` を付ける。
- ページを開く spec は、`collectPageErrors(test)` を呼ぶ（`preview/tests/page-errors.ts`）。既知の環境の事象の条件を広げない。`collectPageErrors` は、WebKit のポインターの入力がページに届くことの確認（`preview/tests/pointer-guard.ts`）と、環境変数を指定したときだけ働く負荷の再現（`preview/tests/load-simulation.ts`）も取り付ける。
- Overlay を開いた後、中の部品を操作する前と、位置を確かめる前に、`openedOverlay(locator)`（`preview/tests/helpers.ts`）で開き終わるまで待つ。ホバーの後の状態を待つ条件は、ホバーの前から成り立つ条件にしない。理由と、単独では再現しない失敗の調べ方（負荷の再現）は、[検品の安定化](./verification-stability.md) にある。
- 応答の順序は、`control.hold` と `control.release` で決める。時間は `clock.advance` で進める。固定の時間の待機（`waitForTimeout`）を書かない。

共通の基盤の検品（後続の担当が、期待値の例として参照できる）：

| ファイル | 内容 |
| --- | --- |
| `pages-foundation-fixture.spec.ts` | 時計、日付、種付きの再現性、参照整合性、顧客と契約の分離、集計の業務ルール |
| `pages-foundation-service.spec.ts` | 認証、認可、スコープの隔離、操作の結果と集計の整合、競合、結果不明、冪等な再送信、保留と解放、取り込み、通知、設定、メンバーとロール、初期化 |
| `pages-foundation-routes.spec.ts` | route の ID、URL との変換、復帰先、利用の条件 |
| `pages-foundation-preview.spec.ts` | 検証画面（`#/pages-foundation`）でのブラウザの検品、スクリーンショット |
| `pages-foundation-harness.spec.ts` | 個別のプレビューの枠とルーター（`#/pages-foundation-harness`）：URL の置き換え、移動の確認、戻る・進むの取り消しと再開、一覧の記録とスコープ、捨てた履歴の項目の記録、画面の作り直しと `layout`、条件の変更（`replaceParams`）、利用者と組織の切り替え、セッションを失ったときの保護、ログアウト、別の利用者のログイン、認証の前の画面と Initial Setup、移動の後のスクロールとフォーカス |
| `pages-foundation-shell.spec.ts` | 枠に Registry の App Shell を `layout` として接続した構成（`#/pages-foundation-shell`）：最初の表示、移動の後の見出しへのフォーカス、未保存の変更の確認を通った移動、`MinimalShell` の画面との行き来、再認証の後、検証用の操作で、枠と App Shell が、フォーカスとスクロールを重ねて動かさず、どちらも動かさない経路もないこと。`layout` が、前の利用者の移動先を、別の利用者と一緒に受け取らないこと |
| `pages-foundation-registry.spec.ts` | Registry と preview の責務の分離（下の「Registry の Page の規則」） |
| `pages-foundation-ssr.spec.ts` | SSR と Hydration |

### Registry の Page の規則

`pages-foundation-registry.spec.ts` が、すべての担当の `registry/pages/` を対象に、次を確かめる（担当ごとに同じ検品を書かない）。

- `registry/` のファイルは、`preview/` のファイルを import しない。相対の import と `@/` の import は、`registry/` の中に解決される。import は、構文解析（Vite の `parseAst`）で取り出す（`import type`、`export … from`、`import()`、`require()`、型の `import("…")`、`import x = require("…")` を含む）。文字列ではない指定の `import()` と `require()`、`import.meta.glob` は使わない。
- `registry/components`、`registry/patterns`、`registry/lib`、`registry/hooks` は、`registry/pages` を import しない（下の層が、上の層に依存しない）。
- `registry/pages` の `.tsx` は、hook、Context、関数の props（`onClick={…}` など）を使う場合に、ファイルの先頭で `"use client"` を宣言する。使わない場合は宣言しない（Components と Patterns と同じ規則）。
- `registry/pages` は、プレビュー専用の名前（`createReferenceBackend`、`ReferencePreview`、`useReferenceBackend`、`__fdReference`）を参照しない。

### SSR の検品の追加

PagesのSSR用specは [`preview/test-ledger.json`](../../../preview/test-ledger.json) のSSR区分に一意登録する。`test:ssr` がそのspecを選び、`test:pages` はPages区分のspecだけを選ぶ。ファイル名だけでは入口に含まれず、両区分への登録は台帳監査で拒否される。追加後は `node scripts/quality/preview-test-ledger.mjs check` で所有区分とID集合を確認する。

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

この節は Pages 固有の契約書内にあるが、**リポジトリ全体の実装・検品・レビューに適用する共通の検品規約**である。全担当 Bot は作業前にこの節を読む。以下の7段階はローカル正式検品の構成である。Linux Qualityは排他的なブラウザlane（一覧は `scripts/quality/parallel-selection.mjs` の `LANES`）と独立した静的・site・Registry等のjobに分ける。台帳、変更範囲、原票、判定は[CI検品の運用](../../quality/ci-verification.md)に記す。

macOS のローカル正式検品は次のコマンドで行う。Linux の GitHub Actions の正式検品は、下のCI限定の補足に従う。

```sh
caffeinate -i -s scripts/verify/full-pair.sh <新しい空の出力先> <PREVIEW_TEST_PORT>
```

- macOS の `full-pair.sh` は、1 回の起動で次の 7 段階を 2 回続けて実行する：`typecheck` → `preview:build` → `test:tokens` → `test:ssr` → `test:patterns` → `test:pages` → `test:components`。
- `test:components`、`test:patterns`、`test:pages`、`test:ssr` は台帳上で排他的なspecを選ぶ。ローカル7段階は4区分の全件を含み、旧方式の重複実行は行わない。
- `full-pair.sh` の生の判定は、`verdict.json` と終了コードで行う。`summary.jsonl` の 14 行（7 段階 × 2 回）がすべて成功し、失敗、flaky、中断、未実行、製品の例外、Vite の再読み込み、環境の異常が 0 件で、各回の前後で HEAD が同じで、作業ツリーに変更がないこと。この判定条件は変えない。**v0.1.0 の初回公開に限り、macOS の2連続合格そのものは公開の必須条件としない**（[公開判断](../registry-gallery/quality-release.md#publication-decision-for-verification-findings)）。
- 守ること（Patterns Integration Review の 12 章と同じ）：Playwright は 3 ワーカー。排他ロック（`flow-design-verify.lock`）は、同じリポジトリのすべての worktree が共有する。同じマシンで全件の検品を同時に実行しない。出力先は空のディレクトリにし、再利用しない。検品中に対象のコードを変更しない。AC 電源に接続する。正式な Node.js の LTS を使う。
- 環境の異常で中断した実行は、成功に数えない。
- Linux の正式全件検品は固定候補で必ず起動し、生の失敗をそのまま保全する。v0.1.0 初回公開は終了を待たずに並行でき、全件合格も失敗ごとの例外承認も必須ではない。重大な製品・安全性・アクセシビリティ等の問題は修正または対象機能を公開範囲から除外し、判明した失敗の未検証範囲を[公開判断の記録](../registry-gallery/quality-release.md#publication-decision-for-verification-findings)に残す。公開判断は生の `raw-verdict.json` を成功に書き換えない。v0.1.0 Pages gateは同一SHA・最新attemptの `plan`、`static`、`site-browser`、`registry-install` 成功を別に判定する。
- 全件の検品の間は、macOS の Mission Control を数秒より長く開いたままにしない。Mission Control の表示中と、Space を切り替える動きの間、Playwright の WebKit はポインターの入力を正しく受け取らない。検品は、入力が届くまで待つが、検品の制限時間（30 秒）より長く続くと失敗する。待った操作の件数は、`summary.jsonl` の `pointerGuard` に残る（[検品の安定化](./verification-stability.md)）。

#### 検品失敗への対応

検品の目的は製品の品質を保証することであり、テストの合格自体を目的にしない。原因が不明な失敗に対して、全件検品を成功するまで繰り返さない。

1. 失敗したテストを限定的に再実行し、ログとトレースから原因を調査する。製品コード、テストコード、実行環境のどこに問題があるかを区別する。
2. 製品コードに問題があれば製品コードを修正する。テストの仕様、待機条件、タイムアウトなどが不適切なら、根拠を記録してテストを修正する。環境異常が原因なら環境を改善し、不要なコード変更は行わない。
3. 検品を通過させるためだけの期待値変更、タイムアウト延長、`skip`、`retry`、例外の除外を禁止する。可能な限り、修正前に失敗し、修正後に成功する回帰テストを用意する。
4. 独立レビューでは、修正内容に加え、テストが本来保証すべき品質を維持していることを確認する。
5. 固定した製品候補で Linux の正式全件検品を起動し、得られた生の失敗を保全してから調査・分類する。GitHub ActionsのQualityは対象の排他的laneと独立jobを実行し、その証拠を残す。v0.1.0の公開は全件の終了を待たず、公開後に得た失敗も同じ手順で調べる。候補のコード・試験・生成物を変えた場合は、証明された日付のみの例外を除き、新しい SHA で必要な正式検品を起動する（全件のlaneは、内容と検品の条件が同一であることを証明した場合に限り、前に受理された結果を再利用する。下のCI限定の補足）。失敗を合格まで繰り返さず、原因と製品影響が不明な場合はその未検証の保証を明示して重大な問題の兆候を調べる。重大な問題を修正も安全に除外もできなければ公開を保留する。macOS 2連続合格や個別の例外承認はv0.1.0公開の必須条件としない。詳細な判断と日付だけの例外は [Quality and release operations](../registry-gallery/quality-release.md#publication-decision-for-verification-findings)に一元化する。

環境由来の報告を失敗から除外する場合も、原因と影響を実測し、除外条件を限定し、ほかの例外を引き続き検出できることを確認する（[検品の安定化](./verification-stability.md)）。

#### GitHub Actions の Quality での全件の検品（CI 限定の補足）

この項はGitHub ActionsのQuality（`.github/workflows/quality.yml`）に適用する。ローカルの `full-pair.sh` は上記の7段階を2回実行し、共有ロック、原ログ、同一HEADとclean状態、`verdict.json` の条件を維持する。CIの選択と原票の詳細は[CI検品の運用](../../quality/ci-verification.md)に記す。

- `plan` は変更範囲を判定する。`static` は型検査、Preview build、tokens、site、Registry、source等の静的検品を行う。既知のsiteだけ、Agent Skills本文・fixtureだけ、個別Preview区分だけの変更は該当jobを選び、未知path・共有基盤・lockfile・CI判定変更は全件を選ぶ。全範囲共通の `quality-summary` は必要jobの結果とskipを照合する。
- `full=true` の通常候補では、`preview-full-lane` がSSRの4 projectを1 lane、Patterns Chromiumの`desktop`と`mobile`を各1 lane、Patterns WebKitを1 lane、Pages ChromiumとPages WebKitをそれぞれspec file単位の番号付きのlane（`pages-chromium-<n>`、`pages-webkit-<n>`）、ComponentsをChromium系・WebKit系の各1 laneに分け、各laneを独立runnerで実行する。laneの一覧は `scripts/quality/parallel-selection.mjs` の `LANES` だけで定義する。各laneは `.node-version` のNode.js、固定したactions、lockfileからの `npm ci`、ポート5489、laneごとのPlaywright workers（`ssr` は3、他のlaneは2。`LANES` の `workers`）、既存のproject・skip・retry・timeoutを使う。`lane-start` は台帳と現在のcheckoutのPlaywright列挙から排他的な `selection.txt` を生成し、実行はその `--test-list` とprojectを明示する。
- 各laneは前後のHEAD/treeとclean状態、run ID・attempt・`github.sha`、job・runner・Node/npm/Playwright/browser、入力digest、選択ID、実際の終了コード、Playwright JSON、rawログ、events・heartbeat、browser導入後に実起動して測った `runtime-versions.json`、生成されたtrace等を同じattempt名のartifactに保存する。`preview-full-run1` は `LANES` の全laneのartifact（laneごとに1件）を実バイトとGitHub ID/digestで認証し、選択と結果のID集合、実測版と固定依存の一致、失敗、skip、flaky、中断、ログ異常を照合して `raw-verdict.json` を保存する。rawの失敗を消さず、`review_eligible` は原票が完全で個別評価可能な失敗があるときだけ真にする。
- 最終check名 `preview-full` の `judge` は同一attemptの全laneの原票を再取得・再検査する。生の合格は `decision: "raw-pass"`、承認された個別失敗は `decision: "evaluated-failures"`、原票不成立や承認不成立はfailとして `verdict.json` に記録する。`plan` と `static` の成功、対象checkout・job・artifactの同一性、各IDの一回だけの実行を要求し、別run・attempt・SHAの証拠、欠落、重複、cancelを受け付けない。判定jobではブラウザを起動しない。`preview-full-run1` の生のfailureは承認後も残る。
- `full=true` のrunで、前のQuality runに、同じGit tree、または公開日とrelease notes（`registry/releases/manifest.json`、`registry/releases/v<版>-release-notes.md`）だけが違うtreeの、受理された全件の結果（全laneのすべてのtestが合格した `decision: "raw-pass"`）がある場合は、`preview-full-reuse` がtreeの比較を記録し、release notesと公開日だけが違う場合は元のtreeの再構成、laneの入力にreleaseのpathを指す文字列がないこと、Previewのproduction buildの一致も確かめ、元の全laneのrunner imageの版がこのrunと同じであることを確かめたうえで、laneを実行せずにその結果を再利用する。証明はartifact `preview-reuse-<run>-<attempt>-proof` に、判定は `preview-full` の `verdict.json`（`decision: "reused-full"`）に残す。同一性を証明できない場合、runのattemptが2以上の場合、`preview-full-reuse` のstepが失敗した場合（検索、build、uploadの誤りとtimeout）、`preview-full-reuse` のjobが失敗するか取り消された場合は、全laneを実行する。`preview-full` の再利用の判定（`full-reuse.mjs judge`）が失敗した場合は、そのattemptではlaneを実行せず、`preview-full` が失敗する（回復は「Re-run all jobs」で、全laneを実行する）。`static`、`site-browser`、`registry-install`、Skills、変更範囲限定の検品は再利用しない。条件の詳細は[CI検品の運用](../../quality/ci-verification.md#全件の結果の再利用preview-full-reuse)に記す。
- 全件対象外のPRでは全件のlane（`preview-full-lane`）、raw集約、保護review、正式judgeをskipし、該当する `preview-scoped`、`site-browser`、`registry-install`、`skills-package`、`skills-fixtures` と `static` を判定する。Previewの区分を選んだPRでは、選ばれた区分に属する全件のlaneだけを同じ選択・同じ証跡形式で並列に実行し（`preview-scoped (<lane>)`）、`preview-scoped` が計画したlaneの過不足、各laneの選択と実行のID、laneの和集合と区分の列挙の一致を判定する。`plan` が失敗して範囲が不明なら `preview-full` と `quality-summary` は不合格にする。

公開日だけの変更は、既存の正式Linux証拠を持つ固定基点の直接子で、`registry/releases/manifest.json` の `v0.1.0.release.date` 以外のソース差分がなく、生成差分がその日付と直接の表示だけであると証明した場合に限り、変更箇所の限定検品にできる。固定版の113 JSONと1 tarball、製品・試験・依存・routeは不変とし、最終SHAの `static`、`site-browser`、`registry-install`、権利・配布物の確認を維持する。`date-only-ci.mjs` の継承判定は基点の受理済み全件判定を要求するが、v0.1.0 Pages gateは同一SHA・最新attemptの `plan`、`static`、`site-browser`、`registry-install` を別に判定し、全件判定の完了を待たない。文書やCIの変更を日付変更と同じcommitに含めた場合は日付だけの例外を使用しない。v0.1.1の公開gateはこの例外を使用しない。

#### Linux の全件検品に失敗した場合の評価経路

保護Environment `linux-full-failure-review` の個別評価は全件失敗への任意の追加判定であり、v0.1.0 Pages gateの必須条件ではない。生の失敗は `raw-verdict.json` と元のlane終了コードに残し、評価だけで成功へ書き換えない。必要なEnvironment設定、承認コメントの機械可読schema、失敗ごとの原因・影響・根拠、同一run/attempt/SHA・artifact・jobの照合は[CI検品の運用](../../quality/ci-verification.md#失敗と限定再現)と[失敗記録](../../quality/linux-failure-review.md)に従う。required reviewersの明示登録、prevent self-review、管理者bypass禁止、独立Userの権限が欠ける場合、または原因・影響が未確定の失敗は承認を正式成功にしない。v0.1.0初回公開の独立した判断条件は[公開判断](../registry-gallery/quality-release.md#publication-decision-for-verification-findings)を適用する。

2026-12-11 の所有者判断により、v0.1.1 の Pages gate も v0.1.0 と同じく、同一SHA・最新attemptの `plan`、`static`、`site-browser`、`registry-install` の成功を判定し、`preview-full-run1`、`preview-full-review`、`preview-full` の結果を要求しない。正式 Linux 全件検品は承認SHAで起動し、生の失敗を成功に書き換えずに保全し、v0.1.1 GitHub Release の補足で既知事項として開示する。Pages の deploy より前に、最終の全件検品で、製品・安全・セキュリティ・データ完全性・アクセシビリティ・権利に関する重大な不具合、または原因が不明な失敗が示された場合は、まだ行っていない公開の手順を行わず、所有者が判断する。Pages の deploy の後に示された場合は、Release の補足に追記し、対応を所有者が判断する。macOS の `full-pair.sh` の2連続合格も、v0.1.0 と同じく v0.1.1 公開の必須条件としない。v0.1.0 の Release・tag・archive・manifest の記録が変わっていないことも確認する（[手順](../registry-gallery/release-preparation.md#v011-publication-condition)）。

2026-12-21 の所有者判断により、v0.1.2 の Pages gate も v0.1.1 と同じ条件を使用する。正式 Linux 全件検品の扱いも v0.1.1 と同じで、失敗は v0.1.2 GitHub Release の補足で既知事項として開示する。v0.1.0 と v0.1.1 の両方の Release・tag・archive・manifest の記録が変わっていないことを確認する（[手順](../registry-gallery/release-preparation.md#v012-publication-condition)）。

v0.1.3 の Pages gate も v0.1.2 と同じ条件を使用する。正式 Linux 全件検品の扱いも同じで、失敗は v0.1.3 GitHub Release の補足で既知事項として開示する。v0.1.0、v0.1.1、v0.1.2 のすべての Release・tag・archive・manifest の記録が変わっていないことを確認する（[手順](../registry-gallery/release-preparation.md#v013-publication-condition)）。

v0.1.4 の Pages gate も v0.1.3 と同じ条件を使用する。正式 Linux 全件検品の扱いも同じで、失敗は v0.1.4 GitHub Release の補足で既知事項として開示する。v0.1.0、v0.1.1、v0.1.2、v0.1.3 のすべての Release・tag・archive・manifest の記録が変わっていないことを確認する（[手順](../registry-gallery/release-preparation.md#v014-publication-condition)）。

v0.1.5 の Pages gate も v0.1.4 と同じ条件を使用する。正式 Linux 全件検品の扱いも同じで、失敗は v0.1.5 GitHub Release の補足で既知事項として開示する。v0.1.0、v0.1.1、v0.1.2、v0.1.3、v0.1.4 のすべての Release・tag・archive・manifest の記録が変わっていないことを確認する（[手順](../registry-gallery/release-preparation.md#v015-publication-condition)）。

v0.2.0 の Pages gate も v0.1.5 と同じ条件を使用する。正式 Linux 全件検品の扱いも同じで、失敗は v0.2.0 GitHub Release の補足で既知事項として開示する。v0.1.0、v0.1.1、v0.1.2、v0.1.3、v0.1.4、v0.1.5 のすべての Release・tag・archive・manifest の記録が変わっていないことを確認する（[手順](../registry-gallery/release-preparation.md#v020-publication-condition)）。

v0.2.1 の Pages gate も v0.2.0 と同じ条件を使用する。正式 Linux 全件検品の扱いも同じで、失敗は v0.2.1 GitHub Release の補足で既知事項として開示する。v0.1.0、v0.1.1、v0.1.2、v0.1.3、v0.1.4、v0.1.5、v0.2.0 のすべての Release・tag・archive・manifest の記録が変わっていないことを確認する（[手順](../registry-gallery/release-preparation.md#v021-publication-condition)）。

v0.2.2 の Pages gate も v0.2.1 と同じ条件を使用する。正式 Linux 全件検品の扱いも同じで、失敗は v0.2.2 GitHub Release の補足で既知事項として開示する。v0.1.0、v0.1.1、v0.1.2、v0.1.3、v0.1.4、v0.1.5、v0.2.0、v0.2.1 のすべての Release・tag・archive・manifest の記録が変わっていないことを確認する（[手順](../registry-gallery/release-preparation.md#v022-publication-condition)）。

v0.2.3 の Pages gate も v0.2.2 と同じ条件を使用する。正式 Linux 全件検品の扱いも同じで、失敗は v0.2.3 GitHub Release の補足で既知事項として開示する。v0.1.0、v0.1.1、v0.1.2、v0.1.3、v0.1.4、v0.1.5、v0.2.0、v0.2.1、v0.2.2 のすべての Release・tag・archive・manifest の記録が変わっていないことを確認する（[手順](../registry-gallery/release-preparation.md#v023-publication-condition)）。

v0.2.4 の Pages gate も v0.2.3 と同じ条件を使用する。正式 Linux 全件検品の扱いも同じで、失敗は v0.2.4 GitHub Release の補足で既知事項として開示する。v0.1.0、v0.1.1、v0.1.2、v0.1.3、v0.1.4、v0.1.5、v0.2.0、v0.2.1、v0.2.2、v0.2.3 のすべての Release・tag・archive・manifest の記録が変わっていないことを確認する（[手順](../registry-gallery/release-preparation.md#v024-publication-condition)）。

v0.2.5 の Pages gate も v0.2.4 と同じ条件を使用する。正式 Linux 全件検品の扱いも同じで、失敗は v0.2.5 GitHub Release の補足で既知事項として開示する。v0.1.0、v0.1.1、v0.1.2、v0.1.3、v0.1.4、v0.1.5、v0.2.0、v0.2.1、v0.2.2、v0.2.3、v0.2.4 のすべての Release・tag・archive・manifest の記録が変わっていないことを確認する（[手順](../registry-gallery/release-preparation.md#v025-publication-condition)）。

## 14. 担当ごとのファイル

並行する担当が同じファイルを編集しないよう、次のように分ける。

| 種類 | 担当が作る・編集するファイル | 編集しないファイル |
| --- | --- | --- |
| Registry の Page | `registry/pages/<グループ>/<page>.tsx` | `registry/patterns/`、`registry/components/`（不具合は報告する） |
| 個別のプレビュー | `preview/src/reference/pages/<グループ>/*` | `preview/src/reference/` の直下と `services/`、`adapter/`（共通の基盤） |
| プレビューの一覧 | `preview/src/reference/pages/<グループ>/catalog.ts` | `preview/src/catalog.ts`、`pages/catalog.ts` |
| 検品 | `preview/tests/pages-<グループ>-*.spec.ts` と台帳のPages区分への一意登録 | `package.json`、`preview/playwright.config.ts`、`scripts/verify/full-pair.sh`、`scripts/verify/parallel-lane.sh`（CI実行入口） |
| SSR の検品 | `preview/src/ssr/pages-<グループ>-*.tsx`、`preview/tests/pages-<グループ>-ssr.spec.ts` と台帳のSSR区分への一意登録 | 既存の `ssr-*.spec.ts` |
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
| 検索語を URL に入れない | `data.list` と `admin.members` の条件に、検索語を含めない。履歴の項目の記録（`router.records`）に持つ | 検索語は、氏名、メールアドレス、電話番号に一致しうる。確定した Patterns の規則（data-browsing.md、search-and-filter.md）と同じ。共有した URL とブックマークでは、検索語は復元されない |
| 時間別の集計を提供しない | 集計の単位は、日、週、月、四半期、年。時間別の区間は 422 で拒否する | 顧客と契約の記録は、日付の単位である。1 日の値を、時間ごとの値として返すと、合計が 24 倍になる。時刻を持つ業務データ（未確定の時刻、夏時間）の表示は、Registry の Patterns の検証画面（Data Analysis）で確かめている |
| 会社名の重複と、閲覧を限った顧客 | 会社名は、組織の中で重ならない。閲覧できない顧客との重複も、重複として応答する（相手の顧客の項目は返さない） | 一意の制約を守ることと、存在を知らせないことは、両立しない。制約を外すと、同じ会社名の顧客が 2 件できる |
| 削除できるか（`canDelete`）を、契約の権限にかかわらず返す | 契約の件数は `null` にし、削除できるかだけを返す | 契約のある顧客の削除は、サーバーが `has-contracts` で拒否する。削除の権限がある利用者は、操作の結果から同じことが分かる |
| 処理済みの要求の、権限が変わった後の応答 | 照会は値のない `applied`、再送信は `unverifiable` の例外にした | 処理した時点の応答（契約から求めた値、後で閲覧を限った顧客）を、閲覧できなくなった利用者に返さない。処理済みの操作を「処理されていない」（`rejected`）と答えない |
| 模擬の秘密の値 | 確認コード、招待のリンクの値、再設定の手続きの値は、乱数の種と発行の順番から決める | 検品で、同じ値を再現できるようにするため。暗号の強度はないことを、5 章に明記した |
| 画面の `key` のスコープを、利用の条件に合わせる | `public` は作り直さない。`session` は利用者ごと。`workspace` は利用者と組織ごと | ログインの成功と、組織の作成の後の処理（復帰先への移動、Initial Setup の後の工程）を、同じ画面で続けられるようにするため |
| 別の利用者がログインした場合 | 前の利用者が開いていた移動先を表示せず、最初の画面に置き換える | Registry の `decideReauthenticationRestore`（別の利用者には、前の移動先を表示しない）と同じ判断 |
| 条件の変更を、確認なしで URL に反映する | `router.replaceParams` を加えた | 条件の変更は、画面を離れない。drill-down.md と data-browsing.md は、条件を `history.replaceState` で同期すると定めている |
| Registry の関数を、重ねて持たない | `zonedStartOfDay`、`isValidTimeZone` は、Registry（`analysis-time.ts`）のものを使う | 同じ名前で、引数の順序が異なる関数を公開すると、取り違えても型の検査で検出できない |
| セッションを失った後の、処理済みの要求の再送信 | 権限を失った場合と同じく、`unverifiable` の例外にした（別の利用者のセッションの場合を含む） | 確定した失敗（`rejected` の `unauthenticated`）として答えると、画面が新しい `operationId` で送り直し、同じ処理が 2 回行われる。別の利用者のセッションで分かるのは、その `operationId` と内容の要求が処理済みであることだけで、応答の値は返さない |
| 確認待ちのアカウントへのログイン | 正しいパスワードの場合に `verification-required` を返す | 登録の途中で離れた利用者が、確認の手続きに戻れるようにするため。登録の申請とログインを組み合わせると、登録済みかどうかを区別できる（5 章）。区別をなくすには、この応答を `invalid-credentials` と同じにする必要があり、確認の手続きに戻る手段がなくなる |
| 条件と位置の記録のスコープ | 利用者と組織（`referenceScopeKey`）。取得したデータの記録だけ、認可の版を含める | list-and-detail.md は、記録のスコープを組織にしている。認可の版は、組織の中の関係のない変更でも進むため、含めると、検索語と位置を復元できなくなる |
| 対象（必須の項目）が変わったら、画面を作り直す | 枠の `key` に、必須の項目の値を含めた。`replaceParams` は、対象が異なる場合、移動として扱う | 同じ履歴の項目のまま、別の顧客の詳細や編集に替えたときに、前の顧客の状態を持ち越さない |
| 移動の後のフォーカスの先 | 内容の先頭（`main`）。見出し（h1）にはしていない | app-shell.md は h1（なければ `main`）と定めている。枠は、各 Page の見出しの構成を知らないため、`main` にした。`AppShellMain` を使う場合（`main={false}`）は、`AppShellMain` が h1 へ移す |
| 結果が不明のときの Alert の role | `role="alert"`（確定した表示の例と同じ） | create-and-edit.md の unknown の例に合わせた。2 回目の修正では、status の領域の中に置いていた（領域の全体が、もう一度読み上げられる可能性があった） |
| 知らせ（`backend.subscribe`）に、記録の ID を含めない | `data`、`notification`、`job` の知らせは、組織（と、`data` は種類と起点）だけを持つ | 知らせは、すべての購読に届く。閲覧できない記録（閲覧を限った顧客、ほかの人あての通知、閲覧できないジョブ）の ID を、知らせから読み取れないようにする。通知の内容は、`api.notifications.subscribe` で、宛先のセッションにだけ届く |
| 利用者の操作によるログアウトの後の表示 | ログインの画面の移動先へ移る（URL を置き換える。復帰先を付けない） | 「復帰先なし」と一致させるため。URL に前の画面の移動先を残すと、同じ利用者がログインし直したときに、枠が前の画面を表示する |
| セッションを失っている間の、内容の異なる再送信 | 内容が同じかどうかを答えず、`unverifiable` にする | セッションのない呼び出しに、パスワードが合っているかを知らせないため。`unverifiable` と照会の `applied` は、その `operationId` の要求が処理済みであることだけを示す（6 章） |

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
| A-8 | 招待のリンクの値が、招待の ID から推測できる | 招待の ID の文字列を含まない、種付きの乱数から作る値にした。再設定の手続きの値（`ticket`）も同じ扱いにした（種と発行の順番からは計算できる。2 回目の R2A-5） |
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
| A-19 | 認証の模擬：登録のやり直しでパスワードを上書きする。確認コードの再送で試行の回数が 0 に戻る。ほかの人のジョブをキャンセルできる | 多要素認証の再送で、回数を戻さない。キャンセルは、始めた利用者か所有者に限った。登録のやり直しは、最後の登録の内容を採用する動作のままにした（16 章） |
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

### 2 回目（対象：`aa8063c..2a18650`。1 回目の修正の確認を含む）

1 回目とは別のレビュー担当が、同じ 3 つの観点で確かめた。

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A：安全性、状態、データの整合 | 0 | 1 | 6 | 7 |
| B：UI/UX、アクセシビリティ、資料 | 0 | 2 | 3 | 7 |
| C：Registry との責務の分離、契約、検品 | 0 | 2 | 7 | 8 |
| 合計 | 0 | 5 | 16 | 22 |

High（5 件。すべて修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R2A-1 | 削除の影響の照会（`customers.deletionImpact`）が、`contracts.view` のない利用者に契約の件数を返す | 件数を `null` で返す。検品を追加した |
| R2B-1 | 結果が不明の要求を照会した後、「登録されたかを確認」のボタンがなくなり、フォーカスが `body` に移る | 照会の結果が確定したら、フォーカスを「顧客を登録」へ移す。検品を追加した |
| R2B-2 | 選んでいる組織の所属を失ったときに、検証画面（`home`）が「組織に所属していません」と表示する。検証用の操作の組織の選択が、別の組織を選んでいるように表示する | `home` の表示中も、組織を利用できなくなった知らせと、選べる組織を示す。選択には「選んでいません」を示す |
| R2C-1 | `data.list` と `admin.members` の検索語を URL の条件にしており、確定した Patterns の規則（個人情報を含みうる値を URL に入れない）と食い違う | 検索語を route の条件から外し、履歴の項目の記録（`router.records`）に持つ。規則を 11 章に加えた |
| R2C-2 | Registry が 1 日の期間に選ぶ時間別の区間を、`analytics.series` が拒否せず、1 日の値を時間ごとの値として返す（合計が 24 倍になる）。分析の条件の型を、Registry の型を使わずに写している | 同じ日を 2 つの区間に含む要求を 422 で拒否する。集計の単位から時間別を除いた型（`ReferenceGranularity`）を定め、型と URL の値を Registry の定義から作る |

Medium（16 件。13 件を修正した。2 件は資料を実装に合わせ、1 件は判断を求める事項として記録した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R2A-2 | 処理済みの要求の応答（契約から求めた値、後で閲覧を限った顧客）が、権限を失った後も、照会と再送信で読める | 利用者の権限が処理した時点と異なる場合と、応答が含む顧客を閲覧できない場合は、値を返さない（照会は `result: null`、再送信は `unverifiable`） |
| R2A-3 | 会社名の重複の確認から、閲覧を限った顧客が存在することが分かる。資料は「重複の確認に含めない」と書いている | 実装は変更していない（一意の制約を優先する）。資料を実装に合わせ、判断を 16 章に記録した |
| R2A-4 | 確認コードの照合の失敗の回数から、アカウントの有無が分かる | 登録のないメールアドレスの再設定と、登録済みのメールアドレスでの登録にも、照合が常に失敗する記録を作り、同じ規則で回数を数える |
| R2A-5 | 確認コード、再設定の手続きの値、招待のリンクの値が、公開された値（乱数の種、発行の順番）から計算できる。資料は「推測できない」と書いている | 実装は変更していない（検品で同じ値を再現するため）。資料を「模擬の値で、計算できる。暗号の強度はない」に改めた |
| R2A-6 | 処理済みの要求を、権限を失った後に再送信すると、「確定した失敗」（`rejected`。処理されていない）が返る | `unverifiable` の例外を返す（結果は不明のまま）。この動作を期待値にしていた検品を直した |
| R2A-7 | パスワードの変更と招待の受け入れに `operationId` がなく、再送信で業務イベントと通知が重複する、または受け入れ済みが失敗として返る | `{ operationId }` を受け取り、再送信と照会ができるようにした。記録に、パスワードと招待のリンクの値を含めない |
| R2B-3 | 枠が内容を置き換えた後（組織の選び直し、再認証の完了など）、フォーカスが `body` に残る | 内容の先頭（`main`）へフォーカスを移す。戻る・進むで来た場合は移さない（位置の復元を妨げないため） |
| R2B-4 | すべての所属を失うと、次の操作のない表示になる | 組織に所属していない利用者として扱う（Initial Setup の移動先） |
| R2B-5 | 資料が、権限を失った場合の `releaseAll` を、枠の責務として書いている | 枠が行うのは、利用者の変更とセッションの喪失だけである、と書き分けた |
| R2C-3 | 長い復帰先（`returnTo`）が、URL を経由すると捨てられる（上限が 400 文字と 1,200 文字で一致していない） | 上限を 1,200 文字にそろえた。超える場合は、途中で切らずに、復帰先を付けない。往復の検品を追加した |
| R2C-4 | ログインの成功と、組織の作成で、認証の画面と Initial Setup が作り直される | 画面の `key` のスコープを、利用の条件に合わせた（`public` は作り直さない。`session` は利用者ごと） |
| R2C-5 | セッションを失った後に別の利用者がログインすると、前の利用者の移動先を表示する。枠が置き換えた画面に、置き換えたことが伝わらない | 別の利用者には、最初の画面を表示する。画面に `replacedFrom` を渡す。再認証の画面の完了の通知を待つ仕組みは加えていない（同じ利用者がログインし直した時点で、元の画面を作り直す） |
| R2C-6 | Reference Application（08）が、移動しても保たれる App Shell を、枠の上に置けない | `layout` の props を加えた |
| R2C-7 | 条件の変更（replace）が、未保存の変更の確認を通る。条件と表示の状態を、push と replace のどちらで変えるかの指針がない | `router.replaceParams` を加えた。指針を 11 章の表にした |
| R2C-8 | Registry の `zonedStartOfDay` と同じ名前の関数を、引数の順序を逆にして公開している | 共通の基盤の関数を削除し、Registry のものを使う（`isValidTimeZone` も同じ） |
| R2C-9 | Getting Started の Checklist を表示する Page と担当が、決まっていない | 共通の基盤では決められない（01、06、08 の指示書の範囲にかかわる）。未確定の事項として 18 章に記録し、Orchestrator に判断を求めた |

Low（22 件。21 件を修正した。1 件（R2C-17）は、問題がないことの確認だった）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R2A-8 | 模擬の時計だけでセッションが期限切れになっても、次の要求まで、保護された画面が残る | 期限に達した時点で、失効の知らせを出す |
| R2A-9 | 取り込みで登録する顧客の担当者は、顧客を閲覧できるかを確かめない | 行の検証で確かめる |
| R2A-10 | `members.impact` の担当の顧客の件数に、閲覧を限った顧客が含まれる | 照会した利用者が閲覧できる顧客だけを数える |
| R2A-11 | 時点の指標は、データの範囲の前から始まる期間でも値を返す（資料と食い違う） | 資料を直した（時点の指標は、期間の最終日で判定する） |
| R2A-12 | メールアドレスの確認の再送が、試行の回数を 0 に戻す（1 回目の A-19 の記録と食い違う） | 回数はコードごとに数える、と資料に書いた。1 回目の記録を直した |
| R2A-13 | 検証画面は、照会が `not-found` の後に、新しい `operationId` で送り直す（6 章と異なる） | 同じ内容を、同じ `operationId` で送り直す。検品を追加した |
| R2A-14 | 組織に所属している利用者も、`onboarding.createWorkspace` で組織を作れる | 有効な所属のない利用者に限った |
| R2B-6 | 図（pages-request-result）の注記が、6 章と食い違う | 注記を直した |
| R2B-7 | 接続していない移動先の表示：条件が内部の値のまま。失効の後も「ログインしていないため」と表示する。同じ表示に戻るだけの操作がある | 条件に、検証用の値であることの見出しを付けた。理由の文を場合で分けた。置き換えた表示では、操作の代わりに、次にできることを示す |
| R2B-8 | 表のリンクと、検品用の画面のリンクの、押せる範囲の高さが 40px に届かない | 40px 以上にした |
| R2B-9 | 検証画面の位置の記録のスコープが、11 章の記述（`referenceDataScopeKey`）と一致しない | 利用者と組織のキーにし、取得したデータではない表であることを注記した |
| R2B-10 | 検証用の操作の、組織の切り替えが未保存の変更を確かめないことの説明がない。「セッションを失効させる」の文言 | 説明を加えた。「セッションの有効期限を切る」に直した |
| R2B-11 | 結果が不明のときの文が、平文の status で、次の操作が書かれていない | Alert（warning）と、確かめる操作で示す（create-and-edit.md と同じ） |
| R2B-12 | 図の線：顧客に入る線の読み分け。Account Recovery から Initial Setup へ移るように読める破線 | 線の間隔を広げた。破線にラベルを付けた |
| R2C-10 | 前方の履歴の記録の破棄を、検品が確かめていない。URL の書き換えでは破棄しない | URL の書き換えでも破棄する。2 つの経路の検品を追加した |
| R2C-11 | `pages-foundation-registry.spec.ts` の import の抽出（正規表現）に抜けがある | 構文解析（Vite の `parseAst`）に置き換えた。`@/` で外に出る指定と、文字列ではない指定を検出する |
| R2C-12 | 資料と型の細部（区間の日付の変換、書き出すときの検証、`open` の型） | 資料に書いた。書き出すときにも検証する。`MemberId` にした |
| R2C-13 | 初期の数値の表の一部が、検品で固定されていない | 残りの行（複数の契約を持つ顧客、組織の契約プラン、原価率、目標）を検品に加えた |
| R2C-14 | 設定の route に、項目を指定する条件がない | `item` を加えた |
| R2C-15 | 19 章に、統合の後の基点の SHA が記録されていない | 基点は、この PR の統合のコミットであること、SHA は Orchestrator の指示に記載されることを書いた |
| R2C-16 | `initial` と `home` の両方を省くと、操作が何も起こさない | 型で、どちらか一方を必須にした |
| R2C-17 | 1 回目の C L-5（1 秒の印）に、新しい問題はない | 変更なし |

### 3 回目（対象：`2a18650..aff1cb5`。2 回目の修正の確認）

1 回目、2 回目とは別のレビュー担当が、同じ 3 つの観点で、2 回目の修正を確かめた。

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A：安全性、状態、データの整合 | 0 | 1 | 3 | 2 |
| B：UI/UX、アクセシビリティ、資料 | 0 | 0 | 2 | 6 |
| C：Registry との責務の分離、契約、検品 | 0 | 0 | 5 | 5 |
| 合計 | 0 | 1 | 10 | 13 |

High（1 件。修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R3A-1 | パスワードの変更（`auth.changePassword`）を、同じ `operationId` で別のパスワードにして送り直すと、成功（`replayed: true`）が返り、パスワードは最初の値のままになる（2 回目の修正で、記録にパスワードを含めないようにした結果、内容の違いを照合できなくなった） | 記録に出ない照合用の値を `operationId` ごとに持ち、内容が異なる再送信を `operation-id-reused` で拒否する。検品を追加した |

Medium（10 件。9 件を修正した。1 件は判断を記録した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R3A-2 | 処理済みの要求を、セッションの失効の後に再送信すると、`rejected`（`unauthenticated`）が返る。確定した失敗として扱うと、新しい `operationId` での送り直しで、処理が 2 回行われる | 権限を失った場合と同じく、`unverifiable` の例外にした（組織に属さない要求も同じ）。検品の期待値を、契約の変更に合わせて直した |
| R3A-3 | `members.remove` の応答と業務イベントが、閲覧を限った顧客を含む件数を返す（`members.impact` との差から、存在が分かる） | 応答の件数は、操作した利用者が閲覧できる顧客だけを数える。業務イベントの文から、件数を除いた |
| R3A-4 | 登録の申請と、同じパスワードでのログインを組み合わせると、登録済みかどうかを区別できる（5 章の記述と食い違う） | 実装は変更していない（確認の手続きに戻れるようにするため）。5 章の記述を正確にし、判断を 16 章に記録した |
| R3B-1 | 別の画面へ移動した後、スクロールの位置が前の画面のまま残り、新しい画面の見出しが表示領域の外になる | 枠が内容を置き換えたときに、先頭までスクロールする（戻る・進むを除く）。検品を追加した |
| R3B-2 | 別の利用者がログインすると、認証の前の画面（ログインの画面）も外され、最初の画面に置き換わる（11 章の記述と食い違う） | 認証の前の画面を表示している場合は、置き換えない |
| R3C-1 | 集計の単位の指針に、Registry の `allowedGranularities` が書かれていない。1 日の期間で Registry が時間別を選ぶ場合の対処が、資料から分からない | `useAnalysisQuery` に `allowedGranularities: referenceGranularities` を渡す、と書いた。`toReferenceGranularity` を加えた |
| R3C-2 | 条件と位置の記録のスコープに、認可の版を含めるよう定めているため、組織の中の認可の変更 1 回で、すべての利用者の検索語と位置が復元されなくなる | 条件と位置の記録のスコープを、利用者と組織（`referenceScopeKey`）にした。取得したデータの記録だけ、認可の版で照合する |
| R3C-3 | `replaceParams` で対象（`customerId` など）を替えても、確認が出ず、画面も作り直されない。編集中の対象を替える場合の確認が、資料にない | 対象（必須の項目）が異なる場合は、移動として扱い、画面を作り直す。必須ではない項目（`roleId`、`mode` など）は、画面が先に確かめる、と 11 章に書いた |
| R3C-4 | `admin.members` と `analytics.drill-down` の route に、並び順、ページ、開いている項目の条件がない | 加えた |
| R3C-5 | 利用者自身のログアウトを、枠がセッションの失効と区別しない（再認証の画面が出る）。ログアウトの手順が、資料にない | ログアウトでは、再認証の画面を出さず、ログインの画面の移動先を、復帰先なしで示す。手順を 11 章に書き、検品で確かめた |

Low（13 件。すべて対応した。うち 2 件は、資料に書いた）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R3A-5 | 応答に関係しない権限が増えただけでも、再送信が `unverifiable` になる | 変更していない。6 章に書いた |
| R3A-6 | `analytics.series` は、時間別の区間が 1 件だけの要求を拒否しない | 変更していない。9 章に書いた（Registry は、この区間を作らない） |
| R3B-3 | 別の利用者に切り替わったときに、何が起きたかの表示がない | 枠が、検証用の知らせを表示する（次の移動で消える） |
| R3B-4 | `home` を使うプレビューで、すべての組織を利用できなくなった場合に、失ったことが示されない | 枠が、知らせを表示する。検証用の操作の注記を「初期の所属」にした |
| R3B-5 | 結果が不明の Alert のタイトルが、幅 320 の Chromium で 1 文字だけ次の行に送られる | 文節で折り返す指定を加えた |
| R3B-6 | 結果が不明の Alert の Live Region の構成が、確定した Patterns の例と異なる | 例と同じ `role="alert"` にした |
| R3B-7 | `main` に `tabIndex={-1}` を付けたため、余白や文字のクリックで、フォーカスが `main` に移る | フォーカスを移す間だけ付ける |
| R3B-8 | 図（pages-request-result）に、`unverifiable` と、値を返さない照会の結果がない | 注記に加えた |
| R3C-6 | 置き換えで表示している Initial Setup は、組織を作成した時点で外れる（後の工程を続けられない）。資料にない | 続ける手順（先に Initial Setup の移動先へ移る）を 12 章に書き、検品で確かめた |
| R3C-7 | import の抽出に、型の `import("…")` などが含まれない | 型の import、`import x = require()`、`import.meta.glob` を加えた |
| R3C-8 | `replaceParams` の後、`router.entry.arrival` が `replace` になる | `arrival` を変えないようにした。資料に書いた |
| R3C-9 | URL の値の往復で、重複した値が失われる。列挙値の一覧が、型と結び付いていない | 書き出すときに重複を除く。列挙値の一覧は変更していない（18 章に記録した） |
| R3C-10 | `layout` で `AppShellMain` を使う場合、フォーカスの処理が重なりうる | `layout` に `pageKey` を渡す。`main={false}` の場合、枠はフォーカスとスクロールを行わない |

レビュー担当が「確かめていない」と報告した範囲（データの変更の知らせが、閲覧を限った顧客の ID を含むか）を調べ、知らせから記録の ID を除いた（16 章）。

### 4 回目（対象：`aff1cb5..7f76c16`。3 回目の修正の確認）

別のレビュー担当 2 人が、3 回目の修正を確かめた（模擬のサービスの観点と、枠・ルーター・route・検品・資料の観点）。

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A：安全性、状態、データの整合 | 0 | 0 | 2 | 2 |
| B：UI/UX、共通の契約、検品、資料 | 0 | 0 | 4 | 7 |
| 合計 | 0 | 0 | 6 | 9 |

Critical と High の指摘はなかった。Medium（6 件。すべて対応した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R4A-1 | セッションを失った状態で、別のパスワードを同じ `operationId` で送り直すと `unverifiable` が返り、ログインし直した後の照会が `applied` を返す（別の内容が処理されたように表示できる） | 実装は変更していない（セッションのない呼び出しに、パスワードが合っているかを知らせないため）。`unverifiable` と照会の `applied` が示す範囲と、内容を変えた場合の扱いを、6 章と 8 章に書いた。この経路の検品を追加した |
| R4A-2 | `members.remove` の業務イベントの文、データの知らせ、データの版の進み方が、閲覧を限った顧客の有無で変わる | 担当の顧客の有無で変わらないようにした。閲覧を限った顧客だけを担当していた場合の検品を追加した |
| R4B-1 | 未保存の変更の確認を通った移動の後、フォーカスが `body` に残る | ダイアログが閉じて、フォーカスしていたボタンがなくなった後に、フォーカスを判定する。検品を追加した |
| R4B-2 | `main={false}` で、Page が自分の `main`（`MinimalShell`）を持つ場合、移動の後のフォーカスとスクロールを誰も行わない | `main={false}` でも、枠が行う（フォーカスの先は、内容の中の `main`） |
| R4B-3 | ログアウトの後、同じ利用者がログインすると、枠が元の保護された画面を表示する（資料の「復帰先なし」と食い違う） | ログアウトでは、ログインの画面の移動先へ移る（URL を置き換える）。ログインし直しても、前の画面には戻らない |
| R4B-4 | route の検品が、3 回目に加えた条件、重複の除去、`destinationIdentity`、`toReferenceGranularity` を固定していない | 検品を追加した |

Low（9 件。すべて対応した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R4A-3 | `notification` と `job` の知らせに、通知とジョブの ID が残る | 除いた |
| R4A-4 | 資料とコメントが、`unverifiable` を返す範囲を広げたことに追随していない | 5 章、`results.ts` のコメント、例外の文を直した |
| R4B-5 | 検証用の操作のパネルを操作すると、ページが先頭までスクロールする | フォーカスが内容の外にある場合は、スクロールしない。検品を追加した |
| R4B-6 | 検品用の画面の「セットアップを続ける」を押すと、フォーカスが `body` に移る | 画面が、見出しへフォーカスを移す。12 章に書いた |
| R4B-7 | 枠の知らせの位置（`layout` の外）、検証用の表示であることの識別、用語 | 内容の中に置き、「検証用の表示：」を付けた。12 章に書いた |
| R4B-8 | 11 章の表で、`analytics.drill-down` の期間と指標の変更の扱いが曖昧 | 注記を加えた |
| R4B-9 | スクロールとフォーカスの検品が、1 つの経路だけを固定している | 戻る、`replaceParams`、確認を通った移動、パネルの操作の検品を追加した |
| R4B-10 | 資料とコメントの不整合（「対象」の記載、参照先の章、19 章の番号の順） | 直した |
| R4B-11 | 図（pages-request-result）の注記に、セッションを失った場合が含まれない | 注記を直した |

### 5 回目（対象：`7f76c16..a16d22c`。4 回目の修正の確認）

別のレビュー担当が、4 回目の修正を確かめた。

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 1 | 3 | 2 |

High（1 件。修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R5-1 | `main={false}` で、`layout` に `AppShellMain` を置いた構成（Reference Application の構成）では、枠が、内容を囲む要素へフォーカスを移し、`AppShellMain` の見出しへのフォーカスを取り消す（4 回目の R4B-2 の修正で入った。Chromium で再現する） | 内容の外側に `main` がある場合、枠は、フォーカスもスクロールも動かさない。App Shell を `layout` に接続した検品用の画面（`#/pages-foundation-shell`）と検品を追加した。修正を外すと、検品が失敗することを確かめた |

Medium（3 件。すべて対応した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R5-2 | 移動の後も開いたままの Popover を、後で閉じると、ページが先頭へスクロールする（確認のダイアログが閉じるのを待つ処理が、`role="dialog"` のすべてを対象にしていた） | 対象を、未保存の変更の確認のダイアログに限った |
| R5-3 | `layout` に渡す `pageKey` が、セッションの確認中に一時的な値になるため、`AppShellMain` が、移動のない時点（最初の表示、初期の状態に戻した後）でフォーカスを動かす | セッションの確認中は、直前の値のままにする。最初の確認が終わるまでは、`layout` を描画しない。検品を追加した |
| R5-4 | 6 章に加えた文（結果が不明の間に内容を変えた場合は、新しい `operationId` で送る）が、直前の規則と、確定した仕様（結果が不明の間は保存できない）に反する | 結果が不明の間は内容を変えさせない、内容を変えて送るのは照会の後、と書き直した |

Low（2 件。すべて対応した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R5-5 | 6 章の表の `unverifiable` の説明に、セッションを失った場合がない | 直した |
| R5-6 | `notification` と `job` の知らせが ID を含まないことの検品がない | 追加した |

### 6 回目（対象：`a16d22c..92f9789`。5 回目の修正の確認）

別のレビュー担当が、5 回目の修正を確かめた。

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 1 | 1 | 3 |

High（1 件。修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R6-1 | Minimal Shell の画面から、App Shell の画面へ移ると（ログインの画面からの移動、再認証の後）、フォーカスが `body` に残る。`AppShellMain` は新しく作られるため、最初の表示として扱ってフォーカスを動かさず、枠も、外側に `main` があるため処理をやめる（5 回目の R5-1 の修正で入った） | 枠が処理をやめるのは、外側の `main` が、前の表示から続いている場合だけにした。新しく作られた場合は、枠が、その `main` へフォーカスを移す。2 つの経路の検品を追加した |

Medium（1 件。対応した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R6-2 | 別の利用者に切り替わった直後に、前の利用者の `destination` が、新しい利用者の `session` と `scope` と一緒に `layout` へ渡る | 別の利用者に切り替わった直後は、`destination` を null にする。セッションの確認中の扱いを、12 章に書いた。検品を追加した |

Low（3 件。すべて対応した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| R6-3 | 5 回目の R5-3 の検品が、修正を外しても失敗しないことがある（`AppShellMain` がフォーカスを移す時期を待っていない。WebKit で実行していない） | 描画の後の処理を待ってから確かめる。WebKit でも実行する |
| R6-4 | 5 回目の R5-2 の修正（開いたままの Overlay を、後で閉じたとき）に、検品がない | 検品用の画面の `layout` に Popover を置き、検品を追加した |
| R6-5 | 6 章と 8 章の「送った内容を変えさせない」の意味が、一つに決まらない（入力を止めるのか、保存を止めるのか） | 保存（送信）を止める、という意味に統一した（入力は変えられる。create-and-edit.md と同じ） |

### 7 回目（対象：`92f9789..5a7b12a`。6 回目の修正の確認）

別のレビュー担当が、6 回目の修正と、枠と App Shell のフォーカスの分担を、4 つの構成（`main` が true で `layout` なし、`main` が true で `layout` あり、`main={false}` で `layout` が `AppShellMain` を持つ、`main={false}` で画面が `MinimalShell` を持つ）と、移動の経路の組み合わせで確かめた。

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 0 | 1 | 5 |

Critical と High の指摘はなかった。6 回目の修正（R6-1、R6-2）は、修正を外すと検品が失敗することが、確かめられた。

Medium と Low は、動作するコードを変えずに、検品と資料で対応した（フォーカスの処理は、5 回目と 6 回目に、修正のたびに後退が入ったため、これ以上は変えていない）。

| ID | 重要度 | 指摘 | 対応 |
| --- | --- | --- | --- |
| R7-1 | Medium | WebKit で、App Shell を `layout` に接続した構成のとき、未保存の変更を破棄して移動すると、見出しではなく、新しい画面の最初のリンクにフォーカスが移ることがある（6 回中 3〜4 回。最初の確認をマウスで開いた場合）。閉じたダイアログ（Base UI）が、続いている `main` の中の最初の操作できる要素へフォーカスを戻し、`AppShellMain` が、それを利用者の操作と判断して、見出しへの移動を取りやめる | 変更していない（Registry の `AppShellMain` と、未保存の変更の確認のダイアログの組み合わせの挙動であり、枠で補うと、5 回目と 6 回目と同じ種類の後退が入るおそれがある）。フォーカスが `body` に残らず、新しい画面の中にあることを、WebKit を含む検品で固定した。既知の挙動として 11 章と 18 章に書いた（08 が、Registry への依頼を判断する） |
| R7-2 | Low | 直前の画面が Minimal Shell のときに別の利用者に切り替わると、枠と `AppShellMain` が続けてフォーカスを移す（`main`、見出しの順。最終のフォーカスは見出しで、正しい） | 変更していない。12 章に書いた |
| R7-3 | Low | 戻る・進むで、Minimal Shell の画面と App Shell の画面をまたぐと、フォーカスが `body` に残る（枠は、戻る・進むでは動かさない。`AppShellMain` は、新しく作られた場合は動かさない）。11 章の表に書かれていない | 変更していない（枠が先にフォーカスを移すと、画面の位置の復元を妨げる）。11 章と 19 章に書いた |
| R7-4 | Low | `layout` に渡す `destination` の説明が、実装と一致しない（接続していない移動先の表示では、その移動先を渡す。`sessionLost` の表示中は null）。`main={false}` で、接続していない Minimal Shell の route を開くと、`main` の landmark がない | 説明を実装に合わせた。`main` の landmark がないことは、12 章に書いた（検証用の表示であり、製品の画面ではない） |
| R7-5 | Low | 検品の古いコメント。Popover の検品と、確認を通った移動の検品が、WebKit で実行されていない | コメントを直し、フォーカスの確認を加えた。2 つの経路を WebKit でも実行する |
| R7-6 | Low | `layout` は、`router.destination` から、前の利用者の移動先を読める | 12 章に、現在地の判定には `destination` を使う、と書いた |

## 18. 未対応の事項

| 事項 | 状況 |
| --- | --- |
| 共有の App Shell、通知センター、組織の切り替え、画面の間の実際の接続 | Integration Review（08）で接続した（Reference Application。[integration-review.md](integration-review.md) の 2 章） |
| 将来の対象の 10 種類目の Page の名前 | 未確定（指示書に名前がない。overview.md）。名前を推測で補っていない |
| Getting Started の Checklist を配置する Page | 決定した（Orchestrator）：06 が接続をプレビューの側の部品として作り、08 が Reference Application のホーム（ログインの後の最初の画面）の上部に配置した（[integration-review.md](integration-review.md) の 2 章）。01 は配置しない |
| 時間別の集計 | 提供していない（16 章）。期間「今日」「昨日」は、日別の 1 つの区間になる |
| 設定の項目の ID（route の条件 `item` の値） | 値の一覧は、05 が各画面で定める。共通の基盤は、文字列として受け渡すだけである |
| route の条件の列挙値（`sort`、`standing`、`statuses`、`dimension` など）と、型の対応 | 型と、URL で受け付ける値の一覧を、別々に書いている（型が変わっても、一覧は自動では変わらない）。値を変える場合は、`routes.ts` の型と `paramSpecs` の両方を直す。期間、比較、比較の方式、集計の単位は、Registry の定義から作っている |
| 別の利用者がログインしたとき、組織を失ったときの、製品としての知らせ | 枠は、検証用の表示として理由を示す。製品の文言と表示は、06 と 08 が決める |
| WebKit での、App Shell の中の、確認を通った移動の後のフォーカス | Registry の `AppShellMain` を `layout` に接続した構成で、未保存の変更を破棄して移動した後、WebKit では、見出しではなく、新しい画面の最初の操作できる要素にフォーカスが移ることがある（確認用の実行で、6 回中 3〜4 回。最初の確認をマウスで開いた場合）。閉じたダイアログ（Base UI）が、続いている `main` の中へフォーカスを戻し、`AppShellMain` が、見出しへの移動を取りやめるためである。フォーカスは `body` には残らない（検品で固定している）。共通の基盤では補っていない。Reference Application（08）で、Registry への依頼（確定した移動では、ダイアログがフォーカスを戻さない、など）を判断する |
| 再認証の後の作業の復元（同じ利用者、同じスコープ） | 枠は、セッションを失うと保護された画面を外し、`sessionLost` の画面を表示する。入力の保持と、復元の判断（`planReauthentication`、`decideReauthenticationRestore`）は、06 と 08 が接続する |
| 申込の登録と割り当ての画面 | 申込は、Operational Dashboard の業務の実績と処理の対象のために、一覧と処理（承認、却下）だけを提供している |
| ジョブの種類 | 取り込みだけが、実際の行の処理を行う。請求データの作成とレポートは、件数だけが進む（Operational Dashboard の表示のため） |
| 実際のルーター（React Router、TanStack Router、Next.js App Router）での接続 | 未検証（Registry & Gallery） |
| 実機、スクリーンリーダー、実際の IME、パスワードマネージャー | 未検証（公開前） |

## 19. 後続の担当への引き継ぎ

01〜07 の担当と、08 の Integration Review が、作業を始める前に確かめること。

1. **基点**：`origin/main` の、共通の基盤を統合した後のコミット（この PR の統合のコミット。SHA は、Orchestrator からの指示に記載される）から、自分のブランチを切る。`PREVIEW_TEST_PORT` と `PREVIEW_PORT` は、13 章の表の値を使う。
2. **import**：`preview/src/reference`（型、fixture、バックエンド、route）と `preview/src/reference/adapter`（React の接続）の 2 つの入口だけを使う（1 章）。
3. **作るファイル**：14 章の表のとおり。`registry/pages/<グループ>/`、`preview/src/reference/pages/<グループ>/`、`preview/tests/pages-<グループ>-*.spec.ts`、`docs/web/pages/` の自分の資料、`scripts/diagrams/gen_pages_<グループ>.py`。共有のファイル（`catalog.ts` の上位、`package.json`、`full-pair.sh`、`build.sh`、`overview.md`、この資料）は編集しない。
4. **Registry の Page**：型付きのデータ、コールバック、状態だけを受け取る。模擬のデータ、route、ルーター、`backend` を含めない。`"use client"` の規則と、`preview/` を import しないことは、`pages-foundation-registry.spec.ts` が確かめる（13 章）。
5. **プレビュー**：`ReferencePreview` に、自分の route を接続する（12 章）。ほかの担当の route は接続しない（検証用の表示になる）。プレビューの一覧には、自分のグループの `catalog.ts` で登録する。
6. **スコープ**：要求には `RequestScope`、画面とフォームの `key` には `referenceScopeKey`、取得したデータには `referenceDataScopeKey` を使う（4 章）。
7. **権限**：閲覧は `resolveContentAccess`、操作は実行の直前に `decideAccess(access.latest(), …)`。サーバーは、権限のない値を `null` で返すか、応答から除く（5 章の表）。`null` を、0 件や「契約なし」と同じ表示にしない。
8. **変更の要求**：`operationId` を、要求の内容を決めた時点で 1 回作る。例外は、結果が不明である（処理されなかったと断定しない）。`operations.status` で照会する（6 章の例）。
9. **移動**：別の画面へは `router.navigate`、`router.linkProps`、`router.back`。同じ画面の条件と表示の状態（絞り込み、並び順、ページ、`open`、`tab`、`mode`）は `router.replaceParams`（未保存の変更を確かめない。編集中の対象を替える場合は、画面が先に `confirmNavigation` で確かめる）。画面は、スコープ、route、対象、履歴の項目ごとに作り直される。一覧の条件と位置は、離れる直前に `router.records` に、`referenceScopeKey` のスコープで書き、`arrival` が `pop` のときだけ復元する。検索語は、URL に入れず、`router.records` に持つ（11 章）。
10. **検品**：応答の順序は `control.hold` と `control.release`、時間は `clock.advance` で決める。固定の時間の待機を書かない。ページを開く spec は `collectPageErrors(test)` を呼ぶ（13 章）。
11. **集計**：値を画面に固定で持たない。`analytics.*` の応答と `meta` だけを表示する。既定の種の初期の値は 2 章の表にある（検品の期待値に使える）。
12. **不足**：模擬の API、route の条件、fixture に不足がある場合は、自分の worktree で共通の基盤を変更せず、Orchestrator に報告する（15 章）。
13. **枠が置き換えた画面（06）**：`replacedFrom` が null でない場合、ログインや組織の作成の後に、画面は自分で移動しない（枠が元の移動先を表示する）。置き換えで表示している Initial Setup は、組織を作成した時点で外れる。組織の作成の後にも工程がある場合は、先に Initial Setup の移動先へ移る。Registry の `MinimalShell`（自分で `main` を持つ）を Page の中で使う場合は、`main={false}` にする（12 章）。
14. **App Shell（08）**：`ReferencePreview` の `layout` に接続する。画面の内容だけが、履歴の項目ごとに作り直される。`AppShellMain` を使う場合は、`main={false}` にし、`pageKey` を渡す。例は `pages/foundation/shell-harness-page.tsx`。現在地の判定には、`layout` が受け取る `destination` を使う（`router.destination` を使わない）。枠と `AppShellMain` のフォーカスの分担と、既知の挙動は、11 章の表と 18 章にある（12 章）。
15. **集計の単位（01、03）**：`useAnalysisQuery` に `allowedGranularities: referenceGranularities`（日、週、月、四半期、年）を渡す。時間別は提供していない（8 章の 03、9 章）。
16. **Getting Started の Checklist**：Reference Application のホームの上部に置く（18 章）。
17. **ログアウト（05、08）**：`router.navigate(signInDestination(null, "signed-out"), { onNavigated: … signOut })` で、未保存の変更を確かめてから行う（11 章）。
18. **結果が不明の後（すべて）**：`unverifiable` と `rejected` の `unauthenticated` を混同しない。処理済みの要求の再送信は、セッションや権限を失っていると `unverifiable`（結果は不明のまま）になる。`operationId` を捨てずに、ログインし直してから照会する。結果が不明の間は、保存（送信）を止める。変えた内容を送るのは、照会の後である（6 章）。

担当ごとの要点は 8 章、サーバーが拒否する規則は 5 章にある。
