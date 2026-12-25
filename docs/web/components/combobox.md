# Combobox

検索して、多くの選択肢から 1 つを選ぶ。

| | |
| --- | --- |
| 実装 | [`registry/components/ui/combobox.tsx`](../../../registry/components/ui/combobox.tsx) |
| 元にした実装 | shadcn/ui の Combobox（Base UI 版）。構成を Base UI の「Input inside popup」に変えた |
| 状態 | v0.1 確定 |

## 1. Purpose

ユーザーが、選択肢を探す手間をかけずに 1 つを選び、選んだ結果を閉じた欄で確認できるようにする。

## 2. Usage

- 単一選択の標準は Select である。検索によって選択肢に早く届く場合だけ Combobox を使う（[advanced.md](advanced.md#1-選択系コンポーネントの使い分け)）。切り替える目安は、選択肢がおよそ 10 件を超える場合である。10 件は厳密な上限ではない。
- 既存の選択肢から選ぶことを標準にする。存在しない項目を自由入力で登録しない。
- 自由に文字を入力する検索欄には使わない。入力した文字そのものが値になる欄は Input を使う。

## 3. Anatomy

| 部分 | 値 | トークン |
| --- | --- | --- |
| 欄（`ComboboxTrigger`） | Select の欄と同じ。高さ 48px 以上、角丸 12px、余白 16px、文字 16px、1px の `input` | `min-h-control`、`rounded-md`、`px-4`、`text-body`、`border-input` |
| 値（`ComboboxValue`） | 確定した値。未選択はプレースホルダーを `muted-foreground` で表示 | |
| メニュー（`ComboboxContent`） | Select と同じ。角丸 20px、`border`、`shadow-menu`、高さは画面の空きと 384px の小さい方。幅は欄と同じで、256px 以上。ただし、メニューを開いた側で使える幅を超えない（v0.1.4 から）。メールアドレスのように切れ目のない長い語は、メニューの幅で折り返す（v0.1.4 から。Multi Select も同じ） | `rounded-xl`、`shadow-menu` |
| 検索欄（`ComboboxInput`） | 高さ 40px、角丸 12px、文字 16px。左に Lucide の Search（20px） | `h-10`、`rounded-md`、`text-body` |
| 選択肢（`ComboboxItem`） | 高さ 40px 以上、角丸 12px、文字 16px。選択中は Check（20px）と太さ 500。ハイライトは `accent` の面、キーで移ったときは加えて内側に 2px の枠 | `min-h-10`、`rounded-md` |
| 結果なし（`ComboboxEmpty`）、状態（`ComboboxStatus`） | 14px、`muted-foreground`。取得失敗は `destructive` とアイコン | `text-ui` |

```tsx
<Field>
  <FieldLabel>取引先</FieldLabel>
  <Combobox items={accounts}>
    <ComboboxTrigger>
      <ComboboxValue placeholder="選択してください" />
    </ComboboxTrigger>
    <ComboboxContent>
      <ComboboxInput placeholder="取引先名で検索" aria-label="取引先を検索" />
      <ComboboxEmpty>一致する取引先がありません</ComboboxEmpty>
      <ComboboxList>
        {(item) => <ComboboxItem key={item.value} value={item}>{item.label}</ComboboxItem>}
      </ComboboxList>
    </ComboboxContent>
  </Combobox>
</Field>
```

## 4. Variants

| 状態 | 表し方 |
| --- | --- |
| 未選択 | プレースホルダー |
| 選択済み | 選んだ選択肢の名前。長い名前は折り返す。メールアドレスのように切れ目のない長い語も、欄の中で折り返し、欄は行の分だけ高くなる（v0.1.4 より後の版。それまでは、開閉のアイコンに重なり、欄の外へ出た） |
| 開いている | 開閉のアイコンが上を向く。検索欄にフォーカスがある |
| 読み込み中 | `ComboboxStatus` が「検索しています」とアイコン |
| 結果なし | `ComboboxEmpty` の文 |
| 取得失敗 | `ComboboxStatus` が原因と再試行のボタン |
| 無効 | 透明度 50%。開かない |
| 読み取り専用 | 面を `muted`。開かない |
| エラー | 枠を `destructive`。`FieldError` で原因を示す |

### 新規作成

製品が新規作成を許可する場合だけ、一致する選択肢がないときに `ComboboxCreateItem`（「「〇〇」を追加」）を選択肢の最後に置く。選ばれたときの登録処理と権限の確認は製品が行う。

## 5. Behavior

| 操作 | 動き |
| --- | --- |
| 押す、Enter、Space、↓ | 開き、検索欄にフォーカスを移す |
| 文字を入力する | 部分一致で絞り込む。値は変わらない |
| ↑ ↓、Home、End | 選択肢を移る（`aria-activedescendant`） |
| Enter、押す | ハイライトした選択肢を選んで閉じる。フォーカスを欄に戻す |
| ハイライトがない状態で Enter | 何も選ばずに閉じる。値は変わらない |
| IME の変換の確定の Enter | 選ばない。変換中は絞り込まない（Android を除く。[advanced.md](advanced.md#android-の-ime-の制約)） |
| Esc、外側を押す | 選ばずに閉じる。検索文字列を破棄し、値は残す |

- アクセシビリティの構造は Base UI が担う。欄は `role="combobox"`（`aria-haspopup="dialog"`）のフォームの部品で、Field のラベルが名前になる。検索欄は `role="combobox"` で、`aria-controls` で選択肢の一覧（`role="listbox"`）を操作する。選択中の選択肢は `aria-selected="true"`。
- 検索欄の名前は `aria-label` で渡す（既定は「検索」）。Base UI は Field の中で検索欄にもラベルを関連付けるため、`ComboboxInput` は名前を表す要素を置いて `aria-labelledby` で参照させ、欄の名前（「取引先」）と検索欄の名前（「取引先を検索」）を区別している。
- 絞り込みの既定は、`label` と `keywords` の部分一致である（[advanced.md](advanced.md#検索の仕様)）。独自の方法は `filter` で渡す。
- サーバー側で検索する場合は `filter={null}` にし、`useComboboxSearch` の `onQueryChange` を `onInputValueChange` に渡す。待ち時間、古い結果の破棄、閉じた後とアンマウントの後の扱い、再試行は [advanced.md](advanced.md#非同期の検索の責務) を参照する。選んだ項目が検索結果に含まれなくても欄に表示できるよう、製品は選んだ項目を `items` に残す。
- 無効（`disabled`）と読み取り専用（`readOnly`）では開かない。
- マウスで欄を押すと、押した時点で開き、検索欄にフォーカスが移る。離した時点で、次の 2 つをどちらも満たすと、開くのを取り消して閉じる（Base UI の動き。押したまま欄の外へ動かして離す操作のため）。離した位置がメニューの上（Positioner と一覧の中）なら、欄の外でも閉じない。
  - 離した位置の要素が、欄、メニューの Positioner、一覧のどれの中でもない。
  - ポインターが、離した時点の欄の矩形（周りに 5px）の外にある。
- 押してから離すまでの間に欄が動くと（検索欄へのフォーカスによる文書のスクロール、欄より上の内容の高さの変化など）、ポインターを動かしていなくても、離した時点の欄の矩形がポインターから外れる。そこで `Combobox` は、離した位置が押した時点の欄の矩形（周りに 5px。Base UI と同じ余白）の中なら、取り消しを止めて開いたままにする（`useReleaseOverPressedTrigger`。Multi Select も同じ）。押した時点の矩形の外で離した場合は、上の Base UI の判定のままである。
  - 理由：検索欄が表示領域の外にあると、フォーカスで文書がスクロールする。html や body の `zoom` では、メニューが欄から離れた表示領域の外に置かれることがある（[select.md](select.md) の 5 章の制限）。body の `transform: scale` でも、desktop の Chromium でこのスクロールが起きた（PR #124 の独立レビューの計測）。スクロールが離す前に起き、スクロールの後のポインターの下が欄でもメニューでもない場合に、開いたメニューが離した時点で閉じた。main の CI run 50345534904（2026-12-18）の Multi Select [webkit-mobile] では、Playwright のクリックの押下と離す操作の間にスクロールが入った（CI の 44 回中 1 回）。手元の Linux の WebKit（CI と同じ版）では、押したまま 150ms 待ってから離すと 9 回中 9 回閉じた。スクロールの後のポインターの下にメニューが来た場合は閉じなかった（macOS の WebKit と Chromium で、欄を表示領域の中央付近で押した場合）。
- 背景のスクロールは止めない（Base UI の Combobox の `modal` の既定は false）。メニューの上で始まったホイールとタッチのスクロールは、メニューの中にその向きへスクロールできる要素がない場合（一覧の外の検索欄や件数の行、内容が収まる一覧、端に達した一覧）は文書に続けない（v0.1.2 から。[`registry/hooks/use-overscroll-contain.ts`](../../../registry/hooks/use-overscroll-contain.ts) の `useOverscrollContain` を `ComboboxContent` の Positioner に付ける。Popover、Dropdown Menu、Select と共通。Multi Select も同じメニューを使う）。長い一覧の中のスクロールと、メニューの外で始まった操作（文書のスクロール）は変わらない。一覧の `overscroll-contain` も残す（スクロールの途中で端に達した操作は、スクリプトでは止められない）。
  - v0.1.1 までの動き（2026-12-21 の手元の計測。Playwright 1.65.1、7bdf6fa8。トリガーを画面の上端から 120px に置き、`combobox-pref` を開く）：検索欄の上で 200px のホイールを回すと、文書は Chromium（1280×900）と macOS の WebKit（1280×900）で 200px スクロールした。Pixel 7 のエミュレーションの Chromium で、検索欄の上で指を上へ 200px 動かすと、文書は 262px スクロールした。メニューは開いたままだった。一覧（範囲 1712px、`overscroll-contain`）の上では、どれも 0px だった。「北海」で 1 件に絞った一覧（範囲 0）の上のホイールでは、macOS の WebKit だけ 200px スクロールした（範囲がない要素の `overscroll-behavior` を扱わない。[Popover](popover.md) の制限と同じ）。Multi Select（`multi-1`）の検索欄の上のホイールも、Chromium と macOS の WebKit で 200〜201px スクロールした。
  - v0.1.2 の検品の結果（2026-12-21 の手元の計測。Playwright 1.65.1。下の検品。検索欄の上で 120px のホイールを下へ 3 回、上へ 3 回）：スクリプトのない版（7bdf6fa8）では、`combobox-pref` と Multi Select（`multi-1`）のどちらも、文書が下へ Chromium（1280×900 と Pixel 7 のエミュレーション）で 120px、macOS の WebKit で 120〜121px、Linux の WebKit（CI と同じ build を Docker の Playwright の server で動かした）で 120px スクロールした。Pixel 7 のエミュレーションの Chromium で検索欄の上で指を上へ 200px 動かすと、文書は 185〜274px スクロールした（3 回の計測）。スクリプトを加えた後は、どの場合も 0px だった。加えた後は、「北海」で 1 件に絞った一覧の上のホイールでも（一覧の CSS の指定を外した状態でも）文書は動かず、長い一覧は中がスクロールし、メニューの外で始まったホイールと指の操作は文書を 100px 以上スクロールした。
  - スクリプトが調べる要素（開いた shadow root の中、別の文書に Portal した場合、一覧のボックスを含む）と調べずに任せる要素（カスタマイズできる `select` の開いた選択肢の一覧）、向きの決め方（斜めのホイールとタッチ）、閉じた shadow root の制限、フォーカスのある数値の入力欄の上のホイールは、[Popover](popover.md) の 5 章と同じ。
  - iPhone の Safari のタッチも、同じスクリプトが止めると考えられる（推測。Playwright は WebKit にタッチのスクロールを送れない。iPhone では確かめていない）。
  - 検品：`preview/tests/advanced.spec.ts` の Combobox の `a wheel over the search field or a short list does not scroll the page; a long list and the page outside still scroll`、`a touch scroll over the search field does not scroll the page; a long list and the page outside still scroll`（Chromium のタッチの画面）、Multi Select の `a wheel over the search field does not scroll the page`。スクリプトの判断の詳しい検品は、`overlays.spec.ts` の `Overlay scroll containment (Popover, Dropdown Menu)`。
- `name` を指定すると、隠れた入力欄で値（`{ value, label }` の場合は `value`）を送信する。
- 一覧を開いたまま、後からモーダル（Dialog、Alert Dialog など）が開いた場合、一覧はモーダルの層（z-40）に下がり、新しいモーダルの背面に入って押せなくなる（Select、Popover と同じ。[overlays.md](overlays.md) の「重なり順」）。Patterns Integration Review で追加した（OVL-3）。Multi Select も同じ。
- メニューの表示上の幅は欄の表示上の幅に合わせ、位置は欄の表示上の座標を基準にする。幅の計算（欄を囲む要素の `zoom` と `transform`、html や body の `zoom`、外側の動きの間）と制限は Select と同じ（[select.md](select.md)）。`ComboboxContent` は、`Combobox.Positioner` の公開 `anchor` API に VirtualElement を渡す。欄の要素は `ComboboxTriggerRefContext` で渡す。`Combobox` は `ComboboxTrigger` が描画されている間だけ設定し、Multi Select は自身のトリガーを渡す。渡されない場合（`ComboboxTrigger` を使わず、検索欄をメニューの外に置く構成など）は `anchor` を指定せず、Base UI の既定の基準（検索欄がメニューの外にある場合は `Combobox.InputGroup`、なければ `Combobox.Input`）を使う。API: [Base UI Combobox — Positioner](https://base-ui.com/react/components/combobox#positioner)。
  - 理由：Dialog などの拡大の動き（scale）の途中で開くと、欄の表示上の幅は一時的に狭い。Floating UI の自動の位置の更新（`autoUpdate`）は、この動き（transform）による大きさの変化を ResizeObserver では受け取らない。IntersectionObserver は、最後に計測した欄の位置を px の整数に切り捨てた範囲を、交差の割合のしきい値で監視するため、その範囲に収まる変化（各辺 1px 未満）では通知が来ず、計算し直さないことがある。表示上の幅を基準にしていたときは、動きが終わった後もメニューが欄より 2px 狭く、1px 右にずれたまま残った（CI の Quality run 49293212430（2026-12-14）、50021256175（2026-12-17）の Multi Select。欄 430px、メニュー 428px）。同じ状態を手元で再現すると、検索欄に入力して一覧の高さが変わるまで残った。そのため、動きの間はレイアウトの幅（scale の影響を受けない）から求める。常にレイアウトの幅（`offsetWidth`）を使うと、欄を囲む要素の `zoom` 1.25 でメニューが欄より 69〜96px 狭く、`scale: 0.8` で 69〜77px 広くなった（ec5ee0d2。PR #106 の独立レビューの計測）。
  - 動きの途中に位置を計算した場合は、動きが終わったとき（取り消されたとき（cancel）を含む）に位置と幅を計算し直す。動きの終わりの 1px 未満の移動も、メニューの位置に反映する（Select と同じ。[select.md](select.md)）。

## 6. Anti-patterns

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| 入力欄に直接入力して検索し、入力した文字を値にする | 検索中の文字と選んだ値の区別がつかず、存在しない値が送信される | 閉じた状態は Select と同じにし、検索はメニューの中で行う |
| 5 つの選択肢に Combobox を使う | 検索欄が操作を増やすだけになる | Select を使う |
| 文字を入力した時点で値を変える | 意図せず値が変わり、閉じた後に気付けない | 選んだときだけ値を変える |
| 結果なしと取得失敗を同じ文で示す | 失敗に気付かず、項目がないと誤解する | `ComboboxStatus` で失敗と再試行を示す |
| 自由入力の文字を自動で新しい項目として登録する | 表記の揺れた重複が増える | 新規作成は明示的な操作にする |
