"use client"

import { translatePageText, usePageLocale, usePageText, type PageLocale } from "../authentication/page-locale"

import * as React from "react"
import { Check, Minus } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useToast } from "@/components/ui/toast"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"
import { PasswordInput } from "@/patterns/password-input"
import { restrictionText, type Restriction } from "@/patterns/access"
import { useScopeGuard, type ScopeSnapshot } from "@/patterns/scope-guard"
import { TableScrollArea } from "@/patterns/table-scroll-area"

// Flow Design Pages / Administration の共通の部品（Member Management と Role Management が使う）。
// 定義と判断基準：docs/web/pages/administration.md
//
// - ロールと権限の定義（業務の領域、操作、権限の名前、前提の権限、継承）は製品のデータであり、Page は固定しない。
// - 権限の Matrix と UI での非表示は、認可の基盤ではない。自分の権限の昇格、最後の所有者の喪失、ほかの組織の対象への操作は、
//   製品のバックエンドが拒否する（Page は拒否の応答を示すだけである）。
// - 変更の要求の冪等性（要求の ID）と結果の照会は、製品の責務である。Page は、結果が不明の場合に製品が返す check を呼ぶ。

// ---------------------------------------------------------------- 型（製品が渡すデータ）

/** 権限の定義。action は、Matrix の列（操作の種類）。requires は、この権限の前提となる権限 */
export type PermissionDefinition<P extends string = string> = { id: P; action: string; label: string; requires: readonly P[] }
/** 業務の領域。存在する権限だけを持つ（存在しない組み合わせの選択肢は出さない） */
export type PermissionArea<P extends string = string> = { id: string; label: string; permissions: readonly PermissionDefinition<P>[] }
/** 権限の一覧（業務の領域 × 操作）と、列に示す操作の名前 */
export type PermissionCatalog<P extends string = string> = { areas: readonly PermissionArea<P>[]; actions: readonly { id: string; label: string }[] }
/**
 * 権限の付与の由来。継承は、継承元の名前を持つ。継承の計算は製品が行う（Page は受け取った値を示すだけ）。
 * 由来を渡さない権限は、明示的な付与として扱う
 */
export type PermissionGrantSource = { source: "explicit" } | { source: "inherited"; from: string }

/** Keep the shared Japanese restriction contract while naming each blocked state in English Pages. */
export function administrationRestrictionText<P extends string, F extends string>(
  reason: Restriction<P, F>,
  locale: PageLocale,
  labels: { permission?: (permission: P) => string; feature?: (feature: F) => string; prerequisite?: (id: string) => string } = {},
): string {
  if (locale === "ja") return restrictionText(reason, labels)
  const name = (value: string) => translatePageText(locale, value)
  switch (reason.kind) {
    case "unresolved":
      return {
        loading: "Checking permissions",
        error: "Could not check permissions. This action is unavailable until the check succeeds",
        refreshing: "Checking current permissions",
        stale: "Could not check current permissions. This action is unavailable until the check succeeds",
      }[reason.status]
    case "entitlement":
      if (reason.missing.length > 0) return "This action is unavailable"
      return `${name(labels.feature?.(reason.feature) ?? "This feature")} is unavailable on the current plan`
    case "authorization": {
      const permissions = reason.missing.map((permission) => name(labels.permission?.(permission) ?? permission))
      return `This action requires the following permission${permissions.length === 1 ? "" : "s"}: ${permissions.join(", ")}`
    }
    case "prerequisite":
      return `Complete ${name(labels.prerequisite?.(reason.prerequisite) ?? "the required setup")} to use this action`
    case "service":
      return "This feature is temporarily unavailable because of a service issue"
    case "connectivity":
      return reason.status === "unconfirmed"
        ? "Checking the connection. This action is unavailable until the check succeeds"
        : "This action is unavailable offline. It will be available when the connection returns"
    case "pending":
      return "Wait for the current operation to finish"
  }
}

/**
 * 変更の要求の結果（製品が、模擬の API や本番の API の結果から作る）。
 * - succeeded：処理された
 * - rejected：処理されていない（確定した失敗）。reason が reauthentication の場合は、再認証の後に同じ内容で送り直せる
 * - unknown：処理されたかわからない（応答が届かない、中止、503 など）。自動で送り直さない。check で照会する
 */
export type AdminResult<T = unknown> =
  | { outcome: "succeeded"; value: T }
  | AdminRejection
  | { outcome: "unknown"; check: () => Promise<AdminCheckResult<T>> }
export type AdminRejection = {
  outcome: "rejected"
  reason: "invalid" | "forbidden" | "conflict" | "not-found" | "precondition" | "reauthentication" | "failed"
  message: string
  /** 製品の理由の識別子（文言を変えずに判断する場合に使う） */
  code?: string
  fieldErrors?: Record<string, string>
}
/** 結果が不明の要求の照会の結果。not-found は、サーバーが受け付けていない（同じ内容を、もう一度送れる） */
export type AdminCheckResult<T = unknown> = { state: "applied"; value: T | null } | { state: "rejected"; message: string } | { state: "not-found" }

/** 再認証（重要な操作の前に、パスワードをもう一度確かめる）。製品の認証の基盤が行う */
export type ReauthenticateHandler = (password: string) => Promise<{ ok: true } | { ok: false; message: string }>

// ---------------------------------------------------------------- 権限の計算

/** 権限の集合のうち、前提の権限を満たさないもの（権限と、足りない前提） */
export function missingRequirements<P extends string>(catalog: PermissionCatalog<P>, granted: readonly P[]): { permission: P; missing: P[] }[] {
  const set = new Set(granted)
  const all = catalog.areas.flatMap((a) => a.permissions)
  return all
    .filter((p) => set.has(p.id))
    .map((p) => ({ permission: p.id, missing: p.requires.filter((r) => !set.has(r)) }))
    .filter((x) => x.missing.length > 0)
}

/** 前提の不足を、足りない権限ごとにまとめた文（「「顧客を閲覧」も選んでください（顧客を登録、顧客を編集に必要です）」） */
export function requirementMessages<P extends string>(catalog: PermissionCatalog<P>, granted: readonly P[]): string[] {
  const label = permissionLabelOf(catalog)
  const byMissing = new Map<P, P[]>()
  for (const m of missingRequirements(catalog, granted)) for (const r of m.missing) byMissing.set(r, [...(byMissing.get(r) ?? []), m.permission])
  return [...byMissing].map(([missing, dependents]) => `「${label(missing)}」も選んでください（${dependents.map(label).join("、")}に必要です）`)
}

/** 権限の名前（定義にない ID は、そのまま返す） */
export function permissionLabelOf<P extends string>(catalog: PermissionCatalog<P>): (p: P) => string {
  const map = new Map(catalog.areas.flatMap((a) => a.permissions.map((p) => [p.id, p.label] as const)))
  return (p) => map.get(p) ?? p
}

/** 定義の順に並べた権限（保存の値と、増減の表示の順をそろえる） */
export function orderPermissions<P extends string>(catalog: PermissionCatalog<P>, permissions: readonly P[]): P[] {
  const set = new Set(permissions)
  return catalog.areas.flatMap((a) => a.permissions.map((p) => p.id)).filter((p) => set.has(p))
}

// ---------------------------------------------------------------- 権限の Matrix

/**
 * 業務の領域 × 操作の Matrix。ロールの名前だけでなく、実際にできる操作を示す。
 * - 広い画面は表（行が業務の領域、列が操作）。存在しない組み合わせのセルには、選択肢を置かない。
 * - 狭い画面（md 未満）は、業務の領域ごとの縦の一覧（列の見出しとの対応を、各項目の名前で保つ）。
 * - edit：チェックボックスで変更する。継承した権限は、ここでは外せない（継承元で変更する）。
 * - 記号（✓、—）は aria-hidden にし、「できる」「できない」の文を読み上げる。
 */
export function PermissionMatrix<P extends string>({
  catalog,
  granted,
  sources,
  mode = "view",
  onChange,
  disabled = false,
  caption,
  idPrefix,
  layout = "auto",
  describedBy,
  className,
  "data-testid": testId,
}: {
  catalog: PermissionCatalog<P>
  granted: readonly P[]
  sources?: Partial<Record<P, PermissionGrantSource>>
  mode?: "view" | "edit"
  onChange?: (next: P[]) => void
  disabled?: boolean
  /** 表の名前（支援技術に伝える） */
  caption: string
  /** 入力の id の接頭辞（同じ画面に複数の Matrix を置く場合も重ならないようにする） */
  idPrefix: string
  layout?: "auto" | "matrix" | "stacked"
  /** 入力の全体の説明やエラーの id（チェックボックスの aria-describedby に加える） */
  describedBy?: string
  className?: string
  "data-testid"?: string
}) {
  const t = usePageText()
  const locale = usePageLocale()
  const mobile = useIsMobile()
  const stacked = layout === "stacked" || (layout === "auto" && mobile)
  const set = new Set(granted)
  const label = permissionLabelOf(catalog)
  // 列：定義に名前のある操作のうち、使われているもの。名前のない操作も、権限を落とさずに列にする（ID を名前にする）
  const named = catalog.actions.filter((a) => catalog.areas.some((area) => area.permissions.some((p) => p.action === a.id)))
  const unnamed = [...new Set(catalog.areas.flatMap((area) => area.permissions.map((p) => p.action)))].filter((id) => !catalog.actions.some((a) => a.id === id)).map((id) => ({ id, label: id }))
  const usedActions = [...named, ...unnamed]
  const toggle = (p: P, on: boolean) => {
    if (!onChange) return
    const next = on ? [...granted, p] : granted.filter((x) => x !== p)
    onChange(orderPermissions(catalog, next))
  }
  const requirementId = (p: P) => `${idPrefix}-requires-${p.replaceAll(".", "-")}`
  const sourceOf = (p: P): PermissionGrantSource => sources?.[p] ?? { source: "explicit" }
  const inheritedText = (p: P) => {
    const s = sourceOf(p)
    return s.source === "inherited" ? locale === "en" ? `Inherited from ${s.from}` : `${s.from}から継承` : null
  }

  const control = (p: PermissionDefinition<P>, withLabel: boolean, note?: React.ReactNode) => {
    const on = set.has(p.id)
    const inherited = on && sourceOf(p.id).source === "inherited"
    const inheritText = inherited ? inheritedText(p.id) : null
    if (mode === "edit") {
      const id = `${idPrefix}-${p.id.replaceAll(".", "-")}`
      const described = [p.requires.length > 0 ? requirementId(p.id) : null, describedBy].filter(Boolean).join(" ") || undefined
      return (
        <div className="flex min-h-10 items-start gap-3" data-permission={p.id} data-granted={on} data-source={inherited ? "inherited" : "explicit"}>
          <Checkbox
            id={id}
            checked={on}
            // 継承した権限は、このロールでは外せない（継承元で変更する）。理由は、隣に文で示す
            disabled={disabled || inherited}
            onCheckedChange={(checked) => toggle(p.id, checked === true)}
            aria-label={t(withLabel ? undefined : p.label)}
            aria-describedby={described}
            className="mt-0.5"
            data-testid={`${idPrefix}-check-${p.id}`}
          />
          {t((withLabel || inheritText) && (
            <div className="flex min-w-0 flex-col gap-0.5">
              {t(withLabel && (
                <label htmlFor={id} className="text-ui [word-break:auto-phrase]">
                  {t(p.label)}
                </label>
              ))}
              {t(inheritText && <span className="text-caption text-muted-foreground">{t(inheritText)}</span>)}
              {t(note)}
            </div>
          ))}
        </div>
      )
    }
    return (
      <div className="flex min-h-6 items-start gap-2" data-permission={p.id} data-granted={on} data-source={on ? (inherited ? "inherited" : "explicit") : undefined}>
        {t(on ? <Check aria-hidden="true" className="mt-0.5 size-5 shrink-0" /> : <Minus aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />)}
        <span className={cn("flex min-w-0 flex-col gap-0.5", !withLabel && "sr-only")}>
          <span className={cn("text-ui [word-break:auto-phrase]", !on && "text-muted-foreground")}>
            {t(withLabel ? p.label : "")}
            <span className="sr-only">{locale === "en" ? `${withLabel ? ": " : ""}${on ? "Allowed" : "Not allowed"}` : `${withLabel ? "：" : ""}${on ? "できる" : "できない"}`}</span>
          </span>
          {t(inheritText && withLabel && <span className="text-caption text-muted-foreground">{t(inheritText)}</span>)}
        </span>
        {t(inheritText && !withLabel && <span className="text-caption text-muted-foreground">{t(inheritText)}</span>)}
      </div>
    )
  }

  // 前提の権限の説明（編集のときだけ。変更しない表示では、保存済みの組み合わせは常に前提を満たす）。
  // 各チェックボックスの aria-describedby が参照する。広い画面では、閉じた details にまとめる（表の下に長い説明を常に置かない）
  const withRequirements = catalog.areas.flatMap((a) => a.permissions.filter((p) => p.requires.length > 0))
  const requirementItems = withRequirements.map((p) => (
    <li key={p.id} id={requirementId(p.id)} className="[word-break:auto-phrase]">
      {locale === "en" ? `${t(p.label)} requires ${p.requires.map((required) => t(label(required))).join(", ")}` : `「${p.label}」には「${p.requires.map(label).join("」「")}」が必要です`}</li>
  ))
  const requirementList =
    mode === "edit" && withRequirements.length > 0 ? (
      <details className="text-ui" data-testid={testId ? `${testId}-requirements` : undefined}>
        <summary className="min-h-10 cursor-pointer content-center rounded-md text-muted-foreground outline-none focus-visible:focus-ring">{locale === "en" ? `Required permissions (${withRequirements.length.toLocaleString("en-US")})` : `前提となる権限（${withRequirements.length}）`}</summary>
        <ul className="mt-2 flex flex-col gap-1 text-caption text-muted-foreground">{t(requirementItems)}</ul>
      </details>
    ) : null

  if (stacked) {
    return (
      <div className={cn("flex min-w-0 flex-col gap-6", className)} data-testid={testId} data-layout="stacked" role="group" aria-label={t(caption)}>
        {t(catalog.areas.map((area) => (
          <div key={area.id} role="group" aria-labelledby={`${idPrefix}-area-${area.id}`} data-area={area.id} className="flex flex-col gap-2">
            <h4 id={`${idPrefix}-area-${area.id}`} className="text-ui font-medium">
              {t(area.label)}
            </h4>
            <ul className="flex flex-col gap-3">
              {t(area.permissions.map((p) => (
                <li key={p.id}>
                  {t(control(
                    p,
                    true,
                    // 前提は、項目の名前のすぐ下に置く（次の項目と離す）。読み上げは aria-describedby の文で行う
                    mode === "edit" && p.requires.length > 0 ? (
                      <span className="text-caption text-muted-foreground [word-break:auto-phrase]" aria-hidden="true">{locale === "en" ? `Requires: ${p.requires.map((required) => t(label(required))).join(", ")}` : `前提：${p.requires.map(label).join("、")}`}
                      </span>
                    ) : undefined
                  ))}
                </li>
              )))}
            </ul>
          </div>
        )))}
        {/* 前提の説明は、チェックボックスの aria-describedby で参照する（狭い画面では、各項目の下に同じ文を示している） */}
        {t(mode === "edit" && <ul className="sr-only">{t(requirementItems)}</ul>)}
      </div>
    )
  }

  return (
    <div className={cn("flex min-w-0 flex-col gap-3", className)} data-testid={testId} data-layout="matrix">
      <TableScrollArea>
        <Table density="compact">
          <TableCaption className="sr-only">{t(caption)}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="min-w-24">{t("業務の領域")}</TableHead>
              {t(usedActions.map((a) => (
                <TableHead key={a.id} scope="col" className="min-w-28">
                  {t(a.label)}
                </TableHead>
              )))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {t(catalog.areas.map((area) => (
              <TableRow key={area.id} data-area={area.id}>
                <TableHead scope="row" className="align-top text-ui font-medium text-foreground">
                  {t(area.label)}
                </TableHead>
                {t(usedActions.map((a) => {
                  const cell = area.permissions.filter((p) => p.action === a.id)
                  return (
                    <TableCell key={a.id} className="align-top" data-action={a.id}>
                      {t(cell.length === 0 ? (
                        <span className="sr-only">{t("この操作はありません")}</span>
                      ) : (
                        // 実際の権限の名前を、すべてのセルに示す（列の名前だけでは、何ができるかわからない）
                        <div className="flex flex-col gap-1">{t(cell.map((p) => <React.Fragment key={p.id}>{t(control(p, true))}</React.Fragment>))}</div>
                      ))}
                    </TableCell>
                  )
                }))}
              </TableRow>
            )))}
          </TableBody>
        </Table>
      </TableScrollArea>
      {t(requirementList)}
    </div>
  )
}

/** 権限の増減（できるようになる操作、できなくなる操作）。確認の Dialog と、変更の要約に使う */
export function PermissionChanges<P extends string>({
  catalog,
  added,
  removed,
  emptyText = "できる操作は変わりません",
  className,
  "data-testid": testId,
}: {
  catalog: PermissionCatalog<P>
  added: readonly P[]
  removed: readonly P[]
  emptyText?: string
  className?: string
  "data-testid"?: string
}) {
  const t = usePageText()
  const label = permissionLabelOf(catalog)
  if (added.length === 0 && removed.length === 0) {
    return (
      <p className={cn("text-ui text-muted-foreground", className)} data-testid={testId}>
        {t(emptyText)}
      </p>
    )
  }
  return (
    <div className={cn("flex flex-col gap-4 text-ui", className)} data-testid={testId}>
      {t(added.length > 0 && (
        <div>
          <p className="font-medium">{t("できるようになる操作")}</p>
          <ul className="mt-1 list-disc ps-5" data-testid={testId ? `${testId}-added` : undefined}>
            {t(orderPermissions(catalog, added).map((p) => (
              <li key={p}>{t(label(p))}</li>
            )))}
          </ul>
        </div>
      ))}
      {t(removed.length > 0 && (
        <div>
          <p className="font-medium">{t("できなくなる操作")}</p>
          <ul className="mt-1 list-disc ps-5" data-testid={testId ? `${testId}-removed` : undefined}>
            {t(orderPermissions(catalog, removed).map((p) => (
              <li key={p}>{t(label(p))}</li>
            )))}
          </ul>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- 再認証

/**
 * 重要な操作（所有者のロールの付与と解除など）の前に、パスワードをもう一度確かめる。
 * 確かめた後の操作のやり直しは、呼び出す側が onConfirmed で行う（同じ内容を送り直す）。
 * 再認証はセッションを変えない（入力中の内容を捨てない）。実際の認証は製品の基盤が行う。
 */
export function ReauthenticateDialog({
  open,
  onOpenChange,
  onReauthenticate,
  onConfirmed,
  action,
  hint,
  idPrefix,
  finalFocus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onReauthenticate: ReauthenticateHandler
  /** 確かめた後に続ける */
  onConfirmed: () => void
  /** 続ける操作の名前（「ロールの変更」） */
  action: string
  /** 補足（検証用の環境で、模擬のパスワードを示す場合など） */
  hint?: React.ReactNode
  idPrefix: string
  /** 元の確認ダイアログが閉じている場合に戻す、残っている操作。 */
  finalFocus?: React.ComponentProps<typeof DialogContent>["finalFocus"]
}) {
  const t = usePageText()
  const locale = usePageLocale()
  const [password, setPassword] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [pending, setPending] = React.useState(false)
  const generation = React.useRef(0)
  // アンマウントの後に届いた結果で、続きの操作を始めない
  React.useEffect(() => () => void generation.current++, [])
  React.useEffect(() => {
    if (open) return
    generation.current++
    setPassword("")
    setError(null)
    setPending(false)
  }, [open])
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (pending) return
    if (!password) {
      setError(t("パスワードを入力してください"))
      return
    }
    const g = ++generation.current
    setPending(true)
    setError(null)
    try {
      const r = await onReauthenticate(password)
      if (g !== generation.current) return
      if (r.ok) {
        onOpenChange(false)
        onConfirmed()
      } else setError(r.message)
    } catch {
      if (g !== generation.current) return
      setError(t("確かめられませんでした。時間をおいて、もう一度お試しください。"))
    } finally {
      if (g === generation.current) setPending(false)
    }
  }
  const inputId = `${idPrefix}-reauth-password`
  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent size="sm" finalFocus={finalFocus} data-testid={`${idPrefix}-reauth`}>
        <form noValidate onSubmit={(e) => void submit(e)} className="contents">
          <DialogHeader>
            <DialogTitle>{t("パスワードをもう一度入力してください")}</DialogTitle>
            <DialogDescription>{locale === "en" ? `${t(action)} is an important action. Confirm your identity to continue.` : `${action}は重要な操作のため、本人であることを確かめます。`}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field invalid={!!error}>
              <FieldLabel htmlFor={inputId}>{t("パスワード")}</FieldLabel>
              <PasswordInput toggleLabel={t("パスワードを表示")} id={inputId} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" data-testid={`${idPrefix}-reauth-input`} />
              {t(error ? <FieldError data-testid={`${idPrefix}-reauth-error`}>{t(error)}</FieldError> : hint ? <FieldDescription>{t(hint)}</FieldDescription> : null)}
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>{t("キャンセル")}</Button>
            <Button type="submit" loading={pending} data-testid={`${idPrefix}-reauth-submit`}>{t("確かめて続ける")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------- 操作の結果と、結果が不明の要求

type Unknown = { label: string; snapshot: ScopeSnapshot; target: string | null; targetLabel: string | null; check: () => Promise<AdminCheckResult<unknown>>; onApplied?: () => void }
type Notice = { tone: "status" | "alert"; text: string; snapshot: ScopeSnapshot; target: string | null; fromCheck: boolean; seq: number }
/** 照会の手段がない結果不明（製品の実装が例外を投げた） */
const noCheck = new Error("照会の手段がありません")

/**
 * 変更の操作の実行と結果（Member Management と Role Management が使う）。
 * - 開始したときのスコープ（利用者、組織）の結果だけを反映する（useScopeGuard。A → B → A の最初の A の結果を反映しない）。
 * - 成功は Toast で知らせる。スコープが変わったら、前のスコープで出した Toast を閉じる（古い Toast を残さない）。
 * - 結果が不明の要求は、照会するまで次の変更を止める（blocked）。自動で送り直さない。照会は製品の check で行う。
 */
export function useAdminOperations(scopeKey: string) {
  const t = usePageText()
  const locale = usePageLocale()
  const guard = useScopeGuard(scopeKey)
  const { toast, dismiss } = useToast()
  const [unknownState, setUnknown] = React.useState<Unknown | null>(null)
  const [noticeState, setNotice] = React.useState<Notice | null>(null)
  const [busyState, setBusy] = React.useState<{ key: string; snapshot: ScopeSnapshot } | null>(null)
  const [checking, setChecking] = React.useState(false)
  // 照会で解いた回数（確認の Dialog の targetKey に含め、解いた後に実行のボタンを示し直す）
  const [resolved, setResolved] = React.useState(0)
  const toasts = React.useRef<string[]>([])
  const mounted = React.useRef(false)
  React.useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // スコープが変わったら、前のスコープで出した Toast を閉じる（commit の時点）
  React.useLayoutEffect(() => {
    return () => {
      for (const id of toasts.current) dismiss(id)
      toasts.current = []
    }
  }, [scopeKey, dismiss])

  // 描画の中で、現在のスコープの世代の状態だけを使う（前のスコープの結果を表示しない）
  const unknownRaw = unknownState && guard.isCurrent(unknownState.snapshot) ? unknownState : null
  // 知らせの文の操作の名前には、対象の名前を含める（「高橋 健の利用の停止」）。どの対象の結果かを、別の対象の画面でもわかるようにする
  const unknown = unknownRaw ? { ...unknownRaw, label: unknownRaw.targetLabel ?? unknownRaw.label } : null
  const notice = noticeState && guard.isCurrent(noticeState.snapshot) ? noticeState : null
  const busy = busyState && guard.isCurrent(busyState.snapshot) ? busyState.key : null

  /** 結果の文。target は操作の対象（簡易の詳細など、対象の画面にだけ示す場合に使う） */
  const noticeSeq = React.useRef(0)
  const announce = (tone: Notice["tone"], text: string, target: string | null = null, fromCheck = false) =>
    setNotice({ tone, text, snapshot: guard.capture(), target, fromCheck, seq: ++noticeSeq.current })
  /** 成功の Toast。スコープが変わったら閉じる（この hook を通さずに Toast を出さない） */
  const notify = (text: string) => {
    if (!mounted.current) return
    const id = toast({ variant: "success", title: t(text) })
    if (id) toasts.current.push(id)
  }
  const succeeded = (text: string) => {
    setNotice(null)
    notify(text)
  }

  /**
   * 操作を実行する。結果を返す（スコープが変わった場合と、同じキーのより新しい操作がある場合は null）。
   * 成功は success の文で知らせる。確定した失敗は、呼び出す側が表示の場所を決める（Dialog の中、一覧の上）。
   * 結果が不明の場合は、照会するまで次の変更を止める
   */
  const run = async <T,>(
    key: string,
    label: string,
    exec: () => Promise<AdminResult<T>>,
    /**
     * target：操作の対象の ID（拒否の文を、その対象の画面にだけ示すため）。
     * targetLabel：対象を含む操作の名前（「田中 美咲の利用の停止」「田中 美咲を組織から除外する操作」）。結果不明の知らせと照会の結果の文に使い、
     * 別の対象の画面でも、どの対象の結果かがわかるようにする
     */
    handlers: { success: (value: T) => string; onSucceeded?: (value: T) => void; onApplied?: () => void; target?: string; targetLabel?: string } = { success: () => `${label}が完了しました` },
    /** 操作を始めた画面のスコープ（Dialog を開いたときの capture）。現在のスコープと異なれば始めない */
    from?: ScopeSnapshot
  ): Promise<AdminResult<T> | null> => {
    // アンマウントの後（古い画面、Dialog、再認証の後の続き）と、古い描画の関数（A → B → A の最初の A）からは、処理を始めない
    if (!mounted.current) return null
    const ticket = from ? guard.beginIfCurrent(from, key) : guard.begin(key)
    if (!ticket || !guard.isSameScope(ticket)) return null
    setBusy({ key, snapshot: guard.capture() })
    try {
      let result: AdminResult<T>
      try {
        result = await exec()
      } catch {
        // 製品の実装が例外を投げた（AdminResult の契約の外）。処理されたかわからないため、結果が不明として扱い、ほかの変更を止める。
        // 照会の手段がないため、「状態を確認」は確認できなかったと示す（送り直させない。製品は AdminResult を返す必要がある）
        result = { outcome: "unknown", check: () => Promise.reject(noCheck) }
      }
      if (!guard.isLatest(ticket)) return null
      if (result.outcome === "succeeded") {
        succeeded(handlers.success(result.value))
        handlers.onSucceeded?.(result.value)
      } else if (result.outcome === "unknown") {
        setNotice(null)
        setUnknown({ label, snapshot: guard.capture(), target: handlers.target ?? null, targetLabel: handlers.targetLabel ?? null, check: result.check as Unknown["check"], onApplied: handlers.onApplied })
      }
      return result
    } finally {
      if (guard.isLatest(ticket)) setBusy(null)
      guard.release(ticket)
    }
  }

  /** 結果が不明の要求を照会する（現在の認可で）。確定するまで、次の変更を止めたままにする */
  const check = async () => {
    const target = unknown
    if (!target || checking) return
    const ticket = guard.beginIfCurrent(target.snapshot, "check")
    if (!ticket) return
    setChecking(true)
    try {
      const r = await target.check()
      if (!guard.isLatest(ticket)) return
      setUnknown(null)
      setResolved((n) => n + 1)
      if (r.state === "applied") {
        announce("status", locale === "en" ? `The ${target.label} was completed.` : `${target.label}は完了していました。`, target.target, true)
        target.onApplied?.()
      } else if (r.state === "rejected") announce("alert", locale === "en" ? `The ${target.label} was not completed. ${t(r.message)}` : `${target.label}は行われていませんでした。${r.message}`, target.target, true)
      else announce("status", locale === "en" ? `The ${target.label} was not completed. You can try again.` : `${target.label}は行われていませんでした。もう一度実行できます。`, target.target, true)
    } catch (error) {
      if (!guard.isLatest(ticket)) return
      announce(
        "alert",
        locale === "en"
          ? error === noCheck
            ? `The status of the ${target.label} cannot be checked. Reload the page and review the latest information.`
            : `Could not check the status of the ${target.label}. Try again later.`
          : error === noCheck ? `${target.label}は、状態を照会できません。ページを読み込み直して、最新の内容で確かめてください。` : `${target.label}の状態を確認できませんでした。時間をおいて、もう一度確認してください。`,
        target.target,
        true
      )
    } finally {
      if (guard.isLatest(ticket)) setChecking(false)
      guard.release(ticket)
    }
  }

  return {
    run,
    check,
    checking,
    resolved,
    unknown: unknown ? { label: unknown.label, target: unknown.target } : null,
    busy,
    /** 結果が不明の要求がある間は、次の変更を始めない（理由の文） */
    blockedReason: unknown ? locale === "en" ? `Check the status of the ${unknown.label} before making another change` : `${unknown.label}の状態を確認するまで、ほかの変更はできません` : null,
    /** seq：文を出した順の番号（画面を開いた後に出た文かを判断するため） */
    notice: notice ? { tone: notice.tone, text: notice.text, target: notice.target, fromCheck: notice.fromCheck, seq: notice.seq } : null,
    announce,
    notify,
    /** 現在のスコープと世代（Dialog や確認の状態に持たせ、描画の中で isCurrent で照合する。A → B → A で前の状態を戻さない） */
    capture: guard.capture,
    isCurrent: guard.isCurrent,
  }
}

export type AdminOperations = ReturnType<typeof useAdminOperations>

/**
 * 結果が不明の要求の知らせと、照会の操作。確定した失敗（destructive）ではなく、確かめる操作のある注意（warning）として示す。
 * 照会の後の結果の文は、常に置いた Live Region（status と alert）で伝える
 */
export function OperationStatus({ operations, idPrefix, className }: { operations: AdminOperations; idPrefix: string; className?: string }) {
  const t = usePageText()
  const locale = usePageLocale()
  const { unknown, notice, checking, check } = operations
  const status = notice?.tone === "status" ? notice.text : ""
  const alert = notice?.tone === "alert" ? notice.text : ""
  // 外側の要素は配置に加わらない（contents）。Live Region は常に置き、空の間は画面の外に置く（配置の間隔を作らない）
  return (
    <div className={cn("contents", className)}>
      {t(unknown && (
        <Alert variant="warning" role="alert" data-testid={`${idPrefix}-unknown`}>
          <AlertTitle className="[word-break:auto-phrase]">{locale === "en" ? `Cannot confirm whether the ${t(unknown.label)} was completed` : `${unknown.label}が完了したかを確認できていません`}</AlertTitle>
          <AlertDescription className="[word-break:auto-phrase]">{t("応答を受け取れませんでした。処理されている場合があります。「状態を確認」で確かめてください。")}</AlertDescription>
          <AlertAction>
            <Button size="sm" variant="secondary" onClick={() => void check()} loading={checking} data-testid={`${idPrefix}-check`}>{t("状態を確認")}</Button>
          </AlertAction>
        </Alert>
      ))}
      <p role="status" className={status ? "text-ui" : "sr-only"} data-testid={`${idPrefix}-notice`}>
        {t(status)}
      </p>
      <p role="alert" className={alert ? "text-ui text-destructive" : "sr-only"} data-testid={`${idPrefix}-alert`}>
        {t(alert)}
      </p>
    </div>
  )
}
