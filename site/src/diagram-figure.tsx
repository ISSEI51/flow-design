import { base, type Locale } from "./content"
import { scrollDiagramWithArrow } from "./diagram-keyboard"
import "./diagram-figure.css"

export type Diagram = { name: string; titleEn: string; altEn: string; width: number; widthEn: number; height: number; sources: { path: string; altJa: string; captionJa: string }[] }
export const diagramsForSource = (diagrams: Diagram[], source: string): Diagram[] => source ? diagrams.filter((diagram) => diagram.sources.some((entry) => entry.path === source)) : diagrams

export function DiagramFigures({ source, locale, names, diagrams }: { source: string; locale: Locale; names?: string[]; diagrams: Diagram[] }) {
  const selected = diagramsForSource(diagrams, source).filter((diagram) => !names || names.includes(diagram.name))
  if (!selected.length) return null
  return <div className="docs-figures">{selected.map((diagram) => {
    const reference = diagram.sources.find((entry) => entry.path === source) ?? diagram.sources[0]
    const stem = `${base}diagrams/${diagram.name}${locale === "en" ? "-en" : ""}`
    const alt = locale === "ja" ? reference.altJa : diagram.altEn
    return <figure className="docs-diagram" key={diagram.name}>
      <div className="docs-diagram-viewport" tabIndex={0} role="region" aria-label={locale === "ja" ? `${reference.captionJa}の図` : `${diagram.titleEn} diagram`} onKeyDown={scrollDiagramWithArrow}>
        <img className="diagram-light" src={`${stem}-light.svg`} alt={alt} width={locale === "ja" ? diagram.width : diagram.widthEn} height={diagram.height} loading="lazy" decoding="async"/>
        <img className="diagram-dark" src={`${stem}-dark.svg`} alt={alt} width={locale === "ja" ? diagram.width : diagram.widthEn} height={diagram.height} loading="lazy" decoding="async"/>
      </div>
      <figcaption>{locale === "ja" ? reference.captionJa : diagram.titleEn}</figcaption>
    </figure>
  })}</div>
}
