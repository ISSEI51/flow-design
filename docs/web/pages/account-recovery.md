# Account Recovery

パスワードを再設定する。申請 → 一般化した受付の案内と確認コード → 新しいパスワード → ログインの画面（製品が移動する）。

- Registry：[`registry/pages/authentication/account-recovery.tsx`](../../../registry/pages/authentication/account-recovery.tsx)（`AccountRecoveryPage`）
- route：`auth.recovery`。public
- プレビュー：`#/pages-account-recovery`（接続：`preview/src/reference/pages/authentication/account-recovery-preview.tsx`）
- グループの資料：[authentication-and-onboarding.md](authentication-and-onboarding.md)

## 目的と利用者

パスワードを忘れた利用者が、アカウントの存在を知られることなく、安全に新しいパスワードを設定し、ログインし直せるようにする。

## 目的達成までの流れ

1. 登録したメールアドレス（`autocomplete="email"`）を入力して「確認コードを送信」。
2. 「〜がアカウントに登録されている場合は、確認コードを送信しました」（登録の有無で同じ文）。メールの確認コードを入力して「確認する」。
3. 対象のアカウント（読み取り専用の `username`）と、新しいパスワード（`new-password`。要件を入力の前から示す）。「パスワードを再設定」。
4. 製品がログインの画面へ移り、「パスワードを再設定しました。新しいパスワードでログインしてください。」と知らせる（自動でログインしない。多要素認証を省かない）。

## props（接続の契約）

| props | 内容 |
| --- | --- |
| `initialEmail` | ログインの画面で入力していたメールアドレス |
| `passwordRequirements`、`code` | パスワードの方針、確認コードの仕様 |
| `onRequest` | `accepted`、`too-soon`（`retryAt`）、`service-unavailable`。例外は「送信できませんでした」（送信済みと示さない） |
| `onVerifyCode` | `valid`（`ticket`）、`invalid-code`（`attemptsLeft`）、`expired`、`used`、`rate-limited`、`service-unavailable` |
| `onResetPassword` | `reset`、`invalid`（未達成の要件）、`expired`、`service-unavailable`。例外は結果が不明 |
| `onCompleted(email)`、`onBackToSignIn(email)` | 製品がログインの画面へ移る |

## 状態

| 状態 | 表示と、取り直せる手段 |
| --- | --- |
| コードの誤り | 残りの回数。入力し直す |
| 期限切れ | 「確認コードの有効期限が切れました」。入力を止め、「新しいコードを送信」 |
| 使用済み | 「この確認コードは、すでに使われています」。「新しいコードを送信」 |
| 入力の上限 | 「確認コードの入力の上限に達しました」。「新しいコードを送信」 |
| 再送の間隔 | 残りの時間（ボタンは押せない表示） |
| 通信の失敗、サービスの障害 | 区別して示す。障害は warning |
| 手続きの期限切れ | 「再設定の手続きの有効期限が切れました」。「最初からやり直す」 |
| 再設定の結果不明 | 「パスワードを変更できたかを確認できませんでした」。成功と示さない。新しいパスワードでのログイン（「ログインの画面へ」）か、同じ内容の送り直し（使用済みなら、変更されていた可能性を示す） |

## 安全性と状態管理

- アカウントの存在を示さない（案内の文、送信の記録、照合の失敗の回数を、登録の有無で変えない。サーバーの責務を含む）。
- 再設定の手続きの値（`ticket`）、確認コード、新しいパスワードは、この Page の state（メモリ）だけに置く。URL、履歴、ストレージに書かない。
- 確認コードを数値に変換しない（先頭の 0 を保つ）。区切り以外の変換は、製品の指定だけで行う。
- 送り直した後に届いた、前のコードの照合の結果を反映しない。

## レスポンシブとアクセシビリティ

Sign In と同じ（最大 400px、h1 は 1 つ、`role="alert"` と `role="status"`）。段階を移ったら、確認コードの入力欄、新しいパスワードの入力欄へフォーカスを移す（利用者が別の要素へ移っていない場合だけ）。

## アンチパターン

| 避ける | 代わりに |
| --- | --- |
| 「このメールアドレスは登録されていません」 | 一般化した案内 |
| 再設定の後に自動でログインする | ログインの画面で知らせる |
| 手続きの値を URL に入れる | メモリだけに持つ |
| 期限切れと使用済みを同じ表示にする | 区別して、取り直せる手段を示す |
| 結果が不明な再設定を成功として示す | 確かめる手段を示す |

## 製品の責務

確認コードの発行と照合、メールの送信、期限、試行回数の制限、手続きの値の発行と無効化、パスワードの方針の確認、再設定の後のセッションの失効。

## 検品の例

`preview/tests/pages-authentication-recovery.spec.ts`。
