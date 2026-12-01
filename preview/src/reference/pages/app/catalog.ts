import type { PagesCatalogEntry } from "../catalog-types"
import { ReferenceApplication } from "./reference-app"

// Reference Application（08）。20 種類の Page を、1 つの模擬のバックエンドで接続する
export const appPages: PagesCatalogEntry[] = [{ id: "reference-app", name: "Reference Application", page: ReferenceApplication, fullscreen: true }]
