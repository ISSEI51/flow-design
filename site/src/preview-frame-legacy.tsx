import { catalog } from "../../preview/src/catalog"
import { mountPreview } from "./preview-frame-app"
import type { Locale } from "./content"
import type { ComponentType } from "react"

const id = new URLSearchParams(location.hash.slice(1)).get("id")
const entry = catalog.find((item) => item.id === id && !item.hidden && item.category !== "pages")
if (!entry) throw new Error("Unknown preview item")
mountPreview(entry.page as ComponentType<{ locale?: Locale }>)
