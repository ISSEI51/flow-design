import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { preferredLanguage } from "../../site/scripts/preferred-language.mjs"

const dist = resolve("site/dist")
// GitHub Pages sends this file for every address without a file. An address that lacks only the language, for example /flow-design/docs/glass/,
// leads to the page in the preferred language. The list holds the pages that exist, and none of them starts with a language, so an address
// that does not exist stays here and there is no loop. The text is hidden meanwhile. It appears when the page has not loaded after 5 seconds
// (no answer, or the reader stopped loading).
// The browser stops reading this page when the redirect starts, so the redirect waits until the text and the links have been read.
const paths = JSON.parse(await readFile("site/content/pages.json", "utf8")).map((page) => page.path).filter(Boolean)
const redirect = `<script>{const path=location.pathname.replace(/^\\/flow-design\\//,'').replace(/\\/(index\\.html)?$/,'');if(${JSON.stringify(paths)}.includes(path)){document.documentElement.hidden=true;setTimeout(()=>{document.documentElement.hidden=false},5000);${preferredLanguage}addEventListener('DOMContentLoaded',()=>location.replace('/flow-design/'+language+'/'+path+'/'+location.search+location.hash))}}</script>`
const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">${redirect}<title>Page not found | Flow Design</title><style>html{color-scheme:light dark}body{margin:0;font:1rem/1.6 system-ui,sans-serif}main{max-width:40rem;margin:10vh auto;padding:2rem}a{color:inherit;text-underline-offset:.2em}</style></head><body><main><h1>Page not found</h1><p>The requested page does not exist.</p><p><a href="/flow-design/en/">English home</a> · <a href="/flow-design/ja/">日本語ホーム</a></p></main></body></html>`
await writeFile(resolve(dist, "404.html"), html)
console.log("Prepared GitHub Pages 404.html")
