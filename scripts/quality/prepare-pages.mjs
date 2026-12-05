import { writeFile } from "node:fs/promises"
import { resolve } from "node:path"

const dist = resolve("site/dist")
const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Page not found | Flow Design</title><style>html{color-scheme:light dark}body{margin:0;font:1rem/1.6 system-ui,sans-serif}main{max-width:40rem;margin:10vh auto;padding:2rem}a{color:inherit;text-underline-offset:.2em}</style></head><body><main><h1>Page not found</h1><p>The requested page does not exist.</p><p><a href="/flow-design/en/">English home</a> · <a href="/flow-design/ja/">日本語ホーム</a></p></main></body></html>`
await writeFile(resolve(dist, "404.html"), html)
console.log("Prepared GitHub Pages 404.html")
