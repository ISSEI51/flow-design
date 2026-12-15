// Steps that the capture scripts take inside the managed preview frame before a screenshot: capture-gallery.mjs (the Gallery
// listing images) and capture-home.mjs (the Home PNGs). They are kept here so that site/tests/capture-frame-steps.spec.ts runs
// the same steps against the built site. `frame` is a Playwright Frame of the managed preview iframe.

export const demoPassword = "flow-demo-2026"
export const demoAccounts = { flowBusiness: "hanako.sato@example.com", initialSetup: "aoi.nakamura@example.com" }
// Multi-step Registration opened from a customer's detail. The preview's router reads the destination from the frame's hash
// (the Reference Application's customer detail links to the same route).
export const contractRegistrationFromCustomer = "#/pages-contract-registration?route=workflow.contract-registration&customerId=cus_0002"

// The published preview starts signed out. The capture signs in through its normal form.
async function signIn(frame, email) {
  await frame.waitForFunction(() => window.__fdReference !== undefined)
  await frame.getByTestId("sign-in-email").fill(email)
  await frame.getByTestId("sign-in-password").fill(demoPassword)
  await frame.getByTestId("sign-in-submit").click()
}

/** The state of the Page that a Gallery listing image shows, for the items that do not show the Page's first screen as it opens. */
export async function prepareGalleryItem(frame, id) {
  if (id === "reference-app") {
    await signIn(frame, demoAccounts.flowBusiness)
    await frame.getByTestId("app-shell").waitFor({ state: "visible", timeout: 10_000 })
    await frame.getByTestId("strategic-metric-mrr").locator("data").waitFor({ state: "visible", timeout: 10_000 })
  }
  if (id === "pages-initial-setup") {
    // The existing no-workspace account.
    await signIn(frame, demoAccounts.initialSetup)
    await frame.getByTestId("initial-setup").waitFor({ state: "visible", timeout: 10_000 })
    await frame.getByTestId("initial-setup-name").waitFor({ state: "visible", timeout: 10_000 })
  }
  if (id === "pages-contract-registration") {
    // Opened on its own, the Page shows only the customer search, and 54% of the listing image was blank. Opened from a customer
    // (registry/pages/workflows/multi-step-registration.tsx), the customer step is complete and the Page starts at the contract
    // step with its 4 fields: plan, extra seats, contract term, and start date.
    await frame.waitForFunction(() => window.__fdReference !== undefined)
    await frame.getByTestId("registration-heading").waitFor({ state: "visible", timeout: 10_000 })
    await frame.evaluate((hash) => { window.location.hash = hash }, contractRegistrationFromCustomer)
    for (const field of ["registration-customer-name", "registration-extraSeats", "registration-startDate"]) await frame.getByTestId(field).waitFor({ state: "visible", timeout: 10_000 })
    return { step: (await frame.getByTestId("registration-heading").innerText()).trim(), customer: (await frame.getByTestId("registration-customer-name").innerText()).trim() }
  }
  return null
}

/**
 * The Reference Application as the Home PNGs show it: signed in on the Strategic Dashboard, with the getting-started completion
 * notice closed (as in the earlier Home captures) and the header's "Getting started" button enabled again, scrolled to the top,
 * and with the fonts loaded.
 * Returns the closed notice's heading and the state of the header's "Getting started" button when the steps end.
 */
export async function prepareHomeFrame(frame, locale) {
  await signIn(frame, demoAccounts.flowBusiness)
  await frame.getByTestId("app-shell").waitFor({ state: "visible", timeout: 10_000 })
  await frame.getByTestId("strategic-metric-mrr").locator("data").waitFor({ state: "visible", timeout: 10_000 })
  const notice = frame.getByRole("heading", { name: locale === "ja" ? /準備が完了しました$/ : / complete$/ })
  let closedNotice = null
  if (await notice.isVisible()) {
    closedNotice = (await notice.innerText()).trim()
    await notice.locator("xpath=ancestor::div[2]").getByRole("button", { name: locale === "ja" ? "閉じる" : "Close", exact: true }).click()
    await notice.waitFor({ state: "hidden", timeout: 5_000 })
  }
  await frame.locator('[aria-busy="true"]').first().waitFor({ state: "hidden", timeout: 10_000 })
  // Closing the notice saves the checklist's visibility. While that save runs (220-270 ms in the PR #94 review), the header's
  // "Getting started" button is disabled (data-disabled) at opacity 0.5, and 7 of the 8 Home PNGs of 2026-12-15 showed that state.
  await frame.waitForFunction(() => {
    const button = document.querySelector('[data-testid="getting-started-reopen"]')
    return button !== null && !button.hasAttribute("data-disabled") && getComputedStyle(button).opacity === "1"
  }, null, { timeout: 10_000, polling: 50 })
  await frame.evaluate(async () => {
    window.scrollTo(0, 0)
    for (const element of document.querySelectorAll("*")) if (element.scrollTop) element.scrollTop = 0
    await document.fonts.ready
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
  const reopen = await frame.evaluate(() => {
    const button = document.querySelector('[data-testid="getting-started-reopen"]')
    return button ? { disabled: button.hasAttribute("data-disabled"), opacity: getComputedStyle(button).opacity } : null
  })
  return { closedNotice, reopen }
}
