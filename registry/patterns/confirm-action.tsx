"use client"

import * as React from "react"

import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useToast } from "@/components/ui/toast"
import { PressOrigin } from "@/lib/press-origin"
import { isTemporaryRestriction, type RestrictionKind } from "@/patterns/access-decision"
import { BlockedReason, useBlockedPress } from "@/patterns/blocked-press"
import { FormSaveError } from "@/patterns/form-state"
import { useScopeGuard } from "@/patterns/scope-guard"

// Flow Design Confirmation（Patterns / Forms & Workflows）
// 操作の前の確認と、取り消し（Undo）。定義と判断基準は docs/web/patterns/confirmation.md を参照。
//
// 確認の要否は、影響の範囲、危険の大きさ、取り消せるかで判断する（操作の名前だけで決めない）。
//   影響が小さい          … 確認しない
//   安全に取り消せる      … 確認せずに実行し、useUndoableAction で「元に戻す」を示す
//   影響が大きい・不可逆  … ConfirmActionDialog（Alert Dialog）で、対象、件数、内容、影響、取り消せるかを示す
//   極めて重大            … ConfirmActionDialog の confirmationText で、対象の名前の入力を求める
//
// ConfirmActionDialog の規則
// - 初期フォーカスはキャンセル（入力を求める場合は入力欄）。Escape はキャンセル。外側のクリックでは閉じない（Alert Dialog）。
//   実行のボタンに初期フォーカスを置かないため、開いた直後の Enter で実行されない。
// - 実行の方式（progress）
//     inline（既定）：短時間で終わる単一のレコードの操作。Dialog の中で処理中を示し、終わったら閉じる。
//                      実行中はキャンセルと Escape で閉じない。失敗したら原因を示し、もう一度実行できる。
//     external：一括の操作。実行を始めた時点で Dialog を閉じ、進捗と結果は製品が一覧の上に示す（Data Browsing の Bulk Actions）。
// - 結果が不明（onConfirm が { unknown } を返す、FormSaveError ではない例外、FormSaveError の unknown）の場合は、
//   もう一度実行のボタンを置かない（無条件に再実行させない）。状態を確かめる手段は製品が示す。
//   実行のボタンを取り除くため、フォーカスを結果が不明の知らせ（Alert）に移す（body に落とさない）。
// - blockedReason：権限の不足、接続の切断などで、いまは実行できない。実行のボタンを Focusable Disabled にし、理由を示す
//   （aria-describedby）。クリック、Enter、Space で実行しない。理由の種類がわかる場合は、blockedReasonKind を付ける（開いている間に現れて消える理由を、見える行にしない）。
// - targetKey を省略すると、この部品のすべての表示を同じ対象として扱う（結果が不明の状態を共有する）。
//   1 つの部品で複数の対象を確かめる場合は、必ず targetKey を渡す。
// - 結果が不明になったことは、操作と対象ごと（operationKey。省略すると targetKey）に覚える。targetKey に示している値（名前、件数）を
//   含める場合は、値が変わっても変わらない operationKey を渡す。渡さないと、値が変わった後に開き直したとき、実行のボタンを示す。
// - 開いている間に対象（targetKey）が変わったら、変わったことを示し、入力をやり直させ、
//   「変更後の内容を確かめました」を押すまで実行できない。押した後も知らせを同じ大きさで残し、確かめた状態にする
//   （知らせが消えると、Dialog の高さが変わり、実行のボタンがポインターの下に来る）。もう一度変わったら、押す前の状態に戻す。
//   件数が同じでも ID が違えば、targetKey が変わるように作る。
// - targetKey が等しいのは、この Dialog が操作について示すもの（対象、件数、変更前の値、影響）がすべて等しい場合だけにする。
//   示すものを隠している間に値だけが変わると、知らせがなければ、利用者は変わったことに気付けない。逆に、等しい値が届き直した
//   だけ（新しいオブジェクト、一覧の順の違い）では変えない。隠している間の値と、利用者が Dialog の中で選んだことによる違いは、
//   useShownContent で除く。
// - 実行を止めている間（blockedReasonKind のある blockedReason）は、「変更後の内容を確かめました」も待つ。最新の権限の確認中などは、
//   製品が変更後の内容を隠すため、その間の押下を、確かめたことにしない。フォーカスは残り、理由は、実行のボタンと同じ方法で示す。
//   一時的な理由（isTemporaryRestriction）では、ボタンは同じ位置と大きさのまま（説明と、押したときの Popover）。それ以外の理由は
//   見える文が下に現れるため、このボタンは、その文の分だけ上へ動く。隠す前に確かめたことは、targetKey が同じなら残る。
//   blockedReasonKind のない理由（「移行先を選んでください」など、この Dialog の中で解く条件）では待たない。
//   製品は、内容を隠す間、必ず blockedReason と blockedReasonKind を渡す。
//   onConfirm には、そのとき表示していた targetKey を渡す。製品は、実行する対象と一致するかを、実行の時点でも確かめる。
// - 知らせ、失敗、理由が現れたら、Dialog は上へ伸び、下のボタンの位置を変えない（KeepFooter）。製品の内容だけが変わった場合は、
//   上下に半分ずつ伸びる。
// - 開いてから 0.5 秒の間、実行のボタンはポインターを受け取らない（PressOrigin の arriving）。Dialog を開く操作のダブルクリックで
//   実行しない。キャンセルとキーボードは、すぐに働く。
// - 閉じた後、または別の対象で開き直した後に届いた古い実行の結果は、Dialog の表示を変えない。
// - 対象の名前の入力は、本人確認や権限の確認の代わりにならない（再認証、承認は製品の責務）。
//
// 実行の結果の通知（Toast、一覧の上の表示）、API、権限、対象の最終的な検証は製品の責務である。

// 続きがあることの表示。表の横のスクロール（table-scroll-area.tsx）と同じ濃さと幅
const SCROLL_CUE = "linear-gradient(color-mix(in srgb, var(--foreground) 9%, transparent), transparent 1rem)"

type KeepFooterProps = {
  open: boolean
  /** 開いてから対象が変わった回数 */
  changes: number
  /** この部品が示しているもの（知らせ、失敗、理由など）。値が変わった描画で、下端の位置を保つ */
  parts: string
  footer: React.RefObject<HTMLDivElement | null>
}
/** 描画の直前の、Dialog の高さ、内容の高さ、内容の下端までの長さ、フォーカスのある要素 */
type BeforeFooter = { height: number; size: number; below: number; active: Element | null }

/**
 * この部品の知らせ、失敗、理由などが現れるか消えたら、Dialog の下端を、その直前の位置に保つ。中央に置いた Dialog は上下に動き、
 * 押そうとした実行のボタンの位置に、別のボタンが来るため。保った後は、中央からの一定のずれ（shift）として残る。
 * - 製品の内容だけが変わった場合は、何もしない。Dialog は上下に半分ずつ伸び、内容の始まりが見えたままになる（最大の高さは、画面の
 *   高さ）。ずれがあっても、画面の外に出ない（translate の clamp）。
 * - 上に場所がない場合は、Dialog の中でスクロールし、下端からの位置を保つ。上に続きがあることを、上の端の薄い影で示す。
 * - ウィンドウの大きさが変わったとき、開き直したときは、ずれをなくす。
 * PressOrigin より前に置く（PressOrigin は、直した後の位置を比べる）。
 */
class KeepFooter extends React.Component<KeepFooterProps> {
  private popup: HTMLElement | null = null
  private viewport: HTMLElement | null = null
  private stop = () => {}
  /** 中央からのずれ（px。負は上） */
  private shift = 0
  /** 置き換えた style と、製品が渡していた値 */
  private replaced = new Map<string, string>()

  render() {
    return null
  }

  componentDidMount() {
    const popup = (this.popup = this.props.footer.current?.closest<HTMLElement>("[role=alertdialog], [role=dialog]") ?? null)
    const viewport = (this.viewport = popup?.parentElement ?? null)
    if (!popup || !viewport) return
    const sizeOf = () => `${viewport.clientWidth} ${viewport.clientHeight}`
    let size = sizeOf()
    const onResize = new ResizeObserver(() => {
      if (sizeOf() === size) return
      size = sizeOf()
      this.centre()
      // 画面のキーボードで低くなった場合など。入力中の欄を、Dialog の見える範囲に置く
      const active = popup.ownerDocument.activeElement
      if (active && active !== popup && popup.contains(active)) active.scrollIntoView({ block: "nearest", behavior: "instant" })
      this.cue()
    })
    onResize.observe(viewport)
    popup.addEventListener("scroll", this.cue, { passive: true })
    this.stop = () => {
      onResize.disconnect()
      popup.removeEventListener("scroll", this.cue)
    }
  }

  componentWillUnmount() {
    this.stop()
    this.centre()
  }

  getSnapshotBeforeUpdate(): BeforeFooter | null {
    const { popup } = this
    return popup && { height: this.heightOf(popup), size: popup.scrollHeight, below: popup.scrollHeight - popup.clientHeight - popup.scrollTop, active: popup.ownerDocument.activeElement }
  }

  componentDidUpdate(before: KeepFooterProps, _state: unknown, was: BeforeFooter | null) {
    const { popup } = this
    // 閉じる動きの間は、変えない
    if (!popup || !was || !this.props.open) return
    if (!before.open) this.centre()
    else if (this.props.parts !== before.parts) this.hold(popup, was)
    // 製品の内容だけが変わったら、画面の高さまで使う
    else if (Math.abs(popup.scrollHeight - was.size) >= 1) this.restore("max-height")
    if (before.open && this.props.changes > before.changes) {
      // 対象が変わったら、スクロールした位置にかかわらず、知らせと下のボタンを見せる
      popup.scrollTop = popup.scrollHeight
      // 実行のボタンが押せなくなると、ブラウザがフォーカスを <body> に落とす。Dialog に残す
      if (was.active && popup.contains(was.active) && was.active.matches(":disabled")) popup.focus({ preventScroll: true })
    }
    this.cue()
  }

  private put(name: string, value: string) {
    const { popup } = this
    if (!popup) return
    if (!this.replaced.has(name)) this.replaced.set(name, popup.style.getPropertyValue(name))
    popup.style.setProperty(name, value)
  }

  private restore(name: string) {
    if (!this.replaced.has(name)) return
    this.popup?.style.setProperty(name, this.replaced.get(name)!)
    this.replaced.delete(name)
  }

  /** AlertDialogContent の配置（中央）に戻す */
  private centre() {
    this.shift = 0
    for (const name of [...this.replaced.keys()]) this.restore(name)
  }

  /** 開く動き（scale）の影響を受けない、小数を含む高さ */
  private heightOf(popup: HTMLElement) {
    return parseFloat(getComputedStyle(popup).height)
  }

  /** Dialog を置ける高さ */
  private space() {
    const { paddingTop, paddingBottom } = getComputedStyle(this.viewport!)
    return this.viewport!.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
  }

  private hold(popup: HTMLElement, was: BeforeFooter) {
    const space = this.space()
    const room = Math.max(0, (space - was.height) / 2)
    /** 中央から下端まで */
    const bottom = was.height / 2 + Math.min(room, Math.max(-room, this.shift))
    // ブラウザがスクロールの位置を直すと、下で決める位置からずれる
    this.put("overflow-anchor", "none")
    this.restore("max-height")
    const limit = space / 2 + bottom
    if (this.heightOf(popup) > limit + 0.5) this.put("max-height", `min(${getComputedStyle(popup).maxHeight}, ${limit}px)`)
    this.shift = bottom - this.heightOf(popup) / 2
    if (Math.abs(this.shift) < 0.5) this.restore("translate")
    else this.put("translate", `0 clamp(50% - ${space / 2}px, ${this.shift}px, ${space / 2}px - 50%)`)
    popup.scrollTop = popup.scrollHeight - popup.clientHeight - was.below
  }

  /** 高さが変わった後に上へ隠れた内容があることを示す */
  private cue = () => {
    const { popup } = this
    if (!popup || !this.props.open) return
    this.restore("background-image")
    if ((this.props.changes === 0 && this.replaced.size === 0) || popup.scrollTop < 1) return
    const own = getComputedStyle(popup).backgroundImage
    this.put("background-image", own === "none" ? SCROLL_CUE : `${SCROLL_CUE}, ${own}`)
  }
}

/**
 * 確認が示している内容（shown。値から作った文字列。一覧は並べ替える）と、利用者が選び直していないのに変わった回数（changes）。
 * - choice：利用者が選んだもの（移行先のロールなど）。選び直した結果の違いは、数えない。開いていない間は、空の文字列などにする。
 * - shown：示すものがない（未選択、一覧から一時的になくなった）間は null。前の内容を保ち、次に示したものと比べる。
 * - held：内容を隠しているか、取得し直している。その間は、最後に示した内容を保つ（隠れた途中の値では変わったことにしない）。
 * 返した shown か changes を、targetKey に含める。
 */
function useShownContent(choice: string, shown: string | null, held = false): { shown: string | null; changes: number } {
  const [last, setLast] = React.useState({ choice, shown, changes: 0 })
  if (choice !== last.choice) setLast({ choice, shown, changes: last.changes })
  else if (!held && shown !== null && shown !== last.shown) setLast({ choice, shown, changes: last.changes + (last.shown === null ? 0 : 1) })
  return last
}

/**
 * 変わったことの知らせと「変更後の内容を確かめました」。ConfirmActionDialog と、確認を兼ねる Dialog（ロールの変更）が使う。
 * 後者では、下のボタンのすぐ上（DialogBody の外）に置き、KeepFooter と PressOrigin（records は data-confirm-control、arriving は
 * acknowledgeRef）も置く。例は docs/web/patterns/confirmation.md の「実装例」。
 * 確かめた後は、アイコンを替え、ボタンを押せない状態にするだけで、文と大きさを変えない。ボタンのフォーカスも残る
 */
function ChangedNotice({
  changes,
  changed,
  waitingId,
  notice,
  noticeId,
  acknowledgeLabel,
  acknowledgeRef,
  onAcknowledge,
  ...props
}: {
  /** 開いてから変わった回数 */
  changes: number
  /** まだ確かめていない変更がある */
  changed: boolean
  /** 変更後の内容をまだ確かめられない場合の、理由の要素の id */
  waitingId?: string
  notice: React.ReactNode
  /** 知らせの文の id。まだ確かめていない間、実行のボタンの説明（aria-describedby）に使う */
  noticeId?: string
  acknowledgeLabel: string
  /** 「変更後の内容を確かめました」のボタン。PressOrigin の arriving に渡し、現れてから 0.5 秒の間、ポインターを受け取らないようにする */
  acknowledgeRef?: React.Ref<HTMLButtonElement>
  onAcknowledge: () => void
} & Omit<React.ComponentProps<typeof Alert>, "variant" | "children">) {
  return (
    <Alert variant={changed ? "warning" : "success"} data-slot="confirm-action-changed" data-acknowledged={!changed || undefined} {...props}>
      {/* 変わるたびに文を置き直し、もう一度読み上げる。確かめたことは、フォーカスのあるボタンの状態（aria-pressed）が伝える */}
      <AlertDescription role="alert">
        <span key={changes} id={noticeId}>{notice}</span>
      </AlertDescription>
      <AlertAction>
        <Button
          ref={acknowledgeRef}
          type="button"
          size="sm"
          variant="secondary"
          aria-pressed={!changed}
          disabled={!changed || waitingId !== undefined}
          focusableWhenDisabled
          aria-describedby={changed ? waitingId : undefined}
          // 待ち終わったボタンは別の操作として扱い、0.5 秒の間、ポインターを受け取らない。続けて押している間に現れた内容を、確かめたことにしない
          data-confirm-control={`acknowledge ${changes}${waitingId !== undefined ? " waiting" : ""}`}
          onClick={onAcknowledge}
        >
          {acknowledgeLabel}
        </Button>
      </AlertAction>
    </Alert>
  )
}

type ConfirmResult = void | { error: string } | { unknown: string }

function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  retryLabel,
  cancelLabel = "キャンセル",
  changedAcknowledgeLabel = "変更後の内容を確かめました",
  closeLabel = "閉じる",
  unknownFallbackMessage = "実行されたかを確かめられていません。最新の状態を確かめてから、必要な場合だけもう一度実行してください。",
  confirmationMismatchMessage = "入力した文字が一致していません",
  formatResultMessage = (message) => message,
  variant = "default",
  progress = "inline",
  confirmationText,
  confirmationLabel,
  targetKey,
  operationKey: givenOperationKey,
  changedNotice = "表示している間に、対象か内容が変わりました。変更後の内容を確かめてください。",
  blockedReason,
  blockedReasonKind,
  onAcknowledge,
  onConfirm,
  onUnknown,
  ...props
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 操作と対象（「3件の顧客を削除しますか？」）。「確認」「本当によろしいですか？」だけにしない */
  title: React.ReactNode
  /** 影響の範囲と、取り消せるか */
  description?: React.ReactNode
  /** 対象の一覧など */
  children?: React.ReactNode
  /** 実行のボタン。操作と件数（「3件を削除」） */
  confirmLabel: string
  /** 失敗した後の実行のボタン。省略すると confirmLabel */
  retryLabel?: string
  cancelLabel?: string
  /** 対象の変更を確認したボタン。省略時は日本語。 */
  changedAcknowledgeLabel?: string
  /** 結果不明時に実行ボタンの代わりに置く閉じるボタン。省略時は日本語。 */
  closeLabel?: string
  /** FormSaveError 以外の例外で結果を確認できない場合の表示。 */
  unknownFallbackMessage?: string
  /** 確認文字列の入力が一致しない場合の表示。 */
  confirmationMismatchMessage?: string
  /** 失敗・結果不明のメッセージを表示時に整形する。 */
  formatResultMessage?: (message: string) => string
  /** destructive：削除などの破壊的な操作。default：通常の確認（Primary） */
  variant?: "default" | "destructive"
  /** inline：Dialog の中で処理中を示す。external：実行を始めた時点で閉じる（一括の操作） */
  progress?: "inline" | "external"
  /** 入力による追加の確認。この文字列と一致するまで実行できない */
  confirmationText?: string
  confirmationLabel?: React.ReactNode
  /**
   * 対象と内容を表すキー（ID の一覧、操作の内容、条件から作る）。示しているものがすべて等しい場合だけ、等しくする（useShownContent）。
   * 省略すると、この部品のすべての表示を同じ対象として扱う（結果が不明になった後は、どの対象で開いても実行のボタンを示さない）
   */
  targetKey?: string
  /**
   * 操作と対象だけを表すキー（操作の種類、対象の ID、範囲から作る）。結果が不明になったことを、このキーで覚える。省略すると targetKey。
   * targetKey に示している値（名前、件数、影響）を含める場合は、必ず渡す。値、版、件数を含めない。別の対象と、同じ対象の別の操作では、
   * 必ず異なる値にする。製品が状態を確かめて解いたら、変える（確かめた回数を含める）
   */
  operationKey?: string
  changedNotice?: React.ReactNode
  /** 利用者が「変更後の内容を確かめました」を押した。確かめた時点の版を要求で送る場合に使う */
  onAcknowledge?: () => void
  /**
   * いまは実行できない理由（権限の不足、接続の切断など）。指定している間は、実行のボタンを Focusable Disabled にし、
   * この文を示して aria-describedby で関連付ける。実行の時点の権限の検証（バックエンド）の代わりにはならない
   */
  blockedReason?: React.ReactNode
  /**
   * blockedReason の種類（decideAccess の reason.kind）。一時的な種類（isTemporaryRestriction。接続、機能の停止、処理中、権限の確認中）は、
   * 開いている間に現れても操作を動かさないよう、見える行にせず、実行のボタンの説明と、押したときの Popover で示す。省略すると、見える文で示す。
   * 渡すと、「変更後の内容を確かめました」も、理由がなくなるまで待つ。内容を隠している間は、必ず渡す
   */
  blockedReasonKind?: RestrictionKind | null
  /**
   * 実行する。失敗した場合は { error }、結果が不明な場合は { unknown } を返す。
   * 例外は、FormSaveError の failed は失敗、それ以外は結果が不明として扱う。progress が external の場合、結果は使わない
   */
  onConfirm: (context: { targetKey: string | undefined }) => Promise<ConfirmResult> | ConfirmResult
  /**
   * 結果が不明になった。同じ操作と対象（operationKey）では、この部品を表示している間、開き直しても実行のボタンを示さない。
   * 製品が状態を確かめて解く場合は、operationKey（省略した場合は targetKey）を変える（確かめた回数などを含める）か、この部品を作り直す。
   * 製品が Dialog を閉じた後に結果が届いた場合は、呼ばない（この部品は、不明になったことを覚える）。要求の結果は、onConfirm の中でも記録する
   */
  onUnknown?: (targetKey: string | undefined) => void
} & Omit<React.ComponentProps<typeof AlertDialogContent>, "children" | "title">) {
  const operationKey = givenOperationKey ?? targetKey
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [unknown, setUnknown] = React.useState<string | null>(null)
  const [typed, setTyped] = React.useState("")
  // 開いてから対象が変わった回数と、そのうち利用者が確かめた回数。1 回でも変わったら、確かめた後も、閉じるまで知らせを残す
  const [changes, setChanges] = React.useState(0)
  const [acknowledged, setAcknowledged] = React.useState(0)
  const [openings, setOpenings] = React.useState(0)
  const running = React.useRef(false)
  const generation = React.useRef(0)
  // 結果が不明になった操作と対象（operationKey）。閉じて開き直しても、もう一度実行できる状態に戻さない
  const unknownByKey = React.useRef(new Map<string | undefined, string>())
  const inputRef = React.useRef<HTMLInputElement>(null)
  const unknownRef = React.useRef<HTMLDivElement>(null)
  const footerRef = React.useRef<HTMLDivElement>(null)
  const actionRef = React.useRef<HTMLButtonElement>(null)
  const acknowledgeRef = React.useRef<HTMLButtonElement>(null)
  // 実行の結果が不明になった：実行のボタンを取り除くため、知らせにフォーカスを移す
  const focusUnknown = React.useRef(false)
  const blockedId = React.useId()
  const blocked = blockedReason !== undefined && blockedReason !== null && blockedReason !== false
  const temporary = isTemporaryRestriction(blockedReasonKind)
  /** 変更後の内容を、まだ確かめられない（隠している場合がある） */
  const reviewWaits = blocked && !unknown && blockedReasonKind != null
  const { pressProps, pressReason } = useBlockedPress()

  // 開いたとき：その時点の対象を確認済みにし、入力と前回の結果を消す。開閉のたびに世代を進める
  const [wasOpen, setWasOpen] = React.useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setOpenings(openings + 1)
      setChanges(0)
      setAcknowledged(0)
      setTyped("")
      setError(null)
      setUnknown(unknownByKey.current.get(operationKey) ?? null)
      setPending(false)
    }
  }
  // 開閉の commit の時点で世代を進める（passive effect まで待つと、その間に届いた古い結果を受け付ける）
  React.useLayoutEffect(() => {
    generation.current++
    running.current = false
  }, [open])
  // 対象が変わったら、入力をやり直させる
  const [lastKey, setLastKey] = React.useState(targetKey)
  if (targetKey !== lastKey) {
    setLastKey(targetKey)
    if (open && !pending) setTyped("")
    if (open && wasOpen) setChanges(changes + 1)
  }
  // 開いている間に、別の操作と対象に変わった：前の操作の失敗を消し、その操作と対象の結果が不明かを示す。operationKey を渡していない場合は、値だけの変更と
  // 区別できないため、示しているものを消さない
  const [lastOperation, setLastOperation] = React.useState(operationKey)
  if (operationKey !== lastOperation) {
    setLastOperation(operationKey)
    if (open && wasOpen) setUnknown(unknownByKey.current.get(operationKey) ?? (givenOperationKey === undefined ? unknown : null))
    if (open && wasOpen && givenOperationKey !== undefined) setError(null)
  }
  const shownNow = React.useRef({ open, operationKey })
  React.useLayoutEffect(() => {
    shownNow.current = { open, operationKey }
  })
  const changed = changes !== acknowledged

  const matches = confirmationText === undefined || typed.trim().normalize("NFKC") === confirmationText.normalize("NFKC")

  const mismatch = confirmationText !== undefined && !matches && typed.length > 0

  React.useLayoutEffect(() => {
    if (!unknown || !focusUnknown.current) return
    focusUnknown.current = false
    unknownRef.current?.focus()
  }, [unknown])
  // 開いている間に「結果が不明」の知らせを取り除いた：知らせにあったフォーカスを、キャンセルに移す
  const lastUnknown = React.useRef({ unknown, openings })
  React.useLayoutEffect(() => {
    const last = lastUnknown.current
    lastUnknown.current = { unknown, openings }
    if (!last.unknown || unknown || last.openings !== openings || document.activeElement !== document.body) return
    footerRef.current?.querySelector<HTMLElement>("[data-confirm-control=cancel]")?.focus({ preventScroll: true })
  }, [unknown, openings])

  const run = async () => {
    if (running.current || !matches || changed || unknown || blocked) return
    const key = targetKey
    const operation = operationKey
    if (progress === "external") {
      // 一括の操作：閉じてから実行する。進捗と結果は製品が一覧の上に示す。
      // 閉じるまでの間の 2 回目の押下（ダブルクリック）で、二重に実行しない（開閉の commit で解く）
      running.current = true
      onOpenChange(false)
      void Promise.resolve()
        .then(() => onConfirm({ targetKey: key }))
        .catch(() => undefined)
      return
    }
    running.current = true
    const gen = generation.current
    setPending(true)
    setError(null)
    let result: ConfirmResult
    try {
      result = await onConfirm({ targetKey: key })
    } catch (e) {
      result =
        e instanceof FormSaveError && e.outcome === "failed"
          ? { error: e.message }
          : { unknown: e instanceof FormSaveError ? e.message : unknownFallbackMessage }
    }
    const unknownText = result && "unknown" in result ? formatResultMessage(result.unknown) : null
    // 結果が不明になったことは、閉じた後に届いても覚える（開き直して、同じ操作をもう一度実行させない）
    if (unknownText !== null) unknownByKey.current.set(operation, unknownText)
    // 閉じた後、開き直した後の古い結果は使わない。ただし、同じ操作を開き直していて、まだ実行していなければ、不明になったことを示す
    if (gen !== generation.current) {
      if (unknownText !== null && !running.current && shownNow.current.open && shownNow.current.operationKey === operation) {
        // 取り除くボタンと、無効にする入力欄のフォーカスを、知らせに移す
        focusUnknown.current = [actionRef.current, inputRef.current].some((e) => e !== null && e === document.activeElement)
        setUnknown(unknownText)
      }
      return
    }
    running.current = false
    setPending(false)
    if (result && ("error" in result || "unknown" in result)) {
      // 実行している間に別の操作と対象に変わっていたら、その表示に、前の操作の結果を示さない
      if (givenOperationKey === undefined || shownNow.current.operationKey === operation) {
        // 失敗しても、同じ操作の前の実行が不明のままなら、もう一度実行させない
        const known = unknownByKey.current.get(operation)
        if (known !== undefined) {
          focusUnknown.current = true
          setUnknown(known)
        } else if ("error" in result) setError(formatResultMessage(result.error))
      }
      if ("unknown" in result) onUnknown?.(key)
      return
    }
    onOpenChange(false)
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent
        data-slot="confirm-action-dialog"
        data-variant={variant}
        initialFocus={confirmationText !== undefined ? inputRef : undefined}
        {...props}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        {children}
        {changes > 0 && (
          <ChangedNotice
            changes={changes}
            changed={changed}
            waitingId={reviewWaits ? blockedId : undefined}
            notice={changedNotice}
            acknowledgeLabel={changedAcknowledgeLabel}
            acknowledgeRef={acknowledgeRef}
            onAcknowledge={() => {
              setAcknowledged(changes)
              onAcknowledge?.()
            }}
            {...pressProps}
          />
        )}
        {confirmationText !== undefined && (
          <Field>
            <FieldLabel>{confirmationLabel ?? `確認のため「${confirmationText}」と入力してください`}</FieldLabel>
            <Input
              ref={inputRef}
              value={typed}
              autoComplete="off"
              spellCheck={false}
              disabled={pending || Boolean(unknown)}
              onChange={(e) => setTyped(e.target.value)}
              // 入力欄での Enter で実行しない（実行はボタンだけで行う）
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault()
              }}
            />
            {mismatch && <FieldDescription>{confirmationMismatchMessage}</FieldDescription>}
          </Field>
        )}
        {error && (
          <Alert variant="destructive" role="alert" data-slot="confirm-action-error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {unknown && (
          <Alert ref={unknownRef} tabIndex={-1} variant="warning" role="alert" data-slot="confirm-action-unknown" className="outline-none">
            <AlertDescription>{unknown}</AlertDescription>
          </Alert>
        )}
        {blocked && !unknown && !temporary && (
          <Alert variant="warning" data-slot="confirm-action-blocked">
            <AlertDescription id={blockedId} data-blocked-reason="">{blockedReason}</AlertDescription>
          </Alert>
        )}
        {blocked && !unknown && temporary && (
          <BlockedReason kind={blockedReasonKind} id={blockedId} data-slot="confirm-action-blocked">
            {blockedReason}
          </BlockedReason>
        )}
        <AlertDialogFooter ref={footerRef} {...pressProps}>
          <AlertDialogCancel disabled={pending} data-confirm-control="cancel">{unknown ? closeLabel : cancelLabel}</AlertDialogCancel>
          {!unknown && (
            <AlertDialogAction
              ref={actionRef}
              variant={variant === "destructive" ? "destructive" : "default"}
              disabled={!matches || changed || blocked}
              focusableWhenDisabled={blocked || undefined}
              aria-describedby={blocked ? blockedId : undefined}
              loading={pending}
              data-confirm-control={error ? "retry" : "run"}
              onClick={() => void run()}
            >
              {error ? (retryLabel ?? confirmLabel) : confirmLabel}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
        <KeepFooter
          open={open}
          changes={changes}
          parts={JSON.stringify([changes, error, unknown, mismatch, blocked && !unknown && !temporary])}
          footer={footerRef}
        />
        {/*
          開いた直後の実行のボタン、現れた「変更後の内容を確かめました」、押そうとした位置に来たボタン（失敗と結果不明ではボタンの意味と幅が変わり、製品の内容が変わると
          位置が変わる）を、0.5 秒の間、押せないようにする。key：閉じる動きの間に開き直した場合も、数え直す
        */}
        <PressOrigin key={openings} records={["data-confirm-control"]} arriving={[actionRef, acknowledgeRef]} />
        {pressReason}
      </AlertDialogContent>
    </AlertDialog>
  )
}

type UndoHandle = {
  /** 取り消せる期限（ms、Date.now() の値） */
  expiresAt: number
  /** 実行したときのスコープ */
  scopeKey: string | undefined
  /** 取り消す。期限を過ぎた場合、すでに取り消した場合、スコープが変わった場合、失敗した場合は false */
  undo: () => Promise<boolean>
}

let undoInstanceSeq = 0

/**
 * 取り消せる操作。実行したら Toast で結果と「元に戻す」を示す。
 * - 1 回の実行ごとに別の通知と別の取り消しを持つ。通知の id は hook のインスタンスごとに分ける（複数のインスタンスで衝突しない）。
 * - 取り消しの対象は、実行の結果（perform の戻り値）で固定する。描画の時点の値を使わない。
 * - 取り消せる期限（windowMs）を過ぎたら、通知を閉じ、取り消しを受け付けない（ポインターを重ねて通知が残った場合も）。
 * - scopeKey（アカウント、ワークスペース）が変わったら、前のスコープの通知を閉じ、取り消しを受け付けない（別のスコープに操作しない）。
 * - アンマウントしたら、表示中の「元に戻す」の通知を閉じる。
 * - 実行の結果が不明（FormSaveError の unknown、それ以外の例外）の場合は、「元に戻す」を示さない。
 * - 取り消しの失敗は、期限の中ならもう一度取り消せる。取り消しの結果が不明の場合は、もう一度取り消せる状態に戻さない。
 * - Toast は消えるため、重要な復元の手段は画面にも残す（アーカイブ済みの一覧から戻すなど）。run が返す undo を使える。
 * 実際の取り消しの処理（バックエンド）は製品の責務である。
 */
function useUndoableAction({ windowMs = 10_000, scopeKey }: { windowMs?: number; scopeKey?: string } = {}) {
  const { toast, dismiss } = useToast()
  const [instance] = React.useState(() => ++undoInstanceSeq)
  const seq = React.useRef(0)
  const timers = React.useRef(new Set<number>())
  const scopeRef = React.useRef(scopeKey)
  const openIds = React.useRef(new Map<string, string | undefined>())
  const toastRef = React.useRef({ toast, dismiss })
  // 古い結果と古い Toast の「元に戻す」の照合は、scopeKey の文字列ではなく、スコープと世代で行う
  // （A → B → A の最初の A の Toast から、最後の A のデータを戻さない）
  const guard = useScopeGuard(scopeKey)
  const guardRef = React.useRef(guard)
  React.useLayoutEffect(() => {
    toastRef.current = { toast, dismiss }
    guardRef.current = guard
  })

  // スコープの変更の commit の時点で、前のスコープの「元に戻す」の通知を閉じる（passive effect まで待つと、
  // 新しいスコープの最初の描画の後に、前のスコープの通知が 1 回の描画の間残る）
  React.useLayoutEffect(() => {
    if (scopeRef.current === scopeKey) return
    scopeRef.current = scopeKey
    // 前のスコープの「元に戻す」の通知を閉じる
    for (const [id, scope] of openIds.current) if (scope !== scopeKey) toastRef.current.dismiss(id)
  }, [scopeKey])

  // アンマウント：タイマーを止め、表示中の「元に戻す」の通知を閉じる（押しても、この画面の取り消しは動かない）
  React.useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t)
      for (const id of openIds.current.keys()) toastRef.current.dismiss(id)
      openIds.current.clear()
    },
    []
  )

  const run = React.useCallback(
    async <T,>({
      perform,
      undo,
      title,
      description,
      undoLabel = "元に戻す",
      retryUndoLabel = "もう一度元に戻す",
      undoneTitle,
      failedTitle = "実行できませんでした",
      unknownTitle = "実行されたかを確かめられていません",
      undoFailedTitle = "元に戻せませんでした",
      undoUnknownTitle = "元に戻せたかを確かめられていません",
      expiredTitle = "元に戻せる時間を過ぎました",
      staleTitle = "表示している範囲（ワークスペースなど）が変わったため、元に戻せません",
      expiredDescription,
    }: {
      perform: () => Promise<T>
      /** 取り消す。対象は perform の戻り値で決める */
      undo: (result: T) => Promise<void>
      /** 実行の結果（「株式会社山田商事をアーカイブしました」） */
      title: string
      description?: string
      undoLabel?: string
      retryUndoLabel?: string
      undoneTitle: string
      failedTitle?: string
      unknownTitle?: string
      undoFailedTitle?: string
      undoUnknownTitle?: string
      expiredTitle?: string
      /** スコープが変わった後に「元に戻す」を押した場合の文 */
      staleTitle?: string
      /** 期限の後に戻す方法（「アーカイブ済みの一覧から戻せます」） */
      expiredDescription?: string
    }): Promise<
      | { ok: true; handle: UndoHandle }
      | { ok: false; outcome: "failed" | "unknown" }
      // stale：実行の間にスコープが変わった。performed は実行の結果（succeeded と unknown は、サーバーで処理された可能性がある）
      | { ok: false; outcome: "stale"; performed: "succeeded" | "failed" | "unknown" }
    > => {
      const scope = scopeRef.current
      const g = guardRef.current
      const snapshot = g.capture()
      let result: T
      try {
        result = await perform()
      } catch (e) {
        if (!g.isCurrent(snapshot)) return { ok: false, outcome: "stale", performed: e instanceof FormSaveError ? e.outcome : "unknown" }
        const outcome = e instanceof FormSaveError ? e.outcome : "unknown"
        toastRef.current.toast({
          variant: outcome === "failed" ? "destructive" : "warning",
          title: outcome === "failed" ? failedTitle : unknownTitle,
          description: e instanceof Error ? e.message : undefined,
        })
        return { ok: false, outcome }
      }
      // 実行の間にスコープが変わった場合は、新しいスコープに通知を出さない
      if (!g.isCurrent(snapshot)) return { ok: false, outcome: "stale", performed: "succeeded" }
      const baseId = `undo-${instance}-${++seq.current}`
      // 表示中の通知の id。取り消しに失敗して再試行の通知を出すたびに、新しい id にする
      // （閉じた通知と同じ id を使うと、閉じる途中の通知として扱われ、操作できない）
      let id = baseId
      let retries = 0
      const expiresAt = Date.now() + windowMs
      let state: "open" | "undoing" | "done" = "open"
      let timer = window.setTimeout(() => {
        timers.current.delete(timer)
        openIds.current.delete(id)
        toastRef.current.dismiss(id)
      }, windowMs)
      timers.current.add(timer)
      const doUndo = async () => {
        if (state !== "open") return false
        if (!g.isCurrent(snapshot)) {
          toastRef.current.dismiss(id)
          toastRef.current.toast({ variant: "warning", title: staleTitle, description: expiredDescription })
          return false
        }
        if (Date.now() > expiresAt) {
          toastRef.current.toast({ variant: "warning", title: expiredTitle, description: expiredDescription })
          return false
        }
        state = "undoing"
        window.clearTimeout(timer)
        timers.current.delete(timer)
        openIds.current.delete(id)
        toastRef.current.dismiss(id)
        try {
          await undo(result)
          state = "done"
          if (g.isCurrent(snapshot)) toastRef.current.toast({ variant: "success", title: undoneTitle })
          return true
        } catch (e) {
          const outcome = e instanceof FormSaveError ? e.outcome : "unknown"
          // 確定した失敗は、期限の中ならもう一度取り消せる。結果が不明なら、取り消せる状態に戻さない
          const retryable = outcome === "failed" && Date.now() <= expiresAt
          state = retryable ? "open" : "done"
          const remaining = expiresAt - Date.now()
          if (retryable) id = `${baseId}-retry-${++retries}`
          toastRef.current.toast({
            variant: outcome === "failed" ? "destructive" : "warning",
            title: outcome === "failed" ? undoFailedTitle : undoUnknownTitle,
            description: e instanceof Error ? e.message : undefined,
            // 確定した失敗は、期限の中ならこの通知から取り消し直せる（期限で通知を閉じる）
            ...(retryable && { id, timeout: remaining, action: { label: retryUndoLabel, onClick: () => void doUndo() } }),
          })
          if (retryable) {
            openIds.current.set(id, scope)
            timer = window.setTimeout(() => {
              timers.current.delete(timer)
              openIds.current.delete(id)
              toastRef.current.dismiss(id)
            }, remaining)
            timers.current.add(timer)
          }
          return false
        }
      }
      openIds.current.set(id, scope)
      toastRef.current.toast({ id, variant: "success", title, description, timeout: windowMs, action: { label: undoLabel, onClick: () => void doUndo() } })
      return { ok: true, handle: { expiresAt, scopeKey: scope, undo: doUndo } }
    },
    [instance, windowMs]
  )

  return { run }
}

export { ChangedNotice, ConfirmActionDialog, KeepFooter, useShownContent, useUndoableAction }
export type { UndoHandle }
