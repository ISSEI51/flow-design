type Page = { id: string }
export function createPageData(pages: Page[]): Promise<(page: Page, locale: string) => Promise<unknown>>
