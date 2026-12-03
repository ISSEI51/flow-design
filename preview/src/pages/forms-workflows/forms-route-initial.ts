export const FORMS_APP = "#/forms-app"

export type FormsRoute = { page: string; id: string | null; params: URLSearchParams }

const embedPages = new Set(["customers", "customer-new", "customer", "settings", "contract-new", "import"])

/** Read the fixed embed only before the first in-app hash navigation. */
export function formsRouteFromLocation(hash: string, search: string, pathname: string): FormsRoute {
  if (hash === FORMS_APP || hash.startsWith(`${FORMS_APP}?`)) {
    const params = new URLSearchParams(hash.split("?")[1] ?? "")
    return { page: params.get("page") ?? "customers", id: params.get("id"), params }
  }
  const params = new URLSearchParams()
  if (hash === "" && pathname.endsWith("/preview-embed/")) {
    const query = new URLSearchParams(search)
    const page = query.get("page")
    const record = query.get("record")
    const allowedKeys = new Set(["id", "locale", "theme", "page", "record"])
    const uniqueKeys = [...query.keys()].every((key) => allowedKeys.has(key) && query.getAll(key).length === 1)
    if (uniqueKeys && query.get("id") === "forms-app" && ["ja", "en"].includes(query.get("locale") ?? "") && ["light", "dark"].includes(query.get("theme") ?? "") && page && embedPages.has(page) &&
      (page === "customer" ? query.getAll("record").length === 1 && record === "cu-1" : !query.has("record"))) {
      params.set("page", page)
      if (page === "customer") params.set("id", "cu-1")
    }
  }
  return { page: params.get("page") ?? "customers", id: params.get("id"), params }
}
