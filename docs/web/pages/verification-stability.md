# 検品の安定化（Pages v0.1 の統合中の記録）

現在のリポジトリ全体に適用する失敗対応、実行条件、判定条件は [共通の検品規約](./reference-contract.md#全件の検品)を参照。この資料は Pages v0.1 統合時の原因調査と対処の記録である。

Pages v0.1 の統合で、全件の検品（`scripts/verify/full-pair.sh`）が、統合する変更と関係のない検品の不定期な失敗で、繰り返し不合格になった。単独で実行すると再現しない。この資料は、失敗の原因、対処、検品を書くときの規則、残る条件を記録する。

- 調査と対処の日：2026-11-30
- 対象：`main` の `337a53a`（Pages の 7 グループのうち 3 グループを統合した時点）
- 環境：macOS 26.6.2、Apple M5 Pro（18 コア）、Node.js 26.13.1、Playwright 1.65.1（Chromium 159.0.8154.6、WebKit 27.2）、3 ワーカー

事実と推測を分けて書く。「確定」は、条件を変えて再現した、またはシステムの記録と時刻が一致したもの。「推定」は、同じ仕組みを別の実行で再現したが、その失敗の時点の記録が残っていないもの。

## 1. 失敗と原因

| No. | 検品（project） | 失敗の内容 | 原因 | 区分 |
| --- | --- | --- | --- | --- |
| 1 | `integration.spec.ts`「Combobox and Multi Select inside a Dialog」（desktop） | 操作と期待値は成功。ページのエラー `ResizeObserver loop completed with undelivered notifications.`（Dialog と Combobox のメニューが開いている。読み込みから 447ms） | Dialog を開く動きの途中で、中の Combobox を開いた（2 章の A） | 確定 |
| 2 | `data-display.spec.ts`「Table › row states」（webkit） | `row.hover()` の後、背景色が 5 秒変わらない | ポインターの入力がページに届かなかった（2 章の B）。失敗の時点（12:26）の Dock の記録は残っていない。Mission Control を開いた記録（壁紙の縮小表示の取得）はこの時刻にないため、Space の切り替えと推定する | 推定 |
| 3 | `overlays.spec.ts`「select: pointer hover shows no ring」（webkit） | `option.hover()` の後、`data-highlighted` が付かない | No. 2 と同じ（12:29） | 推定 |
| 4 | `pages-settings-organization.spec.ts`「the standard language is saved immediately」（webkit-mobile） | 30 秒の制限時間 | Mission Control が 24 秒間表示されていた（13:02:00〜13:02:24）。その間、Playwright が押下をやり直し続けた（座標が NaN のイベントを毎秒約 4 件、24 秒間記録） | 確定 |
| 5 | `navigation.spec.ts`「hover, focus and current are distinguishable」（webkit） | ホバー中の文字色が `--sidebar-accent-foreground` と一致しない | Mission Control の表示中（16:09:15.018〜16:09:16.123）の `hover()` が届かなかった（2 章の B）。加えて、ホバーの面への変化を待つ条件が、ホバーの前から成り立っていた（背景が `--sidebar` と異なること。ホバーしていない項目の背景は透明） | 確定 |
| 6 | `patterns-integration-overlays-mobile.spec.ts`「S34 Drawer form and Toast at 320px」（webkit-mobile。2 回） | `hitTestable(cancel)` が `covered by nothing[] at 681/700` | Drawer が開き終わる前に位置を確かめた。待つ条件（動きが 0 件）が、開く動きが始まる前にも成り立つ（2 章の A） | 確定 |
| 7 | `pages-settings-organization.spec.ts`「an owner edits the basic information」（webkit-mobile） | Select の選択肢の押下が 30 秒で終わらない。Playwright の記録は、`<html>` が押下を受け取る → App Shell のヘッダーが受け取る → 選択肢が見えない（53 回） | Mission Control の表示中（16:43:36.958〜16:43:38.247）に押下を始めた（2 章の B）。時刻と Playwright の記録（`<html> intercepts pointer events`）が一致する。その後に選択肢が見えなくなった経過は特定できていない（Mission Control を開閉して同じ操作を 1 回行ったが、再現しなかった） | 開始の原因は確定、経過は未確定 |
| 8 | `system-account-auth.spec.ts`「alternatives and resend appear only for methods the user has」（mobile） | SMS に切り替えた後、コードの入力欄にフォーカスがない | 検証画面が、状態の更新の描画より前に、作り直す前の入力欄へフォーカスを移した（2 章の C） | 確定 |

No. 4、5、7 は、2 章の B の事象である。No. 2、3 も同じ事象と推定する。この事象は、全件の検品のログに `TypeError: The provided value is non-finite` として記録されていた（4 回の全件の検品で 335 行）。

## 2. 原因の詳細

### A. 開く動きが始まる前に、次の操作へ進む

Base UI の Overlay（Dialog、Drawer など）は、表示した時点では `data-starting-style` が付いていて、次のフレームでこの属性を外し、開く動き（transition）を始める。CPU の負荷が高いと、この状態が複数のフレームにわたって続く。この間は、動き（`getAnimations()`）が 0 件で、位置も変わらない。次の 2 つは、この間にも成り立つ。

- `getAnimations().length === 0` を待つ（No. 6）。
- Playwright の操作の前の「安定」の確認（2 フレーム続けて位置が同じ）（No. 1）。

No. 1 では、Dialog の拡大の動き（95% → 100%）の途中で Combobox のメニューが開いた。メニューの幅は、Base UI が設定する `--anchor-width`（トリガーの見た目の幅）に従う。トリガーは Dialog の中にあるため、見た目の幅がフレームごとに変わり（422px → 426px → 428px → 430px）、メニューの大きさが ResizeObserver の通知の処理の中で変わる。ブラウザは、これを通知の持ち越しとして `error` イベントで報告する。

| 条件 | Chromium | WebKit |
| --- | --- | --- |
| Dialog が表示された直後に、動きを待たずに Combobox を開く | 10 ページ中 10 ページで報告 | 6 ページ中 6 ページ |
| Dialog の動きが終わってから開く | 10 ページ中 0 | 6 ページ中 0 |

この報告は、Registry のコードではなく、Base UI と Floating UI の位置の計算（`autoUpdate` と `size`）の中で起きる。Registry の側で止めるには、メニューの幅をトリガーに合わせる指定（`w-(--anchor-width)`）か、Dialog の拡大の動きを変える必要があり、確定した外観と動きを変えることになるため、行っていない。検品は、利用者が見て操作する順序（開き終わってから操作する）で行う（[overlays.md](../components/overlays.md) の「ページの例外の記録」と同じ方針）。

### B. Mission Control と Space の切り替えの間、WebKit にポインターの入力が届かない

macOS で Mission Control を表示している間と、Space を切り替える動きの間、Playwright の WebKit（ヘッドレス。画面の外の座標 (-10000, -10180) に置いたウィンドウ）は、マウスの入力を正しく受け取らない。全件の検品の記録では、座標が有限でないイベントは WebKit の project（webkit、webkit-mobile）だけに出ている。Chromium（ヘッドレスのシェル）では、同じ計測をしていない。

確かめた方法：1 つの WebKit のページに、マウスの移動、押下、`hover()`、`click()`、タップを約 50ms の間隔で実行し、ページが受け取ったイベントの座標を記録した。同時に、Dock のログ（`log stream`。`com.apple.dock` の `missioncontrol` と `com.apple.dock.spaces`）で、Mission Control の開始と終了、Space の切り替えの時刻を記録した。

| 状態 | ページに届くもの |
| --- | --- |
| Mission Control の開閉の動きの間（約 0.3〜0.5 秒）、Space の切り替えの動きの間 | 座標が縮小・移動されて届く。(100, 82) への移動が (86.97, 72.7)、(28.34, 32.87)、(-543.56, -182.2) のように届く |
| Mission Control の表示中 | マウスの移動：届かない。押下：`PointerEvent` は座標が NaN、`MouseEvent` は `clientX` と `clientY` が 0 で `pageX` と `pageY` が NaN。対象はすべて `<html>` |
| 終了の後 | 正しい座標に戻る |

- タッチ（`tap`）、ページの状態（フォーカス、`visibilityState`、表示領域、`devicePixelRatio`）は変わらない。
- 表示領域の大きさを変えた直後（`page.setViewportSize` の後）も、同じ種類のずれが起きる（Mission Control とは関係がない）。高さを 900px から 2000px に変えた直後の (100, 82) への移動は (100, 1182) に届き、大きさを変えて戻した直後の移動は届かなかった。150ms 後の移動は、正しい座標に届いた。
- 60 分間の記録（Mission Control 50 回、Space の切り替えの記録 126 件）：移動 57,387 回のうち 1,301 回が届かず、`hover()` 14,347 回のうち 308 回が何も起こさずに成功を返し（ほかに 4 回が 400ms の制限時間で失敗）、`click()` 14,347 回のうち 283 回が 400ms の制限時間で失敗した。**すべて、Mission Control か Space の切り替えの区間（Mission Control の終了の後 0.8 秒まで、Space の切り替えの記録の前後 1.5 秒を含む）の中だった。区間の外は 0 件。**
- 同じ記録で、`click()` 1 回が、成功を返したがボタンに届かなかった（Space の切り替えの開始と重なった。`pointerdown` と `mousedown` は正しい座標、`mouseup` と `click` は画面の幅だけずれた座標で `<html>` に届いた）。
- 対処の後の検品（`pointer-guard.spec.ts`）の実行中に、`dblclick()` 1 回が、移動と押下のイベントを 1 件も届けないまま成功を返した（操作の前の確認が通った直後に、Space の切り替えが始まった）。`hover()` と同じく、イベントが 1 件も届かない場合を Playwright が成功として扱うためである。
- 全件の検品のログの `The provided value is non-finite` の 335 行は、すべて、Mission Control を開いた記録の 1 秒以内に始まっていた（Dock の `missioncontrol` の記録が残っていた 15:11 以降の 58 行は、開始と終了の区間の中。それより前は、Mission Control を開くときの壁紙の縮小表示の取得の記録と照合した）。
- Mission Control は、利用者がトラックパッドの操作で開いていた。Dock の記録がある 15:11〜17:41 の 112 回は、1 時間に約 45 回、長さの中央値 1.7 秒（最短 0.1 秒）、合計は時間の 2.5%。6 秒を超えたのは 3 回（6.1 秒、9.4 秒、19.1 秒）。このほかに、13:02 に約 24 秒（No. 4）。Space の切り替えは、利用者の操作と、ほかのアプリケーションが別の Space のウィンドウを前面に出したときに起きる。

Playwright の動作：

- `locator.hover()`：マウスの移動がページに届かないと、Playwright は対象の確認のためのイベントを 1 件も受け取らない。この場合、Playwright は操作を成功として扱う（注入スクリプトの `setupHitTargetInterceptor` の `stop` が `result || "done"` を返す）。`hover()` は何も起こさずに成功を返す（No. 2、3、5）。
- `locator.click()`：`mousedown`（座標 (0, 0)）で対象の違いを検出し、操作をやり直す（`<html> intercepts pointer events`）。その前の `pointerdown`（座標が NaN）では、対象の確認（`elementsFromPoint`）が `TypeError` を出す。この `TypeError` が、[overlays.md](../components/overlays.md) の「確認済みの環境の事象」である（発生元が特定できていなかった）。やり直しのたびに、対象を表示領域に入れるスクロールの位置合わせ（末尾、中央、先頭）が変わる。
- Mission Control が長く続くと、やり直しが制限時間まで続く（No. 4）。

Mission Control を `open -a "Mission Control"` で開閉して確かめた結果（WebKit。Select を開き、Mission Control を約 2.4 秒表示し、その間に選択肢を操作する）：

| 操作 | 対処の前（`337a53a`） | 対処の後 |
| --- | --- | --- |
| 選択肢へ `hover()` | 34ms で成功を返し、`data-highlighted` が付かない（No. 3 と同じエラーで失敗） | 入力が届くまで 1.8 秒待ち（18 回確かめる）、成功 |
| 選択肢を `click()` | Playwright のやり直しで、Mission Control の終了の後（1.9 秒後）に成功 | 入力が届くまで 1.8 秒待ち、1 回で成功。座標が NaN のイベントは発生しない |
| 組織の設定（webkit-mobile）の Select の選択肢を `click()`（No. 7 の操作） | 1.9 秒後に成功（No. 7 の失敗は再現しなかった） | 入力が届くまで 1.8 秒待ち、1 回で成功 |

### C. 描画より前に、フォーカスを移す

検証画面（`preview/src/pages/system-account/auth-screens.tsx` の `MfaScreen`）は、SMS の送信の応答の処理の中で、状態を更新し（方式を変えると、コードの入力欄を `key` で作り直す）、`requestAnimationFrame` でコードの入力欄へフォーカスを移していた。応答の処理の中の状態の更新は、React の Scheduler のタスク（MessageChannel）で描画される。このタスクが次のフレームより遅れると、`requestAnimationFrame` のコールバックが描画（commit）より先に実行され、作り直す前の入力欄へフォーカスが移る。その入力欄は commit で DOM から外れ、作り直した入力欄にはフォーカスが残らない。

同じ書き方（応答の処理の中で状態を更新し、`requestAnimationFrame` でフォーカスを移す）は、Registry の認証の Pages（`registry/pages/authentication/`）の 6 つの処理（7 か所）にあった。この場合は、まだ無効な入力欄にフォーカスを移そうとして、移らない。

## 3. 対処

| 対象 | 対処 | ファイル |
| --- | --- | --- |
| A（No. 1、6） | Overlay が開き終わるまで待つ補助（`openedOverlay`）を加え、2 つの検品で使う。`data-starting-style` が外れた後に、有限の動きが終わったことを確かめる | `preview/tests/helpers.ts`、`integration.spec.ts`、`patterns-integration-overlays-mobile.spec.ts` |
| B（No. 2、3、5、7） | WebKit のポインターの入力が、ページに正しく届くことを確かめる。ページを開くすべての spec に適用する。ページの中で、信頼されたマウスの `pointermove` の最後の座標を記録し、ポインターの実際の位置を検品の側で追跡する。(1) 操作の前（locator の `click`、`dblclick`、`check`、`uncheck`、`hover`、`dragTo`）：ポインターをいまの位置へ動かし、その座標（±1px）に届くまで待つ。いまの位置がわからない場合は、動かさない。(2) 操作の後：届いていなければ、届くまで操作をやり直す。`page.mouse.move`、`page.mouse.click`、`page.mouse.dblclick`、`locator.hover` は、新しい `pointermove` が目的の座標（対象の要素の範囲）に届いたこと。`locator.click`、`locator.dblclick` は、座標が有限の新しい `pointerdown` が届いたこと（1 件も届いていない場合は、対象の要素は押されていないため、やり直せる。同じ origin の iframe の中に届いたものも数える。やり直す前に、前の試行の押下が遅れて届いていないことを確かめる）。検品の制限時間の 1 秒前まで届かない場合は、原因を示すエラーで失敗にする | `preview/tests/pointer-guard.ts`、`page-errors.ts`（`collectPageErrors` から呼ぶ） |
| No. 5 | ホバーの面への変化を待つ条件を、ホバーの前の面から変わったこと、に直した。期待値は変えていない | `navigation.spec.ts` |
| C（No. 8） | 状態（方式、送信の世代）が変わった描画の commit の後に、フォーカスを移す | `preview/src/pages/system-account/auth-screens.tsx` |
| C（同じ書き方） | commit の後にフォーカスを移す hook（`useFocusAfterCommit`）を加え、6 つの処理（7 か所）を置き換えた。依頼を状態として持ち、同じ処理の中のほかの状態の更新と同じ描画に入れる（無関係な前の commit の後に処理しないため）。Page の props、既存の export、フォーカスを移す先と条件（`focusIfIdle`）は変えていない。`auth-page-parts.tsx` に export を 1 つ加えた | `registry/pages/authentication/` の `auth-page-parts.tsx`、`account-recovery.tsx`、`sign-in.tsx`、`sign-up.tsx`、`initial-setup.tsx` |
| No. 4 | 対処していない（5 章） | — |

### 検品を弱めていないこと

- 削除した検品、skip にした検品、期待値を変えた検品はない。許容誤差と制限時間は変えていない。固定の時間の待機は加えていない。
- ページのエラーの判定（`page-errors.ts` の `classifyPageErrors`、`classifyConsoleErrors`）は変えていない。ResizeObserver の報告は、従来どおり検品を失敗にする（この時点。Pages の Integration Review（08）で、条件を限って記録だけにした。7 章）。
- `openedOverlay` は、待つ条件を、実際の状態（開き終わったこと）に合わせる。その後の確認（重なりの順序、押せること、フォーカス）は同じである。
- ポインターの入力の確認は、利用者の操作（ポインターを要素の上に置く、点へ動かす）が行える状態であること、行われたことだけを確かめる。製品の状態と期待値は見ない。入力が届かない間は先へ進まないため、届かないまま成功していた確認（「ホバーしても変わらない」）は、成功しなくなる。
- 操作の前の確認は、ポインターをいまの位置へ動かす（位置を変えない移動）。ページには、その位置の `pointermove` と `mousemove` が 1 組多く届く。利用者のポインターがその場でわずかに動いた場合と同じで、ポインターの下の要素は変わらない。製品の `pointermove` の処理（Popup の `data-pointer` の設定など）は実行される。ポインターが Popup の上で止まったままの状態を確かめる検品を書く場合は、この移動を考慮する。イベントを止めることはしない（`pointer-guard.spec.ts`）。
- いまの位置がわからない場合（文書に記録を残さない操作の後、`dragTo()` の後、locator と `page.mouse` を使わない操作の後）は、操作の前の確認をしない。別の位置へ動かすことはしない。
- 失敗した操作のエラーは、従来と同じ API の名前（`locator.click` など）と、spec の行を示す（`pointer-guard.spec.ts`）。`setChecked` の失敗は、内部で呼ぶ `locator.check`（`locator.uncheck`）の名前になる。Playwright の手順の記録（トレース）の位置は、`pointer-guard.ts` を指す。
- C は、製品の側の修正である。フォーカスを移す時期が、次のフレームから、状態の更新を描画した commit の後（effect）に変わる。移す先と条件は同じである。

## 4. 再現と、対処の後の確認

負荷の再現（`preview/tests/load-simulation.ts`。環境変数を指定したときだけ動く）：

- `PREVIEW_TEST_FRAME_DELAY_MS`：ページの `requestAnimationFrame` のコールバックを遅らせる。表示の直後の状態（`data-starting-style`）が長く続く。
- `PREVIEW_TEST_TASK_DELAY_MS`：`MessageChannel` のメッセージ（React の Scheduler の描画のタスク）を遅らせる。`requestAnimationFrame` のコールバックが、描画より先に実行される。

| No. | 条件 | 対処の前（`337a53a`） | 対処の後 |
| --- | --- | --- | --- |
| 1 | フレームの遅延 30ms、desktop | 6 回中 4 回失敗（同じエラー） | 4 project × 5 回、失敗 0（`5195454`） |
| 1 | フレームの遅延 60ms、desktop | 6 回中 5 回失敗 | 4 project × 5 回、失敗 0（`5195454`） |
| 6 | フレームの遅延 120ms、4 project × 320px・390px × 5 回 | 40 回中 39 回失敗（`covered by nothing[] at 962/700` など） | 40 回中、失敗 0（30ms、60ms も 0。`5195454`） |
| 8 | タスクの遅延 20ms・50ms、desktop と mobile × 5 回 | 各 10 回中 10 回失敗（同じエラー） | 各 10 回、失敗 0（`5195454`） |
| C の同じ書き方 | タスクの遅延 20ms、認証の spec（desktop） | `pages-authentication-recheck.spec.ts`「Account Recovery: a lost resend response…」が失敗（`recovery-code` にフォーカスがない） | 認証の spec（desktop と mobile）517 件成功、失敗 0、skip 3（`useFocusAfterCommit` を最終の形にした後に実行） |
| 2、3、5 | WebKit、3 ワーカーで 3 つの検品を繰り返す。利用者の Mission Control と Space の切り替えが、実行中に起きる | 252 回中 1 回失敗（No. 5 と同じエラー。17:02:06。Space の切り替え 17:02:06.232〜06.522 と一致） | 400 回中、失敗 0。実行中（17:07:30〜17:16:13）に Mission Control 3 回（最長 19.1 秒）と Space の切り替え 1 回があり、届かなかった入力を 7 回やり直した。この実行は、操作の後の確認だけの版（途中の版）で行った。統合する版での、利用者の操作が起きている間の実行は、下の「既存の検品への影響の確認」にある |
| 3、7 | Mission Control を開閉して、表示中に操作する（2 章の B の表。対処の後は、独立したレビューの指摘を反映する前の版で実行） | `hover()` が失敗 | `hover()`、`click()` とも成功 |

既存の検品への影響の確認（負荷の再現なし）：

| 対象 | 版 | 結果 | 実行中の環境の事象と、確認の動作 |
| --- | --- | --- | --- |
| WebKit（webkit、webkit-mobile）で、`hover()` とマウスの直接の操作を使う 12 の spec（`button`、`data-display`、`data-browsing`、`feedback`、`feedback-v01`、`navigation`、`overlays`、`advanced`、`app-structure`、`app-structure-checks`、`forms`、`forms-workflows`） | `5195454` | 941 件成功、失敗 0、skip 109 | 18:53:03〜19:02:00 に、利用者の操作で Mission Control が 11 回（0.1〜3.3 秒）、ほかのアプリケーションによる Space の切り替えが 10 回起きた。操作の前の確認が 23 回、入力が届くまで待ち（最長 3.4 秒）、すべて届いた。座標が NaN の例外は 2 件（1 つの検品。操作の途中で Mission Control が始まり、Playwright がやり直した。確認済みの環境の事象として記録） |
| 同上 | `b207f68` | 941 件成功、失敗 0、skip 109 | 20:49:31〜20:57:11 に、Mission Control が 2 回（1.6 秒、2.3 秒）、Space の切り替えが 1 回起きた。操作の前の確認が 3 回待ち（最長 2.0 秒）、すべて届いた。座標が NaN の例外は 0 件 |
| WebKit で、`patterns-integration`、`pages-`、`system-account`、`integration.spec`、`pointer-guard` の spec | `5195454` | 467 件成功、失敗 0、skip 13 | 操作の前の確認が 33 回待ち、すべて届いた（`pointer-guard.spec.ts` が意図して起こすやり直しを除く） |
| 同上 | `b207f68` | 471 件成功、失敗 0、skip 13 | Mission Control と Space の切り替えはなかった。操作の前の確認が 2 回待った（最長 130ms。表示領域の大きさを変えた直後） |
| WebKit で、上の行の spec と `overlays.spec` | `4f6b576`（コードの最終の版。`b207f68` との差は、押下をやり直す前の確認だけ） | 650 件成功、失敗 0、skip 34 | 操作の前の確認が 2 回待ち、すべて届いた。座標が NaN の例外は 0 件 |
| Chromium（desktop、mobile）で、変更した spec と認証の spec | `dd78dda`（製品のコードは最終の版と同じ） | 675 件成功、失敗 0、skip 75 | — |
| `typecheck`、`preview:build`、`test:tokens`、`test:ssr` | `9550ef5`（製品のコードは最終の版と同じ） | 成功（`test:ssr` は 168 件成功） | — |

Mission Control の表示中の入力（届かない移動、座標が NaN の押下）は、全件の検品の中では起こさない（利用者の画面を操作するため）。届かない操作をやり直すことは、操作を実行しない関数に置き換えて確かめる（`pointer-guard.spec.ts`）。実際の事象での動作は、利用者の操作が起きている間の繰り返しと、Mission Control を開閉する実験（コミットしていない）で確かめた。

負荷の再現の限界：

- フレームの遅延とタスクの遅延は、`page.clock` を使う検品では使えない（遅延に使うタイマーが、止めた時計に従う。`page.clock` は `requestAnimationFrame` も置き換える）。
- タスクの遅延は、ページの中のタスクの順序を変える。React の描画が、検品の次の操作より後になるため、描画の完了を待たずに値を読む検品（`system-account-settings-harness.spec.ts` の 4 件）は、実際の負荷では起きない順序で失敗する。失敗した検品は、コードで原因（`requestAnimationFrame` と描画の順序への依存）を確かめてから、製品の不具合と判断する。
- フレームの遅延 120ms では、`integration.spec.ts` の同じ検品が、別の箇所で失敗する（Multi Select のメニューを Escape で閉じると、Dialog も閉じる。20 回中 10 回。対処の前の `337a53a` でも同じ条件で起きる）。原因は調べていない（5 章）。

## 5. 残る条件と課題

| 項目 | 状況 |
| --- | --- |
| 長い Mission Control（No. 4） | 対処していない。ポインターの入力の確認は、入力が届くまで待つ。Mission Control が検品の残りの制限時間（30 秒）より長く続くと、検品は失敗する（エラーの文は「ポインターの入力が … の間、ページに届かない」。2 章の B の長さの記録）。**全件の検品の間は、Mission Control を数秒より長く開いたままにしない** |
| 押下の途中で始まる Space の切り替え | `pointerdown` が届いた後、`pointerup` までの間（数 ms）に始まった場合は、検出しない。製品は `pointerdown` を受け取っているため、やり直すと 2 回押したことになる。60 分間の記録で、`click()` 14,347 回のうち 1 回が、この形で、成功を返したがボタンに届かなかった（2 章の B）。全件の検品の間は、Space の切り替え（別の Space のウィンドウを前面に出す操作を含む）も少ないほうがよい |
| `check()`、`uncheck()`、`dragTo()` の押下 | 操作の後の確認をしない（既に目的の状態の `check()` は、押さずに成功を返すため、区別できない）。押下が届かなかった `check()` は、Playwright が状態の変化を確かめて失敗にする |
| ポインターの位置の追跡 | 操作の前の確認は、検品の側で追跡した位置へポインターを動かす。`elementHandle` と `frame` の操作（`frame.click()` など）は追跡しない。開閉の動きの間に、ずれた座標で届いたまま成功した操作は、ずれた座標を位置として記録する。これらの後は、次の操作の前の確認が、ポインターを実際の位置と違う点へ動かす（その後の操作が、対象へ動かし直す）。検品では、どちらも使っていない／観測していない |
| 確かめられない文書 | iframe の中の要素への押下：同じ origin の iframe の中に届いた押下は、届いたものとして数える。届かなかった場合と、別の origin の iframe の場合は、確かめられないため、やり直さない。`page.setContent()` と `document.open()` で書き直した文書は、記録の処理が外れる場合がある（WebKit での動作は確かめていない。検品では使っていない） |
| 押下のやり直しの直前に届く押下 | 押下をやり直す前に、前の試行の押下が遅れて届いていないことを確かめる。その確認の後、やり直しの押下を送るまでの間（数十 ms）に届いた場合は、検出しない（2 回押すことになる）。押下が遅れて届くことは、観測していない（観測したのは、1 件も届かない場合だけ） |
| ポインターの入力の確認の対象 | 操作の前：locator の `click`、`dblclick`、`check`、`uncheck`、`hover`、`dragTo`（`setChecked` は `check` か `uncheck` を呼ぶ）。操作の後：`page.mouse.move`、`page.mouse.click`、`page.mouse.dblclick`、`locator.hover`、`locator.click`、`locator.dblclick`。`page.mouse.down`、`up`、`wheel` は、直前の移動を確かめるだけで、その操作自体は確かめない。`page.click()` など locator を使わない操作、`elementHandle` の操作、iframe の中、表示領域の外への移動、`trial` と `force` を指定した押下は確かめない。操作に渡した `timeout` は、操作の前の確認の待ち時間には適用されない（検品の制限時間まで待つ） |
| 開いている途中の Dialog の中で Combobox を開く順序の検品（**検品の範囲が減った**。08 で戻した。7 章） | この対処の前は、`integration.spec.ts`「Combobox and Multi Select inside a Dialog」が、CPU の負荷が高いときに限り、Dialog を開く動きの途中で Combobox を開いていた（その場合に ResizeObserver の報告で失敗した）。この対処で、Dialog が開き終わってから操作するようにしたため、この順序で操作する検品はなくなった。製品の側は変えていない（2 章の A）ため、利用者が Dialog の開く動きの途中（240ms）で中の Select や Combobox を開いた場合の報告は、全件の検品で検出されない。この順序を確かめる検品を加えるか、ページのエラーの扱いをどうするかは、Components の修正（メニューの幅の指定、Dialog の拡大の動き）と合わせて、Pages の Integration Review（08）で決める（Orchestrator の判断、2026-11-30） |
| No. 7 の経過 | Mission Control の表示中に押下を始めた後、選択肢が見えなくなった経過は特定できていない。操作の前の確認により、入力が届かない間は押下を始めない |
| ほかの検品の、開く動きの待ち方 | `openedOverlay` を使うのは、失敗した 2 つの検品だけである。開いた直後の Overlay の中で、幅がトリガーに従うメニュー（Select、Combobox、Multi Select）を開く検品は、同じ条件で ResizeObserver の報告が出る可能性がある |
| フレームの遅延 120ms での Escape | 4 章。全件の検品では観測していない |
| `requestAnimationFrame` でフォーカスを移すほかの箇所 | `registry/pages/authentication/sign-in.tsx` のアカウントの切り替えと、`initial-setup.tsx` の `onBlocked`：イベントの処理の中の状態の更新は、フレームのコールバックより前に描画される（独立したレビューが、コードを読んで確かめた）。`registry/pages/settings/organization-settings.tsx` の、確認の後のフォーカスの復元（193〜206 行）：権限の知らせ（`lost`）の描画より前に、フレームのコールバックが実行される場合がある（同じレビューの指摘。今回の変更の前からある。実行では確かめていない） |
| 読み上げの文の入れ直し（`useBlurAnnouncer`、プレビューの `useAnnouncer`） | 応答の処理の中から呼ぶと、文を空にする描画より前に、`requestAnimationFrame` のコールバックが実行される場合がある。前と同じ文の場合、読み上げ直されない（独立したレビューの指摘。今回の変更の前からある。実行では確かめていない） |
| `pages-settings-organization.spec.ts`「losing the edit permission while editing…」 | タスクの遅延 20ms で失敗する（`organization-lost` が表示されない）。利用者の切り替え（`signInAs`）の反映を待つ条件が、切り替えの前の表示でも成り立つためと推定する。実際の負荷で起きるかは確かめていない |

## 6. 検品を書くときの規則

1. Overlay を開いた後、中の部品を操作する前と、位置を確かめる前に、`openedOverlay(locator)` で開き終わるまで待つ。`getAnimations().length === 0` だけ、`settledBox` だけでは待たない（開く動きが始まる前にも成り立つ）。Popover（`[data-slot=popover-content]`）の中の押下も同じ（2026-12-18）。Popover は製品で `modal` を指定しておらず、文書の scroll を止めない。開く動きの途中の押下は、Playwright 1.65.1 が "not stable" でやり直すたびに文書を scroll し（規則 6）、scroll の後に Popover は位置を計算し直す。高さ（上限は `--available-height`）が変わると Popover の中の scroll が戻り、向きが変わると Popover ごと移って、中の部品が動く。PR #111 の CI（run 50172668755）の `data-display.spec.ts` の "column visibility, order, width and pinning" [mobile] では、文書が 448px scroll し、固定を外すボタンの中心が y = 24.37 のときに押す位置が決まり、その後ボタンは約 82 に動いて、何も変わらなかった。変更前のこの検品は、手元では失敗しなかった。次の値は、確かめた位置と押す時点の間に停止を入れる再現（`click({ trial: true })` の後に、止めてから `page.mouse.click` で押す。PR #114）の値である。mobile では、Popover の高さが 383.9px から 461.2px に変わり、中の scroll が 59px から 0 に戻って、ボタンが 59px 下へ動いた（押下は見出しに当たった）。desktop では、高さは 461.2px のまま変わらず、Popover の向きが right から bottom に変わって、ボタンが 52px 動いた（PR #114 の independent review）。`openedOverlay` には、Popup の要素（`data-starting-style` が付き、開く動きがある要素）を渡す。中の要素（リンクなど）を渡すと、`data-starting-style` の確認はすぐに通り、`animationsDone` も Popup の動きを待たない。`pages-foundation-harness.spec.ts` の Popover の中のリンクで待った場合、押下は開く動きの途中になり、Playwright は "not stable" で 3 回やり直して、4 回目にリンクを画面の上端へ scroll した（320×480 で文書が 77px scroll した。desktop と mobile の 10 回すべて。2026-12-18）。
2. ポインターの操作は、locator の操作（`click()`、`hover()`、`check()` など）と `page.mouse.move()`、`page.mouse.click()` を、そのまま使う。WebKit では、入力が届くことを `collectPageErrors(test)` が確かめる。`page.click(selector)` のような、locator を使わない操作は使わない（確かめられない）。`page.mouse.down()` と `up()` は、`page.mouse.move()` の直後に使う。`page.setViewportSize()` の直後のポインターの操作も、同じ確認が待つ。
3. ホバーの後の状態を待つ条件は、ホバーの前の値から変わったこと、または期待する値になったこと、にする。ホバーの前から成り立つ条件にしない。
4. 製品のコードで、状態の更新の描画の後にフォーカスを移す場合は、`requestAnimationFrame` ではなく、commit の後（effect、`useFocusAfterCommit`）に移す。
5. 単独では再現しない失敗は、負荷の再現（`PREVIEW_TEST_FRAME_DELAY_MS`、`PREVIEW_TEST_TASK_DELAY_MS`）で確かめる。
6. 一覧の候補（`getByRole("option")`）は、`click({ scroll: "none" })` で押す（Issue #67、2026-12-14）。Playwright 1.65.1 と 1.66.1 は、候補が開く動きの途中で "not stable" になって操作をやり直すと、後の試行で候補を表示領域に入れる scroll をする。Select（Base UI の既定の `modal`）、Sheet、Dialog は文書の scroll を止めているが、script による scroll は止まらない。文書が scroll すると、文書の座標で置く一覧が動くか、Floating UI が一覧の位置を置き直し、押してから離すまでの間に候補の外で離して、何も選ばずに一覧が閉じることがある。`scroll: "none"` では scroll せず、候補が表示領域の外にある間は押さずにやり直す（制限時間まで）。候補が一覧の枠（`overflow-y: auto`）の外にありうる場合（都道府県、時刻、長い選択肢の一覧。狭い画面）は、押す前に `helpers.ts` の `revealOption(option)` で、文書を動かさずに一覧の枠の中だけを scroll し、候補を枠の中央に置く。`revealOption` は開く動きの終わりを `requestAnimationFrame` で待つため、`page.clock` で時計を止めている間は使わない。site の検品（`site/tests`）は、`site/tests/reveal-option.ts` の `revealOption(option)` を使う。プレビューの枠（iframe）の中の一覧は、枠の下端で切れて一覧の中で scroll するか、枠ごとページの viewport の外へはみ出す（Gallery の枠は 1440 × 645 を 88% で表示し、720px のページの viewport の下へはみ出す）。2026-12-14 のローカルの検品では、候補が一覧の見えている部分（枠の下端で切れている）の下にあり、`scroll: "none"` の click は、ページの viewport の中で、枠の見えている部分の外の位置を押した。Playwright は "outside of the viewport" を報告せず、何も選ばれずに一覧は開いたまま残った。候補がページの viewport の外にある場合は、"outside of the viewport" で制限時間までやり直した。site の `revealOption` は、枠の中では一覧の枠だけを scroll し、候補がページの viewport の外にある場合はページの文書を scroll する（枠全体が動く。一覧が scroll を止めている枠の中の文書は動かさない）。メニューの項目（`getByRole("menuitem")`、`menuitemradio`、`menuitemcheckbox`、メニューの項目の test id）も、`click({ scroll: "none" })` で押し、ホバーは `hover({ scroll: "none" })` にする（2026-12-15）。Base UI 1.9.0 の Menu は `modal` の既定が true で、ポインターとキーで開いている間は文書の scroll を止め、メニューの外に `data-base-ui-inert` の要素を置く（タッチで開いた場合は、メニューの幅が画面の幅とほぼ同じときだけ止める）。PR #74 の CI（run 49335842650）の `data-browsing.spec.ts` の "five views" [mobile] では、表示形式のメニューの「カンバン」の click が "not stable" の後に scroll し、メニューの外の inert の要素が押す位置を覆い、次の試行では項目の枠が 391.3px 動いた後の位置を押して、何も選ばれずにメニューが開いたまま残った（trace の snapshot：文書の scrollTop は 1417 → 1198 → 1323、メニューの `data-side` は bottom → top → bottom）。`data-browsing.spec.ts` の "five views"、`overlays.spec.ts` の "Dropdown Menu in Sheet: Escape closes only the menu"、`system-account-auth.spec.ts` の "sign-out has no confirmation and is not shown as destructive" は、`helpers.ts` の `recordPress` で、押した位置と離した位置が項目の上にあること（`pressedInside`）と、`recordPress` を呼んだ時点から押した時点と離した時点まで文書の scrollTop が変わらないこと（`pressScrollTops`）を確かめる。押す操作が文書を scroll すると、選んだ結果に関係なく失敗する。Popover と Combobox は、製品では `modal` を指定しておらず（既定は false）、文書の scroll を止めない。
   - `revealOption` の限界（PR #74）：開いた一覧が 300 フレームの間に止まらなければ失敗する（手元で起きたことはない）。動かすのは、候補にいちばん近い scroll できる枠だけで、外側の枠と文書は動かさない。外側の枠が候補を隠す場合（枠が入れ子の一覧）は、`revealOption` は失敗せずに戻り、続く `scroll: "none"` の click が、押さずにやり直して制限時間で失敗する（Playwright は、候補の中央の位置にある別の要素（確かめた文書では `<html>`）が "intercepts pointer events" と記録する。PR #90 のレビューと PR #90 の一時的な検品で、desktop と webkit で確かめた）。一覧が止まった後に候補が viewport の外にある場合（一覧そのものが viewport の外にある場合を含む）は、`revealOption` が失敗する。例外の文は、実際の原因にかかわらず、原因として規則 8（一覧を開いている間に、トリガーより上の表示が変わった）を挙げる。どちらの場合も、PR #74 で変更した test では起きていない。
   - `recordPress` / `pressScrollTops` による文書の scrollTop の確認が Playwright の scroll を検出することは、Chromium（desktop と mobile）でだけ確かめた。WebKit では測っていない。Base UI の `useScrollLock` が文書の scroll を `<body>` に移す場合（`scrollbar-gutter: stable` が使えず、scrollbar が overlay でない場合）は、`document.scrollingElement.scrollTop` に scroll が現れず、この確認は scroll を検出しない。PR #74 の CI の WebKit の lane では、この確認による失敗はなかった。
7. 候補を選んだ後の確認は、選ぶ前から成り立つ条件にしない（3 と同じ考え方）。選ぶ前と同じ表示になる候補（例：取り込みの対応付けで、曖昧な列の「取り込まない」）は、選んだことで変わる別の表示で確かめる（`helpers.ts` の `expectMappingChosen`。site の `gallery-import-job-locale.spec.ts` も、同じ確認を書く）。選べない候補を押して何も変わらないことを確かめる場合は、押した位置と離した位置が、その時点の候補の枠の中にあったことも記録して確かめる（`advanced.spec.ts` の "maximum count disables other options and explains why"）。メニューの項目も同じで、押した後の確認を、押す前から成り立つ条件にしない。例：表示形式を切り替えた後に、選択中のレコードの表示が変わらないことだけを確かめると、切り替わらなくても成り立つ。メニューが閉じたことと、トリガーの表示（`表示形式：カンバン`）で確かめる（`data-browsing.spec.ts` の "five views"）。ホバーした項目の色を比べる場合は、先に `data-highlighted` を確かめる（`overlays.spec.ts` の Dropdown Menu の "tokens"）。
8. 一覧を開いている間に、一覧の上の表示が出たり消えたり、高さが変わったりしないようにしてから開く。候補を押してから離すまでの間に一覧が動くと、`scroll: "none"` でも候補が選ばれない（2026-12-14 のローカルの検品の `pages-data-management-flow.spec.ts` の [webkit]。trace の、候補を押した時点の snapshot に会社名の確認中の行があり、押した後の snapshot にない）。製品の表示が、操作の途中で配置を変える場合は、test で待たずに製品を直す（例：会社名の重複の確認中の行。#66 で、確認中と結果を入力欄の中とラベルの行に示し、配置を変えないようにした。`pages-data-management-forms.spec.ts` の、確認の状態が変わる間に候補を押し続ける test が確かめる）。読み込みの後に高さが変わるのが正しい表示の場合は、一覧を開く前に読み込みの終わりを待つ。例：分析の画面では、トリガーより上の領域が読み込み中の間に一覧を開くと、読み込みの後に領域の高さが変わり、トリガーと一覧が viewport の外へ動く（Select は文書の scroll を止めているため、戻らない）。一覧を開く前に、領域の `data-status` が `loading`、`idle`、`refreshing` でなくなるのを待つ（`data-analysis.spec.ts` の `regionsSettled`）。`revealOption` は、一覧が止まった後も候補が viewport の外にある場合に、この規則を示して失敗する。
9. Toast の並びに重なる要素や、Toast の並びが動いて重なりうる要素は、Toast の並びが動いている間に押さない。押す前に、次のどちらかで、押す要素に Toast が重ならないようにする（2026-12-15、2026-12-17 に改めた）。Toast の並びは、狭い画面（40rem 未満）では下の全幅、それ以上（desktop と webkit の project を含む）では右下の 22.5rem を覆う。新しい通知が出ると、上の通知は `transform` の動き（180ms）で上へ動き、閉じる動きの間の通知（`data-ending-style`。透明になる途中）も押す位置を覆う。押してから離すまでの間に押す位置の要素が変わると、mousedown と mouseup の対象が分かれるか、両方が通知になり、押した要素の click は発生しない。Playwright 1.65.1 と 1.66.1 は押す位置の要素を最初のイベント（pointerdown）でしか確かめないため、その後に対象が変わっても失敗を報告しない。(a) 通知の内容を確かめない検品では、`helpers.ts` の `closeToasts(page)` で Toast を上（古いもの）から閉じ、すべてが DOM から外れるまで待つ（下から閉じると、上の通知が下へ動き、次に押す閉じるボタンや下の内容の上を通る）。利用者も、通知に覆われた要素は、通知を閉じるか、文書をスクロールしてから押す。(b) 通知を確かめる検品（表示上限など、通知を閉じられない検品）では、`toastsSettled(page)` で Toast の並びが動き終わるまで待ち、`scrollAboveToasts(locator)` で要素を通知の並びの上までスクロールしてから押す（`feedback-v01.spec.ts` の Toast limit）。押す要素に Toast が重なっていないことは `toastsOver(locator)` で、押したときと離したときのイベントが要素に届いたことは `recordPress` と `pressedOnTarget(page)` で確かめる。回帰の検品は、通知に覆われていた位置や、覆われた中央を `page.mouse` で押して、その test から閉じる手順やスクロールの手順を除くと押下が通知に届く（`pressedOnTarget` が `[false, false]`）ようにする（Playwright の locator の操作は、止まった通知の重なりを見つけてスクロールし、やり直すため、locator で押すと、それらの手順がなくても通ることがある）。Toast の中のボタン（操作、閉じる）を押す場合は、この規則の対象ではない。重なりは要素の枠で確かめる（押す位置が通知の間のすき間にあっても、枠が重なれば対象）。通知の文言の折り返しは、CI（Linux）とローカル（macOS）で異なる（Confirmation の失敗の通知の高さは、CI で 174px、ローカルの WebKit で 153px）。ローカルで重ならなくても、CI では重なることがある。経緯：PR #95 の CI（run 49471997887）の `forms-workflows.spec.ts` の Confirmation の undo の test [webkit-mobile]（393×659）では、アーカイブ済みの一覧の「元に戻す」の中央が、成功の通知と失敗の通知の間の 8px のすき間にあり、失敗の通知の表示の直後（成功の通知が上へ動く動きの終わりの間）に押して、ボタンの click は発生しなかった（事実）。trace の snapshot では、押す間に通知の `data-expanded`（Base UI がポインターの出入りで付け外しする）が外れて付き直した。押す間にポインターが通知に入り、mousedown と mouseup の対象が分かれたと推測しているが、trace にイベントごとの対象の記録はなく、Playwright の確認が通ったうえで押下が失われる場合は、ローカルでは再現していない（推測）。ローカルで失敗の通知の高さを CI と同じ 174px にして同じ配置を作り、失敗の通知が DOM に入ってから 0〜120ms の間に同じ位置を `page.mouse` で押すと、16 回すべてで mousedown が通知に届き（4 回は mouseup だけがボタンに届いた）、ボタンは押されなかった。160ms 以降の 24 回は、すべて押された。同じ競合は `feedback-v01.spec.ts` の Toast limit にもあった（412×839。3 件目の通知の表示から 92ms 以降の押下が、最も上の通知に届いた。PR #97 の independent review）。

全件の検品の失敗を調べるとき：`PAGE-ERRORS` の `non-finite-event` の記録は、その時刻に Mission Control が表示されていたことを示す。ログの `POINTER-GUARD` の行（入力が届かず、やり直した操作）は、Mission Control、Space の切り替え、表示領域の大きさの変更の直後のいずれかで出る。確認の仕組みの検品（`pointer-guard.spec.ts`）は、この行を意図して出す（WebKit の project ごとに十数行）。`summary.jsonl` の `pointerGuard` の件数は、この検品の行を除いて数える。Mission Control と Space の切り替えの時刻は、次で確かめられる（Dock の記録は、約 1 時間半で消える）。

```sh
log show --start "2026-11-30 16:06:00" --end "2026-11-30 16:36:30" --style compact \
  --predicate 'process == "Dock" AND (category == "missioncontrol" OR subsystem == "com.apple.dock.spaces")'
```

## 7. ResizeObserver の通知の扱い（Pages の Integration Review。2026-12-01）

5 章で残した「開いている途中の Dialog の中で Combobox を開く順序」と、ページのエラーの扱いを、Integration Review（08）で決めた。Orchestrator の承認（2 回。2 回目は、実測に合わせた条件の修正）を受けている。

### 判断

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| Components の修正 | 行わない。Registry & Gallery へ引き継ぐ | 報告を止めるには、(a) メニュー（Select、Combobox、Multi Select）の幅を、トリガーの見た目の幅ではなくレイアウトの幅に合わせる、(b) Dialog、Alert Dialog、Popover の拡大の動きをやめる、のどちらかが必要である。いずれも確定した Components の外観か動きの変更になる |
| ページのエラーの分類 | 条件をすべて満たす報告だけを、失敗にせず、記録、注記（`resize-observer-notification`）、件数（`summary.jsonl` の `pageErrors.resizeObserver`）に残す | 報告は、製品のコードの例外ではない（`ErrorEvent.error` が null）。通知は次のフレームに持ち越されるだけである。利用者への影響（動きが終わった後の幅、位置、選択）は、下の検品で確かめる |
| 開く途中の順序の検品 | 戻した（`preview/tests/overlay-opening-order.spec.ts`） | PR #14 で、この順序で操作する検品がなくなっていた |

### 実測（2026-12-01）

外側の開く動き（CSS の transition）を Web Animations の `pause()` で途中に止め（拡大の途中であることを `scale` で確かめる）、中のメニューを開いてから再開した。CPU の負荷に頼らず、毎回、動きの途中で開く。

| 組み合わせ | desktop | mobile | webkit | webkit-mobile |
| --- | --- | --- | --- | --- |
| Dialog の中の Combobox | 報告あり | 報告あり | 報告あり | 報告あり |
| Dialog の中の Multi Select | 報告あり | 報告あり | 報告あり | 報告あり |
| Dialog の中の Select | 報告あり | 報告あり | 報告あり | 報告あり |
| Popover の中の Select | 報告あり | 報告あり | 報告あり | 報告あり |
| Alert Dialog（ConfirmActionDialog。Data List の一括の担当者の変更）の中の Select | 報告あり | 報告あり | 報告あり | 報告あり |

20 件すべてで報告が出た。記録の内容（事実）：

- window の `error`：文言は `ResizeObserver loop completed with undelivered notifications.` と完全に一致。`ErrorEvent.error` は null（stack なし）。`filename` は空ではなく、発生した時点の文書の URL（例 `http://localhost:5488/#/dialog`）、行と列は 0。Chromium と WebKit で同じ。
- WebKit（webkit、webkit-mobile）は、同じ報告を Playwright の `pageerror` としても出す（文言は同じ、stack は空文字。window の `error` と対になる）。Chromium は出さない。
- Alert Dialog の中の Select では、外側の Overlay が記録に入らなかった。Registry の `ConfirmActionDialog` が、`AlertDialogContent` の `data-slot` を `confirm-action-dialog` に上書きしており、記録の選択子（`[data-open][data-slot$=content]`）に一致しないためである。
- Vite の開発サーバーの出力に、`[vite] (client) [Unhandled error] Error: ResizeObserver loop completed…` が出る（Vite のクライアントが、ページの error を開発サーバーへ送る）。`summarize-log.mjs` の判定の対象（HMR の更新、再読み込み、依存の再最適化）ではない。

最初に承認された条件（filename が空、pageerror は失敗）は、この記録と一致しなかったため、条件を広げずに止め、実測に合わせた最小の修正を承認を受けて加えた。

### 条件（`preview/tests/page-errors.ts` の `isResizeObserverNotification`。条件を広げない）

1. window の `error` で、文言が完全に一致する。
2. 実際の `ErrorEvent.error === null` を記録した `errorIsNull` が true で、stack がない。`filename` は、空か、記録した時点の文書の URL（記録に加えた `href`）と完全に一致し、行と列が 0。
3. 発生した時点に開いていた Overlay の記録に、幅がトリガーに従うメニュー（`select-content`、`combobox-content`、`listbox`）と、外側の Overlay（`dialog-content`、`alert-dialog-content`、`confirm-action-dialog`、`popover-content`、`sheet-content`、`drawer-popup`）の両方がある。
4. WebKit の `pageerror` だけが対象。文言が完全に一致し、stack が空文字で、1〜3 を満たして受け入れた window の `error` と、Node の受信時刻で 50ms 以内に対になるものだけ。一度対にした window の `error` は消費し、ほかの pageerror に再使用しない。離れた window error の件数で追加例外を免除しない（座標が NaN の事象も同じ一対一対応）。

`unhandledrejection`、ほかの文言、ほかの URL の `filename`、0 でない行と列、stack のある報告、単独の `pageerror`、Overlay の条件を満たさない記録（メニューだけ、外側だけ）は、従来どおり失敗にする。window error にはブラウザの種類と版の条件を付けない。pageerror の免除は WebKit に限定する。

記録の変更：開いている Overlay の記録の選択子に `[data-open][role=dialog]` と `[data-open][role=alertdialog]` を加えた（`data-slot` を上書きした Dialog を記録するため）。Overlay の記録は、この分類にだけ使う（ほかの分類と判定は、記録した Overlay を見ない）。window の `error` の記録に `href`（その時点の `location.href`）を加えた。

### 検品を弱めていないこと

- 失敗にしないのは、上の 4 つの条件をすべて満たす記録だけである。条件を満たさない同じ文言は失敗のままである（`page-errors.spec.ts` の「anything that does not meet every condition still fails」と「WebKit's paired pageerror…」：文言違い、文言の追加と欠落、stack あり、空でない stack、スクリプトの filename、別の URL の filename、記録した URL がない、0 でない行、0 でない列、メニューだけ、外側だけ、Overlay なし、Overlay の記録なし、Tooltip、同じ文言の unhandledrejection、単独の pageerror、stack のある pageerror、stack の欄のない pageerror、時刻が離れた pageerror、件数を超えた pageerror、受け入れなかった window の error の隣の pageerror、別の文言の pageerror）。
- 同じ検品の中のほかの例外は、受け入れた報告があっても失敗にする（「an accepted notice does not hide another error」）。
- 受け入れた報告は、`PAGE-ERRORS` の行の `resizeObserver`、注記、`summary.jsonl` の `pageErrors.resizeObserver` に残る。全件の検品の報告では、内部の各回の件数を示す。
- 開く途中の順序の検品を加えた（それまでは、この順序の検品がなかった）。検品は、動きが終わった後のメニューの幅がトリガーの幅（最小幅より狭い場合は最小幅）と 1px 以内で一致すること、メニューがトリガーの上か下に 0〜16px の間隔で接していること、選べて、選んだ値が反映されることを確かめる。
- 削除した検品、skip にした検品、期待値を弱めた検品はない。許容誤差と制限時間は変えていない。

### 残る課題

| 事項 | 状況 |
| --- | --- |
| Components の修正（メニューの幅の決め方、外側の拡大の動き） | Registry & Gallery へ引き継ぐ |
| 動きの途中のフレームの見た目 | 目視では確かめていない（動きが終わった後の状態だけを検品で確かめている） |
| 閉じる側の順序（一覧が閉じる動きの途中で Dialog を閉じる） | 記録の時点で `data-open` が外れている場合は、条件 3 を満たさず、従来どおり失敗になる。既存の検品は、一覧が閉じてから閉じる順序である |

### 独立レビューで見つかった条件漏れの修正

5486868 は stack の有無だけでは null を判別できず、件数制限だけでは一対一にならず、Chromium の pageerror も受け入れていた。実際の ErrorEvent を null・stackなしオブジェクト・文字列・Error で記録する試験、離れた window error がある負例、Chromium/Firefox の pageerror の負例を追加した。50ms、文言、stack、filename/行列、Overlay、記録・注記・集計は維持した。非有限座標の対応も既存の一対一条件を厳密にした（許容対象は増やさない）。限定実測は [修正記録](integration-review-fixes.md)。
