# Popover

今の操作に関係する補足の情報や、小さな複合操作を、画面を移らずに表示する。

| | |
| --- | --- |
| 実装 | [`registry/components/ui/popover.tsx`](../../../registry/components/ui/popover.tsx) |
| 元にした実装 | shadcn/ui の Popover（Base UI 版） |
| 依存 | `@base-ui/react`、[`cn()`](../../../registry/lib/utils.ts) |
| 状態 | v0.1 確定 |

## 1. Purpose

ユーザーが、今の作業を中断せずに、関係する情報を確かめたり、いくつかの条件を選んだりできるようにする。

## 2. Usage

- 一覧の絞り込み、担当者の連絡先の確認など、数個の条件や操作をまとめるときに使う。
- Button、Input、Checkbox、Select を置ける。Tooltip と違い、中で操作できる。
- 長いフォームや複雑な操作には使わない。外側のクリックで閉じるため、入力が失われやすい。[Dialog](dialog.md) か専用のページにする。
- 実行する操作を選ぶだけなら [Dropdown Menu](dropdown-menu.md) を使う。
- 短い補足を読むだけなら [Tooltip](tooltip.md) を使う。ただし Tooltip はタッチ操作では開かないため、タッチ端末で必要な補足は画面に文字で書くか、Popover にする。

## 3. Anatomy

| 部分 | 値 | トークン |
| --- | --- | --- |
| 面（`PopoverContent`） | 角丸 12px、余白 16px、1px の `border`、`popover`、影 | `rounded-md`、`p-4`、`border-border`、`bg-popover`、`shadow-popover` |
| 幅 | 内容に合わせる。画面の空きと 360px の小さい方を上限にする | `w-max`、`max-w-[min(var(--available-width),22.5rem)]` |
| 高さ | 画面の空きを上限にし、超えると中をスクロールする | `max-h-(--available-height)` |
| トリガーとの間隔 | 4px | `sideOffset={4}` |
| タイトル（`PopoverTitle`） | 16px、600 | `text-body font-semibold` |
| 説明（`PopoverDescription`） | 14px、`muted-foreground` | `text-ui` |
| 部分の間隔 | 16px | `gap-4` |
| 開閉 | 180ms、透明度と大きさ（95% から） | `duration-(--duration-normal)` |

- 幅を決めたい場合は、`className` に `w-80` などを渡す。上限は残る。
- 閉じるボタンは原則として置かない。中に「閉じる」を置く場合は `PopoverClose` を使う。

```tsx
<Popover>
  <PopoverTrigger render={<Button variant="outline" size="sm" />}>
    <ListFilter />
    絞り込み
  </PopoverTrigger>
  <PopoverContent align="start" className="w-80">
    <PopoverHeader>
      <PopoverTitle>絞り込み</PopoverTitle>
    </PopoverHeader>
    {/* Checkbox、Select など */}
    <div className="flex justify-end gap-2">
      <Button variant="ghost" size="sm">条件をリセット</Button>
      <Button size="sm">適用</Button>
    </div>
  </PopoverContent>
</Popover>
```

## 4. Variants

| props | 既定 | 内容 |
| --- | --- | --- |
| `side` | `bottom` | 開く向き。空きが足りないときは反対側に開く |
| `align` | `center` | トリガーに対する位置。shadcn/ui と同じ既定。左端をそろえる場合は `start` |
| `sideOffset` | 4 | トリガーとの間隔 |
| `collisionPadding` | 8 | 画面の端から空ける距離 |
| `anchor` | トリガー | 位置を合わせる要素。トリガーがなく、製品が `open` で開く場合に渡す（例：止めた操作を押したときに理由を示す `useBlockedPress`。[Permission States](../patterns/permission-states.md#一時的な理由)） |

## 5. Behavior

| 操作 | 動き |
| --- | --- |
| 押す、Enter、Space | 開き、フォーカスを中の最初の操作できる要素に移す |
| Tab | 中の要素を順に移る |
| Escape | 閉じ、フォーカスをトリガーに戻す |
| 外側のクリック | 閉じる |

- 非モーダル。背景を暗くせず、背景のスクロールも止めない。
- 中のスクロールが端に達しても、ホイールとタッチのスクロール（Chromium ではキーボードのスクロールも）を文書に続けない（`overscroll-behavior: contain`、`overscroll-contain`。Combobox、Command、Dialog、Drawer、Sidebar、Sheet のスクロールする領域と同じ）。文書がスクロールすると、Popover は位置を計算し直し、高さ（上限は `--available-height`）、中のスクロールの位置、向きが変わるため。Popover の外でのスクロールは止めない。
  - 加えて、開いている間は、Popover の上で始まったホイールとタッチのスクロールを、Popover の中にその向きへスクロールできる要素がない場合（スクロールする範囲がない、または動かす向きの端に達している）にスクリプトで止める（v0.1.2 から。[`registry/hooks/use-overscroll-contain.ts`](../../../registry/hooks/use-overscroll-contain.ts) の `useOverscrollContain`。Dropdown Menu、Select、Combobox と共通）。macOS の WebKit が、範囲がない Popover で CSS の指定を扱わない（下の制限）ためである。中にスクロールできる要素がある場合は止めず、中がスクロールする。Popover の外で始まった操作には関わらない。登録は Positioner の要素に付け、Popover が閉じて要素が外れると外す。`wheel` と `touchmove` は既定の動作を止めるため `passive: false` で登録する（Popover の要素だけ。文書全体には登録しない）。2 本以上の指の操作（拡大と縮小）と、Ctrl とホイール（ブラウザーの拡大と縮小）は止めない。キーボードのスクロールは対象外。
  - スクリプトは、スクロールが始まる前のイベントだけを止められる（ブラウザーがスクロールを始めた後のイベントは止められない）。中のスクロールの途中で端に達した場合は、CSS（`overscroll-contain`）が文書に続けない。そのため、CSS の指定も残す。
  - 調べる要素：イベントの合成された経路（`composedPath()`）のうち、Popover の Positioner までの要素。開いた shadow root（`mode: "open"`。Web Components の部品など）の中でスクロールする要素も含む（Positioner のリスナーでは `event.target` が shadow host に置き換わるため、経路で調べる）。要素の判定と computed style は、その要素の文書で行うため、別の文書（iframe など）に Portal した Popover でも同じに判断する。横のスクロール、右から左の向き（`direction: rtl`）、文字の入力欄（`overflow` の値によらず横にスクロールする）、一覧のボックス（`size` が 2 以上、または `multiple` の `select`。`overflow` の値によらず縦にスクロールする）も扱う。一覧のボックスは、WebKit が computed の `overflow-y` を `visible`（author が `hidden` を指定した場合は `hidden`）と返すが、ホイールでスクロールする（Chromium は `scroll` と返す）。手元の計測（Playwright 1.65.1。内容が収まる Popover の中の 30 項目の一覧のボックスの上端で、下へ 60px のホイール）：v0.1.1 の版では、macOS と Linux の WebKit で 54px、Chromium で 60px スクロールした。`overflow` だけで判断した版（PR #133 の a45fbeaf）では、WebKit で 0px だった（delta review の R1）。v0.1.2 では v0.1.1 と同じで、文書はどれも動かなかった。`textarea` は、どのエンジンも computed の `overflow-y` がホイールの動きと合う（既定と author の `visible` は `auto` でスクロールし、`hidden` はスクロールしない）ため、例外にしない。カスタマイズできる `select`（`appearance: base-select`）は、選択肢を一覧（`::picker(select)`）に表示する。一覧は疑似要素で、経路に含まれず、スクリプトからスクロールの位置を読めない。そのため、一覧が開いている間（`select` が `:open` に合う間）は、その `select` を経路に含むホイールとタッチを止めず、ブラウザーに任せる（v0.1.1 と同じ。`:open` を扱わないエンジンでは、開いていないとみなす）。手元の計測（Playwright 1.65.1 の Chromium と WebKit。macOS の build と CI の Linux の build。どれも一覧をページの中に開いた。内容が収まる Popover の中の 40 項目の `select`、一覧の高さの上限 160px）：一覧の上端で下へ 60px のホイールで、一覧が 60px スクロールし、文書は動かなかった。Chromium の指（Pixel 7 のエミュレーション、CDP で上へ 120px）では、一覧が 105〜122px スクロールした。PR #133 の b5783f9e の版は、一覧の上の操作を止め、どれも 0px だった（delta review 2 の P1）。一覧の端に達した後の操作は、v0.1.1 と同じく文書に続く（一覧は Popup のスクロールの連なりの外にあり、Popup の `overscroll-contain` は効かない）：下端で下へ 60px のホイールで、文書が 60px スクロールした（Chromium と WebKit、macOS と Linux。上端で上へのホイールは Chromium の macOS の build で −60px）。指では、文書が 105px スクロールした計測と、動かなかった計測があった。ページの作者が `::picker(select)` に `overscroll-behavior: contain` を指定すると、端の操作で文書と一覧はどれも動かなかった。
  - 向き：ホイールの横と縦の量（`deltaX`、`deltaY`）と指の動きのうち、大きい方の向きだけで判断する（トラックパッドの縦のスクロールには小さな横の成分が入るため）。斜めの操作で、大きい方の向きにスクロールできる要素がない場合は、小さい方の向きにスクロールできる要素があっても止め、その要素も動かない。PR #133 の delta review の計測（内容が収まる Popover の中の横にスクロールする要素の上で、横 30px、縦 60px のホイール）：v0.1.1 の版では要素が横に 30px 動き、v0.1.2 では止めて要素は動かなかった。文書はどちらも動かなかった。
  - 数値の入力欄：Chromium は、フォーカスのある数値の入力欄（`type="number"`）の上のホイールで、値を増減する（ホイールの既定の動作）。入力欄はスクロールしないため、Popover の中にその向きにスクロールできる要素がなければ、スクリプトはこのホイールも止め、値は変わらない（v0.1.2 から。v0.1.1 では変わった）。キーボード（矢印キーと文字の入力）はスクリプトの対象外で、変わらない。macOS の WebKit は、このホイールで値を変えず、止めなければ内容が収まる Popover の上で文書がスクロールする。そのため、数値の入力欄を例外にしない。手元の計測（Playwright 1.65.1。内容が収まる Popover の中の、フォーカスした値 5 の入力欄の上で、上へ 60px のホイール）：v0.1.1 の版では、Chromium は値が 6 になり文書は動かず、macOS の WebKit は値が 5 のまま文書が 60px スクロールし、Linux の WebKit はどちらも変わらなかった。v0.1.2 では、どのエンジンも値と文書は変わらなかった。長い Popover では、向きによって結果が違う。PR #133 の delta review 2 の計測（Chromium、macOS と Linux。画面の高さ 300px で範囲 150px の長い Popover が上端にあり、フォーカスした値 5 の入力欄の上で、60px のホイールを上、下、下の順に回した）：v0.1.2 では、上へのホイールは Popover が上へスクロールできないため止め（値は 5 のまま）、下への 2 回は Popover が下へスクロールできるため止めず、Chromium が値を 4、3 に変えた（Popover は動かなかった）。v0.1.1 の版では 6、5、4 だった。1 行の `select` は、どのエンジンもホイールで値を変えなかった。
  - 制限：閉じた shadow root（`mode: "closed"`）の中は Positioner から見えない。その中でスクロールする要素は調べられず、Popover の中のほかの部分（Positioner から見える要素と Popup 自身）がその向きにスクロールできない場合は、その要素の上のホイールとタッチのスクロールも止める（その要素はスクロールしない。v0.1.1 まではスクロールした）。内容が収まる Popover と、その向きの端に達した長い Popover がこれに当たる。長い Popover がその向きにスクロールできる間は止めず、中の要素がスクロールする。PR #133 の delta review の計測（Playwright 1.65.1。Chromium、macOS の WebKit、CI の Linux の WebKit の build。閉じた shadow root の中の範囲 340px の要素の上で 60px のホイール）：内容が収まる Popover と、下端に達した長い Popover では 0px（v0.1.1 の版では 60px）、下端の 30px 手前の長い Popover では 60px。文書はどれも動かなかった。
  - タッチの向き：直前に受け取ったタッチのイベントの 1 本目の指（`touches[0]`）の位置と比べる。指が触れる、動く、離れる（`touchend`、`touchcancel`）たびに位置を読み直すため、2 本の指の操作の後に 1 本の指が残った場合も、その指の直前の位置と比べる。前の位置を持たない指（Popover の外で先に触れていた指が離れた後の移動。その `touchend` は Popover に届かない）の最初の 1 回は、向きが分からないため止めない。
  - 検品：`preview/tests/overlays.spec.ts` の `Overlay scroll containment (Popover, Dropdown Menu)` の、内容が収まる Popover の中の縦、横、右から左の要素と入力欄（合成したイベントの判断と、desktop の実際のホイール）、一覧のボックス（`size` と `multiple`）、範囲のある `overflow: hidden` の要素（両方の向きで止める）、カスタマイズできる `select` の開いた一覧（合成したイベントの判断、desktop の project の実際のホイール（cancelable で届くこと）、Chromium の mobile の指、一覧が開いている間の兄弟の要素を止めること）、Ctrl とホイール、2 本の指、指の本数の変化、開いた shadow root、別の文書（iframe）に移した Popover の検品。
  - 2026-12-18 の手元の計測（Playwright 1.65.1。Popover の上でホイールを 120px ずつ 8 回）：指定がない場合、文書は 600〜960px スクロールした（中にスクロールする範囲がある場合は、中が端に達した後）。指定した後は、Chromium（1280×900、1280×300、Pixel 7 のエミュレーション）で 0px だった。Chromium のタッチのスクロール（Pixel 7 のエミュレーション、内容が収まる Popover の上で指を上へ 200px。CDP の `Input.dispatchTouchEvent`）は、指定がない場合は文書が 185〜264px スクロールし、指定した後は動かなかった。
  - キーボード：Chromium では、Popover の中にフォーカスがある間のキーボードのスクロール（PageDown、ArrowDown、End など）も、Popover が端に達した後（内容が収まる場合は最初から）は文書に続かない。WebKit（Safari）では変わらず、文書がスクロールする。Popover 自身のスクロールは変わらない。この指定の効果で、上の部品と同じ扱いとする。
    - PR #117 の independent review の計測（overlays の `popover-filter`、中のチェックボックスにフォーカス）：Chromium で指定がない場合、内容が収まる Popover では PageDown で文書が 689px スクロールした。中に範囲がある Popover（113px）では、PageDown で Popover が 0 → 113 にスクロールした後、PageDown で 262px、ArrowDown で 40px、End で 987px スクロールした。指定した後は、どれも 0px（Popover の 0 → 113 は同じ）。WebKit は指定の有無で変わらなかった（内容が収まる場合、PageDown で 662px）。
  - v0.1.1 までの制限（v0.1.2 で上のスクリプトを加えた）：macOS の WebKit（Safari）は、中にスクロールする範囲がない Popover（内容が収まる場合）では `overscroll-behavior` を扱わず、Popover の上のホイールで文書がスクロールした（1280×900 で 960px。Playwright の macOS の WebKit の build）。中にスクロールする範囲がある場合（1280×300）は、文書は動かなかった。CI の Linux の WebKit の build は、範囲がない要素でも `overscroll-behavior` を扱う（PR #128 の independent review の計測）。そのため、CI の検品は、CSS の指定だけではこの制限を検出できない。
  - v0.1.2 の検品の結果（2026-12-21 の手元の計測。Playwright 1.65.1。`preview/tests/overlays.spec.ts` の `Overlay scroll containment (Popover, Dropdown Menu)`。タップで開いた `popover-filter` の上で、120px のホイールを下へ 3 回、上へ 3 回）：スクリプトのない版（7bdf6fa8）では、CSS の指定のままで、macOS の WebKit の文書が下へ 360px スクロールした（Chromium と Linux の WebKit は 0px）。Popup の CSS の指定を外した状態では、Chromium（1280×900 と Pixel 7 のエミュレーション）、macOS の WebKit、Linux の WebKit（CI と同じ build を Docker の Playwright の server で動かした）のどれでも 360px スクロールした。スクリプトを加えた後は、どの場合も 0px だった。CSS の指定を外し、Pixel 7 のエミュレーションの Chromium で指を上へ 200px 動かすと、スクリプトのない版では文書が 253px スクロールし、加えた後は 0px だった。画面の高さ 300px の長い Popover は、加えた後も中が両端までスクロールし、端の向きの操作で文書は動かなかった（CSS の指定を外した状態のスクリプトのない版では、ホイールで 240px、指で 85px）。Popover の外で始まったホイールと指の操作は、加えた後も文書を 100px 以上スクロールした。上の 1280×900 の検品（`a wheel inside does not scroll the page (fits)`）も、WebKit を除かずに確かめる（スクリプトのない版では macOS の WebKit で 662px）。
  - iPhone の Safari：タッチのスクロールも、同じスクリプトが止めると考えられる（推測）。Playwright は WebKit にタッチのスクロールを送れないため、WebKit では、合成した `touchmove` の既定の動作をスクリプトが止めること（Popover の中でその向きにスクロールできない場合だけ）を確かめた。実際のスクロールは、iPhone では確かめていない。
  - 縦と横の両方に効く（`overscroll-contain`。上の部品と同じ）。Popup は `overflow-y: auto` のため `overflow-x` も `auto` になり、横もスクロールの領域になる。そのため、Popover の上の横のスクロール（Shift とホイール、トラックパッドの横の動き）は文書に続かず、ポインターが Popover の上にある間は、ブラウザーの横のスワイプによる戻る・進むも起きない（CSS Overscroll Behavior の仕様で、`contain` はスクロールの連鎖とナビゲーションを止める。計測していない）。
  - Popover の中の要素でスクロールさせる場合（中の要素に `max-h-*` と `overflow-y-auto` を付ける構成）は、その要素にも `overscroll-contain` を付ける。中の要素が端に達した後のスクロールは Popup に移る。Popup にスクロールする範囲がない場合、v0.1.1 までは、macOS の WebKit は上の制限により Popup の指定を扱わず、文書がスクロールした。v0.1.2 からは、中の要素が端にある状態で始めた操作はスクリプトが止める。中の要素のスクロールの途中で端に達した場合はスクリプトが止められないため、中の要素の `overscroll-contain` が必要である。Registry では、分析の絞り込みの一覧（`analytics-parts.tsx` の `analytics-filter-fields`）と通知センターの一覧（`notification-center.tsx` の `notification-scroll`）が付けている。通知センターの一覧のように Popover の外（ページの中）にも置く要素には、Popover の中だけに付ける（`in-[[data-slot=popover-content]]:overscroll-contain`）。ページの一部のスクロールの領域に付けると、Chromium は範囲がない要素の指定も扱うため、内容が収まる一覧の上のホイールで文書が動かない（[Notifications](../patterns/notifications.md)）。
    - 2026-12-18 の手元の計測（1280 幅で高さ 900、700、500、ホイールを 120px ずつ 10 回）：中の要素に指定がない場合、WebKit では文書がスクロールした（分析の「その他の条件」で 98 → 969〜1178、通知センターで 2673 → 3514〜3754）。中の要素に指定した後は、WebKit でも文書は動かなかった。Chromium は、Popup に指定がある状態で、中の要素の指定の有無によらず文書が動かなかった（通知センターの Popup は `overflow-hidden`。Popup に指定がない状態では計測していない）。
    - 中の要素にもスクロールする範囲がない場合（内容が収まる場合）は、v0.1.1 までは、上の制限と同じく、macOS の WebKit では文書がスクロールした。v0.1.2 からはスクリプトが止める。PR #117 の independent review が、アプリの部品を含まないページで計測した：範囲 0 で `overscroll-behavior: contain` の外の要素（`overflow: auto` と `hidden` の両方）の中に、範囲 0 の要素を置き、その上でホイールを 120px ずつ 6 回送ると、WebKit では中の要素の指定の有無によらず文書が 720px スクロールした（Chromium は 0px）。中の要素に範囲がある場合（3px、50px）は、中の要素の指定で WebKit も 0px になった。
  - 検品：`preview/tests/overlays.spec.ts` の `a wheel inside does not scroll the page`（fits、scrolls。v0.1.2 から fits も WebKit で確かめる）と `a touch scroll inside does not scroll the page`（Chromium のタッチの画面）。スクリプトは `Overlay scroll containment (Popover, Dropdown Menu)` の検品（内容が収まる Popover のホイールとタッチ、Popup の CSS の指定を外した状態、長い Popover の中のスクロールと端、合成した `touchmove`、Popover の外の操作）。中の要素の指定は、`pages-analytics-comparison.spec.ts` の `a wheel over the filter list in a Popover does not scroll the page` と `system-account-notifications.spec.ts` の `a wheel over the list in the Popover does not scroll the page`（どちらも WebKit で、指定がない場合に失敗する）。
- 中で Select を開いた場合、Escape は Select だけを閉じる。
- 画面の端では、はみ出さないように位置と向きを変える（Base UI）。
- 動きを減らす設定では、大きさを変えず、透明度だけで開閉する。

## 6. Anti-patterns

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| 長いフォームを入れる | 外側のクリックで入力が失われる。画面からはみ出す | Dialog か専用のページにする |
| 1 文の補足だけを入れる | 開く操作が必要になり、負荷が増える | 画面に文字で書くか、Tooltip |
| 実行する操作の一覧だけを入れる | Dropdown Menu のキー操作（↑↓、文字の入力）が使えない | Dropdown Menu を使う |
| Popover の中から、さらに Popover を開く | どこまで閉じたのかわからなくなる | 1 段にまとめる |
