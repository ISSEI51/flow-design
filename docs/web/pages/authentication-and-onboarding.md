# Authentication & Onboarding

Pages のグループ 06。ログインの前の 3 つの画面（Sign In、Sign Up、Account Recovery）と、ログインの後に組織を作成する画面（Initial Setup）、Initial Setup の後に利用画面の上部に置く Getting Started の Checklist の接続を提供する。

- 状態は **Pages v0.1 確定**。初期実装は 2026-11-29。担当 06、ブランチ `feat/pages-auth-onboarding`。担当のレビュー結果は本資料と当時の PR に記録した。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- 各 Page の資料：[sign-in.md](sign-in.md)、[sign-up.md](sign-up.md)、[account-recovery.md](account-recovery.md)、[initial-setup.md](initial-setup.md)
- 前提：[reference-contract.md](reference-contract.md)（共通の契約）、[Authentication](../patterns/authentication.md)、[Onboarding](../patterns/onboarding.md)、[Multi-step Workflow](../patterns/multi-step-workflow.md)、[Create & Edit](../patterns/create-and-edit.md)、[Unsaved Changes](../patterns/unsaved-changes.md)

## 1. Page の一覧

| Page | route の ID | 利用の条件 | Registry | プレビュー |
| --- | --- | --- | --- | --- |
| Sign In | `auth.sign-in`（`returnTo`、`reason`） | public | `registry/pages/authentication/sign-in.tsx`（`SignInPage`） | `#/pages-sign-in` |
| Sign Up | `auth.sign-up`（`invitation`） | public | `registry/pages/authentication/sign-up.tsx`（`SignUpPage`） | `#/pages-sign-up` |
| Account Recovery | `auth.recovery` | public | `registry/pages/authentication/account-recovery.tsx`（`AccountRecoveryPage`） | `#/pages-account-recovery` |
| Initial Setup | `auth.initial-setup` | session | `registry/pages/authentication/initial-setup.tsx`（`InitialSetupPage`） | `#/pages-initial-setup` |

4 つの Page が共有する部品（要求の二重の実行の防止、メールアドレスと新しいパスワードの入力欄、確認コードの仕様（`CodePolicy`）と誤りの文、再送信の結果の型（`ResendOutcome`）、ログイン済みの利用者の表示）は `registry/pages/authentication/auth-page-parts.tsx` にある。製品にコピーする場合は、使う Page と一緒にコピーする。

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
- 認証の後の復帰先（`returnTo`）は、`parseReturnTo` で解釈し、ログインの後に `access.get` で取得した現在の権限で `decideRoute` が許可した場合だけ使う。権限を確かめられなかった場合は、復帰先へ移らない。復帰先がない場合の「最初に開く画面」も、現在の権限で開けることを確かめ、開けない場合は開ける画面（個人の設定は権限なしで開ける）へ移る。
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
| `useGettingStarted(backend, scope, shared?)` | `useAccess`（認可の知らせで取得し直す。`shared` に、置く側が取得した権限（`useAccess` の結果）を渡した場合は、ここでは取得せず、それを使う。Reference Application の枠は、枠の権限を渡す）、`useBrowseData`（取得したデータのスコープに利用者、組織、認可の版を含める。業務データの知らせで取得し直す）、`deriveChecklist`、表示の状態の保存（Registry の `useInstantSave`。保存は 1 つずつ。確定した失敗は保存されている状態に戻して知らせ、結果が不明は「確認する」で照会する。スコープが変わったら、前のスコープの結果と文を使わない）。認可の取得の失敗も、取得の失敗として示す（Checklist を黙って消さない） |
| `GettingStartedPanel` | 画面の上部の Checklist（Registry の `GettingStartedChecklist`）。作業がない（`none`）と非表示（`hidden`）の間は描画しない。保存中と結果が不明の間は、`disabled` と `disabledReason` で表示の状態の変更を止める（結果が不明の場合は「確認する」を置く） |
| `GettingStartedReopen` | 非表示にした Checklist の再表示の入口（画面の上部。場所が変わらない）。System Banner と並ぶ狭いヘッダーではアイコンだけを示し、名前と件数は読み上げに残す（`compact`）。保存中と結果が不明の間は、フォーカスできるまま無効 |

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
- 画面の間で受け渡す値（入力していたメールアドレス、確認の途中の登録、Initial Setup の入力と要求の ID、セッションを失ったことの印）は、個別のプレビューの最上位の state（メモリ）だけに持つ（`AuthHandoff`）。URL、`history.state`、ストレージに書かない。パスワード、確認コード、再設定の手続きの値は受け渡さない。値の書き換えは、イベントの処理と effect の中だけで行う（描画の中で書き換えない）。
- 検証用の案内（`DemoNotice`）は、Page の `notice` に渡す。模擬の環境であること、検証用のアカウント（パスワードは `DEMO_PASSWORD`）、模擬の送信の記録（確認コードと有効期限）、招待のリンク（検証用の操作）を示す。製品の UI の一部ではないことを見出しで示す。

## 6. 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| 認証の誤りの種類がない状態 | 確認が済んでいないアカウントのログインは、`AuthFormError` の `expired`（warning）で示す | `AuthErrorKind` に「登録の途中」の種類がない。期限切れではないが、利用者の操作の誤りではないことを warning で示すため、最も近い種類を使った（製品がこの値で記録を分ける場合は、別の種類を加える） |
| Page の API の形 | Page は、要求のコールバック（`onSignIn` など）と、その結果の型（`SignInOutcome` など）を受け取る。画面の段階、二重の実行の防止、古い応答の破棄、秘密の値の扱いは Page が持つ | 認証の画面の安全性（二重の送信、再送の後の古い応答、パスワードを残さない）は、製品ごとに書き直すと誤りやすい。API の形と移動は製品の責務として、コールバックの外に出した |
| 例外の扱い | コールバックの例外は、Sign In と確認コードでは「通信の失敗」、参加と組織の作成と再設定では「結果が不明」 | ログインと照合は、処理されていても再実行で同じ結果になる。参加、組織の作成、パスワードの再設定は、同じ処理を 2 回行うと結果が変わるため、照会するまで繰り返させない |
| 4 つのプレビューの構成 | 同じ枠に 4 つの route を接続し、最初の画面だけを変えた | 画面の間の移動（パスワードを忘れた場合、確認の途中の登録、再設定の後のログイン、登録の後の Initial Setup）を、個別のプレビューで確かめられるようにするため。ほかのグループの route は接続しない |
| ログイン済みの利用者が認証の前の画面を開いた場合 | 自動で移らず、「続ける」と「別のアカウントでログイン」を示す（`SignedInNotice`） | 共通の契約は、この場合の移動を 06 と 08 に任せている（11 章）。自動で移ると、別のタブでのログインや、応答が届かなかったログインで、利用者が気付かないまま画面が変わる |
| Sign Up の氏名 | 氏名を必須で尋ねる | Authentication の Pattern は名前を Onboarding に移すとしているが、共通の模擬のサービスが登録に氏名を求め、組織のメンバーの一覧、業務イベント、通知に表示するため。会社や利用目的は尋ねない |
| Initial Setup の手順 | 組織名（必須）と、地域と会計年度（任意）の 2 つ。招待の手順は置かない | 指示書の例（組織名 → 必要な設定 → 利用開始）に合わせた。タイムゾーンと会計年度の開始月は集計の基準になるため、作成の前に示すが、初期値のまま作成できる。招待は Checklist の作業として残す（共通の模擬のサービスは、組織の作成の前に招待を受け付けない） |
| 任意の手順の「スキップ」 | 専用のボタンを置かず、初期値を入れた状態で「組織を作成して始める」を押せるようにした | 任意の手順は最後の手順で、初期値が入っている。スキップのボタンは作成のボタンと同じ結果になり、主要な操作が 2 つになる。任意の手順は、手順の名前（「（任意）」）と見出しの直後の文（「任意の手順です。あとで組織の設定で変更できます。」）で示す。必須の手順は、次へを押せない理由（「あと 1 項目を入力すると次へ進めます」）で分かるため、文を置かない |
| 前置きの文と入力の例 | Sign In と Sign Up の、もう一方の画面へのリンクに前置きの文（「アカウントをお持ちでない場合」など）を置かない。Initial Setup の組織名に説明を置かない | リンクの名前（「アカウントを作成」「ログイン」）で行き先が分かるため。組織名は会社名と部署名のどちらでもよく、あとで組織の設定で変更できるため、説明は入力する内容と結果を変えない |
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
| `pages-authentication-layout.spec.ts` | 幅 320px の横スクロール、低い画面（表示領域 320 × 480）で送信のボタンに届く、Reduced Motion、スクリーンショット |
| `pages-authentication-recheck.spec.ts` | 段階を戻った後のフォーカスと入力、入力を止める状態のフォーカス、照合と再送信の直列化、paste（取り消さない）とまとめて入力された値の整形、権限の再取得の失敗（復帰先、Checklist）、Checklist のロールの変更、ブラウザの戻る・進む（認証の画面の間、入力のある Initial Setup）、破棄した入力を復元しない、内容を変えた作成の新しい要求の ID、使用済みの招待の「続ける」、照会の失敗の読み上げ直し、確認の途中の登録に戻った場合の文 |
| `pages-authentication-ssr.spec.ts` | 5 つの状態の SSR と Hydration（`preview/src/ssr/pages-authentication-*.tsx`） |

応答の順序は `control.hold` と `control.release`、時間は `clock.advance` で決める。固定の時間の待機は書いていない。WebKit（`@webkit`）でも実行する検品は、構成、多要素認証、招待、Initial Setup の必須の手順、レイアウト、SSR、スクリーンショット。

スクリーンショット（`preview/screenshots/<project>/pages-authentication-*.png`。Git の管理外）は、Desktop 1280、1440、幅 320px（Chromium と WebKit）、Pixel 7、iPhone 15 で、初期の表示、送信時の誤り、認証の失敗、多要素認証、メールアドレスの確認、招待、使えない招待、再設定の各段階、結果不明、Initial Setup の 2 つの手順、Checklist、再認証を撮り、目視で確かめた。

### 検証していないこと

実機（iOS Safari、Android Chrome）、スクリーンリーダー（VoiceOver、NVDA）、実際の IME、実際のパスワードマネージャーと自動入力（`autocomplete` の属性までを確かめた）、実際のクリップボードからの貼り付け（paste のイベントを取り消さないことと、まとめて入力された値の整形までを確かめた）、ソフトウェアキーボードの表示（表示領域の大きさを変えて確かめただけで、visualViewport の変化は再現していない）、SMS の確認コードの自動入力、実際のメールの送信、Next.js App Router などの実際のルーターは、検証していない（公開前、Registry & Gallery で確かめる）。

## 8. 未対応の事項

この節は担当工程での引き継ぎ記録。統合時の判断と残課題は [Pages Integration Review](integration-review.md#6-引き継いだ事項の判断) を参照。

| 事項 | 状況 |
| --- | --- |
| Reference Application での Checklist の配置 | 08 が、ログインの後の最初の画面の上部に、`GettingStartedPanel` と `GettingStartedReopen` を置く。完了済みの組織で「完了しました」を示すかも、08 が判断する |
| 途中の入力の保存（再読み込み、別の端末） | 共通の模擬のサービスに API がない。Page は `onValuesChange` と `initialValues` で接続できる |
| 外部の認証、Passkey、組織の SSO | 共通の模擬のサービスにない。Page は `providers` で、提供する方式だけを表示できる（プレビューでは渡していない） |
| 製品としての、別の利用者がログインしたときの知らせ | 枠は検証用の表示で示す。製品の文言は 08 が決める（reference-contract.md の 18 章） |

## 9. 独立レビューの記録

実装に関与していないレビュー担当（独立したサブエージェント）が、差分と、指示書・確定した仕様の場所だけを受け取って確かめた。

### 1 回目（対象：`82545a4..4daaba5`）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| S：安全性と状態管理 | 0 | 0 | 1 | 7 |
| U：UI/UX とアクセシビリティ | 0 | 1 | 3 | 7 |
| R：Registry と品質 | 0 | 1 | 6 | 4 |
| 合計 | 0 | 2 | 10 | 18 |

U-5 は「Low–Medium」と報告されたため Low に、S-2 は「Low〜Medium」と報告されたため Low に数えた。

High（2 件。すべて修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| U-1 | 画面の中で前の段階に戻ると、フォーカスが body に落ちる。Sign In では、多要素認証から戻るとメールアドレスが消える | メールアドレスと固定の解除を Page の上位で保つ。戻ったら、メールアドレスの欄へフォーカスを移す（Sign In、Sign Up、Account Recovery）。検品を追加した |
| R-1 | 指示書の検証項目（権限の再取得の失敗、ブラウザの戻る・進む、paste、Checklist のスコープの変更）に検品がない | `pages-authentication-recheck.spec.ts` を追加した |

Medium（10 件。すべて修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| S-1 | 確認コードの照合中に再送信できる。再送信で世代が進み、照合の成功の応答を捨てる（ログイン済みのまま進めない） | 照合と再送信を同時に実行しない（多要素認証、メールアドレスの確認、再設定）。検品を追加した |
| U-2 | 入力を止める状態（上限、期限切れ、使用済み、手続きの期限切れ）で、押したボタンが無効になりフォーカスが失われる | 次の操作（「ログインに戻る」「新しいコードを送信」「最初からやり直す」）へフォーカスを移す。`focusIfIdle` は、無効になった要素にフォーカスがある場合も対象にした |
| U-3 | 多要素認証で「あと 0 回入力できます」と示し、入力を受け付け続ける | 残りが 0 回の場合は、上限と同じ扱いにした |
| U-4 | 参加が拒否された（すでに所属、使用済み）後に、次の操作がない。ログイン済みの利用者に、ログインを促す文を示す | 「続ける」を置き、フォーカスを移す。ログイン済みの利用者向けの文を分けた |
| R-2 | Checklist の表示の状態の保存が、確定した hook（`useInstantSave`）を使わず、保存を直列にしていない | `useInstantSave` に置き換えた（保存は 1 つずつ。失敗と結果不明を区別し、スコープごとに作り直す） |
| R-3 | 認可の取得に失敗すると、Checklist と再表示の入口が知らせなく消える | 取得の失敗として示し、もう一度読み込める。検品を追加した |
| R-4 | 確認コードの誤りの文と説明が、数字に固定されている | 誤りの文と形式の説明を `auth-page-parts.tsx` に移し、`format` に合わせる |
| R-5 | 描画の中で、受け渡しの値（handoff）を書き換えている | 描画の中では読むだけにし、消すのは effect の中で行う |
| R-6 | 応答が届かなかっただけで「送信できませんでした」と断定する | 「送信できたかを確認できませんでした」にした。応答の後に通信が切れた場合（`network-after`）の検品を追加した |
| R-7 | 参加の照会を省略できる。照会の `rejected` の理由が失われる | 参加と照会を組で渡した場合だけ参加の操作を示す。照会の結果に理由を持たせた |

Low（18 件。15 件を修正した。3 件は判断を記録した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| S-2 | 招待からの登録の応答が届かなかった場合と、登録の応答を待つ間に、参加の画面が表示される | 応答を待つ間は切り替えない。応答が届かなかった場合は、セッションで参加を確かめる |
| S-3 | 参加の画面の状態と要求が、利用者に結び付いていない | 利用者ごとに作り直し、要求の ID も利用者と組で持つ |
| S-4 | 破棄した Initial Setup の入力が、次に開いたときに復元される | 復元は再認証の後だけにした。破棄で保持していた入力を消す（`onDiscard`）。検品を追加した |
| S-5 | 照会が `not-found` の後に内容を変えても、同じ `operationId` で送る | 内容が異なる場合は新しい ID にした。検品を追加した |
| S-6 | 復元の処理が、待った後にスコープを確かめずに移動する | 待った後に、もう一度確かめる |
| S-7 | Checklist の保存の失敗の文が、組織を切り替えても残る | R-2 の置き換えで、スコープごとに作り直す |
| S-8 | 最初に開く画面の権限を確かめていない | 確かめ、開けない場合は開ける画面へ移る |
| U-5 | 同じ失敗を繰り返しても、2 回目以降が読み上げられない | 結果ごとに Alert を作り直す（参加の照会、再設定、組織の作成の照会） |
| U-6 | 照会の結果が `rejected` のとき、見出しが事実と合わない。保存できない理由の文と語が揃わない | 見出しを「組織は作成されていませんでした」にした。保存できない理由の文は Registry の `SaveBlockerNotice` の既定の文で、変更していない |
| U-7 | 確認コードの形式の文が数字に固定 | R-4 と同じ |
| U-8 | パスワードの再設定への誘導が 3 回重なる | Alert の操作を外し、文を短くした（フォームの中の「パスワードを忘れた場合」が残る） |
| U-9 | 登録のサービスの障害に「ログイン」が付く | 外した |
| U-10 | ログインの画面から確認の途中に戻った場合も「送信しました」と示す | この画面で送っていない場合の文を分けた。検品を追加した |
| U-11 | フォーカスがコードの欄に移るため、送信先の説明が読み上げられない | 入力欄の説明に、見出しの下の説明を含めた |
| R-8 | Sign Up と Account Recovery が `./sign-in` に型で依存する | `CodePolicy` と `ResendOutcome` を `auth-page-parts.tsx` に移した（`sign-in.tsx` からも、同じ型を export している） |
| R-9 | 確認が済んでいないアカウントの誤りの種類が `expired` | 変更していない。`AuthErrorKind` に該当する種類がないため（6 章に判断を記録した） |
| R-10 | 検品の補助が、模擬のデータの値を書き写している | fixture から読む |
| R-11 | ソフトウェアキーボードを検品済みと読める | 資料を直した（表示領域の大きさだけを確かめた。未検証） |

### 2 回目（対象：`82545a4..07dd92f`。1 回目の修正の確認）

1 回目とは別のレビュー担当が、3 つの観点で確かめた。

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 0 | 2 | 7 |

Critical と High の指摘はなかった。

| ID | 重要度 | 指摘 | 対応 |
| --- | --- | --- | --- |
| V-1 | Medium | Checklist の表示の状態の保存中と結果不明の間も、Checklist のボタンと再表示の入口が押せる表示のまま、押しても何も起きない（`useInstantSave` の契約は、保存中の操作を無効にする）。Registry の `GettingStartedChecklist` に、保存中を渡す props がない | Orchestrator の決定（共通の変更として、この PR で実装する）に従い、`GettingStartedChecklist` に `disabled` と `disabledReason` を加えた（既定では以前と同じ描画）。プレビューの暫定の文を置き換え、結果が不明の確認（「確認する」）は残した。Onboarding の Pattern の資料と、patterns の検品（`system-account-getting-started-disabled.spec.ts`）を追加した。下の「Registry の変更の再レビュー」 |
| V-2 | Medium | 結果ごとに作り直した `role="status"` の Alert は、内容と同時に挿入されるため、読み上げられない場合がある | 照会の結果（届いていない）の知らせを、常に置いた polite の領域に入れる（参加の照会、組織の作成の照会）。検品を追加した。`role="alert"` の Alert（結果不明、拒否）は、確定した Patterns の例と同じく作り直す |
| V-3 | Low | 照会できなかった画面の見出しが矛盾し、離れる手段がない。復元のときの拒否を「処理されていませんでした」と示す | 見出しを「前回の作成の結果を確認できませんでした」にし、ログアウトを置いた。拒否と届いていない場合の文を分けた |
| V-4 | Low | メールアドレスの確認で、残りの回数が 0 回でも入力を止めない | 入力を止め、再送信へフォーカスを移す。期限切れと上限も同じ。検品を追加した |
| V-5 | Low | 多要素認証の古い応答を直接確かめる検品がなくなった | 照合の応答を保留したまま「ログインに戻る」を押し、応答を反映しないことの検品を追加した |
| V-6 | Low | Sign Up のログイン済みの表示のログアウトに、処理中の表示がない | Sign In と同じく、処理中を示し、二重に送らない |
| V-7 | Low | 試行回数の制限の文が、再設定の画面を提供しない製品でも、再設定を案内する | `onForgotPassword` がある場合だけ案内する |
| V-8 | Low | 表示の状態の保存の失敗の文が、次の変更まで残る | 変更していない（直前の操作が保存されなかったことを、次の操作まで示す。`useInstantSave` の状態は、次の変更で解ける） |
| V-9 | Low | 再送信の応答を待つ間に「確認する」を押しても、何も起きず、知らせもない | 再送信の応答を待つ間は、確認のボタンを押せない表示にした（3 つの Page） |

### 3 回目（対象：`82545a4..318a080`。2 回目の修正の確認）

1 回目、2 回目とは別のレビュー担当が確かめた。2 回目の修正による回帰と、新しく入った欠陥はなかった。

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 0 | 4 | 3 |

すべて修正した（いずれも、2 回目の修正より前からあった事項）。

| ID | 重要度 | 指摘 | 対応 |
| --- | --- | --- | --- |
| W-1 | Medium | 組織の作成の照会の結果（届いていない、拒否）で、押したボタンが消え、フォーカスが body に移る | 「組織を作成して始める」へフォーカスを移す。検品を追加した |
| W-2 | Medium | 参加の照会の結果（届いていない）と、照会の再失敗で、フォーカスが body に移る（再失敗では Alert を作り直していた） | 届いていない場合は「参加する」へ移す。再失敗では表示を作り直さず、常に置いた領域で知らせる。検品を直した |
| W-3 | Medium | 照会できなかった復元の画面で、やり直すたびに画面が置き換わり、再失敗が伝わらない。検品がない | 画面を置き換えず、ボタンの Loading で示す。再失敗は常に置いた領域で知らせる。検品を追加した |
| W-4 | Medium | 試行回数の制限の文に、1 秒ごとに変わる残り時間が入り、`role="alert"` の全体が読み上げ直される | 残り時間は、知らせた時点の値で文に入れる。検品を追加した |
| W-5 | Low | 参加の画面の「別のアカウントでログイン」に、処理中の表示と二重の押下の防止がない | 処理中を示し、二重に送らない |
| W-6 | Low | 常に置いた読み上げの領域に、前の結果の文が残る | 次の操作（作成、参加）を始めるときに空にする |
| W-7 | Low | 多要素認証のコードの期限切れ（再送信できる）で、入力と確認を止めない | 新しいコードを送るまで止め、再送信へフォーカスを移す。検品を追加した |

### 4 回目（対象：`82545a4..83936ac`。3 回目の修正の確認）

別のレビュー担当が確かめた。3 回目の修正による回帰と、新しい Critical、High、Medium の欠陥はなかった。

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 0 | 0 | 4 |

| ID | 指摘 | 対応 |
| --- | --- | --- |
| X-1 | 期限切れで入力を止めた後、再送信の応答が届かないと、届いたコードを入力できない | 再送信の応答が届かなかった場合は、止めた入力を戻す（古いコードは、サーバーが再び拒否する）。3 つの Page |
| X-2 | 最後の手順でない状態で照会の結果が出ると、フォーカスの移動先がない | 作成のボタンがない場合は、手順の見出しへ移す |
| X-3 | ログアウトのコールバックが例外を投げると、処理中の表示が残る。ログアウトの処理中も参加の操作ができる | 例外の場合も処理中を解く（`runToEnd`）。処理中は参加の操作を受け付けない |
| X-4 | 試行回数の制限の残り時間を、送信した時点の時刻で求めている | 応答を受け取った時点の時刻で求める |

### 5 回目（対象：`83936ac..73b7e98`。4 回目の修正の確認）

別のレビュー担当が確かめた。4 回目の修正による回帰と、Critical、High、Medium の欠陥はなかった。

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 0 | 0 | 4 |

| ID | 指摘 | 対応 |
| --- | --- | --- |
| Y-1 | Account Recovery で、Alert の中の「新しいコードを送信」の応答が届かないと、押したボタンが消えてフォーカスが失われる（4 回目より前からある） | コードの入力欄へフォーカスを移す。検品を追加した |
| Y-2 | Sign Up の送信の時刻を、送信した時点の描画の時刻で求めている | 応答を受け取った時点の時刻で求める（`useLatest`。Sign In と共通） |
| Y-3 | `runToEnd` が、製品のログアウトの失敗を記録しない | 変更していない。失敗の記録と利用者への知らせは、製品がコールバックの中で行う（関数の説明に書いた） |
| Y-4 | ログアウトの処理中に「参加する」が押せる表示のまま、反応しない | 処理中は押せない表示にした |

4 回目の修正（X-1、X-2）を確かめる検品がない、という補足を受けて、検品を追加した（再送信の応答が届かなかった後の入力、最初の手順での照会の結果のフォーカス）。

5 回目の指摘は Low だけで、修正は小さな範囲（フォーカスの移動先、時刻の読み方、押せない表示）に限られるため、追加した検品と全件の検品で確かめ、6 回目のレビューは行っていない。

### Registry の変更の再レビュー（対象：`dd76dd9..632129b`。V-1 の対応）

V-1 の対応（`registry/patterns/getting-started.tsx` の `GettingStartedChecklist` に `disabled` と `disabledReason` を加えた共通の変更）を、別のレビュー担当が確かめた。Orchestrator の条件（既存の規約に合わせた命名と挙動、既定の描画は以前と同じ、Pattern の資料と patterns の検品の追加、暫定の対処の置き換え）はすべて満たしていた。

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 0 | 0 | 5 |

| ID | 指摘 | 対応 |
| --- | --- | --- |
| Z-1 | 照会中（checking）も、ボタンの説明が「保存しています」になる | 照会中は「表示の状態を保存できたかを確認しています。」にした |
| Z-2 | 再表示の入口の無効の理由が `title` だけ。「確認するまで、表示を変えられません」の文がなくなった | 上部の知らせに文を戻し、その文を再表示の入口の説明として関連付けた。検品を追加した |
| Z-3 | すべて完了の表示で、理由の文が「閉じる」の右に並ぶ | 行の外（下）に置いた（通常の表示とそろえた） |
| Z-4 | 「要求が 1 件」の確認は、`useInstantSave` が保存中の変更を拒否するため、ボタンの無効化を確かめていない | 変更していない。無効化は `aria-disabled` と説明の関連付けで確かめている。`focusableWhenDisabled` の無効のボタンが押下を受け付けないことは、Button の検品（`button.spec.ts`）の範囲である |
| Z-5 | 資料の参照先の節がない。`patterns/integration-review.md` の 10 章（追加した公開 API）に記載がない | この節を加えた。10 章は Patterns v0.1 の確定の記録のため変更せず、API の追加は Onboarding の Pattern の資料の「独自に判断した事項」と、この PR の「API の変更」に記録した（08 の Integration Review で、Pages の API の変更の一覧にまとめる） |

