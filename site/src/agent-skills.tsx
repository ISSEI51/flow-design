import agentSkillsCopy from "../content/agent-skills.json"
import { pageUrl, type Locale, type SitePage } from "./content"
import { CopyBlock, InlineCode } from "./docs"

type AgentSkillSection = {
  id: string
  title: string
  paragraphs: string[]
  bullets?: string[]
  blocks?: { caption: string; code: string }[]
  code?: string
  links?: { label: string; href?: string; target?: string }[]
}

export default function AgentSkillsPage({ page, locale }: { page: SitePage; locale: Locale }) {
  const sections: AgentSkillSection[] = agentSkillsCopy[locale]

  return (
    <article className="docs-general">
      <p className="section-index">DOCUMENTATION</p>
      <h1>{page[locale].heading}</h1>
      <p className="docs-lead">{page[locale].body}</p>
      <nav aria-label={locale === "ja" ? "このページ" : "On this page"}>
        <ul>
          {sections.map((section) => (
            <li key={section.id}>
              <a href={"#" + section.id}>{section.title}</a>
            </li>
          ))}
        </ul>
      </nav>
      {sections.map((section) => (
        <section key={section.id} id={section.id} className="docs-section">
          <h2 id={`${section.id}-title`}>{section.title}</h2>
          {section.paragraphs.map((paragraph) => <p key={paragraph}><InlineCode text={paragraph}/></p>)}
          {section.bullets && (
            <ul>{section.bullets.map((bullet) => <li key={bullet}><InlineCode text={bullet}/></li>)}</ul>
          )}
          {/* Every copy button is named "Copy"; the group name (section and block heading) tells which command it copies. */}
          {section.blocks?.map((block, index) => (
            <div key={block.caption} role="group" aria-labelledby={`${section.id}-title ${section.id}-block-${index}`}>
              <h3 id={`${section.id}-block-${index}`}>{block.caption}</h3>
              <CopyBlock code={block.code} locale={locale}/>
            </div>
          ))}
          {section.code && <CopyBlock code={section.code} locale={locale}/>}
          {section.links && (
            <ul>
              {section.links.map((link) => (
                <li key={link.label}>
                  <a
                    href={link.target ? pageUrl(locale, link.target as SitePage["id"]) : link.href}
                    target={link.href ? "_blank" : undefined}
                    rel={link.href ? "noreferrer" : undefined}
                  >
                    {link.label}{link.href && <span aria-hidden="true"> ↗</span>}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      <p className="docs-back">
        <a href={pageUrl(locale, "docs")}>{locale === "ja" ? "← Docs 一覧へ" : "← All docs"}</a>
      </p>
    </article>
  )
}
