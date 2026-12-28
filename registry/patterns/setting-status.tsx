"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import { Check, CircleAlert, Info, LoaderCircle, RotateCw, TriangleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

import type { SettingSaveState } from "@/patterns/setting-save"

// Flow Design Setting Status（Patterns / System & Account / Settings）
// 設定の 1 行（Settings Row）と、保存の状態の表示。定義は docs/web/patterns/settings.md を参照。
// - SettingRow：設定の名前と補足を左、操作（Switch、Select、Button）を右に置く 1 行（Settings Row）。Field で名前と操作を関連付ける。
//   行の幅が足りない場合は、操作を名前の下へ縦に移す（Container Query）。Switch など小さな操作は layout="inline" で横に保つ。
//   設定の項目ごとに Card で囲まない。行の間は余白（16〜24px）で区切る。
// - SettingSaveStatus：保存の単位の状態（保存中、保存しました、確定した失敗、バリデーションによる拒否、権限不足、競合、
//   結果の不明、再取得した値の反映（replaced）、未保存の変更）を示す。見える文は原因だけの短い文（1 行。アイコンと文字）で、全文は常に置いた読み上げの領域
//   （role="status"、sr-only）の中身を変えて伝える。
//   結果が不明な場合と競合の場合だけ「保存されたかを確認」を置く（サーバーの値を取得し直す。同じ保存を送り直さない）。
//   アイコンだけのボタン（aria-label と Tooltip で名前を示す）で、状態のアイコンの位置に置く。
//   製品の文（describe の理由）が短い文より多くを伝える場合は、短い文を Popover を開くボタンにして全文を示す（キーボードとタッチで開ける）。
//   失敗の全文は、操作の説明（aria-describedby）にもする（SettingRow の中では Field が関連付ける。フォームの保存のボタンには messageId で関連付ける）。
//
// この部品が守ること
// - 状態を色だけで伝えない（文字とアイコン）。Destructive の色は、処理されなかったことが確かな失敗（確定した失敗と
//   バリデーションによる拒否）だけに使う（権限不足、競合、結果の不明は warning）。
// - 状態が変わってもフォーカスを動かさない。
// - 状態が変わっても配置を変えない。SettingRow では、状態を名前の行の終わりに置く（名前と補足、操作の高さを変えない）。
//   保存中から結果への変化（通信の後に起きる）で幅も変えない（保存中の後に現れうる短い文の、いちばん長い幅を保つ）。
//   再取得（replace）で状態が古くなった項目も、場所を消さずに replaced を示す（取得の応答の後に、名前の折り返しと行の高さを変えない）。
//   次の行の一覧を開いている間や、次の操作を押している間に結果が届いても、次の行は動かない。
// - 読み上げの領域は display: none にしない（中身が空の間は高さ 0 になる）。
//
// この部品が持たないもの（製品の責務）
// - 保存の処理と状態（useInstantSettings、useSettingsForm）、文言の内容。

/**
 * SettingRow の状態の場所（Field の中）に置いたか。Field の中だけ、失敗の全文を FieldDescription にして操作に関連付ける
 * （Base UI の Field の部品は、Field の外に置くと例外になる）
 */
const SettingRowStatusContext = React.createContext(false)

function SettingRow({
  label,
  description,
  status,
  layout = "auto",
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  /** 設定の名前（14px / 500）。操作の名前になる */
  label: React.ReactNode
  /** 補足の説明、出所（組織の標準に従っている、組織のポリシー）、変更できない理由（14px）。操作の説明として読み上げる */
  description?: React.ReactNode
  /** 保存の状態（SettingSaveStatus）。名前の行の終わりに置く */
  status?: React.ReactNode
  /** auto：幅が足りなければ操作を名前の下へ移す。inline：常に横に並べる（Switch など小さな操作） */
  layout?: "auto" | "inline"
  /** 操作（Switch、Select、Input、Button）。1 つの行に 1 つの設定を置く */
  children: React.ReactNode
}) {
  return (
    <div data-slot="setting-row" data-layout={layout} className={cn("@container/setting-row min-w-0", className)} {...props}>
      <div
        className={cn(
          "grid min-w-0 gap-x-6 gap-y-3",
          layout === "inline"
            ? "grid-cols-[minmax(0,1fr)_auto] items-start"
            : "grid-cols-1 @md/setting-row:grid-cols-[minmax(0,1fr)_auto] @md/setting-row:items-start"
        )}
      >
        {/* Field で名前と補足を操作に関連付ける。Field 自体は配置に加わらない（display: contents） */}
        <Field className="contents">
          <div data-slot="setting-row-text" className="flex min-w-0 flex-col gap-1 pt-1">
            {/* 保存の状態は名前の行の終わりに置く（状態が変わっても、行の高さと次の行の位置を変えない）。
                「保存されたかを確認」のボタンは Field の操作として関連付けない（Button は Field の文脈を使わない）。
                - 既定の文字の大きさ（ルートの文字の大きさ 16px）：PR #132 と同じ配置。状態は名前の横（行の終わり）に置き、状態の場所は名前の行の
                  65% まで。名前は残りの幅で折り返す（名前の要素の flex-basis は 0）。状態の中身の幅（SettingSaveStatus 以外を渡した場合を
                  含む）によらない（PR #135 の独立レビュー M1）。名前の行が 0.75rem ÷ 35%（34.29px）より狭い場合だけは、状態の場所と列の間隔が
                  行の幅を超えることがあり、その場合は状態が名前の下へ移る（PR #132 では、名前の幅が 0 になり、状態が行の終わりからはみ出した。
                  出荷している画面の名前の行は 168px 以上）。
                - 文字を大きくした画面（16px より大きい）：名前に残る幅が下限より狭くなる場合は、名前を縮めずに、状態を名前の下（次の行の先頭）へ
                  移す（FieldLabelRow と同じ。Item 50、PR #132 の差分のレビュー D2。以前は状態の場所が名前の行の 65% まで広がり、名前が 1 行に
                  2〜3 文字になった。640px・32px で 12 行）。状態の場所は名前の行の幅まで。下限は名前の要素の flex-basis で決める：
                  - SettingSaveStatus の短い文を示している間：名前の幅そのもの（(1rem - 16px) に 9999 を掛けた値。名前の行の幅を超え、max-w-max で
                    名前の文字の幅までになる）。名前の横に収まらない状態は名前の下へ移り、状態が現れても名前の行数は変わらない。
                  - それ以外（状態を示す前、SettingSaveStatus 以外の中身）：名前の行の 35% から列の間隔を引いた幅と、名前の文字の 3.25 文字分の、
                    広い方（状態を示す前に名前の幅そのものにすると、空の状態の場所だけが次の行へ移り、名前の下に行の間隔が空く）。
                  16px と、16px より大きい場合を、(1rem - 16px) に 9999 を掛けた値で分ける（16px で 0、それより大きいと名前の行の幅を超える）。
                状態の場所の幅は保存中から結果まで変わらない（保存の後に現れうる短い文のいちばん長い幅）ため、名前の横か下かも、結果が届いた時に
                変わらない。名前の要素は文字の幅までにする（max-w-max。名前の右の空いた場所を押しても操作に触れない） */}
            <div
              data-slot="setting-row-label-line"
              className="group/setting-row-label-line flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1"
            >
              <FieldLabel
                data-slot="setting-row-label"
                className="max-w-max min-w-0 grow basis-[min(max(3.25em,calc(35%_-_0.75rem)),calc((1rem_-_16px)_*_9999))] text-ui font-medium [word-break:auto-phrase] group-has-[[data-slot=setting-save-status-short]]/setting-row-label-line:basis-[calc((1rem_-_16px)_*_9999)]"
              >
                {label}
              </FieldLabel>
              {/* 状態の場所の中で、文字を大きくして収まらない短い文は折り返す（省かない。Item 50、PR #132 の独立レビュー S1） */}
              {status && (
                <SettingRowStatusContext.Provider value={true}>
                  <div data-slot="setting-row-status" className="flex max-w-[min(100%,max(65%,calc((1rem_-_16px)_*_9999)))] shrink-0">
                    {status}
                  </div>
                </SettingRowStatusContext.Provider>
              )}
            </div>
            {description && <FieldDescription className="[word-break:auto-phrase]">{description}</FieldDescription>}
          </div>
          <div data-slot="setting-row-control" className="flex min-w-0 flex-wrap items-center gap-2">
            {children}
          </div>
        </Field>
      </div>
    </div>
  )
}

type StatusTexts = {
  /** 保存中（見える文と読み上げの文） */
  saving: string
  /** 保存されたかを確認している間の読み上げの文 */
  verifying: string
  /** 保存されたかを確認している間の見える文 */
  verifyingShort: string
  saved: string
  /** 明示的な保存のフォームの未保存の変更 */
  dirty: string
  /** 確定した失敗の見える文（全文は status.message） */
  failedShort: string
  /** バリデーションによる拒否の見える文（製品の理由が状態の場所に収まらない場合も） */
  invalidShort: string
  /** 権限不足の見える文 */
  forbiddenShort: string
  /** 競合の見える文 */
  conflictShort: string
  /** 結果の不明の見える文 */
  unknownShort: string
  /** 再取得などで、状態を示していた項目にサーバーの値を反映した（replaced）。読み上げの文 */
  replaced: string
  /** replaced の見える文 */
  replacedShort: string
}

const defaultSaveStatusTexts: StatusTexts = {
  saving: "保存中…",
  verifying: "保存されたかを確認しています…",
  verifyingShort: "確認中…",
  saved: "保存しました",
  dirty: "保存していない変更があります",
  failedShort: "保存に失敗",
  invalidShort: "使えない値",
  forbiddenShort: "権限なし",
  conflictShort: "変更が競合",
  unknownShort: "結果が不明",
  replaced: "保存されている最新の設定を表示しています。",
  replacedShort: "最新を表示",
}

/**
 * v0.1.2 で追加した文（見える短い文と、replaced の文）。texts を渡す場合は、これらを必ず渡す。v0.1.1 までは失敗の見える文が
 * status.message（利用する側の言語の文）だったため、渡さないと、別の言語の画面に既定の日本語の文が混ざる
 */
type ShortTextKey = "verifyingShort" | "failedShort" | "invalidShort" | "forbiddenShort" | "conflictShort" | "unknownShort" | "replaced" | "replacedShort"

/**
 * 見える短い文は省かない（truncate を使わない）。状態の場所に収まらない場合は、短い文の中で折り返す（Item 50。所有者の判断、2026-12-21：
 * 短い文が見えないことの方が、まれに動くことより問題が大きい）。既定の文字の大きさでは、短い文は 1 行に収まる長さにする（折り返すと
 * 名前の行が高くなり、下の行が動く）。折り返すのは、ブラウザーの文字の大きさを大きくした場合などに限る
 */
const textWrap = "min-w-0 [overflow-wrap:anywhere] [word-break:auto-phrase]"

/** 保存の後に（通信の結果で）現れうる短い文。幅をこのうちのいちばん長い文に保つ */
const settledKeys = ["saving", "verifyingShort", "saved", "failedShort", "invalidShort", "forbiddenShort", "conflictShort", "unknownShort", "replacedShort"] as const

/**
 * 製品の短い文（候補）が、状態の場所（保存中の後に現れうる短い文の、いちばん長い幅）に 1 行で収まるか。
 * 収まる場合だけ示す（場所の幅を変えない。名前が折り返す位置を変えない）。幅が変わった場合（画面の回転など）も確かめ直す
 */
function useFitsSlot(candidate: string | undefined) {
  const slotRef = React.useRef<HTMLDivElement>(null)
  const measureRef = React.useRef<HTMLSpanElement>(null)
  const [fits, setFits] = React.useState(false)
  React.useLayoutEffect(() => {
    const slot = slotRef.current
    const measure = measureRef.current
    if (!candidate || !slot || !measure) {
      setFits(false)
      return
    }
    // 隠れている間（権限の確認の間など）は、幅がどちらも 0 になる。前の結果を保つ（全文を開くボタンを作り直して、フォーカスを失わせない）
    const check = () => {
      if (slot.getClientRects().length > 0) setFits(measure.getBoundingClientRect().width <= slot.getBoundingClientRect().width + 0.5)
    }
    check()
    // 幅が変わった時は、同じフレームの描画の前に反映する。通常の更新は後のフレームで描画されるため、境界の幅を越えた 1 フレームだけ、
    // 収まらない文が省略されて見えた（Item 43 の独立レビュー N2）。文を切り替えても、状態の場所の幅は変わらない（ResizeObserver を繰り返さない）
    const observer = new ResizeObserver(() => flushSync(check))
    observer.observe(slot)
    return () => observer.disconnect()
  }, [candidate])
  return { slotRef, measureRef, fits }
}

function SettingSaveStatus({
  status,
  dirty = false,
  onVerify,
  verifyLabel = "保存されたかを確認",
  messageId,
  announce = true,
  texts,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  status: SettingSaveState
  /** 明示的な保存のフォームの未保存の変更（idle のときに示す） */
  dirty?: boolean
  /** 結果が不明か競合の保存を確かめる（サーバーの値を取得する）。渡さない場合は「保存されたかを確認」を置かない */
  onVerify?: () => void
  verifyLabel?: string
  /**
   * 失敗の全文の要素の id。フォームの保存のボタンの aria-describedby に渡す（SettingRow の中では Field が関連付けるため不要）。
   * 渡すと、失敗していない間も空の要素を置く（参照先をなくさない）
   */
  messageId?: string
  /** 変化を読み上げるか。false は、同じ結果をページの読み上げの領域が伝える画面で使う（role を付けない） */
  announce?: boolean
  /**
   * 文（英語などの画面）。保存の後に現れうる見える文（saving、verifyingShort、saved と、失敗の *Short、replacedShort）は、既定の文字の
   * 大きさで、名前の行が最も狭い場合にも名前の横に 1 行で収まる長さにする（名前の行が 168px で 109px まで。アイコンと間隔の 22px を含む）。
   * いちばん長い既定の文より長い文は、状態の場所を広げる（既定の文字の大きさでは名前の行の 65% まで広げ、それを超える部分は状態の場所の中で折り返す）
   */
  texts?: Partial<Omit<StatusTexts, ShortTextKey>> & Pick<StatusTexts, ShortTextKey>
  "data-testid"?: string
}) {
  const t = { ...defaultSaveStatusTexts, ...texts }
  const inRow = React.useContext(SettingRowStatusContext)
  const s = status.state
  // 読み上げの文（全文）
  const text =
    s === "saving"
      ? t.saving
      : s === "verifying"
        ? t.verifying
        : s === "saved"
          ? t.saved
          : s === "replaced"
            ? t.replaced
            : s === "idle"
              ? dirty
                ? t.dirty
                : ""
              : "message" in status
                ? status.message
                : ""
  // 見える文（原因だけの短い文）
  const short =
    s === "saving"
      ? t.saving
      : s === "verifying"
        ? t.verifyingShort
        : s === "saved"
          ? t.saved
          : s === "replaced"
            ? t.replacedShort
            : s === "idle"
              ? dirty
                ? t.dirty
                : ""
              : s === "failed"
                ? t.failedShort
                : s === "invalid"
                  ? t.invalidShort
                  : s === "forbidden"
                    ? t.forbiddenShort
                    : s === "conflict"
                      ? t.conflictShort
                      : t.unknownShort
  const failure = "message" in status ? status : null
  // 製品の短い文（原因）。バリデーションの拒否は、製品の理由そのもの。状態の場所に収まる場合だけ示す
  const candidate = failure ? (failure.short ?? (s === "invalid" && failure.described ? failure.message : undefined)) : undefined
  const { slotRef, measureRef, fits } = useFitsSlot(candidate)
  const visible = candidate && fits ? candidate : short
  // 製品の文が見える文より多くを伝える場合だけ、Popover で全文を示す
  const detail = failure?.described && failure.message !== visible ? failure.message : null
  const definite = s === "failed" || s === "invalid"
  const warning = s === "unknown" || s === "forbidden" || s === "conflict"
  const verify = (s === "unknown" || s === "conflict") && onVerify
  const Icon = s === "saving" || s === "verifying" ? LoaderCircle : s === "saved" ? Check : s === "replaced" ? Info : definite ? CircleAlert : warning ? TriangleAlert : null
  const tone = definite ? "text-destructive" : warning ? "text-warning" : "text-muted-foreground"
  // 未保存の変更（入力と同時に変わる）を除き、保存の後に現れうる文の幅を保つ（結果が届いても幅を変えない）
  const keepWidth = short !== "" && !(s === "idle" && dirty)
  return (
    <div
      data-slot="setting-save-status"
      data-state={s === "idle" && dirty ? "dirty" : s}
      data-reason={status.state === "unknown" ? status.reason : undefined}
      className={cn("relative flex min-w-0 items-start", className)}
      {...props}
    >
      {/* 読み上げの領域は常に置き、中身だけを変える（全文）。読み上げない場合（announce が false）は、下の説明と同じ文を 2 回置かない */}
      {(announce || !failure) && (
        <p role={announce ? "status" : undefined} className="sr-only">
          {text}
        </p>
      )}
      {/* 失敗の全文を、操作の説明にもする（フォーカスした時に読み上げる）。SettingRow の中では Field が操作に関連付け、
          それ以外では messageId を操作の aria-describedby に渡す */}
      {(failure || messageId) &&
        (inRow ? (
          <FieldDescription id={messageId} className="sr-only" data-slot="setting-save-status-message">
            {failure?.message ?? ""}
          </FieldDescription>
        ) : (
          <p id={messageId} className="sr-only" data-slot="setting-save-status-message">
            {failure?.message ?? ""}
          </p>
        ))}
      {/* 製品の短い文の幅を測る（配置に加わらない。文は CSS の生成内容で置き、DOM の文字列に含めない） */}
      {candidate && (
        <span aria-hidden="true" className="pointer-events-none invisible absolute size-0 overflow-hidden">
          <span ref={measureRef} data-text={candidate} className="flex w-max gap-1.5 text-ui leading-snug whitespace-nowrap after:content-[attr(data-text)]">
            <span className="size-4 shrink-0" />
          </span>
        </span>
      )}
      {short && (
        // 行の高さは設定の名前（Label の leading-snug）と同じにする。状態が現れても名前の行の高さを変えない
        <div ref={slotRef} data-slot="setting-save-status-short" className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)] text-ui leading-snug", tone)}>
          {/* 幅だけを決める。文は CSS の生成内容（content: attr(data-text)）で置き、DOM の文字列（textContent、ページ内の検索）に含めない */}
          {keepWidth &&
            settledKeys.map((key) => (
              <span
                key={key}
                aria-hidden="true"
                data-text={t[key]}
                className="invisible col-start-1 row-start-1 flex gap-1.5 whitespace-nowrap after:content-[attr(data-text)]"
              >
                <span className="size-4 shrink-0" />
              </span>
            ))}
          <span className="col-start-1 row-start-1 flex min-w-0 items-start gap-1.5">
            {verify && (
              // アイコンだけのボタン（aria-label と Tooltip で名前を示す）。状態のアイコンと同じ位置と幅を占め（行の中で 16px）、押せる範囲（32px）は外へ広げる
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={verifyLabel}
                      onClick={onVerify}
                      className="-mx-2 -mt-1.5 -mb-2.5 shrink-0 text-warning"
                      data-slot="setting-save-status-verify"
                      data-testid={props["data-testid"] && `${props["data-testid"]}-verify`}
                    >
                      <RotateCw aria-hidden="true" />
                    </Button>
                  }
                />
                <TooltipContent>{verifyLabel}</TooltipContent>
              </Tooltip>
            )}
            {detail ? (
              // 全文を開くボタン（キーボードとタッチで開ける）。見える文が名前になる。行の中の高さは文と同じにし、押せる範囲は上下へ広げる
              <Popover>
                <PopoverTrigger
                  render={
                    <button
                      type="button"
                      data-slot="setting-save-status-detail"
                      className="-my-1.5 flex min-w-0 cursor-pointer items-start gap-1.5 rounded-sm py-1.5 text-start underline decoration-dotted decoration-1 underline-offset-4 outline-none focus-visible:focus-ring"
                    />
                  }
                >
                  {!verify && Icon && <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
                  <span data-slot="setting-save-status-text" className={textWrap}>
                    {visible}
                  </span>
                </PopoverTrigger>
                <PopoverContent align="end" aria-label={visible}>
                  <p>{detail}</p>
                </PopoverContent>
              </Popover>
            ) : (
              <>
                {!verify && Icon && <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", (s === "saving" || s === "verifying") && "motion-safe:animate-spin")} />}
                <span aria-hidden="true" data-slot="setting-save-status-text" className={textWrap}>
                  {visible}
                </span>
              </>
            )}
          </span>
        </div>
      )}
    </div>
  )
}

export { defaultSaveStatusTexts, SettingRow, SettingSaveStatus }
