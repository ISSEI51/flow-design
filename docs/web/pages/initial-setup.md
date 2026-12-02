# Initial Setup

所属する組織がない利用者が、最初の組織を作成する。作成の後は、成功の画面を挟まずに、製品の利用画面へ移る。利用画面の上部には、Getting Started の Checklist を置く（[グループの資料の 4 章](authentication-and-onboarding.md#4-初回の利用と最初の価値)）。

- 状態は **Pages v0.1 確定**。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- Registry：[`registry/pages/authentication/initial-setup.tsx`](../../../registry/pages/authentication/initial-setup.tsx)（`InitialSetupPage`）
- route：`auth.initial-setup`。session（ログインの後。組織への所属は不要）
- プレビュー：`#/pages-initial-setup`（接続：`preview/src/reference/pages/authentication/initial-setup-preview.tsx`、Checklist：`getting-started-panel.tsx`）
- グループの資料：[authentication-and-onboarding.md](authentication-and-onboarding.md)

## 目的と利用者

招待のない新規の利用者と、組織に所属していない利用者が、必須の設定だけで利用を始め、最初の価値（顧客を登録し、一覧で確かめる）に早く届くようにする。招待から参加した利用者は、この画面を通らない。

## 目的達成までの流れ

| 手順 | 内容 |
| --- | --- |
| 1. 組織を作成（必須） | 組織名（60 文字以内）。入力するまで「次へ」は押せない表示（理由を `aria-describedby` で示す）。Enter では、誤りを示して入力欄へフォーカスを移す |
| 2. 地域と会計年度（任意） | タイムゾーン、会計年度の開始月。製品の標準の初期値（プレビューは日本時間、4 月始まり）を入れておき、変えずに作成できる。あとで組織の設定で変更できる |
| 作成 | 「組織を作成して始める」。成功したら、製品が利用画面へ移る（Checklist を上部に置く） |

## 構成

| 部分 | 部品 |
| --- | --- |
| 画面全体 | `MinimalShell`。最大 640px（`max-w-160`）の 1 列 |
| 手順 | Multi-step Workflow の `useStepFlow`、簡易の `Stepper`（`layout="compact"`、`currentLabel="hidden"`。直後の見出しと同じ名前を重ねない） |
| 入力と保存 | Create & Edit の `useFormState`、`handleSubmit`、`submitOnEnter`、`FormActions`、`SaveBlockerNotice`、`focusFormControl` |
| 未保存の変更 | Unsaved Changes の `useUnsavedChanges`（作成の前の入力と、結果が不明な作成を、移動と再読み込みから守る） |
| 入力欄 | `Field`、`Input`（`autocomplete="organization"`）、`Select` |
| 利用者 | 画面の下に「〜でログインしています」と「ログアウト」 |

## props（接続の契約）

| props | 内容 |
| --- | --- |
| `account`、`onSignOut` | ログインしている利用者。ログアウトは、製品が未保存の変更を確かめてから行う |
| `defaults`、`timeZones` | 任意の手順の初期値と、選べるタイムゾーン |
| `initialValues`、`initialStep`、`restoredNotice` | 途中から再開する値（再認証の後の復元、製品が保存した途中の入力） |
| `onValuesChange(values, step)` | 入力と手順の変化（製品が途中の入力を保存する場合） |
| `onDiscard()` | 未保存の変更の確認で、利用者が入力を破棄した（製品が保存した途中の入力も消す） |
| `onCreate(values)` | `FormSaveResult`（`success`、`invalid`、`failed`）。応答が届かなかった場合は例外を投げる（結果が不明） |
| `onConfirm()` | 結果が不明な作成の照会：`applied`、`not-applied`（もう一度作成できる）、`rejected` |
| `onCreated()` | 作成した（未保存の変更の登録が外れた後に呼ぶ）。製品が利用画面へ移る |

## 状態

| 状態 | 表示 |
| --- | --- |
| 必須の未入力 | 「あと 1 項目を入力すると次へ進めます」（ボタンの説明）。Enter と押下で誤りを示す |
| 作成中 | ボタンの Loading。二重に送らない |
| 確定した失敗 | `role="alert"`。入力を残す |
| 結果が不明 | 「組織が作成されたかを確認できませんでした」と「作成されたかを確認」。作成のボタンは押せない表示（保存されたかを確かめると作成できます） |
| 照会：作成されていた | 利用画面へ |
| 照会：届いていない | 「組織は作成されていませんでした」。同じ内容で、もう一度作成できる（製品は、同じ内容の場合だけ同じ要求の ID を使う。内容を変えた場合は新しい ID） |
| 照会：拒否されていた | 「組織は作成されていませんでした」と理由 |
| 照会の失敗 | 「作成されたかを確認できませんでした」。もう一度確認できる（同じ結果を繰り返した場合も読み上げ直す） |
| 再開 | 「入力していた内容を復元しました。」 |

## 安全性と状態管理

- 作成の要求の ID（`operationId`）は、要求の内容を決めた時点で 1 回作り、結果が確定するまで保持する（製品の責務。プレビューは `initial-setup-preview.tsx`）。結果が不明な間は送り直さない。照会で届いていないと確かめた後に内容を変えた場合は、新しい ID で送る。
- 入力の復元は、セッションを失って再認証した後に作り直された場合だけ行う。利用者が破棄した入力と、ほかの経路で離れた入力は、次に開いたときに復元しない。
- セッションを失った場合は、枠が画面を外し、再認証の画面を表示する。同じ利用者がログインし直したら、入力と要求の ID を、`planReauthentication` と `decideReauthenticationRestore` で確かめてから扱う（作成されていれば利用画面へ、届いていなければ入力を戻す、照会できなければ入力を表示せずに照会をやり直す）。別の利用者の場合は破棄する。
- 枠が置き換えて表示している場合（ログインしていない、所属がない利用者が、組織への所属が必要な画面を開いた）は、作成の後に移動しない。枠が元の画面を表示する。
- すでに組織に所属している利用者には、作成の操作を示さない（プレビューの表示。サーバーも `already-member` で拒否する）。

## レスポンシブとアクセシビリティ

- 最大 640px の 1 列。幅 320px で横スクロールがない。低い画面でも、ボタンに届く。
- 手順を移ったら、手順の見出し（h1）へフォーカスを移す。失敗と結果の不明は `role="alert"`。

## アンチパターン

| 避ける | 代わりに |
| --- | --- |
| 説明だけの歓迎の画面、作成の後の成功の画面 | 必要な入力だけ。作成の後は利用画面へ |
| 後から設定できるものを必須にする | 初期値で始め、組織の設定で変える |
| 任意と必須を区別しない | 手順の名前と見出しの直後の文で示す |
| 結果が不明な作成を、そのまま作成し直せる | 照会してから |
| 強制の Tour、サンプルデータの自動の投入 | 行わない（サンプルのモードは提供していない） |

## 製品の責務

組織の作成の処理と冪等性、結果の照会、作成できる利用者の判定、途中の入力の保存（再読み込み、別の端末）、作成の後の移動先と Checklist の配置。

## 検品の例

`preview/tests/pages-authentication-initial-setup.spec.ts`。
