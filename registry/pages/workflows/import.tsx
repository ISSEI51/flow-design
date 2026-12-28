"use client"

import * as React from "react"
import { usePageLocale, usePageText } from "./locale"
import { PageLocaleProvider } from "./locale"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldItem, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { FileUploadDropzone, FileUploadItem, FileUploadList } from "@/components/ui/file-upload"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AccessState } from "@/patterns/access-state"
import { DataRegionError } from "@/patterns/data-states"
import { escapeCsvCell, exportFileName } from "@/patterns/export"
import { FormActions } from "@/patterns/form-layout"
import {
  createImportColumns,
  reconcileImportResult,
  useColumnMapping,
  type ImportField,
  type ImportIntegrity,
  type ImportResult,
  type ImportRowOutcome,
} from "@/patterns/import-mapping"
import { PressOrigin } from "@/lib/press-origin"
import { ColumnMappingList, ImportIssueTable, ImportResultSummary, ImportValidationSummary, importResultAnnouncement, type ImportFilter, type ImportIssue, type ImportOutcome } from "@/patterns/import-review"
import { JobStatusItem, JobStatusList } from "@/patterns/job-status"
import { PageHeader, PageHeaderContent, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { useStepFlow, type StepDefinition } from "@/patterns/step-flow"
import { Stepper } from "@/patterns/stepper"
import { displayJobState, isJobActive, type JobProgress, type JobState } from "@/patterns/system-status"
import { TableScrollArea } from "@/patterns/table-scroll-area"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

// Flow Design Pages：Import（Workflows）
// ファイルの選択 → 項目の対応付け → データの検証 → 内容の確認（ここで取り込む）→ 処理の結果。
// 定義と判断基準は docs/web/pages/import.md を参照。
//
// この Page が持つもの
// - 手順（useStepFlow）、列の対応付け（useColumnMapping）、検証の結果と対応付けのキーの組、重複と部分登録の方式、
//   取り込みの対象の固定（検証した行だけを送る）、結果の照合（reconcileImportResult）、未保存の変更の確認。
// - ファイルを替えたら、前のファイルの対応付けと検証の結果を使わない。対応付けを変えたら、検証をやり直す。
//   遅れて届いた古い読み込みと検証の応答は使わない。
// - 取り込みの開始、失敗した行の再処理は、1 回の操作で 1 回だけ送る。例外は結果が不明として扱い、照会が終わるまで送り直さない。
// - 結果が不明な行は再処理しない（状態の確認を促す）。確定した失敗のうち、サーバーが再試行できるとした行だけを再処理する。
// - キャンセルの要求は、停止の確認ではない（サーバーが停止を確かめるまで「キャンセルを要求しました」）。
//
// この Page が持たないもの（製品の責務。props で受け取る）
// - ファイルの解析（readFile）、行の検証の規則（validate）、取り込みの API と冪等キー、ジョブの状態の取得と更新の知らせ、
//   結果の照会、ファイルの保存（onDownload）、画面の移動。ルーターに依存しない。

export type ImportSource = {
  /** 見出しの行 */
  headers: string[]
  /** データの行。row は元のファイルの行番号（見出しの行を 1 とする） */
  rows: { row: number; cells: string[] }[]
}

/** 対応付けの後の 1 行（登録先の項目の ID と値） */
export type ImportRowValues = { row: number; values: Record<string, string> }

export type ImportRowCheck = {
  row: number
  /** valid：登録できる。review：確認が必要（登録済みの記録との重なり）。error：登録できない */
  state: "valid" | "review" | "error"
  issues: { field: string; level: "error" | "warning"; message: string; fix?: string }[]
}

export type ImportDuplicates = "skip" | "overwrite"
export type ImportMode = "partial" | "atomic"

export type ImportStartInput = { rows: ImportRowValues[]; duplicates: ImportDuplicates; mode: ImportMode; fileName: string }

/** 開始と再処理の結果。例外を投げた場合は、結果が不明として扱う（ジョブが作られたかは、照会で確かめる） */
export type ImportStartResult = { status: "started"; jobId: string } | { status: "rejected"; message: string }

/**
 * 結果が不明の開始と再処理の照会。例外を投げた場合は、結果が不明のまま。
 * started の jobId が null：始まっていたが、現在の権限では、そのジョブを示せない（もう一度は始めさせない）
 */
export type ImportStartCheck = { state: "started"; jobId: string | null } | { state: "not-started" } | { state: "rejected"; message: string }

/** readFile と validate が、利用者に示す理由を伝える例外（それ以外の例外は、決まった文を示す） */
export class ImportFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ImportFileError"
  }
}

/** 取り込みのジョブ（サーバーの応答。照合は Page が行う） */
export type ImportJob = {
  id: string
  name: string
  state: JobState
  /** 実際の進捗。わからない場合は null */
  progress: JobProgress | null
  /** 処理の対象の件数 */
  total: number
  /** 処理を終えた行の件数 */
  done: number
  /** 処理が終わった後の件数。サーバーが返した値のまま（欠けた件数を 0 にしない） */
  counts: Partial<Record<ImportRowOutcome, number>> | null
  /** 行ごとの結果（処理した行だけ）。返さない API では null */
  /** retryable：サーバーが再試行できるとした行だけ true（省略は、再試行できない） */
  rows: { row: number; outcome: ImportRowOutcome; reason?: string; retryable?: boolean }[] | null
  /** 確定した失敗のうち、サーバーが再試行できるとした行の件数（行ごとの結果がない場合に、再処理の件数として使う） */
  retryableRows: number
  /** 補足（開始した人、時刻など） */
  description?: string
  /**
   * 取り込みの方式（わかる場合）。partial と示されたジョブだけ、一部の行を再処理できる。
   * atomic と、方式がわからないジョブは、すべての失敗が再試行できる場合だけ再処理できる（行どうしの一括の登録を崩さない）
   */
  mode?: ImportMode
}

export type ImportJobLoad =
  | { status: "loading" }
  | { status: "ready"; job: ImportJob }
  | { status: "not-found" }
  | { status: "error"; onRetry: () => void }

export type ImportAccess =
  | { status: "checking" }
  | { status: "error"; onRetry: () => void }
  | { status: "forbidden"; description?: string }
  /**
   * restriction：取り込みの開始、再処理、キャンセルを止める理由（確認の手順と結果の手順に示す）。overwriteRestriction：上書きを選べない理由（権限がない）。
   * verified：最新の認可を確かめた。false の間（再確認中、再確認の失敗）は、取得したジョブの結果を表示しない（利用者の入力は表示したまま）。
   * 再確認の間は、verified を false にし、restriction に理由を渡す。認可を確かめた後も残る制限（再処理の権限がないなど）は、verified を true にして restriction を渡す
   * onRetry：認可の再確認に失敗した場合に、確かめ直す操作
   */
  | { status: "granted"; restriction: string | null; overwriteRestriction: string | null; verified: boolean; onRetry?: () => void }

/** 結果が不明な行の状態の確認の結果。unknownRows：まだ確かめられない行 */
export type ImportStatusCheck = { unknownRows: number[] }

/** 画面の文言のうち、対象の業務で変わるもの */
export type ImportCopy = {
  /** ページの見出し */
  title: string
  /** 取り込む記録の名前（「顧客」）。権限、一覧、ファイル名の文に使う */
  recordName: string
  /** ファイルを選ぶ領域の見出し */
  dropTitle: string
  /** 登録済みの記録と重なる行の扱いの見出し（重なりの判定は、製品の規則） */
  duplicateLegend: string
  /** 元の値を含む CSV の注意（先頭の 0 など）。null は示さない */
  fileNote: string | null
}

const defaultCopy: ImportCopy = {
  title: "データの取り込み",
  recordName: "データ",
  dropTitle: "ファイルをドロップ",
  duplicateLegend: "登録済みのデータと重なる行",
  fileNote: null,
}

export type ImportPageProps = {
  /** Display language; omitted for existing Japanese integrations. */
  locale?: "ja" | "en"
  copy?: Partial<ImportCopy>
  access: ImportAccess
  /** 表示するジョブ（URL などで示されたジョブ）。null は、取り込みを始めていない */
  jobId: string | null
  /** jobId のジョブの状態（製品が取得し、更新の知らせで取得し直す） */
  job: ImportJobLoad | null
  fields: readonly ImportField[]
  /** ファイルの選択 */
  accept: string
  maxBytes: number
  fileDescription: string
  /** 見本のファイル（模擬のデータ） */
  sample?: { label: string; create: () => File }
  readFile: (file: File, signal: AbortSignal) => Promise<ImportSource>
  validate: (rows: ImportRowValues[], signal: AbortSignal) => Promise<ImportRowCheck[]>
  onStart: (input: ImportStartInput) => Promise<ImportStartResult>
  onRetryFailed: (jobId: string) => Promise<ImportStartResult>
  /** 結果が不明の開始と再処理の照会（直前の要求） */
  onCheckStart: () => Promise<ImportStartCheck>
  /** ジョブを始めた後に呼ぶ（製品が、表示するジョブを jobId にする） */
  onStarted: (jobId: string) => void
  /** キャンセルの要求。例外は、要求が届いたかわからない */
  onCancelJob?: (jobId: string) => Promise<{ status: "requested" } | { status: "rejected"; message: string }>
  /** 結果が不明な行の状態を、現在の認可で確かめ直す */
  onCheckStatus: (jobId: string) => Promise<ImportStatusCheck>
  /** ファイルを保存する（CSV の文字列。製品が BOM 付きの UTF-8 で保存する） */
  onDownload: (file: { name: string; text: string }) => void
  /** ファイル名の日時に使う、現在の時刻 */
  now: () => Date
  /** 取り込みをやめる（前の画面へ戻る） */
  onCancel: () => void
  /** 新しい取り込みを始める（別のファイル） */
  onStartOver: () => void
  /** 取り込んだ一覧へ移る */
  onOpenList: () => void
  idPrefix?: string
}

type StepId = "file" | "mapping" | "validate" | "confirm" | "result"
const steps: StepDefinition<StepId>[] = [
  { id: "file", label: "ファイルの選択" },
  { id: "mapping", label: "項目の対応付け" },
  { id: "validate", label: "データの検証" },
  { id: "confirm", label: "内容の確認" },
  { id: "result", label: "処理の結果" },
]

const fmt = (n: number) => n.toLocaleString("ja-JP")
const PREVIEW_ROWS = 20

function ImportPage(props: ImportPageProps) {
  return <PageLocaleProvider locale={props.locale}><ImportPageBody {...props} /></PageLocaleProvider>
}

function ImportPageBody({ copy: copyProp, access, idPrefix = "import", ...rest }: ImportPageProps) {
  const t = usePageText()
  const copy = { ...Object.fromEntries(Object.entries(defaultCopy).map(([key, value]) => [key, typeof value === "string" ? t(value) : value])) as ImportCopy, ...copyProp }
  const granted = access.status === "granted"
  // 手順は、最初に権限を確かめた後に 1 回だけ作る。その後の確認中と権限の喪失の間は隠すだけにし、入力を捨てない
  // （別の利用者と組織では、製品が画面ごと作り直す）
  const [mounted, setMounted] = React.useState(false)
  if (!mounted && access.status !== "checking") setMounted(true)
  // 確認中（granted 以外）に手順を隠す時、手順の中にあったフォーカスを覚え、手順を再び示した時に戻す。
  // 隠した要素からは、ブラウザがフォーカスを外して本文（body）へ移す
  const flowRef = React.useRef<HTMLDivElement>(null)
  const lostFocus = React.useRef<LostFocus>(null)
  React.useLayoutEffect(() => {
    if (!mounted) return
    if (granted) {
      restoreLostFocus(lostFocus, `${idPrefix}-heading`)
      return
    }
    const active = document.activeElement
    if (active instanceof HTMLElement && flowRef.current?.contains(active)) lostFocus.current = active
  }, [granted, mounted, idPrefix])
  const { title } = copy
  return (
    <PageLayout width="standard" data-testid={idPrefix}>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{title}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      {access.status === "checking" && !mounted && <Loading label={t("権限を確認しています")} />}
      {access.status === "checking" && mounted && (
        <p role="status" className="text-ui text-muted-foreground">
          {t("権限を確認しています")}
        </p>
      )}
      {access.status === "error" && <DataRegionError retryLabel={t("再試行")} title={t("権限を確認できませんでした")} onRetry={access.onRetry} data-testid={`${idPrefix}-access-error`} />}
      {access.status === "forbidden" && (
        <AccessState
          kind="forbidden"
          headingLevel={2}
          title={t(`${copy.recordName}を取り込む権限がありません`)}
          description={access.description ?? t("必要な場合は、組織の管理者に権限を依頼してください。")}
          actions={
            <Button variant="secondary" onClick={rest.onCancel}>
              {t("戻る")}
            </Button>
          }
          data-testid={`${idPrefix}-forbidden`}
        />
      )}
      <ResultAnnouncer>
      {mounted && (
        <div
          ref={flowRef}
          hidden={!granted && access.status !== "checking"}
          // 確認中（checking）は、手順を隠し、結果が不明の開始と再処理の Alert と、その照会の結果の文（data-shown-while-checking）だけを示す。
          // Alert を隠さず、同じ要素のまま示し続ける（隠して再び示すと、支援技術が同じ警告をもう一度読み上げることがある）。
          // 隠す指定は !important にし、手順の中の要素の display の指定（flex など）より優先する。
          // 示す要素がない場合と、:has() を使えないブラウザでは、手順の全体を隠す（hidden）
          className={granted ? undefined : access.status === "checking" ? "hidden has-[[data-shown-while-checking]]:block [&_*:not(:has([data-shown-while-checking]),[data-shown-while-checking],[data-shown-while-checking]_*)]:hidden!" : "hidden"}
        >
          <LostFocusContext.Provider value={lostFocus}>
          <ImportFlow
            {...rest}
            copy={copy}
            idPrefix={idPrefix}
            // 最新の認可を確かめていない間は、製品が理由を渡さなくても、開始、再処理、キャンセルを止める
            restriction={granted ? (access.restriction ?? (access.verified ? null : t("権限を確認しています。確認が終わると取り込めます"))) : t("権限を確認できていないため、取り込めません")}
            overwriteRestriction={granted ? access.overwriteRestriction : null}
            verified={granted && access.verified}
            onRetryAccess={granted ? access.onRetry : undefined}
          />
          </LostFocusContext.Provider>
        </div>
      )}
      </ResultAnnouncer>
    </PageLayout>
  )
}

/** 示している結果。signature：結果の内容（ジョブの id と、表示言語によらない要約）。内容が同じ間は同じ値になる */
type ShownResult = { signature: string; tone: "status" | "alert"; text: string }
const ShownResultContext = React.createContext<(result: ShownResult | null) => void>(() => undefined)

/**
 * 処理の結果を読み上げる領域。画面を開いている間、常に DOM に置く（認可の確認中に隠す手順の外）。role は変えず、成功と、それ以外で 2 つに分ける。
 * - 内容（signature）が、最後に読み上げた結果と異なる場合だけ、文を書く。認可の再確認と取得し直しの後に、同じ結果を再び示しても書かない。
 * - 結果を示さなくなったら、文を消す（認可を確かめていない間は、結果を DOM に置かない。消しただけでは読み上げない）。
 * - 内容が同じまま文だけが変わったら（表示言語を変えた）、文を消す。live region の文を書き換えると、もう一度読み上げられるため、新しい言語の文を書かない
 *   （結果の表示は、新しい言語で DOM にある）。
 * - 画面を開いた直後は、領域を DOM に置いてから REGION_LEAD_MS の間、文を書かない（領域と文を同時に入れると、読み上げられない場合があるため）。
 */
const REGION_LEAD_MS = 100
function ResultAnnouncer({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = React.useState<ShownResult | null>(null)
  const [live, setLive] = React.useState<ShownResult | null>(null)
  const [announced, setAnnounced] = React.useState<string | null>(null)
  const [ready, setReady] = React.useState(false)
  const notices = React.useRef(new Map<NoticeSlot, NoticeRecord>())
  React.useEffect(() => {
    const timer = setTimeout(() => setReady(true), REGION_LEAD_MS)
    return () => clearTimeout(timer)
  }, [])
  if (shown === null) {
    if (live !== null) setLive(null)
  } else if (ready && shown.signature !== announced) {
    setAnnounced(shown.signature)
    setLive(shown)
  } else if (live !== null && live.text !== shown.text) {
    setLive(null)
  }
  // key：文が同じで結果が異なる場合（別のジョブ）も、文を DOM に入れ直して読み上げさせる
  const text = (tone: ShownResult["tone"]) => (live?.tone === tone ? <span key={live.signature}>{live.text}</span> : null)
  return (
    <NoticeMemoryContext.Provider value={notices}>
    <ShownResultContext.Provider value={setShown}>
      <div role="status" aria-live="polite" aria-atomic="true" data-slot="import-result-status" className="sr-only">
        {text("status")}
      </div>
      <div role="alert" data-slot="import-result-alert" className="sr-only">
        {text("alert")}
      </div>
      {children}
    </ShownResultContext.Provider>
    </NoticeMemoryContext.Provider>
  )
}

/** 結果の手順の、読み上げさせる短い文の種類 */
type NoticeSlot = "restriction" | "cancel" | "status-check"
type NoticeRecord = { signature: string; locale: "ja" | "en" }
/** 種類ごとに、最後に読み上げさせた文。ジョブの結果の領域より上（画面）で持ち、領域を作り直しても残す */
const NoticeMemoryContext = React.createContext<React.RefObject<Map<NoticeSlot, NoticeRecord>> | null>(null)
/** キャンセルと状態の確認の、1 回ごとの番号。同じ文でも、操作をやり直した結果は、別の内容として読み上げさせる */
let noticeSeq = 0

/**
 * 読み上げさせる短い文。role は、DOM に入れる時に 1 回だけ決める：内容（signature）が、同じ種類で最後に読み上げさせた文と異なる場合だけ付ける。
 * 認可の再確認（verified）の後に同じ文を示し直した場合と、表示言語だけが変わった場合は、付けない。
 * 内容か表示言語が変わったら、要素を作り直す（既にある要素の role は変えない）。
 * ただし、role の付いた制限の文が、示したまま別の制限に変わった場合は、同じ要素の文だけを変える（既にある live region の文の変化として読み上げさせる）。
 * 結果（ResultAnnouncer）と異なり、中に操作がないため、作り直してもフォーカスは外れない
 */
function Notice({ slot, signature, ...props }: { slot: NoticeSlot; signature: string; role: "status" | "alert" } & React.ComponentProps<"p">) {
  const locale = usePageLocale()
  return <NoticeText key={locale} slot={slot} signature={signature} locale={locale} {...props} />
}
function NoticeText({ slot, signature, locale, role, ...props }: { slot: NoticeSlot; role: "status" | "alert" } & NoticeRecord & Omit<React.ComponentProps<"p">, "slot">) {
  const memory = React.useContext(NoticeMemoryContext)
  // element：要素の key。値が変わると、要素を作り直す
  const [shown, setShown] = React.useState(() => {
    const last = memory?.current.get(slot)
    // 制限の文だけは、内容を文で比べる。表示言語が変わった時は、文の違いから内容の違いを判断できないため、同じ内容として扱う
    return { signature, element: 0, announce: !last || (last.signature !== signature && (slot !== "restriction" || last.locale === locale)) }
  })
  // 示したまま内容が変わった
  if (shown.signature !== signature) setShown({ signature, element: slot === "restriction" && shown.announce ? shown.element : shown.element + 1, announce: true })
  React.useLayoutEffect(() => {
    memory?.current.set(slot, { signature, locale })
  }, [memory, slot, signature, locale])
  return <p key={shown.element} role={shown.announce ? role : undefined} {...props} />
}

/** 結果を示している間だけ、その内容を ResultAnnouncer に伝える（示していない間は null） */
function useAnnounceResult(result: ShownResult | null) {
  const setShown = React.useContext(ShownResultContext)
  const latest = React.useRef(result)
  React.useLayoutEffect(() => {
    latest.current = result
  })
  const signature = result?.signature ?? null
  const text = result?.text
  React.useLayoutEffect(() => {
    if (signature === null) return
    setShown(latest.current)
    return () => setShown(null)
  }, [signature, text, setShown])
}

/**
 * 作り直される領域（結果の手順のジョブの結果）の中で、外れる時にフォーカスがあった操作。
 * region：領域の id。操作は、data-testid で見分ける。data-testid がない操作（Pattern の中のボタン）は、
 * 操作を囲む data-slot（領域の中で最も近いもの）と、表示名（文字）の組で見分ける
 */
type FocusedControl = { region: string; testid: string | null; slot: string | null; name: string }

/**
 * 認可の確認の間に外れたフォーカス。要素（手順を隠した時にフォーカスがあった要素）、
 * id（再確認で作り直される要素で、外れる時にその要素自身にフォーカスがあった場合）、
 * または FocusedControl（再確認と結果の取得し直しで作り直される、結果の手順の操作。結果の領域と、その下の操作の行の中）
 */
type LostFocus = HTMLElement | string | FocusedControl | null
const LostFocusContext = React.createContext<React.RefObject<LostFocus> | null>(null)

const focusableSelector = "button, a[href], input, select, textarea, [tabindex]"

function describeControl(element: HTMLElement, region: HTMLElement): FocusedControl {
  const slot = element.parentElement?.closest("[data-slot]")
  return {
    region: region.id,
    testid: element.getAttribute("data-testid"),
    slot: slot && region.contains(slot) ? slot.getAttribute("data-slot") : null,
    name: (element.getAttribute("aria-label") ?? element.textContent ?? "").trim(),
  }
}

/** 領域の中の、同じ操作。領域がまだない場合は undefined、領域にない場合は null */
function findControl(control: FocusedControl): HTMLElement | null | undefined {
  const region = document.getElementById(control.region)
  if (!region) return undefined
  for (const element of region.querySelectorAll<HTMLElement>(focusableSelector)) {
    const d = describeControl(element, region)
    if (control.testid ? d.testid === control.testid : d.testid === null && d.slot === control.slot && d.name === control.name) return element
  }
  return null
}

/**
 * 外れたフォーカスを戻す。フォーカスが本文（body）にある場合だけ移す（確認の間に利用者が移したフォーカスは奪わない）。
 * 要素がまだない（結果を取得し直している）か隠れている場合は、覚えたまま次の機会（要素を作った時、手順を示した時）を待つ。
 * 結果の手順の操作（FocusedControl）は、領域を作った時に 1 回だけ戻す。同じ操作が領域にない場合は移さない（ほかの操作へは移さない）。
 * fallback：手順を隠した時の要素が、手順を再び示した時にない場合の移動先（手順の見出し）
 */
function restoreLostFocus(lost: React.RefObject<LostFocus>, fallback?: string) {
  const target = lost.current
  if (!target) return
  const active = document.activeElement
  if (active && active !== document.body) {
    lost.current = null
    return
  }
  if (typeof target === "object" && !(target instanceof HTMLElement)) {
    const control = findControl(target)
    if (control === undefined) return
    control?.focus()
    lost.current = null
    return
  }
  const found = typeof target === "string" ? document.getElementById(target) : target.isConnected ? target : target.id ? document.getElementById(target.id) : null
  const element = found ?? (typeof target === "string" || !fallback ? null : document.getElementById(fallback))
  if (!element) return
  element.focus()
  if (document.activeElement === element) lost.current = null
}

/**
 * 認可の再確認（verified が false の間）や結果の取得し直しで、なくなり、作り直される要素の ref（id が必要）。
 * 外れる時に、要素にフォーカスがあれば id を覚える。要素の中の操作にフォーカスがあれば、その操作を覚える（FocusedControl）。
 * 作り直された時にフォーカスを戻す
 */
function useKeepFocus() {
  const lost = React.useContext(LostFocusContext)
  const node = React.useRef<HTMLElement | null>(null)
  return React.useCallback(
    (element: HTMLElement | null) => {
      if (!lost) return
      if (element) {
        node.current = element
        restoreLostFocus(lost)
        return
      }
      const previous = node.current
      node.current = null
      // React は、要素を DOM から外す前に ref を外す（外側の要素から先に外す）。この時点では、外れる要素がまだフォーカスを持つ
      const active = document.activeElement
      if (!previous?.id || !(active instanceof HTMLElement) || !previous.contains(active)) return
      lost.current = active === previous ? previous.id : describeControl(active, previous)
    },
    [lost]
  )
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <p role="status" className="sr-only">
        {label}
      </p>
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  )
}

type FlowProps = Omit<ImportPageProps, "copy" | "access" | "idPrefix"> & {
  copy: ImportCopy
  idPrefix: string
  restriction: string | null
  overwriteRestriction: string | null
  verified: boolean
  onRetryAccess?: () => void
}

type FileState = { file: File; key: string; status: "processing" | "done" | "error"; error?: string }
type Parsed = { key: string; source: ImportSource }
type Validation = { key: string; checks: ImportRowCheck[] }
type ValidationError = { key: string; message: string }
/**
 * この画面で始めた処理。targets：送った行（元のファイルの行番号）。結果の照合に使う（わからない再処理は null。件数で照合する）。
 * summary：再処理を始めたときの、この処理の結果（再処理の後も、前の結果を示す）
 */
type Run = { jobId: string; kind: "import" | "retry"; targets: number[] | null; mode: ImportMode; summary?: string }
/** 照合した結果の件数の文（再処理の前の結果を、再処理の後も示すため） */
const summarize = (r: ImportResult, locale: "ja" | "en" = "ja") =>
  (locale === "en" ? [`${fmt(r.created)} created`, r.updated > 0 && `${fmt(r.updated)} updated`, r.skipped > 0 && `${fmt(r.skipped)} skipped`, `${fmt(r.failed)} failed`, r.unknown > 0 && `${fmt(r.unknown)} unknown`] : [`新規登録 ${fmt(r.created)}件`, r.updated > 0 && `更新 ${fmt(r.updated)}件`, r.skipped > 0 && `スキップ ${fmt(r.skipped)}件`, `失敗 ${fmt(r.failed)}件`, r.unknown > 0 && `結果が不明 ${fmt(r.unknown)}件`])
    .filter(Boolean)
    .join(locale === "en" ? ", " : "、")

/** 操作の後に、押した要素がなくなる場合のフォーカスの移動先（id） */
function useFocusAfter() {
  const lost = React.useContext(LostFocusContext)
  const [target, setTarget] = React.useState<{ id: string; seq: number } | null>(null)
  React.useEffect(() => {
    // 押した要素がなくなり、フォーカスが本文（body）に落ちた場合だけ移す（待っている間に利用者が移したフォーカスを奪わない）
    const active = document.activeElement
    if (!target || (active && active !== document.body)) return
    const element = document.getElementById(target.id)
    element?.focus()
    // 認可の確認中（checking）は手順を隠しているため、移動先がフォーカスを受け取れない（「確認」は確認中も押せる）。手順を再び示した時に移す
    if (lost && element && document.activeElement !== element) lost.current = target.id
  }, [target, lost])
  return (id: string) => setTarget((t) => ({ id, seq: (t?.seq ?? 0) + 1 }))
}

/** 送った開始と再処理の状態 */
type Pending = { kind: "import" | "retry"; targets: number[] | null; status: "sending" | "unknown" | "checking" }

let fileSeq = 0

function ImportFlow(props: FlowProps) {
  const { jobId } = props
  const [runs, setRuns] = React.useState<Run[]>([])
  const run = jobId ? runs.find((r) => r.jobId === jobId) : undefined
  // この画面で始めていないジョブ（通知や一覧から、ジョブを示して開いた）は、結果だけを示す
  if (jobId && !run) return <StandaloneResult {...props} jobId={jobId} />
  return <ImportWizard {...props} runs={runs} setRuns={setRuns} />
}

function ImportWizard({
  idPrefix,
  jobId,
  job,
  fields,
  accept,
  maxBytes,
  fileDescription,
  sample,
  readFile,
  validate,
  onStart,
  onRetryFailed,
  onCheckStart,
  onStarted,
  onCancelJob,
  onCheckStatus,
  onDownload,
  now,
  onCancel,
  onStartOver,
  onOpenList,
  restriction,
  overwriteRestriction,
  verified,
  onRetryAccess,
  copy,
  runs,
  setRuns,
}: FlowProps & { runs: Run[]; setRuns: React.Dispatch<React.SetStateAction<Run[]>> }) {
  const t = usePageText()
  const locale = usePageLocale()
  const [file, setFile] = React.useState<FileState | null>(null)
  const [rejection, setRejection] = React.useState<string | null>(null)
  const [parsed, setParsed] = React.useState<Parsed | null>(null)
  const sourceKey = parsed && file && parsed.key === file.key ? parsed.key : null
  const source = sourceKey ? parsed!.source : null
  const columns = React.useMemo(() => (source ? createImportColumns(source.headers, source.rows.map((r) => r.cells)) : []), [source])
  const mapping = useColumnMapping({ sourceKey, columns, fields })

  // 検証の結果は、対応付けの状態のキーと組で持つ（ファイル、列と項目の構成、対応付けが変わったら使わない）
  const [validation, setValidation] = React.useState<Validation | null>(null)
  const [validating, setValidating] = React.useState<string | null>(null)
  const [validationFailure, setValidationFailure] = React.useState<ValidationError | null>(null)
  const validationError = validationFailure?.key === mapping.key ? validationFailure.message : null
  const current_ = validation?.key === mapping.key ? validation : null
  const [filter, setFilter] = React.useState<ImportFilter>("all")
  const [duplicates, setDuplicates] = React.useState<ImportDuplicates>("skip")
  const [mode, setMode] = React.useState<ImportMode>("partial")
  const focusAfter = useFocusAfter()
  // 開始と再処理の送信と照会（通知から開いた結果と共通）。受け付けたジョブは、この画面の処理として記録する
  const requests = useJobRequests({
    idPrefix,
    onCheckStart,
    focusAfter,
    onAccepted: (kind, targets, id) => {
      setRuns((list) => (list.some((x) => x.jobId === id) ? list : [...list, { jobId: id, kind, targets, mode }]))
      if (kind === "import") advanceTo.current = "confirm"
      // 再処理：押したボタンは、新しいジョブの表示に置き換わる。見出しへフォーカスを移す
      else focusAfter(`${idPrefix}-heading`)
      onStarted(id)
    },
  })
  const { pending, lost } = requests
  const startMessage = requests.message

  const started = runs.length > 0 || lost
  const isComplete = (id: StepId) => {
    switch (id) {
      case "file":
        return sourceKey !== null && (source?.rows.length ?? 0) > 0
      case "mapping":
        return mapping.isComplete
      case "validate":
        return current_ !== null
      case "confirm":
        return started
      case "result":
        return false
    }
  }
  const flow = useStepFlow<StepId>({ steps: steps.map((step) => ({ ...step, label: t(step.label) })), isComplete })
  const current = flow.current ?? "file"

  // 取り込みを始めた後に、結果の手順へ進む。完了の判定は、結果を反映した後の描画で行う
  const advanceTo = React.useRef<StepId | null>(null)
  React.useEffect(() => {
    if (advanceTo.current && advanceTo.current === current && isComplete(current)) {
      advanceTo.current = null
      flow.next()
      // flow.next は、見出しへフォーカスを移す。認可の確認中（checking）は見出しを隠しているため、手順を再び示した時に移す
      focusAfter(`${idPrefix}-heading`)
    }
  })

  // 取り込みを始めるまでは、選んだファイルと対応付けを、移動の前に確かめる。始めた後は、処理がサーバーで続くため確かめない
  const unknownRequest = pending?.status === "unknown" || pending?.status === "checking"
  useUnsavedChanges({ dirty: (file !== null && !started) || unknownRequest, saving: pending?.status === "sending", unknown: unknownRequest, label: copy.title })
  // 上書きの権限を失ったら、選択を「登録しない」に戻す（権限が戻っても、黙って上書きに戻さない）
  React.useEffect(() => {
    if (overwriteRestriction) setDuplicates("skip")
  }, [overwriteRestriction])

  // ---------------------------------------------------------------- ファイル
  const choose = (f: File) => {
    setRejection(null)
    setValidation(null)
    setValidationFailure(null)
    const key = `${f.name}:${f.size}:${f.lastModified}:${++fileSeq}`
    // 新しいファイル：前のファイルの解析、対応付け、検証は、キーが変わるため使われない。読み込みは下の effect が始める
    setFile({ file: f, key, status: "processing" })
  }
  const removeFile = () => {
    setFile(null)
    setParsed(null)
    setValidation(null)
  }
  // 読み込みは、選んだファイル（key）と同期する effect が持つ。setup で、読み込み中なら readFile を呼ぶ。cleanup で signal を中断する。
  // - ファイルを替えた、外した、画面がアンマウントされた：cleanup で中断する。中断した読み込みの結果は使わない（state を変えない）。
  //   読み込みが終わっただけでは中断しない（effect は key が変わったときだけ再実行する）。
  // - effect の cleanup と setup の再実行（開発の build の StrictMode の再実行など）：読み込み中なら、setup が同じファイルを読み込み直す。
  // イベントハンドラ（choose）で始めた読み込みを、setup のない effect の cleanup で中断してはならない。最初の passive effect より前に
  // ファイルを選ぶと、StrictMode の再実行の cleanup が読み込みを中断し、読み込みが終わっても読み込み中のまま残る。
  const fileKey = file?.key ?? null
  const fileTarget = file?.file ?? null
  // readFile、t、読み込み中かどうかは、変わっても effect を再実行しない（製品は readFile を描画のたびに作ることがある）。
  // effect は、setup と結果を受け取る時点の最新の値を使う
  const readLatest = React.useRef({ readFile, t, reading: file?.status === "processing" })
  React.useLayoutEffect(() => {
    readLatest.current = { readFile, t, reading: file?.status === "processing" }
  })
  React.useEffect(() => {
    if (fileKey === null || fileTarget === null || !readLatest.current.reading) return
    const key = fileKey
    const readTarget = fileTarget
    const controller = new AbortController()
    const { readFile: read } = readLatest.current
    // readFile が同期に例外を投げた場合も、読み込みの失敗として扱う（effect の外へ投げない）
    new Promise<ImportSource>((resolve) => resolve(read(readTarget, controller.signal))).then(
      (result) => {
        if (controller.signal.aborted) return
        if (result.headers.length === 0 || result.rows.length === 0) {
          const error = readLatest.current.t("データの行が見つかりませんでした。1 行目に見出し、2 行目からデータがあるファイルを選んでください")
          setFile((cur) => (cur?.key === key ? { ...cur, status: "error", error } : cur))
          return
        }
        setParsed({ key, source: result })
        setFile((cur) => (cur?.key === key ? { ...cur, status: "done" } : cur))
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof ImportFileError ? error.message : readLatest.current.t("ファイルを読み込めませんでした。CSV の形式を確かめてください")
        setFile((cur) => (cur?.key === key ? { ...cur, status: "error", error: message } : cur))
      }
    )
    return () => controller.abort()
  }, [fileKey, fileTarget])

  // ---------------------------------------------------------------- 検証
  const validateController = React.useRef<AbortController | null>(null)
  const mappedRows = React.useCallback((): ImportRowValues[] => {
    if (!source) return []
    const pairs = Object.entries(mapping.mapping).filter((e): e is [string, string] => e[1] !== null)
    const indexOf = new Map(columns.map((c) => [c.key, c.index]))
    return source.rows.map((r) => ({ row: r.row, values: Object.fromEntries(pairs.map(([col, field]) => [field, (r.cells[indexOf.get(col)!] ?? "").trim()])) }))
  }, [source, mapping.mapping, columns])

  const runValidation = React.useCallback(() => {
    if (!sourceKey || !mapping.isComplete) return
    validateController.current?.abort()
    const controller = new AbortController()
    validateController.current = controller
    const key = mapping.key
    setValidating(key)
    setValidationFailure(null)
    const rows = mappedRows()
    validate(rows, controller.signal).then(
      (checks) => {
        // 対応付けを変えた後に届いた、前の対応付けの応答は使わない
        if (controller.signal.aborted) return
        // 応答の行が、送った行と一致しない場合は、検証の結果として使わない（欠けた行を、件数と処理の対象から黙って外さない）
        const sent = new Set(rows.map((x) => x.row))
        const got = new Set(checks.map((c) => c.row))
        if (got.size !== checks.length || got.size !== sent.size || [...got].some((x) => !sent.has(x))) {
          setValidationFailure({ key, message: t("検証の結果が、ファイルの行と一致しませんでした。もう一度検証してください。") })
          setValidating(null)
          return
        }
        setValidation({ key, checks })
        setFilter(checks.some((c) => c.state === "error") ? "error" : "all")
        setValidating(null)
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setValidationFailure({ key, message: error instanceof ImportFileError ? error.message : t("データを検証できませんでした。時間をおいて、もう一度お試しください。") })
        setValidating(null)
      }
    )
  }, [sourceKey, mapping.isComplete, mapping.key, validate, mappedRows, t])

  // データの検証の手順に入ったら、検証する（対応付けを変えて戻った場合も、やり直す）
  React.useEffect(() => {
    if (current === "validate" && !current_ && validating !== mapping.key && !validationError) runValidation()
  }, [current, current_, validating, mapping.key, validationError, runValidation])
  React.useEffect(
    () => () => {
      validateController.current?.abort()
    },
    []
  )
  // 対応付けを変えたら、前の対応付けの検証を待たない（遅れて届いた応答は、キーが一致しないため使わない）
  React.useEffect(() => {
    if (validating !== null && validating !== mapping.key) {
      validateController.current?.abort()
      setValidating(null)
    }
  }, [validating, mapping.key])

  const checks = current_?.checks ?? []
  const counts = { valid: 0, review: 0, error: 0 }
  for (const c of checks) counts[c.state] += 1
  // 処理の対象：エラーではない行（登録しない重複を含む）。検証した行を、そのまま送る（対象を後から広げない）
  const targetRows = React.useMemo(() => {
    if (!current_) return []
    const ok = new Set(current_.checks.filter((c) => c.state !== "error").map((c) => c.row))
    return mappedRows().filter((r) => ok.has(r.row))
  }, [current_, mappedRows])
  const blockedByErrors = mode === "atomic" && counts.error > 0
  const overwrite = duplicates === "overwrite" && !overwriteRestriction

  // ---------------------------------------------------------------- 開始、再処理
  const start = () => {
    if (pending || started || blockedByErrors || !current_ || restriction || targetRows.length === 0) return
    const rows = targetRows
    void requests.send("import", rows.map((x) => x.row), () => onStart({ rows, duplicates: overwrite ? "overwrite" : "skip", mode, fileName: file!.file.name }))
  }
  const retry = (sourceJob: ImportJob, rowsToRetry: number[] | null, summary: string) => {
    if (pending || restriction || lost) return
    // 再処理の後も、前の結果を示す（表示するジョブは、再処理のジョブになる）
    setRuns((list) => list.map((x) => (x.jobId === sourceJob.id ? { ...x, summary } : x)))
    void requests.send("retry", rowsToRetry, () => onRetryFailed(sourceJob.id))
  }
  const checkStart = () => void requests.check()

  // ---------------------------------------------------------------- ファイルの保存
  const downloadIssues = () => {
    const issues = issueList(checks, fields)
    const lines = [t("行,状態,項目,原因,直し方"), ...issues.map((i) => [i.row, i.state === "error" ? t("エラー") : t("確認が必要"), i.field, i.message, i.fix ?? ""].map((v) => escapeCsvCell(v)).join(","))]
    onDownload({ name: exportFileName({ kind: t(`${copy.recordName}の取り込み`), scope: t("エラーと要確認"), date: now(), extension: "csv" }), text: lines.join("\r\n") })
  }
  const downloadTemplate = () => onDownload({ name: t(`${copy.recordName}の取り込み_テンプレート.csv`), text: `${fields.map((f) => escapeCsvCell(f.label)).join(",")}\r\n` })

  const issues = issueList(checks, fields).filter((i) => filter === "all" || i.state === filter)
  const latestRun = runs.at(-1)
  const shownRun = runs.find((x) => x.jobId === jobId) ?? null
  const runIndex = shownRun ? runs.indexOf(shownRun) : 0
  // 行の名前：主な項目（最初の必須の項目）の値。結果が不明な行を、利用者が一覧で探せるように示す
  const primary = fields.find((f) => f.required) ?? null
  const labels = React.useMemo(() => (primary ? new Map(mappedRows().map((x) => [x.row, x.values[primary.id] || null])) : null), [primary, mappedRows])
  const rowLabel = (row: number) => labels?.get(row) ?? null
  const busy = pending !== null

  return (
    <div className="flex min-w-0 flex-col gap-8" data-step={current}>
      <PressOrigin records={["data-result-key"]} />
      <Stepper
        {...(locale === "en" ? { labels: { status: { complete: "(Complete)", current: "(Current step)", "needs-review": "(Needs review)", upcoming: "(Not complete)" }, future: "More steps may follow", position: (position: number, total: number | null) => total === null ? `Step ${position}` : `Step ${position} of ${total}`, current: "Current step", currentNamed: (label: string) => `Current step: ${label}`, allSteps: "All steps" } } : {})}
        items={flow.items}
        total={flow.total}
        currentLabel="hidden"
        // 取り込みを始めた後は、前の手順へ移れない（取り込みは取り消せない）
        onSelect={started || busy ? undefined : (sid) => flow.goTo(sid)}
        aria-label={t("取り込みの手順")}
        data-testid={`${idPrefix}-stepper`}
      />
      <h2 ref={flow.headingRef} id={`${idPrefix}-heading`} tabIndex={-1} className="text-section outline-none" data-testid={`${idPrefix}-heading`}>
        {steps.find((s) => s.id === current) && t(steps.find((s) => s.id === current)!.label)}
      </h2>

      {current === "file" && (
        <div className="flex flex-col gap-6">
          <FileUploadDropzone
            accept={accept}
            maxSize={maxBytes}
            title={copy.dropTitle}
            description={fileDescription}
            buttonLabel={t("ファイルを選択")}
            onFilesSelected={({ accepted, rejected }) => {
              if (accepted[0]) choose(accepted[0])
              else if (rejected[0]) setRejection(rejected[0].errors.map((e) => e.message).join("。"))
            }}
            disabled={file?.status === "processing"}
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={downloadTemplate} data-testid={`${idPrefix}-template`}>
              {t("テンプレートをダウンロード")}
            </Button>
            {sample && (
              <Button variant="ghost" size="sm" onClick={() => choose(sample.create())} data-testid={`${idPrefix}-sample`}>
                {sample.label}
              </Button>
            )}
          </div>
          {rejection && (
            <Alert variant="destructive" role="alert">
              <AlertTitle>{t("このファイルは選べません")}</AlertTitle>
              <AlertDescription>{rejection}</AlertDescription>
            </Alert>
          )}
          {file && (
            <FileUploadList>
              <FileUploadItem
                name={file.file.name}
                size={file.file.size}
                type={file.file.type}
                status={file.status}
                error={file.error}
                statusLabel={file.status === "processing" ? t("読み込んでいます") : file.status === "done" ? t(`${fmt(source?.rows.length ?? 0)}行を読み込みました`) : undefined}
                onRemove={removeFile}
                data-testid={`${idPrefix}-file`}
              />
            </FileUploadList>
          )}
        </div>
      )}

      {current === "mapping" && (
        <div className="flex flex-col gap-6">
          <p className="text-ui text-muted-foreground">{t("値の例は先頭の 3 行で、ファイル全体の検証の結果ではありません。")}</p>
          <ColumnMappingList columns={columns} fields={fields} mapping={mapping.mapping} issues={mapping.issues} ambiguous={mapping.ambiguous} isAuto={mapping.isAuto} onChange={mapping.setColumn} locale={locale} />
        </div>
      )}

      {current === "validate" && (
        <div className="flex flex-col gap-8">
          {validationError ? (
            <DataRegionError
              title={validationError}
              onRetry={() => {
                setValidationFailure(null)
                // 押したボタンは、検証中の表示に置き換わる。手順の見出しへフォーカスを移す
                focusAfter(`${idPrefix}-heading`)
              }}
              retryLabel={t("もう一度検証")}
              data-testid={`${idPrefix}-validate-error`}
            />
          ) : !current_ ? (
            <div className="flex flex-col gap-3" aria-busy="true" data-testid={`${idPrefix}-validating`}>
              <p role="status" className="text-ui text-muted-foreground">
                {locale === "en" ? `Validating ${fmt(source?.rows.length ?? 0)} rows` : <>{fmt(source?.rows.length ?? 0)}{t("行を検証しています")}</>}
              </p>
              <Skeleton className="h-16 w-full" />
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-4">
                <ImportValidationSummary counts={counts} filter={filter} onFilterChange={setFilter} locale={locale} />
                {issues.length > 0 ? (
                  <>
                    <TableScrollArea className="[&_table]:min-w-[36rem]">
                      <ImportIssueTable issues={issues.slice(0, PREVIEW_ROWS)} caption={t("確認が必要な行とエラーの行")} locale={locale} />
                    </TableScrollArea>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <p className="text-ui text-muted-foreground" data-testid={`${idPrefix}-issue-range`}>
                        {issues.length > PREVIEW_ROWS ? t(`先頭の ${PREVIEW_ROWS} 件を表示しています（全 ${fmt(issues.length)} 件）`) : t(`${fmt(issues.length)} 件をすべて表示しています`)}
                      </p>
                      <Button variant="secondary" size="sm" onClick={downloadIssues} data-testid={`${idPrefix}-download-issues`}>
                        {t("エラーと要確認の行をダウンロード")}
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="text-ui text-muted-foreground">{filter === "all" ? t("確認が必要な行とエラーの行はありません。") : t("この条件に当たる行はありません。")}</p>
                )}
              </div>
              <div className="flex flex-col gap-6">
                <Field>
                  <FieldSet render={<RadioGroup value={overwrite ? "overwrite" : "skip"} onValueChange={(v) => setDuplicates(v as ImportDuplicates)} />}>
                    <FieldLegend variant="label">{copy.duplicateLegend}</FieldLegend>
                    <div className="flex flex-col gap-1">
                      <FieldItem>
                        <RadioGroupItem value="skip" data-testid={`${idPrefix}-duplicates-skip`} />
                        <FieldLabel>{locale === "en" ? `Skip existing ${copy.recordName.toLowerCase()} records (leave them unchanged)` : <>{t("スキップする（登録済みの")}{copy.recordName}{t("を変えない）")}</>}</FieldLabel>
                      </FieldItem>
                      <FieldItem>
                        <RadioGroupItem value="overwrite" disabled={!!overwriteRestriction} data-testid={`${idPrefix}-duplicates-overwrite`} />
                        <FieldLabel>{locale === "en" ? `Update existing ${copy.recordName.toLowerCase()} records` : <>{t("登録済みの")}{copy.recordName}{t("を更新する")}</>}</FieldLabel>
                      </FieldItem>
                    </div>
                  </FieldSet>
                  <FieldDescription>{overwriteRestriction ?? t("更新する場合、ファイルの空欄の項目は、登録済みの値を残します")}</FieldDescription>
                </Field>
                <Field>
                  <FieldSet render={<RadioGroup value={mode} onValueChange={(v) => setMode(v as ImportMode)} />}>
                    <FieldLegend variant="label">{t("エラーの行がある場合")}</FieldLegend>
                    <div className="flex flex-col gap-1">
                      <FieldItem>
                        <RadioGroupItem value="partial" data-testid={`${idPrefix}-mode-partial`} />
                        <FieldLabel>{t("正常な行だけを取り込む")}</FieldLabel>
                      </FieldItem>
                      <FieldItem>
                        <RadioGroupItem value="atomic" data-testid={`${idPrefix}-mode-atomic`} />
                        <FieldLabel>{t("すべての行が正常な場合だけ取り込む")}</FieldLabel>
                      </FieldItem>
                    </div>
                  </FieldSet>
                  {mode === "atomic" && counts.error > 0 ? (
                    <FieldDescription className="text-destructive" data-testid={`${idPrefix}-mode-blocked`}>
                      {locale === "en" ? `${fmt(counts.error)} ${counts.error === 1 ? "row has an error" : "rows have errors"}, so this mode cannot import any rows from the file. Fix the file or choose Import valid rows only.` : <>{t("エラーの行が")} {fmt(counts.error)} {t("件あるため、この方式では取り込めません。ファイルを直すか、「正常な行だけを取り込む」を選んでください")}</>}
                    </FieldDescription>
                  ) : (
                    <FieldDescription>{t("「すべての行が正常な場合だけ取り込む」では、1 行でも登録できない場合に、どの行も登録しません")}</FieldDescription>
                  )}
                </Field>
              </div>
            </>
          )}
        </div>
      )}

      {current === "confirm" && current_ && (
        <div className="flex flex-col gap-6" data-testid={`${idPrefix}-confirm`}>
          <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[14rem_minmax(0,1fr)]">
            <dt className="text-muted-foreground">{t("ファイル")}</dt>
            <dd className="[overflow-wrap:anywhere] max-sm:mb-3">{file?.file.name}</dd>
            <dt className="text-muted-foreground">{t("新規登録")}</dt>
            <dd className="tabular-nums max-sm:mb-3" data-testid={`${idPrefix}-count-create`}>
              {fmt(counts.valid)}{t("件")}
            </dd>
            <dt className="text-muted-foreground">{overwrite ? t(`更新（${copy.duplicateLegend}）`) : t(`スキップ（${copy.duplicateLegend}）`)}</dt>
            <dd className="tabular-nums max-sm:mb-3" data-testid={`${idPrefix}-count-duplicate`}>
              {fmt(counts.review)}{t("件")}{overwrite && counts.review > 0 ? t("（空欄の項目は、登録済みの値を残す）") : ""}
            </dd>
            <dt className="text-muted-foreground">{t("取り込まない（エラー）")}</dt>
            <dd className="tabular-nums max-sm:mb-3" data-testid={`${idPrefix}-count-error`}>
              {fmt(counts.error)}{t("件")}
            </dd>
            <dt className="text-muted-foreground">{t("処理の対象")}{!overwrite && counts.review > 0 ? t("（スキップする行を含む）") : ""}</dt>
            <dd className="tabular-nums max-sm:mb-3" data-testid={`${idPrefix}-count-target`}>
              {fmt(targetRows.length)}{t("件")}
            </dd>
            <dt className="text-muted-foreground">{t("エラーの行がある場合")}</dt>
            <dd className="max-sm:mb-3">{mode === "atomic" ? t("すべての行が正常な場合だけ取り込む") : t("正常な行だけを取り込む")}</dd>
          </dl>
          {blockedByErrors && (
            <Alert variant="warning" role="alert" data-testid={`${idPrefix}-blocked`}>
              <AlertTitle>{locale === "en" ? `${fmt(counts.error)} ${counts.error === 1 ? "row has an error" : "rows have errors"}` : t("エラーの行があるため取り込めません")}</AlertTitle>
              <AlertDescription>{locale === "en" ? `You selected ${t("すべての行が正常な場合だけ取り込む")}, so no rows from this file can be imported. Fix the file and validate it again, or return to Data validation and choose ${t("正常な行だけを取り込む")}.` : t("「すべての行が正常な場合だけ取り込む」を選んでいます。ファイルを直して選び直すか、データの検証で方式を変えてください。")}</AlertDescription>
            </Alert>
          )}
          <PendingNotice pending={pending} message={startMessage} onCheck={() => void checkStart()} idPrefix={idPrefix} />
          {lost && (
            <div>
              <Button id={`${idPrefix}-start-over`} variant="secondary" onClick={onStartOver} data-testid={`${idPrefix}-start-over`}>
                {t("別のファイルを取り込む")}
              </Button>
            </div>
          )}
        </div>
      )}

      {current === "result" && latestRun && (
        <div className="flex flex-col gap-6" data-testid={`${idPrefix}-result`}>
          {/* 再処理の後も、前の処理の結果を示す（ファイル全体の結果を、利用者が組み立てられるように） */}
          {runIndex > 0 && verified && (
            <dl className="flex flex-col gap-1 text-ui" data-testid={`${idPrefix}-earlier`}>
              {runs.slice(0, runIndex).map((x, i) => (
                <div key={x.jobId} className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">{locale === "en" ? i === 0 ? "Initial import" : `Retry ${i}` : i === 0 ? t("最初の取り込み") : t(`再処理（${i} 回目）`)}</dt>
                  <dd>{x.summary ?? "—"}</dd>
                </div>
              ))}
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-muted-foreground">{t("下の結果")}</dt>
                <dd>{locale === "en" ? `Retry ${runIndex} of failed rows` : <>{t("失敗した行の再処理（")}{runIndex} {t("回目）")}</>}</dd>
              </div>
            </dl>
          )}
          {shownRun && jobId && (
            <JobArea
              idPrefix={idPrefix}
              job={job}
              shownJobId={jobId}
              notFound={<p className="text-body">{t("この取り込みは見つかりません。")}</p>}
              notice={<PendingNotice pending={pending} message={startMessage} onCheck={checkStart} idPrefix={idPrefix} />}
              actions={(j) => <JobActions idPrefix={idPrefix} copy={copy} job={j} targets={shownRun.targets} verified={verified} pending={pending} onStartOver={onStartOver} onOpenList={onOpenList} />}
            >
              {(j) => (
                <JobResult
                  idPrefix={idPrefix}
                  copy={copy}
                  job={j}
                  targets={shownRun.targets}
                  // サーバーが返した方式を使う。返さない場合は、開始のときに選んだ方式
                  atomic={(j.mode ?? shownRun.mode) === "atomic"}
                  knownMode={j.mode ?? shownRun.mode}
                  source={source}
                  rowLabel={rowLabel}
                  rowLabelName={primary?.label}
                  verified={verified}
                  onRetryAccess={onRetryAccess}
                  pending={pending}
                  lost={lost}
                  restriction={restriction}
                  onRetry={retry}
                  onCancelJob={onCancelJob}
                  onCheckStatus={onCheckStatus}
                  onDownload={onDownload}
                  now={now}
                  onOpenList={onOpenList}
                  focusAfter={focusAfter}
                />
              )}
            </JobArea>
          )}
        </div>
      )}

      {current !== "result" && restriction && onRetryAccess && (
        // 認可の再確認に失敗した：理由と、確かめ直す操作（ボタンの説明の領域の外に置く）
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid={`${idPrefix}-access-retry`}>
          {/* 確認の手順では、理由の文は実行のボタンの説明（notice）にある。ほかの手順では、ここに示す */}
          {current !== "confirm" && <p className="text-ui text-muted-foreground">{restriction}</p>}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              onRetryAccess()
              // 押したボタンは、確認が始まるとなくなる。手順の見出しへフォーカスを移す
              focusAfter(`${idPrefix}-heading`)
            }}
            data-testid={`${idPrefix}-retry-access`}
          >
            {t("権限を確かめ直す")}
          </Button>
        </div>
      )}

      {current !== "result" && (
        <FormActions
          notice={
            <div id={`${idPrefix}-notice`} data-testid={`${idPrefix}-notice`} className="flex flex-col gap-1 text-ui text-muted-foreground empty:hidden">
              {current === "mapping" && mapping.issues.missingRequired.length > 0 && <p>{locale === "en" ? `Map a column to each required field: ${mapping.issues.missingRequired.map((f) => f.label).join(", ")}.` : <>{t("必須の項目")}{mapping.issues.missingRequired.map((f) => `「${f.label}」`).join("")}{t("に、列を対応付けてください")}</>}</p>}
              {current === "mapping" && mapping.issues.duplicates.length > 0 && <p>{locale === "en" ? `Map only one column to each of these fields: ${mapping.issues.duplicates.map((d) => d.field.label).join(", ")}.` : <>{mapping.issues.duplicates.map((d) => `「${d.field.label}」`).join("")}{t("に複数の列を対応付けています。1 つにしてください")}</>}</p>}
              {current === "mapping" && mapping.ambiguous.length > 0 && <p>{locale === "en" ? `${mapping.ambiguous.length} ${mapping.ambiguous.length === 1 ? "column needs" : "columns need"} a target field. Select one for each column, or select Do not import.` : <>{t("見出しから登録先を決められない列が")} {mapping.ambiguous.length} {t("つあります。各列で登録先を選んでください（取り込まない列は、「取り込まない」を選び直してください）")}</>}</p>}
              {current === "file" && !sourceKey && <p>{file?.status === "processing" ? t("ファイルを読み込むと次へ進めます") : t("CSV ファイルを選ぶと次へ進めます")}</p>}
              {current === "validate" && !current_ && <p>{validationError ? t("検証できると次へ進めます") : t("検証が終わると次へ進めます")}</p>}
              {current === "confirm" && restriction && <p>{restriction}</p>}
              {current === "confirm" && !restriction && blockedByErrors && <p>{locale === "en" ? `${fmt(counts.error)} ${counts.error === 1 ? "row has an error" : "rows have errors"}, so this mode cannot import any rows from the file.` : t("エラーの行があるため、この方式では取り込めません")}</p>}
              {current === "confirm" && pending?.status === "sending" && <p>{t("取り込みを始めています")}</p>}
              {current === "confirm" && (pending?.status === "unknown" || pending?.status === "checking") && <p>{t("始められたかを確認するまで、取り込めません")}</p>}
              {current === "confirm" && lost && <p>{t("もう一度は取り込めません")}</p>}
              {current === "confirm" && !restriction && targetRows.length === 0 && <p>{t("取り込める行がありません")}</p>}
            </div>
          }
        >
          <Button variant="ghost" onClick={onCancel} disabled={pending?.status === "sending"} data-testid={`${idPrefix}-cancel`}>
            {t("キャンセル")}
          </Button>
          {!flow.isFirst && (
            <Button variant="secondary" disabled={busy || started} onClick={() => flow.back()} data-testid={`${idPrefix}-back`}>
              {t("戻る")}
            </Button>
          )}
          {current === "confirm" ? (
            <Button
              id={`${idPrefix}-run`}
              // 「確認」の応答の後、狭い画面では「確認」の位置に来る。結果のボタンと同じ押下の規則を適用する
              data-result-key="start"
              // 件数と除く行を書いた文は長い。狭い画面では折り返し、1 行を使う（文の先頭を画面の外に出さない）
              className="max-sm:basis-full max-sm:whitespace-normal!"
              onClick={start}
              loading={pending?.status === "sending"}
              disabled={blockedByErrors || targetRows.length === 0 || !!restriction || busy || started}
              focusableWhenDisabled
              aria-describedby={`${idPrefix}-notice`}
              data-testid={`${idPrefix}-run`}
            >
              {runLabel(counts, targetRows.length, overwrite, locale)}
            </Button>
          ) : (
            <Button onClick={() => flow.next()} disabled={!flow.canNext} focusableWhenDisabled aria-describedby={`${idPrefix}-notice`} data-testid={`${idPrefix}-next`}>
              {t("次へ")}
            </Button>
          )}
        </FormActions>
      )}
    </div>
  )
}

function runLabel(c: { valid: number; review: number; error: number }, targets: number, overwrite: boolean, locale: "ja" | "en" = "ja") {
  const registered = overwrite ? targets : c.valid
  if (locale === "en") {
    const excluded = [c.error > 0 && `${fmt(c.error)} errors`, !overwrite && c.review > 0 && `${fmt(c.review)} skipped`].filter(Boolean).join(" and ")
    return `Import ${fmt(registered)} rows${excluded ? ` (excluding ${excluded})` : ""}`
  }
  const excluded = [c.error > 0 && `エラー ${fmt(c.error)}件`, !overwrite && c.review > 0 && `スキップ ${fmt(c.review)}件`].filter(Boolean).join("と")
  return `${fmt(registered)}件を取り込む${excluded ? `（${excluded}を除く）` : ""}`
}

function issueList(checks: readonly ImportRowCheck[], fields: readonly ImportField[]): ImportIssue[] {
  const label = (id: string) => fields.find((f) => f.id === id)?.label ?? id
  return checks.flatMap((c) =>
    c.state === "valid" ? [] : c.issues.map((i) => ({ row: c.row, state: i.level === "error" ? ("error" as const) : ("review" as const), field: label(i.field), message: i.message, fix: i.fix }))
  )
}

/** 開始と再処理の、結果が不明の状態と、照会の結果 */
function PendingNotice({ pending, message, onCheck, idPrefix }: { pending: Pending | null; message: { tone: "status" | "alert"; text: string } | null; onCheck: () => void; idPrefix: string }) {
  const t = usePageText()
  const locale = usePageLocale()
  const what = pending?.kind === "retry" ? t("再処理") : t("取り込み")
  // 「確認」は、認可の再確認と結果の取得し直しで作り直さない（結果の手順では JobArea が同じ位置に置き続け、確認中も隠さない）。
  // そのため、フォーカスは「確認」から外れない。
  // data-shown-while-checking：認可の確認中（checking）も示す要素（ImportPageBody が、手順のほかの要素を隠す）
  return (
    <>
      {pending && (pending.status === "unknown" || pending.status === "checking") && (
        <Alert variant="warning" role="alert" data-shown-while-checking="" data-testid={`${idPrefix}-start-unknown`}>
          <AlertTitle className="[word-break:auto-phrase]">{locale === "en" ? `Could not confirm whether ${what.toLowerCase()} started` : <>{what}{t("を始められたかを確認できていません")}</>}</AlertTitle>
          <AlertDescription className="[word-break:auto-phrase]">{locale === "en" ? `No response was received. ${what} may have started. Check its status before starting it again.` : <>{t("応答を受け取れませんでした。")}{what}{t("が始まっている場合があります。もう一度始める前に、「確認」で確かめてください。")}</>}</AlertDescription>
          <AlertAction>
            <Button id={`${idPrefix}-check-start`} size="sm" variant="secondary" loading={pending.status === "checking"} onClick={onCheck} data-testid={`${idPrefix}-check-start`}>
              {locale === "en" ? "Check status" : t("確認")}
            </Button>
          </AlertAction>
        </Alert>
      )}
      <div className="text-ui empty:hidden">
        {message?.tone === "status" && (
          <p id={`${idPrefix}-start-result`} tabIndex={-1} role="status" className="rounded-xs outline-none focus-visible:focus-ring" data-shown-while-checking="" data-testid={`${idPrefix}-start-status`}>
            {message.text}
          </p>
        )}
        {message?.tone === "alert" && (
          <p id={`${idPrefix}-start-result`} tabIndex={-1} role="alert" className="rounded-xs text-destructive outline-none focus-visible:focus-ring" data-shown-while-checking="" data-testid={`${idPrefix}-start-alert`}>
            {message.text}
          </p>
        )}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- 結果

type Reconciled = { result: ImportResult; integrity: ImportIntegrity; outcome: ImportOutcome; failed: { row: number; reason: string; retryable: boolean }[]; unknownRows: number[] }

/**
 * ジョブの結果を、処理の対象と照合する。targets（この画面で送った行）がわかる場合は、行ごとに照合する。
 * キャンセルしたジョブは、処理した行（done）だけを対象にする（残りの行は処理されていない）
 */
function reconcile(job: ImportJob, targets: number[] | null): Reconciled {
  const cancelled = job.state === "cancelled"
  const raw = { ...(job.counts ?? {}), ...(job.rows ? { rows: job.rows } : {}) }
  const target = cancelled || !targets ? { total: cancelled ? job.done : job.total } : { total: targets.length, rows: targets }
  const r = reconcileImportResult(target, raw)
  const rows = r.rows ?? []
  const byRow = new Map((job.rows ?? []).map((x) => [x.row, x]))
  const failed = (r.rows ? rows.filter((x) => x.outcome === "failed") : (job.rows ?? []).filter((x) => x.outcome === "failed")).map((x) => ({
    row: x.row,
    reason: x.reason ?? "",
    // サーバーが再試行できるとした行だけ（値がない行は、再試行できない）
    retryable: byRow.get(x.row)?.retryable === true,
  }))
  const unknownRows = (r.rows ? rows.filter((x) => x.outcome === "unknown") : (job.rows ?? []).filter((x) => x.outcome === "unknown")).map((x) => x.row)
  return { result: r.result, integrity: r.integrity, outcome: r.outcome, failed, unknownRows }
}

type Message = { tone: "status" | "alert"; text: string }

/**
 * 開始と再処理の送信、結果が不明の場合の照会（取り込みの手順と、通知から開いた結果で共通）。
 * - 送信中と結果が不明の間は、次の送信をしない（pending）。
 * - 照会で、始まっていたがジョブを示せない（jobId が null）とわかったら、開始も再処理もさせない（lost）。
 * Page はスコープ（利用者と組織）ごとに作り直されるため、古いスコープの応答は、作り直した後の state に届かない。
 */
function useJobRequests({
  idPrefix,
  onCheckStart,
  onAccepted,
  focusAfter,
}: {
  idPrefix: string
  onCheckStart: () => Promise<ImportStartCheck>
  onAccepted: (kind: Pending["kind"], targets: number[] | null, jobId: string) => void
  focusAfter: (id: string) => void
}) {
  const t = usePageText()
  const locale = usePageLocale()
  const [pending, setPending] = React.useState<Pending | null>(null)
  const [message, setMessage] = React.useState<Message | null>(null)
  const [lost, setLost] = React.useState(false)
  // 受け付けたジョブ。製品への知らせ（移動、URL の更新）は、commit の後の effect から行う。
  // アンマウントの後（スコープが変わって画面を作り直した後）に応答が届いても、effect は動かないため、新しい画面を操作しない
  const [accepted, setAccepted] = React.useState<{ kind: Pending["kind"]; targets: number[] | null; jobId: string; seq: number } | null>(null)
  const onAcceptedRef = React.useRef(onAccepted)
  React.useLayoutEffect(() => {
    onAcceptedRef.current = onAccepted
  })
  React.useEffect(() => {
    if (accepted) onAcceptedRef.current(accepted.kind, accepted.targets, accepted.jobId)
  }, [accepted])
  const mounted = React.useRef(false)
  React.useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const what = (kind: Pending["kind"]) => (kind === "import" ? t("取り込み") : t("再処理"))
  const accept = (kind: Pending["kind"], targets: number[] | null, jobId: string | null) => {
    if (jobId === null) {
      setLost(true)
      setMessage({ tone: "alert", text: t(`${what(kind)}は始まっていました。現在の権限では、処理の状態を表示できません。`) })
      // 「確認」のボタンはなくなる。照会の結果の文か、手順の見出しへフォーカスを移す。「別のファイルを取り込む」へは移さない
      // （応答を待つ間にもう一度押した Enter で、答えを読む前に、新しい取り込みの画面へ移る）
      focusAfter(kind === "import" ? `${idPrefix}-start-result` : `${idPrefix}-heading`)
      return
    }
    setAccepted((a) => ({ kind, targets, jobId, seq: (a?.seq ?? 0) + 1 }))
  }
  const send = async (kind: Pending["kind"], targets: number[] | null, request: () => Promise<ImportStartResult>) => {
    if (pending || lost) return
    setPending({ kind, targets, status: "sending" })
    setMessage(null)
    let result: ImportStartResult
    try {
      result = await request()
    } catch {
      if (!mounted.current) return
      // 応答が届かなかった：ジョブが作られた可能性がある。照会するまで送り直さない
      setPending({ kind, targets, status: "unknown" })
      // 押したボタンは、結果が不明の間はなくなる（再処理）。「確認」へフォーカスを移す
      focusAfter(`${idPrefix}-check-start`)
      return
    }
    if (!mounted.current) return
    setPending(null)
    if (result.status === "rejected") setMessage({ tone: "alert", text: result.message })
    else accept(kind, targets, result.jobId)
  }
  const check = async () => {
    if (!pending || pending.status !== "unknown") return
    const target = pending
    setPending({ ...target, status: "checking" })
    try {
      const r = await onCheckStart()
      if (!mounted.current) return
      setPending(null)
      if (r.state === "started") accept(target.kind, target.targets, r.jobId)
      else if (r.state === "not-started") {
        setMessage({ tone: "status", text: locale === "en" ? `${what(target.kind)} did not start. You can ${target.kind === "import" ? "import" : "retry"} again.` : `${what(target.kind)}は始まっていませんでした。もう一度${target.kind === "import" ? "取り込めます" : "再処理できます"}。` })
        // 「確認」のボタンはなくなる。結果の文か、手順の見出しへフォーカスを移す。取り込むボタンへは移さない
        // （応答を待つ間にもう一度押した Enter で、取り込みを始める）
        focusAfter(target.kind === "import" ? `${idPrefix}-start-result` : `${idPrefix}-heading`)
      } else {
        setMessage({ tone: "alert", text: r.message || t(`${what(target.kind)}は始まっていませんでした。`) })
        focusAfter(target.kind === "import" ? `${idPrefix}-start-result` : `${idPrefix}-heading`)
      }
    } catch {
      if (!mounted.current) return
      setPending({ ...target, status: "unknown" })
      setMessage({ tone: "alert", text: t("確認できませんでした。時間をおいて、もう一度確認してください。") })
    }
  }
  return { pending, message, lost, send, check }
}

type ResultProps = {
  idPrefix: string
  copy: ImportCopy
  job: ImportJob
  /** この画面で送った行（元のファイルの行番号）。わからない場合は null（件数で照合する） */
  targets: number[] | null
  source: ImportSource | null
  /** 行の名前（主な項目の値）。結果が不明な行を、利用者が一覧で探せるように示す */
  rowLabel?: (row: number) => string | null
  /** すべて正常な場合だけの方式のジョブ（一部の行だけの再処理をさせない） */
  atomic: boolean
  /** 取り込みの方式（わからない場合は null）。再処理を置かない理由の文に使う */
  knownMode: ImportMode | null
  /** 最新の認可を確かめた。false の間は、結果を表示しない */
  verified: boolean
  pending: Pending | null
  lost: boolean
  restriction: string | null
  onRetry: (source: ImportJob, rows: number[] | null, summary: string) => void
  onCancelJob?: ImportPageProps["onCancelJob"]
  onCheckStatus: ImportPageProps["onCheckStatus"]
  onDownload: ImportPageProps["onDownload"]
  now: () => Date
  onOpenList: () => void
  focusAfter: (id: string) => void
  onRetryAccess?: () => void
  /** 行の名前の項目の名前（「会社名」）。失敗した行の表の列の見出し */
  rowLabelName?: string
}

/**
 * 表示するジョブの状態。示すジョブ（shownJobId）と異なるジョブの値は、読み込み中として扱う（前のジョブを、次のジョブの結果として示さない）。
 * 次の 3 つを、この順に、同じ位置に置く：ジョブの状態（読み込み中、取得の失敗、見つからない、結果）、notice、actions。
 * notice（結果が不明の開始と再処理の Alert）は、ジョブの状態がどう変わっても DOM から外さない。認可の再確認の後に
 * 結果を取得し直す間も同じ要素のまま残すため、role="alert" をもう一度入れず、支援技術に同じ警告をもう一度読み上げさせない。
 * actions（結果の下の操作）は、結果を示している間だけ置く
 */
function JobArea({
  idPrefix,
  job,
  shownJobId,
  notFound,
  notice,
  actions,
  children,
}: {
  idPrefix: string
  job: ImportJobLoad | null
  shownJobId: string
  notFound: React.ReactNode
  notice: React.ReactNode
  actions: (job: ImportJob) => React.ReactNode
  children: (job: ImportJob) => React.ReactNode
}) {
  const t = usePageText()
  const ready = job?.status === "ready" && job.job.id === shownJobId ? job.job : null
  const status = ready ? (
    children(ready)
  ) : job?.status === "error" ? (
    <DataRegionError retryLabel={t("再試行")} title={t("取り込みの状態を取得できませんでした")} onRetry={job.onRetry} data-testid={`${idPrefix}-job-error`} />
  ) : job?.status === "not-found" ? (
    <>{notFound}</>
  ) : (
    <Loading label={t("取り込みの状態を取得しています")} />
  )
  return (
    <div className="flex flex-col gap-6">
      {status}
      {notice}
      {ready && actions(ready)}
    </div>
  )
}

/**
 * 結果の下の操作（別のファイルを取り込む、一覧へ）。結果の領域と同じく、認可の再確認の間（verified が false）と、
 * 結果を取得し直す間（JobArea が置かない）はなくす。なくなる時に操作にフォーカスがあれば覚え、再び示した時に同じ操作へ戻す（id が必要）
 */
function JobActions({
  idPrefix,
  copy,
  job,
  targets,
  verified,
  pending,
  onStartOver,
  onOpenList,
}: {
  idPrefix: string
  copy: ImportCopy
  job: ImportJob
  targets: number[] | null
  verified: boolean
  pending: Pending | null
  onStartOver: () => void
  onOpenList: () => void
}) {
  const t = usePageText()
  const locale = usePageLocale()
  const keepFocus = useKeepFocus()
  if (!verified || isJobActive(job.state)) return null
  // 照合の結果で判定する。結果が不明な行がある間は、確認を先に促す
  const outcome = reconcile(job, targets).outcome
  return (
    <div ref={keepFocus} id={`${idPrefix}-job-actions`} className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={onStartOver} disabled={pending?.status === "sending"} data-testid={`${idPrefix}-start-over`}>
        {t("別のファイルを取り込む")}
      </Button>
      {outcome !== "unknown" && (
        <Button onClick={onOpenList} disabled={pending?.status === "sending"} data-testid={`${idPrefix}-open-list`}>
          {locale === "en" ? `Go to ${copy.recordName.toLowerCase()} list` : <>{copy.recordName}{t("の一覧へ")}</>}
        </Button>
      )}
    </div>
  )
}

/** 通知や一覧から、ジョブを示して開いた場合：結果だけを示す（元のファイルと対応付けは、この画面にない） */
function StandaloneResult(props: FlowProps & { jobId: string; copy: ImportCopy }) {
  const t = usePageText()
  const { idPrefix, job, restriction, jobId, copy, verified } = props
  const focusAfter = useFocusAfter()
  const requests = useJobRequests({
    idPrefix,
    onCheckStart: props.onCheckStart,
    focusAfter,
    onAccepted: (_kind, _targets, id) => {
      focusAfter(`${idPrefix}-heading`)
      props.onStarted(id)
    },
  })
  // 再処理の結果が不明の間は、移動の前に確かめる（照会の操作を失わないため）
  const unknownRequest = requests.pending?.status === "unknown" || requests.pending?.status === "checking"
  useUnsavedChanges({ dirty: unknownRequest, unknown: unknownRequest, saving: requests.pending?.status === "sending", label: copy.title })
  return (
    <div className="flex flex-col gap-6" data-testid={`${idPrefix}-standalone`}>
      <PressOrigin records={["data-result-key"]} />
      <h2 id={`${idPrefix}-heading`} tabIndex={-1} className="text-section outline-none" data-testid={`${idPrefix}-heading`}>
        {t("処理の結果")}
      </h2>
      <JobArea
        idPrefix={idPrefix}
        job={job}
        shownJobId={jobId}
        notFound={
          <div className="flex flex-col items-start gap-4" data-testid={`${idPrefix}-job-not-found`}>
            <p className="text-body">{t("この取り込みは見つかりません。削除されたか、表示する権限がない可能性があります。")}</p>
            <Button variant="secondary" onClick={props.onStartOver}>
              {t("ファイルを選んで取り込む")}
            </Button>
          </div>
        }
        notice={<PendingNotice pending={requests.pending} message={requests.message} onCheck={() => void requests.check()} idPrefix={idPrefix} />}
        actions={(j) => <JobActions idPrefix={idPrefix} copy={copy} job={j} targets={null} verified={verified} pending={requests.pending} onStartOver={props.onStartOver} onOpenList={props.onOpenList} />}
      >
        {(j) => (
          <JobResult
            idPrefix={idPrefix}
            copy={copy}
            job={j}
            targets={null}
            source={null}
            // 方式がわからない場合は、すべて正常な場合だけの方式と同じに扱う（制約の強い側）
            atomic={j.mode !== "partial"}
            knownMode={j.mode ?? null}
            verified={verified}
            onRetryAccess={props.onRetryAccess}
            pending={requests.pending}
            lost={requests.lost}
            restriction={restriction}
            onRetry={(s, rows) => void requests.send("retry", rows, () => props.onRetryFailed(s.id))}
            onCancelJob={props.onCancelJob}
            onCheckStatus={props.onCheckStatus}
            onDownload={props.onDownload}
            now={props.now}
            onOpenList={props.onOpenList}
            focusAfter={focusAfter}
          />
        )}
      </JobArea>
    </div>
  )
}

function JobResult({
  idPrefix,
  copy,
  job,
  targets,
  source,
  rowLabel,
  atomic,
  knownMode,
  verified,
  pending,
  lost,
  restriction,
  onRetry,
  onCancelJob,
  onCheckStatus,
  onDownload,
  now,
  onOpenList,
  focusAfter,
  onRetryAccess,
  rowLabelName,
}: ResultProps) {
  const t = usePageText()
  const locale = usePageLocale()
  // ジョブの結果の領域は、認可の再確認（verified が false の間）と結果の取得し直しの間になくなる。
  // なくなる時に領域の中の操作にフォーカスがあれば、その操作を覚え、領域を再び示した時に同じ操作へ戻す
  const keepFocus = useKeepFocus()
  // キャンセルの要求を受け付けた後は、サーバーが停止を確かめるまで「キャンセルを要求しました」と示す
  // unknown（要求が届いたかわからない）の間は、送り直さない。ジョブの状態が変わったら（照会の代わり）、もう一度押せる
  const jobStateKey = `${job.state}:${job.done}`
  const [cancel, setCancel] = React.useState<{ jobId: string; status: "sending" | "requested" | "unknown" | "rejected"; message?: string; at?: string; seq: number } | null>(null)
  const cancelRequested = cancel?.jobId === job.id && cancel.status === "requested"
  const cancelBlocked = cancel?.jobId === job.id && (cancel.status === "sending" || cancelRequested || (cancel.status === "unknown" && cancel.at === jobStateKey))
  const state = displayJobState({ state: job.state, progress: job.progress, counts: job.counts ? { succeeded: (job.counts.created ?? 0) + (job.counts.updated ?? 0) + (job.counts.skipped ?? 0), failed: job.counts.failed ?? 0, total: job.total } : null }, cancelRequested)
  const active = isJobActive(job.state)
  const requestCancel = async () => {
    if (!onCancelJob || cancelBlocked || restriction) return
    const at = jobStateKey
    const seq = ++noticeSeq
    setCancel({ jobId: job.id, status: "sending", seq })
    // 押したボタンは、要求の後になくなる。見出しへフォーカスを移す（状態は、処理の状況の行で示す）
    focusAfter(`${idPrefix}-heading`)
    try {
      const r = await onCancelJob(job.id)
      setCancel(r.status === "requested" ? { jobId: job.id, status: "requested", seq } : { jobId: job.id, status: "rejected", message: r.message, seq })
    } catch {
      setCancel({ jobId: job.id, status: "unknown", at, seq, message: t("キャンセルの要求が届いたかを確認できません。処理の状態が変わるまで、もう一度は送りません。") })
    }
  }

  // 結果が不明な行の状態の確認
  const [statusCheck, setStatusCheck] = React.useState<{ jobId: string; status: "checking" | "done" | "error"; unknownRows?: number[]; seq: number } | null>(null)
  const checkStatus = async () => {
    if (statusCheck?.status === "checking") return
    const seq = ++noticeSeq
    setStatusCheck({ jobId: job.id, status: "checking", seq })
    try {
      const r = await onCheckStatus(job.id)
      setStatusCheck({ jobId: job.id, status: "done", unknownRows: r.unknownRows, seq })
    } catch {
      setStatusCheck({ jobId: job.id, status: "error", seq })
    }
  }
  const check = statusCheck?.jobId === job.id ? statusCheck : null

  const reconciled = active || !verified ? null : reconcile(job, targets)
  // 結果の読み上げ。キャンセルの完了は、Job Status の読み上げの領域が伝える。表示言語を変えただけでは内容が変わらないよう、signature は日本語の文で作る
  useAnnounceResult(
    reconciled && job.state !== "cancelled"
      ? { signature: `${job.id}:${importResultAnnouncement(reconciled).text}`, ...importResultAnnouncement({ ...reconciled, locale }) }
      : null
  )
  // 再処理できる行：サーバーが再試行できるとした行だけ。行ごとの結果がない場合は、サーバーが数えた件数（行はサーバーが決める）
  const retryableRows = reconciled && job.rows ? reconciled.failed.filter((f) => f.retryable).map((f) => f.row) : null
  const retryableCount = reconciled ? (retryableRows ? retryableRows.length : job.retryableRows) : 0
  const allRetryable = reconciled !== null && retryableCount > 0 && retryableCount === reconciled.result.failed
  // すべて正常な場合だけの方式：一部の行だけを再処理すると、行どうしの一括の登録が保てない。すべての失敗が再試行できる場合だけ再処理できる
  const offerRetry = atomic ? allRetryable : retryableCount > 0
  // 再処理の操作（ボタン）を置ける間。結果が不明な再処理と、その照会の間は置かない（同じ行がすでに再処理のジョブの対象であることがある）
  const showRetryButton = !restriction && !lost && (!pending || pending.status === "sending")
  // 表の「再処理」の列は、再処理の操作を置ける間だけ示す（置かないのに「できる」と示さない）。
  // 置かない場合：方式で再処理を提供しない、結果が不明な行がある、操作を止める理由がある、再処理の結果が不明か照会中、再処理が始まっていたが示せない（lost）
  const showRetryColumn = offerRetry && reconciled?.outcome !== "unknown" && showRetryButton
  const retry = () => reconciled && onRetry(job, retryableRows, summarize(reconciled.result, locale))
  const cellsOf = (row: number) => source?.rows.find((x) => x.row === row)?.cells ?? null
  const downloadFailed = () => {
    if (!reconciled) return
    const header = source ? [t("行"), ...source.headers, t("原因")] : [t("行"), t("原因")]
    const lines = [header.map((h) => escapeCsvCell(h)).join(","), ...reconciled.failed.map((f) => [f.row, ...(source ? (cellsOf(f.row) ?? source.headers.map(() => "")) : []), f.reason].map((v) => escapeCsvCell(v)).join(","))]
    onDownload({ name: exportFileName({ kind: t(`${copy.recordName}の取り込み`), scope: t("失敗した行"), date: now(), extension: "csv" }), text: lines.join("\r\n") })
  }
  const named = (row: number) => {
    const label = rowLabel?.(row)
    return label ? t(`${row} 行目（${label}）`) : t(`${row} 行目`)
  }

  // 認可を確かめた後も、操作（再処理、キャンセル）を止める理由がある場合は、結果の手順でも理由を示す
  const restrictionNotice = verified && restriction ? (
    <Notice slot="restriction" signature={restriction} role="status" className="text-ui text-muted-foreground" data-testid={`${idPrefix}-result-restriction`}>
      {restriction}
    </Notice>
  ) : null
  // 認可を確かめた結果、制限がなくなった：同じ制限がもう一度付いたら、新しい制限として読み上げさせる
  const notices = React.useContext(NoticeMemoryContext)
  const unrestricted = verified && !restriction
  React.useLayoutEffect(() => {
    if (unrestricted) notices?.current.delete("restriction")
  }, [unrestricted, notices])
  const shown = !verified ? (
    // 結果の領域（key="result"）とは別の要素にする（切り替えた時に、結果の領域の ref を外す）
    <div key="checking" className="flex flex-col gap-6">
      {onRetryAccess ? (
        <DataRegionError title={t("権限を確認できませんでした")} description={t("確かめ直すと、処理の結果を表示します。")} onRetry={() => {
            onRetryAccess()
            focusAfter(`${idPrefix}-heading`)
          }} retryLabel={t("権限を確かめ直す")} data-testid={`${idPrefix}-access-stale`} />
      ) : (
        <Loading label={t("権限を確認しています")} />
      )}
    </div>
  ) : (
    // data-retryable-rows：表示している結果の、再試行できる行の件数（検品が、取得し直した結果の反映を待つために使う）
    <div key="result" ref={keepFocus} id={`${idPrefix}-job-result`} className="flex flex-col gap-6" data-job={job.id} data-state={state} data-retryable-rows={reconciled ? retryableCount : undefined}>
      {restrictionNotice}
      {active || job.state === "cancelled" ? (
        // 処理中と、キャンセルの完了。終わった状態への変化は、この一覧の読み上げの領域で 1 回だけ伝える
        // （処理中から完了などへ変わった場合は、結果の読み上げの領域（ResultAnnouncer）が伝えるため、読み上げを重ねない）
        <JobStatusList
          jobs={[{ id: job.id, name: job.name, state }]}
          label={t("取り込みの状況")}
          announce={(s) => s === "cancelled" || s === "cancel-requested"}
          {...(locale === "en" ? { locale } : {})}
        >
          <JobStatusItem
            name={job.name}
            state={state}
            progress={job.progress}
            unit={locale === "en" ? " rows" : t("行")}
            {...(locale === "en" ? { locale } : {})}
            cancelLabel={t("取り込みをキャンセル")}
            description={job.description}
            onCancel={onCancelJob && !cancelBlocked && !restriction ? () => void requestCancel() : undefined}
            data-testid={`${idPrefix}-job`}
          />
        </JobStatusList>
      ) : (
        <p className="text-ui text-muted-foreground [word-break:auto-phrase]" data-testid={`${idPrefix}-job`}>
          {job.name}
          {job.description ? locale === "en" ? ` (${job.description})` : `（${job.description}）` : ""}
        </p>
      )}
      {cancel?.jobId === job.id && (cancel.status === "unknown" || cancel.status === "rejected") && (
        <Notice slot="cancel" signature={`${cancel.seq}`} role="alert" className="text-ui text-destructive" data-testid={`${idPrefix}-cancel-error`}>
          {cancel.message}
        </Notice>
      )}
      {job.state === "cancelled" && reconciled && (
        <p className="text-ui [word-break:auto-phrase]" data-testid={`${idPrefix}-cancelled`}>
          {locale === "en" ? `Of ${fmt(reconciled.result.total)} processed rows, ${summarize(reconciled.result, locale)}. The remaining ${fmt(Math.max(0, job.total - job.done))} rows were not imported because the job was canceled.` : <>{t("処理した")} {fmt(reconciled.result.total)}{t("行のうち、")}{summarize(reconciled.result, locale)}{t("。キャンセルしたため、残りの")} {fmt(Math.max(0, job.total - job.done))}{t("行は取り込んでいません。")}</>}
        </p>
      )}
      {reconciled && (
        <>
          {job.state !== "cancelled" && (
            <ImportResultSummary
              // 読み上げは ResultAnnouncer が行う（再確認と取得し直しのたびに入れ直すこの要素には、role を付けない）
              announce={false}
              resultKey={job.id}
              locale={locale}
              result={reconciled.result}
              integrity={reconciled.integrity}
              retrying={pending?.status === "sending"}
              // 送信中もボタンを残す（読み込み中を示す）。二重の送信は、送信の処理が止める
              // 結果が不明と照会の間は置かない（押しても送らないボタンを残さない）
              onRetryFailed={allRetryable && offerRetry && showRetryButton ? retry : undefined}
              onDownloadFailed={reconciled.failed.length > 0 ? downloadFailed : undefined}
              onCheckStatus={() => void checkStatus()}
            />
          )}
          {/* 一部の失敗だけが再試行できる（ほかは、ファイルを直す必要がある）。件数を正確に示す。キャンセルした処理は、結果の Alert がないため、ここに置く */}
          {/* 一部だけが再試行できる場合の再処理のボタン（操作を置ける間だけ）と、「再処理できません」の注記（「できる」とは書かないため、操作を置けない間も示す）。
              キャンセルした処理は、結果の Alert がないため、ここに置く */}
          {(() => {
            const button = (!allRetryable || job.state === "cancelled") && showRetryColumn
            const note = offerRetry && reconciled.outcome !== "unknown" && reconciled.result.failed > retryableCount
            if (!button && !note) return null
            return (
              // data-result-key：ImportResultSummary の外にあるボタンにも、同じ押下の規則（PressOrigin）を適用する
              <div className="flex flex-col items-start gap-2" data-result-key={job.id}>
                {button && (
                  <Button variant="secondary" size="sm" loading={pending?.status === "sending"} onClick={retry} data-testid={`${idPrefix}-retry-some`}>
                    {locale === "en" ? `Retry ${fmt(retryableCount)} eligible ${retryableCount === 1 ? "row" : "rows"}` : <>{t("再処理できる")} {fmt(retryableCount)}{t("件だけを再処理")}</>}
                  </Button>
                )}
                {note && (
                  <p className="text-ui text-muted-foreground" data-testid={`${idPrefix}-retry-note`}>
                    {locale === "en" ? `${fmt(reconciled.result.failed - retryableCount)} failed ${reconciled.result.failed - retryableCount === 1 ? "row cannot" : "rows cannot"} be retried. Fix the file and import it again.` : <>{t("失敗した行のうち")} {fmt(reconciled.result.failed - retryableCount)}{t("件は、再処理できません。ファイルを直して取り込み直してください。")}</>}
                  </p>
                )}
              </div>
            )
          })()}
          {!offerRetry && retryableCount > 0 && reconciled.outcome !== "unknown" && (
            <p className="text-ui text-muted-foreground" data-testid={`${idPrefix}-retry-unavailable`}>
              {knownMode === "atomic"
                ? t("すべての行が正常な場合だけ取り込む方式のため、一部の行だけを再処理できません。ファイルを直して、すべての行を取り込み直してください。")
                : job.state === "cancelled"
                  ? t("取り込みの方式を確かめられないため、一部の行だけを再処理できません。再処理が必要な行は、ファイルを直して取り込み直してください。")
                  : t("取り込みの方式を確かめられないため、一部の行だけを再処理できません。再処理が必要な行は、失敗した行をダウンロードしてファイルを直し、取り込み直してください。")}
            </p>
          )}
          {/* すべての行が正常な場合だけの方式で、再試行できる行がない：このジョブでは正常な行も登録していないことを示す。
              行が再試行できない理由は、再試行で解決しない理由のほか、すでに再処理したこともある（API は区別しない）。そのため、次の操作は
              「原因を確かめる」に留める（ファイルの修正と決めない）。再処理の結果が不明の間（照会中を含む）と、再処理が始まっていたがジョブを示せないとわかった後（lost）は置かない */}
          {knownMode === "atomic" && reconciled.outcome === "failed" && reconciled.result.failed > 0 && retryableCount === 0 && !lost && (!pending || pending.status === "sending") && (
            <p className="text-ui text-muted-foreground" data-testid={`${idPrefix}-atomic-note`}>
              {t("すべての行が正常な場合だけ取り込む方式のため、この取り込みでは、どの行も登録していません。失敗した行の原因を確かめてください。")}
            </p>
          )}
          {check?.status === "checking" && (
            <Notice slot="status-check" signature={`${check.seq}:checking`} role="status" className="text-ui text-muted-foreground">
              {t("状態を確認しています")}
            </Notice>
          )}
          {check?.status === "error" && (
            <Notice slot="status-check" signature={`${check.seq}:error`} role="alert" className="text-ui text-destructive" data-testid={`${idPrefix}-status-error`}>
              {t("状態を確認できませんでした。時間をおいて、もう一度確認してください。")}
            </Notice>
          )}
          {check?.status === "done" && (
            <div className="flex flex-col items-start gap-3">
              <Notice slot="status-check" signature={`${check.seq}:done`} role="status" className="text-ui" data-testid={`${idPrefix}-status-result`}>
                {check.unknownRows && check.unknownRows.length > 0
                  ? t(`状態を確認しました。${check.unknownRows.map(named).join("、")}は、登録されたかを確かめられません。もう一度取り込む前に、${copy.recordName}の一覧で確かめてください。`)
                  : t("状態を確認しました。すべての行の結果が確定しています。")}
              </Notice>
              {check.unknownRows && check.unknownRows.length > 0 && (
                <Button variant="secondary" size="sm" onClick={onOpenList} data-testid={`${idPrefix}-verify-in-list`}>
                  {locale === "en" ? `Check ${copy.recordName.toLowerCase()} list` : <>{copy.recordName}{t("の一覧で確かめる")}</>}
                </Button>
              )}
            </div>
          )}
          {reconciled.failed.length > 0 && (
            <section aria-labelledby={`${idPrefix}-failed-heading`} className="flex flex-col gap-3">
              <h3 id={`${idPrefix}-failed-heading`} className="text-heading">
                {t("取り込めなかった行")}
              </h3>
              <TableScrollArea>
                <Table density="compact" className="min-w-[32rem]" data-testid={`${idPrefix}-failed`}>
                  <caption className="sr-only">{t("取り込めなかった行と原因")}</caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="right" className="w-20">
                        {t("行")}
                      </TableHead>
                      {rowLabel && rowLabelName && <TableHead className="w-48">{rowLabelName}</TableHead>}
                      <TableHead>{t("原因")}</TableHead>
                      {showRetryColumn && <TableHead className="w-36">{t("再処理")}</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reconciled.failed.map((f) => (
                      <TableRow key={f.row} data-row={f.row}>
                        <TableCell align="right" className="tabular-nums">
                          {f.row}
                        </TableCell>
                        {rowLabel && rowLabelName && <TableCell className="[overflow-wrap:anywhere]">{rowLabel(f.row) ?? "—"}</TableCell>}
                        <TableCell className="[word-break:auto-phrase]">{f.reason}</TableCell>
                        {showRetryColumn && <TableCell>{f.retryable ? t("できる") : t("ファイルを直す")}</TableCell>}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableScrollArea>
              {job.state !== "cancelled" && <p className="text-caption text-muted-foreground">
                {t("「失敗した行をダウンロード」の CSV は、表計算ソフトで開くための形式です（「=」「+」「-」「@」で始まる値の先頭に「'」を付けます）。")}
                {source && copy.fileNote ? ` ${copy.fileNote}` : ""}
              </p>}
            </section>
          )}
        </>
      )}
    </div>
  )
  // 結果が不明の開始と再処理の Alert（PendingNotice）と、結果の下の操作（JobActions）は、JobArea がこの要素の後に置く
  return shown
}

export { ImportPage }
