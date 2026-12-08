// Keep the parent URL conversion and child initial route aligned with the fixed embed allowlist.
const shellPages: Record<string, Set<string>> = {
  header: new Set(["reservations", "customers", "staff"]),
  hybrid: new Set(["leads", "customers", "deals", "quotes", "contracts", "renewals", "cancellations", "invoices", "payments", "sales-report", "contract-report", "settings"]),
  bottom: new Set(["home", "explore", "bookings", "account"]),
}

export function allowedShellPage(type: string | null, page: string | null) {
  return type !== null && page !== null && shellPages[type]?.has(page) === true
}
