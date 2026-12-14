export function galleryStatic(page, locale, pages, base, url, escape) {
  const galleryPages = pages.filter((candidate) => candidate.gallery)
  const image = (item) => `${base}${locale === "en" && item.gallery.imageEn ? escape(item.gallery.imageEn) : `gallery-images/${escape(item.gallery.previewId)}.jpg`}`
  const renderImage = (item, alt, loading = "lazy") => {
    if (item.gallery.previewId !== "reference-app") return `<img src="${image(item)}" alt="${alt}" loading="${loading}">`
    const suffix = locale === "en" ? "-en" : ""
    return `<picture><source media="(prefers-color-scheme: dark)" srcset="${base}images/reference-application-dashboard${suffix}-dark.png"><img src="${image(item)}" alt="${alt}" loading="${loading}" style="display:block;max-width:100%;height:auto"></picture>`
  }
  if (page.id === "gallery") return `<section class="gallery-static"><h2>${locale === "ja" ? "Reference Application と20の画面" : "Reference Application and 20 pages"}</h2><ul>${galleryPages.map((item) => `<li><a href="${url(locale, item)}">${renderImage(item, "")}${escape(item[locale].heading)}</a></li>`).join("")}</ul></section>`
  if (page.gallery) return `<section class="gallery-static">${renderImage(page, escape(page[locale].heading), "eager")}<h2>${locale === "ja" ? "設計の要点" : "Design notes"}</h2><p>${escape(page.gallery.note[locale])}</p><p><a href="${url(locale, pages.find((candidate) => candidate.id === "gallery"))}">${locale === "ja" ? "Gallery に戻る" : "Back to Gallery"}</a></p></section>`
  return ""
}
