import { createServer } from "vite"
import { resolve } from "node:path"

const vite = await createServer({ configFile: false, root: process.cwd(), resolve: { alias: { "@": resolve("registry") } }, server: { middlewareMode: true, hmr: false, ws: false } })
const originalWindow = globalThis.window
globalThis.window = { setTimeout, clearTimeout }
try {
  const server = await vite.ssrLoadModule("/preview/src/data/forms-workflows/server.ts")
  const importer = await vite.ssrLoadModule("/preview/src/data/forms-workflows/import-data.ts")
  server.formsServer.latency.check = 0
  server.formsServer.latency.import = 0
  const mapping = { "col-0": "code", "col-1": "company", "col-2": "email" }
  const rows = [["C-0001", "Example", "valid@example.com"], ["bad", "", "bad@"]]
  const ja = await importer.validateRows(rows, mapping)
  const en = await importer.validateRows(rows, mapping, undefined, "en")
  const duplicateJa = await server.checkCustomerCode("C-0001")
  const duplicateEn = await server.checkCustomerCode("C-0001", { locale: "en" })
  const seatsJa = await server.checkSeats("light", "11")
  const seatsEn = await server.checkSeats("light", "11", { locale: "en" })
  server.formsServer.importMode = "fail"
  const target = [{ row: 2, values: { code: "C-2000" }, state: "valid" }]
  const failedJa = await importer.runImport(target, { policy: "skip" })
  const failedEn = await importer.runImport(target, { policy: "skip", locale: "en" })
  server.formsServer.importMode = "partial"
  const conflictEn = await importer.runImport([{ ...target[0], row: 6 }], { policy: "skip", locale: "en" })
  const shape = (result) => result.plan.map(({ row, values, state, duplicateOf }) => ({ row, values, state, duplicateOf }))
  const checks = {
    sameValidation: JSON.stringify(shape(ja)) === JSON.stringify(shape(en)) && JSON.stringify(ja.issues.map(({ row, state }) => ({ row, state }))) === JSON.stringify(en.issues.map(({ row, state }) => ({ row, state }))),
    japaneseValidation: ja.issues.some(({ message }) => message.includes("顧客コード")) && ja.issues.some(({ message }) => message.includes("メールアドレス")),
    englishValidation: en.issues.some(({ field, message }) => field === "Customer code" && message.includes("valid customer code")) && en.issues.some(({ field, message }) => field === "Email address" && message.includes("valid email address")) && en.issues.every(({ field, fix }) => !/[ぁ-んァ-ン一-龯]/.test(`${field}${fix}`)),
    duplicate: duplicateJa.includes("登録済み") && duplicateEn.includes("already registered") && duplicateEn.includes("C-0001"),
    seats: seatsJa.includes("10 人") && seatsEn.includes("Light (¥9,800/month)") && seatsEn.includes("10 users"),
    importReason: failedJa.rows[0].reason === "サーバーで処理できませんでした" && failedEn.rows[0].reason === "The server could not process this row" && failedJa.rows[0].outcome === failedEn.rows[0].outcome,
    importConflict: conflictEn.rows[0].reason === "Another user registered the same customer code at the same time" && conflictEn.rows[0].outcome === "failed",
  }
  console.log(checks)
  if (Object.values(checks).some((passed) => !passed)) process.exitCode = 1
} finally {
  globalThis.window = originalWindow
  await vite.close()
}
