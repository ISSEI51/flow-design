import { createRoot } from "react-dom/client"
import { ComponentPreview, type ComponentPreviewProps } from "../src/component-preview"

const host = document.createElement("div")
host.id = "component-preview-test"
document.body.append(host)
const root = createRoot(host)
declare global { interface Window { __mountComponentPreview?: (props: ComponentPreviewProps) => void } }
window.__mountComponentPreview = (props) => root.render(<ComponentPreview {...props}/>)
