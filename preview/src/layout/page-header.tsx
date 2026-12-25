// サイトの Docs に埋め込んだプレビュー（site/src/preview-frame-app.tsx が #preview-root に描画する）では、
// Docs のページが、同じ名前（h1）と分類（パンくずリスト）を、プレビューの直前に示している。
// Pattern と Glass（分類は Foundation）の資料のページは、分類を繰り返さず、名前は支援技術のための見出しとしてだけ残す（README 原則 04）。
// 単独のプレビュー（preview/index.html）と SSR では、これまでどおり表示する。
function embeddedInDocs(eyebrow: string) {
  return (eyebrow.startsWith("Patterns") || eyebrow === "Foundation") && typeof document !== "undefined" && document.getElementById("preview-root") !== null
}

export function PageHeader({ name, lead, eyebrow = "Components" }: { name: string; lead: string; eyebrow?: string }) {
  if (embeddedInDocs(eyebrow)) {
    return (
      <header className="mb-16">
        <h1 className="sr-only">{name}</h1>
        <p className="max-w-[40rem] text-body text-muted-foreground">{lead}</p>
      </header>
    )
  }
  return (
    <header className="mb-16">
      <p className="text-caption text-muted-foreground">{eyebrow}</p>
      <h1 className="mt-2 text-page-title">{name}</h1>
      <p className="mt-4 max-w-[40rem] text-body text-muted-foreground">{lead}</p>
    </header>
  )
}
