# Member Management

組織のメンバーと招待を一覧で確かめ、招待、ロールの変更、利用の停止と再開、組織からの除外、招待の送り直しと取り消しを行う画面。グループの全体と共通の判断は [administration.md](administration.md) にある。

- 状態は **Pages v0.1 確定**。初期実装は 2026-11-29。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- Registry：[`registry/pages/administration/member-management.tsx`](../../../registry/pages/administration/member-management.tsx)（共通の部品：[`administration-parts.tsx`](../../../registry/pages/administration/administration-parts.tsx)）
- route：`admin.members`（条件：`roleIds`、`statuses`、`sort`、`desc`、`page`、`size`、`open`。検索語は URL に入れない）
- プレビュー：`#/pages-member-management`

## 目的と利用者

| | 内容 |
| --- | --- |
| 目的 | 誰が、どのロールで、どの状態で組織に所属しているかを判断し、必要な変更を安全に行う |
| 利用者 | 組織の管理者と所有者（管理）。メンバーの閲覧の権限を持つ人（閲覧だけ） |
| 目的の達成 | 一覧で対象を見つける → 簡易の詳細で確かめる → 操作（影響を示して確認）→ 一覧と通知、業務イベントに反映 |

## 構成

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-administration-invitation-dark.svg">
  <img alt="招待と所属の状態。招待中は、招待のリンクで参加すると有効になる。期限を過ぎると期限切れになり、送り直すと招待中に戻る。招待中と期限切れは、取り消すと取り消しになり、一覧に表示しない。有効と利用停止は、停止と再開で行き来し、どちらも組織から除外できる。除外しても、アカウントは削除せず、ほかの組織の所属は残る。" src="../../diagrams/pages-administration-invitation-light.svg">
</picture>

| 部分 | 内容 | 使っている Patterns・Components |
| --- | --- | --- |
| Page Header | 見出し「メンバー」、管理する組織（「本社営業部のメンバーと招待」）、主要な操作「メンバーを招待」 | Page Header、Page Layout（`wide`：最大 1440px）、Restricted Action |
| 検索と絞り込み | 名前・メールアドレスの検索、ロール、状態（有効、利用停止、招待中、期限切れ） | Search & Filter（`useBrowseQuery`、`DataTableSearch`）、Select |
| 一覧 | 名前（メールアドレス）、ロール、状態、参加日・招待日、行のメニュー。状態は、注意が必要な状態（利用停止、招待中、期限切れ）だけを Badge にし、有効は文字で示す | Data Browsing（`useBrowseData`、Data Table、Pagination）、Badge |
| 簡易の詳細 | ロール（できる操作を見る）、状態、参加日、担当している記録の件数（製品のデータ）、操作と、無効の理由 | List & Detail（非モーダルの Sheet） |
| 招待 | メールアドレス（Authentication の `checkEmailFormat`）とロール（説明つき）。招待の期限と模擬であることは、製品が `invitationNotice` で示す | Create & Edit（`useFormState`、`SaveBlockerNotice`）、Dialog、Unsaved Changes |
| ロールの変更 | ロールの選択と、できるようになる操作・できなくなる操作 | Dialog、Radio Group、Permission States の `diffPermissions` |
| 利用の停止・再開、除外、招待の取り消し | 対象、影響、取り消せるかを示す確認 | Confirmation（`ConfirmActionDialog`） |
| 一括のロールの変更 | 選んだメンバー（ID で固定）のロールを変更し、対象ごとの結果を照合する | Bulk Actions（`useBulkSelection`、`useBulkAction`、`BulkResultAlert`） |
| 結果が不明の要求 | 「状態を確認」で照会するまで、ほかの変更を止める | `useAdminOperations`、`OperationStatus`（administration-parts） |
| 再認証 | 所有者のロールの付与と解除の前に、パスワードを確かめる | `ReauthenticateDialog`、Password Input |

## 使用の条件と API

Page は、型付きのデータ、コールバック、状態だけを受け取る。模擬の API、ルーター、権限の ID、ロールの定義を含まない。

| props | 内容 |
| --- | --- |
| `organizationName` | 管理する組織の名前 |
| `access`、`permissions` | `useAccess` の結果と、閲覧と管理に必要な権限の ID（`{ view, manage }`） |
| `scopeKey`、`dataScopeKey` | 画面のスコープ（利用者と組織）と、取得したデータのスコープ（認可の版を含む） |
| `timeZone` | 日付の表示に使う、組織のタイムゾーン |
| `catalog`、`roles` | 権限の一覧（増減の表示）と、選べるロール（`ready` でない間は、ロールの絞り込みと変更を示さない） |
| `fetchMembers`、`fetchImpact` | 一覧の取得と、メンバーの影響の取得。影響は `{ isLastOwner, ownership }`。`ownership` は担当している記録（`label`、操作する人が閲覧できる件数 `count`、除外したときの扱いの文 `onRemove`）で、担当の概念がない製品は `null`。影響は、Sheet、ロールの変更、確認のどれから開いても取得する |
| `actions` | `invite`、`changeRole`、`bulkChangeRole`（任意）と `checkBulkChangeRole`（任意。結果が不明の一括の変更の照会）、`deactivate`、`reactivate`、`remove`、`revokeInvitation`、`resendInvitation`。`AdminResult` を返す |
| `canAssign` | ロールを付与できるか（製品の規則）。できない場合は、理由を選択肢に示す |
| `onReauthenticate`、`reauthenticateHint` | 再認証と、その補足 |
| `initialQuery`、`onQueryChange`、`openId`、`onOpenChange` | 条件と簡易の詳細を、製品が URL と記録に同期する |
| `onOpenRole`、`initialPosition` | Role Management への移動（離れる前の位置を渡す）と、戻ったときの位置 |
| `availability` | 接続とサービスの状態（変更の操作を止める） |

`AdminResult` は `succeeded`、`rejected`（`reason`：`invalid`、`forbidden`、`conflict`、`not-found`、`precondition`、`reauthentication`、`failed`）、`unknown`（`check` で照会する）のどれかである。

## バリエーション

| | 内容 |
| --- | --- |
| 管理する人 | 招待、行のメニュー、選択の列、Sheet の操作を置く |
| 閲覧だけの人 | 一覧と簡易の詳細だけ（操作の列と選択の列を置かない）。ロールを閲覧できない人には、ロールの絞り込みと「できる操作を見る」を置かない |
| 一括の操作 | `actions.bulkChangeRole` を渡した場合だけ、選択の列と一括のロールの変更を置く |
| 担当の記録 | `fetchImpact` の `ownership` が `null` の製品では、担当の件数と、除外したときの扱いの文を示さない |

## 状態

| 状態 | 表示 |
| --- | --- |
| 権限の確認中（初回） | 「権限を確認しています」。一覧を描画しない |
| 権限の確認の失敗 | 「権限を確認できませんでした」と「権限を再確認」 |
| 権限の再確認中（認可の版が進んだ） | 一覧と簡易の詳細の内容を表示しない（「最新の権限を確認しています」）。入力中の招待、開いている確認とロールの変更の Dialog は保ち、Dialog の中の対象の名前と影響を隠す。操作は確認が終わるまで許可しない |
| 閲覧の権限がない | 「このページを表示する権限がありません」（Access State） |
| 閲覧だけ | 一覧を表示し、招待、行のメニュー、選択の列を置かない |
| 読み込み中、再取得、取得の失敗、同じ条件の再取得の失敗 | Data States の既定（Skeleton は 200ms の後、更新中の表示、Error と再試行、前の一覧を示した警告） |
| 0 件と、検索の結果 0 件 | 「メンバーはまだいません」と「条件に一致するメンバーはいません」（条件の解除） |
| 確定した失敗 | 確認の Dialog、ロールの変更の Dialog、招待の項目の中に、理由を示す（重複、版の競合、最後の所有者など） |
| 結果が不明 | 一覧の上の warning の Alert と「状態を確認」（button.md の名前）。照会するまで、ほかの変更を止め、理由を示す。ロールの変更の Dialog は閉じずに知らせ、「ロールを変更」を置かない（再認証へ進んだ後の続きの結果は、Dialog を閉じて一覧の上と Sheet の中に示す）。招待のフォームは「状態を確認」で照会する |
| オフライン、障害 | 変更の操作を無効にし、理由を示す（一覧は残す） |

## 動作

- 招待：メールアドレスの形式は入力の時点で、メンバーと招待中の重複はサーバーで確かめ、項目のエラーとして示す。招待は模擬の処理で、実際のメールは送らない（プレビューは `invitationNotice` で明記する）。
- ロールの変更：ロールごとの説明と、変わると増える操作・減る操作を示してから変更する。自分の行には操作を置かず、理由を簡易の詳細に示す。最後の所有者は、ロールの変更、利用の停止、除外の操作を無効にし、理由を示す。所有者でない人には、所有者のロールと、自分が持たない権限を含むロールを選ばせない（理由を示す）。これらはすべてサーバーも拒否する。
- 組織からの除外は、アカウントの削除ではない（確認の文で明記する）。招待の取り消しは、参加済みのメンバーの除外とは別の操作である。
- 一括の操作は、ロールの変更だけにした（必要な例）。所有者のロールのメンバーは選べず、所有者のロールは一括では付与しない（「1 人ずつ変更してください」）。所有者が関わる変更は、1 人ずつのロールの変更で行い、必要な場合は再認証を求める。選んだメンバーの ID で対象を固定し、確認の表示中に対象が変われば確かめ直させる。結果は対象ごとに照合し、変更できなかった人と理由を示す。
- 結果が不明の要求は、自動で送り直さない。照会の結果が「行われていない」の場合だけ、同じ内容をもう一度実行できる（製品は同じ要求の ID を使う）。
- 成功は Toast で知らせる（`useAdminOperations` の `notify` だけを使う）。組織を切り替えると、前の組織で出した Toast を閉じる。結果の文と確認の表示も、前の組織から持ち越さない。
- 一括の変更の結果が不明の人は、結果の「状態を確認」で、製品の照会（`actions.checkBulkChangeRole`。要求の ID で照会する）の結果を反映する（`resolveUnknown`）。確かめられなかった人は不明のまま残す。照会を省略した製品では、一覧を取得し直すだけになる。
- 版の競合と対象の消失で拒否された場合は、確認とロールの変更の Dialog を閉じ、一覧の上に理由を示す（Dialog は開いたときの版を持つため。一覧は取得し直す）。Sheet を開いている場合は、Sheet の中にも同じ理由と「状態を確認」を示す（狭い画面では Sheet が一覧を覆うため）。
- Sheet から操作した後に、押したボタンがなくなる場合は、フォーカスを移す：利用の停止と再開は、入れ替わった反対の操作のボタンへ。除外と招待の取り消しは、行と Sheet がなくなるため、検索欄へ。利用者が自分でフォーカスを移した場合は、奪わない。
- Dialog と確認の状態は、開いたときのスコープと世代（`useAdminOperations` の `capture`）と組で持つ。A → B → A で、最初の A の Dialog と確認を戻さない。変更の実行も、開いたときのスコープが現在のスコープと同じ場合だけ始める。
- 再認証の後の続き、照会の後の続きは、そのときのスコープと最新の認可で判断し直してから行う（アンマウントの後と、組織を切り替えた後は行わない）。

## レスポンシブ

- 1440px までの幅で、左寄せ。狭い画面では、操作を見出しの下に置き、絞り込みを折り返す。
- 一覧は、名前とメールアドレスを読める幅を保ち、表の領域の中で横にスクロールする（ページの全体は横にスクロールしない。320px で確かめている）。狭い画面では、参加日・招待日と状態の列を隠し、状態を名前の下に示す（横にスクロールしなくても、判断に必要な状態がわかる）。
- 簡易の詳細は Sheet（狭い画面では画面の幅）。

## アクセシビリティ

- 状態は文字で示す（色だけにしない）。無効の操作はフォーカスでき、理由（権限、最後の所有者、利用停止中など）を 1 つの文にして `aria-describedby` で関連付ける。
- 結果の文は、常に置いた Live Region（`role="status"`、`role="alert"`）の中身を変える。結果が不明の知らせは `role="alert"`。
- ロールの選択肢は、行の全体が押せる範囲で、名前と説明がラジオボタンの名前になる。

## アンチパターン

| 避けること | 理由 |
| --- | --- |
| 権限の Matrix や UI の非表示を、認可の代わりにする | バックエンドの検証が必須（自分の昇格、最後の所有者、ほかの組織） |
| 除外を「削除」と呼ぶ | アカウントの削除と誤解させる |
| 結果が不明の後に、同じ操作をもう一度送らせる | 同じ処理が 2 回行われる |
| 再確認の間、一覧を表示し続ける | 権限を失った人に、取得し直すまで以前の情報を見せる |
| プレビューで、招待のメールを実際に送ったように書く | 模擬の招待であることを、製品（プレビュー）が `invitationNotice` で明記する |

## 製品の責務

認可の検証、招待のメールの送信と招待のリンクの安全な生成、要求の冪等性（要求の ID）と結果の照会、監査の記録と通知、メンバーの検索の索引、担当の顧客の引き継ぎの業務ルール。

## 検品の例

`preview/tests/pages-administration-members.spec.ts`：状態の区別、絞り込みと URL、招待の検証と重複、ロールの変更と影響、再認証、サーバーの拒否（自分、昇格、最後の所有者、ほかの組織）、除外と取り消しの区別、結果不明と照会、同じ要求の ID での送り直し、版の競合、一括の部分成功、A → B → A と古い Toast、閲覧だけ、権限の再確認、通知の対象から開く、オフライン、320px。
