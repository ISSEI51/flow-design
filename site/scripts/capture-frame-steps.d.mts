import type { Frame } from "@playwright/test"

export const demoPassword: string
export const demoAccounts: { flowBusiness: string; initialSetup: string }
export const contractRegistrationFromCustomer: string
export function prepareGalleryItem(frame: Frame, id: string): Promise<{ step: string; customer: string } | null>
export function prepareHomeFrame(frame: Frame, locale: "ja" | "en"): Promise<{ closedNotice: string | null; reopen: { disabled: boolean; opacity: string } | null }>
