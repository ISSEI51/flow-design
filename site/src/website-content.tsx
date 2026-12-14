import { base, pageUrl, type Locale } from "./content"
import { DiagramFigures } from "./diagram-figure"
import { scrollDiagramWithArrow } from "./diagram-keyboard"
import foundationDiagrams from "../content/diagrams-foundation.json"

// The public paths are symlinks to the established repository diagrams.
const journeyImage = (locale: Locale, theme: "light" | "dark") => `${base}diagrams/journey${locale === "en" ? "-en" : ""}-${theme}.svg`

const words = {
  ja: {
    journey: ["目的", "理解", "判断", "行動", "ゴール"],
    journeyTitle: "目的からゴールまで、ひとつの流れとして考える。",
    journeyBody: "情報を理解し、次を判断し、行動する。その順序から画面を設計します。",
    journeyCaption: "目的、理解、判断、行動、ゴールをつなぐ Flow Design の図。",
    journeyAlt: "目的から、状況を理解し、次を判断して行動し、ゴールに進む流れ。",
    journeyDiagramLabel: "目的からゴールまでの図",
    journeyScrollHint: "図は左右にスクロールできます。",
    realTitle: "実際の画面で確かめる。",
    realBody: "Reference Application は、20 種類の Reference Pages を接続した検証用アプリケーションです。画面には模擬データを使用しています。",
    realCaption: "Reference Application / 事業の状況。既存プレビューから撮影した検証用画面。",
    realLink: "Gallery を見る",
    layersTitle: "思想を実装までつなぐ、4つの層。",
    layerText: ["設計原則とトークン", "操作を支える部品", "共通する画面の使い方", "目的を持つ完成画面"],
    browseTitle: "必要なところから見ていく。",
    browse: ["Components", "Patterns", "Pages"],
    browseText: ["基本の部品", "繰り返す操作", "完成した画面"],
    startTitle: "Flow Design を使い始める。",
    startBody: "設計思想を確認し、技術構成と実装例を読む。導入用 Registry は公開準備中です。",
    startLink: "Get Started",
    repoLink: "GitHub でソースを見る",
    principleTitle: "8つの設計原則",
    aestheticTitle: "8つの美的基準",
    stepsTitle: "8つの設計ステップ",
    avoidTitle: "11の避けるべきパターン",
    source: "詳しい説明を README で読む",
  },
  en: {
    journey: ["Purpose", "Understand", "Decide", "Act", "Goal"],
    journeyTitle: "Design the entire path to a goal.",
    journeyBody: "Arrange information in the order people understand it, make a decision, and act.",
    journeyCaption: "From a person's purpose to the outcome they want to achieve.",
    journeyAlt: "Five stages: purpose, understanding the situation, deciding what to do next, acting without friction, and achieving the goal.",
    journeyDiagramLabel: "Journey diagram",
    journeyScrollHint: "Scroll horizontally to see the full diagram.",
    realTitle: "See the system in a working screen.",
    realBody: "Reference Application connects 20 reference pages in a test application. The screen uses simulated data.",
    realCaption: "Reference Application / Business overview. Captured from the existing test preview.",
    realLink: "Explore the gallery",
    layersTitle: "Four layers connect ideas to implementation.",
    layerText: ["Principles and tokens", "Components for interaction", "Reusable interaction patterns", "Complete pages for real tasks"],
    browseTitle: "Start with what you need.",
    browse: ["Components", "Patterns", "Pages"],
    browseText: ["Building blocks", "Common interactions", "Complete screens"],
    startTitle: "Get started with Flow Design.",
    startBody: "Explore the philosophy, architecture, and working examples. Registry distribution is in preparation.",
    startLink: "Get Started",
    repoLink: "View the source on GitHub",
    principleTitle: "Eight design principles",
    aestheticTitle: "Eight aesthetic standards",
    stepsTitle: "Eight design steps",
    avoidTitle: "Eleven patterns to avoid",
    source: "Read the full explanation in the README",
  },
} as const

const layers = ["Foundation", "Components", "Patterns", "Pages"]
function JourneyHeading({ locale }: { locale: Locale }) {
  return locale === "ja"
    ? <>{["目的から", "ゴールまで、", "ひとつの流れとして", "考える。"].map((part) => <span className="heading-phrase" key={part}>{part}</span>)}</>
    : <>{words.en.journeyTitle}</>
}
const principles = [
  ["考えなくてもわかる", "Make understanding effortless", "理解や判断に必要な負荷を減らし、必要な情報を必要なときに示す。", "Reduce the work needed to understand and decide. Show information when it is needed."],
  ["すべてに理由がある", "Give every decision a reason", "ユーザーの目的から構造を決め、設計判断の理由を明確にする。", "Start from the person's goal and make the reason for each design decision clear."],
  ["考える順に並べる", "Follow the order people think", "目的に向かう理解、判断、行動の順に情報を示す。", "Present information in the order people understand, decide, and act."],
  ["意味のない要素を置かない", "Remove elements without a purpose", "説明を繰り返さず、理解や行動に役立つものだけを置く。正確でも判断を変えない説明は置かない。", "Avoid repeating explanations. Keep elements that help people understand or act. Leave out accurate details that do not change a decision."],
  ["普段の言葉で伝える", "Use familiar words", "一般的な言葉を選び、操作の結果がわかる名前を付ける。", "Use plain language and name actions by what they do."],
  ["慣れた形と言葉を使う", "Use familiar forms and language", "広く知られた操作と表現を使い、同じ意味には同じ言葉を使う。", "Use familiar interactions and consistent words for the same meaning."],
  ["少ない負荷で目的に届く", "Reach goals with less effort", "クリック数だけでなく、待ち時間や覚えておくことを含む総負荷を減らす。", "Reduce the total effort to reach a goal, including waiting and things to remember."],
  ["必要なものは削らない", "Keep what people need", "安全性、実用性、アクセシビリティを見た目のために削らない。結果、権限、金額、データに関わる情報は、文言を減らすときも残す。", "Keep safety, usefulness, and accessibility even when simplifying the interface. Keep results, permissions, amounts, and data integrity when reducing text."],
] as const
const aesthetics = [
  ["静けさと上品さ", "Quiet elegance"], ["豊かな余白", "Generous space"],
  ["区切りは余白から", "Use space before borders"], ["大胆な文字の強弱", "Clear typographic contrast"],
  ["柔らかな形", "Soft geometry"], ["意図のある色", "Intentional color"],
  ["リズムとバランス", "Rhythm and balance"], ["自然な動き", "Natural motion"],
] as const
const steps = [
  ["目的", "Purpose"], ["ユーザー", "People"], ["構造", "Structure"], ["順序", "Sequence"],
  ["操作", "Interaction"], ["見た目", "Visual design"], ["実装", "Implementation"], ["確認", "Verification"],
] as const
const avoided = [
  ["あらゆる情報をカードで囲む", "Putting everything in cards"],
  ["意味の薄いバッジやアイコンを多用する", "Adding badges and icons without purpose"],
  ["理由なくグラデーションや影を使う", "Using gradients or shadows without reason"],
  ["見出しと同じ意味の説明文を添える", "Repeating headings in body copy"],
  ["簡単なことを難しい言葉で表す", "Using complex words for simple ideas"],
  ["すべての情報を同じ重要度で表す", "Giving everything equal visual weight"],
  ["考える順序を無視した均一なグリッドを使う", "Using uniform grids that ignore thinking order"],
  ["主要な機能をメニューの奥に隠す", "Hiding primary actions deep in menus"],
  ["テンプレートやコンポーネントを起点に設計する", "Starting design from a template or component"],
  ["シンプルさを理由に必要な機能を削る", "Removing necessary features for simplicity"],
  ["操作や理解を妨げるアニメーションを使う", "Using motion that obstructs interaction"],
] as const

function OrderedIdeas({ title, items, locale, id }: { title: string; items: readonly (readonly [string, string, string?, string?])[]; locale: Locale; id: string }) {
  const figures = id === "principles" ? ["principles", "wording"] : id === "aesthetics" ? ["visual-language", "layout"] : id === "steps" ? ["process"] : []
  return <section className="idea-section" aria-labelledby={id}><h2 id={id}>{title}</h2><ol className="idea-list">{items.map((item, index) => <li id={`${id}-${index + 1}`} key={index}><span className="idea-number">{String(index + 1).padStart(2, "0")}</span><div><span>{item[locale === "ja" ? 0 : 1]}</span>{item[locale === "ja" ? 2 : 3] && <p>{item[locale === "ja" ? 2 : 3]}</p>}</div></li>)}</ol>{figures.length > 0 && <DiagramFigures source="README.md" locale={locale} names={figures} diagrams={foundationDiagrams}/>}</section>
}

function philosophySections(locale: Locale) {
  const copy = words[locale]
  return [
    { id: "principles", title: copy.principleTitle, items: principles },
    { id: "aesthetics", title: copy.aestheticTitle, items: aesthetics },
    { id: "steps", title: copy.stepsTitle, items: steps },
    { id: "avoid", title: copy.avoidTitle, items: avoided },
  ] as const
}

export function philosophySearchEntries(locale: Locale) {
  const copy = words[locale]
  const labelIndex = locale === "ja" ? 0 : 1
  const descriptionIndex = locale === "ja" ? 2 : 3
  return [
    { value: `philosophy:${locale}:journey`, label: copy.journeyTitle, keywords: [copy.journeyBody, ...copy.journey], anchor: "philosophy-journey-title" },
    ...philosophySections(locale).flatMap(({ id, title, items }) => [
      { value: `philosophy:${locale}:${id}`, label: title, keywords: [], anchor: id },
      ...items.map((item, index) => ({
        value: `philosophy:${locale}:${id}:${index + 1}`,
        label: item[labelIndex],
        keywords: [title, item[descriptionIndex] ?? ""].filter(Boolean),
        anchor: `${id}-${index + 1}`,
      })),
    ]),
  ]
}

export function HomeContent({ locale }: { locale: Locale }) {
  const copy = words[locale]
  return <>
    <section className="site-section journey-section" aria-labelledby="journey-title"><div className="section-side"><h2 id="journey-title"><JourneyHeading locale={locale}/></h2><p>{copy.journeyBody}</p></div><ol className="journey-steps">{copy.journey.map((step) => <li key={step}>{step}</li>)}</ol></section>
    <section className="site-section product-section" aria-labelledby="product-title"><div className="section-heading"><h2 id="product-title">{copy.realTitle}</h2><p>{copy.realBody}</p></div><figure className="product-figure"><picture><source media="(max-width: 600px)" srcSet={locale === "ja" ? "/flow-design/images/reference-application-dashboard-mobile.png" : "/flow-design/images/reference-application-dashboard-en-mobile.png"}/><img src={locale === "ja" ? "/flow-design/images/reference-application-dashboard.png" : "/flow-design/images/reference-application-dashboard-en.png"} width="1440" height={locale === "ja" ? 900 : 901} loading="lazy" decoding="async" alt={locale === "ja" ? "Reference Application の事業の状況。期間と地域の条件、MRR などの主要指標を表示" : "Reference Application business overview with date and region filters and key metrics including MRR"}/></picture><figcaption>{copy.realCaption}</figcaption></figure><a className="text-link" href={pageUrl(locale, "gallery")}>{copy.realLink}</a></section>
    <section className="site-section layer-section" aria-labelledby="layers-title"><h2 id="layers-title">{copy.layersTitle}</h2><ol className="layer-list">{layers.map((layer, index) => <li key={layer}><span>{layer}</span><p>{copy.layerText[index]}</p></li>)}</ol></section>
    <section className="site-section browse-section" aria-labelledby="browse-title"><h2 id="browse-title">{copy.browseTitle}</h2><div className="browse-links">{copy.browse.map((label, index) => <a key={label} href={index === 2 ? pageUrl(locale, "gallery") : pageUrl(locale, "docs")}><strong>{label}</strong><span>{copy.browseText[index]}</span></a>)}</div></section>
    <section className="site-section closing-section" aria-labelledby="start-title"><h2 id="start-title">{copy.startTitle}</h2><p>{copy.startBody}</p><div className="closing-links"><a className="primary-link" href={pageUrl(locale, "docs")}>{copy.startLink}</a><a className="text-link" href="https://github.com/ISSEI51/flow-design" target="_blank" rel="noreferrer">{copy.repoLink}<span className="sr-only"> ({locale === "ja" ? "新しいタブ" : "new tab"})</span></a></div></section>
  </>
}

export function PhilosophyContent({ locale }: { locale: Locale }) {
  const copy = words[locale]
  return <>
    <section className="site-section philosophy-journey" aria-labelledby="philosophy-journey-title"><h2 id="philosophy-journey-title" aria-label={copy.journeyTitle}><JourneyHeading locale={locale}/></h2>{locale === "ja" && <ol className="journey-steps">{copy.journey.map((step) => <li key={step}>{step}</li>)}</ol>}<figure className="philosophy-diagram"><div className="diagram-viewport" tabIndex={0} role="region" aria-label={copy.journeyDiagramLabel} onKeyDown={scrollDiagramWithArrow}><img className="diagram-light" src={journeyImage(locale, "light")} width="949" height="202" loading="lazy" alt={copy.journeyAlt}/><img className="diagram-dark" src={journeyImage(locale, "dark")} width="949" height="202" loading="lazy" alt={copy.journeyAlt}/></div><figcaption>{copy.journeyCaption}<span className="diagram-scroll-hint"> {copy.journeyScrollHint}</span></figcaption></figure></section>
    {philosophySections(locale).map(({ id, title, items }) => <OrderedIdeas key={id} title={title} items={items} locale={locale} id={id}/>)}
    <p className="philosophy-source"><a className="text-link" href="https://github.com/ISSEI51/flow-design#8つの設計原則" target="_blank" rel="noreferrer">{copy.source}<span className="sr-only"> ({locale === "ja" ? "新しいタブ" : "new tab"})</span></a></p>
  </>
}
