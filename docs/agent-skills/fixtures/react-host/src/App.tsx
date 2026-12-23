import { useState, type FormEvent } from "react"
import dashboardData from "./dashboard-data.json"

type Customer = { id: number; name: string; owner: string; status: "active" | "paused" }
const initialCustomers: Customer[] = [
  { id: 104, name: "山田商事", owner: "佐藤", status: "active" },
  { id: 106, name: "北星製作所", owner: "田中", status: "paused" },
  { id: 105, name: "青空物流", owner: "鈴木", status: "active" },
]

function ButtonCase() {
  const [sends, setSends] = useState(0)
  const [message, setMessage] = useState("")
  async function send() {
    setMessage("送信中…")
    await new Promise((done) => setTimeout(done, 450))
    setSends((value) => value + 1)
    setMessage("送信しました")
  }
  return <><header><h1>請求書</h1><a href="#history">履歴を見る</a></header><section><h2>請求書 INV-104</h2><p>宛先: 山田商事 / 金額: ¥12,000</p><div className="actions"><button onClick={send}>OK</button><button onClick={() => setMessage("請求書 INV-104 / ¥12,000")}>見る</button><a className="button" href="#history">履歴</a></div><p className="status" role="status">{message}</p></section><section id="history"><h2>送信履歴</h2><p>{sends ? `INV-104: ${sends} 回送信` : "まだ送信していません。"}</p></section></>
}

function CustomersCase() {
  const [rows, setRows] = useState(initialCustomers)
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("all")
  const [selected, setSelected] = useState<number | null>(null)
  const [editing, setEditing] = useState<number | "new" | null>(null)
  const [draft, setDraft] = useState({ name: "", owner: "", status: "active" as Customer["status"] })
  const [message, setMessage] = useState("")
  const filtered = rows.filter((row) => row.name.includes(query))
  const detail = rows.find((row) => row.id === selected)
  function open(id: number | "new") {
    const row = rows.find((item) => item.id === id)
    setEditing(id)
    setDraft({ name: row?.name ?? "", owner: row?.owner ?? "", status: row?.status ?? "active" })
  }
  function save(event: FormEvent) {
    event.preventDefault()
    if (typeof editing === "number") setRows(rows.map((row) => row.id === editing ? { ...row, ...draft } : row))
    else setRows([...rows, { id: Date.now(), ...draft }])
    setEditing(null)
    setMessage("保存しました")
  }
  return <><header><h1>顧客管理</h1><button onClick={() => open("new")}>新規</button></header><section><div className="toolbar"><label>検索<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="会社名" /></label><label>状態<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">すべて</option><option value="active">取引中</option><option value="paused">休止</option></select></label><button onClick={() => { setQuery(""); setStatus("all") }}>クリア</button></div><p className="muted">{filtered.length} 件</p><table><thead><tr><th>会社名</th><th>担当者</th><th>状態</th><th></th></tr></thead><tbody>{filtered.map((row) => <tr key={row.id}><td>{row.name}</td><td>{row.owner}</td><td>{row.status === "active" ? "取引中" : "休止"}</td><td><button onClick={() => setSelected(row.id)}>詳細</button> <button onClick={() => open(row.id)}>編集</button></td></tr>)}</tbody></table></section>{detail && <section id="detail"><h2>{detail.name}の詳細</h2><p>顧客ID: C-{String(detail.id).padStart(3, "0")}</p><p>担当者: {detail.owner}</p><p>状態: {detail.status === "active" ? "取引中" : "休止"}</p><button onClick={() => open(detail.id)}>この顧客を編集</button></section>}{editing !== null && <section><h2>{editing === "new" ? "顧客を追加" : "顧客を編集"}</h2><form onSubmit={save}><label>会社名<input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label><label>担当者<input value={draft.owner} onChange={(event) => setDraft({ ...draft, owner: event.target.value })} /></label><label>状態<select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as Customer["status"] })}><option value="active">取引中</option><option value="paused">休止</option></select></label><div className="actions"><button type="submit">保存</button><button type="button" onClick={() => setEditing(null)}>戻る</button></div></form></section>}<p role="status">{message}</p></>
}

type CsvRow = { line: number; customerId: string; company: string; owner: string }
type Result = { created: number; updated: number; skipped: number; failed: number; total: number }
const jobs = new Map<string, Result>()
const fixtureApi = {
  async submit(jobId: string, rows: CsvRow[], scenario: string): Promise<Result> {
    await new Promise((done) => setTimeout(done, 500))
    if (jobs.has(jobId)) throw Error("duplicate jobId")
    if (scenario === "reject") throw Error("mock request interrupted")
    const result = { created: scenario === "partial" ? Math.max(0, rows.length - 1) : rows.length, updated: 0, skipped: 0, failed: scenario === "partial" ? 1 : 0, total: rows.length }
    jobs.set(jobId, result)
    if (scenario === "unknown") throw Error("mock response lost after commit")
    return result
  },
  async status(jobId: string) { return jobs.get(jobId) ?? null },
}
function CsvCase() {
  const [rows, setRows] = useState<CsvRow[]>([])
  const [scenario, setScenario] = useState("success")
  const [message, setMessage] = useState("")
  const [result, setResult] = useState<Result | null>(null)
  const [lastJobId, setLastJobId] = useState<string | null>(null)
  async function choose(file?: File) {
    if (!file) return
    const lines = (await file.text()).trim().split(/\r?\n/).slice(1)
    setRows(lines.map((line, index) => { const [customerId, company, owner] = line.split(","); return { line: index + 2, customerId, company, owner } }))
    setMessage(`${lines.length} 行を選択しました`)
  }
  async function submit() {
    const jobId = String(Date.now())
    setLastJobId(jobId)
    setMessage("取り込み中…")
    try { setResult(await fixtureApi.submit(jobId, rows, scenario)); setMessage("完了") }
    catch (error) { setMessage(error instanceof Error ? error.message : "エラー") }
  }
  return <><h1>顧客を取り込む</h1><section><p>CSV: customer_id, company, owner。実データは使用しません。</p><label>ファイル<input type="file" accept=".csv,text/csv" onChange={(event) => choose(event.target.files?.[0])} /></label><label>模擬応答<select value={scenario} onChange={(event) => setScenario(event.target.value)}><option value="success">成功</option><option value="partial">一部失敗</option><option value="unknown">処理済み、応答消失</option><option value="reject">要求中断</option></select></label><button onClick={submit}>取り込む</button><p className="status" role="status">{message}</p>{lastJobId && <button onClick={async () => setResult(await fixtureApi.status(lastJobId))}>状態を確認</button>}{result && <pre>{JSON.stringify(result, null, 2)}</pre>}</section></>
}

function DashboardCase() {
  const [period, setPeriod] = useState("current")
  const [detail, setDetail] = useState(false)
  const data = dashboardData.current
  return <><header><h1>営業ダッシュボード</h1><select aria-label="期間" value={period} onChange={(event) => setPeriod(event.target.value)}><option value="current">2026年11月</option><option value="previous">2026年10月</option></select></header><section><h2>指標</h2><p>問い合わせ {data.inquiries}</p><p>契約 {data.contracts}</p><p>売上 {data.revenue}</p></section><section><h2>契約の内訳</h2><button onClick={() => setDetail(true)}>詳しく見る</button>{detail && <p>詳細は準備中です</p>}</section></>
}

export default function App() {
  const caseId = new URLSearchParams(window.location.search).get("case") ?? "button"
  const view = caseId === "customers" ? <CustomersCase /> : caseId === "csv-import" ? <CsvCase /> : caseId === "dashboard" ? <DashboardCase /> : <ButtonCase />
  return <main><nav aria-label="Fixture cases"><a href="?case=button">Button</a><a href="?case=customers">Customers</a><a href="?case=csv-import">CSV Import</a><a href="?case=dashboard">Dashboard</a></nav>{view}</main>
}
