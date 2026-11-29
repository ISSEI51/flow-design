# Administration（Member Management、Role Management）

組織のメンバー、招待、ロールを管理する 2 種類の Reference Pages。共通の基盤の契約は [reference-contract.md](reference-contract.md)、Pages の全体は [overview.md](overview.md) にある。

- 状態：実装済み（2026-11-29。担当 07、ブランチ `feat/pages-administration`。Integration Review（08）の前）
- Page：[Member Management](member-management.md)（`admin.members`）、[Role Management](role-management.md)（`admin.roles`）
- 検品：`preview/tests/pages-administration-*.spec.ts`（`npm run test:pages` に含まれる）

## ファイル

| 種類 | ファイル |
| --- | --- |
| Registry の Page | `registry/pages/administration/member-management.tsx`、`role-management.tsx` |
| Registry の共通の部品 | `registry/pages/administration/administration-parts.tsx`（`PermissionMatrix`、`PermissionChanges`、`ReauthenticateDialog`、`useAdminOperations`、`OperationStatus`、型 `AdminResult`、`PermissionCatalog`、`PermissionGrantSource`）。2 つの Page をコピーする場合は、このファイルも含める |
| 個別のプレビュー | `preview/src/reference/pages/administration/`：`previews.tsx`（2 つの個別のプレビュー）、`admin-screens.tsx`（route の接続）、`admin-connect.tsx`（模擬の API との対応、要求の ID、接続の状態）、`checks-page.tsx`（検品用の画面）、`catalog.ts` |
| SSR の検品 | `preview/src/ssr/pages-administration-fixture.tsx`、`pages-administration-client.tsx`、`preview/tests/pages-administration-ssr.spec.ts` |
| 検品 | `pages-administration-members.spec.ts`、`pages-administration-roles.spec.ts`、`pages-administration-screenshots.spec.ts` |
| 図 | `scripts/diagrams/gen_pages_administration.py` → `docs/diagrams/pages-administration-{invitation,role-impact,role-editing}`（.drawio、ライト、ダーク） |

## Registry とプレビューの責務

| | Registry の Page | プレビュー（製品の側の役割） |
| --- | --- | --- |
| 持つもの | 画面の構成、条件の入力、選択、確認、フォームの状態、結果の表示、スコープの照合 | 模擬の API の呼び出し、要求の ID（冪等性）と照会、URL と記録への同期、ロールを付与できるかの規則、接続の状態 |
| 使う hook | `useBrowseQuery`、`useBrowseData`、`useBulkSelection`、`useBulkAction`、`useFormState`、`useUnsavedChanges`、`useNavigationGuard`、`useScopeGuard`（`useAdminOperations` の中）、`resolveContentAccess`、`decideAccess`、`presentAction` | `useAccess`（認可の知らせで取得し直す）、`useBrowseData`（ロールの一覧） |
| 含めないもの | 特定の製品の名前、ロールと権限の固定の定義、模擬のデータ、ルーター、`backend` | Registry の Page の複製 |

Page は、変更の結果を `AdminResult` で受け取る。結果が不明の場合は、製品が返す `check` で照会する（要求の ID を Page は知らない）。プレビューの `createOperationTracker` は、同じ内容の要求に、結果が確定するまで同じ `operationId` を使う（照会が `not-found` の後の送り直しを含む）。

## データの契約と、画面の接続

| 事項 | 内容 |
| --- | --- |
| 模擬の API | `members.list`、`impact`、`invite`、`changeRole`、`bulkChangeRole`、`deactivate`、`reactivate`、`remove`、`revokeInvitation`、`resendInvitation`、`roles.list`、`impact`、`create`、`update`、`delete`、`auth.reauthenticate`、`operations.status`、`system.probe`、`system.status`、`access.get`。共通の基盤の API を変更していない |
| 業務イベントと通知 | 共通の基盤が、処理の成功の後に記録する（招待、取り消し、ロールの変更、利用の停止と再開、除外、ロールの作成、変更、削除）。ロールの変更とロールの権限の変更は、変更された本人にセキュリティの通知を作る |
| 認可の反映（接続点） | 変更の結果は、対象の利用者の次の要求（`access.get`、各 API の検証）から反映される。Data Management と Analytics の保護の表示は、同じ `useAccess` の取得で変わる（検品：ロールを閲覧者に変えた後、対象の利用者の権限に `customers.create` がない） |
| 通知からの移動 | メンバーの通知は `admin.members` の `open`（簡易の詳細を開く）、ロールは `admin.roles` の `roleId` |
| 2 つの Page の間 | メンバーの「できる操作を見る」→ `admin.roles`（`roleId`）。ロールの「メンバーを見る」→ `admin.members`（`roleIds`）。戻ると、検索語と位置を復元する（`router.records`、戻る・進むのときだけ） |
| ほかのグループへの移動 | 置いていない（Administration の画面から、ほかのグループの画面へ移る操作はない） |

## 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| 共通の部品のファイル | `administration-parts.tsx` を Registry の Page のグループに置いた | Matrix、再認証、結果不明の扱いを、2 つの Page で重ねて実装しないため。Patterns には追加していない（Permission States は、Matrix を Patterns の部品にしないと定めている） |
| 変更の結果の型 | `AdminResult`（`succeeded`、`rejected`、`unknown` と `check`）を Page の契約にした | Page が要求の ID と照会の API を知らずに、結果不明の照会を示せるようにするため。冪等性は製品の責務 |
| 結果が不明の間 | その画面の変更の操作をすべて止める | 対象ごとに止めると、同じ対象への別の操作（停止と除外）が先に処理される場合がある |
| 再確認中の表示 | 一覧、詳細、ロールの内容を隠し、画面は作り直さない（入力中の招待、ロールの編集、開いている確認を保つ） | 認可の変更だけで、関係のない未保存の変更を失わないため（Patterns の確定した仕様）。確認の Dialog は閉じない（閉じると、実行中の要求の結果を捨てる） |
| ロールの変更の確認 | Dialog で、ロールの選択と、増える操作・減る操作を同時に示す | 選択だけで即時に認可が変わると、誤った選択を取り消せない。確認の手順を 1 つにした |
| 一括の操作 | ロールの変更だけ | 指示書の「必要な例のみ」。除外と停止は、対象ごとの影響（担当の顧客、最後の所有者）を確かめる必要がある |
| 前提の権限 | 自動で付けず、不足を示して保存を止める | 利用者が選んでいない権限を、知らせずに増やさないため |
| 継承 | `sources` を任意で受け取り、表示する。Reference のプレビューには継承がない | 共通の基盤のモデルに継承がない（Orchestrator の判断。下の未対応の事項） |
| 所属の絞り込み | 置いていない | 共通の基盤のモデルに、部署などの所属の項目がない |
| 成功の知らせ | Toast。組織が変わったら、前の組織で出した Toast を閉じる | 前の組織の結果を、新しい組織の画面に残さないため |
| 簡易の詳細の対象が一覧にない | 「メンバーが見つかりません」と示す | 共通の基盤に、1 人のメンバーを取得する API がない（下の未対応の事項） |

## 未対応の事項（Integration Review と製品への引き継ぎ）

| 事項 | 状況 |
| --- | --- |
| ロールの継承 | 共通の基盤の業務モデル（`Role`）、fixture、模擬のサービスに継承がない。Registry の Page は `sources` で表示できる。検品は固定のデータ（`#/pages-administration-checks?case=inherited`）で行った。共通の基盤への追加は Integration Review（08）が引き継ぐ |
| 所属（部署など）の絞り込み | 共通の基盤のモデルに項目がない。ロールと状態の絞り込みだけを実装した |
| 1 人のメンバーの取得 | `members.get` がないため、通知から開いたメンバーが表示中のページにない場合、「メンバーが見つかりません」を示す（ページの件数の既定は 25 件。種付きのデータでは起きない） |
| 招待の結果不明のまま Dialog を閉じた場合 | 照会の手段は Dialog の中だけにある（閉じる前に「保存されたかを確認できていません」と確かめる） |
| 監査ログの独立した Page | 作らない（指示書）。業務イベントは共通の fixture に記録される |
| 実機、スクリーンリーダー、実際のパスワードマネージャー | 未検証（公開前） |

## 独立レビューの記録

（下の節に、回ごとに記録する）

## 検品の結果

（下の節に記録する）
