import { useState } from "react"

import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { useInteractionText } from "../interaction-i18n"

const MAX = 200

export function TextareaPage() {
  const i18nText = useInteractionText()
  const [note, setNote] = useState("")
  const over = note.length > MAX
  return (
    <article>
      <PageHeader name="Textarea" lead={i18nText("複数行の文章を入力する。高さは 96px から、内容と操作に合わせて広がる。")} />

      <Section title={i18nText("基本")} lead={i18nText("縦方向にだけ大きさを変えられる。入力に合わせて高さが広がる。")}>
        <Row label={i18nText("通常")}>
          <Field className="max-w-lg">
            <FieldLabel>{i18nText("備考")}</FieldLabel>
            <Textarea data-testid="textarea-default" placeholder={i18nText("例：請求書は経理部の山田様宛てに送付")} />
          </Field>
        </Row>
        <Row label={i18nText("文字数の上限")} note={i18nText("上限は入力中に知らせる")}>
          <Field className="max-w-lg" invalid={over}>
            <FieldLabel>{i18nText("備考")}</FieldLabel>
            <Textarea data-testid="textarea-counter" value={note} onChange={(e) => setNote(e.target.value)} />
            {over ? (
              <FieldError data-testid="textarea-counter-error">
                {i18nText(MAX)} {i18nText("文字以内で入力してください（現在")} {i18nText(note.length)} {i18nText("文字）")}
              </FieldError>
            ) : (
              <FieldDescription data-testid="textarea-counter-count">
                {i18nText(note.length)} / {i18nText(MAX)} {i18nText("文字")}
              </FieldDescription>
            )}
          </Field>
        </Row>
      </Section>

      <Section title={i18nText("状態")}>
        <Row label={i18nText("無効")}>
          <Field className="max-w-lg" disabled>
            <FieldLabel>{i18nText("社内メモ")}</FieldLabel>
            <Textarea data-testid="textarea-disabled" defaultValue={i18nText("担当者の変更があった場合は営業部へ連絡する。")} />
          </Field>
        </Row>
        <Row label={i18nText("読み取り専用")}>
          <Field className="max-w-lg">
            <FieldLabel>{i18nText("契約時の特記事項")}</FieldLabel>
            <Textarea readOnly defaultValue={i18nText("初年度の保守費用は無償とする。")} />
          </Field>
        </Row>
        <Row label={i18nText("エラー")}>
          <Field className="max-w-lg" invalid>
            <FieldLabel>{i18nText("解約の理由")}</FieldLabel>
            <Textarea data-testid="textarea-error" />
            <FieldError>{i18nText("解約の理由を入力してください。選択肢にない場合は、具体的な状況を書いてください")}</FieldError>
          </Field>
        </Row>
      </Section>

      <Section title={i18nText("長いラベル")}>
        <Row label={i18nText("英語")}>
          <Field className="max-w-lg">
            <FieldLabel>Describe the issue, including what you expected and what actually happened</FieldLabel>
            <Textarea />
          </Field>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <Field className="max-w-sm">
              <FieldLabel>{i18nText("問い合わせの内容")}</FieldLabel>
              <Textarea className="min-h-0" rows={1} />
            </Field>
          }
          badNote={i18nText("1 行分の高さしかなく、長い文章を見直しにくい。")}
          good={
            <Field className="max-w-sm">
              <FieldLabel>{i18nText("問い合わせの内容")}</FieldLabel>
              <Textarea rows={5} />
            </Field>
          }
          goodNote={i18nText("想定する文章の長さに合わせて、最初の高さを決める。")}
        />
      </Section>
    </article>
  )
}
