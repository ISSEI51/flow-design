"use client"

import * as React from "react"
import { Search } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Command, CommandCollection, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import type { AccessRequirement, AccessSnapshot } from "@/patterns/access"
import { decideAccess, resolveContentAccess, unverifiedStatus } from "@/patterns/access"
import { DataRegionError, LoadingReveal } from "@/patterns/data-states"
import { PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { Section, SectionDescription, SectionHeader, SectionHeading, SectionTitle } from "@/patterns/section-layout"
import { toSettingSearchGroups, type SettingSearchEntry, type SettingSearchItem } from "@/patterns/setting-resolve"
import { VersionedValue, type MaybeVersioned, type SettingSaveState, type SettingVersion, type SubmitOutcome } from "@/patterns/setting-save"
import { SettingSaveStatus } from "@/patterns/setting-status"
import { SettingsBackLink, SettingsLayout, SettingsNav, type SettingsNavGroup } from "@/patterns/settings-layout"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

// Flow Design Pages / Settings：3 つの設定の Page（Profile Settings、Organization Settings、Notification Settings）が共有する枠と部品。
// 定義は docs/web/pages/settings.md を参照。
//
// - SettingsPage：Page Layout（standard、960px）、Page Header（「設定」）、Settings Layout（カテゴリの一覧と内容）、
//   カテゴリの見出しと対象の文、設定の検索（Command）。狭い領域では、カテゴリの一覧と個別のページを分ける。
// - SettingsFormFooter、useSettingsFormUnsaved：明示的な保存のフォーム（useSettingsForm）の操作の行と、移動の確認への登録。
// - SettingsLoadState、SettingsPendingAccess：取得中、取得の失敗、最新の権限の確認中の表示。
//
// この部品が守ること
// - 3 つの Page は、同じカテゴリの一覧（groups）を受け取る。どの入口から来ても、同じカテゴリは同じ移動先になる（製品が groups を作る）。
// - カテゴリの移動と設定の検索の移動は、製品の onNavigate で行う（未保存の変更の確認は、製品のルーターが行う）。
// - 狭い領域の一覧と個別のページの切り替え（view）は、同じ Page の中の表示の状態である（入力中の内容を残す）。
//   一覧へ戻ったら開いていたカテゴリのリンクへ、個別のページへ移ったらカテゴリの見出しへ、フォーカスを移す。
// - 設定の検索の候補は、製品が閲覧の権限で絞った項目だけを渡す（toSettingSearchGroups が visible: false を除く）。
//   候補を選んだら、その項目の操作へフォーカスを移し、画面の中央へスクロールする（動きを減らす設定では動きを付けない）。
//
// この部品が持たないもの（製品の責務）
// - カテゴリと移動先の定義、権限による絞り込み、ルーティング、移動の前の未保存の変更の確認（UnsavedChangesProvider と製品のルーター）。
// - 設定の取得と保存の API。

/** 取得の状態。Page は、取得そのものを行わない（製品が useBrowseData などで取得して渡す） */
export type SettingsLoad<T> =
  | { status: "loading" }
  | { status: "error"; onRetry: () => void }
  | { status: "ready"; value: T }

/**
 * 権限の取得の状態（Registry の useAccess の戻り値をそのまま渡せる）。latest は、操作の直前の判断に使う（commit した最新の状態）。
 * 権限の名前は製品のデータであり、Page は固定しない（必要な権限は requirement で受け取る）。
 */
export type SettingsAccess<P extends string = string> = AccessSnapshot<P, string> & {
  latest: () => AccessSnapshot<P, string>
}

/** 設定の検索の候補。id は、移動先の Page の設定の項目（data-setting-id）。categoryId は、SettingsNav の項目の id */
export type SettingsSearchEntry = SettingSearchEntry

export type SettingsNavigation = {
  /** カテゴリの一覧（適用範囲ごとのグループ）。製品が、閲覧の権限で絞って作る */
  groups: SettingsNavGroup[]
  /** カテゴリを選んだ。item は、設定の検索で選んだ項目（data-setting-id）。製品のルーターで移動する */
  onNavigate: (categoryId: string, item?: string) => void
  /** 狭い領域で、一覧へ戻るリンクの href（同じ Page の一覧の表示。修飾キー付きのクリックで開く先） */
  listHref: string
  /** 設定の検索の候補。渡さない場合は、検索を置かない（項目が少ない製品） */
  search?: readonly SettingsSearchEntry[]
  /** 最初の表示。list は、狭い領域でカテゴリの一覧を示す（戻る操作で、一覧から移った Page に戻った場合など） */
  initialView?: "list" | "detail"
  /** 狭い領域の表示が変わった（製品が、戻る操作で復元するために記録する） */
  onViewChange?: (view: "list" | "detail") => void
  /** 最初に示す設定の項目（data-setting-id）。route の条件などで直接示された場合 */
  item?: string
}

const focusableSelector =
  "input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [role=switch], [role=combobox], [tabindex]:not([tabindex='-1'])"
const isShown = (el: Element | null): el is HTMLElement => !!el && (el as HTMLElement).isConnected && (el as HTMLElement).getClientRects().length > 0

type FocusRequest = { kind: "heading" } | { kind: "nav" } | { kind: "item"; id: string }

/**
 * 設定の項目へ移動する（フォーカスを操作に移し、画面の中央へスクロールする）。項目が取得の後に表示される場合は、表示されるまで待つ（3 秒まで）。
 * 利用者が別の場所へフォーカスを移した場合は、待つのをやめる（利用者の操作を妨げない）
 */
function useFocusRequest(root: React.RefObject<HTMLElement | null>, currentId: string) {
  const [request, setRequest] = React.useState<{ n: number; focus: FocusRequest } | null>(null)
  React.useEffect(() => {
    const el = root.current
    if (!request || !el) return
    const { focus } = request
    const startedWith = document.activeElement
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const attempt = () => {
      // 待っている間に、利用者がほかの操作へフォーカスを移した（移動の後に、枠や App Shell が main や見出しへ移したフォーカスは除く）
      const active = document.activeElement
      const neutral = !active || active === document.body || active === startedWith || active.matches("main, h1, [data-settings-heading]")
      if (!neutral) return true
      if (focus.kind === "heading") {
        const heading = el.querySelector<HTMLElement>("[data-settings-heading]")
        if (!isShown(heading)) return false
        heading.focus()
        return true
      }
      if (focus.kind === "nav") {
        const link = el.querySelector(`[data-setting-category="${CSS.escape(currentId)}"]`)
        if (!isShown(link)) return false
        link.focus()
        return true
      }
      const row = el.querySelector(`[data-setting-id="${CSS.escape(focus.id)}"]`)
      if (!isShown(row)) return false
      const target = row.matches(focusableSelector) ? row : row.querySelector<HTMLElement>(focusableSelector)
      ;(target ?? (row as HTMLElement)).focus({ preventScroll: true })
      row.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" })
      return true
    }
    // 最初の試行は、次の描画の前に行う（移動の後の App Shell の処理が、同じ commit の効果で始まった後にする。
    // その処理は、移動先のページの中へフォーカスが移った場合に、見出しへのフォーカスを取りやめる）
    const observer = new MutationObserver(() => {
      if (attempt()) observer.disconnect()
    })
    const frame = window.requestAnimationFrame(() => {
      if (!attempt()) observer.observe(el, { childList: true, subtree: true, attributes: true })
    })
    const timer = window.setTimeout(() => observer.disconnect(), 3000)
    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [request, root, currentId])
  return React.useCallback((focus: FocusRequest) => setRequest((r) => ({ n: (r?.n ?? 0) + 1, focus })), [])
}

export type SettingsPageProps = {
  locale?: "ja" | "en"
  navigation: SettingsNavigation
  /** 現在のカテゴリ（SettingsNav の項目の id） */
  categoryId: string
  /** カテゴリの名前（見出し。24px / 600） */
  title: string
  /**
   * 適用範囲の文。ナビゲーションの区分（「個人の設定」「組織の設定」）から分からない範囲がある場合だけ渡す
   * （「本社営業部での通知に適用されます」）。省略すると置かない
   */
  scopeText?: React.ReactNode
  /** Page Header の補足（利用者と組織の名前） */
  context?: React.ReactNode
  /** カテゴリの見出しの下、内容の前に置く知らせ（権限の変更など） */
  notice?: React.ReactNode
  children: React.ReactNode
  "data-testid"?: string
}

/** 設定の Page の枠。3 つの設定の Page が使う */
export function SettingsPage({ navigation, categoryId, title, scopeText, context, notice, children, locale = "ja", "data-testid": testId }: SettingsPageProps) {
  const en = locale === "en"
  const [view, setView] = React.useState<"list" | "detail">(navigation.initialView ?? "detail")
  const [searchOpen, setSearchOpen] = React.useState(false)
  const root = React.useRef<HTMLDivElement>(null)
  const requestFocus = useFocusRequest(root, categoryId)
  const onViewChange = React.useRef(navigation.onViewChange)
  React.useLayoutEffect(() => {
    onViewChange.current = navigation.onViewChange
  })
  const changeView = (next: "list" | "detail", focus: FocusRequest) => {
    setView(next)
    onViewChange.current?.(next)
    requestFocus(focus)
  }

  // route の条件などで直接示された項目へ、最初の表示で移動する。同じ Page のまま項目が変わった場合も移動する
  const item = navigation.item
  React.useEffect(() => {
    if (item) requestFocus({ kind: "item", id: item })
  }, [item, requestFocus])

  const searchGroups = React.useMemo(() => (navigation.search ? toSettingSearchGroups(navigation.search) : null), [navigation.search])
  // 候補を選んで閉じたときは、移動先の項目にフォーカスを移すため、検索のボタンへ戻さない。Escape で閉じたときは戻す
  const selected = React.useRef(false)
  const selectSearch = (entry: SettingSearchItem) => {
    selected.current = true
    setSearchOpen(false)
    if (entry.categoryId === categoryId) {
      // 同じカテゴリ：この Page のまま、項目へ移動する（入力中の内容を残す）
      if (view !== "detail") {
        setView("detail")
        onViewChange.current?.("detail")
      }
      requestFocus({ kind: "item", id: entry.value })
    }
    navigation.onNavigate(entry.categoryId, entry.value)
  }

  return (
    <PageLayout width="standard" data-testid={testId}>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{en ? "Settings" : "設定"}</PageHeaderTitle>
          {context && <PageHeaderDescription>{context}</PageHeaderDescription>}
        </PageHeaderContent>
      </PageHeader>
      <div ref={root} data-slot="settings-page" data-view={view} data-category={categoryId}>
        <SettingsLayout
          view={view}
          nav={
            <SettingsNav
              aria-label={en ? "Settings categories" : undefined}
              groups={navigation.groups}
              currentId={categoryId}
              onNavigate={(id) => {
                if (id === categoryId) changeView("detail", { kind: "heading" })
                else navigation.onNavigate(id)
              }}
              header={
                searchGroups && (
                  <Button variant="outline" className="w-full justify-start text-muted-foreground" onClick={() => {
                      selected.current = false
                      setSearchOpen(true)
                    }}
                    data-testid="settings-search-open"
                  >
                    <Search aria-hidden="true" />
                    {en ? "Search settings" : "設定を検索"}
                  </Button>
                )
              }
            />
          }
        >
          <Section level={2} className="gap-12" data-testid="settings-category">
            <div className="flex flex-col gap-2">
              <SettingsBackLink
                href={navigation.listHref}
                onNavigate={() => changeView("list", { kind: "nav" })}
              >
                {en ? "Settings" : "設定"}
              </SettingsBackLink>
              <SectionHeader>
                <SectionHeading>
                  <SectionTitle tabIndex={-1} data-settings-heading="" className="text-section outline-none focus-visible:focus-ring">
                    {title}
                  </SectionTitle>
                  {scopeText && <SectionDescription data-testid="settings-scope">{scopeText}</SectionDescription>}
                </SectionHeading>
              </SectionHeader>
              {/* 見出しに続けて示す（権限の変更、変更できない理由） */}
              {notice && <div className="mt-2">{notice}</div>}
            </div>
            {children}
          </Section>
        </SettingsLayout>
      </div>
      {searchGroups && (
        <Dialog
          open={searchOpen}
          onOpenChange={(open) => {
            if (open) selected.current = false
            setSearchOpen(open)
          }}
        >
          {/* CommandDialog と同じ見た目。CommandDialog は finalFocus を受け取らないため、Dialog で組み立てる（Settings の Pattern と同じ） */}
          <DialogContent
            size="lg"
            showCloseButton={false}
            finalFocus={() => !selected.current}
            className="h-[min(30rem,calc(100dvh-2rem))] gap-0 overflow-hidden p-0"
            data-testid="settings-search-dialog"
          >
            <DialogTitle className="sr-only">{en ? "Search settings" : "設定を検索"}</DialogTitle>
            <DialogDescription className="sr-only">{en ? "Search by name, category, or alias. Use the arrow keys to choose a setting and Enter to open it." : "設定の名前、カテゴリ、別名で検索します。↑↓ で選び、Enter で設定へ移動します。"}</DialogDescription>
            <Command items={searchGroups}>
              <CommandInput placeholder={en ? "Search names and categories" : "設定の名前やカテゴリで検索"} aria-label={en ? "Search settings" : "設定を検索"} data-testid="settings-search-input" />
              <CommandEmpty>{en ? "No matching settings" : "一致する設定がありません"}</CommandEmpty>
              <CommandList>
                {(group: (typeof searchGroups)[number]) => (
                  <CommandGroup key={group.value} items={group.items} heading={group.label}>
                    <CommandCollection>
                      {(entry: SettingSearchItem) => (
                        <CommandItem key={entry.value} value={entry} onSelect={() => selectSearch(entry)}>
                          <span className="min-w-0 flex-1 [word-break:auto-phrase]">{entry.label}</span>
                          <span className="text-caption text-muted-foreground">{entry.category}</span>
                        </CommandItem>
                      )}
                    </CommandCollection>
                  </CommandGroup>
                )}
              </CommandList>
            </Command>
          </DialogContent>
        </Dialog>
      )}
    </PageLayout>
  )
}

// ---------------------------------------------------------------- 取得と権限の状態

/**
 * 読み込み中の Skeleton と、取得の失敗。
 * children を渡すと、行の代わりに children を示す（読み込みの後と同じ部品で、同じ構造と大きさにした Skeleton）。
 * 下に押せる操作がある Section では children を渡し、読み込みの後に下の操作を動かさない（rows は行の数だけを合わせる）。
 * 取得に失敗した場合も、children の大きさの場所を残し、その中の上にエラーを示す（v0.1.2。下の Section の操作を動かさない）
 */
export function SettingsLoadState({ load, title, rows = 3, locale = "ja", children }: { load: Exclude<SettingsLoad<unknown>, { status: "ready" }>; title: string; rows?: number; locale?: "ja" | "en"; children?: React.ReactNode }) {
  if (load.status === "error") {
    const error = <DataRegionError title={locale === "en" ? `Could not load ${title.toLowerCase()}` : `${title}を取得できませんでした`} description={locale === "en" ? "Check your connection and try again." : "通信の状態を確かめて、もう一度お試しください。"} onRetry={load.onRetry} retryLabel={locale === "en" ? "Try again" : undefined} className="content-start" />
    if (!children) return error
    // 読み込みの間と同じ children を、見えず押せない状態で同じ格子に置き、場所の大きさを保つ（エラーの方が高い場合だけ広がる）。
    // エラーの枠は、その場所の高さまで伸ばす（残る余白を枠の外に空けず、エラーの中に置く。文は足さない）
    return (
      <div className="grid" data-testid="settings-error">
        <div aria-hidden="true" inert className="invisible col-start-1 row-start-1 min-w-0">
          {children}
        </div>
        <div className="col-start-1 row-start-1 grid min-w-0">{error}</div>
      </div>
    )
  }
  return (
    <LoadingReveal loading data-testid="settings-loading">
      <div aria-busy="true" className="flex flex-col gap-6">
        <span className="sr-only">{locale === "en" ? `Loading ${title.toLowerCase()}` : `${title}を読み込んでいます`}</span>
        {children ?? Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <span data-slot="skeleton" aria-hidden="true" className="block h-4 w-40 rounded-sm bg-border motion-safe:animate-pulse" />
            <span data-slot="skeleton" aria-hidden="true" className="block h-10 w-full max-w-sm rounded-md bg-border motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
    </LoadingReveal>
  )
}

/** 最新の権限を確認していない間に、保護された設定の値の代わりに示す文 */
export const pendingAccessTexts: Record<"loading" | "error" | "refreshing" | "stale", string> = {
  loading: "権限を確認しています。",
  error: "権限を確認できませんでした。確認できるまで、内容を表示しません。",
  refreshing: "最新の権限を確認しています。確認できるまで、内容を表示しません。",
  stale: "最新の権限を確認できませんでした。確認できるまで、内容を表示しません。",
}
export const englishPendingAccessTexts: typeof pendingAccessTexts = {
  loading: "Verifying access.",
  error: "Could not verify access. Content remains hidden until access is verified.",
  refreshing: "Verifying current access. Content remains hidden until verification completes.",
  stale: "Could not verify current access. Content remains hidden until access is verified.",
}

/** 最新の権限を確認していない状態（確認済みは null）。settingAccess の unresolved に渡す */
export function unresolvedAccess(snapshot: AccessSnapshot<string, string>): "loading" | "error" | "refreshing" | "stale" | null {
  if (snapshot.status === "loading" || snapshot.status === "error") return snapshot.status
  return unverifiedStatus(snapshot)
}

/** 操作の直前に、commit した最新の権限で判断し直す（描画の時点の判断だけに頼らない） */
export function allowedNow(access: SettingsAccess | undefined, requirement: AccessRequirement<string, string> | undefined) {
  if (!access || !requirement) return true
  return decideAccess(access.latest(), requirement).allowed
}

/** 保護された内容の扱い（resolveContentAccess。最新の権限を確認していない間は、既定で表示しない） */
export function contentAccess(access: SettingsAccess | undefined, view: readonly string[], edit: readonly string[]) {
  if (!access) return { mode: "edit", reason: null } as const
  return resolveContentAccess(access, { view, edit })
}

// ---------------------------------------------------------------- 明示的な保存のフォーム

type FormLike = {
  status: SettingSaveState
  dirty: boolean
  saving: boolean
  canDiscard: boolean
  canSubmit: boolean
  submitBlockedReason: "saving" | "unresolved" | "unchanged" | null
  discard: () => void
  verify: () => void
  submit: () => Promise<SubmitOutcome>
}

const blockedTexts = {
  unchanged: "変更がないため、保存していません。",
  unresolved: "前の保存の結果を確認するまで、もう一度保存できません。「保存されたかを確認」で確かめてください。",
} as const

/**
 * 明示的な保存のフォームの操作の行：保存、変更の取り消し、保存の状態。
 * 保存できない間（変更がない、結果が不明か競合）も保存のボタンは無効にせず（フォーカスを失わせない）、押したときに理由を示す。
 * 結果が不明な間は、変更を取り消せない（サーバーに保存された可能性がある）。
 */
/**
 * 保存の状態の英語の文。見える短い文（*Short）は、既定の文字の大きさで、名前の行が最も狭い場合（168px）にも名前の横に 1 行で収まる
 * 長さにする（アイコンと間隔を含めて 109px まで。Linux の DejaVu Sans でも。PR #132 の独立レビュー S1。以前の「Changed elsewhere」は
 * 390px の Switch の行で省かれた）。結果が不明は、保存の結果を確かめていないことを示す「Unverified」（以前の「Unknown」は何が不明かを
 * 示さなかった。PR #132 の差分のレビュー D1。幅は「Checking…」より狭く、状態の場所を広げない）
 */
export const englishSaveStatusTexts = {
  saving: "Saving…",
  verifying: "Checking whether the change was saved…",
  verifyingShort: "Checking…",
  saved: "Saved",
  dirty: "Unsaved changes",
  failedShort: "Not saved",
  invalidShort: "Invalid",
  forbiddenShort: "No access",
  conflictShort: "Conflict",
  unknownShort: "Unverified",
  replaced: "The latest saved setting is shown.",
  replacedShort: "Reloaded",
}
export const englishSaveMessages = {
  instantFailed: "Could not save. The previous setting was restored.",
  formFailed: "Could not save. Your entries are still here. Try again.",
  instantInvalid: "This value could not be saved. The previous setting was restored.",
  formInvalid: "Could not save your entries. Check them and try again.",
  unknown: "Could not confirm whether the change was saved.",
  unknownLocked: "This setting cannot be changed until the result is confirmed.",
  formUnknownLocked: "You cannot save again until the result is confirmed.",
  aborted: "The wait for a response was canceled. Verify whether the change was saved.",
  missing: "The save response did not include this setting, so its result could not be confirmed.",
  forbidden: "You do not have permission to save this change.",
  conflict: "The setting changed elsewhere, so it was not saved. Verify to show the currently saved setting.",
  formConflict: "The setting changed elsewhere, so it was not saved. Your entries remain. Verify to load the currently saved value.",
  notSaved: "The change was not saved. The currently saved setting is shown.",
  formNotSaved: "The change was not saved. Your entries remain.",
  unconfirmedFailed: "Could not save. Verify the previous save result to determine the currently saved setting.",
} as const

export function SettingsFormFooter({ form, saveLabel, testId, blocked, locale = "ja" }: { form: FormLike; saveLabel: string; testId: string; blocked?: string | null; locale?: "ja" | "en" }) {
  const [note, setNote] = React.useState<string | null>(null)
  // 保存の失敗の全文を、保存のボタンの説明にする（押した後もフォーカスはボタンにある）
  const messageId = React.useId()
  const reason = form.submitBlockedReason
  // 保存できるようになったら、理由の文を消す（効果の中で、理由が変わったときだけ）
  const [shownFor, setShownFor] = React.useState(reason)
  if (shownFor !== reason) {
    setShownFor(reason)
    if (reason === null || reason === "saving") setNote(null)
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          loading={form.saving}
          aria-describedby={messageId}
          onClick={(e) => {
            if (blocked) {
              e.preventDefault()
              setNote(blocked)
            } else if (reason === "unchanged" || reason === "unresolved") {
              e.preventDefault()
              setNote(locale === "en" ? reason === "unchanged" ? "There are no changes to save." : "Check the previous save result before saving again." : blockedTexts[reason])
            }
          }}
          data-testid={`${testId}-save`}
        >
          {saveLabel}
        </Button>
        <Button type="button" variant="ghost" disabled={!form.canDiscard} onClick={form.discard} data-testid={`${testId}-discard`}>
          {locale === "en" ? "Discard changes" : "変更を取り消す"}
        </Button>
      </div>
      <SettingSaveStatus status={form.status} dirty={form.dirty} onVerify={form.verify} verifyLabel={locale === "en" ? "Check save result" : undefined} texts={locale === "en" ? englishSaveStatusTexts : undefined} messageId={messageId} data-testid={`${testId}-status`} />
      <p role="status" className="text-ui text-muted-foreground empty:hidden" data-testid={`${testId}-blocked`}>
        {note ?? ""}
      </p>
    </div>
  )
}

/**
 * 読み込み中に、SettingsFormFooter と同じ大きさで置く Skeleton（ボタンは同じ文字の大きさ。押せない）。
 * 保存の状態の行は、SettingSaveStatus の idle と同じ部品で置く（高さを読み込みの後とそろえる）
 */
export function SettingsFormFooterPlaceholder({ saveLabel, locale = "ja" }: { saveLabel: string; locale?: "ja" | "en" }) {
  return (
    <div className="flex min-w-0 flex-col gap-3" aria-hidden="true">
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton className="w-fit rounded-lg">
          <Button type="button" tabIndex={-1}>
            {saveLabel}
          </Button>
        </Skeleton>
        <Skeleton className="w-fit rounded-lg">
          <Button type="button" variant="ghost" tabIndex={-1}>
            {locale === "en" ? "Discard changes" : "変更を取り消す"}
          </Button>
        </Skeleton>
      </div>
      <SettingSaveStatus status={{ state: "idle" }} />
    </div>
  )
}

/**
 * 明示的な保存のフォームを、移動の確認（Unsaved Changes）の対象に登録する。
 * - 対象：未保存の変更がある間と、保存の結果を確認していない間（結果の不明、競合。「保存されていません」と示さない）。
 * - 「保存して移動」：canSave が true で、保存を送れる間だけ。beforeSave（最新の権限など）が false なら送らず、移動しない。
 * - 「変更を破棄」：form.discard（結果を確認していない間は、form.discard は何もしない）。
 */
export function useSettingsFormUnsaved({
  label,
  form,
  values,
  canSave = true,
  beforeSave,
}: {
  label: string
  form: FormLike
  /** 入力の値（変更の回数の代わりに使う。破棄や保存の後の新しい変更を、確認の対象に戻す） */
  values: unknown
  canSave?: boolean
  beforeSave?: () => boolean
}) {
  const unresolved = form.submitBlockedReason === "unresolved"
  const { submit, discard } = form
  useUnsavedChanges({
    dirty: form.dirty || unresolved,
    saving: form.saving,
    unknown: unresolved,
    label,
    revision: JSON.stringify(values),
    canSave: canSave && form.canSubmit,
    onSave: async () => (beforeSave && !beforeSave() ? false : (await submit()) === "saved"),
    onDiscard: discard,
  })
}

/** 結果が不明か競合の状態を、項目の名前を付けた文にする（即時保存の項目の、常に置いた読み上げの領域で使う） */
export function statusSentence(label: string, status: SettingSaveState, locale: "ja" | "en" = "ja") {
  if (locale === "en") {
    if (status.state === "saved") return `${label} saved`
    if (status.state === "verifying") return `Checking whether ${label} was saved`
    return "message" in status ? `${label}: ${status.message}` : ""
  }
  if (status.state === "saved") return `${label}を保存しました`
  if (status.state === "verifying") return `${label}は、保存されたかを確認しています`
  return "message" in status ? `${label}は、${status.message}` : ""
}

// ---------------------------------------------------------------- 項目と選択肢

/** 単一の選択の設定の 1 項目。項目と選択肢は製品のデータ */
export type PreferenceItem = {
  key: string
  label: string
  description?: string
  options: readonly { value: string; label: string }[]
}

/** 時刻の選択肢（30 分ごと、"HH:MM"） */
export const halfHourTimes = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`)

/** 選択肢に、現在の値（選択肢にない値）を加える */
export const withCurrentTime = (options: readonly string[], current: string) => (options.includes(current) ? [...options] : [...options, current].sort())

// ---------------------------------------------------------------- 取得し直した値の反映

type InstantLike = {
  replace: (values: Record<string, never>, versions?: Record<string, SettingVersion>) => boolean
  statusOf: (key: string) => SettingSaveState
}

/**
 * 即時保存の項目に、取得し直した値（ほかの場所の変更、組織の標準やポリシーの変更の後の取得）を反映する。
 * useInstantSettings は、スコープが変わったときだけ values を読む。同じスコープの取得し直しは replace で反映する（Settings の Pattern）。
 * 古い取得の値で新しい値を上書きしないよう、版が、この画面で確認できた版（取得と保存の応答）より新しい項目だけを反映する
 * （版は数値で増えることを前提にする。数値でない版の項目は反映しない）。
 * 保存中、確認中、結果が不明、競合の項目は反映しない（利用者が「保存されたかを確認」で確かめる。自動では取得し直さない）。
 * 戻り値の track は、save の応答（withVersion）の版を記録する関数。save を包んで使う。
 */
export function useFetchedSettingsSync(s: InstantLike, values: Record<string, unknown>, versions: Record<string, SettingVersion>) {
  const seen = React.useRef<Record<string, number> | null>(null)
  if (seen.current === null) {
    // 最初の描画の版（hook の初期値と同じ）。描画の中で 1 回だけ作り、以後は効果と応答の中で更新する
    seen.current = Object.fromEntries(Object.entries(versions).filter(([, v]) => typeof v === "number")) as Record<string, number>
  }
  const latest = React.useRef(s)
  React.useLayoutEffect(() => {
    latest.current = s
  })
  // 項目の状態。保存中などで反映しなかった項目は、状態が変わった後に、もう一度照合する
  const states = Object.keys(versions)
    .map((key) => s.statusOf(key).state)
    .join(",")
  React.useEffect(() => {
    const known = seen.current!
    const next: Record<string, unknown> = {}
    const nextVersions: Record<string, SettingVersion> = {}
    for (const [key, version] of Object.entries(versions)) {
      if (typeof version !== "number" || version <= (known[key] ?? -Infinity)) continue
      const state = latest.current.statusOf(key).state
      if (state === "saving" || state === "verifying" || state === "unknown" || state === "conflict") continue
      next[key] = values[key]
      nextVersions[key] = version
    }
    if (Object.keys(next).length === 0) return
    if (latest.current.replace(next as Record<string, never>, nextVersions)) Object.assign(known, nextVersions)
  }, [values, versions, states])
  return React.useCallback(<T,>(key: string, result: MaybeVersioned<T>): MaybeVersioned<T> => {
    if (result instanceof VersionedValue && typeof result.version === "number") {
      const known = seen.current!
      known[key] = Math.max(known[key] ?? -Infinity, result.version)
    }
    return result
  }, [])
}
