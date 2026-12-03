import { Check, Clock } from "lucide-react"

import { Badge } from "@/components/ui/badge"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { useInteractionText } from "../interaction-i18n"

export function BadgePage() {
  const i18nText = useInteractionText()
  return (
    <article>
      <PageHeader name="Badge" lead={i18nText("状態や分類を短い文字で示す。背景は透明で、文字と境界線に意味の色を使う。操作には使わない。")} />

      <Section title={i18nText("種類")} lead={i18nText("意味ごとに色を決めている。色だけで伝えず、必ず文字で状態を示す。")}>
        <Row label="Neutral" note={i18nText('variant="neutral"（既定）。分類、未設定')}>
          <Badge data-testid="badge-neutral">{i18nText("未設定")}</Badge>
          <Badge>{i18nText("製造業")}</Badge>
        </Row>
        <Row label="Success" note={i18nText("成功、正常、完了")}>
          <Badge data-testid="badge-success" variant="success">{i18nText("送信済み")}</Badge>
        </Row>
        <Row label="Warning" note={i18nText("注意、期限接近")}>
          <Badge data-testid="badge-warning" variant="warning">{i18nText("期限まで 3 日")}</Badge>
        </Row>
        <Row label="Destructive" note={i18nText("エラー、失敗、危険")}>
          <Badge data-testid="badge-destructive" variant="destructive">{i18nText("送信失敗")}</Badge>
        </Row>
        <Row label="Info" note={i18nText("情報、処理中")}>
          <Badge data-testid="badge-info" variant="info">{i18nText("処理中")}</Badge>
        </Row>
        <Row label={i18nText("アイコンつき")} note={i18nText("文字の意味を補う場合だけ")}>
          <Badge variant="success">
            <Check aria-hidden="true" />
            {i18nText("入金済み")}
          </Badge>
          <Badge variant="info">
            <Clock aria-hidden="true" />
            {i18nText("確認待ち")}
          </Badge>
        </Row>
      </Section>

      <Section title={i18nText("長い文字")}>
        <Row label={i18nText("日本語・英語")} note={i18nText("省略せずに折り返す")}>
          <div className="flex w-48 flex-col items-start gap-2" data-testid="badge-long-container">
            <Badge data-testid="badge-long" variant="warning" lang="ja">支払期限を過ぎた請求書があります</Badge>
            <Badge variant="info">Waiting for approval from the finance team</Badge>
          </div>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <>
              <Badge variant="success">{i18nText("製造業")}</Badge>
              <Badge variant="destructive">{i18nText("小売業")}</Badge>
            </>
          }
          badNote={i18nText("状態ではない分類に、成功や危険の色を使っている。")}
          good={
            <>
              <Badge>{i18nText("製造業")}</Badge>
              <Badge>{i18nText("小売業")}</Badge>
            </>
          }
          goodNote={i18nText("分類は Neutral にする。")}
        />
        <Compare
          bad={
            <Badge variant="info" render={<button type="button" />}>
              {i18nText("絞り込む")}
            </Badge>
          }
          badNote={i18nText("Badge を操作に使っている。押せるかどうかがわからない。")}
          good={<Badge variant="info">{i18nText("処理中")}</Badge>}
          goodNote={i18nText("Badge は状態の表示に限る。操作には Button を使う。")}
        />
      </Section>
    </article>
  )
}
