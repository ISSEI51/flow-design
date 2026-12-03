import { useState } from "react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { useInteractionText } from "../interaction-i18n"
import { usePreviewLocale } from "../../preview-locale"

const faq = [
  {
    q: "契約の途中でプランを変更できますか",
    a: "変更できます。上位のプランへの変更は翌日から、下位のプランへの変更は翌月の契約日から反映します。",
  },
  {
    q: "請求書の送付先を経理部に変えるには",
    a: "顧客の詳細の「請求」タブで、請求書の送付先を変更します。次回の請求書から新しい送付先に送ります。",
  },
  {
    q: "解約した後もデータを確認できますか",
    a: "解約日から 90 日間は、閲覧だけできます。90 日を過ぎるとデータを削除します。",
  },
]

export function AccordionPage() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  const [lines, setLines] = useState(1)
  const [memoOpen, setMemoOpen] = useState<string[]>([])
  return (
    <article>
      <PageHeader
        name="Accordion"
        lead={i18nText("補足の情報や、使う頻度の低い情報を、必要なときに開く。必要な情報を最初から隠さない。")}
      />

      <Section
        title={i18nText("複数展開（標準）")}
        lead={i18nText("複数の項目を同時に開ける。見出しは 48px 以上、16px、太さ 500。項目の間に 1px の線を引き、背景は透明にする。")}
      >
        <Row label={i18nText("よくある質問")} note={i18nText("見出し全体を押せる。Enter と Space で開閉する")}>
          <Accordion data-testid="accordion-multiple" className="max-w-xl">
            {faq.map((f, i) => (
              <AccordionItem key={f.q} value={`q${i}`}>
                <AccordionTrigger>{i18nText(f.q)}</AccordionTrigger>
                <AccordionContent>{i18nText(f.a)}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </Row>
      </Section>

      <Section
        title={i18nText("単一展開（例外）")}
        lead={i18nText("multiple={false}。1 つを開くと他が閉じる。手順の説明のように、同時に読む理由がない場合だけ使う。")}
      >
        <Row label={i18nText("初期設定の手順")}>
          <Accordion data-testid="accordion-single" multiple={false} defaultValue={["s1"]} className="max-w-xl">
            <AccordionItem value="s1">
              <AccordionTrigger>{i18nText("1. 会社の情報を登録する")}</AccordionTrigger>
              <AccordionContent>{i18nText("設定の「会社」で、会社名、住所、請求書に記載する情報を登録します。")}</AccordionContent>
            </AccordionItem>
            <AccordionItem value="s2">
              <AccordionTrigger>{i18nText("2. メンバーを招待する")}</AccordionTrigger>
              <AccordionContent>{i18nText("設定の「メンバー」で、メールアドレスを入力して招待します。")}</AccordionContent>
            </AccordionItem>
            <AccordionItem value="s3">
              <AccordionTrigger>{i18nText("3. 顧客を読み込む")}</AccordionTrigger>
              <AccordionContent>{i18nText("顧客の一覧で「CSV を読み込む」を選び、ファイルを指定します。")}</AccordionContent>
            </AccordionItem>
          </Accordion>
        </Row>
      </Section>

      <Section title={i18nText("動作")}>
        <Row label={i18nText("高さの変化")} note={i18nText("開いた後に内容が増えても、高さが追従する")}>
          <Accordion data-testid="accordion-dynamic" defaultValue={["log"]} className="max-w-xl">
            <AccordionItem value="log">
              <AccordionTrigger>{i18nText("変更履歴")}</AccordionTrigger>
              <AccordionContent>
                <ul data-testid="accordion-dynamic-list" className="space-y-2">
                  {Array.from({ length: lines }, (_, i) => (
                    <li key={i}>{locale === "en" ? `Nov ${20 - i}, 2026 · Contract details updated` : `2026年11月${20 - i}日　契約の内容を更新した`}</li>
                  ))}
                </ul>
                <Button variant="secondary" size="sm" className="mt-4" onClick={() => setLines((n) => n + 1)}>
                  {i18nText("さらに表示")}
                </Button>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </Row>
        <Row
          label={i18nText("入力内容を保つ")}
          note={i18nText("閉じても内容を DOM に残し、入力した値を失わない。内容の中のボタンで閉じた場合は、フォーカスを見出しへ移す")}
        >
          <Accordion
            data-testid="accordion-keep"
            value={memoOpen}
            onValueChange={(v) => setMemoOpen(v as string[])}
            className="max-w-xl"
          >
            <AccordionItem value="memo">
              <AccordionTrigger>{i18nText("社内メモ")}</AccordionTrigger>
              <AccordionContent>
                <Field>
                  <FieldLabel>{i18nText("メモ")}</FieldLabel>
                  <Textarea data-testid="accordion-keep-input" placeholder={i18nText("次回の訪問で確認すること")} />
                </Field>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-4"
                  data-testid="accordion-keep-close"
                  onClick={() => setMemoOpen([])}
                >
                  {i18nText("メモを閉じる")}
                </Button>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </Row>
        <Row label={i18nText("長いラベル")} note={i18nText("日本語と英語。見出しは折り返す")}>
          <Accordion data-testid="accordion-long" className="max-w-sm">
            <AccordionItem value="ja">
              <AccordionTrigger lang="ja">契約の更新日の 30 日前に、担当者と経理部の両方へ通知する設定について</AccordionTrigger>
              <AccordionContent lang="ja">設定の「通知」で変更できます。</AccordionContent>
            </AccordionItem>
            <AccordionItem value="en">
              <AccordionTrigger>How renewal notices are sent to both the contact and the accounting team</AccordionTrigger>
              <AccordionContent>You can change this in Settings.</AccordionContent>
            </AccordionItem>
          </Accordion>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <Accordion className="w-full">
              <AccordionItem value="a">
                <AccordionTrigger>{i18nText("会社名（必須）")}</AccordionTrigger>
                <AccordionContent>
                  <Input aria-label={i18nText("会社名")} />
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="b">
                <AccordionTrigger>{i18nText("メールアドレス（必須）")}</AccordionTrigger>
                <AccordionContent>
                  <Input aria-label={i18nText("メールアドレス")} />
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          }
          badNote={i18nText("必須の入力項目を折りたたむ。開かないと入力できず、入力し忘れも起きる。")}
          good={
            <div className="w-full space-y-4">
              <Field>
                <FieldLabel>{i18nText("会社名")}</FieldLabel>
                <Input />
              </Field>
              <Accordion>
                <AccordionItem value="memo">
                  <AccordionTrigger>{i18nText("社内メモ（任意）")}</AccordionTrigger>
                  <AccordionContent>
                    <Textarea aria-label={i18nText("社内メモ")} />
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </div>
          }
          goodNote={i18nText("必須の項目は最初から表示し、任意で使う頻度の低い項目だけを折りたたむ。")}
        />
      </Section>
    </article>
  )
}
