import { Field, FieldDescription, FieldLabel, FieldOptionalMark, FieldRequiredMark } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { useInteractionText } from "../interaction-i18n"

export function LabelPage() {
  const i18nText = useInteractionText()
  return (
    <article>
      <PageHeader name="Label" lead={i18nText("入力欄が何の情報かを示す。14px、太さ 500。入力欄の上に 8px 離して置く。")} />

      <Section title={i18nText("関連付け")} lead={i18nText("ラベルを押すと入力欄にフォーカスが移る。支援技術はラベルを入力欄の名前として読み上げる。")}>
        <Row label={i18nText("Field の中")} note={i18nText("FieldLabel が自動で関連付ける")}>
          <Field className="max-w-sm">
            <FieldLabel data-testid="label-field">{i18nText("担当者名")}</FieldLabel>
            <Input data-testid="label-field-input" />
          </Field>
        </Row>
        <Row label={i18nText("Field の外")} note={i18nText("Label の htmlFor と入力欄の id で関連付ける")}>
          <div className="flex max-w-sm flex-col gap-2">
            <Label htmlFor="label-standalone" data-testid="label-standalone">
              {i18nText("部署名")}
            </Label>
            <Input id="label-standalone" />
          </div>
        </Row>
      </Section>

      <Section title={i18nText("必須と任意")} lead={i18nText("必須と任意のうち、少ない方に印を付ける。フォームの上に凡例を置く。")}>
        <Row label={i18nText("任意の項目が少ない")} note={i18nText("任意の項目に「任意」と表示する")}>
          <div className="flex w-full max-w-sm flex-col gap-4">
            <p className="text-ui text-muted-foreground">{i18nText("「任意」と書かれていない項目は必須です。")}</p>
            <Field>
              <FieldLabel>{i18nText("会社名")}</FieldLabel>
              <Input required />
            </Field>
            <Field>
              <FieldLabel>
                {i18nText("電話番号")}
                <FieldOptionalMark>{i18nText("任意")}</FieldOptionalMark>
              </FieldLabel>
              <Input type="tel" />
            </Field>
          </div>
        </Row>
        <Row label={i18nText("必須の項目が少ない")} note={i18nText("必須の項目に * を表示する")}>
          <div className="flex w-full max-w-sm flex-col gap-4">
            <p className="text-ui text-muted-foreground">
              <span className="text-destructive">*</span> {i18nText("は必須の項目です。")}
            </p>
            <Field>
              <FieldLabel>
                {i18nText("メールアドレス")}
                <FieldRequiredMark />
              </FieldLabel>
              <Input data-testid="label-required-input" type="email" required />
            </Field>
            <Field>
              <FieldLabel>{i18nText("部署名")}</FieldLabel>
              <Input />
            </Field>
          </div>
        </Row>
      </Section>

      <Section title={i18nText("長いラベル")}>
        <Row label={i18nText("日本語")}>
          <Field className="max-w-sm">
            <FieldLabel lang="ja">契約の更新に関する連絡を受け取る担当者のメールアドレス</FieldLabel>
            <Input type="email" />
          </Field>
        </Row>
        <Row label={i18nText("英語")}>
          <Field className="max-w-sm">
            <FieldLabel>Contact person who receives notices about contract renewal</FieldLabel>
            <Input />
          </Field>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <Field className="max-w-sm">
              <FieldLabel>{i18nText("会社名（法人格を含む正式な名前を入力してください）")}</FieldLabel>
              <Input />
            </Field>
          }
          badNote={i18nText("ラベルに説明を詰め込んでいる。")}
          good={
            <Field className="max-w-sm">
              <FieldLabel>{i18nText("会社名")}</FieldLabel>
              <Input />
              <FieldDescription>{i18nText("「株式会社」などを含む正式な名前")}</FieldDescription>
            </Field>
          }
          goodNote={i18nText("ラベルは短くし、補足は説明に分ける。")}
        />
        <Compare
          bad={
            <div className="flex w-full max-w-sm flex-col gap-4">
              <Field>
                <FieldLabel>
                  {i18nText("会社名")}
                  <FieldRequiredMark />
                </FieldLabel>
                <Input required />
              </Field>
              <Field>
                <FieldLabel>
                  {i18nText("電話番号")}
                  <FieldOptionalMark>{i18nText("任意")}</FieldOptionalMark>
                </FieldLabel>
                <Input />
              </Field>
            </div>
          }
          badNote={i18nText("必須と任意の両方に印があり、凡例もない。")}
          good={
            <div className="flex w-full max-w-sm flex-col gap-4">
              <p className="text-ui text-muted-foreground">{i18nText("「任意」と書かれていない項目は必須です。")}</p>
              <Field>
                <FieldLabel>{i18nText("会社名")}</FieldLabel>
                <Input required />
              </Field>
              <Field>
                <FieldLabel>
                  {i18nText("電話番号")}
                  <FieldOptionalMark>{i18nText("任意")}</FieldOptionalMark>
                </FieldLabel>
                <Input />
              </Field>
            </div>
          }
          goodNote={i18nText("少ない方にだけ印を付け、凡例で意味を示す。")}
        />
      </Section>
    </article>
  )
}
