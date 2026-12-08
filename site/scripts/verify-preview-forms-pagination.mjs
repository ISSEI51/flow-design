import assert from "node:assert/strict"
import { resolve } from "node:path"

import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"

const vite = await createServer({
  configFile: false,
  root: process.cwd(),
  resolve: { alias: { "@": resolve("registry") } },
  server: { middlewareMode: true, hmr: false, ws: false },
})

try {
  const { PreviewLocaleProvider } = await vite.ssrLoadModule("/preview/src/preview-locale.tsx")
  const { ToastProvider } = await vite.ssrLoadModule("/registry/components/ui/toast.tsx")
  const { AppShell } = await vite.ssrLoadModule("/registry/patterns/app-shell.tsx")
  const { CustomersScreen, customerPageSizeOptions } = await vite.ssrLoadModule("/preview/src/pages/forms-workflows/forms-customers.tsx")
  const nav = { linkProps: (href) => ({ href }), navigate() {} }
  const render = (locale) => renderToStaticMarkup(
    React.createElement(PreviewLocaleProvider, { locale },
      React.createElement(ToastProvider, null,
        React.createElement(AppShell, null,
          React.createElement(CustomersScreen, { nav, ws: "hq", restore: false }))))
  )
  const pagination = (html) => {
    const start = html.indexOf('data-slot="pagination-controls"')
    assert.notEqual(start, -1)
    return html.slice(start, start + 4000)
  }
  const japanese = pagination(render("ja"))
  const english = pagination(render("en"))

  assert.deepEqual([...customerPageSizeOptions], [5, 20])
  assert.match(japanese, /aria-label="顧客のページ送り"/)
  assert.match(japanese, /data-slot="pagination-page-size"[\s\S]*?>表示件数<\/span>/)
  assert.match(japanese, /data-slot="select-value"[^>]*>5件<\/span>/)
  assert.match(english, /aria-label="Customer pages"/)
  assert.match(english, /data-slot="pagination-page-size"[\s\S]*?>Rows per page<\/span>/)
  assert.match(english, /data-slot="select-value"[^>]*>5 rows<\/span>/)
  assert.doesNotMatch(english, /data-slot="select-value"[^>]*>5件<\/span>/)
  console.log("Forms Customers pagination SSR: Japanese 5件, English 5 rows, and 5/20 page-size choices passed")
} finally {
  await vite.close()
}
