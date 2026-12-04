import assert from "node:assert/strict"

import { formsRouteFromLocation } from "../../preview/src/pages/forms-workflows/forms-route-initial.ts"

const path = "/flow-design/preview-embed/"
for (const page of ["customers", "customer-new", "settings", "contract-new", "import"]) {
  const route = formsRouteFromLocation("", `?id=forms-app&page=${page}&locale=en&theme=dark`, path)
  assert.equal(route.page, page)
  assert.equal(route.id, null)
}
const customer = formsRouteFromLocation("", "?id=forms-app&page=customer&record=cu-1&locale=ja&theme=light", path)
assert.equal(customer.page, "customer")
assert.equal(customer.id, "cu-1")

for (const query of [
  "?id=forms-app&page=unknown&locale=en&theme=light",
  "?id=forms-app&page=customer&locale=en&theme=light",
  "?id=forms-app&page=customer&record=cu-2&locale=en&theme=light",
  "?id=forms-app&page=customers&page=settings&locale=en&theme=light",
  "?id=forms-app&page=settings&record=cu-1&locale=en&theme=light",
  "?id=unknown&page=settings&locale=en&theme=light",
  "?id=forms-app&page=settings&locale=en&theme=light&src=https://example.invalid/",
  "?id=forms-app&page=settings&locale=en&locale=ja&theme=light",
]) {
  assert.equal(formsRouteFromLocation("", query, path).page, "customers")
}
assert.equal(formsRouteFromLocation("#/forms-app?page=settings", "?id=forms-app&page=customer&record=cu-1&locale=en&theme=light", path).page, "settings")
assert.equal(formsRouteFromLocation("#/forms-app?page=customer-new", "", "/flow-design/preview/").page, "customer-new")
assert.equal(formsRouteFromLocation("#/forms-app-unknown?page=settings", "?id=forms-app&page=customer-new", path).page, "customers")
console.log("Forms route: six fixed initial pages, unknown input, hash priority and standalone hash passed")
