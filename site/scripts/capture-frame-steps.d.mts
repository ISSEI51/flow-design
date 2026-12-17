import type { Frame, LaunchOptions, Page } from "@playwright/test"

export const demoPassword: string
export const demoAccounts: { flowBusiness: string; initialSetup: string }
export const contractRegistrationFromCustomer: string
export const captureBrowserLanguage: { ja: string; en: string }
export function captureBrowserOptions(locale: "ja" | "en"): LaunchOptions
export function prepareGalleryItem(frame: Frame, id: string): Promise<{ step: string; customer: string } | { details: string } | { step: string; columns: number } | null>
export function shownDate(page: Page, frame: Frame, testId: string): Promise<string>
export function prepareHomeFrame(frame: Frame, locale: "ja" | "en"): Promise<{ closedNotice: string | null; reopen: { disabled: boolean; opacity: string } | null }>
