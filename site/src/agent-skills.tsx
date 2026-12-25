import agentSkillsCopy from "../content/agent-skills.json"
import { SurfaceElement } from "@/lib/surface"
import { pageUrl, type Locale, type SitePage } from "./content"
import { CopyBlock, InlineCode } from "./docs"

type Link = { label: string; href?: string; target?: string }
type AgentSkillSection = {
  id: string
  title: string
  paragraphs: string[]
  bullets?: string[]
  /** A cell is text, or a list of links. */
  table?: { head: string[]; rows: (string | Link[])[][] }
  code?: string
  links?: Link[]
}

function SectionLink({ link, locale }: { link: Link; locale: Locale }) {
  return (
    <a
      href={link.target ? pageUrl(locale, link.target as SitePage["id"]) : link.href}
      target={link.href ? "_blank" : undefined}
      rel={link.href ? "noreferrer" : undefined}
    >
      {link.label}{link.href && <span aria-hidden="true"> ↗</span>}
    </a>
  )
}

/** Text of a cell. A path in it breaks only after "/", so that a folder name stays whole in a narrow table. */
function CellText({ text }: { text: string }) {
  return <>{text.split(/`([^`]+)`/).map((part, index) => index % 2
    ? <code key={index}>{part.split(/(?<=\/)/).map((piece, pieceIndex) => <span key={pieceIndex} className="docs-code-word">{piece}</span>)}</code>
    : part)}</>
}

function SectionTable({ table, labelledBy, locale }: { table: NonNullable<AgentSkillSection["table"]>; labelledBy: string; locale: Locale }) {
  return (
    <div className="docs-props docs-skill-table">
      <table aria-labelledby={labelledBy}>
        <thead><tr>{table.head.map((cell) => <th key={cell} scope="col"><CellText text={cell}/></th>)}</tr></thead>
        <tbody>
          {table.rows.map(([head, ...cells], index) => (
            <tr key={index}>
              <th scope="row"><CellText text={head as string}/></th>
              {cells.map((cell, cellIndex) => (
                <td key={cellIndex}>
                  {typeof cell === "string"
                    ? <CellText text={cell}/>
                    : <ul>{cell.map((link) => <li key={link.label}><SectionLink link={link} locale={locale}/></li>)}</ul>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function AgentSkillsPage({ page, locale }: { page: SitePage; locale: Locale }) {
  const sections = agentSkillsCopy[locale] as AgentSkillSection[]

  return (
    <article className="docs-general docs-skills">
      <p className="section-index">DOCUMENTATION</p>
      <h1>{page[locale].heading}</h1>
      <p className="docs-lead">{page[locale].body}</p>
      <div className="docs-skills-body">
      <SurfaceElement as="nav" group="sidebar" className="border bg-popover shadow-popover" aria-label={locale === "ja" ? "このページ" : "On this page"}>
        <ul>
          {sections.map((section) => (
            <li key={section.id}>
              <a href={"#" + section.id}>{section.title}</a>
            </li>
          ))}
        </ul>
      </SurfaceElement>
      <div>
      {sections.map((section) => (
        <section key={section.id} id={section.id} className="docs-section">
          <h2 id={`${section.id}-title`}>{section.title}</h2>
          {section.paragraphs.map((paragraph) => <p key={paragraph}><InlineCode text={paragraph}/></p>)}
          {section.table && <SectionTable table={section.table} labelledBy={`${section.id}-title`} locale={locale}/>}
          {/* Every copy button is named "Copy"; the group name (the section heading) tells which command it copies. */}
          {section.code && (
            <div role="group" aria-labelledby={`${section.id}-title`}>
              <CopyBlock code={section.code} locale={locale}/>
            </div>
          )}
          {section.bullets && (
            <ul>{section.bullets.map((bullet) => <li key={bullet}><InlineCode text={bullet}/></li>)}</ul>
          )}
          {section.links && (
            <ul>
              {section.links.map((link) => <li key={link.label}><SectionLink link={link} locale={locale}/></li>)}
            </ul>
          )}
        </section>
      ))}
      <p className="docs-back">
        <a href={pageUrl(locale, "docs")}>{locale === "ja" ? "← Docs 一覧へ" : "← All docs"}</a>
      </p>
      </div></div>
    </article>
  )
}
