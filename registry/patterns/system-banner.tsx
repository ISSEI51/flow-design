"use client"

import * as React from "react"
import { ChevronDown, CircleCheck, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { PressOrigin } from "@/lib/press-origin"
import { cn } from "@/lib/utils"

import { ConditionIcon } from "@/patterns/service-state"
import { compareIssues, type SystemCondition, type SystemIssue } from "@/patterns/system-status"

// Flow Design System Banner（Patterns / System & Account / System States）
// 複数のページに影響する問題（オフライン、複数の機能の障害、メンテナンスの事前のお知らせなど）を、App Shell の上部に示す。
// 定義と判断基準は docs/web/patterns/system-states.md を参照。
//
// この部品が守ること
// - Neutral の背景（bg-muted）に、意味のあるアイコンと文で、問題、影響の範囲、必要な行動を示す。
// - 複数の問題は、最も重大な 1 つを示し、ほかは「ほか N 件」にまとめる（開いて確かめられる）。
// - 読み上げは、常に置いた領域（role="status"）の中身を変えて伝える。問題の集合と分類が announceDelay の間変わらなかったときだけ
//   更新し、接続と切断を短時間に繰り返す場合や、自動の再試行のたびに読み上げを繰り返さない。フォーカスを動かさない。
//   immediate の問題（即時の認識が必要な重大な障害、操作を止める必要がある問題）が新たに加わった場合は、遅らせずに更新する。
// - 閉じられるのは dismissible の問題と知らせだけ。閉じた後と、フォーカスのある操作が消えるか、無効か非表示になった後は、フォーカスを
//   Banner の領域か、開いている Popover に移す（<body> に落とさない）。
// - placement="header"：AppShellHeader の中に置く。問題の有無と文の長さに関係なく、同じ幅と高さの場所を取り、ほかの内容を動かさない。
//   題名と影響の範囲を収まる分だけ示し、全文、ほかの問題、操作は、押して開く Popover に示す。狭い場所では、分類の語（「オフライン」
//   など）を示す。アイコンだけでは、オフライン、停止、閲覧だけの状態を見分けられないため、語を示せる幅を確保する。
// - placement="flow"（既定）：置いた位置に全文を示す。高さが内容で決まるため、現れるときと消えるときに、後に続く内容が動く。
// - 主ポインターを押している間は、表示を変えない（押してから離すまでの間に、押した操作が動くか、別の操作に入れ替わると、押下が失われる）。
//   読み上げは待たせない。この部品を常に描画しておく（問題がある間だけ描画すると、現れるときに押下を確かめられず、読み上げの領域も
//   常に置いたことにならない）。
// - 問題がなくなって、別の問題の操作か閉じるボタンの位置に来たものは、0.5 秒の間、ポインターを受け取らない（PressOrigin）。同じ場所を
//   続けて押しても、読んでいない次のお知らせを閉じない。問題を開くボタンと「ほか N 件の問題」は対象にしない（位置も働きも変わらない）。
//
// この部品が持たないもの（製品の責務）
// - 問題の判断と文、表示の安定（useStableIssues）、閉じた状態の保持、配置（placement）の判断。
// - 同じ問題を Toast や Alert で重ねて示さないこと。

type SystemBannerIssue = SystemIssue & {
  /** 問題に対して実際に行える操作（再接続を試す、詳細を見るなど） */
  actions?: React.ReactNode
}

/** 復旧などの知らせ。問題がない間だけ示す */
type SystemBannerNotice = { id: string; title: string; description?: string }

// 文の終わりに句点がなければ補う（「〜です」と「〜できます。」を同じようにつなぐ）
const sentence = (text: string, locale: "ja" | "en") => (/[。．.!?！？]$/.test(text) ? text : `${text}${locale === "en" ? "." : "。"}`)
const sentences = (locale: "ja" | "en", ...parts: (string | undefined)[]) => parts.filter((p): p is string => Boolean(p)).map((part) => sentence(part, locale)).join(locale === "en" ? " " : "")

const announcementOf = (issues: readonly SystemBannerIssue[], notice: SystemBannerNotice | null | undefined, locale: "ja" | "en" = "ja") => {
  if (issues.length === 0) return notice ? sentences(locale, notice.title, notice.description) : ""
  const [first, ...rest] = issues
  const head = sentences(locale, first.title, first.impact, first.action)
  return rest.length > 0 ? `${head}${locale === "en" ? ` There ${rest.length === 1 ? "is" : "are"} ${rest.length} other ${rest.length === 1 ? "issue" : "issues"}.` : `ほかに ${rest.length} 件の問題があります。`}` : head
}

// 狭い場所（placement="header"）で題名の代わりに示す、問題の分類の語。「|」は、2 行にするときに改行できる位置（語の途中で改行しない）。
// tight：語が収まらない幅で使う、短い語。文字を 200% に拡大した 390px のヘッダー（語の幅は約 115px。1 行に日本語 4 文字）に、2 行で収まる長さにする。
//   ない場合は word を使う
// long：7 文字分に近い長い語。語を残すため、アイコンと余白を省く幅を広げる（値は、word が収まる Banner の最小の幅。既定は 5.625rem）。
//   幅は、文字の幅の広い書体（欧文は DejaVu Sans、和文は 1 文字 1.024em の WenQuanYi Zen Hei）でも、3px ほど余るように決めた
type ShortLabel = { word: string; tight?: string; long?: "5.95rem" | "7.25rem" }
const shortLabels: Record<"ja" | "en", Record<SystemCondition | "planned", ShortLabel>> = {
  ja: {
    operational: { word: "正常" },
    connecting: { word: "接続|確認中" },
    offline: { word: "オフライン", tight: "未接続" },
    degraded: { word: "動作が|遅い" },
    "partial-outage": { word: "一部の|障害" },
    outage: { word: "停止中" },
    maintenance: { word: "メンテナンス中", tight: "保守中", long: "7.25rem" },
    recovering: { word: "復旧を|確認中" },
    // conditionLabels の「状態を確認できません」は、狭い場所の 2 行に収まらない
    unknown: { word: "状態|不明" },
    planned: { word: "メンテナンス|予定", tight: "保守|予定", long: "5.95rem" },
  },
  en: {
    operational: { word: "Operational" },
    connecting: { word: "Checking connection", tight: "Online check" },
    offline: { word: "Offline" },
    degraded: { word: "Slow" },
    "partial-outage": { word: "Partial outage" },
    outage: { word: "Outage" },
    maintenance: { word: "Maintenance", tight: "Service paused", long: "5.95rem" },
    recovering: { word: "Recovering", tight: "Coming back" },
    unknown: { word: "Unknown", tight: "Status unclear" },
    planned: { word: "Maintenance planned", tight: "Will pause", long: "5.95rem" },
  },
}
const shortLabelOf = (issue: SystemBannerIssue, locale: "ja" | "en") =>
  // 予定のメンテナンスを「メンテナンス中」と示さない
  shortLabels[locale][issue.condition === "maintenance" && issue.timing === "upcoming" ? "planned" : issue.condition]
const breakable = (word: string) =>
  word.split("|").map((part, index) => (
    <React.Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </React.Fragment>
  ))

const wordClasses = {
  "5.625rem": ["@[5.625rem]/system-banner:hidden", "hidden @[5.625rem]/system-banner:inline"],
  "5.95rem": ["@[5.95rem]/system-banner:hidden", "hidden @[5.95rem]/system-banner:inline"],
  "7.25rem": ["@[7.25rem]/system-banner:hidden", "hidden @[7.25rem]/system-banner:inline"],
  "8.5rem": ["@[8.5rem]/system-banner:hidden", "hidden @[8.5rem]/system-banner:inline"],
} as const

/** 分類の語。幅に収まらない語は、短い語に替える（語の途中で改行しない） */
function ShortLabelText({ label, more }: { label: ShortLabel; more: boolean }) {
  if (!label.tight) return breakable(label.word)
  // ほかの問題の件数（+1）を添える場合は、2 行になる語も短い語にして、件数の場所を残す
  const [tight, word] = wordClasses[more && label.word.includes(" ") ? "8.5rem" : (label.long ?? "5.625rem")]
  return (
    <>
      <span className={tight}>{breakable(label.tight)}</span>
      <span className={word}>{breakable(label.word)}</span>
    </>
  )
}

/**
 * 主ポインター（左ボタン、タッチ、ペン）を押してから、離した後の click が終わるまで、押した時点の値を返す。
 * 離したことが届かない場合（ほかのウィンドウで離した、コンテキストメニューを開いた、タッチがスクロールになった）も、
 * 次のポインターの移動かキーの操作で終える。
 */
function useHeldWhilePressed<T>(value: T): T {
  const [held, setHeld] = React.useState<{ value: T } | null>(null)
  const latest = React.useRef(value)
  React.useLayoutEffect(() => {
    latest.current = value
  })
  React.useEffect(() => {
    let pressing = false
    let timer = 0
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return
      window.clearTimeout(timer)
      if (pressing) return
      pressing = true
      setHeld({ value: latest.current })
    }
    const end = (delay: number) => {
      if (!pressing) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        pressing = false
        setHeld(null)
      }, delay)
    }
    // click は pointerup の後に届く。タッチとペンでは、ブラウザが離した後に改めて mousedown と click を作る場合があるため、click を待つ
    // （届かなければ 300ms）
    const up = (event: PointerEvent) => end(event.pointerType === "mouse" ? 0 : 300)
    const release = () => end(0)
    const move = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.buttons === 0) end(0)
    }
    // 修飾キーは、押しながらポインターを使うため除く（Shift を押しながらのクリックなど）
    const key = (event: KeyboardEvent) => {
      if (!event.repeat && !["Shift", "Control", "Alt", "Meta"].includes(event.key)) end(0)
    }
    document.addEventListener("pointerdown", down, true)
    window.addEventListener("pointerup", up, true)
    window.addEventListener("click", release, true)
    window.addEventListener("pointercancel", release, true)
    window.addEventListener("contextmenu", release, true)
    window.addEventListener("pointermove", move, true)
    window.addEventListener("keydown", key, true)
    window.addEventListener("blur", release)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("pointerdown", down, true)
      window.removeEventListener("pointerup", up, true)
      window.removeEventListener("click", release, true)
      window.removeEventListener("pointercancel", release, true)
      window.removeEventListener("contextmenu", release, true)
      window.removeEventListener("pointermove", move, true)
      window.removeEventListener("keydown", key, true)
      window.removeEventListener("blur", release)
    }
  }, [])
  return held ? held.value : value
}

/** どの問題の操作か（PressOrigin が、前後の位置を比べる） */
const CONTROL_RECORDS = ["data-issue-control"]

function SystemBanner({
  placement = "flow",
  issues: issuesProp,
  notice,
  onDismiss,
  settlingIds = [],
  announceDelay = 1000,
  label,
  dismissLabel,
  locale = "ja",
  className,
  ...props
}: Omit<React.ComponentProps<"section">, "children"> & {
  /** header：AppShellHeader の中の、大きさの変わらない場所。flow：置いた位置に全文（後に続く内容が動く） */
  placement?: "header" | "flow"
  /** 示す問題。現在の問題、予定の順に、重大な順に並べ直す */
  issues: readonly SystemBannerIssue[]
  /** 復旧の知らせなど。問題がない間だけ示す */
  notice?: SystemBannerNotice | null
  /** dismissible の問題と、知らせを閉じる */
  onDismiss?: (id: string) => void
  /** 解消した後、表示を残している問題（useStableIssues の settlingIds）。読み上げない */
  settlingIds?: readonly string[]
  /** 読み上げの内容を更新するまでの時間（ms） */
  announceDelay?: number
  /** 領域の名前 */
  label?: string
  dismissLabel?: string
  /** 追加の問題の件数と読み上げ文の言語。省略時は日本語 */
  locale?: "ja" | "en"
}) {
  label ??= locale === "en" ? "System status" : "システムの状態"
  dismissLabel ??= locale === "en" ? "Dismiss notice" : "お知らせを閉じる"
  const issues = React.useMemo(
    () => [...issuesProp].sort(compareIssues),
    [issuesProp]
  )
  const [expanded, setExpanded] = React.useState(false)
  const sectionRef = React.useRef<HTMLElement>(null)
  const listId = React.useId()
  const currentNotice = issues.length > 0 ? null : (notice ?? null)
  // 画面に示す値。押している間は変えない（読み上げは、下の announced で現在の値を使う）
  const shown = useHeldWhilePressed({ issues, notice: currentNotice })
  const [first, ...rest] = shown.issues
  const shownNotice = shown.notice

  // 読み上げ：問題の集合と分類（と知らせ）が announceDelay の間変わらなかったときだけ更新する。
  // 文の細部（再試行の回数など）の変化と、解消した後に表示を残している問題では更新しない。
  const announced = issues.filter((i) => !settlingIds.includes(i.id))
  const announceKey =
    announced.map((i) => `${i.immediate ? "!" : ""}${i.id}:${i.condition}`).join("|") + (currentNotice ? `#${currentNotice.id}` : "")
  const latest = React.useRef({ issues: announced, notice: currentNotice })
  React.useEffect(() => {
    latest.current = { issues: announced, notice: currentNotice }
  })
  const [announcement, setAnnouncement] = React.useState("")
  // 読み上げた immediate の問題（同じ問題を、遅らせずに繰り返し読み上げない）
  const announcedImmediate = React.useRef<string[]>([])
  React.useEffect(() => {
    const { issues: list } = latest.current
    const fresh = list.some((i) => i.immediate && !announcedImmediate.current.includes(`${i.id}:${i.condition}`))
    const timer = setTimeout(
      () => {
        const { issues: now, notice: n } = latest.current
        announcedImmediate.current = now.filter((i) => i.immediate).map((i) => `${i.id}:${i.condition}`)
        setAnnouncement(announcementOf(now, n, locale))
      },
      fresh ? 0 : announceDelay
    )
    return () => clearTimeout(timer)
  }, [announceKey, announceDelay, locale])

  // 問題が 1 件以下になったら、まとめた一覧を閉じる
  if (expanded && rest.length === 0) setExpanded(false)

  // Popover（placement="header"）。示すものがなくなったら閉じる
  const [open, setOpen] = React.useState(false)
  const popupRef = React.useRef<HTMLDivElement>(null)
  const empty = !first && !shownNotice
  if (open && empty) setOpen(false)

  // フォーカスのある操作（閉じるボタン、再接続など）が消えるか、無効か非表示になったら、開いている Popover か、Banner の領域に移す。
  // React は、描画で取り除いた要素の blur を知らせないため、focusInside は true のまま残る。
  // 外の入力欄を押したときも、blur の途中で document.activeElement が <body> になる。フォーカスを受けられる操作が残っている間は
  // 移さない（移すと、押した入力欄がフォーカスを受けない）
  const focusInside = React.useRef(false)
  const lastFocused = React.useRef<Element | null>(null)
  /** 中の操作で開いた Dialog や Menu の Portal。残っている間のフォーカスは、その部品に任せる */
  const nestedPortal = React.useRef<Element | null>(null)
  const observer = React.useRef<MutationObserver | null>(null)
  const keepFocus = () => {
    const element = lastFocused.current
    const active = document.activeElement
    if (!focusInside.current || !element || nestedPortal.current?.isConnected || (active && active !== document.body && active !== element)) return
    // checkVisibility がない環境（17.4 より前の Safari、jsdom）では、非表示になったことだけを確かめない
    if (element.isConnected && !element.matches(":disabled") && element.checkVisibility?.({ visibilityProperty: true }) !== false) return
    ;(popupRef.current ?? sectionRef.current)?.focus({ preventScroll: true })
  }
  React.useLayoutEffect(keepFocus)
  React.useEffect(() => () => observer.current?.disconnect(), [])
  const focusProps = {
    onFocus: (event: React.FocusEvent) => {
      const element = event.target
      const root = [popupRef.current, sectionRef.current].find((r) => r?.contains(element))
      focusInside.current = true
      lastFocused.current = element
      nestedPortal.current = root ? null : element.closest("[data-base-ui-portal]")
      // 操作が自分の状態だけで変わる場合（実行中に無効にするボタンなど）は、この部品は描画されないため、DOM の変化で確かめる
      observer.current?.disconnect()
      if (!root) return
      observer.current = new MutationObserver(keepFocus)
      observer.current.observe(root, { subtree: true, childList: true, attributeFilter: ["disabled", "hidden", "class", "style"] })
    },
    onBlur: () => {
      focusInside.current = false
      observer.current?.disconnect()
    },
  }

  // 中の操作で画面を移動し、移動先の見出しなどへフォーカスが移った場合は、Popover を閉じる。
  // focusInside は React の木で判定するため、中の操作で開いた Dialog や Menu（別の Portal）は、外として扱わない。React の onFocus は
  // Portal の要素か描画の起点で処理されるため、window に届く時点で更新が済んでいる。
  // Tab で出るときは、Base UI の focus guard が先にフォーカスを受け、閉じる処理と次の操作への移動を行うため、ここでは閉じない
  React.useEffect(() => {
    if (!open) return
    const onFocusIn = (event: FocusEvent) => {
      if (focusInside.current || (event.target instanceof Element && event.target.hasAttribute("data-base-ui-focus-guard"))) return
      setOpen(false)
    }
    window.addEventListener("focusin", onFocusIn)
    return () => window.removeEventListener("focusin", onFocusIn)
  }, [open])

  const dismiss = (id: string) => {
    onDismiss?.(id)
    // 閉じるボタンが消えるため、フォーカスを移す（ほかの問題が残る Popover では、Popover の中に残す）
    const target = placement === "header" && rest.length > 0 ? popupRef.current : sectionRef.current
    target?.focus({ preventScroll: true })
  }

  if (placement === "header") {
    const detailText = first ? [first.impact, first.action].filter(Boolean).join(locale === "en" ? " " : "") : shownNotice?.description
    const more = rest.length > 0 ? (locale === "en" ? `${rest.length} other ${rest.length === 1 ? "issue" : "issues"}` : `ほか ${rest.length} 件の問題`) : null
    const title = first?.title ?? shownNotice?.title
    const details = first
      ? shown.issues.map((i) => ({ id: i.id, icon: <ConditionIcon condition={i.condition} />, condition: i.condition, title: i.title, text: [i.impact, i.action].filter(Boolean).join(locale === "en" ? " " : ""), actions: i.actions, dismissible: i.dismissible }))
      : shownNotice
        ? [{ id: shownNotice.id, icon: <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-success" />, condition: undefined, title: shownNotice.title, text: shownNotice.description, actions: undefined, dismissible: true }]
        : []
    const shortLabel = first ? shortLabelOf(first, locale) : null
    // 語とアイコンの両方を示せない幅（7.125rem 未満。長い語は 8.5rem 未満）では、語を残す
    const triggerIcon = cn("size-4 @[3.5rem]/system-banner:hidden @[10rem]/system-banner:size-5", shortLabel?.long ? "@[8.5rem]/system-banner:block" : "@[7.125rem]/system-banner:block")
    return (
      <section
        ref={sectionRef}
        aria-label={label}
        tabIndex={-1}
        data-slot="system-banner"
        data-placement="header"
        data-empty={empty || undefined}
        // 幅はヘッダーの残り、高さは 3rem。示すものがない間も同じ場所を取り、現れても消えても、ヘッダーと後の内容を動かさない。
        // 最小の幅は、分類の語を 2 行までで示せる幅（文字を拡大した場合も、画面の幅の 30% までにして、ヘッダーからはみ出させない）
        className={cn("@container/system-banner relative flex h-12 min-w-[min(8rem,30vw)] flex-1 items-center outline-none", className)}
        {...props}
      >
        <p role="status" aria-live="polite" aria-atomic="true" data-slot="system-banner-live" className="sr-only">
          {announcement}
        </p>
        {!empty && (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
              data-slot={first ? "system-banner-item" : "system-banner-notice"}
              data-condition={first?.condition}
              data-issue={first?.id}
              {...focusProps}
              className={cn("flex h-12 min-w-11 max-w-full items-center justify-center gap-1 rounded-md bg-muted px-px text-start text-ui text-foreground outline-none hover:bg-accent focus-visible:focus-ring", shortLabel?.long ? "@[7rem]/system-banner:px-1.5" : "@[4.5rem]/system-banner:px-1 @[6.5rem]/system-banner:px-1.5", "@[10rem]/system-banner:gap-2 @[10rem]/system-banner:px-3")}
            >
              {first ? <ConditionIcon condition={first.condition} className={triggerIcon} /> : <CircleCheck aria-hidden="true" className={cn("shrink-0 text-success", triggerIcon)} />}
              {/* 狭い場所：分類の語と、ほかの問題の件数（+1）。3 行目になる件数は「…」になる。題名は読み上げの名前に残す */}
              <span
                data-slot="system-banner-label"
                className="hidden min-w-0 font-medium wrap-anywhere [word-break:keep-all] @[3.5rem]/system-banner:line-clamp-2 @[14rem]/system-banner:hidden"
              >
                {shortLabel ? <ShortLabelText label={shortLabel} more={rest.length > 0} /> : title}
                {rest.length > 0 && (
                  <>
                    {" "}
                    <span aria-hidden="true" className="whitespace-nowrap text-muted-foreground">+{rest.length}</span>
                  </>
                )}
              </span>
              <span className="sr-only min-w-0 @[14rem]/system-banner:not-sr-only @[14rem]/system-banner:flex @[14rem]/system-banner:flex-col">
                <span className="line-clamp-2 font-medium @[32rem]/system-banner:line-clamp-1">{title}</span>
                {detailText && (
                  <span aria-hidden="true" className="hidden truncate text-muted-foreground @[32rem]/system-banner:block">
                    {detailText}
                  </span>
                )}
              </span>
              {more && (
                <span aria-hidden="true" className="hidden shrink-0 text-muted-foreground @[14rem]/system-banner:inline @[20rem]/system-banner:hidden">
                  +{rest.length}
                </span>
              )}
              {more && (
                <span data-slot="system-banner-more" className="sr-only shrink-0 text-muted-foreground @[20rem]/system-banner:not-sr-only">
                  {more}
                </span>
              )}
              <ChevronDown aria-hidden="true" className="hidden size-4 shrink-0 @[10rem]/system-banner:block" />
            </PopoverTrigger>
            <PopoverContent
              ref={popupRef}
              aria-label={label}
              data-slot="system-banner-details"
              align="start"
              className="w-[22.5rem]"
              {...focusProps}
            >
              <PressOrigin records={CONTROL_RECORDS} />
              <ul data-slot="system-banner-list" className="flex flex-col gap-4">
                {details.map((d) => (
                  <li key={d.id} data-issue={d.id} data-condition={d.condition} className="flex items-start gap-3">
                    {d.icon}
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <p className="font-medium [word-break:auto-phrase]">{d.title}</p>
                      {d.text && <p className="text-muted-foreground [word-break:auto-phrase]">{d.text}</p>}
                      {d.actions && <div data-issue-control={d.id} className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">{d.actions}</div>}
                    </div>
                    {d.dismissible && onDismiss && (
                      <Button variant="ghost" size="icon-sm" aria-label={dismissLabel} data-issue-control={d.id} className="-my-1" onClick={() => dismiss(d.id)}>
                        <X />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        )}
      </section>
    )
  }

  return (
    <section
      ref={sectionRef}
      aria-label={label}
      tabIndex={-1}
      data-slot="system-banner"
      data-placement="flow"
      data-empty={empty || undefined}
      {...focusProps}
      className={cn("min-w-0 outline-none", className)}
      {...props}
    >
      <PressOrigin records={CONTROL_RECORDS} />
      <p role="status" aria-live="polite" aria-atomic="true" data-slot="system-banner-live" className="sr-only">
        {announcement}
      </p>
      {first && (
        <div
          data-slot="system-banner-item"
          data-condition={first.condition}
          data-issue={first.id}
          className="flex items-start gap-3 bg-muted px-4 py-3 text-foreground sm:px-6"
        >
          <ConditionIcon condition={first.condition} className="mt-0.5" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-ui font-medium [word-break:auto-phrase]">{first.title}</p>
            {(first.impact || first.action) && (
              <p className="text-ui text-muted-foreground [word-break:auto-phrase]">
                {[first.impact, first.action].filter(Boolean).join(locale === "en" ? " " : "")}
              </p>
            )}
            {(first.actions || rest.length > 0) && (
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
                {first.actions && <div data-issue-control={first.id} className="contents">{first.actions}</div>}
                {rest.length > 0 && (
                  <button
                    type="button"
                    // Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす
                    tabIndex={0}
                    aria-expanded={expanded}
                    aria-controls={listId}
                    data-slot="system-banner-more"
                    onClick={() => setExpanded((v) => !v)}
                    className="inline-flex min-h-10 items-center gap-1 rounded-xs text-ui font-medium underline-offset-4 outline-none hover:underline focus-visible:focus-ring"
                  >
                    {locale === "en" ? `${rest.length} other ${rest.length === 1 ? "issue" : "issues"}` : `ほか ${rest.length} 件の問題`}
                    <ChevronDown
                      aria-hidden="true"
                      className={cn("size-4 transition-transform duration-(--duration-fast) motion-reduce:transition-none", expanded && "rotate-180")}
                    />
                  </button>
                )}
              </div>
            )}
            {rest.length > 0 && (
              <ul id={listId} hidden={!expanded} data-slot="system-banner-list" className="mt-2 flex flex-col gap-3">
                {rest.map((issue) => (
                  <li key={issue.id} data-issue={issue.id} data-condition={issue.condition} className="flex items-start gap-3">
                    <ConditionIcon condition={issue.condition} className="mt-0.5 size-4" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <p className="text-ui font-medium [word-break:auto-phrase]">{issue.title}</p>
                      {(issue.impact || issue.action) && (
                        <p className="text-ui text-muted-foreground [word-break:auto-phrase]">
                          {[issue.impact, issue.action].filter(Boolean).join(locale === "en" ? " " : "")}
                        </p>
                      )}
                      {issue.actions && <div data-issue-control={issue.id} className="flex flex-wrap items-center gap-x-4 gap-y-2">{issue.actions}</div>}
                    </div>
                    {issue.dismissible && onDismiss && (
                      <Button variant="ghost" size="icon-sm" aria-label={dismissLabel} data-issue-control={issue.id} onClick={() => dismiss(issue.id)}>
                        <X />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {first.dismissible && onDismiss && (
            <Button variant="ghost" size="icon-sm" aria-label={dismissLabel} data-issue-control={first.id} className="-my-1" onClick={() => dismiss(first.id)}>
              <X />
            </Button>
          )}
        </div>
      )}
      {shownNotice && (
        <div data-slot="system-banner-notice" className="flex items-start gap-3 bg-muted px-4 py-3 text-foreground sm:px-6">
          <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-ui font-medium">{shownNotice.title}</p>
            {shownNotice.description && <p className="text-ui text-muted-foreground">{shownNotice.description}</p>}
          </div>
          {onDismiss && (
            <Button variant="ghost" size="icon-sm" aria-label={dismissLabel} data-issue-control={shownNotice.id} className="-my-1" onClick={() => dismiss(shownNotice.id)}>
              <X />
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

export { SystemBanner }
export type { SystemBannerIssue, SystemBannerNotice }
