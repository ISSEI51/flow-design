# Pages

Pages は、Registry の第 4 層である。Foundation（デザイントークン）、Components（39 種類）、Patterns（27 種類）を組み合わせた、業務の画面の参照の実装（Reference Pages）を提供する。

- 状態：**Pages v0.1 確定候補（オーナーの最終承認待ち）**。共通の基盤（2026-11-29）、初期の 20 種類の Reference Pages（Phase 2。PR #7〜#13）、Reference Application と横断の検品（[Integration Review](integration-review.md)）を実装した。v0.1 は、まだ確定していない。[再レビュー後の修正・画像確認](integration-review-low-fixes.md)まで実施し、現候補の独立確認と正式全件検品（full-pair の内部 2 回）は未完了。
- 共通の基盤の契約（型、import path、route の ID、模擬の API、検品の方式）：[reference-contract.md](reference-contract.md)
- 前提：[Patterns v0.1 Integration Review](../patterns/integration-review.md)（特に 5 章、6 章、10 章、16 章）

## Reference Pages と Reference Application

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-layers-dark.svg">
  <img alt="個別のプレビューと Reference Application の両方が、Registry の同じ Page の実装を描画する。Page は、型付きのデータ、コールバック、状態を受け取り、模擬のデータ、ルーター、API を含まない。個別のプレビューは、ページごとに独立した模擬のバックエンドのインスタンスを持つ。Reference Application は、1 つのインスタンスを共有する。Registry から preview への依存はない。" src="../../diagrams/pages-layers-light.svg">
</picture>

| | Reference Pages | Reference Application |
| --- | --- | --- |
| 目的 | 1 つの画面を、製品にコピーして使える完成例として示す | 20 種類の画面を、移動と共通のデータで接続し、業務の流れとして確かめる |
| 置き場所 | `registry/pages/<グループ>/<page>.tsx`（製品にコピーするコード） | `preview/src/reference/`（プレビュー専用） |
| 受け取るもの | 型付きのデータ、コールバック、必要な状態（props） | 利用者の操作 |
| 含めないもの | 特定の製品の名前、模擬のデータ、固定の業務の数値、模擬の API、特定のルーター、プレビュー専用の状態 | Registry の Page の複製（同じ実装を参照する） |
| データ | 持たない（製品が渡す） | 1 つの模擬のバックエンドを、すべての画面で共有する |
| 確かめること | 画面の構成、状態（読み込み、空、失敗、権限、結果不明）、レスポンシブ、アクセシビリティ | 画面の間の移動、データの整合（登録が一覧、指標、通知に反映される）、認可とスコープの切り替え |

- Reference Application の仮の名前は Flow Business である。業務 SaaS を題材にするが、特定の実在の製品に依存しない。会社名、人名、金額、件数はすべて架空である。
- 個別のプレビューは、Reference Application と同じ Page の実装と、同じ生成器の模擬のデータを使う。ページごとに独立した模擬のバックエンドのインスタンスを持つため、ほかのページの操作の影響を受けない。
- Registry の Page は、`preview/` のコードを import しない。プレビューが、Page のコールバックを、移動先と模擬の API に対応させる。
- 本番の認証と認可、API、データベース、決済、メールとプッシュ通知の配信、外部の連携は、対象外である。模擬の処理は、模擬であることを画面に明記する。

## 30 種類の分類

Pages の全体は 30 種類で、そのうち 20 種類を初期の対象にする。残りの 10 種類は、将来の対象である。

| グループ | 初期の対象（20 種類） | 将来の対象（10 種類） |
| --- | --- | --- |
| Dashboard | Strategic Dashboard、Operational Dashboard | Personal Dashboard |
| Data Management | Data List、Record Detail、Record Create、Record Edit | Board、Calendar |
| Analytics | Analysis Overview、Comparison Report、Drill-down Detail | |
| Workflows | Multi-step Registration、Import | Export、Approval、Job History |
| Settings | Profile Settings、Organization Settings、Notification Settings | Integrations（外部の連携）、Billing |
| Authentication & Onboarding | Sign In、Sign Up、Account Recovery、Initial Setup | |
| Administration | Member Management、Role Management | Activity & Audit Log |

- 将来の対象のうち、名前が決まっているのは上の 9 種類である（Pages の各担当への指示書で、独立した Page として作らないと定めたもの）。10 種類目は未確定である（指示書に名前がない）。名前を推測で補っていない。
- 将来の対象が持つ機能のうち、初期の 20 種類の業務の流れに必要なもの（一覧からの書き出し、ジョブの状況の確認、業務の履歴の表示など）は、独立した Page を作らずに、既存の Patterns で構成する。
- Dashboard Builder、汎用の CRUD・BI・認可・認証・通知のエンジンは、30 種類に含まれない（作らない）。
- 多要素認証は、Sign In の流れの中の状態であり、独立した Page として数えない。

## 初期の 20 種類

| グループ | Page | route の ID | Registry のファイル（`registry/pages/`） |
| --- | --- | --- | --- |
| Dashboard | Strategic Dashboard | `dashboard.strategic` | `dashboard/strategic-dashboard.tsx` |
| | Operational Dashboard | `dashboard.operational` | `dashboard/operational-dashboard.tsx` |
| Data Management | Data List | `data.list` | `data-management/data-list.tsx` |
| | Record Detail | `data.detail` | `data-management/record-detail.tsx` |
| | Record Create | `data.create` | `data-management/record-create.tsx` |
| | Record Edit | `data.edit` | `data-management/record-edit.tsx` |
| Analytics | Analysis Overview | `analytics.overview` | `analytics/analysis-overview.tsx` |
| | Comparison Report | `analytics.comparison` | `analytics/comparison-report.tsx` |
| | Drill-down Detail | `analytics.drill-down` | `analytics/drill-down-detail.tsx` |
| Workflows | Multi-step Registration | `workflow.contract-registration` | `workflows/multi-step-registration.tsx` |
| | Import | `workflow.import` | `workflows/import.tsx` |
| Settings | Profile Settings | `settings.profile` | `settings/profile-settings.tsx` |
| | Organization Settings | `settings.organization` | `settings/organization-settings.tsx` |
| | Notification Settings | `settings.notifications` | `settings/notification-settings.tsx` |
| Authentication & Onboarding | Sign In | `auth.sign-in` | `authentication/sign-in.tsx` |
| | Sign Up | `auth.sign-up` | `authentication/sign-up.tsx` |
| | Account Recovery | `auth.recovery` | `authentication/account-recovery.tsx` |
| | Initial Setup | `auth.initial-setup` | `authentication/initial-setup.tsx` |
| Administration | Member Management | `admin.members` | `administration/member-management.tsx` |
| | Role Management | `admin.roles` | `administration/role-management.tsx` |

20 種類とも実装し、個別のプレビュー（`#/pages-<page>`）と Reference Application（`#/reference-app`）の両方から、同じ Registry の Page を描画する。Page ごとの実装のファイル、接続、資料は [integration-review.md の 1 章](integration-review.md#1-20-種類の-page-の対応表) にある。

route の ID、条件、利用の条件（認証の前後、必要な権限）は、`preview/src/reference/routes.ts` で定義している（[reference-contract.md の「画面の移動の契約」](reference-contract.md#11-画面の移動の契約)）。

## 進め方

| 順 | 担当 | ブランチ | 内容 |
| --- | --- | --- | --- |
| 00 | 共通の基盤 | `feat/pages-foundation` | 共通の業務モデル、模擬のバックエンド、route の契約、プレビューの接続、検品の方式（この資料と reference-contract.md） |
| 01 | Dashboard | `feat/pages-dashboard` | Strategic Dashboard、Operational Dashboard |
| 02 | Data Management | `feat/pages-data-management` | Data List、Record Detail、Record Create、Record Edit |
| 03 | Analytics | `feat/pages-analytics` | Analysis Overview、Comparison Report、Drill-down Detail |
| 04 | Workflows | `feat/pages-workflows` | Multi-step Registration、Import |
| 05 | Settings | `feat/pages-settings` | Profile Settings、Organization Settings、Notification Settings |
| 06 | Authentication & Onboarding | `feat/pages-auth-onboarding` | Sign In、Sign Up、Account Recovery、Initial Setup |
| 07 | Administration | `feat/pages-administration` | Member Management、Role Management |
| 08 | Integration Review | `fix/pages-integration` | Reference Application の接続、横断の検品、最終のレビュー |

- 00 を main に統合してから、01〜07 を並行して進める。08 は、20 種類のすべてが main に統合されてから始める。
- 01〜07 は、共通の基盤が定めた型、route、データ、イベントの契約を、独自に変更しない。追加が必要な場合は、理由と影響を報告し、共通の基盤の担当か統合の担当が調整する（[reference-contract.md の「共通の基盤への追加の依頼」](reference-contract.md#15-共通の基盤への追加の依頼)）。
- 並行する担当が同じファイルを編集しないよう、プレビューの一覧、検品、SSR の検品、図、資料は、グループごとのファイルに分けている（[reference-contract.md の「担当ごとのファイル」](reference-contract.md#14-担当ごとのファイル)）。

## ロードマップ

| | 段階 | 状態 |
| --- | --- | --- |
| 01 | Philosophy（思想、原則） | 完了 |
| 02 | Technology Stack | 完了 |
| 03 | Design Tokens v0.1 | 完了 |
| 04 | Components v0.1（39 種類） | 完了 |
| 05 | Patterns v0.1（27 種類） | 完了（v0.1 確定。2026-11-28） |
| 06 | Pages（Reference Pages） | v0.1 確定候補（初期の 20 種類と Reference Application を実装。オーナーの最終承認待ち） |
| 07 | Registry & Gallery | 予定 |
| 08 | Agent Skills | 予定 |
| 09 | Benchmarks | 予定 |

## 対象外と、未確定の事項

| 事項 | 状況 |
| --- | --- |
| 将来の対象の 10 種類目の Page の名前 | 未確定（指示書に名前がない） |
| 本番のサービス（認証、認可、API、データベース、決済、メールとプッシュ通知の配信、監視、オフラインの同期、永続化、外部の連携） | 対象外。模擬の処理だけを持つ |
| Registry の正式な配信、Gallery の公開、Agent Skills、Benchmarks、CI | 対象外（ロードマップの 07 以降） |
| 実機（iOS Safari、Android）、スクリーンリーダー（VoiceOver、NVDA）、実際の IME、パスワードマネージャー、実際の表計算ソフト、Next.js App Router | 未検証（Patterns Integration Review の 15 章と同じ。公開前、Registry & Gallery で確かめる） |
