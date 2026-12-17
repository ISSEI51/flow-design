// scripts/verify/lock.pl（worktree の間で共有する検品の排他ロック）の検品。
// 一時的なディレクトリのロックのファイルで、lock.pl のプロセスを同時に動かす（Playwright は起動しない）。
// 確かめること: 待ったプロセスが到着順に取得すること。待つ間に終わったプロセスの札が後ろを止めないこと。
// 持ち主が終わるとロックが空くこと。待機の上限で札を消すこと。停止した先頭を飛ばすこと。飛ばすのは、ロックの空きが
// 猶予の時間だけ続いた場合だけであること。持ち主は、待つプロセスより長く持っても止められないこと（持つ時間の上限は
// ない）。解放の直後（0.5 秒未満）に次の札のプロセスが取得すること。待つプロセスの記録が、持ち主の PID、コマンドの
// プロセスグループ、取得した時刻、コマンドを示すこと。札の番号の counter を待つ間も待機の上限が効くこと。待つ間に
// シグナルを受けたら、同じシグナルで終わること（呼び出したシェルの script も止まる）。
// 札を知らない以前の版（testdata/lock-before-queue.pl。2026-12-14 の main の 442df0d の lock.pl の写し）と
// 同時に使っても、2 つが同時に持たないこと。
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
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

test("after a release, the next waiter in arrival order starts its command within 0.5 s in at least 7 of 8 hand-overs", LIMIT, async (t) => {
  const dir = workdir()
  // 前のものが持つ間（1.2 秒以上）に、次の札のプロセスが先頭になる。先頭は 0.2 秒ごとに確かめるため、前のコマンドの終了から
  // 次のコマンドの開始までは 0.5 秒未満になる（PR #99 のレビュー：正しい lock.pl で 10 回とも最大 0.283 秒）。マシンの
  // 一時的な遅れの 1 回分として、8 回のうち 1 回までは 0.5 秒以上を許す。
  // 持つ時間は待つプロセスごとに変える（1.2 秒に k/8 秒を足す。k は 0〜7 を並べ替えた順）。先頭も 1 秒ごとにしか確かめない
  // lock.pl では、受け渡しの間隔が 1 秒の周期の中の別々の位置に分かれ、0.5 秒以上が 2 回以上になる（PR #99 のレビューの F-1：
  // 4 通りの起動の間隔で 9 回とも失敗し、毎回 4 回か 5 回が 0.5 秒以上）。持つ時間が同じだと、間隔は周期の同じ位置に
  // 集まり、起動の間隔によっては 8 回すべてが 0.5 秒未満になって、この誤りを見逃した（同じレビューで、起動の間隔を 0.3 秒
  // 延ばすと 2 回とも成功した）。
  // 時刻は shell の組み込みコマンド「:」が作るファイルの更新時刻で取る。perl の起動にかかる時間を間隔に含めない
  const names = ["W1", "W2", "W3", "W4", "W5", "W6", "W7", "W8"]
  const hold = (i) => (1.2 + ((i * 5) % 8) / 8).toFixed(3)
  const { holder, started } = await queueBehindHolder(dir, names.map((n, i) => ({ command: `: > s-${n}; sleep ${hold(i)}; : > e-${n}` })), `${HOLD}; : > e-H`)
  writeFileSync(join(dir, "release"), "")
  for (const r of [holder, ...started]) assert.equal((await r.done).code, 0)
  const at = (f) => statSync(join(dir, f)).mtimeMs / 1000
  const gaps = ["H", ...names.slice(0, -1)].map((prev, i) => Number((at(`s-${names[i]}`) - at(`e-${prev}`)).toFixed(3)))
  t.diagnostic(`seconds from the end of the previous command to the start of the next: ${gaps.join(", ")}`)
  assert.ok(gaps.every((g) => g > 0), `gaps ${gaps.join(", ")}`)
  assert.ok(gaps.filter((g) => g >= 0.5).length <= 1, `gaps ${gaps.join(", ")}`)
})

test("a waiter's record names the holder's pid, the command's process group, start time and command", LIMIT, async () => {
  const dir = workdir()
  const holdCommand = `echo $$ > group; ${HOLD}`
  const { holder, started } = await queueBehindHolder(dir, [{ command: "echo W1 >> order" }], holdCommand)
  const owner = read(join(dir, "verify.lock.owner")).trim()
  const acquired = lines(join(dir, "events.log")).find((l) => l.slice(20).startsWith("lock acquired"))
  writeFileSync(join(dir, "release"), "")
  for (const r of [holder, ...started]) assert.equal((await r.done).code, 0)
  const m = owner.match(/^pid=(\d+) group=(\d+) started=(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) host=\S* worktree=\S* command=(.*)$/)
  assert.ok(m, owner)
  assert.equal(Number(m[1]), holder.proc.pid)
  // コマンド（/bin/sh）は、自分の PID のプロセスグループで実行する
  assert.equal(m[2], read(join(dir, "group")).trim())
  assert.equal(m[4], `/bin/sh -c ${holdCommand}`)
  // 取得した時刻（記録の行の時刻）と 1 秒以内
  assert.ok(Math.abs(Date.parse(m[3].replace(" ", "T")) - Date.parse(acquired.slice(0, 19).replace(" ", "T"))) <= 1000, `${m[3]} / ${acquired}`)
  const line = events(dir).find((e) => e.startsWith("lock waiting 0s"))
  // held by は .owner の内容（改行は空白）
  assert.equal(line.replace(/^lock waiting 0s; ticket \d+, 0 ahead; held by: /, "").trimEnd(), owner)
})

test("when the holder's lock.pl is killed, the record still names the command's process group, which keeps the lock", LIMIT, async () => {
  const dir = workdir()
  const { holder, started } = await queueBehindHolder(dir, [{ command: "echo W1 >> order" }], `echo $$ > group; ${HOLD}`)
  holder.proc.kill("SIGKILL")
  assert.equal((await holder.done).signal, "SIGKILL")
  // lock.pl の PID はもうない。記録の group のプロセスは残り、ロックの記述子を持つ
  const group = Number(read(join(dir, "group")).trim())
  assert.match(read(join(dir, "verify.lock.owner")), new RegExp(`^pid=${holder.proc.pid} group=${group} `))
  assert.throws(() => process.kill(holder.proc.pid, 0))
  process.kill(-group, 0)
  await new Promise((r) => setTimeout(r, 1500))
  assert.equal(read(join(dir, "order")), "", "the waiter took the lock while the command's group held it")
  // グループのコマンドが終わると、待つプロセスが取得する
  writeFileSync(join(dir, "release"), "")
  assert.equal((await started[0].done).code, 0)
  assert.deepEqual(lines(join(dir, "order")), ["W1"])
})

// 札を作る途中で止まった lock.pl の代わりに、counter の flock を release-counter が置かれるまで持つ（最大 60 秒）
async function holdCounter(dir) {
  mkdirSync(join(dir, "verify.lock.queue"))
  const counterHolder = spawn("perl", ["-MFcntl=:flock", "-e",
    'open(my $c, ">>", $ARGV[0]) or die; flock($c, LOCK_EX) or die; open(my $h, ">", $ARGV[1]) or die; close $h; ' +
    'my $i = 0; until (-e $ARGV[2] || $i++ > 1200) { select(undef, undef, undef, 0.05) }',
    join(dir, "verify.lock.queue", "counter"), join(dir, "counter-held"), join(dir, "release-counter")], { stdio: "ignore" })
  procs.push(counterHolder)
  await waitFor("the counter holder", () => existsSync(join(dir, "counter-held")))
}
const counterBusy = (dir) => events(dir).filter((e) => /^lock ticket counter busy \d+s: .*\/verify\.lock\.queue\/counter is locked by another lock\.pl$/.test(e))

test("a waiter whose ticket counter is locked by another process waits under its time limit and records it", LIMIT, async () => {
  const dir = workdir()
  await holdCounter(dir)
  const busy = () => counterBusy(dir).length
  // 上限 2 秒: 1 秒待った時点で記録し、上限に達したらコマンドを実行せずに 75 で終わる
  const limited = start(dir, "echo W1 >> order", { timeout: 2 })
  const r = await Promise.race([limited.done, new Promise((res) => setTimeout(() => res("still waiting"), 7000))])
  assert.notEqual(r, "still waiting", "the wait limit did not apply while the counter was locked")
  assert.equal(r.code, 75)
  assert.match(r.stderr, /timed out after 2s waiting for the ticket counter /)
  assert.deepEqual(counterBusy(dir).map((e) => e.split(":")[0]), ["lock ticket counter busy 1s"])
  assert.ok(events(dir).some((e) => /^lock timeout after 2s waiting for the ticket counter /.test(e)))
  // 上限の前に counter が空けば、札を取り、コマンドを実行する
  const waiter = start(dir, "echo W2 >> order", { timeout: 30 })
  await waitFor("the second waiter's record", () => busy() === 2)
  writeFileSync(join(dir, "release-counter"), "")
  assert.equal((await waiter.done).code, 0)
  assert.deepEqual(lines(join(dir, "order")), ["W2"])
  assert.deepEqual(tickets(dir), [])
})

test("a waiter that finds the ticket counter locked for less than 1 s writes no busy line", LIMIT, async () => {
  // 同時に起動した lock.pl の間では、counter の flock を数ミリ秒待つことがある。止まったプロセスを待つのではないため記録しない
  // （PR #99 のレビューの nit：同時に起動した 10 個が、1 回に 4〜5 行の「busy 0s」を書いた）
  const dir = workdir()
  await holdCounter(dir)
  const waiter = start(dir, "if [ -e release-counter ]; then echo after >> order; else echo before >> order; fi", { timeout: 30 })
  // lock.pl はロックのファイルを開いた直後に counter を試す。そこから 0.3 秒後に counter を空ける
  await waitFor("the waiter's lock file", () => existsSync(join(dir, "verify.lock")))
  await new Promise((r) => setTimeout(r, 300))
  writeFileSync(join(dir, "release-counter"), "")
  assert.equal((await waiter.done).code, 0)
  // コマンドは counter が空いた後に動いた（counter を待った）
  assert.deepEqual(lines(join(dir, "order")), ["after"])
  assert.deepEqual(counterBusy(dir), [])
  assert.deepEqual(tickets(dir), [])
})

test("a signal while waiting ends lock.pl by that signal, so a calling shell script stops too", LIMIT, async () => {
  const dir = workdir()
  const holder = start(dir, HOLD)
  await waitFor("the holder", () => existsSync(join(dir, "verify.lock.owner")))
  // TERM と HUP: 札を消し、同じシグナルで終わる
  for (const [i, sig] of ["SIGTERM", "SIGHUP"].entries()) {
    const w = start(dir, `echo ${sig} >> order`)
    await waitFor(`the ${sig} waiter`, () => waiting(dir) === i + 1)
    w.proc.kill(sig)
    const r = await w.done
    assert.deepEqual([r.code, r.signal], [null, sig])
    assert.deepEqual(tickets(dir), [])
  }
  // INT（端末の Ctrl+C）をシェルの script のプロセスグループに送る。bash は、子がシグナルで終わった場合は自分も止まり、
  // 子が終了コードで終わった場合（以前の 128 + 2）は次のコマンドへ進む
  const script = spawn("bash", ["-c", `perl ${LOCK} ${join(dir, "verify.lock")} 60 ${join(dir, "events.log")} -- true; echo next >> after`],
    { cwd: dir, detached: true, stdio: "ignore" })
  procs.push(script)
  const ended = new Promise((res) => script.on("exit", (code, signal) => res({ code, signal })))
  await waitFor("the script's waiter", () => waiting(dir) === 3)
  process.kill(-script.pid, "SIGINT")
  const r = await ended
  assert.equal(read(join(dir, "after")), "", "the script ran its next command after the interrupted wait")
  assert.deepEqual([r.code, r.signal], [null, "SIGINT"])
  assert.deepEqual(tickets(dir), [])
  assert.deepEqual(events(dir).filter((e) => e.startsWith("lock wait interrupted")).map((e) => e.replace(/\(ticket \d+\)/, "(ticket N)")),
    ["lock wait interrupted by TERM (ticket N)", "lock wait interrupted by HUP (ticket N)", "lock wait interrupted by INT (ticket N)"])
  writeFileSync(join(dir, "release"), "")
  assert.equal((await holder.done).code, 0)
  assert.equal(read(join(dir, "order")), "")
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

test("a waiter skips a stopped head only after the lock stays free for the whole grace period", LIMIT, async () => {
  const dir = workdir()
  const env = { FLOW_VERIFY_LOCK_HEAD_GRACE: "2.5" }
  const { holder, started } = await queueBehindHolder(dir, ["W1", "W2"].map((n) => ({ command: `${STAMP(n)}; echo ${n} >> order`, options: { env } })))
  started[0].proc.kill("SIGSTOP")
  writeFileSync(join(dir, "release"), "")
  assert.equal((await holder.done).code, 0)
  // 1.3 秒の空き（猶予より短い。W2 は 1 秒ごとに確かめるので、少なくとも 1 回は空きを見る）の後、札を使わないプロセスが
  // 3.5 秒持つ。W2 はロックが持たれているのを見て、空きの時間を数え直す
  await new Promise((r) => setTimeout(r, 1300))
  const other = spawn("perl", ["-MFcntl=:flock", "-MTime::HiRes=time,sleep", "-e",
    'open(my $f, ">>", $ARGV[0]) or die; flock($f, LOCK_EX) or die; sleep 3.5; open(my $t, ">>", $ARGV[1]) or die; ' +
    'printf $t "X-end %.3f\n", time; close $t',
    join(dir, "verify.lock"), join(dir, "times")], { stdio: "ignore" })
  procs.push(other)
  await new Promise((res) => other.on("exit", res))
  // 空きが続いて 2.5 秒たってから飛ばす。前の空きを数えていれば、解放の直後（1 秒以内）に飛ばす
  assert.equal((await started[1].done).code, 0)
  const t = stamps(dir)
  assert.ok(t.W2 - t["X-end"] >= 2.0, `W2 started ${(t.W2 - t["X-end"]).toFixed(3)} s after the other holder released the lock`)
  assert.ok(events(dir).some((e) => /^lock skipped 1 ticket\(s\) ahead of ticket \d+: /.test(e)))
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
