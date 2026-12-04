import type { NavGroup, NavItem, NavLinkItem } from "@/patterns/sidebar-nav"
import { structureLabels } from "../../data/app-structure"
import type { PreviewLocale } from "../../preview-locale"

const englishLabels: Record<string, string> = {
  home: "Home",
  leads: "Leads",
  customers: "Customers",
  deals: "Deals",
  quotes: "Quotes",
  contracts: "Contracts",
  renewals: "Contracts nearing renewal",
  cancellations: "Cancellation requests",
  invoices: "Invoices",
  payments: "Payments",
  reports: "Reports",
  "sales-report": "Sales report",
  "contract-report": "Contract trends",
  settings: "Settings",
  "customer-new": "Add customer",
}

const longEnglishLabels: Record<string, string> = {
  ...englishLabels,
  leads: "Leads and inquiry management",
  customers: "Customers and account contacts",
  deals: "Deals and opportunities in progress",
  renewals: "Contracts renewing within 30 days",
  "sales-report": "Sales report by team and owner",
}

const otherLabels: Record<string, string> = {
  "営業": "Sales",
  "請求": "Billing",
  "進行中 18 件": "18 in progress",
  "契約の一覧": "All contracts",
}

export function localizedStructureLabels(long: boolean, locale: PreviewLocale) {
  return locale === "en" ? long ? longEnglishLabels : englishLabels : structureLabels(long)
}

function translateLabel(label: string) {
  return otherLabels[label] ?? label
}

export function localizedStructureNav(groups: NavGroup[], locale: PreviewLocale): NavGroup[] {
  if (locale === "ja") return groups
  const short = structureLabels(false)
  const long = structureLabels(true)
  const translated = (id: string, fallback: string) =>
    fallback === long[id] ? longEnglishLabels[id] ?? fallback : fallback === short[id] ? englishLabels[id] ?? fallback : translateLabel(fallback)
  return groups.map((group) => ({
    ...group,
    label: group.label ? translateLabel(group.label) : undefined,
    items: group.items.map((item) => ({
      ...item,
      label: translated(item.id, item.label),
      ...(item.badgeLabel ? { badgeLabel: translateLabel(item.badgeLabel) } : {}),
      ...(item.pageLabel ? { pageLabel: translateLabel(item.pageLabel) } : {}),
      ...(item.children ? {
        childItemsLabel: `Items under ${translated(item.id, item.label)}`,
        children: item.children.map((child) => ({ ...child, label: translated(child.id, child.label) })),
      } : {}),
    })) as NavItem[],
  }))
}

export function localizedSettingsItem(item: NavLinkItem, locale: PreviewLocale): NavLinkItem {
  return locale === "en" ? { ...item, label: englishLabels.settings } : item
}
