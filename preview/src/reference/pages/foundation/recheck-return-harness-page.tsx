import { useEffect, useRef, useState } from "react"

import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { RecheckReturn } from "@/patterns/list-detail"

// Pages の共通の基盤の、検品用の画面（#/pages-foundation-recheck-return）。製品の画面ではない。
// RecheckReturn（権限の再確認の間の、位置とフォーカス）を、h1 がなく、Sheet の中でスクロールする内容で確かめる。
// - フォーカスの移動先は、Sheet の題名（SheetTitle）
// - scrollElement を渡さない。内容は、横だけにスクロールする要素（overflow-x: auto）の中に置く。縦にスクロールするのは、その外側の SheetBody
// 状態は、検品のコードが window.__fdRecheckReturn で変える

/** loading：確認に成功し、内容を取得している。fewer：内容を表示しているが、2 番目の表がなくなった（表の画面だけで使う） */
type State = "ready" | "checking" | "loading" | "failed" | "fewer"
declare global {
  interface Window {
    __fdRecheckReturn?: (state: State) => void
  }
}

function useHarnessState() {
  const [state, setState] = useState<State>("ready")
  useEffect(() => {
    window.__fdRecheckReturn = setState
    return () => {
      delete window.__fdRecheckReturn
    }
  }, [])
  return [state, setState] as const
}

export function RecheckReturnHarness() {
  const [state] = useHarnessState()
  const root = useRef<HTMLDivElement>(null)
  return (
    <main className="px-4 py-8">
      <h1 className="text-section">検品用の画面（権限の再確認）</h1>
      <Sheet open>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>検品用の Sheet</SheetTitle>
          </SheetHeader>
          <SheetBody data-testid="recheck-scroller">
            <div className="overflow-x-auto">
              <div ref={root} className="flex min-w-0 flex-col gap-6">
                <RecheckReturn unverified={state === "failed"} checking={state === "checking"} hidden={state !== "ready"} conditions="" root={root} />
                {state === "ready" ? (
                  ["連絡先", "契約", "担当", "担当"].map((title, i) => (
                    <section key={i} className="flex min-h-120 flex-col gap-2">
                      <h2 className="text-heading">{title}</h2>
                      <label className="flex flex-col gap-1">
                        {title}の名前
                        <input name="name" defaultValue="株式会社検品" className="h-10 rounded-md border border-border bg-background px-3 outline-none focus-visible:focus-ring" />
                      </label>
                    </section>
                  ))
                ) : (
                  <div key={state}>
                    <p data-testid="recheck-placeholder">{state === "failed" ? "権限を確認できませんでした" : state === "checking" ? "権限を確認しています" : "読み込んでいます"}</p>
                    {state === "loading" && <button type="button">読み込みの詳細</button>}
                  </div>
                )}
              </div>
            </div>
          </SheetBody>
        </SheetContent>
      </Sheet>
    </main>
  )
}

/**
 * 検品用の画面（#/pages-foundation-recheck-return-dialog）。root はページ全体で、h1 を含む。
 * - 再確認の操作は、h1 を含まない Dialog の中にある。フォーカスを自分で扱わない、role="dialog" だけの要素にする
 * - 「条件を外す」は、押すと自分で外れる。知らせは変わらない
 */
export function RecheckReturnDialogHarness() {
  const [state, setState] = useHarnessState()
  const [filtered, setFiltered] = useState(true)
  const root = useRef<HTMLElement>(null)
  const button = "h-10 self-start rounded-md border border-border px-3 outline-none focus-visible:focus-ring"
  return (
    <main ref={root} tabIndex={-1} className="flex flex-col gap-4 px-4 py-8 outline-none">
      <RecheckReturn unverified={state === "failed"} checking={state === "checking"} hidden={state !== "ready"} conditions="" root={root} />
      <h1 className="text-section">検品用の画面（Dialog の中の再確認）</h1>
      {filtered && (
        <button type="button" className={button} onClick={() => setFiltered(false)}>
          条件を外す
        </button>
      )}
      <div role="dialog" aria-label="権限の確認" tabIndex={-1} className="flex min-h-24 flex-col rounded-md border border-border p-4">
        {state === "failed" && (
          <button type="button" className={button} onClick={() => setState("ready")}>
            権限を再確認
          </button>
        )}
      </div>
    </main>
  )
}

/** 行の内容。identity：id は data-row-id、text は行の文字だけ、none は見分けるものがない。kept：確認の間、行を外さずに hidden で隠し、React が同じ要素をほかの行に使う */
type Rows = { names: string[]; identity: "id" | "text" | "none"; kept: boolean; note?: string }
declare global {
  interface Window {
    __fdRecheckRows?: (rows: Rows) => void
  }
}

/** 検品用の画面（#/pages-foundation-recheck-return-rows）。どの行にも、同じ名前の操作「詳細」がある。行は、検品のコードが window.__fdRecheckRows で変える */
export function RecheckReturnRowsHarness() {
  const [state] = useHarnessState()
  const [rows, setRows] = useState<Rows>({ names: [], identity: "id", kept: false })
  useEffect(() => {
    window.__fdRecheckRows = setRows
    return () => {
      delete window.__fdRecheckRows
    }
  }, [])
  const root = useRef<HTMLElement>(null)
  const hidden = state !== "ready"
  const Row = rows.identity === "none" ? "div" : "li"
  return (
    <main ref={root} className="flex flex-col gap-4 px-4 py-8">
      <RecheckReturn unverified={state === "failed"} checking={state === "checking"} hidden={hidden} conditions="" root={root} />
      <h1 className="text-section">検品用の画面（同じ名前の操作がある行）</h1>
      <section>
        <h2 className="text-heading">記録</h2>
        <ul hidden={hidden}>
          {(!hidden || rows.kept) &&
            rows.names.map((name, i) => (
              <Row key={rows.kept ? i : name} data-row-id={rows.identity === "id" ? name : undefined} data-name={name} className="flex gap-4 py-2">
                {rows.identity !== "none" && `${name}${rows.note ?? ""}`}
                <button type="button">詳細</button>
              </Row>
            ))}
        </ul>
      </section>
    </main>
  )
}

/**
 * 検品用の画面（#/pages-foundation-recheck-return-fields）。確認の間に外す入力欄。Field は、名前（aria-labelledby）と id を、文書に入った後に付ける。
 * 2 つの Select は、値が同じで、名前だけが異なる
 */
export function RecheckReturnFieldsHarness() {
  const [state] = useHarnessState()
  const root = useRef<HTMLElement>(null)
  const items = [{ value: "all", label: "すべて" }]
  return (
    <main ref={root} className="flex max-w-sm flex-col gap-4 px-4 py-8">
      <RecheckReturn unverified={state === "failed"} checking={state === "checking"} hidden={state !== "ready"} conditions="" root={root} />
      <h1 className="text-section">検品用の画面（入力欄）</h1>
      {state === "ready" && (
        <>
          <Field>
            <FieldLabel>会社名</FieldLabel>
            <Input defaultValue="株式会社検品" />
          </Field>
          {["地域", "状態"].map((name) => (
            <Field key={name}>
              <FieldLabel>{name}</FieldLabel>
              <Select items={items} defaultValue="all">
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">すべて</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          ))}
        </>
      )}
    </main>
  )
}

function WideTable({ title, loading }: { title: string; loading: boolean }) {
  return (
    <Table style={{ minWidth: loading ? 360 : 960 }}>
      <TableHeader>
        <TableRow>
          {[`${title}の名前`, "地域", "担当", "操作"].map((name) => (
            <TableHead key={name}>{name}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>株式会社検品</TableCell>
          <TableCell>東京都</TableCell>
          <TableCell>検品担当</TableCell>
          <TableCell>{!loading && <button type="button">{title}を開く</button>}</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  )
}

/**
 * 検品用の画面（#/pages-foundation-recheck-return-table）。横にスクロールする表が 3 つある。
 * - 1 番目と 2 番目は、同じ領域（section）にある。確認の間と、確認に失敗した間は外す。読み込み中は列の幅が狭く、横のスクロールの範囲が狭い
 * - 3 番目は、領域の外にある。内容を表示しない間は、外さずに hidden で隠す
 */
export function RecheckReturnTableHarness() {
  const [state] = useHarnessState()
  const root = useRef<HTMLElement>(null)
  const hidden = state !== "ready" && state !== "fewer"
  const loading = state === "loading"
  return (
    <main ref={root} className="flex flex-col gap-4 px-4 py-8">
      <RecheckReturn unverified={state === "failed"} checking={state === "checking"} hidden={hidden} conditions="" root={root} />
      <h1 className="text-section">検品用の画面（横にスクロールする表）</h1>
      <section className="flex w-80 flex-col gap-4">
        <h2 className="text-heading">一覧</h2>
        {(!hidden || loading) && <WideTable title="契約" loading={loading} />}
        {(state === "ready" || loading) && <WideTable title="担当" loading={loading} />}
      </section>
      <div className="w-80" hidden={hidden}>
        <WideTable title="メンバー" loading={false} />
      </div>
    </main>
  )
}
