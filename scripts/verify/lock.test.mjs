// scripts/verify/lock.pl（worktree の間で共有する検品の排他ロック）の検品。
// 一時的なディレクトリのロックのファイルで、lock.pl のプロセスを同時に動かす（Playwright は起動しない）。
// 確かめること: 待ったプロセスが到着順に取得すること。待つ間に終わったプロセスの札が後ろを止めないこと。
// 持ち主が終わるとロックが空くこと。待機の上限で札を消すこと。停止した先頭を飛ばすこと。
// 持ち主は、待つプロセスより長く持っても止められないこと（持つ時間の上限はない）。解放の直後に次の札のプロセスが
// 取得すること。待つプロセスの記録が、持ち主の PID、取得した時刻、コマンドを示すこと。
// 札を知らない以前の版（testdata/lock-before-queue.pl。2026-12-14 の main の 442df0d の lock.pl の写し）と
// 同時に使っても、2 つが同時に持たないこと。
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const LOCK = join(here, "lock.pl")
const OLD = join(here, "testdata", "lock-before-queue.pl")
const dirs = []
const procs = []
// 失敗した検品が残したプロセス（解放を待つ持ち主、止めたプロセス）を終わらせる
// lock.pl を終わらせても、別のプロセスグループの command は残り、標準エラー出力の pipe を開いたままにする。先に release を置く
after(() => {
  for (const d of dirs) writeFileSync(join(d, "release"), "")
  for (const p of procs) if (p.exitCode === null && p.signalCode === null) p.kill("SIGKILL")
  dirs.forEach((d) => rmSync(d, { recursive: true, force: true }))
})
// 規則が壊れたときに、待ち続けずに失敗させる
const LIMIT = { timeout: 30_000 }

function workdir() {
  const d = mkdtempSync(join(tmpdir(), "verify-lock-"))
  dirs.push(d)
  return d
}

// lock.pl を起動する。command は /bin/sh -c で、作業用のディレクトリで実行する
function start(dir, command, { script = LOCK, timeout = 60, env = {} } = {}) {
  const proc = spawn("perl", [script, join(dir, "verify.lock"), String(timeout), join(dir, "events.log"), "--", "/bin/sh", "-c", command], {
    cwd: dir,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  })
  procs.push(proc)
  let stderr = ""
  proc.stderr.on("data", (b) => (stderr += b))
  const done = new Promise((resolve) => proc.on("exit", (code, signal) => resolve({ code, signal, stderr })))
  return { proc, done }
}

async function waitFor(what, predicate, ms = 10_000) {
  const end = Date.now() + ms
  while (!predicate()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 20))
  }
}

const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "")
const lines = (path) => read(path).split("\n").filter(Boolean)
const events = (dir) => lines(join(dir, "events.log")).map((l) => l.slice(20))
const waiting = (dir) => events(dir).filter((e) => e.startsWith("lock waiting 0s")).length
const tickets = (dir) => (existsSync(join(dir, "verify.lock.queue")) ? readdirSync(join(dir, "verify.lock.queue")).filter((n) => /^t-\d{12}$/.test(n)) : [])
// release が置かれるまで持つ（最大 60 秒。検品が途中で失敗しても残らない）
const HOLD = "i=0; while [ ! -e release ] && [ $i -lt 1200 ]; do sleep 0.05; i=$((i+1)); done"
// 名前と、ミリ秒の時刻（エポックからの秒）を times に書く
const STAMP = (name) => `perl -MTime::HiRes=time -e 'printf "%s %.3f\\n", $ARGV[0], time' ${name} >> times`
const stamps = (dir) => Object.fromEntries(lines(join(dir, "times")).map((l) => l.split(" ")).map(([k, v]) => [k, Number(v)]))

// 持ち主を 1 つ取得させ、続けて waiters を 1 つずつ待たせる（前のものが待ち始めてから次を起動する）
async function queueBehindHolder(dir, waiters, holderCommand = HOLD) {
  const holder = start(dir, holderCommand)
  await waitFor("the holder", () => existsSync(join(dir, "verify.lock.owner")))
  const started = []
  for (const w of waiters) {
    started.push({ ...w, ...start(dir, w.command, w.options) })
    await waitFor(`waiter ${started.length}`, () => waiting(dir) === started.length)
  }
  return { holder, started }
}

test("waiters take the lock in arrival order", LIMIT, async () => {
  const dir = workdir()
  const names = ["W1", "W2", "W3", "W4", "W5", "W6"]
  const { holder, started } = await queueBehindHolder(dir, names.map((n) => ({ command: `echo ${n} >> order` })))
  assert.equal(tickets(dir).length, names.length)
  writeFileSync(join(dir, "release"), "")
  for (const r of [holder, ...started]) assert.equal((await r.done).code, 0)
  assert.deepEqual(lines(join(dir, "order")), names)
  // 取得したプロセスは札を消す
  assert.deepEqual(tickets(dir), [])
  assert.match(events(dir).find((e) => e.startsWith("lock waiting 0s")), /^lock waiting 0s; ticket \d+, 0 ahead; held by: pid=\d+ /)
})

test("a holder keeps the lock until its command exits, however long the waiters wait", LIMIT, async () => {
  const dir = workdir()
  // 猶予の時間（0.5 秒）の 6 倍の間持つ。待つプロセスは、持ち主を止めず、飛ばさず、解放まで待つ
  const env = { FLOW_VERIFY_LOCK_HEAD_GRACE: "0.5" }
  const holder = start(dir, `${STAMP("H-start")}; sleep 3; ${STAMP("H-end")}`, { env })
  await waitFor("the holder", () => existsSync(join(dir, "verify.lock.owner")))
  const w1 = start(dir, STAMP("W1"), { env })
  await waitFor("waiter 1", () => waiting(dir) === 1)
  const w2 = start(dir, STAMP("W2"), { env })
  await waitFor("waiter 2", () => waiting(dir) === 2)
  for (const r of [holder, w1, w2]) assert.equal((await r.done).code, 0)
  const t = stamps(dir)
  assert.ok(t["H-end"] - t["H-start"] >= 2.9, `the holder's command ran ${t["H-end"] - t["H-start"]} s`)
  assert.ok(t.W1 > t["H-end"] && t.W2 > t.W1, JSON.stringify(t))
  const ev = events(dir)
  assert.ok(!ev.some((e) => e.startsWith("lock skipped")), ev.join("\n"))
  // 持ち主の解放は、コマンドの終了コードで、シグナルなし
  assert.match(ev.find((e) => e.startsWith("lock released")), / exit=0$/)
})

test("after a release, the next waiter in arrival order takes the lock within 1 s", LIMIT, async (t) => {
  const dir = workdir()
  // 前のものが持つ間（1.2 秒）に、次の札のプロセスが先頭になる（先頭でない間は 1 秒ごとに確かめる）
  const names = ["W1", "W2", "W3"]
  const { holder, started } = await queueBehindHolder(dir, names.map((n) => ({ command: `${STAMP(n)}; sleep 1.2; ${STAMP(`${n}-end`)}` })), `${HOLD}; ${STAMP("H-end")}`)
  writeFileSync(join(dir, "release"), "")
  for (const r of [holder, ...started]) assert.equal((await r.done).code, 0)
  const s = stamps(dir)
  const gaps = ["H", ...names.slice(0, -1)].map((prev, i) => Number((s[names[i]] - s[`${prev}-end`]).toFixed(3)))
  t.diagnostic(`seconds from the end of the previous command to the start of the next: ${gaps.join(", ")}`)
  for (const g of gaps) assert.ok(g > 0 && g < 1, `gaps ${gaps.join(", ")}`)
})

test("a waiter's record names the holder's pid, start time and command", LIMIT, async () => {
  const dir = workdir()
  const { holder, started } = await queueBehindHolder(dir, [{ command: "echo W1 >> order" }])
  const owner = read(join(dir, "verify.lock.owner")).trim()
  const acquired = lines(join(dir, "events.log")).find((l) => l.slice(20).startsWith("lock acquired"))
  writeFileSync(join(dir, "release"), "")
  for (const r of [holder, ...started]) assert.equal((await r.done).code, 0)
  const m = owner.match(/^pid=(\d+) started=(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) host=\S* worktree=\S* command=(.*)$/)
  assert.ok(m, owner)
  assert.equal(Number(m[1]), holder.proc.pid)
  assert.equal(m[3], `/bin/sh -c ${HOLD}`)
  // 取得した時刻（記録の行の時刻）と 1 秒以内
  assert.ok(Math.abs(Date.parse(m[2].replace(" ", "T")) - Date.parse(acquired.slice(0, 19).replace(" ", "T"))) <= 1000, `${m[2]} / ${acquired}`)
  const line = events(dir).find((e) => e.startsWith("lock waiting 0s"))
  // held by は .owner の内容（改行は空白）
  assert.equal(line.replace(/^lock waiting 0s; ticket \d+, 0 ahead; held by: /, "").trimEnd(), owner)
})

test("a waiter killed while waiting does not block the waiters behind it", LIMIT, async () => {
  const dir = workdir()
  const env = { FLOW_VERIFY_LOCK_HEAD_GRACE: "1000" }
  const { holder, started } = await queueBehindHolder(dir, ["W1", "W2"].map((n) => ({ command: `echo ${n} >> order`, options: { env } })))
  started[0].proc.kill("SIGKILL")
  assert.equal((await started[0].done).signal, "SIGKILL")
  // 札は残るが、持ち主のいない札になる
  assert.equal(tickets(dir).length, 2)
  writeFileSync(join(dir, "release"), "")
  assert.equal((await holder.done).code, 0)
  const t0 = Date.now()
  assert.equal((await started[1].done).code, 0)
  assert.ok(Date.now() - t0 < 5000, "W2 waited for the grace period instead of removing the dead ticket")
  assert.deepEqual(lines(join(dir, "order")), ["W2"])
  assert.deepEqual(tickets(dir), [])
})

test("the lock is free again when its holder and the holder's command are killed", LIMIT, async () => {
  const dir = workdir()
  const holder = start(dir, "echo $$ > group; exec sleep 60")
  await waitFor("the holder's command", () => read(join(dir, "group")).trim() !== "")
  const waiter = start(dir, "echo W1 >> order")
  await waitFor("the waiter", () => waiting(dir) === 1)
  // lock.pl は、子を別のプロセスグループ（子の PID）で実行する。ロックの記述子は子も持つ
  process.kill(-Number(read(join(dir, "group")).trim()), "SIGKILL")
  holder.proc.kill("SIGKILL")
  assert.equal((await waiter.done).code, 0)
  assert.deepEqual(lines(join(dir, "order")), ["W1"])
})

test("a waiter that reaches its time limit exits 75 and removes its ticket", LIMIT, async () => {
  const dir = workdir()
  const { holder, started } = await queueBehindHolder(dir, [{ command: "echo W1 >> order", options: { timeout: 1 } }])
  const r = await started[0].done
  assert.equal(r.code, 75)
  assert.match(r.stderr, /timed out after 1s/)
  assert.deepEqual(tickets(dir), [])
  writeFileSync(join(dir, "release"), "")
  assert.equal((await holder.done).code, 0)
  assert.equal(read(join(dir, "order")), "")
})

test("a stopped head is skipped after the lock stays free for the grace period", LIMIT, async () => {
  const dir = workdir()
  const env = { FLOW_VERIFY_LOCK_HEAD_GRACE: "1" }
  const { holder, started } = await queueBehindHolder(dir, ["W1", "W2"].map((n) => ({ command: `echo ${n} >> order`, options: { env } })))
  started[0].proc.kill("SIGSTOP")
  writeFileSync(join(dir, "release"), "")
  assert.equal((await holder.done).code, 0)
  assert.equal((await started[1].done).code, 0)
  assert.deepEqual(lines(join(dir, "order")), ["W2"])
  assert.ok(events(dir).some((e) => /^lock skipped 1 ticket\(s\) ahead of ticket \d+: the lock was free for 1s$/.test(e)))
  // 止めた先頭は、再開すると取得する
  started[0].proc.kill("SIGCONT")
  assert.equal((await started[0].done).code, 0)
  assert.deepEqual(lines(join(dir, "order")), ["W2", "W1"])
})

test("with the previous lock.pl waiting on the same file, two commands never hold the lock at once; new waiters keep their order", LIMIT, async () => {
  const dir = workdir()
  // 同時に 2 つが持てば、noclobber の作成が失敗して overlap を記録する
  const body = (n) => `set -C; if ! : > busy 2>/dev/null; then echo overlap-${n} >> result; fi; sleep 0.2; rm -f busy; echo ${n} >> order`
  const waiters = ["N1", "O1", "N2", "O2", "N3", "O3", "N4", "O4"].map((n) => ({ name: n, command: body(n), options: { script: n.startsWith("O") ? OLD : LOCK } }))
  const { holder, started } = await queueBehindHolder(dir, waiters)
  writeFileSync(join(dir, "release"), "")
  for (const r of [holder, ...started]) assert.equal((await r.done).code, 0)
  assert.equal(read(join(dir, "result")), "")
  const order = lines(join(dir, "order"))
  assert.deepEqual([...order].sort(), waiters.map((w) => w.name).sort())
  assert.deepEqual(order.filter((n) => n.startsWith("N")), ["N1", "N2", "N3", "N4"])
  assert.deepEqual(tickets(dir), [])
})

test("without a holder, new and previous versions started together never overlap", LIMIT, async () => {
  const dir = workdir()
  const body = (n) => `set -C; if ! : > busy 2>/dev/null; then echo overlap-${n} >> result; fi; sleep 0.05; rm -f busy; echo ${n} >> order`
  const names = Array.from({ length: 12 }, (_, i) => (i % 3 === 0 ? `O${i}` : `N${i}`))
  const all = names.map((n) => start(dir, body(n), { script: n.startsWith("O") ? OLD : LOCK }))
  for (const r of all) assert.equal((await r.done).code, 0)
  assert.equal(read(join(dir, "result")), "")
  assert.equal(lines(join(dir, "order")).length, names.length)
  assert.deepEqual(tickets(dir), [])
})
