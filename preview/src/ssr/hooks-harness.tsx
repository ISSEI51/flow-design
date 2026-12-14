// 共通の hook の検品用の画面（preview/tests/patterns-integration-hooks.spec.ts）。画面には置かない。
// preview/ssr.html の client のスクリプトを、このファイルに置き換えて開く。StrictMode で描画する（?strict=0 では StrictMode なし。
// production の build と同じく、effect を 1 回だけ実行する）。
// 確かめること（Patterns Integration Review の 6.3）：
// - commit されない描画（suspend して保留した transition）が、表示中のスコープの操作と状態に影響しないこと
// - 古い描画の関数（A → B → A の最初の A を含む）から、新しいスコープの操作を始めないこと
// - 新しいスコープの最初の commit で、前のスコープの値と状態を表示しないこと
// - commit から passive effect までの間に届いた古い結果を反映しないこと
// 要求は Deferred で保留し、window.__h の関数で解放する。hook の値は useEffect で記録する（commit された描画の値だけ）。
// honorAbort を付けた要求は、AbortSignal に従う（fetch に signal を渡した場合と同じく、中止されると AbortError で失敗する）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Activity, StrictMode, Suspense, startTransition, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { useBulkAction, useBulkSelection } from "@/patterns/bulk-selection"
import { useNotificationFeed } from "@/patterns/notification-feed"
import { useAutosave, useInstantSave } from "@/patterns/save-modes"
import { useFormState } from "@/patterns/form-state"
import { UnsavedChangesProvider, useNavigationGuard, useUnsavedChanges } from "@/patterns/unsaved-changes"


type Call = { id: number; kind: string; scope: string; payload?: unknown; done: boolean; aborted: () => boolean; resolve: (v: unknown) => void; reject: (e: unknown) => void }
const calls: Call[] = []
let nextId = 1
function deferred(kind: string, scope: string, signal?: AbortSignal, payload?: unknown, honorAbort = false) {
  return new Promise<any>((resolve, reject) => {
    const call: Call = { id: nextId++, kind, scope, payload, done: false, aborted: () => signal?.aborted ?? false, resolve, reject }
    calls.push(call)
    if (!honorAbort || !signal) return
    const fail = () => {
      if (call.done) return
      call.done = true
      reject(new DOMException("aborted", "AbortError"))
    }
    if (signal.aborted) fail()
    else signal.addEventListener("abort", fail, { once: true })
  })
}
const params = new URLSearchParams(location.search)
const log: unknown[] = []
const hooks: Record<string, any> = {}
const kept = new Map<string, Record<string, any>>()

let setScopeState: (s: string) => void = () => undefined
let setTextState: (f: (t: Record<string, string>) => Record<string, string>) => void = () => undefined
let setQState: (s: string) => void = () => undefined
let setServerState: (f: (t: Record<string, boolean>) => Record<string, boolean>) => void = () => undefined
let setProbeMountedState: (mounted: boolean) => void = () => undefined
let setActivityHiddenState: (hidden: boolean) => void = () => undefined

function BulkProbe({ scope }: { scope: string }) {
  const b = useBulkAction<unknown, unknown>({
    scopeKey: scope,
    run: (target, { signal }) => deferred("bulk", scope, signal, target),
    onSettled: (s) => log.push({ kind: "bulk-settled", scope, s: s.succeeded.length }),
  })
  useEffect(() => {
    hooks.bulk = b
  })
  return <pre data-testid="bulk">{JSON.stringify({ scope, running: Boolean(b.running), summary: b.summary ? b.summary.succeeded.length : null })}</pre>
}

function FeedProbe({ scope }: { scope: string }) {
  const f = useNotificationFeed<{ id: string; title: string; read: boolean; createdAt: number }>({
    scopeKey: scope,
    fetcher: async () => ({ items: [{ id: `${scope}-n1`, title: `${scope} の通知`, read: false, createdAt: Date.UTC(2026, 0, 1) }], unreadCount: 1, hasMore: false }),
    updateRead: (ids, _read, { signal }) => {
      log.push({ kind: "updateRead-called", closureScope: scope, ids })
      return deferred("read", scope, signal, ids)
    },
  })
  useEffect(() => {
    hooks.feed = f
  })
  return <pre data-testid="feed">{JSON.stringify({ scope, items: f.items.map((n) => n.id), canOperate: f.canOperate })}</pre>
}

function AutosaveProbe({ scope, value }: { scope: string; value: string }) {
  const a = useAutosave<string>({
    value,
    scopeKey: scope,
    delayMs: 600000,
    save: (v, { signal }) => {
      log.push({ kind: "autosave-called", closureScope: scope, value: v })
      return deferred("autosave", scope, signal, v)
    },
  })
  useEffect(() => {
    hooks.autosave = a
  })
  return <pre data-testid="autosave">{JSON.stringify({ scope, value, status: a.status })}</pre>
}

function InstantProbe({ scope, server }: { scope: string; server: boolean }) {
  const s = useInstantSave<boolean>({
    value: server,
    scopeKey: scope,
    save: (next, { signal }) => {
      log.push({ kind: "instant-save-called", closureScope: scope, next })
      return deferred("instant", scope, signal, next)
    },
    verify: ({ signal }) => {
      log.push({ kind: "instant-verify-called", closureScope: scope })
      return deferred("instant-verify", scope, signal)
    },
  })
  useLayoutEffect(() => {
    log.push({ kind: "instant-commit", scope, value: s.value, status: s.status })
  })
  useEffect(() => {
    hooks.instant = s
  })
  return <pre data-testid="instant">{JSON.stringify({ scope, value: s.value, status: s.status })}</pre>
}

function FormProbe({ scope }: { scope: string }) {
  const form = useFormState<{ name: string }>({ initialValues: { name: `${scope}-name` }, fields: { name: { label: "名前" } }, scopeKey: scope })
  // product pattern: load the new record's values on scope change
  useEffect(() => {
    if (form.values.name.split("-")[0] !== scope) form.reset({ name: `${scope}-name` })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope])
  const submit = form.handleSubmit((values) => {
    log.push({ kind: "form-save-called", closureScope: scope, values })
    return deferred("form", scope, undefined, values)
  }, { onSuccess: (saved) => log.push({ kind: "form-onSuccess", renderScope: scope, saved }) })
  useLayoutEffect(() => {
    log.push({ kind: "form-commit", scope, name: form.values.name, status: form.status, formError: form.formError, submitted: form.submittedValues })
  })
  useEffect(() => {
    hooks.form = { ...form, submit }
  })
  return <pre data-testid="form">{JSON.stringify({ scope, name: form.values.name, status: form.status, formError: form.formError })}</pre>
}

// 最初の passive effect より前に始めた自動保存（検品は、ボタンが最初に現れた commit の、passive effect の前に押す）。
// 製品が確かめた値を markSaved で保存済みにし、同じ操作の中で flush で今の値を保存する経路（製品の画面にはない）。
// StrictMode の effect の再実行（cleanup → setup）の後も、保存の結果を反映し、保存に渡した signal を中止しないこと。
function MountAutosaveProbe() {
  const autosave = useAutosave<string>({ value: "a0", delayMs: 600000, save: (v, { signal }) => deferred("mount-autosave", "A", signal, v) })
  return (
    <div>
      <button
        type="button"
        data-testid="mount-autosave-flush"
        onClick={() => {
          autosave.markSaved("checked")
          void autosave.flush().then((ok) => log.push({ kind: "mount-autosave-flushed", ok }))
        }}
      >
        markSaved and flush
      </button>
      <pre data-testid="mount-autosave">{JSON.stringify({ status: autosave.status })}</pre>
    </div>
  )
}

// 最初の passive effect より前に始めた明示的な保存（検品は、ボタンが最初に現れた commit の、passive effect の前に押す）。
// 初期値で保存できるフォーム（requireChanges なし、必須の項目を初期値で満たす）。
// StrictMode の effect の再実行（cleanup → setup）の後も、保存の結果を反映し、submitting のまま残らないこと。
function MountFormProbe() {
  const form = useFormState<{ name: string }>({ initialValues: { name: "初期の名前" }, fields: { name: { label: "名前", required: true } } })
  const submit = form.handleSubmit((values) => deferred("mount-form", "A", undefined, values))
  return (
    <div>
      <button type="button" data-testid="mount-form-submit" onClick={() => void submit().then((ok) => log.push({ kind: "mount-form-submitted", ok }))}>
        submit
      </button>
      <pre data-testid="mount-form">{JSON.stringify({ status: form.status, submitting: form.submitting })}</pre>
    </div>
  )
}

// 利用する側の mount の useEffect で始めた保存（下書きの自動送信、初回の設定の自動保存など）。DevTools の hook を使わない。
// StrictMode の effect の再実行は、hook の cleanup と setup の後に、この effect をもう一度実行する（2 回目の保存は、保存中のため始めない）。
// 再実行の後も、最初の保存の結果を反映し、保存中のまま残らないこと。
function AutoFormProbe() {
  const form = useFormState<{ name: string }>({ initialValues: { name: "初期の名前" }, fields: { name: { label: "名前", required: true } } })
  const submit = form.handleSubmit((values) => deferred("auto-form", "A", undefined, values))
  useEffect(() => {
    void submit().then((ok) => log.push({ kind: "auto-form-submitted", ok }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <pre data-testid="auto-form">{JSON.stringify({ status: form.status, submitting: form.submitting })}</pre>
}

// save は AbortSignal に従う（fetch に signal を渡す場合と同じ）。StrictMode の再実行で待機を中止すると、保存は AbortError で失敗し、
// 結果が不明になる（自動レビューの指摘 (1)）
function AutoInstantProbe() {
  const s = useInstantSave<boolean>({ value: false, save: (next, { signal }) => deferred("auto-instant", "A", signal, next, true) })
  useEffect(() => {
    log.push({ kind: "auto-instant-change", ok: s.change(true) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <pre data-testid="auto-instant">{JSON.stringify({ value: s.value, status: s.status })}</pre>
}

function AutoAutosaveProbe() {
  const autosave = useAutosave<string>({ value: "a0", delayMs: 600000, save: (v, { signal }) => deferred("auto-autosave", "A", signal, v) })
  useEffect(() => {
    // 製品が確かめたサーバーの値を保存済みにし、今の値を保存する
    autosave.markSaved("server")
    void autosave.flush().then((ok) => log.push({ kind: "auto-autosave-flushed", ok }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <pre data-testid="auto-autosave">{JSON.stringify({ status: autosave.status })}</pre>
}

// アンマウントの処理の中の flush()（useAutosave より後に宣言した useLayoutEffect の cleanup で、未保存の値を保存する）。
// ?strict=0 で開く。保存を送り、その signal を中止しないこと（flush() は結果を使わずに false を返す）。
// ?honor=1 では、save は AbortSignal に従う。__h.hook("unmountFlush").flush(label) は、マウントの間とアンマウントの後に flush() を呼ぶ
function UnmountFlushProbe({ value }: { value: string }) {
  const honor = params.get("honor") === "1"
  const autosave = useAutosave<string>({ value, delayMs: 600000, save: (v, { signal }) => deferred("unmount-flush", "A", signal, v, honor) })
  const flush = autosave.flush
  useLayoutEffect(() => () => void flush().then((ok) => log.push({ kind: "unmount-flush-flushed", ok })), [flush])
  useEffect(() => {
    hooks.unmountFlush = { flush: (label: string) => void flush().then((ok) => log.push({ kind: "unmount-flush-called", label, ok })) }
  })
  return <pre data-testid="unmount-flush">{JSON.stringify({ value, status: autosave.status })}</pre>
}

// アンマウントの処理の中の flush() が、cleanup の位置によらず送らないこと（?strict=0 で開く）。?at= で flush() を呼ぶ cleanup を選ぶ。
// - ancestor：親の useLayoutEffect の cleanup（React は、親の layout effect の cleanup を子より前に実行する）
// - early：useAutosave より前に宣言した useLayoutEffect の cleanup（hook の順に実行するため、usePresence の cleanup より前）
// - passive：useEffect の cleanup
// 部品の中の「保存して移動」（cleanup-flush-leave）は、表示している間に flush() を呼び、同じイベントの処理の中で部品をアンマウントする
// （flushSync を使わない state の更新）。__h.hook("cleanupFlush").flushThenUnmountSync() は、flush() の直後に flushSync でアンマウントする
type Flush = () => Promise<boolean>
function CleanupFlushParent({ value }: { value: string }) {
  const at = params.get("at")
  const child = useRef<Flush | null>(null)
  useLayoutEffect(
    () => () => {
      if (at === "ancestor") void child.current?.().then((ok) => log.push({ kind: "cleanup-flush-flushed", ok }))
    },
    [at]
  )
  return <CleanupFlushProbe value={value} flushRef={child} />
}
function CleanupFlushProbe({ value, flushRef }: { value: string; flushRef: { current: Flush | null } }) {
  const at = params.get("at")
  const early = useRef<Flush | null>(null)
  useLayoutEffect(
    () => () => {
      if (at === "early") void early.current?.().then((ok) => log.push({ kind: "cleanup-flush-flushed", ok }))
    },
    [at]
  )
  const autosave = useAutosave<string>({ value, delayMs: 600000, save: (v, { signal }) => deferred("cleanup-flush", "A", signal, v) })
  const flush = autosave.flush
  useLayoutEffect(() => {
    early.current = flush
    flushRef.current = flush
  }, [flush, flushRef])
  useEffect(
    () => () => {
      if (at === "passive") void flush().then((ok) => log.push({ kind: "cleanup-flush-flushed", ok }))
    },
    [at, flush]
  )
  useEffect(() => {
    hooks.cleanupFlush = {
      flushThenUnmountSync: () => {
        void flush().then((ok) => log.push({ kind: "cleanup-flush-called", ok }))
        flushSync(() => setProbeMountedState(false))
      },
    }
  })
  return (
    <div>
      <pre data-testid="cleanup-flush">{JSON.stringify({ value, status: autosave.status })}</pre>
      <button
        type="button"
        data-testid="cleanup-flush-leave"
        onClick={() => {
          void flush().then((ok) => log.push({ kind: "cleanup-flush-called", ok }))
          setProbeMountedState(false)
        }}
      >
        save and leave
      </button>
    </div>
  )
}

// 移動の確認の「保存して移動」（useUnsavedChanges の onSave に flush() を渡す）。?strict=0 で開く。
// 「移動する」（leave-guard-go）は confirmNavigation で移動を求め、許可されたら部品をアンマウントする（移動の後の画面）
function LeaveGuardProbe({ value }: { value: string }) {
  const autosave = useAutosave<string>({ value, delayMs: 600000, save: (v, { signal }) => deferred("leave-guard", "A", signal, v) })
  useUnsavedChanges({
    dirty: autosave.hasUnsavedChanges,
    saving: autosave.status === "saving",
    unknown: autosave.status === "unknown",
    label: "メモ",
    canSave: autosave.status !== "unknown",
    onSave: () =>
      autosave.flush().then((ok) => {
        log.push({ kind: "leave-guard-flushed", ok })
        return ok
      }),
  })
  return <pre data-testid="leave-guard">{JSON.stringify({ value, status: autosave.status })}</pre>
}
function LeaveGuardButton() {
  const { confirmNavigation } = useNavigationGuard()
  return (
    <button type="button" data-testid="leave-guard-go" onClick={() => confirmNavigation(() => setProbeMountedState(false))}>
      leave
    </button>
  )
}

// 保存の応答の解決と、同期のアンマウント（flushSync）を同じ処理の中で行う（__h.resolveThenUnmount）。?strict=0 で開く。
// 応答の処理は、アンマウントの cleanup の後の microtask より前に実行されるため、世代ではなく、マウントしていないことで結果を捨てる。
function ResolveUnmountProbe({ value }: { value: string }) {
  const form = useFormState<{ name: string }>({ initialValues: { name: "初期の名前" }, fields: { name: { label: "名前", required: true } } })
  const submit = form.handleSubmit((values) => deferred("resolve-unmount-form", "A", undefined, values), {
    onSuccess: () => log.push({ kind: "resolve-unmount-onSuccess" }),
  })
  const autosave = useAutosave<string>({ value, delayMs: 600000, save: (v, { signal }) => deferred("resolve-unmount-autosave", "A", signal, v) })
  useEffect(() => {
    hooks.resolveUnmount = {
      submit: () => void submit().then((ok) => log.push({ kind: "resolve-unmount-submitted", ok })),
      flush: () => void autosave.flush().then((ok) => log.push({ kind: "resolve-unmount-flushed", ok })),
    }
  })
  return (
    <pre data-testid="resolve-unmount">{JSON.stringify({ form: form.status, submitting: form.submitting, value, autosave: autosave.status })}</pre>
  )
}

// Suspense が保存中の内容を隠して再び表示する（?strict=0 で開く。__h.setScope("suspend:A") の更新（startTransition の外の更新）で、
// Gate が suspend し、Suspense が fallback を表示する。__h.setScope("A") で再表示する。hook のスコープは A のまま）。
// 再表示の後に届いた結果を反映し、保存中のまま残らないこと。scope を変えた後と reset の後の結果は、再表示でも使わないこと。
// 即時保存と自動保存の save、即時保存の verify は AbortSignal に従う（中止されると AbortError で失敗する）。
// ?activity=1 では <Activity> の中に置き、__h.setActivityHidden(true) で隠す（passive effect の cleanup も実行される）
function HideShowProbe({ scope, value }: { scope: string; value: string }) {
  const form = useFormState<{ name: string }>({ initialValues: { name: `${scope}-name` }, fields: { name: { label: "名前", required: true } }, scopeKey: scope })
  const submit = form.handleSubmit((values) => deferred("hide-show-form", scope, undefined, values), {
    onSuccess: () => log.push({ kind: "hide-show-onSuccess", scope }),
  })
  const instant = useInstantSave<boolean>({
    value: false,
    scopeKey: scope,
    save: (next, { signal }) => deferred("hide-show-instant", scope, signal, next, true),
    verify: ({ signal }) => deferred("hide-show-verify", scope, signal, undefined, true),
  })
  const autosave = useAutosave<string>({ value, scopeKey: scope, delayMs: 600000, save: (v, { signal }) => deferred("hide-show-autosave", scope, signal, v, true) })
  useEffect(() => {
    hooks.hideShow = {
      submit: () => void submit().then((ok) => log.push({ kind: "hide-show-submitted", scope, ok })),
      reset: () => log.push({ kind: "hide-show-reset", ok: form.reset() }),
      change: (next: boolean) => log.push({ kind: "hide-show-change", ok: instant.change(next) }),
      check: () => void instant.check().then((ok) => log.push({ kind: "hide-show-checked", ok })),
      flush: (label: string) => void autosave.flush().then((ok) => log.push({ kind: "hide-show-flushed", label, ok })),
      retry: (label: string) => void autosave.retry().then((ok) => log.push({ kind: "hide-show-retried", label, ok })),
    }
  })
  return (
    <pre data-testid="hide-show">
      {JSON.stringify({ scope, form: form.status, submitting: form.submitting, instant: instant.status, instantValue: instant.value, value, autosave: autosave.status })}
    </pre>
  )
}

// 非同期の検証の途中で、Suspense が内容を隠して再び表示する（?strict=0 で開く）。検証は AbortSignal に従う。
// 隠しても検証を中止せず（再表示では passive effect が実行されないため、中止すると始め直されない）、結果を再表示の後に示すこと
function HideShowValidateProbe() {
  const form = useFormState<{ code: string }>({
    initialValues: { code: "c1" },
    fields: { code: { label: "コード", validateAsync: (v, _all, { signal }) => deferred("hide-show-validate", "A", signal, v, true) } },
    asyncDebounceMs: 0,
  })
  return <pre data-testid="hide-show-validate">{JSON.stringify({ status: form.asyncStatus("code"), message: form.asyncMessage("code") })}</pre>
}

function SelectionProbe({ scope, q }: { scope: string; q: string }) {
  const s = useBulkSelection<string>({ queryKey: q, query: q, scopeKey: scope, visibleIds: ["r1", "r2"], total: 100 })
  useEffect(() => {
    hooks.selection = s
  })
  return <pre data-testid="selection">{JSON.stringify({ scope, q, mode: s.mode, count: s.count, selectedIds: s.selectedIds })}</pre>
}

function RaceResolver({ scope }: { scope: string }) {
  useLayoutEffect(() => {
    const arm = (window as any).__raceArm
    if (arm && arm.scope === scope) {
      ;(window as any).__raceArm = null
      log.push({ kind: "race-resolve-at-commit", scope })
      ;(window as any).__h.resolve(arm.id, arm.value)
    }
  }, [scope])
  return null
}

const never = new Promise<never>(() => undefined)
function Gate({ scope, children }: { scope: string; children: ReactNode }) {
  if (scope.startsWith("suspend:")) throw never
  return <>{children}</>
}

function Harness() {
  const [scope, setScope] = useState("A")
  const [texts, setTexts] = useState<Record<string, string>>({ A: "a0", B: "b0" })
  const [q, setQ] = useState("q1")
  setQState = setQ
  const [server, setServer] = useState<Record<string, boolean>>({ A: true, B: false })
  const [probeMounted, setProbeMounted] = useState(true)
  setProbeMountedState = setProbeMounted
  const [activityHidden, setActivityHidden] = useState(false)
  setActivityHiddenState = setActivityHidden
  setScopeState = setScope
  setTextState = setTexts
  setServerState = setServer
  const actual = scope.startsWith("suspend:") ? scope.slice(8) : scope
  const which = params.get("case") ?? "all"
  return (
    <Suspense fallback={<p data-testid="suspended">suspended</p>}>
      {(which === "all" || which === "bulk") && <BulkProbe scope={actual} />}
      {(which === "all" || which === "feed") && <FeedProbe scope={actual} />}
      {(which === "all" || which === "autosave") && <AutosaveProbe scope={actual} value={texts[actual] ?? ""} />}
      {(which === "all" || which === "instant") && <InstantProbe scope={actual} server={server[actual] ?? false} />}
      {(which === "all" || which === "form") && <FormProbe scope={actual} />}
      {which === "selection" && <SelectionProbe scope={actual} q={q.startsWith("suspend:") ? q.slice(8) : q} />}
      {which === "mount-autosave" && probeMounted && <MountAutosaveProbe />}
      {which === "mount-form" && probeMounted && <MountFormProbe />}
      {which === "auto-form" && <AutoFormProbe />}
      {which === "auto-instant" && <AutoInstantProbe />}
      {which === "auto-autosave" && <AutoAutosaveProbe />}
      {which === "unmount-flush" && probeMounted && <UnmountFlushProbe value={texts.A} />}
      {which === "cleanup-flush" && probeMounted && <CleanupFlushParent value={texts.A} />}
      {which === "leave-guard" && (
        <UnsavedChangesProvider>
          {probeMounted && <LeaveGuardProbe value={texts.A} />}
          <LeaveGuardButton />
        </UnsavedChangesProvider>
      )}
      {(which === "unmount-flush" || which === "cleanup-flush") && (
        <button type="button" data-testid="unmount-probe" onClick={() => setProbeMounted(false)}>
          unmount
        </button>
      )}
      {which === "resolve-unmount" && probeMounted && <ResolveUnmountProbe value={texts.A} />}
      {which === "hide-show-validate" && <HideShowValidateProbe />}
      {which === "hide-show" &&
        probeMounted &&
        (params.get("activity") === "1" ? (
          <Activity mode={activityHidden ? "hidden" : "visible"}>
            <HideShowProbe scope={actual} value={texts[actual] ?? ""} />
          </Activity>
        ) : (
          <HideShowProbe scope={actual} value={texts[actual] ?? ""} />
        ))}
      <RaceResolver scope={actual} />
      <Gate scope={q.startsWith("suspend:") ? q : scope}>
        <p data-testid="committed">{scope}</p>
      </Gate>
    </Suspense>
  )
}

const errors: Record<string, () => unknown> = {
  unknown: () => ({ outcome: "unknown" }),
  failed: () => ({ outcome: "failed" }),
  abort: () => new DOMException("aborted", "AbortError"),
}

;(window as any).__h = {
  setScope: (s: string) => setScopeState(s),
  setScopeTransition: (s: string) => startTransition(() => setScopeState(s)),
  setScopeSuspended: (s: string) => startTransition(() => setScopeState(`suspend:${s}`)),
  setQ: (v: string) => setQState(v),
  setQSuspended: (v: string) => startTransition(() => setQState(`suspend:${v}`)),
  setText: (scope: string, v: string) => setTextState((t) => ({ ...t, [scope]: v })),
  setServer: (scope: string, v: boolean) => setServerState((t) => ({ ...t, [scope]: v })),
  /** root をアンマウントする（Suspense が隠している内容を含め、すべてを本当にアンマウントする） */
  unmountRoot: () => root.unmount(),
  /** ?activity=1 の hide-show の部品を、<Activity> で隠す（true）、表示する（false） */
  setActivityHidden: (hidden: boolean) => setActivityHiddenState(hidden),
  /** 検品用の部品（mount-autosave、mount-form、unmount-flush、cleanup-flush、leave-guard、resolve-unmount、hide-show）をアンマウントする */
  unmountProbe: () => setProbeMountedState(false),
  /** 保留中の要求のうち、values に kind がある要求を解決し、同じ処理の中で検品用の部品を同期にアンマウントする（flushSync） */
  resolveThenUnmount: (values: Record<string, unknown>) => {
    for (const c of calls) {
      if (c.done || !(c.kind in values)) continue
      c.done = true
      c.resolve(values[c.kind])
    }
    flushSync(() => setProbeMountedState(false))
  },
  keep: (name: string) => void kept.set(name, { ...hooks }),
  hook: (name: string, from?: string) => (from ? kept.get(from)! : hooks)[name],
  calls: () => calls.map(({ id, kind, scope, payload, done, aborted }) => ({ id, kind, scope, payload, done, aborted: aborted() })),
  resolve: (id: number, v: unknown) => {
    const c = calls.find((x) => x.id === id)!
    c.done = true
    c.resolve(v)
  },
  reject: (id: number, kind: string) => {
    const c = calls.find((x) => x.id === id)!
    c.done = true
    c.reject(errors[kind]())
  },
  log: () => log,
  dom: (id: string) => document.querySelector(`[data-testid=${id}]`)?.textContent ?? null,
}
const strict = params.get("strict") !== "0"
const root = createRoot(document.getElementById("root")!)
root.render(
  strict ? (
    <StrictMode>
      <Harness />
    </StrictMode>
  ) : (
    <Harness />
  )
)
;(window as any).__ready = true
