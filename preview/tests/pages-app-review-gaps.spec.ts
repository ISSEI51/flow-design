import { expect, test, type Page } from "@playwright/test"
import { openedOverlay } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { openAppAs } from "./pages-app-helpers"
import { createReferenceBackend, type PermissionId, type TargetRef } from "../src/reference"
import { decisionTracker, observeDecisionResets } from "../src/reference/pages/dashboard/decision-tracker"

collectPageErrors(test)
const row = (page: Page, name: string) => page.getByTestId("members-list").getByRole("row").filter({ hasText: name })
const ready = (page: Page) => expect(page.getByTestId("members-count")).toHaveText(/^\d+件$/)

test.describe("Phase 4 missing integration paths", { tag: "@webkit" }, () => {
  test("pending decisions isolate backends, owners and workspaces, survive remounts, and reset with the backend", () => {
    const b = createReferenceBackend({ signedInAs: "usr_sato" })
    observeDecisionResets(b)
    const scope = { userId: "usr_sato", workspaceId: "ws_hq" }
    const tracker = decisionTracker(b, scope)
    tracker.set("app", { operationId: "original", decision: "approved", version: 1, outcome: "unknown" })
    expect(decisionTracker(b, scope).get("app")?.operationId).toBe("original")
    expect(decisionTracker(b, { ...scope, userId: "usr_tanaka" }).entries()).toEqual([])
    expect(decisionTracker(b, { ...scope, workspaceId: "ws_kyushu" }).entries()).toEqual([])
    expect(decisionTracker(createReferenceBackend(), scope).entries()).toEqual([])
    tracker.settle("app", "older")
    expect(tracker.get("app")?.operationId).toBe("original")
    b.control.reset()
    expect(decisionTracker(b, scope).entries()).toEqual([])
  })
  test("notification API rechecks each target kind, required content permissions, and foreign workspaces", async () => {
    const b = createReferenceBackend({ signedInAs: "usr_sato" })
    const scope = { userId: "usr_sato", workspaceId: "ws_hq" }
    const data = b.control.data()
    const role = data.roles.find((r) => r.id === "rol_hq_owner")!
    const permissions = [...role.permissions]
    const customer = data.customers.find((c) => c.workspaceId === "ws_hq" && !c.restricted)!
    const job = data.jobs.find((j) => j.workspaceId === "ws_hq" && j.kind === "import")!
    const member = data.members.find((m) => m.workspaceId === "ws_hq")!
    const app = data.applications.find((a) => a.workspaceId === "ws_hq")!
    const cases: [TargetRef, PermissionId][] = [
      [{ kind: "customer", id: customer.id, label: "秘密" }, "customers.view"],
      [{ kind: "job", id: job.id, jobKind: "import", label: "秘密" }, "imports.run"],
      [{ kind: "member", id: member.id, label: "秘密" }, "members.view"],
      [{ kind: "role", id: role.id, label: "秘密" }, "roles.view"],
      [{ kind: "application", id: app.id, label: "秘密" }, "applications.view"],
      [{ kind: "settings", id: "organization", label: "秘密" }, "settings.org.view"],
    ]
    for (const [target, permission] of cases) {
      const id = b.control.pushNotification({ ...scope, title: "秘密の通知", target })!
      expect(id).toBeTruthy()
      b.control.setRolePermissions(role.id, permissions.filter((p) => p !== permission))
      const item = (await b.api.notifications.list(scope, { limit: 100 })).items.find((n) => n.id === id)!
      expect(item).toMatchObject({ withheld: true, title: "", target: null, groupKey: null })
      expect(JSON.stringify(item)).not.toContain("秘密")
      b.control.setRolePermissions(role.id, permissions)
      expect((await b.api.notifications.list(scope, { limit: 100 })).items.find((n) => n.id === id)!.title).toBe("秘密の通知")
    }
    const id = b.control.pushNotification({ ...scope, title: "秘密の契約", target: cases[0][0], requires: ["contracts.view"] })!
    b.control.setRolePermissions(role.id, permissions.filter((p) => p !== "contracts.view"))
    expect((await b.api.notifications.list(scope, { limit: 100 })).items.find((n) => n.id === id)!.withheld).toBe(true)
    b.control.setRolePermissions(role.id, permissions)
    const foreign = data.customers.find((c) => c.workspaceId !== "ws_hq")!
    expect(b.control.pushNotification({ ...scope, title: "秘密", target: { kind: "customer", id: foreign.id, label: "秘密" } })).toBeNull()
  })
  test("an incomplete bulk response preserves unknown rows and focus when checking cannot reconcile it", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=admin.members")
    await ready(page)
    // The real service executes the operation; only its response is truncated, as a faulty server could do.
    await page.evaluate(() => {
      const api = window.__fdReference!.api.members
      const original = api.bulkChangeRole
      api.bulkChangeRole = async (...args) => {
        const result = await original(...args)
        return result.outcome === "batch" ? { ...result, items: result.items.slice(0, 1) } : result
      }
    })
    await row(page, "高橋 健").getByRole("checkbox").check()
    await row(page, "田中 美咲").getByRole("checkbox").check()
    await page.getByTestId("members-bulk-role").click()
    await page.getByTestId("members-bulk-role-rol_hq_member").click({ scroll: "none" })
    await page.getByTestId("members-bulk-confirm").getByRole("button", { name: "2人のロールを変更" }).click()
    const result = page.getByTestId("members-bulk-result")
    const check = result.getByRole("button", { name: "状態を確認" })
    await expect(check).toBeVisible()
    await check.click()
    await expect(check).toBeFocused()
    await expect(result).toContainText(/確認|不明/)
    expect(await page.evaluate(() => window.__fdReference!.control.requests("members.bulk-change-role").length)).toBe(1)
  })

  test("reauthentication closes back to a usable member control", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=admin.members")
    await ready(page)
    await page.evaluate(() => window.__fdReference!.control.clearRecentAuthentication())
    // Sheet works on both desktop and mobile, including when the row menu is hidden.
    await row(page, "鈴木 一郎").getByRole("button", { name: "鈴木 一郎", exact: true }).click()
    await openedOverlay(page.getByTestId("members-sheet"))
    await page.getByTestId("members-sheet-role").click()
    await page.getByTestId("members-role-option-rol_hq_owner").click()
    await page.getByTestId("members-role-submit").click()
    await expect(page.getByTestId("members-reauth")).toBeVisible()
    await page.getByTestId("members-reauth-input").fill(await page.evaluate(() => window.__fdReference!.demo.password))
    await page.getByTestId("members-reauth-submit").click()
    await expect(page.getByTestId("members-reauth")).toBeHidden()
    await expect(page.getByTestId("members-sheet")).toContainText("所有者")
    await expect(page.getByTestId("members-sheet-role")).toBeFocused()
  })

  test("the first A mutation completes after A to B to A without presenting an old notice", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=admin.members")
    await ready(page)
    await page.evaluate(() => window.__fdReference!.control.hold("members.reactivate"))
    await row(page, "小林 直樹").getByRole("button", { name: "小林 直樹", exact: true }).click()
    await openedOverlay(page.getByTestId("members-sheet"))
    await page.getByTestId("members-sheet-reactivate").click()
    await page.getByTestId("members-confirm").getByRole("button", { name: "利用を再開" }).click()
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBe(1)
    // External workspace switching is allowed while a pending operation owns an overlay.
    await page.getByTestId("reference-verify").evaluate((el) => { (el as HTMLDetailsElement).open = true })
    await page.getByTestId("reference-verify-workspace").selectOption("ws_kyushu", { force: true })
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-workspace", "ws_kyushu")
    await page.getByTestId("reference-verify-workspace").selectOption("ws_hq", { force: true })
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-workspace", "ws_hq")
    await ready(page)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("members.reactivate")
      await c.release()
    })
    await expect(row(page, "小林 直樹")).toContainText("有効")
    await expect(page.getByText("小林 直樹の利用を再開しました")).toHaveCount(0)
    expect(await page.evaluate(() => window.__fdReference!.control.requests("members.reactivate").length)).toBe(1)
  })

  test("an old reauthentication continuation cannot start a mutation after A to B to A", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=admin.members")
    await ready(page)
    await page.evaluate(() => {
      window.__fdReference!.control.clearRecentAuthentication()
      window.__fdReference!.control.hold("auth.reauthenticate")
    })
    await row(page, "鈴木 一郎").getByRole("button", { name: "鈴木 一郎", exact: true }).click()
    await openedOverlay(page.getByTestId("members-sheet"))
    await page.getByTestId("members-sheet-role").click()
    await page.getByTestId("members-role-option-rol_hq_owner").click()
    await page.getByTestId("members-role-submit").click()
    await expect(page.getByTestId("members-reauth")).toBeVisible()
    await page.getByTestId("members-reauth-input").fill(await page.evaluate(() => window.__fdReference!.demo.password))
    await page.getByTestId("members-reauth-submit").click()
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBe(1)
    const before = await page.evaluate(() => window.__fdReference!.control.requests("members.change-role").length)
    await page.getByTestId("reference-verify").evaluate((el) => { (el as HTMLDetailsElement).open = true })
    for (const workspace of ["ws_kyushu", "ws_hq"]) {
      await page.getByTestId("reference-verify-workspace").selectOption(workspace, { force: true })
      await expect(page.getByTestId("app-shell")).toHaveAttribute("data-workspace", workspace)
      await ready(page)
    }
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("auth.reauthenticate")
      await c.release()
    })
    await expect(page.getByTestId("members-reauth")).toHaveCount(0)
    await expect(row(page, "鈴木 一郎")).toContainText("管理者")
    expect(await page.evaluate(() => window.__fdReference!.control.requests("members.change-role").length)).toBe(before)
  })
})
