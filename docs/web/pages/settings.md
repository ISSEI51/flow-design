# Settings（Pages）

設定の 3 つの Reference Pages：[Profile Settings](profile-settings.md)、[Organization Settings](organization-settings.md)、[Notification Settings](notification-settings.md)。3 つの Page は、同じ枠（カテゴリの一覧、設定の検索、狭い領域の一覧と個別のページ）を共有する。

- 状態：実装済み（2026-11-29。担当の検品と独立レビューを済ませ、統合の順番を待っている。v0.1 の確定は、Integration Review（08）の後）
- ブランチ：`feat/pages-settings`。基点は `main` の `82545a4`（共通の基盤の統合。PR #6）
- Registry：`registry/pages/settings/`（`profile-settings.tsx`、`organization-settings.tsx`、`notification-settings.tsx`、共有の `settings-frame.tsx`、`notification-matrix.tsx`）
- 個別のプレビュー：`#/pages-profile-settings`、`#/pages-organization-settings`、`#/pages-notification-settings`（`preview/src/reference/pages/settings/`）
- 検品：`preview/tests/pages-settings-*.spec.ts`（`npm run test:pages` に含まれる）
- 前提：[Settings の Pattern](../patterns/settings.md)、[共通の基盤の契約](reference-contract.md)（8 章の 05、11 章、19 章）

## 構成

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-settings-navigation-dark.svg">
  <img alt="設定のナビゲーション。左は入口で、Sidebar の「設定」（プロフィールを開く）、アカウントメニュー（「プロフィール」「通知の設定」）、設定の検索（項目へ移動。route の item）、通知やほかの画面のリンク。中央はカテゴリの一覧で、3 つの Page で同じ。個人の設定（利用者の名前）にプロフィールと通知、組織の設定（組織の名前）に組織、メンバー、ロール。右は移動先で、Profile Settings（settings.profile）、Notification Settings（settings.notifications）、Organization Settings（settings.organization）と、破線の Member Management（admin.members）、Role Management（admin.roles）。下は狭い領域で、カテゴリの一覧と個別のページを行き来する。一覧は同じ Page の中の表示で入力は残り、戻ると開いていたリンクへ、移ると見出しへフォーカスが移る。ほかのカテゴリを選ぶとその Page へ移動し、戻る操作で一覧に戻る。" src="../../diagrams/pages-settings-navigation-light.svg">
</picture>

| 部分 | 内容 | 部品 |
| --- | --- | --- |
| ページ | Page Layout の `standard`（960px、左寄せ）。Page Header の「設定」（h1）と、利用者と組織の名前 | `PageLayout`、`PageHeader` |
| カテゴリの一覧 | 適用範囲ごとのグループ（「個人の設定（佐藤 花子）」「組織の設定（本社営業部）」）。上に設定の検索 | `SettingsNav`、`Button` |
| 配置 | 広い領域（48rem 以上）は一覧と内容を並べる。狭い領域は一覧と個別のページを分ける | `SettingsLayout`、`SettingsBackLink` |
| カテゴリの見出し | カテゴリの名前（h2、24px）と、対象と適用範囲の文 | `Section`、`SectionTitle`、`SectionDescription` |
| まとまり | 保存の単位ごとの見出し（h3、20px）と補足。項目ごとの Card は置かない | `Section` |
| 設定の行 | 名前、補足、操作、保存の状態 | `SettingRow`、`SettingSaveStatus` |
| 明示的な保存 | フォームと、保存・取り消しのボタン、保存の状態 | `useSettingsForm`、`SettingsFormFooter`（Page の部品） |
| 設定の検索 | Command の Dialog。閲覧の権限がない項目を含めない | `Dialog`、`Command`、`toSettingSearchGroups` |

- 編集のフォームと設定の行は、最大 640px（40rem）にする。表（通知の種類 × チャネル）は内容の幅を使う。
- 区切りは、見出しと余白（まとまりの間 48px）で行う。表の行だけ細い線を使う。

## 保存の単位

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-settings-save-units-dark.svg">
  <img alt="保存の単位。Profile Settings は、氏名の明示的な保存、表示（言語、密度、最初の画面）の項目ごとの即時保存、パスワードの変更（再認証の後、operationId で照会）。Organization Settings は、組織の情報の明示的な保存、組織の標準（言語、通知）とセキュリティのポリシーの項目ごとの即時保存（強める変更は保存の前に確かめる）。Notification Settings は、種類 × チャネルの即時保存、標準に戻す（changeMany、項目ごとの結果）、まとめて受け取る設定と控える時間の明示的な保存。即時保存と明示的な保存は、すべて版を照合する。保存の結果は、成功（サーバーの値を表示）、確定した失敗（即時は戻す、明示は入力を残す）、競合（戻さない、確認する）、結果が不明（戻さない、照会まで送らない）。明示的な保存のフォームは、未保存の変更として移動の前に確かめる。" src="../../diagrams/pages-settings-save-units-light.svg">
</picture>

| Page | 単位 | hook | 模擬の API | 版 |
| --- | --- | --- | --- | --- |
| Profile | 氏名 | `useSettingsForm` | `settings.updateProfile` | `User.version`（`expectedVersion`） |
| Profile | 表示（項目ごと） | `useInstantSettings` | `settings.setPreference` | 項目ごと（`ifMatch`） |
| Profile | パスワード | なし（1 回だけの操作） | `auth.reauthenticate` → `auth.changePassword`、`operations.status` | `operationId` |
| Organization | 組織の情報 | `useSettingsForm` | `settings.updateOrganization` | `Workspace.version` |
| Organization | 組織の標準（表示言語） | `useInstantSettings` | `settings.setPolicy`（`defaultLanguage`） | 項目ごと |
| Organization | 組織の標準（通知） | `useInstantSettings` | `settings.setNotificationDefault` | 項目ごと |
| Organization | セキュリティのポリシー | `useInstantSettings` | `settings.setPolicy`（`requireMfa`、`enforceSecurityEmail`） | 項目ごと |
| Notification | 種類 × チャネル | `useInstantSettings` | `settings.setNotificationChannel` | 項目ごと |
| Notification | 標準に戻す | `useInstantSettings` の `changeMany` | `settings.setNotificationChannels`（項目ごとの結果）→ `getNotifications` で値と版を確かめる | 項目ごと |
| Notification | まとめて受け取る、控える時間 | `useSettingsForm` | `settings.updateNotificationSchedule` | `scheduleVersion` |

- 1 つの保存の対象は、1 つの hook のインスタンスだけが持つ（Patterns Integration Review の 6 章）。Page は、保存済みの値を別の state に持たない。
- `useInstantSettings` は、スコープが変わったときだけ取得した値を読む。ほかの場所の変更の後に、同じスコープで取得し直した値は、`useFetchedSettingsSync` で `replace` する（Settings の Pattern の「再取得」）。閲覧だけの表示は、hook の値ではなく、取得した値を示す。明示的な保存のフォームは、取得し直した値で入力を置き換えない（保存のときに版の照合で競合として示す）。
- 即時保存は、すべて版を照合する（`versions`）。同じ項目の要求は 1 つずつ送られ、結果が不明な項目の変更は、最後に確認できた版で送る（サーバーで前の要求が処理されていれば、競合として拒否される）。このため `whileUnknown` は既定の `"allow"`（版の照合）であり、結果が不明な項目も変更を受け付ける。競合の項目は、確認するまで送らない。
- 明示的な保存のフォームは `useSettingsFormUnsaved`（`useUnsavedChanges`）で登録する。結果が不明か競合の間も対象にし、「保存されたかを確認できていません」と示し、「保存して移動」を出さない。即時保存の項目は登録しない。
- 変更の要求には、画面の移動で中止される `AbortSignal` を渡さない。`signal` は確認（取得）にだけ渡す。
- 送らない入力（上限を超えた氏名、空の組織の名前、開始が終了より後の業務時間、開始と終了が同じ控える時間）は、移動の確認の「保存して移動」でも送らない（`canSave`）。
- 即時保存の要求の `operationId` は、要求ごとに新しく作る。結果が不明な場合は、送り直さずに、取得（`verify`）で確かめる（設定の hook の確定した方式）。パスワードの変更は、送り直しうるため、`operationId` を保持して `operations.status` で照会する（[reference-contract.md の 6 章](reference-contract.md#6-要求の結果)）。

## 継承と通知の配信

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-settings-inheritance-dark.svg">
  <img alt="実際に適用される値の決まり方。左ほど優先し、値がない場合だけ右の値を使う：製品の必須（無効にできない通知。アプリ内のセキュリティ）、組織のポリシー（メンバーは変えられない。例：セキュリティのメール）、個人の設定（利用者が選んだ値。固定の間も保持する）、組織の標準（個人で選んでいない項目。Organization Settings）、製品の標準（組織が決めていない項目）。5 つから破線が、Switch に示す値（実際に適用される値）と、その出所の枠に入る。固定の項目は readOnly にして理由を示し、個人の値が標準と異なる項目は「あなたが選んだ設定です（標準：…）」と示す。「標準に戻す」は範囲の項目だけ個人の設定を外し、固定の項目は送らない。下の段は、配信と既読は別であることを示す。製品の配信の設定（この画面で保存する値。メールとプッシュ通知は送らない、模擬）、端末の通知の許可（OS、ブラウザの設定。この画面では求めない。届かないことだけを示す）、通知の既読（アプリ内で通知を開いたとき。メールで届いても既読にならない）。注記：アプリ内の配信が無効な種類の通知は作られない（通知センターに反映される）。時刻は組織のタイムゾーンで判定し、開始が終了より遅い場合は翌日の終了の時刻までとする。親をオフにしても時刻は保持する。" src="../../diagrams/pages-settings-inheritance-light.svg">
</picture>

## Registry の API

Page は、型付きのデータ、コールバック、状態だけを受け取る。模擬のデータ、route、ルーター、`backend` を含まない（`pages-foundation-registry.spec.ts` が確かめる）。

### 共有（`settings-frame.tsx`）

| 名前 | 内容 |
| --- | --- |
| `SettingsPage` | 枠。`navigation`、`categoryId`、`title`、`scopeText`、`context`、`notice`、`children` |
| `SettingsNavigation` | `groups`（`SettingsNavGroup[]`）、`onNavigate(categoryId, item?)`、`listHref`、`search?`（`SettingsSearchEntry[]`）、`initialView?`、`onViewChange?`、`item?` |
| `SettingsLoad<T>` | `loading`、`error`（`onRetry`）、`ready`（`value`） |
| `SettingsAccess` | Registry の `AccessSnapshot` と `latest()`（`useAccess` の戻り値をそのまま渡せる） |
| `SettingsFormFooter`、`useSettingsFormUnsaved` | 明示的な保存の操作の行と、移動の確認への登録 |
| `SettingsLoadState`、`pendingAccessTexts`、`unresolvedAccess`、`allowedNow`、`contentAccess`、`statusSentence` | 取得と権限の状態の表示と判断の補助 |
| `useFetchedSettingsSync(s, values, versions)` | 即時保存の項目に、同じスコープで取得し直した値を反映する（`useInstantSettings` の `replace`）。版が、画面で確認できた版（取得と保存の応答）より新しい項目だけ。保存中、確認中、結果が不明、競合の項目は反映しない。戻り値の `track(key, result)` で、保存と確認の応答の版を記録する。版は数値で増えることを前提にする |
| `PreferenceItem`、`halfHourTimes`、`withCurrentTime` | 単一の選択の項目の型、時刻の選択肢 |

### 各 Page

各 Page の props は、Page ごとの資料にある。保存と確認の関数は、Registry の hook（`useSettingsForm`、`useInstantSettings`）の `save`、`verify` と同じ形である（保存した値か `withVersion(値, 版)` を返す。確定した失敗は、`classifySaveError` が分類できる例外にする。応答が届かない場合の例外は、そのまま投げる）。`describeError` は、入力の拒否（`invalid`）の文だけに使う（確定した失敗、権限不足、競合、結果の不明は、Registry の既定の文を使う。「入力した内容は残っています」などの、利用者の次の行動を示す文を失わないため）。

## 接続（個別のプレビュー）

| 事項 | 方式 |
| --- | --- |
| 枠 | `ReferencePreview`（`main={false}`、`layout` に Registry の `AppShell` と `AppShellMain`）。3 つの設定の route を同じ枠に接続する（カテゴリの間を移動できる）。3 つのプレビューは、最初に開く route だけが異なる |
| 入口 | Sidebar の「設定」→ `settings.profile`。アカウントメニューの「プロフィール」→ `settings.profile`、「通知の設定」→ `settings.notifications`、「ログアウト」。同じ名前の入口は、同じ移動先にする |
| カテゴリの移動 | `router.navigate`（未保存の変更を確かめる）。Administration の「メンバー」「ロール」は `admin.members`、`admin.roles`（この個別のプレビューでは、接続していない移動先の検証用の表示） |
| 設定の検索 | 別の Page の項目は `router.navigate(destination(route, { item }))`。同じ Page の項目は `router.replaceParams`（入力を残す）。`item` の値は、Page の `data-setting-id`（下の表） |
| 狭い領域の一覧 | 同じ Page の中の表示の状態。一覧から別のカテゴリへ移るときに、`router.records`（`settings-view`、利用者と組織のスコープ）に記録し、戻る操作（`arrival` が `pop`）のときだけ一覧を復元する |
| ログアウト | `router.navigate(signInDestination(null, "signed-out"), { onNavigated: () => void backend.api.auth.signOut() })`（未保存の変更を確かめてから移る） |
| 組織の切り替え | アカウントメニューの組織の選択で `setWorkspace(id, { onCancel })`（確認でやめたら、選択の表示を戻す） |
| 権限 | `useAccess`（`referenceScopeKey`、`useAccessSignal`）。組織の設定の取得のスコープには認可の版を含める（`referenceDataScopeKey`）。認可の版だけが変わった間は、前の値でフォームを保ち、Page には確認中として渡す（保護された値を表示せず、保存を送らない） |
| 取得 | `useBrowseData`。業務データの変更の知らせ（`useDataSignal`）では、同じスコープのまま取得し直す（入力中のフォームを作り直さない） |
| 模擬であることの表示 | Notification Settings の `deliveryNote` に「検証用の表示：…メールとプッシュ通知は送信しません。端末の通知の許可も求めません。」を渡す（Registry の Page には書かない） |

route の条件 `item` の値（`data-setting-id`）：

| Page | 値 |
| --- | --- |
| Profile | `profile-name`、`profile-email`、`language`、`density`、`startPage`、`password` |
| Organization | `org-name`、`org-time-zone`、`org-week-start`、`org-fiscal-year`、`org-business-hours`、`defaultLanguage`、`notification-defaults`、`requireMfa`、`enforceSecurityEmail`、`<種類>.<チャネル>` |
| Notification | `<種類>.<チャネル>`（`business.email` など）、`digest`、`quiet-hours` |

## 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| 狭い領域のカテゴリの一覧 | 3 つの route のどれかの中の表示の状態にした（新しい route を作らない）。Sidebar の「設定」は、プロフィールを開く | 共通の基盤の route は 20 種類で、設定の一覧の route はない（route を独自に加えない）。一覧を Page の中の表示にすると、入力中の内容を残したまま一覧を見られる。一覧から移った Page から戻ると、一覧を復元する（`router.records`）。モバイルで Sidebar の「設定」を押したときに、一覧から始めたい場合は、08 で route の追加を判断する（「未対応の事項」） |
| 組織のポリシーの保存の方式 | 項目ごとの即時保存。規制を強める変更（多要素認証を必須にする、セキュリティの通知のメールを必須にする）は、保存の前に Alert Dialog で確かめる。緩める変更は確かめない | Settings の Pattern はセキュリティのポリシーを明示的な保存の例にしているが、共通の基盤の模擬の API（確定した契約）は、ポリシーを項目ごとの即時保存（`setPolicy`、`ifMatch`）にしている。契約を優先し、Pattern の「即時保存でも、影響の大きい変更は確認の後に保存する」に従った |
| 組織の標準とポリシーの分け方 | 模擬の `policies` のうち、`defaultLanguage` を「組織の標準」、`requireMfa` と `enforceSecurityEmail` を「セキュリティのポリシー」として示す | 利用者が変えられる既定値（標準）と、変えられない値（ポリシー）を、見出しで分けるため。保存の API は同じ |
| セキュリティのポリシーの表示 | 変更の権限がある利用者だけに示す。閲覧だけの利用者には、組織の情報と組織の標準を、文字で示す | Settings の Pattern の判断と同じ（機密の設定の存在を示さない）。ただし、これは表示の制御である。模擬の API は、閲覧の権限の利用者にもポリシーの値を返す（共通の基盤の 5 章の「サーバーが応答から除くもの」に、ポリシーは含まれない）。通知の標準の表の固定の理由（「組織のポリシーで…」）は、閲覧だけの利用者にも示す（メンバーの個人の通知の設定でも示される内容である）。応答から除くかは、08 と共通の基盤で判断する |
| 編集中に変更の権限を失った場合の入力 | 組織の情報のフォームを閲覧だけの表示に置き換え、入力は捨てる（「保存していない変更は反映されていません」と示す）。権限の再確認の間（確認中）は、フォームを保つ | 変更の権限を失った利用者に、送れない入力を残しても使えない。認可の版だけが変わった場合（ほかのメンバーの変更）と、確認中は、入力を消さない（Patterns Integration Review の 6 章） |
| 通知を控える時間のタイムゾーン | 組織のタイムゾーンで判定し、表示する | 共通の基盤の契約（`getNotifications` の `timeZone` は組織のタイムゾーン）。Settings の Pattern の SET-4（正本は個人のタイムゾーン）とは異なる。共通の基盤に、個人のタイムゾーンの設定がない |
| 結果が不明なパスワードの変更 | 照会の前の `operationId` と内容を、画面より長く（利用者とバックエンドごとに、メモリの中に）保持する。Page には `password.pending` で渡し、照会の操作から始める。移動の前に確かめる（「パスワードの変更」は、保存されたかを確認できていません） | ほかのカテゴリへ移って戻った場合に、照会の前に、新しい `operationId` で変更を送らせない（共通の基盤の 6 章） |
| 製品に固有の文 | 配信の規則（まとめるチャネル、控える時間に届く通知）、組織の情報の用途、メールアドレスの用途、パスワードの変更の後の通知は、props（`scheduleText`、`descriptions`、`emailDescription`、`password.description`、`scopeNote`）で受け取る | 通知の種類とチャネルは製品のデータであり、Registry の Page に特定のチャネルや配信の規則を書かない。組織の情報の項目（名前、タイムゾーン、週の始まり、会計年度、業務時間）は、業務 SaaS の組織の設定の例として Page に置いた（製品にコピーして変える） |
| 変更できない理由 | 閲覧だけの組織の設定では、理由をページの内容の先頭に 1 回だけ示す | 項目ごとに同じ文を繰り返すと、内容が読みにくくなる |
| 通知の「標準」 | 組織の標準と製品の標準をまとめて「標準」と呼ぶ。個人の値が標準と異なる項目だけ、その種類の行に示す | 15 の項目すべてに出所を書くと、表が読めなくなる。固定の項目は、理由を行に示す |
| 標準に戻す（通知） | 確認せずに実行し、変わる件数を先に示す。範囲は、個人の設定がある固定されていない項目 | 個人の低リスクの設定で、すぐに選び直せる（Settings の Pattern の「表示の設定のリセット」と同じ） |
| 標準に戻すの保存の結果 | `setNotificationChannels` の項目ごとの結果に、値と版が含まれないため、成功した項目は取得し直して値と版を確かめる | 応答に値がない項目を成功と判断しない（Settings の Pattern の規則） |
| まとめて受け取る、控える時間 | 1 つの明示的な保存のフォーム。開始と終了が同じ時刻の場合は送らない | 模擬の API の保存の単位（`schedule`）に合わせた。同じ時刻は、控える時間が 0 時間か 24 時間か一意に決まらない |
| 表示言語の反映 | 保存だけを行う（プレビューの画面の言葉は変えない） | プレビューは日本語だけである。製品は、保存した値で画面の言葉を選ぶ |
| テーマ | 置かない | Design Tokens v0.1 にダークモードの値がない（指示書の「製品側で対応済みの場合のみ」） |
| 端末の通知の許可 | 許可を求める操作を置かない。プレビューは `devicePermission="default"` を渡し、届かないことだけを示す | 実際の OS の許可を求めない（指示書）。製品は、許可の状態を読んで渡し、許可を求める操作を加える |
| パスワードの変更の再認証 | Dialog で、現在のパスワードと新しいパスワードを同時に入力する。現在のパスワードの確認（`reauthenticate`）が届かなかった場合は、変更を送っていないため、確定した失敗として示す | 再認証は 10 分有効だが、変更のたびに確かめる方が、手順が一定になる |
| 組織の名前の表示 | 保存の後、見出しとカテゴリの一覧の組織の名前は、取得した組織の設定の値を使う | セッションの所属の名前は、認可とセッションの知らせのときだけ取得し直されるため、保存の後も前の名前が残る |

## 検品

| ファイル | 内容 |
| --- | --- |
| `pages-settings-profile.spec.ts` | 氏名（変更なし、正規化、確定した失敗と再試行、入力の拒否、文字数、結果が不明と確認、外部の変更の競合）、表示（項目ごとの保存、連続した変更の直列化、失敗の戻し、結果が不明の確認、結果が不明の後の版による競合、複数の単位の未保存）、パスワード（要件、現在のパスワード、成功とセキュリティの通知、要求の記録にパスワードを残さない、結果が不明の照会、届いていない要求の同じ operationId での送り直し、行からの照会の結果の表示、結果が不明のまま移動する前の確認と戻った後の照会、破棄の確認） |
| `pages-settings-organization.spec.ts` | 所有者の保存と集計の文脈、業務時間の検証、メンバー（閲覧だけ。ポリシーと検索の候補なし）、閲覧者（権限なし。カテゴリなし）、編集中の権限の喪失、権限の確認中の非表示と入力の保持、権限不足の拒否と権限の取り直し、権限の確認中のフォーカスの退避と復元、権限を取得できない場合の理由と再試行、ポリシーの確認、確認中にポリシーの確認の Dialog を閉じて送らない、ほかの場所の変更（ポリシー、標準の言語、固定）の反映と入力の保持、ポリシーによる固定と解除、組織の標準の継承（個人の通知の設定へ）、標準の言語の失敗の戻し |
| `pages-settings-notifications.spec.ts` | 個人の値の保存と出所、必須と組織の強制、通知センターへの反映（アプリ内がオフの種類の通知は作られない）、連続した変更、外部の変更の競合、標準に戻す（1 つの要求、部分的な結果、成功の後のフォーカス）、結果が不明、組織の A → B → A、控える時間（タイムゾーン、翌日の境界、親をオフにしても時刻を保持）、同じ時刻（保存のボタンと「保存して移動」の両方で送らない）、端末の許可と既読の説明 |
| `pages-settings-navigation.spec.ts` | カテゴリの一覧と `aria-current`、戻る、Sidebar とアカウントメニューの入口、未保存の変更の確認（編集を続ける、保存して移動）、ブラウザの戻る、結果が不明の単位の確認の文、接続していない移動先、設定の検索（別の Page と同じ Page の項目、Escape）、route の `item`、ログアウト、狭い領域の一覧と個別のページとフォーカス、320px の横スクロール |
| `pages-settings-ssr.spec.ts` | 3 つの Page の SSR と Hydration（取得済み、読み込み中、閲覧だけ） |
| `pages-settings-screenshots.spec.ts` | スクリーンショット（Desktop 1280 と 1440、320px、Pixel 7、WebKit のデスクトップと iPhone 15）と、各プレビューが開くことの確認 |

- 応答の順序は `control.hold` と `control.release`、失敗は `control.failNext` と `control.settings.setKeyOutcome` で決める。固定の時間で待たない。
- 実機（iOS Safari、Android）、スクリーンリーダー（VoiceOver、NVDA）、実際の IME、パスワードマネージャーでは確かめていない。読み上げは、属性（`role="status"`、`aria-current`、`aria-describedby`、`aria-readonly`）と、領域の中身の変化だけを確かめている。

## 独立レビューの記録

実装に関与していないレビュー担当（サブエージェント）が、差分と、指示書と仕様の場所だけを受け取って確かめた。観点は、A：安全性と状態管理、B：UI/UX とアクセシビリティ、C：Registry と品質。

### 1 回目（対象：`82545a4..e31db15`）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A：安全性、状態 | 0 | 0 | 4 | 6 |
| B：UI/UX、アクセシビリティ | 0 | 2 | 4 | 10 |
| C：Registry と品質 | 0 | 1 | 3 | 4 |
| 合計 | 0 | 3 | 11 | 20 |

重なる指摘（同じ不具合を複数の観点が指摘したもの）：C-1 と A-1（取得し直した値）、B-2 と C-4 と A-5（パスワードの行の照会の結果）、B-3 と C-5（標準に戻した後のフォーカス）、A-6 と C-3（ポリシーの確認の Dialog と検品）。

High（3 件。すべて修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| C-1（A-1） | Organization の即時保存の項目が、ほかの場所の変更の後に取得し直した値を表示に反映しない（ポリシーの Switch がオンのまま、通知の標準の固定は外れる）。閲覧だけの表示も、hook の値（未確認の値を含む）を示す | `useFetchedSettingsSync`（`replace`）で、版が新しい、保存中でない項目に反映する（Profile の表示、Notification の項目にも使う）。閲覧だけの表示は、取得した値を示す。検品を追加した |
| B-1 | 権限の再確認で内容を隠すと、入力欄のフォーカスが `body` に移り、戻らない | 内容の中にフォーカスがあった場合は、確認中の文へ移し、確認の後に元の項目へ戻す。検品を追加した |
| B-2（C-4、A-5） | Dialog を閉じた後に行から照会し、「届いていない」「拒否されていた」になると、結果が表示も読み上げもされない | 行の状態の文に示す。検品を追加した |

Medium（11 件。重なる 2 件（A-1、C-4）は High の表に含めた。残りの 9 件のうち、8 件を修正し、1 件（B-6）は 08 の判断事項として記録した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| A-2 | 「保存して移動」から、画面が送らないと決めている値（控える時間の同じ時刻）が送られる | 送らない入力の間は `canSave` を false にする（3 つのフォーム）。検品を追加した |
| A-3 | 結果が不明なパスワードの変更が、画面の移動で確認なしに失われ、戻ると新しい変更を送れる | 移動の前に確かめる（`useUnsavedChanges` の `unknown`）。`operationId` と内容を、画面より長く保持し、`password.pending` で照会の操作から始める。検品を追加した |
| A-4 | 権限の最初の取得に失敗すると、読み込み中の表示が続き、再試行できない | 理由と「もう一度確認」（`onRetryAccess`）を示す。検品を追加した |
| B-3（C-5） | 標準に戻した後、ボタンが無効になり、フォーカスが `body` に移る | `focusableWhenDisabled`。検品を追加した |
| B-4 | 権限を失った知らせが読み上げられず、フォーカスが `body` に移る。変更できない理由が続けて 2 回出る | `role="alert"`、フォーカスを知らせへ移す。知らせの間は理由の文を出さない。検品を追加した |
| B-5 | 固定のオンの Switch が、透明度のため、オフと同じ灰色に見える | 固定の Switch の透明度を下げない（カーソルと理由の文で示す） |
| B-6 | 狭い領域で、Sidebar の「設定」がカテゴリの一覧ではなく、プロフィールを開く | 変更していない（一覧の route がない。route を独自に加えない）。08 の判断事項として記録し、Orchestrator に報告した |
| C-2 | Registry の Page に、製品に固有の配信の規則と用途の文がある | props（`scheduleText`、`descriptions`、`emailDescription`、`password.description`、`scopeNote`）で受け取る。組織の情報の項目は例として残した（独自に判断した事項） |
| C-3（A-6） | 確認中にポリシーを送らないことの検品が、送信を試していない。確認の Dialog が、確認中も表示され、操作できる | 確認中は Dialog を閉じる。Dialog を開いたまま確認中にする検品にした |

Low（20 件。重なる 3 件（A-5、A-6、C-5）は上の表に含めた。残りの 17 件のうち、14 件を修正し、3 件（A-7、A-9、A-10 の明示的な保存の部分）は変更せずに資料に記録した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| A-7 | 変更の権限を失うと、組織の情報の入力が破棄され、権限が戻っても戻らない | 変更していない。判断を記録した（独自に判断した事項） |
| A-8 | 設定の検索の候補が、確認していない権限で絞られる | 機密の設定の候補は、最新の権限を確認している間だけ示す |
| A-9 | ポリシーを示さないことが、表示の制御だけに頼っている | 変更していない（共通の基盤の契約の範囲）。位置付けを記録した（独自に判断した事項） |
| A-10 | 保持した値で作ったフォームが、新しい値を反映しない（推測） | 即時保存は `useFetchedSettingsSync` で反映する。明示的な保存は、版の照合で競合として示す（変更していない） |
| B-7 | 同じ時刻の誤りに role がない | `role="alert"`、`aria-invalid`、`aria-describedby`。業務時間にも `aria-invalid` |
| B-8 | 同じ保存の単位の名前が 4 種類ある | 「受け取る量の設定」にそろえた |
| B-9 | 括弧の入れ子 | 文を直した |
| B-10 | 届かない項目がわからない | 種類とチャネルの名前を示す |
| B-11 | 見出し「アカウント」の範囲が曖昧 | 「氏名とメールアドレス」 |
| B-12 | `p` に `aria-labelledby` | `dl` にした |
| B-13 | 表の行の状態にアイコンがない | `SettingSaveStatus` と同じアイコンを付けた |
| B-14 | 変更できない理由の位置、閲覧だけの値の配置 | 理由を対象の文の直後に置き、標準の値も `dl` で組織の情報とそろえた |
| B-15 | セキュリティのメールの必須も強める変更だが、確かめない | プレビューで `enableConfirm` を渡した |
| B-16 | 控える時間のタイムゾーンが、Pattern の SET-4 と異なる理由が資料にない | 記録した（独自に判断した事項） |
| C-6 | `access` を省略すると、変更できるとして扱う | `access` を必須にした |
| C-7 | 型の境界で `as never` を使っている | `toPreferenceRecord` で変換する |
| C-8 | 時刻の選択肢の重複、別の Page のファイルからの型の import | `settings-frame.tsx` に移した |

### 2 回目（対象：`e31db15..0509b6d` の修正と、`82545a4..0509b6d` の全体）

1 回目とは別のレビュー担当が、1 回目の修正と、3 つの観点で全体を確かめた。1 回目の指摘は、C-1（A-1）、B-1、A-3、C-2 が「部分的に解消」、B-11 が「資料が未反映」、ほかは「解消」または「判断事項として記録」と判定された。

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 0 | 2 | 6 |

| ID | 重要度 | 指摘 | 対応 |
| --- | --- | --- | --- |
| N-1 | Medium | ポリシーの確認の Dialog が、権限の再確認で閉じると、フォーカスが隠した Switch へ戻ろうとして `body` に移り、確認の後も戻らない | 確認中のために閉じた場合は、Dialog はフォーカスを戻さず、確認中の文へ移し、確認の後にその Switch へ戻す。検品を追加した |
| N-4 | Medium | パスワードの変更を送っている間に移動できる。戻った後の照会が、送っていた要求の結果を見ずに「変更されていませんでした」と示す | 送っている間も移動の確認の対象にする（「保存しています」で応答を待つ）。照会は、最後の `operationId` をサーバーに照会する（推測しない）。検品を追加した |
| N-2 | Low | 取得し直した値が届いた時点で保存中だった項目は、その後に保存が失敗しても、取得した値が反映されない | 項目の状態が変わった後に、もう一度照合する |
| N-3 | Low | 1 つの項目に 2 つの操作がある場合（業務時間の開始と終了）、フォーカスが最初の操作に戻る | フォーカスしていた要素そのものへ戻す。検品を追加した |
| N-5 | Low | 結果が不明なパスワードの変更の移動の確認で、「変更を破棄」の文言が、実際の動作（何も破棄しない。戻ると照会から始まる）と一致しない | 変更していない（確認の文言は、共通の `UnsavedChangesProvider` が持つ）。08 の判断事項として記録した |
| N-6 | Low | 既読の説明が、チャネルの名前を Registry に固定している | `readNote` で受け取る |
| N-7 | Low | 資料と図の「アカウント（氏名）」、対象の文、移動の確認の名前（「氏名とメールアドレス」はメールアドレスも変更できるように読める） | 資料と図を直した。名前を「氏名」にした |
| N-8 | Low | 取得し直した値の反映（Profile、Notification）、保存の前に始めた取得で上書きしないこと、再確認中の検索の候補の検品がない | 検品を追加した |

### 3 回目（対象：`0509b6d..e382a56` の修正と、`82545a4..e382a56` の全体）

1 回目、2 回目とは別のレビュー担当が確かめた。2 回目の指摘は、N-4 が「部分的に解消」（下の F-1）、N-5 が「判断事項として記録」、ほかは「解消」と判定された。全体の走査で、Critical と High はなかった。

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 0 | 1 | 2 |

| ID | 重要度 | 指摘 | 対応 |
| --- | --- | --- | --- |
| F-1 | Medium | パスワードの変更を送っている間に移動を求め、変更が確定した失敗で終わると、失敗を知らせずに移動する（2 回目の N-4 の修正で入った） | Dialog に入力がある間も、移動の確認の対象にする。確定した失敗で終わると、確認に切り替わり、誤りの表示と入力が残る。「変更を破棄」は入力を消す。検品を追加した |
| F-2 | Low | 最新の権限の再確認の間も、開いていた Select の一覧（Portal）が開いたまま操作できる（送信は止まっている） | 確認中は一覧を閉じ、フォーカスを確認中の文へ移し、確認の後にその項目へ戻す。検品を追加した |
| F-3 | Low（レビューの時点では推測） | 画面を作り直した後の照会が、元の要求がサーバーで実行される前に届くと、「変更されていませんでした」と示す可能性がある | 後から再現した（下の「F-3 の再現と修正」）。原因はプレビューの側（送った要求の応答を待っていることを、照会の判断に使っていなかった）で、修正した |

参考として指摘された事項：取得し直した値を反映すると（`replace`）、その項目の前の失敗の表示（「保存できませんでした」）は消える。失敗は、結果が出た時点で読み上げの領域に示している。表示が消えるのは、ほかの経路で確定した値に置き換わったためである（Settings の Pattern の `replace` の動作）。

WebKit の検品で 1 回、スクリーンショットの検品（未保存の変更の確認を撮る手順）が失敗した。原因は検品の手順で、ポリシーの確認の Dialog が閉じる動きの間に入力したため、入力が反映されずに移動した（検品で、閉じたことと未保存の状態を確かめてから操作するように直し、WebKit で 8 回続けて成功した）。同じ時点の操作を製品の画面で再現する検品（入力の直後に、同じタスクの中でカテゴリを押す）では、6 回とも確認が表示された。

#### F-3 の再現と修正

- 再現の手順（`pages-settings-profile.spec.ts` の「a status query while the original request has not been executed…」）：パスワードの変更の要求を、サーバーで実行する前に保留する（`control.hold("auth.change-password", "before-execute")`）。検証用の操作で組織を切り替えて、画面を作り直す（確認を通さない、ほかの場所での変更）。作り直した画面は照会の操作から始まり、照会（`operations.status`）は `not-found` を返す。修正の前は、画面が「パスワードは変更されていませんでした。もう一度変更できます。」と示した（desktop で確かめた）。保留を解放すると、要求は処理され、パスワードは変わる。
- 原因：共通の基盤の照会は、契約どおり、まだ届いていない要求に `not-found` を返す。プレビュー（製品の側）は、自分が送った要求の応答をまだ受け取っていないことを知っていたが、照会の判断に使わずに、`not-found` を「変更されていない」と扱っていた。
- 修正：送って応答をまだ受け取っていない要求（`inFlight`）を、利用者ごとの記録に持つ。照会は常にサーバーに行い、`applied` と `rejected` はそのまま示す。`not-found` で、その要求の応答をまだ受け取っていない場合だけ、「変更されていない」と判断せず、結果が不明のままにする（応答が届いた後の照会で確かめる）。共通の基盤は変更していない。
- 同じ種類の区間（再認証の間）：`operationId` を再認証の前に決め、その時点から「送っている」と記録する。再認証の間に画面を作り直しても、作り直した画面は照会の操作から始まる。再認証に失敗した場合（変更を送っていない）は、前の記録に戻す。
- 記録の形（9 回目のレビューの後）：最後の変更の試み（番号、`operationId`、内容、送っている、応答を受け取った、送っていない、届いていないと確かめた）を 1 件だけ持つ。照会は、その試みの `operationId` だけを照会し、結果は、照会を送った時点と同じ番号の試みにだけ反映する。`not-found` は、照会を送った時点で応答を待っていた場合は「不明」とする。応答と再認証の失敗は、記録がまだ自分の試みである場合だけ書き換える（遅れて届いた前の変更の応答で、新しい変更の記録を書き換えない）。再認証に失敗した試みは、照会せずに「変更されていない」と答える。
- この修正の独立レビュー（6 回目。対象 `e129036..c2521ce`）：F-3 は解消（修正を外すと検品が失敗することを確かめた）。Low 2 件（照会の前に結果が不明を返していたため、処理済みの `applied` も示さない／資料とコメントの記述の不一致）と、参考 1 件（再認証の間の区間）。3 件とも上のとおり修正し、検品を追加した。
- 7 回目（対象 `c2521ce..56edee7`）：Medium 1 件（前の変更が成功した後、再認証に失敗して送っていない変更を、作り直した画面が「パスワードを変更しました」と示す。前の変更の `operationId` を照会していた）、Low 1 件（前の変更の遅れて届いた応答が、新しい変更の記録を書き換え、新しい変更を「変更しました」と示す）。記録を上の形にして修正し、2 つの経路の検品を追加した（修正の前のコードで、2 件とも失敗することを確かめた）。
- 8 回目（対象 `56edee7..2afa31e`）：前の 2 件は解消。Medium 1 件（照会を送った後、その応答が届く前に変更が実行されて応答が届くと、照会の `not-found` を「変更されていない」と示す。照会の応答の時点の状態で判断していた）、Low 1 件（送っていない試みでも、作り直した画面が照会から始まる）。照会を送った時点で応答を待っていたかで判断し、送っていない試みと「届いていない」と確かめた試みは、作り直した画面で照会から始めないようにした。2 つの経路の検品を追加した（修正の前のコードで、2 件とも失敗することを確かめた）。
- 9 回目（対象 `2afa31e..4e6b374`。順序を変えて目標が崩れる経路を探すレビュー）：High 1 件（照会の応答を待つ間に画面を作り直すと、作り直す前の画面の照会の結果が記録を消し、作り直した画面が照会せずに「変更されていませんでした」と示す。サーバーは適用済み）、Low 1 件（送り直す前の照会の古い `not-found` が、送り直した変更を「届いていない」と記録する）。試みに番号（`seq`）を付け、照会の結果は、照会を送った時点と同じ試みの記録にだけ反映する。結果が確定しても記録を消さない（作り直した画面の照会が、同じ結果を得る）。2 つの経路の検品を追加した（修正の前のコードで、2 件とも失敗することを確かめた）。どちらも、通常の画面の移動では起きない（照会の間は、移動の確認が応答を待つ）。ほかの場所での組織の切り替えで画面を作り直した場合に起きる。
- 修正を外すと、この検品が失敗することを確かめた（修正の前の実行で、上の文が示された）。

### 4 回目（対象：`e382a56..9c9648b`）

別のレビュー担当が、3 回目の修正を確かめた。F-1 と F-2 は解消と判定された。この差分で入った Critical、High、Medium はなかった。

| ID | 重要度 | 指摘 | 対応 |
| --- | --- | --- | --- |
| G-1 | Low | 業務時間の「終了」の一覧を開いたまま再確認に入ると、確認の後のフォーカスが「開始」に戻る | 一覧を開いたトリガーを記録し、その操作へ戻す。検品を追加した |
| G-2 | Low | パスワードの Dialog の破棄の確認を開いている間に移動を求めると、確認が 2 つ重なる | 移動の確認が出たら、Dialog の破棄の確認を閉じる。検品を追加した |

### 5 回目（対象：`9c9648b..5261607`）

別のレビュー担当が、G-1 と G-2 の修正を確かめた。どちらも解消と判定され、この差分で入った不具合はなかった（Critical、High、Medium、Low のいずれも 0 件）。マウスとキーボードで一覧を開く場合、フォーカスのない状態から開く場合、別の項目の一覧を開く場合を、4 つのプロジェクトで確かめている。

推測として示された事項（再現していない）：パスワードの変更を送っている間に Escape を押すと、破棄の確認が開く可能性がある。送っている間は Dialog の未保存の変更の扱いを外し、閉じる操作を受け付けないようにした（コードの読解による対応）。

## 未対応の事項

| 事項 | 状況 |
| --- | --- |
| 共有の App Shell と通知センターへの接続 | 個別のプレビューは、検品用の App Shell（Sidebar の「設定」とアカウントメニュー）を `layout` に置いた。共有の App Shell、通知センター、System Banner との接続は 08 が行う |
| 狭い領域で、Sidebar の「設定」からカテゴリの一覧を開く | 一覧の route がないため、プロフィールを開く（独自に判断した事項）。08 で、route の追加（共通の基盤の変更）を判断する |
| 組織の重大な操作（組織の削除など） | 模擬の API に操作がないため、置いていない（偽の操作を置かない） |
| メールアドレスの変更、外部の認証、画像のアップロード、多要素認証の設定 | 模擬の API に操作がないため、置いていない |
| 設定の変更の履歴 | 業務イベント（`settings.organization.updated`）は記録されるが、設定の画面で読む API がないため、示していない |
| 通知の設定の、端末の許可を求める操作 | 製品の責務（この Page は求めない） |
| 結果が不明な単位の移動の確認の文言 | 共通の `UnsavedChangesProvider` の「変更を破棄」は、結果が不明なパスワードの変更では、何も破棄しない（戻ると照会から始まる）。文言の調整は 08 で判断する（2 回目の N-5） |
