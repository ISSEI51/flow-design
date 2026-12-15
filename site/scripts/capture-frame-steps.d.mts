import type { Frame } from "@playwright/test"

export const demoPassword: string
export const demoAccounts: { flowBusiness: string; initialSetup: string }
export function prepareGalleryItem(frame: Frame, id: string): Promise<null>
export function prepareHomeFrame(frame: Frame, locale: "ja" | "en"): Promise<{ closedNotice: string | null; reopen: { disabled: boolean; opacity: string } | null }>
