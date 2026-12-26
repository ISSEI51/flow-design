# Toast

操作の結果などを一時的に知らせる。

| | |
| --- | --- |
| 実装 | [`registry/components/ui/toast.tsx`](../../../registry/components/ui/toast.tsx) |
| 元にした実装 | Base UI の Toast（shadcn/ui の推奨は Sonner） |
| 状態 | v0.1 確定 |

## 1. Purpose

ユーザーの作業を止めずに、画面に表れない処理の結果を知らせる。

## 2. Usage

- バックグラウンドの送信など、結果が画面に表れない操作に使う。画面の変化で結果がわかる場合は出さない。
- 重要な情報を、自動で消える Toast だけに頼らない。重大なエラーは画面にも残す（一覧の Badge、Alert など）。
- 同じ内容の通知は `id` を指定して 1 つにする。同じ処理で起きた大量の通知は 1 つにまとめる。
- ユーザーのフォーカスを移さない。

### ライブラリの選定

| | Base UI の Toast（採用） | Sonner（shadcn/ui の推奨） |
| --- | --- | --- |
| 追加の依存 | なし（`@base-ui/react` に含まれる） | `sonner`、`next-themes` |
| 重複の統合 | 同じ `id` で更新する | 同じ `id` で更新する |
| キーボード | F6 で通知の領域へ移動する | ホットキーで移動する |
| 他のコンポーネントとの関係 | Tooltip、Select などと同じ Base UI | 別の仕組み |

依存を増やさず、Button などと同じ Base UI の仕組み（`render`、データ属性）で作れるため、Base UI の Toast を採用した。

## 3. Anatomy

| 部分 | 値 | トークン |
| --- | --- | --- |
| 面 | 背景 `background`、境界線 1px `border`、角丸 12px、余白 16px | `rounded-md`、`p-4` |
| 影 | `shadow-popover` | |
| アイコン | 20px、種類の色 | `size-5` |
| 文字 | タイトル 14px・500、説明 14px | `text-ui` |
| 操作 | Secondary の Button（Small） | |
| 閉じる | Ghost のアイコンボタン（Compact）、「通知を閉じる」 | |
| 幅 | デスクトップ 360px、モバイルは画面の幅 − 32px | `sm:w-90` |
| 位置 | デスクトップ：右下、端から 24px。モバイル：下中央、端から 16px | |
| 表示・非表示 | 180ms | `duration-(--duration-normal)` |

複数の通知は 8px の間隔で縦に並べ、新しい通知を下に置く。

通知の並びは、画面の下に置く配置だけに対応する。`Toaster` の `className` で、画面の上端や縦方向の中央に移すことはできない。通知は Viewport の下端から上へ並べ（`ToastItem` の `bottom-0` と `translateY`）、通知の並びの高さ（`--toast-stack-height`）は画面の下端から求めるため、上に移すと通知は画面の外に出て、高さは上限の値になる（上に `top-4 bottom-auto` を付けると、393×659 で通知の上端は −50px、`--toast-stack-height` は 595px（画面の高さ − 4rem）だった。PR #103 の delta review）。40rem 以上の画面で横の位置を変えた場合（左下に置くなど）も、Drawer と Sheet の Footer を避ける処理（下の「対象」）は、通知の範囲を右下の 22.5rem として判断する（`sheet.tsx` と `drawer.tsx` の `updateToastOverlayOffset`）。その範囲の外の Footer（左の Sheet の Footer など）は避けず、通知は Footer と同じ位置に重なる。

40rem は Tailwind の `sm:` の既定の breakpoint で、`Toaster` の class（`sm:inset-x-auto sm:right-6 sm:w-90`）の切り替わる幅と同じ値である。製品が Tailwind の `--breakpoint-sm` を変える場合は、`toast.tsx` の `WIDE_QUERY` と、`sheet.tsx` と `drawer.tsx` の `updateToastOverlayOffset` の `(min-width: 40rem)` も同じ値に変える。変えない場合、たとえば `--breakpoint-sm` が 48rem のとき、40rem から 48rem までの幅では、通知の並びは画面の幅に広がるが、`--toast-stack-height` は設定されず、Footer を避ける処理は通知の範囲を右下の 22.5rem として判断する。

### 表示上限

同時に表示するのは 3 件まで（`ToastProvider` の `limit`）。上限に達したとき、`useToast` は次のように扱う。自動で消えない通知（失敗、操作つき）を、成功などの一時的な通知で隠さないためである。

| 表示中の通知 | 新しい通知 | 動き |
| --- | --- | --- |
| 自動で消える通知を含む | どれでも | 最も古い自動で消える通知を閉じ、新しい通知を表示する |
| すべて自動で消えない通知 | 自動で消える通知 | 新しい通知は表示しない（`toast()` は `undefined` を返す） |
| すべて自動で消えない通知 | 自動で消えない通知 | Base UI が最も古い通知を一時的に隠す（`data-limited`、`inert`）。表示中の通知が閉じると、再び表示される |

- 同じ処理の成功は、同じ `id` で 1 つの通知にまとめる（件数を更新する）。
- 重大なエラーと、必要な操作は Toast だけに頼らない。製品は、画面の中でも状態（一覧の Badge、Alert など）と操作を示す。上限で表示されない成功の結果も、画面の状態で確認できるようにする。
- 過去の通知を一覧で見返す機能（通知センター）は提供しない。

## 4. Variants

| 種類 | 表示時間 | 読み上げ |
| --- | --- | --- |
| Neutral | 5 秒 | 他の読み上げを妨げない |
| Success | 4 秒 | 他の読み上げを妨げない |
| Info | 5 秒 | 他の読み上げを妨げない |
| Warning | 6 秒 | 他の読み上げを妨げない |
| Destructive | 閉じるまで | 即時（`priority: "high"`） |
| 操作つき | 閉じるか、操作するまで | 種類に従う |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/toast-timing-dark.svg">
  <img alt="Toast の表示時間。Success は 4 秒、Info は 5 秒、Warning は 6 秒、Destructive と操作つきは閉じるまで。ポインターを重ねている間と、フォーカスがある間は、タイマーを止める。同じ id の通知は新しく増やさず更新し、同じ処理の失敗は 1 つにまとめる。" src="../../diagrams/toast-timing-light.svg">
</picture>

## 5. Behavior

- ポインターを重ねている間と、通知の領域にフォーカスがある間は、自動で消えるタイマーを止める。
- キーボードの操作（Base UI 1.9 で確認）：

| 操作 | 動き |
| --- | --- |
| F6 | 通知の領域へフォーカスが移る |
| もう一度 F6、Shift+F6 | 移らない。通知の領域にフォーカスが残る |
| Tab / Shift+Tab | 通知、操作のボタン、閉じるボタンの間を移る |
| Esc（通知にフォーカスがあるとき） | その通知を閉じ、通知を出した操作の位置にフォーカスが戻る |
| 操作のボタン | 操作を実行し、その通知を閉じる |

Base UI の資料には「もう一度 F6 を押すと元の位置に戻る」とあるが、Base UI 1.9 では戻らなかった。独自のキー操作は追加していない。通知の領域から戻るには、Esc で通知を閉じるか、Tab で通知の外へ移動する。
- ポインターで通知（本体、閉じるボタン、操作のボタン）を押しても、フォーカスは通知へ移らない（`mousedown` の既定の動作を止める）。Dialog、Alert Dialog、Drawer（モーダル）と閲覧の Sheet（非モーダル）の表示中に通知を押した場合も、フォーカスは開いている面の中に残り、通知が消えた後に `<body>` へ落ちない。押す操作（`click`）、Base UI のスワイプ（pointer のイベント）、キーボードでの操作（F6、Tab、Enter）は変わらない。キーボードで操作したときは、Base UI が通知を閉じた後に F6 を押す前の要素へフォーカスを戻す。説明（`description`）に置いた入力欄（`input`、`textarea`、`select`、`contenteditable`）は、押してフォーカスを移せる。
  - 変更の前は、モーダルの表示中に通知を押すとフォーカスがモーダルの外の通知へ移り、通知が消えると `<body>` に落ちて、次の Tab で背後の `aria-hidden` の要素（入れ子の Dialog など）へ移っていた（Chromium、WebKit で確認）。Base UI の Dialog は、内側として扱う要素を公開 API で指定できないため、通知の側で直した。検品は `preview/tests/overlays.spec.ts` の `toast focus with overlays`。
  - **モーダルの表示中は Toast に入力欄を置かない。** 入力できる要素（`input`、`textarea`、`select`、`contenteditable`）は上の例外のため、モーダルの表示中に押すと、フォーカスがモーダルの外（通知の中）へ移る（Chromium、WebKit、モバイルの各環境で確認）。通知が消えると、フォーカスはモーダルに戻らない。入力が必要な場合は、モーダルの中か、通知を閉じた後の画面に置く。
  - 回帰の検品：`preview/tests/overlays.spec.ts` の `toast focus: buttons keep focus, editable elements take it`（検品用の画面 `#/forms-checks?case=toast`）。通常の通知と Undo の通知の本体、閉じるボタン、操作のボタンはフォーカスを移さない。入力欄を含む通知の `input`、`textarea`、`select`、`contenteditable` は、モーダルの有無にかかわらずフォーカスを移す。キーボードでは、F6 で通知の領域へ移り、Tab で操作のボタン、閉じるボタン、入力欄へ進み、Enter で操作のボタンを押し、Space で閉じるボタンを押す（閉じた後は F6 を押す前の要素へ戻る）。
  - **入力できる要素と `user-select`（Patterns Integration Review、2026-11-28）。** 通知の本体には `select-none`（`user-select: none`）がある。別の検品の途中で、Chromium で通知の中の `contenteditable` にフォーカスが移らなかったことが 1 回あったため、`user-select: none` が入力できる要素のフォーカスと入力を妨げるかを確かめた。結果：再現しなかった。Playwright の Chromium（desktop、Pixel 7 のエミュレーション）と WebKit（Desktop Safari、iPhone 15 のエミュレーション）で、通知の中の `input`、`textarea`、`contenteditable` は、押すとフォーカスが移り、キーボードで入力でき、ダブルクリックで文字を選べた。`contenteditable` では全選択（デスクトップの Meta+A）もできた。`textarea` と `contenteditable` の押した位置のキャレットは、通知の外に置いた同じ要素（対照）と同じ位置だった。そのため、入力できる要素に `select-text` を加える修正は行っていない。1 回だけ起きた現象の原因は特定していない（検品の操作の順序や、通知の表示の動きの途中に押した可能性があるが、確かめていない）。
  - 違いが見つかったのは、`contenteditable` の中の文字をマウスのドラッグで選ぶ操作だけである（Chromium は対照の 6 文字に対して 4 文字、WebKit は 0 文字）。`contenteditable` に `user-select: text` を直接指定しても同じ結果だったため、`select-none` が原因ではない。原因は確かめていない（通知のスワイプの処理が pointer のイベントを扱うことが関係している可能性がある）。通知の中に、ドラッグで文字を選ぶ必要のある入力欄を置かない（通知の中の入力欄を短い入力に限る理由の 1 つ）。
  - 上の入力（`textarea` と `contenteditable` への入力、押した位置のキャレット）は、回帰の検品の `without a modal` に加えた。
- 失敗の通知（`priority: "high"`）は、Base UI が読み上げ用の領域（`aria-live`）で即時に知らせる。重複して読み上げないため、見た目の通知は F6 で移動するまで支援技術から隠れる。操作つきの失敗の通知でも、同じ操作を画面の別の場所に用意する。
- 画面下に固定の操作（ナビゲーション、送信ボタンなど）がある場合は、`--toast-offset-bottom` にその高さを指定して、通知を上にずらす。iPhone などの Safe Area の分は自動で空ける（`env(safe-area-inset-bottom)`）。
- 下から開く Drawer と、下・左右の Sheet の Footer（`DrawerFooter`、`SheetFooter`）の表示中は、Footer が自分の高さを `--toast-offset-overlay` に設定し、通知を Footer の上に表示する（Patterns Integration Review で追加。OVL-1、OVL-2）。`Toaster` は `--toast-offset-bottom` と `--toast-offset-overlay` の大きい方を使うため、製品が画面の下の固定の操作に設定した `--toast-offset-bottom` は上書きされない。Footer を閉じると設定を外す。下から開く Drawer では、Footer の高さではなく Drawer の面全体の高さを設定する（入力欄も通知に隠れないようにする）。通知が画面の外に出ないよう、上限は「画面の高さ − 9rem」で、上限を超える高い Drawer では、通知が Drawer の上端の付近に重なる。製品は `--toast-offset-bottom` を Drawer のために設定しない（横断の検証画面の S34 で確かめた。Review C の C-4）。
  - 対象：通知の表示の範囲と横に重なる Footer。狭い画面（40rem 未満）では下の全幅、それ以上では右下の 22.5rem（右から 1.5rem）。デスクトップの右の Sheet（保存のボタンが右下にある）は対象になり、左の Sheet は通常は対象にならない。上から開く Drawer と Sheet は対象にしない。
  - 変更の前は、狭い画面の Drawer の下部の操作（保存など）と、デスクトップの右の Sheet の Footer の保存のボタンに、操作つきの通知が重なり、閉じるまで押せなかった（全体統合検品のスクリーンショットと、Patterns Integration Review の監査で確認）。検品は `preview/tests/overlays.spec.ts` の `toast above overlay footers`（390px と 320px の Drawer、右と下の Sheet）。
- 通知が増減すると、「元に戻す」が別の通知の「元に戻す」の位置に来る。並びが動いた通知と、別の操作の位置に現れた通知の操作は、0.5 秒の間ポインターを受け取らない。押し始めた通知の操作だけを実行する（[押下の規則](../patterns/permission-states.md#押下の規則)）。
- 通知の表示中は、キーボードでフォーカスを移した要素が通知の並びの下に隠れないようにする（WCAG 2.2 の 2.4.11 Focus Not Obscured (Minimum)。2026-12-17）。`Toaster` は、狭い画面（40rem 未満。通知の並びが下の全幅を覆う）で、通知の並びが覆う高さ（画面の下端から最も上の通知の上端まで。間隔の 0.5rem を加える）を `<html>` の `--toast-stack-height` に設定し、通知がなくなると外す。40rem 以上の画面では設定しない（下の「広い画面」）。スクロールの領域は、自分の `--toast-scroll-padding`（通知の並びの分の余白）を `scroll-padding-bottom` に使う。フォーカスを移すと、ブラウザーが要素を通知の並びより上へスクロールする（Chromium、WebKit で確認。WebKit の文字の入力欄は、下の「WebKit の文字の入力欄」）。`scroll-padding` は配置を変えない（文書の中の位置と高さは同じ）。
  - 高さは、動きの途中の見た目ではなく、Base UI が設定する最終の位置（`--toast-offset-y`、`--toast-index`）と通知の高さから求める。表示上限で隠れた通知と、閉じる動きの間の通知は数えない。上限は画面の高さ − 4rem。
  - `Toaster` が 2 つ以上ある場合は、`Toaster` ごとの値をその Viewport の `data-stack-height` に置き、DOM のすべての `Toaster` の値の最大を設定する。`ToastProvider` を入れ子にした場合も、このファイルの 2 つ目の module instance（別に bundle したアプリ、monorepo の別の package のコピー）がある場合も、すべての `Toaster` が同じ値を求める。値を module の中に持っていた版（PR #103 の 6aebeb3d）では、2 つの module instance が `<html>` の style を互いに書き換え続け、ページが応答しなくなった。その版と、この版を同じページで使わない。
  - 広い画面（40rem 以上）：通知の並びは右下の 22.5rem の列だけを覆う。`scroll-padding-bottom` は全幅に効くため、余白を設定すると、通知に覆われていない左の列の入力欄で文字を入力しただけで、ブラウザーが文書をスクロールした（1280×900 と 640×360、通知 3 件で 183px。PR #103 の independent review）。利用者が起こしていない動きで、何も隠していないため、40rem 以上では余白を 0 にする。右の列に重なる要素へのフォーカスは、通知に重なり、隠れることがある。利用者は、通知を閉じるか、F6 で通知へ移動できる。
  - 文書：Foundation（`theme.css`）が `<html>` の `--toast-scroll-padding` を `--toast-stack-height` にし、`scroll-padding-bottom` に使う。
  - `AppShellMain`：main の下端から画面の下端までの高さ（Bottom Navigation など）を引いた値を、main の `--toast-scroll-padding` に設定する。上限は、main の高さから上の余白（Sticky の Page Header）と 4rem を引いた値（余白が main より高いと、フォーカスした要素を置く位置がない）。低い画面で通知の並びが main のほとんどを覆う場合は、フォーカスした要素は main の表示の範囲に置かれるが、通知に重なり、隠れることがある（393×360、Header と Bottom Navigation、通知 3 件では、45 か所のフォーカスの位置のうち 43 か所で全体が隠れた。この変更の前も隠れていた）。
  - `MinimalShell`：main は画面の下端まであるため、`<html>` の `--toast-scroll-padding` を受け継いで使う（`scroll-pb-(--toast-scroll-padding,0px)`）。
  - 固定した `FormActions`：自分の高さ + 16px と、スクロールの領域の `--toast-scroll-padding` の大きい方を使う。
  - 製品のコードのほかの縦のスクロールの領域（`overflow-y: auto`）は、画面の下端まである場合は `scroll-pb-(--toast-scroll-padding,0px)` を指定する（`<html>` の値を受け継ぐ）。画面の下端より上で終わる場合は、`AppShellMain` と同じように、領域の下端から画面の下端までの高さを引いた値を、その領域の `--toast-scroll-padding` に設定する。Sheet、Drawer、Dialog の本文と Sidebar の内容には設定していない。
  - WebKit の文字の入力欄：WebKit の文書のスクロールでは、ブラウザーは文字の入力欄を通知の並びの上まで動かさないことがある。1 行の入力欄は下の 6.6〜6.7px（27 か所の確認の位置はすべて見える）、`#/customer-form` の 4 行の `textarea` は下の 51px（27 か所のうち 9 か所が見える）が、通知に重なったまま残った（PR #103 の independent review。Tab の 150ms 後に測定）。要素の全体は隠れないため、2.4.11 (Minimum) の条件は満たす。ボタン、チェックボックス、スイッチ、リンクと、`AppShellMain` の中の入力欄は、通知の上まで動く。Chromium では、すべて通知の上まで動く。
  - 内容の終わり：`scroll-padding` はスクロールできる範囲を広げない（余白を加えない規則のため）。スクロールの領域の終わりにある要素は、それ以上スクロールできないため、通知に重なり、隠れることがある（`#/customer-form` の送信ボタンの後の 2 つのスイッチは、393×659 と 320×568 で全体が隠れた。Chromium、WebKit。`AppShellMain` の一覧では、画面の高さにより最後の 1〜5 行。PR #103 の independent review）。この変更の前も同じ。利用者は、通知を閉じるか、F6 で通知へ移動して閉じる。
  - 変更の前は、393×659 の画面で、Confirmation の失敗の通知が示すアーカイブ済みの一覧の「元に戻す」にキーボードでフォーカスを移しても、文書はスクロールせず、ボタンは通知の下に残った（PR #97 の independent review。WebKit では、ボタンの 27 か所のどこも見えなかった）。
  - 検品：`preview/tests/forms-workflows.spec.ts` の `keyboard focus on the archived list's 元に戻す is scrolled above the toasts`（文書）、`sticky actions: scroll-padding-bottom is the larger of the bar and the toast stack height`（Form Layout）。`preview/tests/app-structure-checks.spec.ts` の `keyboard focus in AppShellMain is scrolled above the toast stack`、`toasts with a Bottom Navigation`、`toasts on a short screen`、`keyboard focus in MinimalShell`、`two Toasters publish the larger stack height`、`a Toaster mounted after the toasts were added`、`a Toaster's callback ref`（App Shell と Toaster）。`preview/tests/feedback-v01.spec.ts` の `two module instances of toast.tsx`、`wide screens: no toast scroll padding`。
  - Footer の上に表示しても、通知は Drawer と Sheet の内容（入力欄）の一部を覆う。Drawer と Sheet の中で完結する操作の結果は、通知ではなく、中の表示（状態の文、Field の説明）で伝える（`#/drawer` の「Drawer の中の結果」）。通知は、閉じた後の結果か、閉じた後も残る必要がある結果に使う。
- 動きを減らす設定では、位置を動かさず、透明度だけで表示・非表示する。

```tsx
// アプリ全体を ToastProvider で囲み、Toaster を 1 つ置く
<ToastProvider>
  <App />
  <Toaster />
</ToastProvider>

const { toast } = useToast()
toast({ variant: "success", title: "請求書を送信しました" })
toast({ id: "bulk-failed", variant: "destructive", title: `${n} 件を送信できませんでした` })
```

### 実際のスクリーンリーダーで未確認の事項

自動の検品では、属性（`role`、`aria-live`、`aria-hidden`、`inert`）と、読み上げ用の領域に入る文までを確認した。次は未確認である。

- 失敗の通知のタイトルと説明が、VoiceOver や NVDA で即時に読み上げられるか
- 操作つきの通知で、操作のボタンの名前がどう伝わるか（読み上げ用の領域には含まれない）
- F6 で通知の領域へ移ったときの読み上げ

## 6. Anti-patterns

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| 画面の変化でわかる結果に毎回出す | 注意を奪う | 出さない |
| 重大なエラーを Toast だけで伝える | 消えると確認できない | 画面にも残す |
| 同じ通知を何件も重ねる | 内容が読めない | `id` で 1 つにまとめる |
| 通知にフォーカスを移す | 作業が中断される | フォーカスは移さない |
