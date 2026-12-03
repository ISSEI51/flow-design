const sections = ["added", "improved", "fixed", "breaking", "migration", "security"]

export function validateReleaseNotes(value, itemNames) {
  if (!value || typeof value !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(value.date ?? "")) throw new Error("Release notes require an ISO publication date")
  if (!Array.isArray(value.affectedItems) || value.affectedItems.some((name) => !itemNames.has(name))) throw new Error("Release notes contain an unknown affected item")
  for (const section of sections) {
    if (!value[section] || !Array.isArray(value[section].ja) || !Array.isArray(value[section].en)) throw new Error(`Release notes require ja/en ${section}`)
    for (const locale of ["ja", "en"]) if (value[section][locale].some((line) => typeof line !== "string" || !line.trim())) throw new Error(`Release notes contain an empty ${section}.${locale} line`)
  }
}

export function renderReleaseNotes(version, value) {
  const headings = {
    ja: { added: "追加", improved: "改善", fixed: "不具合修正", breaking: "互換性のない変更", migration: "移行方法", security: "重要な安全性の修正" },
    en: { added: "Added", improved: "Improved", fixed: "Fixed", breaking: "Breaking changes", migration: "Migration", security: "Important security fixes" },
  }
  const lines = [`# Flow Design ${version}`, "", `Published: ${value.date}`, "", `Affected Registry items: ${value.affectedItems.join(", ") || "none"}`]
  for (const locale of ["ja", "en"]) {
    lines.push("", `## ${locale === "ja" ? "日本語" : "English"}`)
    for (const section of sections) {
      lines.push("", `### ${headings[locale][section]}`, "")
      lines.push(...(value[section][locale].length ? value[section][locale].map((line) => `- ${line}`) : ["- —"]))
    }
  }
  return `${lines.join("\n")}\n`
}
