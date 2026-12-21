# Field

ラベル、説明、入力欄、エラーを、同じ構造と同じ関連付けで組み合わせる。

| | |
| --- | --- |
| 実装 | [`registry/components/ui/field.tsx`](../../../registry/components/ui/field.tsx) |
| 元にした実装 | shadcn/ui の Field（名前と構造）、Base UI の Field と Fieldset（関連付け） |
| 状態 | v0.1 確定 |

## 1. Purpose

すべての入力項目で、見た目と支援技術への伝わり方をそろえる。ラベル、説明、エラーと入力欄の関連付けを、製品が個別に書かなくてよいようにする。

## 2. Usage

- 入力系コンポーネントは、原則として Field の中に置く。
- 検証の規則は持たない。エラーの有無は `invalid`、文字は `FieldError` で製品が渡す。
- 必須・任意の印をどちらに付けるかはフォームが決める（[forms.md](forms.md#3-必須と任意)）。

## 3. Anatomy

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/field-anatomy-dark.svg">
  <img alt="入力項目の構造。上から FieldLabel、入力欄、FieldDescription、FieldError。各部分の間隔は 8px。" src="../../diagrams/field-anatomy-light.svg">
</picture>

| 部品 | 役割 | 元の要素 |
| --- | --- | --- |
| `Field` | 1 つの項目。`invalid`、`disabled`、`name` を受け取る | Base UI `Field.Root` |
| `FieldLabel` | ラベル。入力欄と自動で関連付ける | Base UI `Field.Label`（描画は `Label`） |
| `FieldDescription` | 補足。`aria-describedby` に入る | Base UI `Field.Description` |
| `FieldError` | エラー。アイコンと文字。`aria-describedby` に入る | Base UI `Field.Error` |
| `FieldContent` | 横に並べるとき、ラベルと説明をまとめる | `div` |
| `FieldItem` | Checkbox や Radio の選択肢を 1 つずつ囲む | Base UI `Field.Item` |
| `FieldSet`、`FieldLegend` | 項目のまとまりと、その名前 | Base UI `Fieldset` |
| `FieldGroup` | 項目を 16px の間隔で並べる | `div` |
| `FieldRequiredMark`、`FieldOptionalMark` | 必須の `*`、任意の「任意」 | `span` |
| `FieldLabelRow` | ラベルの行。`status` に渡したエラーの短い文を、行の終わりに示す（読み上げない）。ラベルと同じ行に収まらない場合は、短い文を次の行へ送る（省かない） | `div` |
| `FieldStatus` | ラベルの行の短い文（読み上げない。収まらない場合は折り返し、省かない）。`FieldLabelRow` の `status` はこれで示す。確認の結果のように、文字の色（`variant`）や data 属性を製品が決める短い文は、`FieldLabelRow` の子に置く | `span` |
| `FieldControl` | 入力欄（Input、Textarea）を 1 つ囲む。`invalid` の間、入力欄の中の末尾にエラーのアイコンを示す。アイコンの位置の余白は常に取る | `div` |

### 互換のために提供する部品

shadcn/ui のコードを移すときのために提供する。Flow Design の新しいフォームでは使わない。

| 部品 | 役割 | Flow Design での標準 |
| --- | --- | --- |
| `FieldSeparator` | 線で項目を区切る。文字を添えられる（「または」など） | 区切りは余白（`FieldGroup`、`FieldSet` の間隔）で表す（美的基準 03） |
| `FieldTitle` | ラベルではない見出し | `FieldLabel` と `FieldLegend` を使う。使う場合は、操作要素に `aria-labelledby` で名前を付ける |

`FieldLegend` は、まとまりの見出しには `variant="legend"`（20px）、選択肢のグループ名には `variant="label"`（14px、500）を使う。

## 4. Variants

| `orientation` | 並び | 使うもの |
| --- | --- | --- |
| `vertical`（既定） | ラベル、入力欄、説明、エラーを上から 8px 間隔で並べる | Input、Textarea、Select |
| `horizontal` | 操作部品とラベルを横に並べ、行の高さを 48px 以上にする。行全体が押せる範囲になる | Checkbox、Switch |

## 5. Behavior

- `FieldLabel` を押すと、入力欄にフォーカスが移る。Checkbox と Switch は切り替わる。
- `Field` の `invalid` を指定すると、入力欄に `aria-invalid="true"` と `data-invalid` が付き、枠が `destructive` になる。
- `FieldDescription` と `FieldError` の id は、入力欄の `aria-describedby` に自動で入る。
- `disabled` を指定すると、中の入力欄とラベルが無効の見た目になる。
- `FieldError` に文字を渡したときは常に表示する（Base UI の `match={true}`）。文字を渡さない場合は、Base UI の検証結果に従う。
- `className="sr-only"` の `FieldError` も、入力欄の説明になる。エラーをラベルの行の短い文で示す場合に使う（Blur で現れるエラーが、押している操作や開いている一覧を動かさないため。Item 43。[forms.md](forms.md#4-エラー)）。
- 規則のエラー（未入力、文字数、形式、範囲）は、`FieldLabelRow` の短い文、`FieldControl` のアイコン、`sr-only` の `FieldError` の全文で示す（Item 50）。既定の文字の大きさでは、エラーが出ても項目の高さは変わらない（短い文は、ラベルと同じ行に収まる長さにする）。短い文は製品が決める（全文から作らない）。保存の時にサーバーが返したエラーは、入力欄の下に見える `FieldError` で示す。
- `FieldLabelRow` は短い文を省かない。ブラウザーの文字の大きさを大きくした場合などに、短い文がラベルと同じ行に収まらないときは、短い文を次の行の先頭へ送り、その行にも収まらない場合は短い文の中で折り返す。ラベルも、1 つで行の幅を超える場合は折り返す。このときは項目が短い文の 1 行と行の間隔（0.25rem）だけ高くなり、下の内容が同じだけ動く（20px で 29.1px、24px で 34.9px。[forms.md](forms.md#4-エラー)）。以前は収まらない部分を省いた（`truncate`）が、全文は `sr-only` で画面にないため、文字の大きさが 20px の 320px の幅で短い文の一部しか見えなかった（PR #112 の独立レビュー M1）。
- `FieldControl` は、中の入力欄の末尾の余白を 44px（`pe-11`）にする。エラーとフォーカスで余白を変えない（Textarea の折り返しと高さ、日付の入力欄のカレンダーのボタンの位置を変えない。WebKit は、フォーカスのある入力欄の余白が変わるとページをスクロールする）。アイコンは 1 行目の中央に置く。
- `FieldControl` が電話番号（`type="tel"`）の入力欄を囲む場合は、囲みを左から右の向き（`direction: ltr`）にする。Chromium は、右から左の文書でも `type="tel"` の入力欄を左から右で表示するため、囲みの末尾に置いたアイコンが余白の反対側に移り、番号の先頭の数字に重なった（PR #112 の独立レビュー N1）。

```tsx
<Field name="email" invalid={!!error}>
  <FieldLabel>メールアドレス</FieldLabel>
  <Input type="email" required autoComplete="email" />
  <FieldDescription>請求書の送付先になる</FieldDescription>
  {error && <FieldError>{error}</FieldError>}
</Field>
```

規則のエラーを配置を変えずに示す場合（`rule` は、製品が値から判定した規則のエラーの種類）。

```tsx
<Field invalid={!!error}>
  <FieldLabelRow status={rule === "format" ? "例：you@example.com" : null}>
    <FieldLabel>メールアドレス</FieldLabel>
  </FieldLabelRow>
  <FieldControl invalid={rule !== null} className="sm:max-w-80">
    <Input type="email" autoComplete="email" />
  </FieldControl>
  {error && <FieldError className={rule ? "sr-only" : undefined}>{error}</FieldError>}
</Field>
```

確認の結果（エラーではない結果を含む）を示す場合は、`FieldLabelRow` の子に `FieldStatus` を置く（`variant="muted"` はエラーではない結果）。

```tsx
<FieldLabelRow className="max-w-64">
  <FieldLabel>顧客コード</FieldLabel>
  {result && <FieldStatus variant={result.kind === "valid" ? "muted" : "destructive"}>{result.short}</FieldStatus>}
</FieldLabelRow>
```

## 6. Anti-patterns

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| エラーをフォームの上にだけ表示する | どの項目の問題かわからない | 入力欄の直下に `FieldError` を置く。概要は補助として使う |
| `id` と `htmlFor` を手で書き、Field を使わない | 関連付けの漏れが起きる | Field を使う |
| Field に検証の規則を組み込む | 製品ごとの規則が部品に混ざる | 規則は製品が持ち、`invalid` で渡す |
| ラベルの行の短い文を `truncate` で省く | 文字を大きくした画面で、短い文の一部しか見えない（全文は `sr-only` で画面にない） | `FieldLabelRow` と `FieldStatus` で示し、収まらない場合は折り返す |
