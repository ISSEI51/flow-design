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
| `sidebar` | デスクトップの Sidebar、モバイルで Sheet に表示する Sidebar |
| `header` | App Shell のヘッダー、モバイルの Bottom Navigation |
| `menu` | Dropdown Menu、Select、Combobox、Multi Select の一覧、Popover、Date Picker のカレンダー、Command、Tooltip、Toast、Dialog、Alert Dialog、Drawer、Sheet |
| `control` | Button、Input、Textarea、Password Input、Verification Code Input、Select、Combobox、Multi Select、Date Picker の入力欄、Tabs（塗りつぶし型）、View Switcher、Switch、Checkbox、Radio Group、Pagination、File Upload |

1 つの部品だけを変える場合は、その部品の `surface` を指定する。

```tsx
<PopoverContent surface="solid">
```

`surface="glass"` は、選んでいないグループの部品にも効く。ただし `GlassProvider` の中だけで使える。

## 2. 使う場所の判断

- 長い文章や密度の高い表を、ガラスの面の上に置かない。文章と表は、標準の面（`background`、`card`）に置く。
- ガラスの面の中の部品は、ガラスを重ねず、半透明の色と縁だけで表示する。`glass.css` が処理するため、製品の指定は要らない。
- 表の中のボタンと Checkbox も、背後をぼかさない。
- 背景に模様や画像を置かなくても使える。背景を置く場合も、文字の背後に強い模様を置かない。
- 製品が `className` で背景の色を変えた Button などは、製品の色のまま表示する。

### 背景（任意）

`GlassBackground` は、ガラスの面の背後に置く静かな背景である。使わなくてもよい。`position: relative` と `isolation: isolate` を持つ要素の、最初の子として置く。

```tsx
import { GlassBackground } from "@/flow-design/glass/glass-background"

<div className="relative isolate min-h-dvh">
  <GlassBackground />
  <App />
</div>
```

表、グラフ、フォームは、背景の上に直接置かず、`Card` などの不透明に近い面に置く。

## 3. 標準の面で表示する場合

次の場合は、`GlassProvider` の中でも標準の面で表示する。位置と大きさは変わらない。

- 透明を減らす設定（`prefers-reduced-transparency: reduce`。対応するブラウザーだけ）
- コントラストを上げる設定（`prefers-contrast: more`）
- 強制カラーモード（`forced-colors: active`）
- `backdrop-filter` のないブラウザー
- 印刷

設定を変えると、ページを開いたまま切り替わる。

## 4. 色とコントラスト

値は `glass.css` の `--glass-*` にまとめてある。製品で変える場合は、`glass.css` の後に読み込む CSS で、`:root`（ライト）と `.dark`（ダーク）の値を上書きする。

| 変数 | 内容 | ライト | ダーク |
| --- | --- | --- | --- |
| `--glass-sidebar-density` | Sidebar の面の濃さ（`--popover` の割合） | 40% | 62% |
| `--glass-header-density` | ヘッダーと Bottom Navigation の面の濃さ | 46% | 62% |
| `--glass-menu-density` | メニュー、Dialog などの面の濃さ | 46%（Safari は 58%） | 62%（Safari は 72%） |
| `--glass-foreground` | 浮く面の上の文字とアイコン | `#000` | `#fff` |
| `--glass-destructive-share`、`--glass-destructive-highlighted-share` | 破壊的な操作とエラーの文字で、`--destructive` を残す割合。後の値は、ハイライトした項目 | 42%、30% | 36%、12% |
| `--glass-blur` | 背後のぼかし | 10px | 10px |
| `--glass-sidebar-saturation`、`--glass-saturation` | 背後の色の強さ | 2.4、1.7 | 1.9、1.8 |
| `--glass-limit` | 背後の明るさの制限（Safari にはない） | 37% 以上 | 72% 以下 |
| `--glass-surface-rim`、`--glass-rim`、`--glass-tint-rim` | 縁の光と影 | | |

背後の絵は、面の色を重ねる前に明るさを制限する。ライトでは暗い所だけを明るくし、ダークでは明るい所だけを暗くする。これにより、背後が黒（ライト）または白（ダーク）の場合にも、面の色を濃くせずに文字が 4.5:1 を満たす。

Safari（WebKit）では、`backdrop-filter` の `brightness()` が効かないため、明るさを制限しない。代わりに、どの内容の上にも開くメニューと Dialog の面だけを濃くする。

濃さを下げるか `--glass-limit` を外す場合は、製品の画面で文字のコントラストを確かめる。

- 浮く面の上では、補助の文字（`muted-foreground`）も `--glass-foreground` で表示し、選択中の面と線を半透明にする。
- 入力欄の枠、選択中の Tab の枠、エラーの枠は、標準の色（3:1 以上）のまま。
- 読み取り専用の入力欄は、標準の面のまま。
- ダークの色は、`.dark` のクラスで切り替える（Foundation の `dark:` と同じ）。

## 5. DOM

ガラスの面を持つ要素に `data-surface="glass"` が付く。標準の面では、属性を付けない。

## 6. 検品

`preview/tests/glass.spec.ts`。プレビューでは、URL に `?surface=glass`、または `?surface=menu,control` を付けると確認できる。
