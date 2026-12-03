import { createRoot } from "react-dom/client"
import { ComponentPreview, type ComponentPreviewProps } from "../src/component-preview"
import { createRef } from "react"
import { ManagedPreview, type ManagedPreviewHandle, type ManagedPreviewProps } from "../src/managed-preview"

const host = document.createElement("div")
host.id = "component-preview-test"
document.body.append(host)
const root = createRoot(host)
declare global { interface Window { __mountComponentPreview?: (props: ComponentPreviewProps) => void } }
window.__mountComponentPreview = (props) => root.render(<ComponentPreview {...props}/>)

const managedHost = document.createElement("div")
managedHost.id = "managed-preview-test"
document.body.append(managedHost)
const managedRoot = createRoot(managedHost)
const managedRef = createRef<ManagedPreviewHandle>()
declare global { interface Window { __mountManagedPreview?: (props: ManagedPreviewProps) => void; __resetManagedPreview?: () => void } }
window.__mountManagedPreview = (props) => managedRoot.render(<ManagedPreview {...props} ref={managedRef}/>)
window.__resetManagedPreview = () => managedRef.current?.reset()
