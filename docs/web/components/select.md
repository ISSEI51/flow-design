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
| メニュー（`SelectContent`） | 角丸 20px、余白 8px、`border`、`shadow-menu` | `rounded-xl`、`p-2` |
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
- キーで選択肢を移ると、その選択肢が上下のスクロールのボタン（24px）に隠れない位置までスクロールする（`scroll-margin`）。
- キー操作のハイライトの規則は Dropdown Menu と共通である（[overlays.md](overlays.md#6-キー操作のハイライト)）。
- 選択肢と選んだ結果は、省略せずに折り返す。日本語は文節で折り返す。
- `items` を `Select` に渡すと、閉じた状態の欄に、値ではなく選択肢の名前が表示される。
- `name` を指定すると、隠れた入力欄でフォームとして送信される。
- 動きを減らす設定では、大きさの変化とアイコンの回転を止め、透明度だけで開閉する。
- shadcn/ui は、開いたメニューを欄に重ねる（`alignItemWithTrigger`）を既定にしている。Flow Design は欄の下に開くことを既定にしている。開閉の動きと位置がいつも同じになるため。
- Dialog などの拡大中に Select を開いても、メニューの幅はトリガーのレイアウト幅を基準にする。`Select.Positioner` の公開 `anchor` API に VirtualElement を渡し、位置はトリガーの表示座標、幅は `offsetWidth` から読む。これにより、拡大途中の一時的な `getBoundingClientRect().width` が `--anchor-width` に残らない。Portal、位置補正、最小幅、選択とキーボード操作は Base UI の Positioner に委ねる。API: [Base UI Select — Positioner](https://base-ui.com/react/components/select#positioner)。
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
