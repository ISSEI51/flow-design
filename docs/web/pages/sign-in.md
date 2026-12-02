# Sign In

メールアドレスとパスワードでログインし、必要な場合は多要素認証を行う。多要素認証は、この Page の中の状態である（独立した Page として数えない）。

- 状態は **Pages v0.1 確定**。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- Registry：[`registry/pages/authentication/sign-in.tsx`](../../../registry/pages/authentication/sign-in.tsx)（`SignInPage`）、共通の部品 [`auth-page-parts.tsx`](../../../registry/pages/authentication/auth-page-parts.tsx)
- route：`auth.sign-in`（`returnTo`：ログインの後に戻る移動先、`reason`：`expired`、`signed-out`、`reset`）。public
- プレビュー：`#/pages-sign-in`（接続：`preview/src/reference/pages/authentication/sign-in-preview.tsx`）
- グループの資料：[authentication-and-onboarding.md](authentication-and-onboarding.md)

## 目的と利用者

既存の利用者が、考えなくてもログインを終え、元の目的の画面に戻れるようにする。製品の紹介や、不要な入力と判断を求めない。一方で、アカウントの存在の開示、外部の URL への移動、追加の確認を省いたログイン、確認していない処理を成功として示すことを防ぐ。

## 目的達成までの流れ

1. メールアドレスとパスワードを入力して「ログイン」。空の欄があれば、入力欄の近くに理由を示し、最初の欄へフォーカスを移す（要求を送らない）。
2. 多要素認証が必要な場合は、同じ Page の中で確認コードの入力に移る（パスワードを state から消す。もう一度求めない）。
3. 認証が完了したら、`onAuthenticated` を呼ぶ。製品が、復帰先を現在の権限で確かめてから移動する（成功の Dialog を出さない）。

## 構成

| 部分 | 部品 |
| --- | --- |
| 画面全体 | `MinimalShell`（App Structure） |
| 配置（中央、最大 400px、ロゴ、見出し） | `AuthLayout`（`minimal`。`card`、`split` は `layout` で選べる。`split` は狭い幅で横の面を表示しない） |
| 入力 | `Field`、`Input`（`type="email"`、`autocomplete="username"`）、`PasswordInput`（`current-password`）、`VerificationCodeInput`（`one-time-code`） |
| フォーム全体のエラーと知らせ | `AuthFormError`（`role="alert"`）、`AuthStatus`（`role="status"`） |
| 主要な操作 | 全幅の Primary の「ログイン」（Button の `loading`） |
| 補助の操作 | 「パスワードを忘れた場合」、「アカウントを作成」、提供するほかの方式（`providers`） |

## props（接続の契約）

| props | 内容 |
| --- | --- |
| `logo`、`layout`、`aside`、`title`、`description` | 製品のロゴと配置 |
| `status` | 前の画面からの知らせ（再設定の後、ログアウトの後、期限切れ） |
| `notice` | フォームの下の案内（デモの環境の案内など）。製品の紹介は置かない |
| `initialEmail`、`lockedEmail`、`onUnlockEmail` | 入れておくメールアドレス。`lockedEmail` は再認証（固定し、「別のアカウントでログイン」で解除できる） |
| `signedInAccount`、`onContinue`、`onSignOut` | ログイン済みの利用者が開いた場合の表示（自動で移らない） |
| `onSignIn(input, { signal })` | `SignInOutcome` を返す：`signed-in`、`mfa-required`（`challenge`）、`invalid-credentials`、`verification-required`、`rate-limited`（`retryAt`）、`service-unavailable`。例外は「通信の失敗」 |
| `onVerifyMfa`、`onResendMfa` | 多要素認証。`MfaOutcome`（`invalid-code` の `attemptsLeft`、`expired`、`rate-limited`）、`ResendOutcome`（`sent`、`too-soon` の `retryAt`、`expired`）。`onResendMfa` を渡さない場合は、再送の操作を置かない |
| `mfaCode` | 確認コードの仕様（`CodePolicy`：`length`、`format`、`fullWidth`。型と既定値は `auth-page-parts.tsx`）。既定は 6 桁の数字、全角の数字を半角と同じ意味にする。誤りの文と形式の説明は、`format` に合わせる |
| `onAuthenticated` | 認証の完了（多要素認証を含む） |
| `onForgotPassword(email)`、`onSignUp`、`onResumeVerification(email)` | 補助の移動 |
| `providers` | 製品が提供するほかの方式（外部アカウント、組織の SSO）。提供するものだけを渡す |
| `now` | 現在の時刻（再送と試行の制限の残り時間）。省略すると端末の時刻 |

## 状態

| 状態 | 表示 |
| --- | --- |
| 入力の誤り（空、メールアドレスの明らかな誤り） | 入力欄の近く。フォーカスが外れたときは、1 つの `aria-live` の領域で読み上げる |
| 認証の失敗 | 「メールアドレスまたはパスワードが正しくありません」（アカウントの有無を区別しない）。次の行動（再設定）は、フォームの中の「パスワードを忘れた場合」で示す（Alert に同じ操作を重ねない） |
| 通信の失敗 | 「サーバーに接続できませんでした」（destructive）。同じボタンで、もう一度試せる |
| 試行回数の制限 | warning。時間をおくこと（残りの時間）と、再設定 |
| 認証のサービスの障害 | warning。入力の誤りではないこと |
| 確認が済んでいないアカウント | 「メールアドレスの確認が済んでいません」と「確認コードを入力する」 |
| 多要素認証：誤り、期限切れ、上限 | 誤りは残りの回数。期限切れは新しいコードの送信。上限（残りの回数が 0 を含む）は入力を止め、Alert の中の「ログインに戻る」へフォーカスを移す |
| 段階を戻る | 多要素認証から「ログインに戻る」：入力していたメールアドレスを保ち（パスワードは保たない）、メールアドレスの欄へフォーカスを移す |
| 多要素認証：再送の間隔 | 「〜秒後に再送信できます」（サーバーが決めた時刻まで、ボタンは押せない表示） |
| ログイン済みの利用者 | 「〜でログインしています」、「続ける」、「別のアカウントでログイン」 |

## 安全性と状態管理

- 要求は二重に送らない（ref の Ticket で同期的に判定する。Enter の連打、Loading 中の押下）。確認コードの照合と再送信は、同時に実行しない（再送信で世代が進むと、照合の成功の応答を捨ててしまうため）。
- 再送信の応答が届かなかった場合は、「送信できたかを確認できませんでした」と示す（送信できなかったと断定しない）。
- 多要素認証の結果は、確認の ID と、送ったコードの世代の範囲だけに反映する。送り直した後に届いた前のコードの確認の結果を、新しいコードの画面に出さない（`useScopeGuard`）。アンマウントの後の応答も反映しない。
- パスワードと確認コードは、この Page の state（メモリ）だけに置く。1 つ目の確認の後と、認証の後に消す。URL、`history.state`、ストレージに書かない。
- ログインのパスワードには、新しいパスワードの要件を適用しない（`checkPasswordInput` の `current`）。値を変換しない（前後の空白を取り除かない）。
- 確認コードは文字列のまま扱う（先頭の 0 を保つ）。桁数で切り詰めず、送信の前に誤りを示す。

## レスポンシブ

- 最大 400px の 1 列。狭い幅では左右に 16px の余白。`split` は、Page の幅が 48rem 未満で横の面を表示しない。
- 高さが足りない画面では、Minimal Shell の `main` が上から並べてスクロールし、送信のボタンに届く（表示領域 320 × 480 で検品）。ソフトウェアキーボードの表示（visualViewport の変化）は再現しておらず、未検証である（実機で確かめる）。

## アクセシビリティ

- 見出し（h1）は 1 つ。フォーム全体のエラーは常に置いた `role="alert"`、知らせは `role="status"`。エラーを示してもフォーカスを移さない。
- 多要素認証に移ったら、押したボタンが消えるため、コードの入力欄へフォーカスを移す（利用者が別の要素へ移っていない場合だけ）。コードの入力欄の説明（`aria-describedby`）に、見出しの下の説明（送信先と桁数）を含める。
- 確認コードの入力欄は 1 つ（`inputmode="numeric"`）。パスワードの表示の切り替えは `aria-pressed`。
- Reduced Motion では、Loading の Spinner が回転しない。

## アンチパターン

| 避ける | 代わりに |
| --- | --- |
| 「このメールアドレスは登録されていません」 | 不一致と不存在を同じ文に |
| ログインのたびに製品の紹介を表示する | 紹介は Sign Up や `split` の横の面だけ |
| ログインの欄に新しいパスワードの規則を適用する | 空でなければ送信する |
| 確認コードを桁ごとの入力欄に分ける、数値に変換する | 1 つの入力欄、文字列のまま |
| 多要素認証の前に認証済みとして扱う | 完了まで `onAuthenticated` を呼ばない |
| 認証の後に成功の Dialog | そのまま移動する |
| 復帰先の URL をそのまま使う | 解釈し、現在の権限で確かめる（製品） |
| 実際の認証情報を求めるデモ | デモ用の認証情報を示し、実際の情報を入力しないよう知らせる |

## 製品の責務

認証の処理、試行回数の制限、アカウントの列挙の対策（応答の時間を含む）、セッション、外部の認証。応答を `SignInOutcome` などに対応させること。復帰先の解釈と認可、移動（ルーター）。ロゴと文言。

## 検品の例

`preview/tests/pages-authentication-sign-in.spec.ts`（[グループの資料の 7 章](authentication-and-onboarding.md#7-検品)）。
