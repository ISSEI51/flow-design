# Select

選択肢から 1 つを選ぶ。Flow Design の単一選択の標準。

| | |
| --- | --- |
| 実装 | [`registry/components/ui/select.tsx`](../../../registry/components/ui/select.tsx) |
| 元にした実装 | shadcn/ui の Select（Base UI 版） |
| 状態 | v0.1 確定 |

## 1. Purpose

ユーザーが、選んだ結果を 1 つの欄で確認しながら、1 つの選択肢を選べるようにする。

## 2. Usage

- 単一選択には、選択肢が 2 つでも Select を使う（[forms.md](forms.md#単一選択は-select-を優先する)）。
- 選択肢の数だけを理由に Radio Group へ変えない。
- 検索が必要なほど選択肢が多い場合は、[Combobox](combobox.md) を使う。
- 選択肢の種類が分かれる場合は、`SelectGroup` と `SelectLabel` でまとめる。
- 未選択の状態を示すプレースホルダー（「選択してください」）は、ラベルの代わりにしない。

## 3. Anatomy

| 部分 | 値 | トークン |
| --- | --- | --- |
| 欄（`SelectTrigger`） | 高さ 48px 以上、角丸 12px、余白 16px、文字 16px | Input と同じ |
| 開閉のアイコン | Lucide の ChevronDown、20px、開くと上を向く | `size-5` |
| メニュー（`SelectContent`） | 角丸 20px、余白 8px、`border`、`shadow-menu`。幅は欄と同じで、192px 以上。ただし、メニューを開いた側で使える幅（`--available-width`）を超えない（v0.1.3 の次の版から） | `rounded-xl`、`p-2` |
| 選択肢（`SelectItem`） | 高さ 40px 以上、角丸 12px、文字 16px | `min-h-10`、`rounded-md` |
| 選択中の印 | Lucide の Check、20px。太さ 500 | |
| 開閉 | 180ms、透明度と大きさ（95% から） | `duration-(--duration-normal)`、`ease-enter`、`ease-exit` |

メニューの角丸 20px と余白 8px から、選択肢の角丸は 20 − 8 = 12px にしている。

## 4. Variants

| 状態 | 表し方 |
| --- | --- |
| 未選択 | プレースホルダーを `muted-foreground` で表示する |
| 選択済み | 選んだ選択肢の名前を `foreground` で表示する |
| 開いている | アイコンが上を向く。選択中の選択肢に Check を表示する |
| 選択肢のハイライト | 面を `accent` にする。キーで移ったときは、加えて選択肢の内側に 2px の枠を出す |
| 無効 | 透明度 50%。開かない |
| エラー | 枠を `destructive` |

`size="sm"`（40px）は shadcn/ui との互換のために残している。

## 5. Behavior

| 操作 | 動き |
| --- | --- |
| 押す、Enter、Space、↓ | 開き、選択中（なければ先頭）の選択肢にフォーカスを移す |
| ↑ ↓、Home、End | 選択肢を移る |
| 文字を入力する | 先頭の文字が一致する選択肢へ移る |
| Enter、押す | 選んで閉じ、フォーカスを欄に戻す |
| Esc | 選ばずに閉じ、フォーカスを欄に戻す |

- 選択肢が多い場合はメニューの中でスクロールする。メニューの高さは画面の空きと 24rem の小さい方。
- 背景のスクロール：マウスとキーボードで開いたときは、Base UI が背景のスクロールを止める。タップで開いたときは止めない（メニューの外で指を動かして閉じられるようにするため。画面の幅との差が 20px 以下のメニューを除く。Base UI の `useAnchoredPopupScrollLock`）。メニューの上で始まったホイールとタッチのスクロールは、メニューの中にその向きへスクロールできる要素がない場合（内容が収まる一覧、端に達した一覧、上下のスクロールのボタン）は文書に続けない（v0.1.2 から。[`registry/hooks/use-overscroll-contain.ts`](../../../registry/hooks/use-overscroll-contain.ts) の `useOverscrollContain` を `SelectContent` の Positioner に付ける。Popover、Dropdown Menu、Combobox と共通）。一覧には `overscroll-contain` も付ける（スクロールの途中で一覧が端に達した操作は、スクリプトでは止められない）。長い一覧の中のスクロールと、メニューの外で始まった操作（文書のスクロール）は変わらない。
  - v0.1.1 までの動き（2026-12-21 の手元の計測。Playwright 1.65.1、7bdf6fa8。トリガーを画面の上端から 120px に置く）：タッチの画面を持つデスクトップ（1280×900、`hasTouch`）でタップで開き、メニューの上でホイールを下へ 600px（120px を 5 回）回すと、内容が収まる `select-plan` では、文書が Chromium で 600px、macOS の WebKit で 579px（文書の下端まで）スクロールした。一覧が長い `select-industry` では、一覧が端に達した後に文書が 120〜121px スクロールした。マウスで開いた場合は、背景のスクロールが止まり、0px だった。Pixel 7 のエミュレーションの Chromium では、タップで開いた `select-industry` は背景を止めず、`select-plan` は止めた（Base UI の判定では、`select-plan` の開き方はタッチとして記録されなかったことになる。理由は調べていない）。
  - v0.1.2 の検品の結果（2026-12-21 の手元の計測。Playwright 1.65.1。`Select scroll containment`。タップで開いた `select-plan` の上で、120px のホイールを下へ 3 回、上へ 3 回）：スクリプトと一覧の `overscroll-contain` のない版（7bdf6fa8）では、文書が下へ Chromium（1280×900）で 360px、macOS の WebKit で 361px、Linux の WebKit（CI と同じ build を Docker の Playwright の server で動かした）で 360px スクロールした。加えた後は、一覧の CSS の指定を外した状態でも、どれも 0px だった。長い `select-industry` は、加えた後も一覧が両端までスクロールし、端の向きの操作で文書は動かなかった（Pixel 7 のエミュレーションの Chromium で指を動かすと、スクリプトのない版では、一覧が端に達した後に文書が 190px スクロールした）。メニューの外で始まったホイールと指の操作は、加えた後も文書を 100px 以上スクロールした。
  - スクリプトが調べる要素（開いた shadow root の中、別の文書に Portal した場合、一覧のボックスを含む）と調べずに任せる要素（カスタマイズできる `select` の開いた選択肢の一覧）、向きの決め方（斜めのホイールとタッチ）、閉じた shadow root の制限、フォーカスのある数値の入力欄の上のホイールは、[Popover](popover.md) の 5 章と同じ。
  - iPhone の Safari のタッチも、同じスクリプトが止めると考えられる（推測。Playwright は WebKit にタッチのスクロールを送れない。iPhone では確かめていない）。
  - 検品：`preview/tests/forms.spec.ts` の `Select scroll containment`（タップで開いた Select の上のホイール、一覧の CSS の指定を外した状態、長い一覧の端、Chromium のタッチ、合成した `touchmove`、メニューの外の操作）。
- キーで選択肢を移ると、その選択肢が上下のスクロールのボタン（24px）に隠れない位置までスクロールする（`scroll-margin`）。
- キー操作のハイライトの規則は Dropdown Menu と共通である（[overlays.md](overlays.md#6-キー操作のハイライト)）。
- 選択肢と選んだ結果は、省略せずに折り返す。日本語は文節で折り返す。メールアドレスのように切れ目のない長い語も、メニューと欄の中で折り返す（`SelectItem`、`SelectLabel`、`SelectValue`。v0.1.3 の次の版から）。欄は、折り返した行の分だけ高くなる。
- `items` を `Select` に渡すと、閉じた状態の欄に、値ではなく選択肢の名前が表示される。
- `name` を指定すると、隠れた入力欄でフォームとして送信される。
- 動きを減らす設定では、大きさの変化とアイコンの回転を止め、透明度だけで開閉する。
- shadcn/ui は、開いたメニューを欄に重ねる（`alignItemWithTrigger`）を既定にしている。Flow Design は欄の下に開くことを既定にしている。開閉の動きと位置がいつも同じになるため。
- メニューの表示上の幅は、欄（トリガー）の表示上の幅に合わせる。位置は、欄の表示上の座標を基準にする。`SelectContent` は `Select.Positioner` の公開 `anchor` API に VirtualElement を渡し、`--anchor-width` の元になる幅を次のように決める。欄の要素は、`SelectTrigger` が描画されている間だけ `Select` に登録する。登録がない場合（Base UI の `Select.Trigger` を直接使う構成など）は `anchor` を指定せず、Base UI の既定の基準（`Select.Trigger`）を使う。Combobox と Multi Select も同じ計算をする（[combobox.md](combobox.md) の 5 章）。Portal、位置補正、最小幅、選択とキーボード操作は Base UI の Positioner に委ねる。API: [Base UI Select — Positioner](https://base-ui.com/react/components/select#positioner)。
  - 通常は、欄の表示上の幅（`getBoundingClientRect().width`）を、メニューにかかる CSS の `zoom`（html や body の `zoom`）で割った値。欄を囲む要素の `zoom` と、`scale` などの `transform` は、欄の表示上の幅に含まれ、メニュー（Portal で body の中に置く）にはかからない。
  - 欄か欄を囲む要素に `transform`、`scale`、`rotate`、`translate` の動き（CSS の transition と animation、Web Animations。一時停止した動きを含む。繰り返しが無限の動きと、スクロールに連動する動きなど文書の時間で進まない動きは含まない）がある間は、欄のレイアウトの幅（`transform` を含まない小数の幅）に欄の `zoom` を掛け、メニューの `zoom` で割った値（動きが終わった後の幅）。Dialog などの開く動き（拡大）の途中に開いても、一時的に狭い幅が `--anchor-width` に残らない（理由は [combobox.md](combobox.md) の 5 章）。
  - `zoom` の値は、要素と祖先の `zoom` の計算値の積から求める（`Element.currentCSSZoom` と同じ値。Safari は 26.4 より前に `currentCSSZoom` がない）。
  - 欄か欄を囲む要素の `transform` の動きの途中に位置を計算した場合は、その動きが終わったとき（取り消されたとき（cancel）を含む）に、基準の VirtualElement を作り直して位置と幅を計算し直す。Base UI は `anchor` が関数でない場合、値が変わると Floating UI に渡し直し、Floating UI は監視を開始し直すときに位置を 1 回計算する。Select は、閉じた後（閉じる動きの途中を含む）に動きが終わった場合は、計算し直さない（次の項目の「閉じる動きの間は、メニューは欄の移動と大きさの変化を追わない」と同じ理由）。Combobox と Multi Select は、閉じる途中も欄の移動を追うため、計算し直す。
    - 理由：Floating UI の自動の位置の更新（`autoUpdate`）は、`transform` による欄の移動を IntersectionObserver で受け取る。IntersectionObserver は、最後に計測した欄の位置を px の整数に切り捨てた範囲を監視するため、動きの終わりの移動が小さい（各辺 1px 未満）と通知が来ず、メニューが動きの途中の位置のまま残る。計算し直さない実装では、Dialog が開き終わる直前に Combobox や Multi Select を開くと、メニューの左端が欄から 0.33〜1.14px ずれたまま残った（2026-12-18 の手元の計測。ec5ee0d2 で 0.33〜1px、位置の計算が同じ途中の版の mobile で 1.14px）。計算し直した後のずれは、device pixel への丸め（0.5px 以下）だけになる。
  - 制限：動きと、動いていない `transform`（欄を囲む要素の `scale: 0.8` など）が同時にある場合、動きの間の幅は、動いていない `transform` を含まない。動きが終わると計算し直し、欄の幅に合う。
  - 制限：欄か欄を囲む要素の `transform` の動きが一時停止したまま再開されない場合（祖先に `animation-play-state: paused` を指定する CSS など）、その動きは終わらないため、メニューの幅は欄のレイアウトの幅のままで、欄の表示上の幅と一致しない（動きが再開して終わるか、取り消されると、計算し直す）。
  - 制限：html や body の `zoom` では、幅は欄と一致するが、位置は欄からずれる。Floating UI が CSS の `zoom` を扱わないためで、PR #106 より前から同じである。Floating UI が表示上の座標で求めた位置に、メニューにもかかる `zoom` が掛かるため、欄が文書の下の方にあるほど、メニューは欄から下に離れる（CI run 50345534904 の Multi Select [webkit-mobile]、`zoom` 1.25：メニューの `translate` は 3104px で、表示上は欄の下端から約 780px 下）。メニューが表示領域の外に置かれると、Combobox と Multi Select の検索欄へのフォーカスで文書がスクロールする（Select はメニュー自体にフォーカスを移し、スクロールしない）。このスクロールで開いたメニューが閉じないことは、Combobox が扱う（[combobox.md](combobox.md) の 5 章）。
  - 制限：欄を囲む要素が回転している（`rotate` など）場合、表示上の幅は、回転した欄を囲む矩形の幅になり、欄の幅より広い。
  - 制限：Shadow DOM の中の欄では、Shadow DOM の外の要素（ホストとその祖先）の動きと `zoom` を見つけない。祖先をたどる処理（`Node.contains`、`parentElement`）が Shadow DOM の境界を越えないため。外側の動きの間は表示上の幅を使い、動きの後に計算し直さない。
  - これらの関数は `select.tsx` と `combobox.tsx` に同じ内容で置く（どちらの Registry item も、もう一方に依存しないため）。`scripts/registry/verify.mjs` が、2 つが同じことを確かめる。
- 閉じる動き（180ms）の間は、メニューは欄の移動と大きさの変化を追わない。`Select.Positioner` の公開 `disableAnchorTracking` API を、閉じた後（閉じる動きの途中を含む）だけ有効にし、Floating UI の自動の位置の更新のうち、祖先のスクロール、要素の大きさの変化（ResizeObserver）、配置の移動（IntersectionObserver）の監視を止める。API: [Base UI Select — Positioner](https://base-ui.com/react/components/select#positioner)。
  - 理由：追うと、選んだ直後に欄より上の内容の高さが変わった場合（再取得で見出しの行が変わるなど）に、閉じる途中のメニューの高さ（画面の空きと 24rem の小さい方）が変わる。この変化が ResizeObserver の通知の処理の中で起きると、ブラウザが `ResizeObserver loop completed with undelivered notifications.` を報告することがある。Linux の WebKit で低い頻度で観測した。報告に至る最後の順序は推測である。
  - 閉じ始めに、位置を 1 回だけ計算し直す（追跡を止める設定に切り替えるときの計算）。閉じるのと同じ描画で欄が既に動いていた場合は、この 1 回でメニューの位置と高さが変わる。その後は、欄が動いても変わらない（window の大きさが変わった場合は、次の項目のとおり計算し直す）。
  - 閉じる途中でも、window の大きさの変化では位置を計算し直す。内容の領域のスクロールには付いて動かない（window のスクロールには付いて動く）。
  - 開いている間は従来どおり追う。閉じる途中に開き直すと、追跡を再開する。
  - 開いているかは、Base UI の Root と同じ規則で `Select` が決める。制御されるか（`open` を渡すか）は最初の描画で決める。制御される場合は `open` の値を使う。制御されない場合は、`onOpenChange` を呼んだ後、取り消されていなければ変える。

```tsx
<Field name="industry">
  <FieldLabel>業種</FieldLabel>
  <Select items={industries}>
    <SelectTrigger>
      <SelectValue placeholder="選択してください" />
    </SelectTrigger>
    <SelectContent>
      {industries.map((i) => (
        <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>
      ))}
    </SelectContent>
  </Select>
</Field>
```

## 6. Anti-patterns

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| 選択肢が 2 つだけなので Radio Group にする | 単一選択の表現がフォームの中で混在する | Select にそろえる |
| 選択肢の名前を省略する | 選んだ内容を確認できない | 折り返して全文を表示する |
| プレースホルダーをラベルにする | 選んだ後に何の欄かわからない | `FieldLabel` を上に置く |
| 数百の選択肢を Select に入れる | 探すのに時間がかかる | [Combobox](combobox.md) を使う |
