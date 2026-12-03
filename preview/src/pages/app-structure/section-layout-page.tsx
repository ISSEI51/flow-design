import { useEffect, useRef, useState, type ReactNode } from "react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PageColumns } from "@/patterns/page-layout"
import {
  Section as PatternSection,
  SectionActions,
  SectionDescription,
  SectionHeader,
  SectionHeading,
  SectionStack,
  SectionTitle,
} from "@/patterns/section-layout"
import { cn } from "@/lib/utils"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { Bullets, Code, Example } from "./parts"
import { usePatternCopy } from "./locale"
import { usePreviewLocale } from "../../preview-locale"

const ladder = [
  { n: "1", name: "余白", nameEn: "Space", note: "関係の近いものを近く、遠いものを離す。最初に検討する", noteEn: "Keep related items close and unrelated items apart. Consider this first." },
  { n: "2", name: "文字の強弱", nameEn: "Typography", note: "見出しの大きさと太さで、まとまりの始まりを示す", noteEn: "Use heading size and weight to mark the start of a group." },
  { n: "3", name: "細い境界線", nameEn: "Thin border", note: "内容が変わる境目。余白と文字で足りない場合だけ", noteEn: "Mark a change in content only when space and typography are insufficient." },
  { n: "4", name: "背景色", nameEn: "Background color", note: "周りと性質の違う領域（補足、操作の領域）", noteEn: "Distinguish a region with a different role, such as an aside or action area." },
  { n: "5", name: "Card", nameEn: "Card", note: "独立した情報の単位や、並べて比べる選択肢", noteEn: "Separate independent information or choices that need comparison." },
]

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-caption text-muted-foreground">{k}</dt>
      <dd className="mt-1 text-ui">{v}</dd>
    </div>
  )
}

function SeparationSamples() {
  const localizedCopy = usePatternCopy()
  const facts = (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
      <Fact k={localizedCopy("月額", "Monthly fee")} v={localizedCopy("128,000円", "¥128,000")} />
      <Fact k={localizedCopy("更新日", "Renewal date")} v="2027/03/31" />
    </dl>
  )
  return (
    <div className="grid gap-x-8 gap-y-10 sm:grid-cols-2">
      <div data-testid="sep-space">
        <p className="mb-4 text-caption text-muted-foreground">{localizedCopy("1 余白", "1. Space")}</p>
        <div className="flex flex-col gap-8">
          {facts}
          {facts}
        </div>
      </div>
      <div data-testid="sep-type">
        <p className="mb-4 text-caption text-muted-foreground">{localizedCopy("2 文字の強弱", "2. Typography")}</p>
        <div className="flex flex-col gap-8">
          <div>
            <p className="mb-3 text-heading">{localizedCopy("契約", "Contracts")}</p>
            {facts}
          </div>
          <div>
            <p className="mb-3 text-heading">{localizedCopy("請求", "Billing")}</p>
            {facts}
          </div>
        </div>
      </div>
      <div data-testid="sep-line">
        <p className="mb-4 text-caption text-muted-foreground">{localizedCopy("3 細い境界線", "3. Thin border")}</p>
        <div className="flex flex-col">
          <div className="pb-6">{facts}</div>
          <div className="border-t border-border pt-6">{facts}</div>
        </div>
      </div>
      <div data-testid="sep-bg">
        <p className="mb-4 text-caption text-muted-foreground">{localizedCopy("4 背景色", "4. Background color")}</p>
        <div className="flex flex-col gap-4">
          {facts}
          <div className="rounded-md bg-muted p-4 text-ui">{localizedCopy("未入金が 1 件ある。入金の確認は請求の担当が行う。", "One invoice is unpaid. The billing owner should confirm payment.")}</div>
        </div>
      </div>
      <div data-testid="sep-card" className="sm:col-span-2">
        <p className="mb-4 text-caption text-muted-foreground">{localizedCopy("5 Card（並べて比べる選択肢）", "5. Cards for comparable choices")}</p>
        <PageColumns layout="equal" columns={3}>
          {[
            [localizedCopy("ライト", "Light"), localizedCopy("10 席まで", "Up to 10 seats")],
            [localizedCopy("スタンダード", "Standard"), localizedCopy("50 席まで", "Up to 50 seats")],
            [localizedCopy("エンタープライズ", "Enterprise"), localizedCopy("上限なし", "No limit")],
          ].map(([n, d]) => (
            <Card key={n} size="sm">
              <CardHeader>
                <CardTitle>{n}</CardTitle>
                <CardDescription>{d}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </PageColumns>
      </div>
    </div>
  )
}

// 例の中の見出しの階層を一覧にして、見出しの要素が階層どおりになっていることを示す。
function HeadingOutline({ children }: { children: ReactNode }) {
  const localizedCopy = usePatternCopy()
  const locale = usePreviewLocale()
  const ref = useRef<HTMLDivElement>(null)
  const [outline, setOutline] = useState<{ tag: string; text: string; size: string }[]>([])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    setOutline(
      Array.from(el.querySelectorAll<HTMLElement>("h2, h3, h4")).map((h) => ({
        tag: h.tagName.toLowerCase(),
        text: h.textContent ?? "",
        size: getComputedStyle(h).fontSize,
      }))
    )
  }, [locale])
  return (
    <div className="grid gap-8 sm:grid-cols-[1fr_14rem]">
      <div ref={ref} data-testid="heading-demo" className="min-w-0">
        {children}
      </div>
      <div>
        <p className="text-caption text-muted-foreground">{localizedCopy("見出しの要素", "Heading elements")}</p>
        <ol className="mt-2 flex flex-col gap-1 text-ui" data-testid="heading-outline">
          {outline.map((o, i) => (
            <li key={i} className={cn(o.tag === "h3" && "pl-4", o.tag === "h4" && "pl-8")}>
              <code className="text-caption text-muted-foreground">{o.tag}</code> {o.text}
              <span className="ml-1 text-caption text-muted-foreground">{o.size}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

const spacing = [
  ["関連性の強い要素", "4〜8px", [4, 8]],
  ["一般的な要素の間", "12〜16px", [12, 16]],
  ["見出しと内容", "16〜24px", [16, 24]],
  ["情報のグループの間", "24〜32px", [24, 32]],
  ["セクションの間", "32〜48px", [32, 48]],
  ["大きな章の間", "64〜96px", [64, 96]],
] as const
const spacingNamesEn = ["Closely related elements", "Typical elements", "Heading and content", "Information groups", "Sections", "Major chapters"] as const

export function SectionLayoutPage() {
  const localizedCopy = usePatternCopy()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / App Structure"
        name="Section Layout"
        lead={localizedCopy("ページの中の情報のまとまりを、見出し、間隔、区切り方で表す。区切りは余白から検討し、前の方法で伝わる場合は次の方法を足さない。", "Use headings, spacing, and separators to express how information is grouped. Start with space; do not add a stronger separator when the previous method is sufficient.")}
      />

      <Section title={localizedCopy("区切り方の順序", "Order of separation")} lead={localizedCopy("余白 → 文字の強弱 → 細い境界線 → 背景色 → Card の順に検討する。", "Consider space, typography, a thin border, background color, and then Card, in that order.")}>
        <ol className="mb-10 flex flex-col">
          {ladder.map((l) => (
            <li key={l.n} className="grid grid-cols-[2rem_1fr] items-baseline gap-x-2 gap-y-1 border-b border-border py-3 text-ui last:border-b-0 sm:grid-cols-[2rem_8rem_1fr]">
              <span className="text-muted-foreground tabular-nums">{l.n}</span>
              <span className="font-medium">{localizedCopy(l.name, l.nameEn)}</span>
              <span className="col-start-2 text-muted-foreground sm:col-start-3">{localizedCopy(l.note, l.noteEn)}</span>
            </li>
          ))}
        </ol>
        <SeparationSamples />
      </Section>

      <Section title={localizedCopy("見出し", "Headings")} lead={localizedCopy("見出しの階層は HTML の見出しの要素で表し、文字の大きさだけで表さない。Section を入れ子にすると、見出しの要素が 1 つずつ下がる。", "Use HTML heading elements to express hierarchy, not just font size. Each nested Section moves the heading down one level.")}>
        <Row label={localizedCopy("セクション", "Section")}>{localizedCopy("24px / 600（h2）。見出しと内容の間は 24px。", "24px / weight 600 (h2), with 24px between heading and content.")}</Row>
        <Row label={localizedCopy("サブセクション", "Subsection")}>{localizedCopy("20px / 600（h3）。見出しと内容の間は 16px。", "20px / weight 600 (h3), with 16px between heading and content.")}</Row>
        <Row label={localizedCopy("補足の説明", "Description")}>{localizedCopy("14px。必要な場合だけ、見出しの下 8px に置く。", "Use 14px text only when needed, 8px below the heading.")}</Row>
        <Row label={localizedCopy("操作", "Actions")}>{localizedCopy("見出しの右に置き、Secondary か Ghost を基本とする。収まらない場合は見出しの下へ移す。", "Place them to the right of the heading, usually as Secondary or Ghost. Move them below when they do not fit.")}</Row>
        <Example className="mt-6">
          <HeadingOutline>
            <PatternSection>
              <SectionHeader>
                <SectionHeading>
                  <SectionTitle>{localizedCopy("請求の設定", "Billing settings")}</SectionTitle>
                  <SectionDescription>{localizedCopy("顧客に送る請求書の内容と送り方。", "What invoices contain and how they are sent to customers.")}</SectionDescription>
                </SectionHeading>
                <SectionActions>
                  <Button variant="secondary" size="sm">
                    {localizedCopy("既定に戻す", "Restore defaults")}
                  </Button>
                </SectionActions>
              </SectionHeader>
              <SectionStack spacing="group">
                <PatternSection>
                  <SectionHeader>
                    <SectionTitle>{localizedCopy("差出人", "Sender")}</SectionTitle>
                  </SectionHeader>
                  <p className="text-ui">{localizedCopy("株式会社フロー（billing@flow.example.com）", "Flow Co., Ltd. (billing@flow.example.com)")}</p>
                </PatternSection>
                <PatternSection>
                  <SectionHeader>
                    <SectionTitle>{localizedCopy("送付の時期", "Send date")}</SectionTitle>
                  </SectionHeader>
                  <p className="text-ui">{localizedCopy("毎月 25 日に、翌月分を送る。", "Send next month's invoice on the 25th of each month.")}</p>
                </PatternSection>
              </SectionStack>
            </PatternSection>
          </HeadingOutline>
        </Example>
      </Section>

      <Section title={localizedCopy("余白", "Spacing")} lead={localizedCopy("すべての間隔を同じにせず、情報の関係を間隔で表す。値は Spacing のトークン（4px 単位の 13 段階）から選ぶ。", "Use different gaps to show how information relates. Choose values from the 13 spacing tokens in 4px steps.")}>
        <ul className="flex flex-col" data-testid="spacing-scale">
          {spacing.map(([name, label, [a, b]], index) => (
            <li key={name} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 border-b border-border py-3 text-ui last:border-b-0 sm:grid-cols-[10rem_5rem_1fr]">
              <span>{localizedCopy(name, spacingNamesEn[index])}</span>
              <span className="text-muted-foreground tabular-nums">{label}</span>
              <span className="col-span-2 flex items-center gap-2 sm:col-span-1" aria-hidden="true">
                <span className="h-3 rounded-xs bg-muted-foreground/50" style={{ width: a }} />
                <span className="h-3 rounded-xs bg-muted-foreground/25" style={{ width: b }} />
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Card" lead={localizedCopy("独立した情報の単位や、並べて比べることに意味がある場合に使う。例：料金のプラン、独立したプロジェクト、複数の選択肢。", "Use Cards when information units are independent or comparison side by side is useful, such as pricing plans, projects, or choices.")}>
        <Compare
          bad={
            <Card className="w-full">
              <CardHeader>
                <CardTitle>{localizedCopy("顧客の情報", "Customer information")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <Card size="sm">
                  <CardContent>
                    <Fact k={localizedCopy("会社名", "Company name")} v={localizedCopy("株式会社山田商事", "Yamada Trading Co., Ltd.")} />
                  </CardContent>
                </Card>
                <Card size="sm">
                  <CardContent>
                    <Fact k={localizedCopy("住所", "Address")} v={localizedCopy("東京都千代田区丸の内 1-1-1", "1-1-1 Marunouchi, Chiyoda-ku, Tokyo")} />
                  </CardContent>
                </Card>
              </CardContent>
            </Card>
          }
          badNote={localizedCopy("同じ文脈の連続した情報を、項目ごとに Card で囲み、さらに入れ子にしている。枠が増えるだけで、関係は伝わりにくくなる。", "Wrapping every field of the same record in nested Cards adds borders without clarifying their relationship.")}
          good={
            <div className="w-full">
              <p className="text-heading">{localizedCopy("顧客の情報", "Customer information")}</p>
              <dl className="mt-4 flex flex-col gap-3">
                <Fact k={localizedCopy("会社名", "Company name")} v={localizedCopy("株式会社山田商事", "Yamada Trading Co., Ltd.")} />
                <Fact k={localizedCopy("住所", "Address")} v={localizedCopy("東京都千代田区丸の内 1-1-1", "1-1-1 Marunouchi, Chiyoda-ku, Tokyo")} />
              </dl>
            </div>
          }
          goodNote={localizedCopy("見出しと余白で 1 つのまとまりとして示す。", "Use a heading and space to show one group.")}
        />
      </Section>

      <Section title={localizedCopy("列の構成", "Columns")}>
        <Row label={localizedCopy("1 列", "One column")}>{localizedCopy("順序のある情報、入力、手続き。", "Information, inputs, and procedures with a sequence.")}</Row>
        <Row label={localizedCopy("均等な複数列", "Equal columns")}>{localizedCopy("同等の重要性を持つ情報の比較（PageColumns layout=\"equal\"）。", "Comparing information of equal importance (PageColumns layout=\"equal\").")}</Row>
        <Row label={localizedCopy("メインと補足", "Main and aside")}>{localizedCopy("中心の情報と、参照の頻度が高い補足の情報（PageColumns layout=\"main-aside\"）。", "Primary information with supporting details that people consult often (PageColumns layout=\"main-aside\").")}</Row>
        <Row label={localizedCopy("避ける", "Avoid")}>{localizedCopy("空いた領域を埋めるためだけに複数列にしない。", "Do not add columns only to fill empty space.")}</Row>
      </Section>

      <Section title={localizedCopy("折りたたみ", "Collapsing content")} lead={localizedCopy("原則として情報は常に表示する。詳細の設定、使う頻度の低い情報、長い補足だけを Accordion で折りたたむ。", "Keep information visible by default. Use an Accordion only for advanced settings, infrequently used information, or long supporting details.")}>
        <Compare
          bad={
            <Accordion className="w-full">
              <AccordionItem value="detail">
                <AccordionTrigger level={4}>{localizedCopy("詳細の設定", "Advanced settings")}</AccordionTrigger>
                <AccordionContent>
                  <Field invalid>
                    <FieldLabel>{localizedCopy("請求書の送付先", "Invoice recipient")}</FieldLabel>
                    <Input defaultValue="keiri@" />
                    <FieldError match>{localizedCopy("メールアドレスの形式で入力してください", "Enter a valid email address.")}</FieldError>
                  </Field>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          }
          badNote={localizedCopy("入力のエラーがある項目を、閉じた状態で隠している。送信しても、どこを直せばよいかわからない。", "A field with an input error is hidden in a collapsed section, so people cannot see what to correct.")}
          good={
            <div className="flex w-full flex-col gap-4">
              <Alert variant="destructive">
                <AlertTitle>{localizedCopy("1 件のエラーがある", "1 error")}</AlertTitle>
                <AlertDescription>{localizedCopy("詳細の設定の「請求書の送付先」を確認する", "Check “Invoice recipient” under Advanced settings.")}</AlertDescription>
              </Alert>
              <Accordion defaultValue={["detail"]}>
                <AccordionItem value="detail">
                  <AccordionTrigger level={4}>{localizedCopy("詳細の設定", "Advanced settings")}</AccordionTrigger>
                  <AccordionContent>{localizedCopy("エラーのある項目を含む場合は、開いた状態で表示する。", "Keep a section open when it contains a field with an error.")}</AccordionContent>
                </AccordionItem>
              </Accordion>
            </div>
          }
          goodNote={localizedCopy("重要な情報と入力のエラーは、初めから見える状態にする。閉じても入力した値は失わない（Accordion の keepMounted）。", "Make important information and input errors visible from the start. Collapsing a section must preserve entered values (Accordion keepMounted).")}
        />
      </Section>

      <Section title={localizedCopy("実装例", "Implementation example")}>
        <Code>{`<SectionStack>                    {/* セクションの間 48px */}
  <Section>                       {/* h2（ページの h1 の下） */}
    <SectionHeader>
      <SectionHeading>
        <SectionTitle>請求の設定</SectionTitle>
        <SectionDescription>…</SectionDescription>
      </SectionHeading>
      <SectionActions><Button variant="secondary">既定に戻す</Button></SectionActions>
    </SectionHeader>
    <Section>…</Section>           {/* 入れ子は h3 */}
  </Section>
  <Section divider>…</Section>     {/* 余白と文字で足りない場合だけ線を引く */}
</SectionStack>`
          .replace("セクションの間 48px", localizedCopy("セクションの間 48px", "48px between sections"))
          .replace("h2（ページの h1 の下）", localizedCopy("h2（ページの h1 の下）", "h2 below the page's h1"))
          .replace("請求の設定", localizedCopy("請求の設定", "Billing settings"))
          .replace("既定に戻す", localizedCopy("既定に戻す", "Restore defaults"))
          .replace("入れ子は h3", localizedCopy("入れ子は h3", "nested section uses h3"))
          .replace("余白と文字で足りない場合だけ線を引く", localizedCopy("余白と文字で足りない場合だけ線を引く", "add a border only when spacing and typography are insufficient"))}</Code>
      </Section>

      <Section title={localizedCopy("製品の責務", "Product responsibilities")}>
        <Bullets items={[localizedCopy("見出しの文言。見出しと同じ意味の説明を添えない", "Choose heading text without adding a description that merely repeats it."), localizedCopy("背景色と Card を使う理由（区切り方の順序のどの段階か）", "Explain why background color or a Card is needed at that level of separation."), localizedCopy("見出しの階層を変える必要がある場合の level の指定（Card の中など）", "Set level when the heading hierarchy must change, such as inside a Card.")]} />
      </Section>
    </article>
  )
}
