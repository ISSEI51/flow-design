# Organization Settings

選んでいる組織の設定を、すべてのメンバーに適用されることを確かめながら変える。グループの構成、保存の単位、接続は [settings.md](settings.md) にある。

- 状態は **Pages v0.1 確定**。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- Registry：[`registry/pages/settings/organization-settings.tsx`](../../../registry/pages/settings/organization-settings.tsx)（`OrganizationSettings`）
- route：`settings.organization`（条件 `item`）。画面を開くには `settings.org.view`、変更には `settings.org.edit`（模擬のデータ。Page は権限の名前を props で受け取る）
- 個別のプレビュー：`#/pages-organization-settings`

## 目的と利用者

| | 内容 |
| --- | --- |
| 目的 | 組織の情報（名前、集計の区切り、業務時間）、メンバーが個人で変えていない場合に使う標準、メンバーが変えられないポリシーを決める |
| 利用者 | 変更：所有者と管理者。閲覧：メンバー（値を文字で示す）。閲覧者：開けない（カテゴリの一覧に出ない） |
| 目的までの流れ | カテゴリの一覧の「組織」→ 対象の組織をナビゲーションのグループ（「組織の設定（本社営業部）」）で確かめる → 組織の情報を変えて「組織の情報を保存」、または標準とポリシーを変える（すぐに保存）→ 項目の近くの保存の状態を確かめる。メンバーとロールの管理は、カテゴリの一覧の「メンバー」「ロール」（Administration の画面） |

## 構成

| まとまり | 内容 | 保存 | 表示する利用者 |
| --- | --- | --- | --- |
| カテゴリの見出し | 「組織」。どの組織の設定かは、ナビゲーションのグループ（「組織の設定（本社営業部）」）で示し、対象の文は置かない | — | 閲覧の権限 |
| 組織の情報 | 組織の名前、タイムゾーン、週の始まり、会計年度の開始月、業務時間（開始、終了）。集計の期間の区切りに使うことを示す | 明示的な保存（「組織の情報を保存」） | 変更の権限：フォーム。閲覧だけ：値を文字で（`dl`） |
| 組織の標準 | 標準の表示言語（製品が渡す項目）、通知の受け取り方の標準（種類 × チャネルの表） | 項目ごとの即時保存 | 変更の権限：操作。閲覧だけ：値を文字で |
| セキュリティのポリシー | 製品が渡すオン・オフの項目（プレビュー：多要素認証を必須にする、セキュリティの通知をメールで必ず送る）。強める変更は確かめる | 項目ごとの即時保存 | 変更の権限だけ |

依存：`SettingsPage`、`NotificationMatrix`（[settings.md](settings.md)）、Patterns の `useSettingsForm`、`useInstantSettings`、`settingAccess`、`SettingRow`、`SettingSaveStatus`、`AccessState`、`resolveContentAccess`、`decideAccess`、`Section`、Components の `Input`、`Select`、`Switch`、`Field`、`AlertDialog`、`Alert`。

## props

| props | 内容 |
| --- | --- |
| `navigation`、`context`、`workspaceName?` | 枠。`workspaceName` は表示しない（以前の版との互換のために受け取る。どの組織の設定かは、ナビゲーションのグループで示す） |
| `scopeKey` | 保存の単位のスコープ（利用者と組織）。認可の版を含めない |
| `access`、`viewPermissions`、`editPermissions` | 権限の状態（`useAccess`。必須）と、閲覧と変更に必要な権限 |
| `onRetryAccess?` | 権限を取得できなかった場合に、もう一度取得する（`useAccess` の `reload`） |
| `descriptions?` | 組織の情報、タイムゾーン、業務時間の用途の文（製品が決める） |
| `organization` | `SettingsLoad<OrganizationRecord>`（`basics`、`version`、`standards`、`policies`、`notificationDefaults`、`productNotificationDefaults`） |
| `timeZoneOptions`、`standardItems`、`policyItems` | 選択肢と項目（製品のデータ）。`policyItems` の `enableConfirm` は、オンにする前の確認の文 |
| `notificationTypes`、`notificationChannels`、`mandatoryNotifications`、`policyNotificationLocks` | 通知の受け取り方の標準の表と、固定（製品の必須、ポリシーがオンの間の固定） |
| `saveBasics`、`verifyBasics`、`saveStandard`、`verifyStandard`、`savePolicy`、`verifyPolicy`、`saveNotificationDefault`、`verifyNotificationDefault` | 保存と確認。通知の標準の値 `null` は「製品の標準を使う」 |
| `onPermissionDenied?` | 保存が権限不足で拒否された（`forbidden`、`cause: "forbidden"` の結果の不明）。製品が権限を取り直す |
| `describeError?` | 入力の拒否の文 |

## 状態

| 状態 | 表示 |
| --- | --- |
| 閲覧の権限がない | `AccessState`（「組織の設定を閲覧する権限がありません」）。値を取得しない（プレビュー） |
| 最新の権限の確認中（読み込み、再確認、再確認の失敗） | 「最新の権限を確認しています。確認できるまで、内容を表示しません。」。内容は `hidden` と `inert` にし、入力中のフォームは残す（アンマウントしない）。保存を送らない。内容の中にフォーカスがあった場合は、この文へ移し、確認の後に元の項目へ戻す。開いていたポリシーの確認の Dialog は閉じる |
| 権限を取得できなかった | 理由と「もう一度確認」（`onRetryAccess`）。読み込み中の表示のままにしない |
| 閲覧だけ | 「組織の設定を変更する権限がありません。…」を内容の先頭に 1 回。値を文字で示す。ポリシーを示さない |
| 編集中に変更の権限を失った | 閲覧だけに変わり、「あなたのロールが変更されたため、…保存していない変更は反映されていません。」（Alert、warning、`role="alert"`）。直前の変更を保存の直前の権限の確認で送らなかった場合は、「…直前の変更と、保存していない変更は反映されていません。」。入力欄にあったフォーカスは、この Alert へ移す |
| ほかの場所の変更 | 取得し直した値を、保存中でない即時保存の項目に反映する（`useFetchedSettingsSync`）。組織の情報のフォームの入力は変えない |
| 保存が権限不足で拒否された | 保存の状態に権限の文（warning）。製品が権限を取り直す |
| 保存の直前に、最新の権限で許可されない | 送らずに、確定した失敗として理由を示す（即時保存は元の値へ戻す） |
| 業務時間の開始が終了より後、名前が空 | 入力欄の下に理由。保存を押すと理由を示し、送らない |
| ポリシーを強める | Alert Dialog（初期フォーカスはキャンセル。確定のボタンは Primary）。キャンセルでは送らない。`enableConfirm` を渡した項目だけ |
| ポリシーで固定された通知の標準 | 表の行に理由。操作は `readOnly` |

## レスポンシブとアクセシビリティ

- 通知の標準の表は、狭い領域（36rem 未満）で、種類ごとにチャネルの名前と Switch を縦に並べる。各 Switch の名前は「種類：チャネル」。
- 閲覧だけの値は `dl`（名前と値）で示す。すべての Input を disabled にしない。
- 通知の受け取り方の標準の表は、保存の状態を [notification-settings.md](notification-settings.md#状態) と同じ形で、その Switch のそばに示す。
- 保存の状態は `role="status"`（常に置く）に全文で示す。画面には、標準とポリシーは設定の名前の行の終わり、組織の情報は保存のボタンの下に、原因だけの短い 1 行とアイコンで示す。結果が届いても、次の設定の操作を動かさない（Item 43）。保存の直前の権限の確認で送らなかった場合は、「未送信」と示し、全文（即時保存は「最新の権限を確認していたため、この変更は送っていません。元の設定に戻しました。もう一度変更してください。」、組織の情報は「…保存していません。入力した内容は残っています。もう一度保存してください。」）はその文から開く Popover と、操作の説明で伝える。この状態は、権限の確認が終わった後に見えるため、確認中であることではなく、送らなかったことと、次にすることを書く（Item 43 の独立レビュー L1。以前の「権限を確認中」は、見える時には確認が終わっていた）。確認の結果、変更の権限がなかった場合は、内容が閲覧だけに変わり、項目の状態は見えなくなる。そのため、権限の知らせ（下の「編集中に変更の権限を失った」）が「直前の変更と、保存していない変更は反映されていません」と伝える。即時保存の結果は、項目の名前を付けた文でも読み上げる。

## アンチパターン

| 避ける | 代わりに |
| --- | --- |
| 権限のない利用者に、ポリシーの存在を示す | 変更の権限がある利用者だけに示す |
| 認可の再確認で、入力中のフォームを作り直す | 内容を隠し、フォームを保つ |
| ポリシーを強める変更を、確かめずに保存する | 影響を Alert Dialog で示してから保存する |
| メンバーとロールの管理を、組織の設定の中に置く | Administration の画面へ移る（カテゴリの一覧） |
| 組織の削除のボタンを、通常の設定と同じ場所に置く | 提供する場合だけ、通常の設定から分けて、対象の名前の入力や再認証で確かめる |

## 製品の責務

実際の認可（サーバーは処理の時点のロールで判断する）、権限の取り直し、組織の設定の変更が集計の文脈と通知を控える時間の判定に反映されること（模擬では反映される）、変更の履歴（業務イベントは記録される）、重大な組織の操作の提供の有無。

## 検品の例

`pages-settings-organization.spec.ts`（[settings.md の検品](settings.md#検品)）。
