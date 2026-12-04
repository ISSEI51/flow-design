import { useRef } from "react"

import { Button } from "@/components/ui/button"
import { TOAST_TIMEOUT, useToast } from "@/components/ui/toast"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { useInteractionText } from "../interaction-i18n"
import { usePreviewLocale } from "../../preview-locale"

export function ToastPage() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  const { toast } = useToast()
  const failures = useRef(0)
  return (
    <article>
      <PageHeader
        name="Toast"
        lead={i18nText("操作の結果を一時的に知らせる。デスクトップは右下、モバイルは下中央に表示する。ポインターを重ねている間とフォーカス中は消えない。")}
      />

      <Section title={i18nText("種類と表示時間")} lead={i18nText("失敗は自動では消さない。重要な情報を Toast だけに頼らない。")}>
        <Row label="Success" note={`${TOAST_TIMEOUT.success / 1000} ${locale === "en" ? "seconds" : "秒"}`}>
          <Button
            data-testid="toast-success"
            variant="secondary"
            onClick={() => toast({ variant: "success", title: i18nText("請求書を送信しました"), description: i18nText("山田商事 宛て（INV-1001）") })}
          >
            {i18nText("成功を通知")}
          </Button>
        </Row>
        <Row label="Info" note={`${TOAST_TIMEOUT.info / 1000} ${locale === "en" ? "seconds" : "秒"}`}>
          <Button
            data-testid="toast-info"
            variant="secondary"
            onClick={() => toast({ variant: "info", title: i18nText("書き出しを始めました"), description: i18nText("完了するとメールで知らせます") })}
          >
            {i18nText("情報を通知")}
          </Button>
        </Row>
        <Row label="Warning" note={`${TOAST_TIMEOUT.warning / 1000} ${locale === "en" ? "seconds" : "秒"}`}>
          <Button
            data-testid="toast-warning"
            variant="secondary"
            onClick={() => toast({ variant: "warning", title: i18nText("送付先が未設定の顧客を除いて送信しました"), description: i18nText("3 件は送信していません") })}
          >
            {i18nText("注意を通知")}
          </Button>
        </Row>
        <Row label="Destructive" note={i18nText("手動で閉じるまで表示する")}>
          <Button
            data-testid="toast-destructive"
            variant="secondary"
            onClick={() =>
              toast({ variant: "destructive", title: i18nText("請求書を送信できませんでした"), description: i18nText("メールサーバーに接続できません") })
            }
          >
            {i18nText("失敗を通知")}
          </Button>
        </Row>
        <Row label={i18nText("操作つき")} note={i18nText("自動では消さない")}>
          <Button
            data-testid="toast-action"
            variant="secondary"
            onClick={() =>
              toast({
                variant: "neutral",
                title: i18nText("請求書をアーカイブしました"),
                action: { label: i18nText("元に戻す"), onClick: () => toast({ variant: "success", title: i18nText("アーカイブを取り消しました") }) },
              })
            }
          >
            {i18nText("操作つきで通知")}
          </Button>
        </Row>
      </Section>

      <Section title={i18nText("重複と集約")} lead={i18nText("同じ内容は増やさず、1 つの通知を更新する。")}>
        <Row label={i18nText("同じ通知")} note={i18nText("何度押しても 1 つだけ表示する")}>
          <Button
            data-testid="toast-duplicate"
            variant="secondary"
            onClick={() => toast({ id: "draft-saved", variant: "success", title: i18nText("下書きを保存しました") })}
          >
            {i18nText("下書きを保存")}
          </Button>
        </Row>
        <Row label={i18nText("まとめる")} note={i18nText("同じ処理の失敗を 1 つの通知に集約する")}>
          <Button
            data-testid="toast-aggregate"
            variant="secondary"
            onClick={() => {
              failures.current += 1
              toast({
                id: "bulk-send-failed",
                variant: "destructive",
                title: locale === "en" ? `Failed to send ${failures.current} invoices` : `${failures.current} 件の請求書を送信できませんでした`,
                description: i18nText("送信履歴で失敗した請求書を確認できます"),
              })
            }}
          >
            {i18nText("1 件の失敗を発生させる")}
          </Button>
        </Row>
      </Section>

      <Section title={i18nText("長い文字")}>
        <Row label={i18nText("英語")}>
          <Button
            variant="secondary"
            onClick={() =>
              toast({
                variant: "info",
                title: "The export has started and may take several minutes for large customer lists",
                description: "We will email you a download link when it is ready.",
              })
            }
          >
            {i18nText("長い通知")}
          </Button>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={<p className="text-ui">{i18nText("「保存しました」を、画面の表示が変わる操作のたびに出す。")}</p>}
          badNote={i18nText("画面の変化で結果がわかるのに通知を重ね、注意を奪う。")}
          good={<p className="text-ui">{i18nText("結果が画面に表れない操作（バックグラウンドの送信など）だけに出す。")}</p>}
          goodNote={i18nText("通知は必要な場合に限る。")}
        />
      </Section>
    </article>
  )
}
