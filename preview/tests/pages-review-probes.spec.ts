import { test, expect } from '@playwright/test'
import { judgePageErrors, startPageErrorRecording, RESIZE_OBSERVER_MESSAGE, type ErrorRecord } from './page-errors'
import { openAppAs, openFromSidebar } from './pages-app-helpers'

const win = (nodeTime: number): ErrorRecord => ({kind:'window-error', message:RESIZE_OBSERVER_MESSAGE, nodeTime, errorIsNull:true, stack:undefined, filename:'', line:0, column:0, overlays:['dialog-content','select-content']})
const pe = (nodeTime: number): ErrorRecord => ({kind:'pageerror', message:RESIZE_OBSERVER_MESSAGE, nodeTime, stack:''})
test('review: RO pairs must be one-to-one', () => {
  const result = judgePageErrors([win(1000), win(2000), pe(1001), pe(1002)], 'webkit', '27.2')
  console.log('REVIEW pairs', JSON.stringify(result))
  expect(result.unexplained).toHaveLength(1)
})
test('review: unknown processing must remain blocked after navigating away and back', async ({page}) => {
  await openAppAs(page,'usr_sato','?route=dashboard.operational')
  const approve = page.locator('[data-testid^=ops-approve-]').first()
  await expect(approve).toBeEnabled()
  const id=(await approve.getAttribute('data-testid'))!.slice('ops-approve-'.length)
  await page.evaluate(()=>window.__fdReference!.control.failNext('applications.decide','network-before',1))
  await approve.click()
  await expect(page.getByTestId(`ops-application-unknown-${id}`)).toBeVisible()
  await openFromSidebar(page,'顧客')
  await openFromSidebar(page,'業務の状況')
  await expect(page.getByTestId(`ops-approve-${id}`)).toHaveCount(0)
  await page.getByTestId(`ops-application-check-${id}`).click()
  const statusCalls=await page.evaluate(()=>window.__fdReference!.control.requests().filter(r=>r.kind==='operations.status').length)
  console.log('REVIEW unknown revisit check calls',statusCalls)
  expect(statusCalls).toBeGreaterThan(0)
})
test('review: Chromium pageerror must not inherit WebKit exemption', () => {
  expect(judgePageErrors([win(1000), pe(1001)], 'chromium', '159').unexplained).toHaveLength(1)
})
test('review: non-null ErrorEvent.error without stack must fail', async ({page}) => {
  const records = await startPageErrorRecording(page)
  await page.goto('/#/button')
  await page.evaluate((message) => {
    for(const slot of ['dialog-content','select-content']) {
      const el=document.createElement('div'); el.dataset.open=''; el.dataset.slot=slot; document.body.append(el)
    }
    window.dispatchEvent(new ErrorEvent('error', {message, error:{message:'product error without stack'}, filename:'', lineno:0, colno:0}))
  }, RESIZE_OBSERVER_MESSAGE)
  await expect.poll(()=>records.filter(r=>r.kind==='window-error').length).toBe(1)
  console.log('REVIEW nonnull', JSON.stringify(records))
  expect(judgePageErrors(records,'chromium','159').failures).toHaveLength(1)
})
test('review: revoked customer permission must hide notification title', async ({page}) => {
  await openAppAs(page, 'usr_tanaka', '?route=data.list')
  await expect(page.getByTestId('app-shell')).toHaveAttribute('data-access','verified')
  const before = await page.evaluate(()=>window.__fdReference!.control.data().notifications.filter(n=>n.userId==='usr_tanaka'&&n.workspaceId==='ws_hq'&&!n.read).length)
  await expect(page.getByTestId('app-notifications-trigger')).toHaveAccessibleName(new RegExp(`${before}`))
  const id = await page.evaluate(()=>{
    const c=window.__fdReference!.control
    const customer=c.data().customers.find(c=>c.workspaceId==='ws_hq'&&!c.restricted)!
    return c.pushNotification({workspaceId:'ws_hq', userId:'usr_tanaka', title:'秘密の顧客名が含まれる通知', target:{kind:'customer',id:customer.id,label:'顧客'}})
  })
  expect(id).not.toBeNull()
  await expect(page.getByTestId('app-notifications-trigger')).toHaveAccessibleName(new RegExp(`${before + 1}`))
  await page.getByTestId('app-notifications-trigger').click()
  await expect(page.getByTestId('app-notifications').getByText('秘密の顧客名が含まれる通知')).toBeVisible()
  await page.evaluate(()=>{
    const c=window.__fdReference!.control
    const roleId=c.data().members.find(m=>m.userId==='usr_tanaka'&&m.workspaceId==='ws_hq')!.roleId
    const role=c.data().roles.find(r=>r.id===roleId)!
    c.setRolePermissions(roleId,role.permissions.filter(p=>p!=='customers.view'))
  })
  await expect(page.getByTestId('data-list-forbidden').or(page.getByText('顧客を閲覧する権限がありません'))).toBeVisible()
  await expect(page.getByTestId('app-shell')).toHaveAttribute('data-access','verified')
  const returned = await page.evaluate(()=>window.__fdReference!.api.notifications.list({userId:'usr_tanaka',workspaceId:'ws_hq'}))
  console.log('REVIEW revoked API', returned.items.map(n=>n.title))
  await expect(page.getByTestId('app-notifications').getByText('秘密の顧客名が含まれる通知')).toHaveCount(0)
  expect(returned.items.some(n=>n.title==='秘密の顧客名が含まれる通知')).toBe(false)
})
