# Authentication & Onboarding

Pages のグループ 06。ログインの前の 3 つの画面（Sign In、Sign Up、Account Recovery）と、ログインの後に組織を作成する画面（Initial Setup）、Initial Setup の後に利用画面の上部に置く Getting Started の Checklist の接続を提供する。

- 状態：実装済み（2026-11-29。ブランチ `feat/pages-auth-onboarding`）。独立レビューと全件の検品の結果は、この資料の「独立レビューの記録」と PR に記録する
- 各 Page の資料：[sign-in.md](sign-in.md)、[sign-up.md](sign-up.md)、[account-recovery.md](account-recovery.md)、[initial-setup.md](initial-setup.md)
- 前提：[reference-contract.md](reference-contract.md)（共通の契約）、[Authentication](../patterns/authentication.md)、[Onboarding](../patterns/onboarding.md)、[Multi-step Workflow](../patterns/multi-step-workflow.md)、[Create & Edit](../patterns/create-and-edit.md)、[Unsaved Changes](../patterns/unsaved-changes.md)

## 1. Page の一覧

| Page | route の ID | 利用の条件 | Registry | プレビュー |
| --- | --- | --- | --- | --- |
| Sign In | `auth.sign-in`（`returnTo`、`reason`） | public | `registry/pages/authentication/sign-in.tsx`（`SignInPage`） | `#/pages-sign-in` |
| Sign Up | `auth.sign-up`（`invitation`） | public | `registry/pages/authentication/sign-up.tsx`（`SignUpPage`） | `#/pages-sign-up` |
| Account Recovery | `auth.recovery` | public | `registry/pages/authentication/account-recovery.tsx`（`AccountRecoveryPage`） | `#/pages-account-recovery` |
| Initial Setup | `auth.initial-setup` | session | `registry/pages/authentication/initial-setup.tsx`（`InitialSetupPage`） | `#/pages-initial-setup` |

4 つの Page が共有する部品（要求の二重の実行の防止、メールアドレスと新しいパスワードの入力欄、ログイン済みの利用者の表示）は `registry/pages/authentication/auth-page-parts.tsx` にある。製品にコピーする場合は、使う Page と一緒にコピーする。

多要素認証とメールアドレスの確認は、Sign In と Sign Up の中の状態であり、独立した Page として数えない（[overview.md](overview.md) の「30 種類の分類」）。

## 2. 認証の分岐

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-authentication-flow-dark.svg">
  <img alt="認証の分岐の図。左の列に認証の前の 3 つの画面（Sign In、Sign Up、Account Recovery）。Sign In から、必要な場合は多要素認証へ進み、一致すると「移動先を決める」へ進む。追加の確認が不要な利用者は、上を回る破線で直接「移動先を決める」へ進む。移動先を決めるは、組織に所属していない利用者を Initial Setup へ、復帰先を現在の権限で開ける場合は復帰先へ、それ以外は最初に開く画面へ移す。Sign Up は、招待なしの場合はメールアドレスの確認を経て Initial Setup へ、招待から登録した場合は既存の組織に参加し、Initial Setup を通らずに利用画面へ移る。Account Recovery は、再設定の後に、知らせを示して Sign In へ戻る。確認が済んでいないアカウントのログインは、破線でメールアドレスの確認へ戻る。" src="../../diagrams/pages-authentication-flow-light.svg">
</picture>

| 利用者 | 流れ | 着く画面 |
| --- | --- | --- |
| 組織に所属している利用者 | Sign In（多要素認証） | 復帰先（現在の権限で開ける場合）、または個人の設定の「最初に開く画面」 |
| 組織に所属していない利用者 | Sign In | Initial Setup |
| 招待のない新規の利用者 | Sign Up → メールアドレスの確認 | Initial Setup |
| 招待された新規の利用者 | Sign Up（招待のリンク） | 招待された組織の利用画面（Initial Setup を通らない） |
| 招待されたログイン済みの利用者 | Sign Up（招待のリンク）→ 参加 | 招待された組織の利用画面 |
| パスワードを忘れた利用者 | Account Recovery → Sign In | Sign In（「パスワードを再設定しました」） |
| 登録の途中の利用者 | Sign In →「確認コードを入力する」 | Sign Up の確認コードの入力 |

## 3. 再認証と安全な復帰

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-authentication-reauth-dark.svg">
  <img alt="再認証と安全な復帰の図。利用中の保護された画面（Initial Setup の入力、結果が不明な作成の要求。入力と要求の ID はメモリに保持）から、期限切れで「枠が保護された画面を外す」（未保存の確認を出さない releaseAll、背後に機密のデータを描画しない、結果が不明な要求は捨てない）へ進み、「もう一度ログイン」（前の利用者のメールアドレスを固定、多要素認証も求める、別のアカウントでログインできる）へ進む。同じ利用者は、枠が元の画面を作り直し、現在の認可で確かめてから入力を復元する。要求がある場合は、結果が不明な作成を同じ ID で照会し、処理済みなら利用画面へ、届いていなければ同じ ID で送れる。照会に失敗した場合は、入力を表示せず、照会をやり直す。別のアカウントでログインした場合は、枠が最初の画面に置き換え、前の利用者の入力と要求を破棄し、照会も再送信もしない。左に、枠が置き換えた画面（ログインしていない、所属がない）では、replacedFrom に元の移動先があり、完了の後に画面は移動せず、枠が元の移動先を表示する、と書かれている。" src="../../diagrams/pages-authentication-reauth-light.svg">
</picture>

- セッションを失うと、枠（`ReferencePreview`）が保護された画面を外し、`sessionLost` に接続した再認証の画面（`SignInPage` の `lockedEmail`）を表示する。保護された画面は、背後に描画しない。
- 同じ利用者がログインし直すと、枠が元の画面を作り直す。Initial Setup は、保持していた入力と、結果が不明な作成の要求を、Registry の `planReauthentication` と `decideReauthenticationRestore` で、現在の認可（組織を作成できる利用者か）と照会の結果で確かめてから扱う。
- 別の利用者がログインした場合は、前の利用者の入力と要求を破棄する（照会も再送信もしない）。枠は最初の画面に置き換える。
- 認証の後の復帰先（`returnTo`）は、`parseReturnTo` で解釈し、ログインの後に `access.get` で取得した現在の権限で `decideRoute` が許可した場合だけ使う。権限を確かめられなかった場合は、復帰先へ移らない。
- 枠が置き換えて表示している画面（`replacedFrom` が null でない）は、ログインや組織の作成の後に自分で移動しない。枠が元の移動先を表示する（[reference-contract.md](reference-contract.md) の 12 章、19 章の 13）。

## 4. 初回の利用と、最初の価値

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-authentication-first-value-dark.svg">
  <img alt="初回の利用と最初の価値の図。Initial Setup（最大 640px、Multi-step Workflow）の 1. 組織を作成（必須。組織名だけ、入力するまで次へ進めない、Enter で誤りを示す）から、次へで 2. 地域と会計年度（任意。初期値は日本時間、4 月始まり。変えずに作成できる。あとで組織の設定で変更）へ進み、作成で利用画面の Getting Started の Checklist（実際のデータから完了を求める、権限のない作業は表示しない、非表示は完了ではない、画面の上部に 08 が最初の画面に置く）へ進む。作業のボタンは、作業の画面へ移るだけで、押しても完了にしない：最初の顧客を登録する（Record Create）、既存の顧客を取り込む（Import）、最初の契約を登録する（Data List）、メンバーを招待する（Member Management）。顧客を登録すると、最初の価値（顧客を登録し、一覧と詳細で確かめる。完了は Checklist に自動で反映）に着く。左に評価の基準（Time to First Value、Activation Rate、Setup Completion Rate、Step Drop-off、継続率。計測の仕組みは作らない）。" src="../../diagrams/pages-authentication-first-value-light.svg">
</picture>

### Getting Started の Checklist（R2C-9 の割り当て）

Orchestrator の決定（2026-11-29）により、06 が、Registry の Getting Started の Pattern と `onboarding.checklist` を接続した Checklist を、Initial Setup の後の表示として、プレビューの側の部品で用意する。01 Dashboard は Checklist を配置しない。Reference Application での配置（ログインの後の最初の画面の上部）は 08 が行う。

| 部品（`preview/src/reference/pages/authentication/getting-started-panel.tsx`） | 内容 |
| --- | --- |
| `useGettingStarted(backend, scope)` | `useAccess`（認可の知らせで取得し直す）、`useBrowseData`（取得したデータのスコープに利用者、組織、認可の版を含める。業務データの知らせで取得し直す）、`deriveChecklist`、表示の状態の保存（`onboarding.setChecklistVisibility`。開始したスコープの最新の要求の結果だけを反映し、失敗したら保存されている状態に戻して知らせる） |
| `GettingStartedPanel` | 画面の上部の Checklist（Registry の `GettingStartedChecklist`）。作業がない（`none`）と非表示（`hidden`）の間は描画しない |
| `GettingStartedReopen` | 非表示にした Checklist の再表示の入口（画面の上部。場所が変わらない） |

- 作業の完了は、模擬のサービスが実際のデータから求める（顧客の登録、取り込みの完了、契約の登録、招待またはほかのメンバー）。作業のボタンは、作業の画面（`data.create`、`workflow.import`、`data.list`、`admin.members`）へ移るだけで、完了にしない。
- 権限のない作業は表示しない（`deriveChecklist` の `permissions`）。組織の所有者は `creator`（完了した作業も示す）、それ以外は `invited`（組織で完了済みの作業を示さない）として扱う。
- 非表示にしたら再表示の入口へ、再表示したら Checklist へフォーカスを移す（押したボタンが消え、フォーカスが `body` に落ちた場合だけ）。
- 個別のプレビューでは、組織への所属が必要な移動先（ログインの後の画面）を、`layout` の Registry の App Shell で囲み、その上部に置いている（`authentication-preview.tsx` の `ProductShell`）。移動先の画面そのものは、ほかのグループの画面のため、枠の検証用の表示になる。

### 評価の基準

計測の仕組み（イベントの収集、分析の基盤）は作らない。製品が最初の価値（この Reference Application では「顧客を登録し、一覧と詳細で確かめる」）を定義し、[onboarding.md](../patterns/onboarding.md) の「評価指標」で評価する。

| 指標 | この Page での見方 |
| --- | --- |
| Time to First Value | 登録（Sign Up）から、最初の顧客の登録までの時間。Initial Setup の必須の入力は組織名だけにし、任意の手順は初期値のまま作成できるようにしている |
| Activation Rate | 最初の価値に達した利用者の割合。Checklist の完了ではなく、顧客の登録で数える |
| Setup Completion Rate | 組織の作成を完了した割合。任意の手順（地域と会計年度）を変えなかったことを、失敗に数えない |
| Step Drop-off | 手順ごとの離脱。2 つの手順のどちらで離れたか |
| 継続率 | 最初の価値の後も使い続けている割合 |

## 5. プレビューの接続

`preview/src/reference/pages/authentication/`：

| ファイル | 内容 |
| --- | --- |
| `authentication-preview.tsx` | 4 つの個別のプレビュー。同じ枠に、このグループの 4 つの route を接続し、最初に開く移動先だけが異なる。ログインしていない状態から始める（`signedInAs` は null）。Page が `MinimalShell` を持つため、`main` は false |
| `sign-in-preview.tsx` | Sign In と再認証（`sessionLost`）の接続 |
| `sign-up-preview.tsx` | Sign Up の接続（招待の取得、登録、確認、参加。参加は `operationId` で、結果が不明の後に照会する） |
| `account-recovery-preview.tsx` | Account Recovery の接続 |
| `initial-setup-preview.tsx` | Initial Setup の接続（組織の作成、照会、再認証の後の復元） |
| `getting-started-panel.tsx` | Getting Started の Checklist の接続（上の 4 章） |
| `auth-shared.tsx` | 製品のロゴ、検証用の案内（`DemoNotice`）、ログインの後の移動先（`destinationAfterSignIn`）、画面の間の受け渡し（`AuthHandoff`） |

- 模擬のバックエンドの結果（`SignInResult` など）を、Registry の Page の型（`SignInOutcome` など）に対応させる。503（`unavailable`）は「サービスの障害」の応答にし、それ以外の例外はそのまま投げる（Page が「通信の失敗」、または結果が不明として扱う）。
- 画面の間で受け渡す値（入力していたメールアドレス、確認の途中の登録、Initial Setup の入力と要求の ID）は、個別のプレビューの最上位の state（メモリ）だけに持つ（`AuthHandoff`）。URL、`history.state`、ストレージに書かない。パスワード、確認コード、再設定の手続きの値は受け渡さない。
- 検証用の案内（`DemoNotice`）は、Page の `notice` に渡す。模擬の環境であること、検証用のアカウント（パスワードは `DEMO_PASSWORD`）、模擬の送信の記録（確認コードと有効期限）、招待のリンク（検証用の操作）を示す。製品の UI の一部ではないことを見出しで示す。

## 6. 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| Page の API の形 | Page は、要求のコールバック（`onSignIn` など）と、その結果の型（`SignInOutcome` など）を受け取る。画面の段階、二重の実行の防止、古い応答の破棄、秘密の値の扱いは Page が持つ | 認証の画面の安全性（二重の送信、再送の後の古い応答、パスワードを残さない）は、製品ごとに書き直すと誤りやすい。API の形と移動は製品の責務として、コールバックの外に出した |
| 例外の扱い | コールバックの例外は、Sign In と確認コードでは「通信の失敗」、参加と組織の作成と再設定では「結果が不明」 | ログインと照合は、処理されていても再実行で同じ結果になる。参加、組織の作成、パスワードの再設定は、同じ処理を 2 回行うと結果が変わるため、照会するまで繰り返させない |
| 4 つのプレビューの構成 | 同じ枠に 4 つの route を接続し、最初の画面だけを変えた | 画面の間の移動（パスワードを忘れた場合、確認の途中の登録、再設定の後のログイン、登録の後の Initial Setup）を、個別のプレビューで確かめられるようにするため。ほかのグループの route は接続しない |
| ログイン済みの利用者が認証の前の画面を開いた場合 | 自動で移らず、「続ける」と「別のアカウントでログイン」を示す（`SignedInNotice`） | 共通の契約は、この場合の移動を 06 と 08 に任せている（11 章）。自動で移ると、別のタブでのログインや、応答が届かなかったログインで、利用者が気付かないまま画面が変わる |
| Sign Up の氏名 | 氏名を必須で尋ねる | Authentication の Pattern は名前を Onboarding に移すとしているが、共通の模擬のサービスが登録に氏名を求め、組織のメンバーの一覧、業務イベント、通知に表示するため。会社や利用目的は尋ねない |
| Initial Setup の手順 | 組織名（必須）と、地域と会計年度（任意）の 2 つ。招待の手順は置かない | 指示書の例（組織名 → 必要な設定 → 利用開始）に合わせた。タイムゾーンと会計年度の開始月は集計の基準になるため、作成の前に示すが、初期値のまま作成できる。招待は Checklist の作業として残す（共通の模擬のサービスは、組織の作成の前に招待を受け付けない） |
| 任意の手順の「スキップ」 | 専用のボタンを置かず、初期値を入れた状態で「組織を作成して始める」を押せるようにした | 任意の手順は最後の手順で、初期値が入っている。スキップのボタンは作成のボタンと同じ結果になり、主要な操作が 2 つになる。必須と任意は、手順の名前と見出しの直後の文で示す |
| 途中の入力の保存 | 共通の模擬のサービスに保存の API がないため、プレビューのメモリにだけ持ち、再認証の後の復元に使う | 再読み込みと別の端末からの再開は、製品が保存の API で行う（`onValuesChange` で値を受け取れる） |
| Checklist の対象の判断 | 組織の所有者を `creator`、それ以外を `invited` とした | 模擬のデータに、組織を作成した利用者の記録がないため。所有者は組織の設定を行う立場にある |
| 完了済みの組織の Checklist | Registry の既定（すべて完了したら「完了しました」と「閉じる」）のまま | 種付きの組織（本社営業部）の所有者は、最初のログインで完了の表示を見る。最初の画面に置くかは 08 が判断する（未対応の事項） |
| サンプルのモード | 提供しない | 指示書は「提供する場合のみ」。共通の模擬のサービスに、実際のデータと分けたサンプルの領域がない |

## 7. 検品

| ファイル（`preview/tests/`） | 内容 |
| --- | --- |
| `pages-authentication-sign-in.spec.ts` | 構成と autocomplete、空の送信、ログインのパスワードの扱い、失敗の文（有無を区別しない）、通信・障害・制限の区別、二重の送信、復帰先の権限の確認、所属のない利用者、多要素認証（入力欄 1 つ、先頭の 0、完了まで未認証、再送の間隔、古い応答）、知らせ、ログイン済みの表示、確認の途中の登録 |
| `pages-authentication-sign-up.spec.ts` | 必要な項目、要件の事前の表示と関連付け、同意の分離、送信時の検証、登録済みのメールアドレスでも同じ表示、確認コード（有効期限、再送、古いコード、期限切れ）、送信の失敗を送信済みにしない、招待（メールアドレスの固定、Initial Setup を通らない、確認のメールを送らない）、招待の問題、ログイン済みの利用者の参加と結果不明の照会 |
| `pages-authentication-recovery.spec.ts` | 有無を区別しない案内、確認コード → 新しいパスワード（読み取り専用のユーザー名）→ ログインの画面、期限切れ・使用済み・上限の区別、送信の失敗、再設定の結果不明 |
| `pages-authentication-initial-setup.spec.ts` | 必須の手順を飛ばせない、任意の手順の初期値、戻る、作成の後の Checklist、Checklist の実際の結果と非表示、二重の作成、結果不明の照会と送り直し、未保存の変更の確認、セッションの失効と再認証（同じ利用者・別の利用者・結果不明の作成）、置き換えの表示、所属している利用者 |
| `pages-authentication-layout.spec.ts` | 幅 320px の横スクロール、低い画面（320 × 480）で送信のボタンに届く、Reduced Motion、スクリーンショット |
| `pages-authentication-ssr.spec.ts` | 5 つの状態の SSR と Hydration（`preview/src/ssr/pages-authentication-*.tsx`） |

応答の順序は `control.hold` と `control.release`、時間は `clock.advance` で決める。固定の時間の待機は書いていない。WebKit（`@webkit`）でも実行する検品は、構成、多要素認証、招待、Initial Setup の必須の手順、レイアウト、SSR、スクリーンショット。

スクリーンショット（`preview/screenshots/<project>/pages-authentication-*.png`。Git の管理外）は、Desktop 1280、1440、幅 320px（Chromium と WebKit）、Pixel 7、iPhone 15 で、初期の表示、送信時の誤り、認証の失敗、多要素認証、メールアドレスの確認、招待、使えない招待、再設定の各段階、結果不明、Initial Setup の 2 つの手順、Checklist、再認証を撮り、目視で確かめた。

### 検証していないこと

実機（iOS Safari、Android Chrome）、スクリーンリーダー（VoiceOver、NVDA）、実際の IME、実際のパスワードマネージャーと自動入力（`autocomplete` の属性までを確かめた）、SMS の確認コードの自動入力、実際のメールの送信、Next.js App Router などの実際のルーターは、検証していない（公開前、Registry & Gallery で確かめる）。

## 8. 未対応の事項

| 事項 | 状況 |
| --- | --- |
| Reference Application での Checklist の配置 | 08 が、ログインの後の最初の画面の上部に、`GettingStartedPanel` と `GettingStartedReopen` を置く。完了済みの組織で「完了しました」を示すかも、08 が判断する |
| 途中の入力の保存（再読み込み、別の端末） | 共通の模擬のサービスに API がない。Page は `onValuesChange` と `initialValues` で接続できる |
| 外部の認証、Passkey、組織の SSO | 共通の模擬のサービスにない。Page は `providers` で、提供する方式だけを表示できる（プレビューでは渡していない） |
| 製品としての、別の利用者がログインしたときの知らせ | 枠は検証用の表示で示す。製品の文言は 08 が決める（reference-contract.md の 18 章） |

## 9. 独立レビューの記録

（独立レビューの後に記録する）
