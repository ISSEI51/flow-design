export function packageNameFromModule(id: string): string | null
export function renderRuntimeNotices(packageNames: Iterable<string>): Promise<{ entries: { name: string; version: string; declaredLicense: string; files: string[] }[]; notice: string; manifest: string }>
export function writeRuntimeNotices(dist: string, packageNames: Iterable<string>): Promise<{ name: string; version: string; declaredLicense: string; files: string[] }[]>
