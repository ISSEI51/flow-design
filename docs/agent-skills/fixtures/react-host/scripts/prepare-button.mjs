import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const appPath = join(root, "src/App.tsx")
const cssPath = join(root, "src/index.css")
const originalApp = readFileSync(appPath, "utf8")
const originalCss = readFileSync(cssPath, "utf8")
const oldButton = "<button onClick={send}>OK</button>"
const oldCss = '@import "shadcn/tailwind.css";'
if (!originalApp.includes(oldButton) || !originalCss.includes(oldCss) || originalApp.includes('from "./flow-design/components/ui/button"')) {
  throw Error("prepare:button requires a fresh, unmodified fixture copy")
}

execFileSync(process.execPath, [join(root, "node_modules/shadcn/dist/index.js"), "add", "-y", "@flow-design/button"], { cwd: root, stdio: "inherit" })
writeFileSync(appPath, 'import { Button } from "./flow-design/components/ui/button"\n' + originalApp.replace(oldButton, "<Button onClick={send}>OK</Button>"))
writeFileSync(cssPath, originalCss.replace(oldCss, `${oldCss}\n@import "./flow-design/foundation/theme.css";`))
console.log("Prepared A with the installed fixed Registry Button and foundation theme.")
