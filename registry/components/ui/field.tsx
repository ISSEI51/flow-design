import type * as React from "react"
import { Field as FieldPrimitive } from "@base-ui/react/field"
import { Fieldset as FieldsetPrimitive } from "@base-ui/react/fieldset"
import { cva, type VariantProps } from "class-variance-authority"
import { CircleAlert } from "lucide-react"

import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

// Flow Design Field
// shadcn/ui の Field と同じ名前と構造（Field、FieldLabel、FieldDescription、FieldError、
// FieldGroup、FieldSet、FieldLegend、FieldContent）。
// shadcn/ui は div で組み立てるが、Flow Design は Base UI の Field と Fieldset を使い、
// ラベルの関連付け、aria-describedby、aria-invalid を自動で設定する。
// 検証の規則は持たない。エラーの有無は invalid と FieldError で製品が渡す。
// 定義は docs/web/components/field.md を参照。

function FieldSet({ className, ...props }: FieldsetPrimitive.Root.Props) {
  return (
    <FieldsetPrimitive.Root
      data-slot="field-set"
      className={cn(
        "flex min-w-0 flex-col gap-4 has-[>[data-slot=field-legend][data-variant=label]]:gap-2",
        className
      )}
      {...props}
    />
  )
}

function FieldLegend({
  className,
  variant = "legend",
  ...props
}: FieldsetPrimitive.Legend.Props & { variant?: "legend" | "label" }) {
  return (
    <FieldsetPrimitive.Legend
      data-slot="field-legend"
      data-variant={variant}
      className={cn(
        "text-foreground data-[variant=label]:text-ui data-[variant=label]:font-medium data-[variant=legend]:text-heading",
        className
      )}
      {...props}
    />
  )
}

function FieldGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-group"
      className={cn("group/field-group flex w-full flex-col gap-4", className)}
      {...props}
    />
  )
}

const fieldVariants = cva("group/field flex w-full min-w-0", {
  variants: {
    orientation: {
      // ラベル、入力欄、説明、エラーを上から並べる。ラベルと入力欄の間隔は 8px。
      vertical: "flex-col gap-2",
      // Checkbox、Radio、Switch とラベルを横に並べる。行の高さは 48px 以上。
      // ラベルに説明を添えるとき（FieldContent）は上端でそろえ、操作部品を 1 行目の中央に合わせる。
      // 行全体を押せる範囲にする。ラベルの after 疑似要素で行を覆い、隣の行と重ならない。
      horizontal: cn(
        "relative min-h-control flex-row items-center gap-2",
        "[&_[data-slot=field-label]]:after:absolute [&_[data-slot=field-label]]:after:inset-0",
        "*:data-[slot=field-label]:min-h-control *:data-[slot=field-label]:flex-auto",
        "has-[>[data-slot=field-content]]:items-start has-[>[data-slot=field-content]]:py-3",
        "*:data-[slot=field-content]:pt-1 has-[>[data-slot=field-content]]:[&>[role=checkbox]]:mt-1"
      ),
    },
  },
  defaultVariants: { orientation: "vertical" },
})

function Field({
  className,
  orientation = "vertical",
  ...props
}: FieldPrimitive.Root.Props & VariantProps<typeof fieldVariants>) {
  return (
    <FieldPrimitive.Root
      data-slot="field"
      data-orientation={orientation}
      className={cn(fieldVariants({ orientation }), className)}
      {...props}
    />
  )
}

function FieldContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-content"
      className={cn("flex min-w-0 flex-1 flex-col gap-1", className)}
      {...props}
    />
  )
}

// Checkbox Group や Radio Group の選択肢を 1 つずつ囲む。選択肢ごとにラベルを関連付ける。
// 行の高さは 48px 以上。
function FieldItem({ className, ...props }: FieldPrimitive.Item.Props) {
  return (
    <FieldPrimitive.Item
      data-slot="field-item"
      className={cn(
        "relative flex min-h-control items-center gap-2 *:data-[slot=field-label]:min-h-control *:data-[slot=field-label]:flex-auto",
        // 行全体を押せる範囲にする。隣の選択肢の行と重ならない。
        "*:data-[slot=field-label]:after:absolute *:data-[slot=field-label]:after:inset-0",
        className
      )}
      {...props}
    />
  )
}

function FieldLabel({ className, ...props }: FieldPrimitive.Label.Props) {
  return (
    <FieldPrimitive.Label
      data-slot="field-label"
      render={<Label />}
      className={cn("w-fit", className)}
      {...props}
    />
  )
}

// shadcn/ui との互換のために提供する。ラベルではない見出し（ラベルで囲んだ選択肢の題名など）。
// Flow Design の標準のフォームでは FieldLabel を使う。
function FieldTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-label"
      className={cn(
        "flex w-fit items-center gap-2 text-ui leading-snug font-medium group-data-[disabled]/field:opacity-50",
        className
      )}
      {...props}
    />
  )
}

// shadcn/ui との互換のために提供する。区切りは余白を優先し（美的基準 03）、線は必要な場合だけ使う。
function FieldSeparator({ children, className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-separator"
      data-content={!!children}
      className={cn("relative flex h-5 items-center text-ui text-muted-foreground", className)}
      {...props}
    >
      <div role="separator" aria-hidden="true" className="h-px flex-1 bg-border" />
      {children && (
        <>
          <span data-slot="field-separator-content" className="px-2">
            {children}
          </span>
          <div aria-hidden="true" className="h-px flex-1 bg-border" />
        </>
      )}
    </div>
  )
}

function FieldDescription({ className, ...props }: FieldPrimitive.Description.Props) {
  return (
    <FieldPrimitive.Description
      data-slot="field-description"
      className={cn("text-ui text-muted-foreground", className)}
      {...props}
    />
  )
}

// エラーの原因と解決方法を文字で示す。アイコンを添え、色だけで伝えない。
// children を渡したときは、製品の判断で常に表示する（match={true}）。
function FieldError({ className, children, match, ...props }: FieldPrimitive.Error.Props) {
  return (
    <FieldPrimitive.Error
      data-slot="field-error"
      match={match ?? (children ? true : undefined)}
      className={cn("flex items-start gap-2 text-ui text-destructive", className)}
      {...props}
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </FieldPrimitive.Error>
  )
}

// 規則のエラー（未入力、文字数、形式）を、配置を変えずに示す部品（Item 43、Item 50。docs/web/components/forms.md の「エラー」）。
// 別の操作を押した mousedown で Blur が起き、そこでエラーが現れる。入力欄の下に文を足すと、押している操作が動き、押した操作が失われる。
// - FieldLabelRow：ラベルの行の終わりに、エラーの短い文（直し方）を示す。読み上げない（全文は入力欄の説明で伝える）。
//   ラベルと同じ行に収まらない場合は、短い文を次の行へ送る（省かない）。
// - FieldStatus：短い文の部品。FieldLabelRow の status は、これで示す。確認の結果（「使えます」など）のように、色や data 属性を
//   製品が決める短い文は、FieldLabelRow の子に FieldStatus を直接置く。
// - FieldControl：入力欄の中の末尾に、エラーのアイコンを示す。アイコンの幅の余白は、エラーの有無とフォーカスに関係なく常に取る。
// - 全文は className="sr-only" の FieldError（入力欄の説明）。サーバーが返したエラーは、これまでどおり入力欄の下の FieldError。
// 短い文は製品が決める（全文から作らない）。どの規則のエラーかは、製品が値から判定する。

/**
 * ラベルの行。status（短い文）は行の終わりに置く。ラベルと同じ行に収まらない場合は、短い文を次の行の先頭へ送り、その行にも
 * 収まらない場合は短い文の中で折り返す。ラベルも、1 つで行の幅を超える場合は折り返す。
 * 以前は収まらない部分を省いた（truncate）。ブラウザーの文字の大きさを 20px にした 320px の幅で、30 例のうち 11〜13 例の短い文が
 * 一部しか見えず、全文は sr-only で画面になかった（PR #112 の独立レビュー M1。WCAG 1.4.4、1.4.10）。
 * 既定の文字の大きさでは、短い文がラベルと同じ行に収まる長さにする（行の高さは変わらず、下の内容は動かない）。文字を大きくした場合に
 * 限り、行が高くなって下の内容が動くことを受け入れる（文が見えないことの方が問題が大きい。所有者の判断、2026-12-21）
 */
function FieldLabelRow({ className, status, children, ...props }: React.ComponentProps<"div"> & { status?: React.ReactNode }) {
  return (
    <div
      data-slot="field-label-row"
      className={cn("flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1", className)}
      {...props}
    >
      {children}
      {status ? <FieldStatus>{status}</FieldStatus> : null}
    </div>
  )
}

/**
 * ラベルの行の短い文。読み上げない（全文は、入力欄の説明か読み上げの領域で伝える）。省かずに折り返す。
 * variant は文字の色：destructive（既定。エラー）、muted（確認の結果のうち、エラーではないもの。「使えます」など）。
 * 名前は、同じ選択を持つほかの部品（Alert、Badge、Button、DropdownMenuItem、Toast の variant）にそろえる（PR #132 の独立レビュー N1）
 */
function FieldStatus({ className, variant = "destructive", ...props }: React.ComponentProps<"span"> & { variant?: "destructive" | "muted" }) {
  return (
    <span
      aria-hidden="true"
      data-slot="field-status"
      className={cn(
        "min-w-0 text-ui leading-snug [overflow-wrap:anywhere] [word-break:auto-phrase]",
        variant === "muted" ? "text-muted-foreground" : "text-destructive",
        className
      )}
      {...props}
    />
  )
}

/**
 * 入力欄（Input、Textarea）を 1 つ囲み、invalid の間、入力欄の中の末尾にエラーのアイコンを示す。
 * アイコンの位置の余白（padding-inline-end）は常に取り、エラーとフォーカスで変えない。余白が変わると、Textarea は折り返しが変わって
 * 高さが変わり（field-sizing: content）、日付の入力欄はカレンダーのボタンが動く。WebKit は、フォーカスのある入力欄の余白が変わると、
 * その入力欄が見えるようにページをスクロールする（Item 43）。アイコンは 1 行目の中央に置く。
 * 電話番号（type="tel"）の入力欄を囲む場合は、囲みを左から右の向き（direction: ltr）にする。Chromium は、右から左の文書でも
 * type="tel" の入力欄を左から右で表示するため、入力欄の末尾の余白は右に残り、囲みの末尾（end-4）に置いたアイコンは左に移って、
 * 番号の先頭の数字に重なった（PR #112 の独立レビュー N1）。囲みの向きをそろえると、アイコンは余白の側に置かれる
 */
function FieldControl({ className, invalid = false, children, ...props }: React.ComponentProps<"div"> & { invalid?: boolean }) {
  return (
    <div
      data-slot="field-control"
      data-invalid={invalid || undefined}
      className={cn("relative min-w-0 *:data-[slot=input]:pe-11 *:data-[slot=textarea]:pe-11 has-[>input[type=tel]]:[direction:ltr]", className)}
      {...props}
    >
      {children}
      {invalid && (
        <CircleAlert
          aria-hidden="true"
          data-slot="field-control-icon"
          className="pointer-events-none absolute end-4 top-[min(50%,1.5rem)] size-5 -translate-y-1/2 text-destructive"
        />
      )}
    </div>
  )
}

// 必須・任意の表示。どちらを使うかはフォーム全体で決める（docs/web/components/forms.md）。
// 必須は required 属性で支援技術に伝わるため、記号は読み上げない。
function FieldRequiredMark({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span aria-hidden="true" data-slot="field-required" className={cn("text-destructive", className)} {...props}>
      *
    </span>
  )
}

function FieldOptionalMark({ className, children = "任意", ...props }: React.ComponentProps<"span">) {
  return (
    <span data-slot="field-optional" className={cn("font-normal text-muted-foreground", className)} {...props}>
      {children}
    </span>
  )
}

export {
  Field,
  FieldContent,
  FieldControl,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldItem,
  FieldLabel,
  FieldLabelRow,
  FieldLegend,
  FieldOptionalMark,
  FieldRequiredMark,
  FieldSeparator,
  FieldSet,
  FieldStatus,
  FieldTitle,
}
