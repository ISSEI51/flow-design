# Settings

利用者が、設定が適用される範囲（自分か、組織か、この端末か）と保存された結果を確かめながら、設定を変えられるようにする。

状態：v0.1 確定（2026-11-28。Patterns Integration Review の最終承認） ・ 実装：[`registry/patterns/settings-layout.tsx`](../../../registry/patterns/settings-layout.tsx)、[`registry/patterns/setting-save.ts`](../../../registry/patterns/setting-save.ts)、[`registry/patterns/setting-status.tsx`](../../../registry/patterns/setting-status.tsx)、[`registry/patterns/setting-resolve.ts`](../../../registry/patterns/setting-resolve.ts) ・ 全体：[System & Account](system-and-account.md)

## 目的

設定しなくても使いやすい初期状態を前提にし、変えたい設定にだけ迷わず届くようにする（原則 07）。設定が誰に適用されるか、保存されたか、変えられない理由は何かを、考えなくても判断できるようにする（原則 01）。実際には確認できていない保存の結果を、成功として示さない（原則 08）。

## 使用条件

- 個人の設定、組織（ワークスペース）の設定、機能の設定、この端末だけの設定を変える画面に使う。
- 機能に固有の設定は、その機能の近く（一覧の表示の項目など）に置いてよい。すべての設定を 1 つの画面に集めない。
- 認証（ログイン、パスワードの再設定）、権限の表示の判断、通知の種類ごとの受け取り方は、それぞれ [Authentication](authentication.md)、[Permission States](permission-states.md)、[Notifications](notifications.md) が担う。Settings はそれらを置く場所と、保存の状態を担う。

## 構成

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/settings-scope-dark.svg">
  <img alt="設定の適用範囲の図。上の段に 4 つの範囲が並ぶ。個人の設定（アカウントに保存する、どの端末でも同じ、プロフィール、表示と言語）、組織の設定（ワークスペースに保存する、すべてのメンバーに適用、組織の情報、ポリシー）、この端末だけの設定（端末のブラウザに保存する、ほかの端末に影響しない、表の行の高さなど）、機能の設定（機能に固有の設定、その機能の近くに置く、一覧の表示の項目など）。その下に、設定の画面のカテゴリの一覧と見出しに対象（佐藤 花子さん、本社営業部）を示し、すべての設定を 1 つの画面に集めない、と書かれている。下の段は値の決まり方で、左ほど優先し、値がない場合だけ右の値を使う。左から組織のポリシー（必須。個人の設定で無効にできない）、個人の上書き（利用者が選んだ値。ポリシーの間も保持）、組織の標準（上書きしていないメンバーに使う）、製品の標準（組織が決めていない場合の初期値）が矢印でつながる。4 つから線が集まり、実際に有効な値とその出所を示す、という枠に入る。例として「組織の標準（日本語）を使っています」「組織のポリシーで必須のため、無効にできません」があり、変更できない場合はポリシー、契約プラン、権限の順に理由を示す。" src="../../diagrams/settings-scope-light.svg">
</picture>

| 部分 | 内容 | 部品 |
| --- | --- | --- |
| 設定のページ | Page Layout の `standard`（960px）、Page Header（「設定」と対象） | `PageLayout`、`PageHeader` |
| カテゴリの一覧（Settings Navigation） | 適用範囲ごとのグループ（「個人の設定（佐藤 花子）」「組織の設定（本社営業部）」）と、カテゴリのリンク | `SettingsNav` |
| 配置（Settings Layout） | 広い領域では一覧と内容を並べ、狭い領域では一覧と個別のページを分ける | `SettingsLayout`、`SettingsBackLink` |
| カテゴリの見出し | カテゴリの名前（24px / 600）と、対象と適用範囲の文（「対象：本社営業部（組織の設定。すべてのメンバーに適用されます）」） | `Section`、`SectionTitle`、`SectionDescription` |
| まとまり（Settings Section） | 意味のある単位の見出し（20px / 600）と補足 | Section Layout の `Section`（新しい部品にしない） |
| 設定の行（Settings Row） | 名前（14px / 500）、補足と出所と理由（14px）、操作、保存の状態 | `SettingRow` |
| 保存の状態 | 保存中、保存しました、失敗、結果の不明、権限不足、未保存の変更 | `SettingSaveStatus` |
| 明示的な保存のフォーム | Field、Input、Textarea、Select、Checkbox と、保存・取り消しのボタン | 既存の Components と `useSettingsForm` |
| 設定の検索 | Command の Dialog | `Command`（Components）と `toSettingSearchGroups` |
| 取り消せない操作 | 内容がわかる見出し（「ワークスペースの削除」）と Destructive のボタン、Alert Dialog | `Section divider`、`Button variant="destructive"`、`AlertDialog` |

文字と余白は既存の Design Tokens を使う。ページのタイトル 28px / 600（`text-page-title`）、カテゴリの見出し 24px / 600（`text-section`）、まとまりの見出し 20px / 600（`text-heading`）、設定の名前 14px / 500、補足 14px（`text-ui`）。項目の間 24px（`gap-6`）、まとまりの間 48px（`gap-12`）、ラベルと補足の間 4px、Field の項目の間 16px（`FieldGroup`）。

### コードと資料の区分

| 区分 | 内容 | 理由 |
| --- | --- | --- |
| Registry のコード | `settings-layout.tsx`：`SettingsLayout`、`SettingsNav`、`SettingsBackLink`<br>`setting-save.ts`：`useInstantSettings`、`useSettingsForm`、`classifySaveError`、`partialSaveResult`、`withVersion`<br>`setting-status.tsx`：`SettingRow`、`SettingSaveStatus`<br>`setting-resolve.ts`：`resolveSetting`、`resolveDependent`、`resolveDeliveryChannel`、`settingAccess`、`toSettingSearchGroups`、`planReset`、`applyReset` | 保存の結果の区別、古い応答の破棄、スコープの境界、ポリシーと継承の優先順位、狭い領域の一覧と個別のページの切り替えは、製品ごとに書き直すと誤りやすい |
| 組み合わせの例（プレビュー） | `preview/src/pages/system-account/settings-screens.tsx`（`SettingsArea`、`SettingsPageScreen`、`SettingsSearchDialog`、`settingsCategories`、`settingsSearchEntries`）、`settings-personal.tsx`、`settings-org.tsx`、`settings-notifications.tsx`（`NotificationSettingsMatrix`） | カテゴリの構成、設定の項目、文言は製品で変わる。1 つの巨大な Settings の部品にしない |
| 設計の資料だけ | レイアウトの選び方（単一のページ、Sidebar 型、Tabs、別のページ）、入口の置き方、表示形式の選び方、即時保存と明示的な保存の判断、取り消せない操作の分離 | 画面と設定の内容ごとの判断であり、コードでは決められない |
| 製品の責務 | 設定の取得と保存の API、サーバーでの要求の順序の保証、実際の認可、権限の取り直し、ルーティング、端末の設定の保存先、変更の履歴の記録 | 製品の基盤に依存する |

構成候補（指示書 9 章）との対応：Settings Layout と Settings Navigation は `settings-layout.tsx`、Settings Row と保存状態の補助 UI は `setting-status.tsx`、保存の状態の管理は `setting-save.ts` にした。Settings Section は Section Layout の `Section` で足りるため、新しい部品にしていない。

## バリエーション

### レイアウト

| 型 | 使う場合 | 例 |
| --- | --- | --- |
| 単一のページ | 設定の項目が少ない | 製品の設定が 5 項目ほど。Section で意味のあるまとまりに分ける |
| Sidebar 型（標準） | 独立した複数のカテゴリがある | プロフィール、表示と言語、通知、ログインとセキュリティ、組織、メンバー |
| Tabs | 少数の、関連の強いカテゴリ | 機能の近くに置く設定（一覧の「表示」と「列」） |
| 別のページ | 一覧や手順を持つ複雑な設定 | メンバーの管理（Data Table）、契約と請求の管理 |

### 表示形式

| 設定 | 部品 |
| --- | --- |
| ON・OFF（即時保存） | Switch |
| ON・OFF（明示的な保存のフォームの中） | Checkbox（[forms.md](../components/forms.md#checkbox-と-switch-の違い)） |
| 単一の選択 | Select（選択肢が 2 つでも） |
| 複数の選択 | Multi Select、Checkbox |
| 見た目の選択 | 見本で比べる方が早い場合だけ、視覚的な選択肢（Radio Group と見本）。例：テーマ |
| テキスト | Input、Textarea |
| パスワードの変更 | 専用のフォームを開く Button |
| メンバーの管理 | Data Table |
| 外部の連携 | 接続の状態の文と、接続・解除の Button |

単純な設定のために新しい入力の部品を作らない。設定の項目ごとに Card を置かない。

### 適用範囲

| 範囲 | 保存先 | 示し方 |
| --- | --- | --- |
| 個人の設定 | アカウント | 「対象：佐藤 花子さん（個人の設定。あなたのアカウントだけに適用されます）」 |
| 組織の設定 | ワークスペース | 「対象：本社営業部（組織の設定。すべてのメンバーに適用されます）」 |
| 機能の設定 | 機能 | 機能の画面の中に置く |
| この端末だけの設定 | 端末のブラウザ | 「この端末だけの設定」の見出しと、ほかの端末に影響しないことの補足 |

## 動作

### 設定への入口

- App Structure に従い、Sidebar の下部の「設定」と、アカウントメニューを基本とする（[app-shell.md](app-shell.md)）。
- 複数の入口が同じ設定に到達してよい（アカウントメニューの「個人の設定」→ 設定の画面の「プロフィール」）。
- 同じ名前の入口が、異なる設定に到達する構成にしない（Sidebar の「設定」が組織の設定、アカウントメニューの「設定」が個人の設定）。
- カテゴリには固有の URL を持たせる（`SettingsNav` の `href`）。通知から設定のカテゴリへ移動する場合も、同じ URL を使う。

### 即時保存と明示的な保存

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/settings-save-units-dark.svg">
  <img alt="設定の保存方式と保存単位の図。左は即時保存で、独立した低リスクの設定（表示言語、個人の通知）が対象。通知を止める時間帯（Switch）、表示言語（Select）、タイムゾーン（Select）の 3 つの行が、それぞれ別の点線の枠（保存の単位）で囲まれている。変更した時点で保存し、名前の横に状態を示す。結果は、保存しました、失敗（サーバーの値へ戻す）、結果が不明（戻さない。「保存されたかを確認」）、権限不足（戻して、権限を取り直す）。右は明示的な保存で、依存し合う項目と影響の大きい設定（プロフィール）が対象。表示名と役職の入力欄と「プロフィールを保存」のボタンが、1 つの点線の枠（保存の単位：フォーム）に囲まれ、「保存していない変更があります」と示されている。保存の操作で、フォームの項目をまとめて保存する。結果は、保存しました、失敗（入力した内容を残す）、結果が不明（入力を残し「保存されたかを確認」）、権限不足（閲覧だけに変え、理由を示す）。下の帯に共通の規則として、保存の単位ごとに状態を持つこと、ある単位の保存はほかの単位の未保存の変更を解除せず、未保存の変更があるまま移動する前に確かめること、同じ項目の連続した変更では最後の要求の応答だけを反映し古い応答で新しい値を上書きしないこと、アカウント、ワークスペース、権限が変わった後と画面を離れた後に届いた応答は反映しないこと（A → B → A も同じ）が書かれている。" src="../../diagrams/settings-save-units-light.svg">
</picture>

| 方式 | 対象 | 例 |
| --- | --- | --- |
| 即時保存（`useInstantSettings`） | 独立した低リスクの設定 | テーマ、表示言語、タイムゾーン、個人の通知、通知を止める時間帯 |
| 明示的な保存（`useSettingsForm`） | 複数の項目が依存する設定、影響の大きい設定 | プロフィール、組織の情報、セキュリティのポリシー |

- Switch であることだけを理由に即時保存にしない。ON・OFF でも、ほかの項目と一緒に確定する設定は、明示的な保存のフォームの Checkbox にする（セキュリティのポリシー）。
- 即時保存でも、影響の大きい変更は確認の後に保存する（2 段階認証を無効にする前の Alert Dialog）。取り消せる設定の変更のため、確定のボタンは Destructive にしない。明示的な保存では、規制を強める変更（多要素認証を必須にする）の保存の前に、影響を Alert Dialog で示す。規制を緩める変更は確認しない。
- 明示的な保存は、保存するまで「保存していない変更があります」を示す。保存した単位の名前をボタンに含める（「プロフィールを保存」「ポリシーを保存」）。

### 保存の単位

- 実際の保存の単位ごとに、フォームと保存の状態を持つ。即時保存は項目ごと、明示的な保存はフォームごと（1 つのフォームに 1 つの `useSettingsForm`）。
- ある単位の保存で、ほかの単位の未保存の状態を解除しない（組織の情報を編集中に、セキュリティのポリシーを保存しても、組織の情報の入力は残る）。
- 未保存の変更がある状態でカテゴリを移る（カテゴリの一覧、狭い領域の「設定」、検索の結果）場合は、移動の前に確かめる。プレビューでは `DiscardAlert` を使う（「統合時に確認する事項」）。
- 保存の状態は、その単位の近く（即時保存は設定の名前の行の終わり、明示的な保存は保存のボタンの下）に示す。即時保存と明示的な保存が同じ画面にあっても、何が保存されたかがわかる。
- 保存の状態が変わっても、配置を変えない（Item 43）。結果は通信の後に届くため、そのとき利用者は次の設定の一覧を開いているか、次の操作を押していることがある。行の高さが変わって次の行が動くと、一覧は trigger に付いて動き、離した位置の別の候補が選ばれて、すぐに保存される。
  - 見える文は、原因だけの短い 1 行（「保存中…」「保存しました」「保存できませんでした」「権限がありません」「ほかの場所で変更済み」「保存されたか不明」）とアイコン。全文（「保存できなかったため、元の設定に戻しました。」など）は、常に置いた読み上げの領域（`sr-only`、`role="status"`）で伝える。
  - 「保存されたかを確認」は、状態のアイコンの位置に置くアイコンだけのボタン（`RotateCw`。アクセシブルな名前と Tooltip は「保存されたかを確認」）。行の高さを変えない。
  - 即時保存の状態の幅は、保存中から結果へ変わっても変えない（保存の後に現れうる短い文のうち、いちばん長い文の幅を保つ。名前の行の半分まで）。名前が折り返す位置を、結果が届いた時に変えない。

### 保存の結果

保存の結果は、次の 8 つの状態と、反映しない古い処理結果に分ける。1 つの boolean や error にまとめない。

| 結果（`SettingSaveState`） | 判断の根拠（`classifySaveError` の既定） | 即時保存 | 明示的な保存 |
| --- | --- | --- | --- |
| 保存中（`saving`） | 要求を送った | 「保存中…」。操作は受け付ける（連続した変更） | 「保存中…」。保存のボタンは処理中（二重の保存を防ぐ）。入力は受け付け、保存の後に変えた項目は残す |
| 保存しました（`saved`） | 応答に、保存した項目の値が含まれる | 「保存しました」。サーバーが返した値（正規化した値）を表示する | 「保存しました」。サーバーが返した値を表示する（保存の後に変えた項目を除く） |
| 確定した失敗（`failed`） | `outcome: "failed"`、HTTP 400〜499（下の 3 つを除く） | 最後に確認できたサーバーの値へ戻し、「保存できなかったため、元の設定に戻しました。」 | 入力を残し、「保存できませんでした。入力した内容は残っています。もう一度保存してください。」 |
| バリデーションによる拒否（`invalid`） | `code: "invalid"` / `"validation"`、`fieldErrors`、HTTP 400、422 | 戻し、「この値は保存できなかったため、元の設定に戻しました。」 | 入力を残し、「入力した内容を保存できませんでした。…内容を確かめてください。」 |
| 権限不足（`forbidden`） | `code: "forbidden"`、HTTP 403 | 戻し、「変更する権限がないため、保存できませんでした。」。製品が権限を取り直す | 入力を残し、同じ文。製品が権限を取り直し、閲覧だけの表示に変わった後も、保存されていないことを示す |
| 競合（`conflict`） | `code: "conflict"`、HTTP 409、412（版の不一致） | 戻さず、「ほかの場所で変更されていたため、保存しませんでした。…」と「保存されたかを確認」 | 入力を残し、同じ趣旨の文と「保存されたかを確認」 |
| 結果が不明（`unknown`、`reason: "no-response"`） | `outcome: "unknown"`、`TimeoutError`、HTTP 500 以上、分類できない例外（通信の例外を含む） | 戻さず、「保存できたかを確認できませんでした。確認するまで、この設定は変更できません。」と「保存されたかを確認」 | 入力を残し、「保存できたかを確認できませんでした。確認するまで、もう一度保存できません。」と「保存されたかを確認」 |
| 待機の中止（`unknown`、`reason: "aborted"`） | `AbortError`（スコープが同じ間に、クライアントが応答を待つのを中止した） | 戻さず、「応答を待つのを中止しました。保存されたかは確認が必要です。…」と「保存されたかを確認」 | 同じ |
| 応答に値がない（`unknown`、`reason: "missing"`） | 応答に保存した項目の値が含まれない（`undefined` を含む） | 戻さず、「保存の応答にこの設定の値が含まれていなかったため、…」と「保存されたかを確認」 | 同じ |
| 戻す先が未確認の失敗（`unknown`、`reason: "unconfirmed"`、`cause`） | 即時保存の確定した失敗、バリデーションによる拒否、権限不足のうち、同じ項目の前の要求の結果が不明か競合で、最後に確認できた値が未確認のもの | 戻さず、「保存できませんでした。前の保存の結果を確認できていないため、現在保存されている設定を確認してください。」と「保存されたかを確認」。`cause` に失敗の分類（`failed`、`invalid`、`forbidden`）を入れる（権限不足なら製品が権限を取り直す） | なし（フォームの保存は 1 つずつ送る） |
| 確認の結果 | `verify` で取得したサーバーの値と、利用者が選んだ値を比べる | 一致すれば「保存しました」。異なれば「保存されていませんでした。現在保存されている設定を表示しています。」 | 一致すれば「保存しました」。異なれば「保存されていませんでした。入力した内容は残っています。」 |
| 古い処理結果 | スコープ（アカウント、ワークスペース、権限）の変更の後に届いた結果 | 反映しない（`changeMany` は `aborted` を返す。結果を確かめていないという意味で、失敗ではない） | 反映しない（`submit` は `aborted` を返す。同じ） |
| アンマウントの後の結果 | 本当のアンマウント（と `<Activity mode="hidden">` の非表示）の前に指示した保存の結果が、その後に届いた | 表示に反映せず、`onSettled` を呼ばない。`changeMany` は実際の結果を返す。版の照合で待っていた変更も送る。`change` で指示した保存（版の照合で待っていて、アンマウントの後に送った変更を含む）の、アンマウントの後に届いた結果（競合、失敗を含む）は、製品が知る方法がない（`change` は受け付けたかを boolean で返し、アンマウントの後は `onSettled` を呼ばないため）。結果を製品が扱う必要がある場合は、`changeMany` を使う | 表示に反映せず、`onSettled` を呼ばない。`submit` は実際の結果を返す |

- 分類できない例外の既定は、結果の不明とする。確定した失敗は、サーバーが処理せずに応答したことが確かな場合（`outcome: "failed"`、HTTP 4xx）だけにする。通信のライブラリに合わせて、製品が `classify` を渡す。文は `messages` か `describe`（サーバーの検証の文など）で製品が決める。
- `AbortError` が起きたことだけで、サーバーで保存されなかったと判断しない。要求がサーバーに届いた後に待機を中止した場合、サーバーでは処理されている場合がある。スコープが同じ間の中止は「待機の中止」（結果の不明）として示し、「保存されたかを確認」で確かめる。スコープの変更による中止は古い処理結果であり、表示しない。本当のアンマウントは、保存（`change`、`changeMany`、`submit`）の待機を中止しない（v0.1.2。確認の取得 `verify` は中止する）。アンマウントの後に届いた応答は表示せず、失敗としても示さない（`changeMany` と `submit` の Promise は実際の結果で解決する）。
- 状態は文字とアイコンで示す。Destructive の色は、処理されなかったことが確かな失敗（`failed`、`invalid`）だけに使う。権限不足、競合、結果の不明は warning にする。`SettingSaveStatus` は結果が不明な場合の理由を `data-reason` に示す。

- 連続した設定の変更では、同じ項目の最後の要求の応答だけを表示に反映する。古い要求の応答で新しい値を上書きしない（`useScopeGuard` のキーごとの番号）。古い要求の成功は、戻す先（最後に確認できたサーバーの値）にだけ反映する。
- アカウント、ワークスペース、権限（`scopeKey`）の変更と、アンマウントの後に届いた応答は反映しない。A → B → A と切り替えても、最初の A で始めた保存の結果（「保存しました」など）を、戻った A の画面に示さない。戻った A は、戻った時点でサーバーの値を取得して表示する（保存が先に終わっていれば保存された値、まだ終わっていなければ保存の前の値。後者は、取得し直すと最新の値になる）。
- 変更（保存、削除の予約、接続）の要求には `AbortSignal` を渡さない。保存の `signal` は、スコープの変更で中止される（v0.1.1 までは、画面の移動とアンマウントでも中止された。v0.1.2 から、本当のアンマウントでは中止しない）。中止しても実際のサーバーでは処理される場合があり、渡すと、変更が失われる場合と失われない場合が生じる。`signal` は取得（確認）にだけ渡す。
- 標準の設定へ戻している間に利用者が変えた項目は、戻す要求の応答で上書きしない（`changeMany`）。利用者が最後に選んだ値を保存し、「戻している間に変えた項目は、変えた値を保存しています。」と示す。
- 結果が不明な明示的な保存は、確認するまで「変更を取り消す」を受け付けない。サーバーに保存された可能性がある値を、戻ったものとして扱わない。
- 明示的な保存は、変更がない場合は送らない（`requireChanges`）。保存のボタンは無効にせず（フォーカスを失わせない）、押したときに「変更がないため、保存していません。」を示す。
- 1 回だけの操作（外部アカウントの接続と解除、パスワードの変更、削除の予約と取り消し、招待）でも、確定した失敗（「…できませんでした」）と結果の不明（「…できたかを確認できませんでした。」と「状態を確認」）を区別する。結果が不明な間は、同じ操作のボタンを置かない（重ねて実行させない）。「状態を確認」はサーバーの状態を取得し直して示す。
- 閲覧の権限と変更の権限を区別する。閲覧だけの利用者には、値と理由（「組織の設定を変更する権限がありません。変更が必要な場合は、管理者に依頼してください。」）を示し、保存のボタンを置かない。
- 重要な設定（組織の情報、セキュリティのポリシー）には、変更者、変更日時、変更の履歴を示してよい（例：「最終変更：佐藤 花子・2026-11-20 14:05」、ポリシーの「変更の履歴」）。

### 結果が不明な保存の確認

- 結果が不明な項目（即時保存）とフォーム（明示的な保存）は、確認するまで同じ保存を送らない。即時保存では、その項目の操作を `readOnly` にし（`canChange(key)` が false）、`change` は送らずに false を返す。明示的な保存では、`submit` が `blocked` を返し、保存のボタンを押すと「前の保存の結果を確認するまで、もう一度保存できません。「保存されたかを確認」で確かめてください。」を示す。
- 確認中（`verifying`）の変更も送らない。確認の結果が届く前に新しい要求を送ると、確認の結果と新しい要求のどちらがサーバーの状態かを判断できない。
- ほかの項目と、ほかの保存の単位は変更できる（結果が不明な項目だけを止める）。標準の設定へ戻す操作（`changeMany`）は、範囲に結果が不明な項目を含む場合は送らずに `blocked` を返す。
- 「保存されたかを確認」は取得（副作用のない要求）であり、保存を送り直さない。取得に失敗した場合は、結果が不明のままにする。
- 版の照合（下記）を使う場合は、`whileUnknown` の既定を `"allow"` にする。サーバーが版の不一致を拒否するため、結果が不明な要求がサーバーで処理されていても、新しい要求が古い版で上書きすることはない（競合として示す）。版の照合を使わない製品は、`"block"`（既定）を変えない。
- 競合の項目は、版の照合の有無にかかわらず、確認するまで送らない（古い版で送り直しても、また競合になるため）。
- 結果が不明か競合になった項目は、最後に確認できたサーバーの値（`saved` と、版の照合の確認できた値と版）を「未確認」として扱う。最新の要求ではない要求（連続した変更の前の要求）の結果が不明な場合も同じ。未確認は、その項目の保存の成功、`verify`、`replace` で解除する（版の照合を使わない場合、最新の要求ではない要求の成功では解除しない。サーバーでの適用の順序がわからないため）。未確認の間は次のようにする。
  - 版の照合：待っていた変更と、結果が不明な間の変更（`whileUnknown: "allow"`）を、確認できた値と等しくても送る（「確認できた値と同じなので送らない」とはしない）。サーバーでは結果が不明な要求の値が保存されている場合がある。最後に確認できた版を `ifMatch` に渡すため、結果が不明な要求がサーバーで処理されていれば、サーバーが競合として拒否する。
  - 確定した失敗、バリデーションによる拒否、権限不足：未確認の値へ戻して「元の設定に戻しました」と示さない。表示を戻さず、`reason: "unconfirmed"` の結果の不明として示し、「保存されたかを確認」で確かめる。

### サーバーでの保存の順序（製品の API の契約）

`useInstantSettings` は、同じ項目の最後の要求の応答だけを表示に反映する。これは表示の規則であり、サーバーで最後の要求の値が保存されていることを保証しない。最新の応答だけを表示しても、サーバーで古い要求が後から処理されれば、サーバーには古い値が残る。プレビューの模擬のサーバーの「処理した順に適用する（順序の保証なし）」で、ON → OFF → ON の 2 回目（OFF）が最後に処理されると、画面は ON と「保存しました」を示し、サーバーには OFF が残ることを検品で確かめている（取得し直すと OFF を示す）。

製品の API は、次のどれかを保証する（製品の責務）。

| 方式 | 内容 | この部品との接続 |
| --- | --- | --- |
| 受け付けた順の適用 | サーバーが同じ項目の要求に番号を付け、後から処理した古い要求を適用しない（応答には現在の値を返す） | 追加の設定はいらない。模擬のサーバーの既定（`ordered`） |
| 直列化 | クライアントが同じ項目の要求を 1 つずつ送る | 版の照合（`versions`）を渡すと、この部品が項目ごとに直列にする |
| 版の番号と競合の検出 | 応答に版を返し、要求に `If-Match`（最後に確認した版）を付け、一致しなければ拒否する（409、412） | `versions` に取得した版を渡し、`save` で `context.ifMatch` を送り、`withVersion(値, 版)` を返す。拒否は `conflict` |
| 再取得 | 保存の後、またはスコープの変更の後に、サーバーの値を取得し直す | `replace(values, versions)`、または画面を作り直す |

版の照合（`versions` を渡した場合）の動作：

- 同じ項目の要求は 1 つずつ送る。前の要求の結果を待つ間の変更は、最後のものだけを残し、前の要求の結果の後に、新しい版で送る。待っていた値が、サーバーで確認できた値と同じなら送らない（ON → OFF → ON で、最初の ON が保存された場合は、要求は 1 回）。ただし、前の要求の結果が不明か競合の場合は、確認できた値が未確認のため、等しくても送る（OFF（確認済み）→ ON（結果の不明。サーバーでは ON が保存されている）→ OFF では、OFF を版 0 で送り、サーバーの版 1 と一致しないため競合として示す。送らずに「保存しました」と示さない）。
- `replace` に渡す値は、製品が「取得を始めた後に送った保存の結果より新しい値」であることを保証する（版の照合を使う、または保存の後に取得し直す）。取得を続けて行う場合は、最後に始めた取得の応答だけを渡す（プレビューの「サーバーの設定を取得し直す」は `useScopeGuard` で照合する）。hook は、渡された値が古いかを判断しない。
- `replace(values, versions)` の後に届いた、`replace` の前に送った要求の応答は、表示と、確認できた値と版を変えない（項目ごとの `replace` の回数を、要求を送った時点の回数と比べる）。古い成功（値 Y、版 3）が `replace`（値 X、版 5）を上書きすると、次の変更が版 3 で送られて不要な競合になるか、利用者が Y を選んだときに送らずに「保存しました」と示すため。
- `changeMany` は、範囲の項目の前の要求の結果を待ってから送る。待つ間に利用者が変えた項目は、送る値から除く。
- `useSettingsForm` は `version` を渡すと、`context.ifMatch` に最後に確認した版を渡し、応答と確認の結果の版で更新する（フォームの保存は、もともと 1 つずつ送る）。

### 複数の項目の保存（`changeMany`）

- 1 つの要求で複数の項目を保存する（標準の設定へ戻す）。項目ごとに要求の番号を進め、`change` と同じ規則で項目ごとに反映する。保存中に利用者が同じ項目を変えた場合（`change` との重なり）は、その項目にこの要求の結果を反映しない。
- 一括の保存（すべて成功か、すべて失敗）：`request` は保存した項目の値を返すか、例外を投げる。例外は、すべての項目の同じ結果として扱う。
- 部分的な成功：`request` は `partialSaveResult(saved, errors)` を返す。`saved` の項目は保存された、`errors` の項目は失敗した（`classify` で項目ごとに分類する）。どちらにもない項目は、結果が不明（`reason: "missing"`）にする。
- 結果（`SettleOutcome`）：`saved`、`superseded`（保存中に変えた項目があり、その項目には反映しない）、`partial`（項目によって結果が異なる。`statusOf(key)` で項目ごとに示す）、`failed`、`invalid`、`forbidden`、`conflict`、`unknown`（すべての項目が同じ結果）、`blocked`（結果が不明か競合の項目を含むため送らない）、`aborted`（スコープの変更による古い処理結果、または前のスコープの描画の関数からの呼び出し。結果を確かめていない。失敗ではない）。
- 製品の API が一括の保存（トランザクション）か部分的な成功かは、製品が決めて資料に書く。部分的な成功の API で、項目ごとの結果を返さない場合は、応答に含まれない項目を成功と判断しない。

### 依存関係と継承

- 親の設定を無効にしても、子の設定の値を保持する（「通知を止める時間帯」をオフにしても、開始と終了の時刻を残す）。子の値が使われていないことを示し、実際の動作（「現在の動作：通知を止めていません。」）を別に示す（`resolveDependent`）。
- 組織のポリシー、組織の標準、製品の標準、個人の上書きの関係を示す（`resolveSetting`）。上書きしていない場合は「組織（本社営業部）の標準の言語を使っています。」、上書きした場合は「あなたが選んだ言語を使っています。組織の標準は日本語です。」。上書きを外す選択肢（「組織の標準（日本語）」）を置く。
- 組織の必須のポリシーを、個人の設定で無効にできるようにしない。操作を無効にし、理由と、保持している個人の値（「あなたの設定（オフ）は保持しており、ポリシーが変わると使われます。」）を示す。
- 変更できない理由は、ポリシー、契約プラン、権限、権限の未確定の順に判断する（`settingAccess`）。最新の権限を確認していない間（`unresolved`：取得中、取得の失敗、再確認中、再確認の失敗）は、前の権限で変更できる場合も変更させない（`restriction: "unresolved"`。Patterns Integration Review で追加。保護された値を表示するかは `resolveContentAccess` で決める）。契約プランで使えない設定は、権限とは別の理由として示す（「スタンダードプランでは使えません。ビジネスプランで使えます。」）。
- 個人の設定の保存値（`userValue`）、組織のポリシー（`orgPolicy`）、実際に適用される値（`value`）を区別する。ポリシーの変更の間に個人の設定の保存の結果が届いた場合、保存したのは個人の値であり、「保存しました」は実際に適用される値が変わったことを意味しない。実際に適用される値は、ポリシーを取得し直して `resolveSetting` で決める（プレビューでは、カテゴリを開き直すと、必須のポリシーで固定し、保持している個人の値を示す）。保存の応答に実際に適用される値を含めるかは、製品の API が決める。
- 権限を失った設定は変更できない。組織の設定のフォームは、権限を含む `scopeKey` で作り直し、保存のボタンを置かない。サーバーは処理の時点のロールで判断する。
- 標準の設定へ戻す操作は、範囲の外の項目を送らない（`planReset` の変わる項目だけを `changeMany` に渡す）。部分的な失敗の場合も、範囲の外の項目と、成功した項目以外の値を変えない。

### 通知の設定

通知の種類 × 受け取り方（`NotificationSettingsMatrix`、プレビューの `settings-notifications.tsx`）は、保存に `useInstantSettings` を使う（項目ごとの最新の要求だけの反映、スコープの境界、確定した失敗の戻し、結果が不明な項目の確認と、確認するまで送らない規則を、Settings と共通にする）。

| 区別するもの | 持つ場所 | 示し方 |
| --- | --- | --- |
| 必須の通知 | 組織のポリシー（`mandatoryNotifications`） | オンで固定し、無効にできない理由を操作の説明にする |
| 組織のポリシーで使えないチャネル | 組織のポリシー（`notificationPolicies`） | オフで固定し、理由を示す。個人の設定（オン）は保存されたまま残す |
| 個人の設定 | アカウント（サーバー） | Switch の値。即時保存 |
| 端末（OS、ブラウザ）の許可 | 端末 | 製品の設定とは別に示す。許可がなくても個人の設定は変えない。「プッシュ通知をオンにしている 1 種類の通知は、許可されるまでこのブラウザには届きません（設定はオンのまま保存されています）。」 |

- 4 つの層は `resolveDeliveryChannel`（`setting-resolve.ts`）で求める。必須の通知は組織のポリシーより優先する。`delivers` は、製品が配信を試み、かつ端末の許可があること（配信の可否）である。
- 配信されたことと、既読になったことを混同しない。メールやプッシュ通知で届いても、通知は既読にならない（既読は Notifications の通知の状態が持つ）。設定の画面に「メールやプッシュ通知で届いても、通知は既読になりません。既読になるのは、アプリ内で通知を開いたときです。」を示す。
- 保存の状態の文と確認の方法は、個人の設定と同じにする（SET-6）。文は `useInstantSettings` の文（`statusOf(key).message`）の前に項目の名前を付ける（「新しい機能のお知らせ：アプリ内の設定は、保存できなかったため、元の設定に戻しました。」）。結果が不明な項目と競合の項目は、自動では取得し直さず、項目の下の「保存されたかを確認」（`aria-label`「{項目}が保存されたかを確認」）で利用者がサーバーの値を取得する（`verify(key)`。保存は送り直さない）。確認するまで、その項目は変更できない（`canChange`）。権限不足（`forbidden`、`cause: "forbidden"` の結果の不明を含む）は、確定した失敗の文ではなく権限の文（warning）で示し、`onPermissionDenied` で製品が最新の権限を取り直す（統合の検証画面は `access.reload`）。
- タイムゾーンの正本は個人の設定（表示の設定の `timezone`）だけにする（SET-4）。通知を控える時間の判定と表示は、そのタイムゾーンを使う。プレビューでは、通知の模擬のサーバー（`notifications-server.ts`）が通知の設定を返すときに、Settings の模擬のサーバーの `display.timezone` を読む（通知の設定に複製を持たない）。以前は、通知の設定が別に `Asia/Tokyo` を持ち、個人の設定でアメリカ（ロサンゼルス）に変えても、通知を控える時間は `Asia/Tokyo` で示していた。
- 統合の検証画面では、Settings の「通知を止める時間帯」（`settings-server.ts` の表示の設定）と、通知の設定の「通知を控える時間」（`notifications-server.ts`）が、同じ意味の設定を別の保存先に持っていた。`SettingsArea` に `notifications` を渡した場合は、Settings の「通知を止める時間帯」を置かず、通知の設定の方だけを示す（「統合時に確認する事項」）。

### 設定の検索

- 設定の項目が多く、検索に価値がある場合だけ置く。Command（Components）を再利用する。
- 設定の名前、カテゴリの名前、検索用の別名（「ダークモード」「MFA」「2段階認証」）で見つかる。
- 選ぶと、カテゴリへ移動し、設定の操作にフォーカスを移して画面の中央へスクロールする。項目が取得の後に表示される場合は、表示されるまで待つ（3 秒まで）。動きを減らす設定では、スクロールに動きを付けない。
- 権限のない機密の設定（セキュリティのポリシー、ワークスペースの削除）は、検索の結果に含めない（`visible: false`）。
- 候補を選んで閉じた場合はフォーカスを検索のボタンに戻さない。Escape で閉じた場合は戻す。

### 初期値とリセット

- 初期状態から合理的で使いやすい設定にする（表示言語は組織の標準に従い、通知を止める時間帯はオフ）。
- 標準の設定へ戻す操作は、対象の範囲を名前で示す（「表示の設定を標準に戻す」：テーマ、表示言語、タイムゾーン）。範囲の外の設定（プロフィール、通知、セキュリティ）を変えない（`planReset`）。変わる項目だけを送る。
- 影響の大きい初期化（組織のセキュリティのポリシー）は、変わる項目（「多要素認証を必須にする：オン → オフ」）を Alert Dialog で示して確かめる。
- すでに標準の設定である場合は、ボタンを無効にし、その理由（「テーマ、表示言語、タイムゾーンは標準の設定です。」）を示す。

### 取り消せない操作（Danger Zone）

- アカウントの削除、ワークスペースの削除、重大な権限の変更を、通常の設定から分ける（`Section divider` の細い線と見出し）。
- 「Danger Zone」ではなく、内容がわかる見出し（「アカウントの削除」「ワークスペースの削除」）にする。
- 大きな赤い枠や過剰な警告の色を使わない。破壊的な操作のボタンだけに Destructive を使う。
- 確定の前に、Alert Dialog で対象の名前の入力（「本社営業部」）や再認証（パスワード）を求める。取り消せる期間がある場合は、予約の後に日付と「削除を取り消す」を示す。

### モバイル

- 複数のカテゴリの設定は、カテゴリの一覧から個別のページへ移動する（`SettingsLayout view`）。デスクトップの Sidebar を縮めて内容の横に残さない。
- 一覧の項目は 48px 以上の行で、名前と含まれる設定の例を示す。個別のページの上に「設定」（一覧へ戻るリンク）を置く。
- 設定の名前と操作が横に収まらない場合は、操作を名前の下へ移す（`SettingRow` の Container Query、28rem）。Switch は横に並べたままにする（`layout="inline"`）。
- 戻る操作、保存の状態、変更できない理由を、狭い画面でも省略しない。保存の状態の短い文は、名前の行の半分の幅に収まらない場合だけ末尾を省略する（全文は読み上げの領域で伝える）。
- 切り替えは画面の幅ではなく、置かれた領域の幅（48rem、Container Query）で判断する。

## アンチパターン

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| すべての設定を 1 つの長い画面に集める | 目的の設定を探せない | 適用範囲とカテゴリで分け、機能の設定は機能の近くに置く |
| 個人の設定と組織の設定を、区別なく並べる | 自分だけに適用されるのか、全員に適用されるのかがわからない | グループと見出しに対象と範囲を示す |
| 同じ名前の入口が異なる設定に移動する | どこから入ったかを覚える必要がある | 入口の名前を到達する先に合わせる |
| 設定の項目ごとに Card で囲む | すべてが同じ重みに見え、まとまりがわからない | 見出しと余白でまとめる |
| Switch だから即時保存にする | 一緒に確定すべき項目が、途中の状態で保存される | 依存し合う項目は、明示的な保存のフォームと Checkbox |
| 保存ボタンのあるフォームに Switch を置く | 押した時点で保存されたように見える | Checkbox |
| 1 つの「保存しました」でページ全体を示す | どの設定が保存されたかがわからない | 保存の単位ごとに状態を示す |
| ある単位の保存で、ほかの未保存の変更を消す | 入力した内容が失われる | 単位ごとに状態を持つ |
| 即時保存に失敗しても、表示を変えた値のままにする | 実際の設定と表示が食い違う | サーバーの値へ戻し、文字で知らせる |
| 結果が不明な保存を、元に戻して「失敗」と示す | サーバーでは保存されている場合がある | 戻さず、確認する |
| 明示的な保存の失敗で入力を消す | もう一度入力させる | 入力を残す |
| 古い要求の応答で、新しい値を上書きする | 最後に選んだ値と表示が食い違う | キーごとに最新の要求だけを反映する |
| 組織の必須のポリシーを、個人の設定で無効にできる | 組織の安全性の前提が崩れる | 操作を無効にし、理由を示す |
| 親を無効にしたら、子の値を消す | 有効に戻したときに設定し直す必要がある | 値を保持し、使われていないことを示す |
| 理由を示さずに操作を無効にする | 何をすれば変えられるのかわからない | ポリシー、プラン、権限の理由を示す |
| 権限のない機密の設定を、検索の結果に出す | 存在と名前が伝わる。選んだ後に失敗する | 候補に含めない |
| 「すべての設定を初期化」だけを置く | 無関係な設定まで変わる | 範囲を名前で示し、範囲の中だけを戻す |
| 「Danger Zone」と赤い太い枠 | 内容がわからない。画面全体が警告に見える | 内容の見出しと、Destructive のボタン |
| 狭い画面で Sidebar を縮めて残す | 内容の幅が足りず、名前が切れる | 一覧と個別のページに分ける |

## 状態管理

| 値 | 持つもの | 内容 |
| --- | --- | --- |
| `values` | `useInstantSettings`、`useSettingsForm` | 表示する値。即時保存の保存中は利用者が選んだ値、明示的な保存は入力中の値 |
| `saved` | 同上 | 最後に確認できたサーバーの値。即時保存の確定した失敗で戻す先、明示的な保存の未保存の判定 |
| `status` / `statusOf(key)` | 同上 | `idle`、`saving`、`verifying`、`saved`、`failed`、`invalid`、`forbidden`、`conflict`、`unknown`（`reason`：`no-response`、`aborted`、`missing`、`unconfirmed`。`unconfirmed` の場合は `cause` に失敗の分類） |
| `canChange(key)` | `useInstantSettings` | 項目を変更できるか。結果が不明（`whileUnknown: "block"` の場合）、確認中、競合の間は false。操作の `readOnly` に使う |
| `canSubmit`、`submitBlockedReason` | `useSettingsForm` | 保存を送れるか。`saving`、`unresolved`（結果が不明か競合）、`unchanged`（`requireChanges` で変更がない） |
| `versions` / `version` | 両方（省略可能） | 取得した時点の版。渡すと版の照合を使う（`context.ifMatch`、`withVersion`） |
| `dirty`、`dirtyKeys` | `useSettingsForm` | 未保存の変更の有無と項目。画面の移動の前の確認に使う |
| `scopeKey` | 両方 | アカウント、ワークスペース、権限。変わったら、保存中の応答を反映せず、`values` から始め直す（同じ描画から前のスコープの値を返さない） |
| `change(key, value)` | `useInstantSettings` | 項目を保存する。同じ項目の前の要求は最新ではなくなる。送らなかった場合（結果が不明、競合、前のスコープの描画の関数からの呼び出し）は false を返す |
| `verify(key)` / `verify()` | 両方 | 結果が不明な保存のあとに、サーバーの値を取得して確かめる |
| `changeMany(values, request)` | `useInstantSettings` | 複数の項目を 1 つの要求で保存する（標準の設定へ戻す）。「複数の項目の保存」を参照 |
| `replace(values, versions?)` | `useInstantSettings` | 別の経路（再取得など）で確定したサーバーの値を反映し、true を返す。その項目の保存中の要求の応答は、後から届いても、表示と確認できた値と版を変えない。待っている変更も送らない。前のスコープの描画の関数から呼んだ場合は何もせずに false を返す |
| `submit(values?)` | `useSettingsForm` | 保存する（値を渡すと、その値を保存する）。結果（`SubmitOutcome`）の Promise を返す：`saved`、`failed`、`invalid`、`forbidden`、`conflict`、`unknown`、`superseded`、`aborted`、`busy`、`blocked`、`unchanged` |
| `discard()`、`canDiscard` | `useSettingsForm` | 入力の破棄。保存中、確認中、結果が不明か競合の間は破棄しない（`canDiscard` が false） |

競合と境界（[System & Account](system-and-account.md) の共通の規則と、`useScopeGuard`）：

- 古い要求の応答は表示に反映しない（項目のキーごとの番号）。結果の反映の前に `isLatest` で確かめ、最後の照合の後に `release` でキーの記録を消す（長時間の利用で記録が増え続けない。`replace` は番号を進めた直後に消す）。
- 古い操作の開始（古い closure）と古い応答を区別する。`useScopeGuard` が返す値はスコープの commit に結び付き、前のスコープの描画で返した関数（取得の後に呼ぶ closure、購読や ref に保持した関数、A → B → A の最初の A の関数）から `begin` すると無効な Ticket になる。この hook は、`change`、`changeMany`、`verify`、`replace`、`submit`、`verify()`（フォーム）で、開始した Ticket（`replace` は `capture`）が現在のスコープのものかを `isCurrent` で確かめ、無効なら状態を変えずに戻る（`false`、`"aborted"`）。フォームの `setValue` と `discard` も、前のスコープの描画の関数からは状態を変えない。現在のスコープの状態を「保存中」「確認中」のまま残さない。
- 描画の中で ref と状態を書き換えない。最新の関数と設定（`save`、`onSettled` など）、commit された状態、待っていた変更を送る関数の ref は、commit（layout effect）で更新する。保存中の要求（フォームの二重の保存の防止）は、描画の中で消さず、Ticket のスコープ（`isSameScope`）で照合する。状態はスコープ（`useScopeGuard` の値）と組にして持ち、スコープが異なる状態は使わない（描画の中で `setState` して初期化しない）。新しいスコープの描画が commit されない場合（suspend した transition など）に、表示中の前のスコープの、二重の保存の防止、`onSettled`、待っていた変更の送信、保存の状態が、破棄された描画の値に置き換わらないため。
- スコープの変更とアンマウントで世代を進め、前の世代の応答を反映しない。`AbortSignal` はクライアントの待機の中止であり、サーバーでの処理の取り消しを保証しない（プレビューの検品では、中止に従わない模擬の保存がサーバーで処理されることを確かめている）。
- Suspense の非表示と StrictMode の effect の再実行（開発の build）は、アンマウントとして扱わない（世代を進めず、待機を中止しない）。Suspense が隠している間に届いた応答は、再表示の commit の後に反映し、`onSettled`、`onVerified` を呼んでから、`changeMany` と `submit` の Promise を解決する。本当のアンマウントは、保存の待機を中止しない（確認の取得は中止する）。アンマウントの後に届いた応答と、隠している間に届いて保持した応答は、表示に反映せず、callback を呼ばない（`changeMany` と `submit` の Promise は実際の結果で解決する）。版の照合（`versions`）で前の要求の応答を待っている変更（同じ項目の 2 件目以降の `change`、`changeMany`）は、アンマウントの前に指示された保存であり、アンマウントの後も同じ列で送る（前の要求の応答で確認できた版を `ifMatch` に使う。版の不一致は競合として上書きしない）。`<Activity mode="hidden">` はアンマウントと同じに扱い、再表示の時に保存中と確認中だった項目とフォームは、`reason` が `aborted` の結果が不明にする（`messages.aborted`。保存中のまま残さない）。保存の方式ごとの扱いは [create-and-edit.md](create-and-edit.md) の「表示、StrictMode の再実行、アンマウントでの保存の扱い」、`useScopeGuard` は [system-and-account.md](system-and-account.md) の「共通の状態管理と安全性」。検品：`system-account-settings-harness.spec.ts` の「StrictMode re-run, Suspense hide, <Activity> and unmount」。
- 組織の設定の画面は、権限を含むキーで取得し直し、古い権限で取得した内容と操作を表示しない。権限が変わった時点で保存のボタンを消す。サーバーは処理の時点のロールで判断する（製品の責務）。
- Data Browsing の `useBrowseData`（取得）と競合させない。設定の取得は `useBrowseData`（`keepPreviousData: false`、`scopeKey`）、保存はこの hook が担う。

## アクセシビリティ

| 用途 | 指定 |
| --- | --- |
| 保存の状態 | `SettingSaveStatus` の中の `role="status"`（`sr-only`）に全文を入れる。常に置き、中身だけを変える（表示と同時に挿入しない）。見える短い文とアイコンは `aria-hidden` |
| 保存されたかを確認 | アイコンだけのボタン。アクセシブルな名前と Tooltip は `verifyLabel`（既定は「保存されたかを確認」）。押せる範囲は 32px |
| 状態の表し方 | 文字とアイコン。権限不足と結果の不明は `text-warning`、確定した失敗だけ `text-destructive` |
| 設定の名前と説明 | `SettingRow` は Field で名前と操作を関連付け、補足・出所・理由を `aria-describedby` にする |
| 変更できない設定 | 操作を `disabled` にし、理由を説明として読み上げる |
| カテゴリの一覧 | `nav`（「設定のカテゴリ」）、グループの名前を `aria-labelledby`、現在のカテゴリに `aria-current="page"` |
| 移動の後のフォーカス | 狭い領域で個別のページへ移動したら、カテゴリの見出し（`tabIndex=-1`）へ。一覧へ戻ったら、開いていたカテゴリのリンクへ。広い領域では、押したリンクにフォーカスを残す。検索の結果では、設定の操作へ |
| 取り消せない操作 | Alert Dialog。初期フォーカスは「キャンセル」 |
| 動き | 保存中のアイコンの回転は `motion-safe:`。検索の結果へのスクロールは、動きを減らす設定で `behavior: "auto"` |

- 状態の変化でフォーカスを奪わない。
- 押せる範囲は 40px 以上（狭い領域の一覧の行と戻るリンクは 48px）。

## セキュリティ上の注意

- 画面の権限による表示の制御は、認可ではない。保存の API は、サーバーが処理の時点の権限で判断する（プレビューの模擬のサーバーは、サーバーで保持するロールで拒否する）。
- 権限のない機密の設定（セキュリティのポリシー、ワークスペースの削除）は、表示も検索の候補もしない。
- 権限が変わった直後に、古い権限で操作できないようにする（スコープのキーに権限を含め、保存のボタンを消す）。拒否された場合は、権限を取り直す。
- 取り消せない操作は、対象の名前の入力や再認証で確かめる。入力されたパスワードは、メモリの外（LocalStorage、URL、ログ、要求の記録）に残さない。閉じたら消す。
- 組織のポリシーは、個人の設定の画面で無効にできないだけでなく、サーバーでも強制する（製品の責務）。

## 製品側の責務

- 設定の取得と保存の API、エラーの分類（`classify`。既定の規則は「保存の結果」の表）。分類できない例外の既定（結果の不明）を、確定した失敗に変えない。
- サーバーでの同じ項目の要求の順序の保証（受け付けた順の適用、直列化、版の番号と `If-Match`、競合の検出、再取得のどれか）。「サーバーでの保存の順序」を参照。プレビューの模擬のサーバーの既定は、受け付けた順に適用し、後から処理した古い要求を適用しない。
- 一括の保存（`changeMany`）が、すべて成功かすべて失敗か、部分的な成功か。部分的な成功の場合は、項目ごとの結果を返す。
- 保存の応答に、保存した項目の値（正規化した値）を含める。含めない場合、この部品は成功と判断しない。
- 結果が不明な保存の照会（`verify`）。照会にも現在の認可が必要である（認可を失った後に照会しない）。
- 権限の取り直し（`onSettled` で権限不足を受け取る）、ロールとポリシーの実際の判断、変更の履歴（監査ログ）の記録。
- ルーティング（カテゴリの URL、戻る操作）、移動の前の未保存の変更の確認の接続。
- この端末だけの設定の保存先（LocalStorage など。Registry は依存しない）。
- 通知の種類ごとの受け取り方の設定（Notifications）、パスワードの変更と再認証の手順（Authentication）。

## 実装例

```tsx
// 即時保存：項目ごとに保存し、最新の要求だけを反映する
const s = useInstantSettings({
  values: personal.display, // 取得した値
  scopeKey: userId,
  // 変更の要求には、画面の移動やアンマウントで中止される signal を渡さない（signal は取得にだけ渡す）
  save: (key, value) => api.saveDisplay(userId, key, value),
  verify: (key, { signal }) => api.getPersonal(userId, { signal }).then((p) => p.display[key]),
  // 権限不足は、戻す先が未確認のため結果の不明として示す場合（cause）も受け取る
  onSettled: (_key, status) =>
    (status.state === "forbidden" || (status.state === "unknown" && status.cause === "forbidden")) && refreshPermissions(),
})
const language = resolveSetting({ productDefault: "ja", orgDefault: org.defaultLanguage, userValue: s.values.language ?? undefined })

<SettingRow
  label="表示言語"
  description={language.source === "user" ? "あなたが選んだ言語を使っています。" : "組織の標準の言語を使っています。"}
  status={<SettingSaveStatus status={s.statusOf("language")} onVerify={() => s.verify("language")} />}
>
  <Select value={s.values.language ?? "inherit"} onValueChange={(v) => s.change("language", v === "inherit" ? null : v)}>…</Select>
</SettingRow>
```

```tsx
// 即時保存と版の照合（製品の API が版と If-Match を持つ場合）：項目ごとに直列にし、版の不一致は conflict になる
const s = useInstantSettings({
  values: personal.display,
  versions: personal.displayVersions, // 取得した時点の版
  scopeKey: userId,
  save: (key, value, { ifMatch }) => api.saveDisplay(userId, key, value, { ifMatch }).then((r) => withVersion(r.value, r.version)),
  verify: (key, { signal }) => api.getPersonal(userId, { signal }).then((p) => withVersion(p.display[key], p.displayVersions[key])),
})

// 部分的な成功を返す一括の保存
s.changeMany(changed, (values, { ifMatch }) =>
  api.saveDisplayBatch(userId, values, { ifMatch }).then((r) => partialSaveResult(r.saved, r.errors))
)

// 取得し直した値と版を反映する。保存中の要求の応答が後から届いても、この値と版を上書きしない。
// 取得の後に呼ぶ replace は取得を始めた描画の関数であり、スコープが変わっていれば何もせずに false を返す
api.getPersonal(userId).then((p) => s.replace(pick(p.display, keys), pick(p.displayVersions, keys)))
```

```tsx
// 明示的な保存：フォームごとに状態を持つ。失敗しても入力を残す
const form = useSettingsForm({
  values: org.info,
  scopeKey: `${workspaceId}:${userId}:${permissions.join(",")}`,
  save: (values, { signal }) => api.saveOrgInfo(workspaceId, values, { signal }),
  verify: ({ signal }) => api.getOrg(workspaceId, { signal }).then((o) => o.info),
  requireChanges: true, // 変更がない場合は送らない
})
<form onSubmit={(e) => { e.preventDefault(); void form.submit() }}>
  …
  <Button type="submit" loading={form.saving}>組織の情報を保存</Button>
  <SettingSaveStatus status={form.status} dirty={form.dirty} onVerify={form.verify} />
</form>
```

```tsx
// カテゴリの一覧と内容。狭い領域では一覧と個別のページを分ける
<SettingsLayout
  view={category ? "detail" : "list"}
  nav={<SettingsNav groups={groups} currentId={category ?? groups[0].items[0].id} onNavigate={(id) => navigate(id)} />}
>
  <SettingsBackLink href="/settings" onNavigate={() => navigate(null)}>設定</SettingsBackLink>
  …
</SettingsLayout>
```

プレビュー：`#/settings`（設定の画面：アカウント、ワークスペース、保存の結果、応答の時間、`AbortSignal` を無視する応答、ロールの変更、領域の幅）。統合の検証画面では、`settings-screens.tsx` の `SettingsArea`（または `SettingsPageScreen`）に、対象（`scope`）、模擬のサーバー（`settingsApi`）、カテゴリと移動の関数、権限の取り直し（`onPermissionDenied`）、通知の設定（`notifications`）を渡す。

統合の検証画面は、`SettingsArea` に権限の取得の状態（`access`）も渡す。`access` を渡した場合、組織の設定の取得（`settings-parts.tsx` の `useOrgData`。個人の設定の「表示と言語」の組織の標準の言語と、「ログインとセキュリティ」の組織のポリシー）は、現在のスコープの確定した権限（`access.grants`）があるまで取得しない（`enabled: false`）。権限の取得中は読み込み中（`set-display-loading`、`set-security-loading`）を示す。最初の権限の取得の失敗では、カテゴリごとに、組織の設定の取得の失敗と同じ扱いにする。「ログインとセキュリティ」は「権限を確認できませんでした」と「再試行」を示す（再試行で権限を取得し直す。組織の設定の取得の失敗でも、組織のポリシーに依存する操作を示さず、失敗と再試行を示す）。「表示と言語」は、組織の設定を取得せず、製品の標準値（「製品の標準の言語を使っています。」）でフォームを示し、個人の表示の設定（テーマ、表示言語、タイムゾーン）の変更を止めない（組織の設定の取得の失敗と同じ。`settings-personal.tsx` の `DisplaySettingsSection`）。個人の表示の設定はアカウントに保存し（`getPersonal`、`saveDisplay` は `userId` だけを使い、サーバーはワークスペースの権限を照合しない）、ワークスペースの権限で変更の可否が変わらないためである。この画面には権限の再試行を置かない。ほかの場所（通知センターの「再試行」など）で権限を確認できたら、フォームを作り直さずに組織の設定を 1 回取得し、組織の標準を示す（作り直すと、最初に取得した時点の個人の設定の値で表示し直すため）。組織の設定を取得したら、そのワークスペースを権限の取得に失敗したワークスペースとして扱わない（`settings-personal.tsx` の `failedScope` を解除する）。その後に同じワークスペースで組織の設定を取得し直す場合（ロールの変更の後など）は、権限の取得に失敗していない場合と同じく、取得するまで読み込み中（`set-display-loading`）を示し、製品の標準値でフォームを示さない。同じスコープの再確認中と再確認の失敗は、前の確定した権限で取得を続ける。以前は、ログインとワークスペースの切り替えの直後に、確認の前の空の権限のキーで組織の設定を取得し、その応答で新しいワークスペースのポリシーを表示し、確認の後にキーが変わってもう一度取得していた。`access` を渡さない場合（`#/settings`）は、`scope.permissions` を確認済みの権限として扱うため、動作は変わらない。検品は `system-account-app.spec.ts` の「switching workspaces: personal settings neither request nor show the organization settings of the new workspace until its permissions are confirmed」、「switching workspaces: when the permissions of the new workspace cannot be confirmed, personal settings do not request the organization settings and the retry checks the permissions again」（ログインとセキュリティ）、「switching workspaces: when the permissions of the new workspace cannot be confirmed, display settings stay usable with the product default and show the organization default after the retry」（表示と言語）、「switching workspaces: once the retry confirms the permissions and the organization settings arrive, display settings no longer treat the workspace as failed」（表示と言語。失敗の扱いの解除）。

## 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| 即時保存の保存中の操作 | Switch と Select を保存中も無効にしない。連続した変更を受け付け、最後の要求の応答だけを反映する | 指示書 4.12「連続した設定変更に対して、古い応答が最新の設定値を上書きしないようにする」。無効にすると、キーボードのフォーカスを失う場合がある。[switch.md](../components/switch.md) の「保存中は disabled にして、二重の切り替えを防ぐ」と異なる（「統合時に確認する事項」） |
| 古い要求の成功 | 表示は変えず、戻す先（`saved`）だけを更新する。最新の要求が確定した失敗で戻した後に届いた場合は、表示も更新する | 最新の要求が失敗したとき、サーバーには古い要求の値がある。サーバーが要求を受け付けた順に適用することを前提にする（製品の責務） |
| 確認の結果 | 結果が不明な保存を「保存されたかを確認」で取得し直し、利用者が選んだ値と一致すれば「保存しました」、異なれば「保存されていませんでした」 | 取得し直さずに成功や失敗と判断しない |
| 権限不足のあとの表示 | 組織の設定の画面は、権限を取り直すと閲覧だけに変わる。その後も「あなたのロールが変更されたため…保存していない変更は反映されていません。」を示す | フォームを作り直すと保存の状態の文が消え、入力が保存されたかがわからなくなる |
| セキュリティのポリシーの表示 | 変更の権限がある利用者だけに示す。閲覧の権限（メンバー）では組織の情報だけを示す | 機密の設定の存在を、変更できない利用者に示さない（指示書 4.9 の検索の規則と同じ範囲にした） |
| 規制を強める変更の確認 | 多要素認証と SSO を必須にする保存の前に Alert Dialog で確かめる。緩める変更は確認しない | 全員のログインが変わる変更だけを確かめ、確認の回数を増やしすぎない |
| 表示の設定のリセット | 確認せずに実行し、変わる項目をボタンの下に先に示す | 個人の表示の設定は低リスクで、すぐに選び直せる。影響の大きい組織のポリシーのリセットだけを確かめる |
| リセットの間の変更 | 受け付ける。その項目には戻す要求の応答を反映せず、利用者の変更を保存する（`changeMany`） | 処理中の操作を止めると、キーボードのフォーカスを失い、即時保存の連続した変更の扱いと異なる。どちらの場合も最後の操作を正とする（指示書 4.12） |
| 変更の要求と AbortSignal | 保存、削除の予約、接続の要求には、画面の移動で中止される signal を渡さない。画面を移った後の応答は反映しない | 中止しても実際のサーバーでは処理される場合がある。Onboarding の方針（変更の処理には AbortSignal を渡さない）とそろえた |
| 結果が不明な保存と取り消し | 確認するまで「変更を取り消す」を無効にする | 取り消すと、保存されたかもしれない値を戻ったものとして示し、「保存されたかを確認」も消える |
| 2 段階認証を無効にする確認 | 確定のボタンを Primary にする | 取り消せる設定の変更であり、Destructive は取り消せない操作だけに使う（指示書 4.11） |
| 取り消せない操作の結果 | 予約にし、日付と「削除を取り消す」を示す（模擬） | 押したボタンで実際に状態が変わり、取り消せることを確かめられる |
| 狭い領域の一覧の時の内容 | `category` が null の間、広い領域では最初のカテゴリを示し、狭い領域では一覧だけを示す。`SettingsNav` の現在地は最初のカテゴリ | 描画の時点で画面の幅を読まない（SSR）。同じ HTML から CSS で切り替える |
| 移動の確定と内容の作り直し | 未保存の変更を破棄して移動したときは、カテゴリの内容を作り直す | 狭い領域で一覧に戻ったとき、隠れた内容に破棄した入力が残っていた（検品で見つけた） |
| 検索の Dialog | `CommandDialog` ではなく、`Dialog` と `Command` で組み立てた（見た目は同じ） | `CommandDialog` は `finalFocus` を受け取らず、候補を選んだ後に検索のボタンへフォーカスを戻す。移動先の項目にフォーカスを移せない |
| テーマの選択肢 | Radio Group と見本（視覚的な選択肢） | 指示書 4.4「見た目の選択：必要に応じて視覚的な選択肢」。[forms.md](../components/forms.md) は単一選択に Select を優先するが、見本で比べる方が早い |
| テーマの反映 | 保存だけを行い、表示は変えない | Design Tokens v0.1 にダークモードの値がない |
| 通知を止める時間帯 | 個人の設定の「通知」のカテゴリに、親と子の設定の例として置いた。`notifications` を渡す場合は置かない | 通知の設定の「通知を控える時間」と同じ意味の設定で、保存先が別だった |
| 分類できない例外の既定 | 結果の不明（以前は確定した失敗） | 指示書 6 章「通信例外を無条件に確定した失敗へ分類しない」。確定した失敗と示すと、保存された値を利用者が入力し直す、または戻ったと誤解する |
| AbortError | スコープが同じ間は「待機の中止」（結果の不明）。スコープの変更の後は表示しない | 指示書 6 章。中止は、サーバーでの処理の取り消しを保証しない |
| 結果が不明な項目の変更 | 確認するまで送らない（既定）。版の照合を使う場合は送る | 結果が不明な要求がサーバーで後から処理されると、新しい要求の値を古い値で上書きする場合がある。版の照合があれば、サーバーが拒否する |
| 結果の不明と競合の操作 | 操作を `readOnly` にする（`disabled` にしない） | フォーカスを失わせない。理由は保存の状態の文で示す |
| 変更なしの保存 | 明示的な保存のフォームで送らない（`requireChanges`） | Forms & Workflows の `requireChanges` と同じ規則 |
| 戻す先が未確認の失敗 | 前の要求の結果が不明か競合の項目の確定した失敗は、戻さずに結果の不明（`reason: "unconfirmed"`）として示す。分類は `cause` に残す | 戻す先（最後に確認できた値）が、サーバーの現在の値と一致するとは限らない。「元の設定に戻しました」と示すと、サーバーの値と異なる値を確定したものとして示す。別の状態を増やさず、確認の操作（「保存されたかを確認」）が既にある結果の不明にした |
| 版の照合の直列化 | `versions` を渡した場合だけ、項目ごとに直列にする | 版の照合で並行に送ると、利用者自身の連続した変更が競合になる。版の照合を使わない場合は、従来どおり並行に送り、最新の応答だけを反映する（互換） |
| 通知の設定の結果が不明 | 自動では取得し直さず、「保存されたかを確認」で取得する（Patterns Integration Review の 2 回目で変更。SET-6） | 変更の理由：11.3「通知設定も同じ方針に従う」。個人の設定は「保存されたかを確認」を待ち、通知の設定は自動で取得し直していたため、同じ「保存できたかを確認できませんでした」でも操作が異なっていた。影響：通知の設定で結果が不明な場合、利用者が「保存されたかを確認」を押すまで、その項目は変更できず、サーバーの値は表示されない（検品の `save failure restores the switch…` と `settings: failure and unknown results are announced…` の期待値を変えた）。代替案：個人の設定も自動で取得し直す（取得の失敗が続いた場合の表示と、利用者の操作と無関係に表示が変わる点を、Settings の確定した仕様で避けていたため採らない） |

## 統合時に確認する事項

| 事項 | 内容 |
| --- | --- |
| Form Layout（Forms & Workflows） | 未統合のため、明示的な保存のフォームは既存の `Field`、`FieldGroup` で組んだ。統合の後に Form Layout へ置き換える |
| Unsaved Changes（Forms & Workflows） | カテゴリの移動の前の確認と、招待の Dialog の破棄の確認は、プレビューの `DiscardAlert` で代替した。統合の後に `UnsavedChangesProvider`、`useUnsavedChanges`、`useNavigationGuard().confirmNavigation` へ置き換える。`SettingsArea` の `dirty`（保存の単位ごとの記録）と `go`／`commit` を、`useUnsavedChanges({ dirty, saving, label, canSave, revision, onSave, onDiscard })` の登録に変える。結果が不明なフォームも未保存として登録する（F&W の例：`form.isDirty \|\| form.status === "unknown"`）。即時保存の項目は登録しない。Patterns Integration Review で置き換えた：`SettingsArea` はカテゴリの移動に `useNavigationGuard().confirmNavigation` を使い、明示的な保存のフォームは `useSettingsFormUnsaved`（`useUnsavedChanges`）で登録する。結果が不明か競合の間も確認の対象にし、「保存されていません」と示さない（製品の `labels.description` に `describeUnsavedSettings` を渡す）。`UnsavedChangesProvider` は製品の画面（統合の検証画面、資料のページの例）に置く。置かない場合、カテゴリの移動は確認なしで進む。招待の Dialog の破棄の確認は `DiscardChangesAlert` |
| 保存して移動（Forms & Workflows） | Settings にはない。F&W の `saveAndLeave` は各単位の `onSave(): Promise<boolean>` を順に呼び、false か例外で止める。`useSettingsForm.submit()` が返す `SubmitOutcome` を `onSave: () => form.submit().then((r) => r === "saved")` で接続する。`blocked`（結果が不明）と `unchanged` は false にする（移動しない）。F&W は保存の間に `revision` が変わったら確認に戻るため、`useSettingsForm` に入力の版（`revision`）を追加する必要がある（未実装）。Patterns Integration Review で、明示的な保存のフォームの `onSave` を登録した（入力の誤り、確認の Dialog が必要なポリシーの変更、最新の権限を確認していない間、結果が不明な間は示さない） |
| Confirmation（Forms & Workflows） | 2 段階認証の無効化、ポリシーの保存とリセット、アカウントとワークスペースの削除は `AlertDialog` で組んだ。統合の後に Confirmation へ置き換える |
| Create & Edit（Forms & Workflows） | 入力の検証（表示名、組織名、メールアドレス）は最小限。検証のタイミングと概要の表示を合わせる |
| 明示的な保存の重複（Forms & Workflows） | `useSettingsForm` と F&W の `useFormState`（`form-state.ts`）は、同じ処理を別の名前で持つ。保存の状態（`SettingSaveState` ↔ `FormStatus`：`saving` ↔ `submitting`、`saved` ↔ `succeeded`）、保存中の変更の反映（`settle` ↔ `handleSubmit` の成功の分岐）、結果が不明の解除（`verify()` ↔ `resolveUnknown`）、破棄（`discard` ↔ `discard`）、別の経路の値（`replace` ↔ `markSaved`）、二重の保存の防止（`busy` ↔ `submittingRef`）、世代（`useScopeGuard` ↔ 各 hook の `generation`）。統合の後は、フォームの入力の状態（dirty の比較、同期と非同期のバリデーション、`requireChanges`）を `useFormState` に任せ、`useSettingsForm` は設定に固有の部分（`forbidden`、`conflict`、版の照合、権限を含む `scopeKey`）だけを持つ形にするかを判断する |
| 即時保存の重複（Forms & Workflows） | F&W の `useInstantSave`（`save-modes.ts`）は 1 つの値の即時保存で、保存中の変更を受け付けない（直列）。`useInstantSettings` は複数の項目をキーごとに持ち、保存中も変更を受け付け、最新の要求だけを反映する（版の照合では項目ごとに直列）。結果の不明の解除は `check()` ↔ `verify(key)`、状態は `checking` ↔ `verifying`。F&W には `forbidden`、`superseded`、`partial`、`conflict` がない。どちらを残すかを統合の後に決める（Switch の資料の「保存中は disabled」との整合を含む） |
| エラーの分類の重複（Forms & Workflows） | F&W は `FormSaveError.outcome` が `"failed"` のものだけを確定した失敗とし、それ以外（AbortError を含む）を結果の不明とする（`save-modes.ts` の `outcomeOf`。`form-state.ts`、`confirm-action.tsx` にも同じ判定がある）。Settings の `classifySaveError` は、分類できない例外を結果の不明にする点で一致した。差：Settings は AbortError を `aborted`（スコープが同じ間は結果の不明として示し、スコープの変更の後は表示しない）、403 を `forbidden`、409 / 412 を `conflict`、422 を `invalid` に分ける。F&W の `FormSaveError` はそのまま `classifySaveError` で分類できる（`outcome` を見る）。1 つの分類の関数に統合するかを判断する |
| 変更なしの保存とバリデーション（Forms & Workflows） | `requireChanges` は名前と規則を F&W に合わせた。dirty の比較は、Settings が `equals`（既定 `Object.is`）、F&W が `normalize` と `stableKey`。同期と非同期のバリデーション（`validateAsync`、`asyncDeps`、`asyncFailure`）は Settings にない（入力の検証は製品の責務としていた）。統合の後、プロフィールと組織の情報のフォームの検証を F&W に置き換える |
| サーバーのバリデーションによる拒否（Forms & Workflows） | F&W は保存の結果 `{ status: "invalid", fieldErrors, formError }` で返し、項目を変えるまで保存を止める。Settings は例外を `invalid` に分類し、入力を残すだけで止めない。項目ごとの誤りの表示を F&W に合わせる |
| 版と競合（Forms & Workflows） | F&W には版の番号、`If-Match`、409 の扱いがない（同時の編集は `invalid` の一部）。Settings の `conflict` と版の照合を、F&W の明示的な保存にも使うかを判断する |
| Authentication | パスワードの変更の Dialog とアカウントの削除の再認証は、`Input type="password"` の最小限の例。Password Input と再認証の手順に置き換える |
| Permission States | メンバーのロールの変更は扱っていない（一覧と招待だけ）。変更できない理由の表示（`settingAccess`）と、Restricted Action の表示を合わせる |
| 通知の設定の保存の方針（SET-6） | 実施（Patterns Integration Review の 2 回目）。「保存されたかを確認」、`useInstantSettings` の文、権限不足の `onPermissionDenied` を個人の設定と同じにした（「通知の設定」の節） |
| タイムゾーンの正本（SET-4） | 実施（Patterns Integration Review の 2 回目）。正本は個人の設定の `timezone`（「通知の設定」の節）。検品：`system-account-app.spec.ts` の `SET-4` |
| 通知を止める時間帯の正本 | 未実施。Settings の「通知を止める時間帯」（`settings-server.ts` の `quietEnabled`、`quietStart`、`quietEnd`）と通知の設定の「通知を控える時間」（`notifications-server.ts` の `quietHours`）は、別の保存先のまま。統合の検証画面は Settings の方を置かない（`notifications` を渡す）ため、画面に 2 つは並ばない。保存先を 1 つにするには、両方の模擬のサーバーの保存と版を結ぶ必要があり、SET-4 の範囲を超えるため残した |
| Notifications | 「通知」のカテゴリの `notifications` に、通知の種類 × 受け取り方の部品（`NotificationSettingsMatrix`）を差し込む。部品は `settings-notifications.tsx` に移し、`notification-screens.tsx` から再び export している。通知を止める時間帯は、Settings（`settings-server.ts`）と Notifications（`notifications-server.ts`）の 2 つの保存先があるため、製品では 1 つの保存先にする |
| System States | 保存の結果が不明な場合の表示（「保存されたかを確認」）と、オフラインからの復帰の確認の表示を合わせる。Patterns Integration Review の時点：統合の検証画面では、接続を確認できない間は保存を送らない（`useConnectedApi`）。回復の後の取得し直しは、入力中のフォームを作り直すため行っていない |
| Switch（Components） | [switch.md](../components/switch.md) の「保存中は disabled」の記述と、この資料の判断（連続した変更を受け付ける）を合わせる |
| Command（Components） | `CommandDialog` に `finalFocus` を渡せるようにするか（互換を保った追加）を判断する |
| App Structure | Sidebar の下部の「設定」とアカウントメニューから、`SettingsPageScreen` の各カテゴリへの入口を統合の検証画面で確かめる |

## 検品

- 実機（iOS Safari、Android）とスクリーンリーダー（VoiceOver、NVDA）による検品は行っていない。読み上げは属性（`role="status"`、`aria-current`、`aria-describedby`）と、領域の中身の変化だけを確かめている。

| 対象（指示書 13 章） | 検品（`preview/tests/`） |
| --- | --- |
| 資料のページ | `system-account-settings.spec.ts`（`@webkit`）：h1 が 1 つ、操作の名前、横スクロールなし、比較の見本が inert、320px |
| 単一ページ・Sidebar・Tabs | Sidebar 型の配置（一覧と内容が横に並ぶ）、`aria-current`。単一ページと Tabs は比較の見本と資料 |
| 個人設定と組織設定の分離 | グループの名前とカテゴリの見出しの対象の文、メンバーは組織の情報を閲覧だけ、閲覧者には組織のカテゴリがない |
| 設定への入口 | カテゴリごとの固有の URL、URL から開いたカテゴリの表示 |
| 設定項目のグループ化 | Card がないこと、文字の大きさと太さ、項目の間 24px、まとまりの間 48px |
| 即時保存 | 1 つの項目だけを送る、常に置いた読み上げの領域、キーボードの操作 |
| 明示的な保存 | 保存するまで送らない、未保存の表示、保存の後の値 |
| 独立した保存単位 | ポリシーを保存しても、組織の情報の未保存の入力が残る |
| 保存失敗時の復元 | 即時保存はサーバーの値へ戻す。明示的な保存は入力を残し、再試行で保存できる |
| 結果不明 | 即時保存は戻さず、確認で取得し直す。明示的な保存は、確認の結果が「保存されていませんでした」の場合に入力を残し、確認するまで取り消せない。標準に戻す操作、Google の接続の解除、パスワードの変更、アカウントとワークスペースの削除の予約は、確定した失敗と区別し「確認する」で確かめる |
| 連続した設定変更と古い応答 | 遅い古い応答が最新の値を上書きしない、サーバーにも古い要求を適用しない |
| 設定値の継承 | 組織の標準と個人の上書きの文、上書きを外す |
| 親設定を無効化した際の子設定の保持 | 子の値を保持し、使われていない理由と実際の動作を示す |
| 組織ポリシーによる変更制限 | 必須の多要素認証は無効にできず、理由と保持した個人の値を示す。契約プランの理由、SSO と外部アカウントの依存 |
| 設定検索と対象への移動 | 別名で見つかり、カテゴリへ移動して項目にフォーカス、画面に表示。カテゴリの名前で見つかる。メンバーと閲覧者には機密の設定を出さない。Escape で検索のボタンへ戻る |
| 標準設定への復元 | 範囲の中だけを戻し、変わる項目だけを送る。戻している間に変えた値を上書きしない。結果が不明な場合と確定した失敗の表示。ポリシーのリセットは Alert Dialog で変わる項目を示し、未保存の入力を変えない |
| Danger Zone | 内容がわかる見出し、「Danger Zone」の文字がない、太い赤い枠がない、Destructive のボタン、対象の名前の入力、再認証、パスワードを記録しない |
| 権限変更中の設定操作 | 古い権限の画面からの保存をサーバーが拒否し、権限を取り直して閲覧だけにする。保存中に権限が変わると、すぐに操作を止め、結果を示さない |
| モバイルのカテゴリ移動 | 一覧（48px の行）から個別のページへ、見出しへのフォーカス、戻るリンク、一覧へ戻ったときのフォーカス、理由と保存の状態の表示、名前と操作の縦の配置 |
| 横断的な検品 | ワークスペースの A → B → A（保存が B の間に終わる場合と、戻った後に終わる場合）と `AbortSignal` を無視する模擬 API、カテゴリを移った後の即時保存（変更を失わない、古い状態を引き継がない）、未保存の変更の確認、権限の変更の直後の描画、動きを減らす設定 |
| 保存の結果の分類（v0.1 の最終調整） | `system-account-settings-logic.spec.ts`：確定した失敗、バリデーション、権限不足、競合、結果の不明（分類できない例外、TimeoutError、5xx）、AbortError。`system-account-settings.spec.ts`：待機の中止（サーバーは処理し、クライアントは AbortError）を結果の不明として示し確認する、応答に項目の値がない場合を成功としない、サーバーでの正規化（前後の空白）の値を表示する |
| 結果が不明な保存の確認 | 確認するまで同じ項目を送らない（操作は readOnly）、ほかの項目は変更できる、確認中の変更も送らない、標準に戻す操作も送らない。明示的な保存は、変更がない場合と結果が不明な間に送らない |
| サーバーでの保存の順序 | 応答の保留と解放で順序を決める（応答の時間に依存しない）：ON → OFF → ON を逆の順に処理（受け付けた順の適用）、順序を保証しないサーバーで最新の応答の表示がサーバーの値と一致しないこと、版の照合での直列化（要求は 1 回、続く変更は新しい版で送る）、ほかの場所の変更による競合と確認 |
| 結果が不明な項目の確認済みの値（H2） | `system-account-settings.spec.ts`（保留と解放で順序を決める）：版の照合で、結果が不明な要求の後に待っていた変更（確認済みの値と等しい）を送り、競合として示す。`whileUnknown: "allow"` で確認済みの値に戻す変更を送る。版の照合を使わない場合、前の要求の結果が不明な項目の確定した失敗を「元の設定に戻しました」と示さず、`reason: "unconfirmed"` の結果の不明として示す |
| `replace` の後の古い応答（M2） | `system-account-settings.spec.ts`：サーバーで処理した後、応答だけを保留する（`release(kind, { respond: false })`）。ほかの場所の変更の後に「サーバーの設定を取得し直す」（`replace`）を行い、保留していた成功を返す。表示を変えず、次の変更を `replace` の版で送り、受け付けられる |
| 古い closure と描画の中の ref の書き換え | `system-account-settings-harness.spec.ts`（`preview/src/ssr/setting-save-harness.tsx` を StrictMode で描画）：前のスコープの描画の関数と、A → B → A の最初の A の関数からの `change`、`verify`、`replace`、`changeMany`、`submit`、フォームの `verify`、`setValue`、`discard` が、送らず、状態を変えない。新しいスコープの描画が commit されない間（suspend した transition）に、表示中の A で、二重の保存を送らない、保存の結果を A の状態に反映する（初期化しない）、`onSettled` から A の `verify` を呼ぶ、待っていた変更を A が送る。B を commit した後は、A の保存中の要求が B の保存を止めない。修正の前の実装の写しで、この時点の 7 件のうち 6 件が失敗することを確かめた（残りの 1 件は、修正で動作が変わらないことを確かめる検品。`setValue` と `discard` の検品は、その後に追加した） |
| 一括の保存と部分的な成功 | 標準に戻す操作で 1 項目だけをサーバーが拒否：成功した項目はサーバーの値、拒否された項目は保存されていた値に戻す。`changeMany` と `change` の重なり（戻している間の変更を上書きしない） |
| 設定の継承（追加） | ポリシーの変更の間に届いた個人の設定の保存の結果：個人の値を保存し、取得し直すとポリシーで固定して保持している個人の値を示す。純粋な関数でも同じ規則を確かめる |
| 通知の設定 | `system-account-settings-logic.spec.ts`：必須の通知、組織のポリシー、個人の設定、端末の許可（`resolveDeliveryChannel`）。`system-account-settings.spec.ts`：端末の許可がない場合も個人の設定はオンのまま、届かないことを示す、配信と既読を区別する文。既存の検品（`system-account-notifications.spec.ts` の Notification settings）は Notifications の担当のファイル |
| 純粋な関数 | `system-account-settings-logic.spec.ts`（ブラウザを使わない）：継承の優先順位、ポリシーと保持した個人の値、偽の値、親と子の設定、閲覧と変更の可否と理由の順、検索の候補の除外、リセットの範囲とロック |

`system-account-settings*.spec.ts` は `npm run test:patterns`（`system-account`）と `npm run test:components` に含まれる。SSR と Hydration の検品は、指揮役が作る System & Account の SSR の検品で行う。

時間に依存しない検品：保存の順序、A → B → A、画面を移った後の応答、権限の変更の間の保存、標準に戻す間の変更、結果が不明な項目の確認済みの値、`replace` の後の古い応答は、模擬のサーバーの `hold`（要求をサーバーで処理せずに保留する）と `release`（処理して応答する。`which` で順序、`outcome` で結果を選ぶ。`respond: false` で、処理だけを行い応答を次の `release` まで保留する）で順序を決める。hook の検品（`system-account-settings-harness.spec.ts`）は、要求を検品が解放するまで保留する。応答の時間（`latencyQueue`）と `waitForTimeout` で順序を作る検品は残していない。解放した応答の反映は、次のタスクまで進めてから確かめる（`flush`。時間の長さに依存しない）。

未実施の検品と既知の制約：

- `replace` は、表示の設定の「サーバーの設定を取得し直す」（テーマ、表示言語、タイムゾーン）でだけ使い、版の照合の場合を検品している。版の照合を使わない場合の `replace` の後の古い応答は、画面の検品をしていない（同じ規則で、`replace` の回数を比べて除く）。
- 新しいスコープの描画が commit されない場合の検品は、検品用の画面（suspend した transition）で行い、設定の画面では行っていない。Concurrent Rendering で描画が中断される条件を、設定の画面で再現する方法がないため。
- 版の照合での `changeMany` と `change` の重なり（前の要求を待つ間の変更を送る値から除く）は、画面の検品をしていない。
- `useSettingsForm` の版の照合（`version`）は、プレビューのフォームで使っていない。
- 通知の設定の結果が不明な場合の自動の取得し直しと、確認するまで送らない規則は、Notifications の担当の検品（`system-account-notifications.spec.ts`）の範囲で、文と表示を確かめている。このファイルは変更していない。
