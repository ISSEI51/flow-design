# Glass

部品の面を、背後の内容がぼけて透けるガラスの面で表示する。

| | |
| --- | --- |
| 実装 | [`registry/glass/glass.tsx`](../../registry/glass/glass.tsx)、[`registry/glass/glass.css`](../../registry/glass/glass.css)、[`registry/lib/surface.tsx`](../../registry/lib/surface.tsx) |
| Registry の項目 | `glass`（任意。ほかの項目は `glass` に依存しない） |
| 追加の npm パッケージ | なし |

## 1. 使い方

`GlassProvider` で、アプリケーション全体（Portal で表示するメニュー、Dialog、Toast を出す部品を含む範囲）を囲む。

```tsx
import { GlassProvider } from "@/flow-design/glass/glass"

<GlassProvider>
  <App />
</GlassProvider>
```

`GlassProvider` がない場合、部品の DOM と見た目は変わらない。

ガラスで表示するグループは `parts` で選ぶ。省略すると、すべてのグループをガラスで表示する。ページを開いたまま変えられる。

```tsx
<GlassProvider parts={["sidebar", "header"]}>
```

| グループ | 部品 |
| --- | --- |
| `sidebar` | デスクトップの浮かぶ Sidebar（`variant="floating"`）、モバイルで Sheet に表示する Sidebar |
| `header` | App Shell の `overlay` のヘッダー（1 つのバー、または 1 つずつの丸いボタンと、リンクを囲む `nav` の面）、モバイルの Bottom Navigation |
| `menu` | Dropdown Menu、Select、Combobox、Multi Select の一覧、Popover、Date Picker のカレンダー、Command、Tooltip、Toast、Dialog、Alert Dialog、Drawer、Sheet |
| `control` | Button、Input、Textarea、Password Input、Verification Code Input、Select、Combobox、Multi Select、Date Picker の入力欄、Tabs（塗りつぶし型）、View Switcher、Switch、Checkbox、Radio Group、Pagination、File Upload |

1 つの部品だけを変える場合は、その部品の `surface` を指定する。

```tsx
<PopoverContent surface="solid">
```

`surface="glass"` は、選んでいないグループの部品にも効く。ただし `GlassProvider` の中だけで使える。

`Combobox`、`MultiSelect`、`DatePicker`、`DateRangePicker` の `surface` は、入力欄と、開いて表示する面の両方に効く。Select は、`SelectTrigger` と `SelectContent` のそれぞれに指定する。

製品が作る部品をガラスにする場合は、`useSurface`（`registry/lib/surface.tsx`）の値を `data-surface` に渡す。`glass.css` は、属性と背景のクラスの両方で対象を決めるため、次のどれかのクラスも要る。

- 浮く面：`bg-popover`（グループは `menu`）
- 操作部品：`bg-background`、`bg-primary`、`bg-secondary`、`bg-destructive`（グループは `control`）

`useSurface` を使わず、`buttonVariants` のクラスだけを付けたリンクは、標準の面のままになる。

## 2. 使う場所の判断

- 長い文章や密度の高い表を、ガラスの面の上に置かない。文章と表は、標準の面（`background`、`card`）に置く。
- ガラスの面の中の部品は、ガラスを重ねず、半透明の色と縁だけで表示する。`glass.css` が処理するため、製品の指定は要らない。
- 表の中のボタンと Checkbox も、背後をぼかさない。
- ガラスの Dialog、Sheet、Drawer の中の、下に固定した `FormActions`（`sticky`）は、不透明の面で、面の左右と下の端まで表示する。
- 背景に模様や画像を置かなくても使える。背景を置く場合も、文字の背後に強い模様を置かない。
- 画像や濃い色の面の上に置く Button と入力欄には、`surface="solid"` を付ける。ガラスの面では、背後の色によって文字が読めなくなる。
- `muted` の面の上に置く Outline の Button にも、`surface="solid"` を付ける。ガラスの Outline は縁の光だけで表示し、枠と面のコントラストが 3:1 に届かないため、押せる範囲がわかりにくくなる。
- 製品が `className` で背景の色を変えた Button などは、製品の色のまま表示する。
- ガラスの部品では、`className` で指定した枠の色、影、文字の色は効かない。変える場合は `surface="solid"` を付ける。
- 入力欄の上に重ねるアイコンなどを、DOM で入力欄より前に置く場合は、`absolute` のクラスを付け、Input、Textarea、Select、Combobox の入力欄と同じ親に置く。`glass.css` が `z-index: 1` を付け、入力欄の上に描く。ほかの方法で位置を指定した要素と、親が違う要素は、入力欄の後に置くか、`z-index` を 1 以上にする。そうしないと、入力欄の背後としてぼけ、見えなくなる。
- このアイコンの上に重ねる製品の要素（固定したバー、Overlay など）には、1 以上の `z-index` を付ける（DOM で入力欄より前にある場合は 2 以上）。
- 入力欄の前に背景などの `absolute` の要素を置き、入力欄をその上に出す場合は、入力欄に `relative`、`absolute`、`fixed`、`sticky` のどれかのクラスを直接付ける。`md:relative` のような条件付きのクラスと、製品の CSS で指定した位置は判別しない。その場合は、前の要素に `z-0` を付ける。
- ガラスの Dialog、Sheet、Popover などの中に置いた `position: fixed` の要素は、画面ではなく、その面が位置の基準になる（`backdrop-filter` の仕様）。画面を基準にする要素は、Portal で面の外に表示する。

### 浮かぶ Sidebar とヘッダー

`GlassProvider` は、部品の配置を変えない。Sidebar とヘッダーを内容の上に重ねる場合は、`Sidebar` の `variant="floating"` と `AppShell` の `overlay` を製品が指定する（[App Shell](patterns/app-shell.md#パネルの下まで広げる構成overlay)）。

```tsx
<GlassProvider>
  <AppShell overlay>
    <Sidebar variant="floating">…</Sidebar>
    <AppShellBody>
      <AppShellHeader>…</AppShellHeader>
      <AppShellMain>…</AppShellMain>
    </AppShellBody>
  </AppShell>
</GlassProvider>
```

標準の `Sidebar` と、`overlay` のない App Shell のヘッダーは、背後に内容がないため、`GlassProvider` の中でも標準の面で表示する。モバイルで Sheet に表示する Sidebar は、どちらの形でもガラスになる。

### 背景（任意）

`GlassBackground` は、ガラスの面の背後に置く静かな背景である。灰色の薄い面を 6 枚重ねて描き、中心は、行の終わりの側（左から右の画面では右）の下に置く。使わなくてもよい。`position: relative` と `isolation: isolate` を持つ要素の、最初の子として置く。

```tsx
import { GlassBackground } from "@/flow-design/glass/glass-background"

<div className="relative isolate min-h-dvh">
  <GlassBackground />
  <App />
</div>
```

行の始めの側に Sidebar がある画面では、`side="start"` を指定する。中心が Sidebar の側に移り、面の縁が Sidebar の背後を通るため、ガラスが見えやすくなる。

面の上に直接置く文字には `foreground` を使う。補助の文字を直接置く場合は、ライトでは `#505050` か、それより濃い灰色を使う。`muted-foreground` は、ライトでは面の濃い所で 4.5:1 に届かないため、不透明の面かガラスの面の上だけで使う。

下端を薄くするなどの調整は、使う側が行う。

App Shell に置く場合は、`AppShell` に `isolate`、`AppShellBody` に `bg-transparent` を付ける。

表、グラフ、フォームは、背景の上に直接置かず、`Card` などの不透明に近い面に置く。

## 3. 標準の面で表示する場合

次の場合は、`GlassProvider` の中でも標準の面で表示する。位置と大きさは変わらない。

- 透明を減らす設定（`prefers-reduced-transparency: reduce`。対応するブラウザーだけ）
- コントラストを上げる設定（`prefers-contrast: more`）
- 強制カラーモード（`forced-colors: active`）
- `backdrop-filter` のないブラウザー
- 印刷

設定を変えると、ページを開いたまま切り替わる。サーバーで描画した画面でも、最初の表示から不透明になる。

## 4. 色とコントラスト

値は `glass.css` の `--glass-*` にまとめてある。製品で変える場合は、`glass.css` の後に読み込む CSS で、`:root`（ライト）と `.dark`（ダーク）の値を上書きする。

| 変数 | 内容 | ライト | ダーク |
| --- | --- | --- | --- |
| `--glass-sidebar-density` | Sidebar の面の濃さ（`--popover` の割合） | 52% | 71% |
| `--glass-header-density` | ヘッダーと Bottom Navigation の面の濃さ | 52% | 71% |
| `--glass-menu-density` | メニュー、Dialog などの面の濃さ | 58% | 72% |
| `--glass-foreground` | 浮く面の上の文字とアイコン | `#000` | `#fff` |
| `--glass-destructive-share`、`--glass-destructive-highlighted-share` | 破壊的な操作とエラーの文字で、`--destructive` を残す割合。後の値は、ハイライトした項目 | 42%、30% | 36%、8% |
| `--glass-status-share` | 浮く面の上の `success`、`warning`、`info` で、元の色を残す割合 | 40% | 40% |
| `--glass-input-share` | 浮く面の上の入力欄、Checkbox、選択中の Tab などの枠で、`--border-strong` を残す割合 | 80% | 60% |
| `--glass-tooltip-density` | Tooltip の面の濃さ（`--foreground` の割合） | 82% | 82% |
| `--glass-blur` | 背後のぼかし | 10px | 10px |
| `--glass-sidebar-saturation`、`--glass-saturation` | 背後の色の強さ | 3、1.7 | 2.5、1.8 |
| `--glass-background` | `GlassBackground` の地の色 | `--background` | `--background` |
| `--glass-background-plane` | `GlassBackground` の面の灰色 | `#8f949c` | `#55585e` |
| `--glass-surface-rim`、`--glass-rim`、`--glass-tint-rim` | 縁の光と影 | | |

浮く面は動く内容の上に重なるため、背後が真っ黒でも真っ白でも、選択中の項目の文字が 4.5:1 以上になる濃さにしている。Sidebar の背後にいつも静かな背景だけがある製品では、`--glass-sidebar-density` を下げてよい（例：ライト 40%、ダーク 62%）。下げる場合は、製品の画面で文字のコントラストを確かめる。

- 浮く面の上では、補助の文字（`muted-foreground`）も `--glass-foreground` で表示し、選択中の面と線を半透明にする。
- 浮く面の上では、入力欄、Checkbox、Radio Group、選択中の Tab の枠を濃くし（ダークでは明るくし）、背後が真っ黒でも真っ白でも 3:1 以上にする。ページの上に直接置く部品の枠は、標準の色のまま。
- 浮く面の上では、リンクの Button の文字も `--glass-foreground` で表示する。下線は残る。
- 浮く面の上では、次の縁と面は 3:1 に届かない場合がある：読み取り専用の入力欄の枠、Outline の Button の縁、オフの Switch の面（つまみは見分けられる）、主の色が青や紫などの製品での、オンの Checkbox の縁（チェックの印は見分けられる）。
- 読み取り専用の入力欄は、標準の面のまま。
- ダークの色は、`.dark` のクラスで切り替える（Foundation の `dark:` と同じ）。

## 5. DOM

ガラスの面を持つ要素に `data-surface="glass"` が付く。標準の面では、属性を付けない。

## 6. 検品

`preview/tests/glass.spec.ts`。プレビューでは、URL に `?surface=glass`、または `?surface=menu,control` を付けると確認できる。公式サイトの Gallery は、最初からガラスで表示する（[Gallery](registry-gallery/gallery.md#surface)）。
