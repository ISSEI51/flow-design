import { Download, Info, Pencil, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { useInteractionText } from "../interaction-i18n"

function Tip({ label, children, testid }: { label: string; children: React.ReactNode; testid?: string }) {
  const i18nText = useInteractionText()
  return (
    <Tooltip>
      <TooltipTrigger render={children as React.ReactElement} />
      <TooltipContent data-testid={testid}>{i18nText(label)}</TooltipContent>
    </Tooltip>
  )
}

export function TooltipPage() {
  const i18nText = useInteractionText()
  return (
    <article>
      <PageHeader
        name="Tooltip"
        lead={i18nText("アイコンや操作に補足を添える。ポインターを 700ms 重ねるか、キーボードでフォーカスすると表示する。Esc で閉じる。")}
      />

      <Section title={i18nText("基本")} lead={i18nText("タッチ操作では表示されない。Tooltip がなくても意味がわかる操作に添える。")}>
        <Row label={i18nText("アイコンだけのボタン")} note={i18nText("名前は aria-label で付け、Tooltip は見える補足にする")}>
          <Tip label={i18nText("編集")} testid="tooltip-edit">
            <Button data-testid="tooltip-trigger" size="icon" variant="ghost" aria-label={i18nText("編集")}>
              <Pencil />
            </Button>
          </Tip>
          <Tip label={i18nText("CSV で書き出す")}>
            <Button size="icon" variant="ghost" aria-label={i18nText("CSV で書き出す")}>
              <Download />
            </Button>
          </Tip>
          <Tip label={i18nText("削除")}>
            <Button size="icon" variant="ghost" aria-label={i18nText("削除")}>
              <Trash2 />
            </Button>
          </Tip>
        </Row>
        <Row label={i18nText("長い文字")} note={i18nText("最大 320px で折り返す")}>
          <Tip
            testid="tooltip-long"
            label={i18nText("締め日の翌営業日に、前月分の請求書をまとめて作成します。Invoices are created on the next business day.")}
          >
            <Button data-testid="tooltip-long-trigger" size="icon" variant="ghost" aria-label={i18nText("請求書の作成日について")}>
              <Info />
            </Button>
          </Tip>
        </Row>
        <Row label={i18nText("画面の端")} note={i18nText("はみ出す場合は表示する向きを変える")}>
          <div className="flex w-full justify-end">
            <Tip testid="tooltip-edge" label={i18nText("右端に置いたボタンの補足は、画面の内側に収める")}>
              <Button data-testid="tooltip-edge-trigger" size="icon-sm" variant="ghost" aria-label={i18nText("右端の補足")}>
                <Info />
              </Button>
            </Tip>
          </div>
        </Row>
      </Section>

      <Section title={i18nText("表示の遅延")} lead={i18nText("優先順位は TooltipTrigger の delay、TooltipProvider の delay、既定の 700ms の順。")}>
        <Row label={i18nText("既定")} note="700ms">
          <Tip testid="tooltip-default-delay" label={i18nText("既定の遅延")}>
            <Button data-testid="tooltip-default-trigger" size="icon-sm" variant="ghost" aria-label={i18nText("既定の遅延")}>
              <Info />
            </Button>
          </Tip>
        </Row>
        <Row label={i18nText("Provider で変更")} note="TooltipProvider delay={200}">
          <TooltipProvider delay={200}>
            <Tip testid="tooltip-provider-delay" label={i18nText("Provider の遅延")}>
              <Button data-testid="tooltip-provider-trigger" size="icon-sm" variant="ghost" aria-label={i18nText("Provider の遅延")}>
                <Info />
              </Button>
            </Tip>
          </TooltipProvider>
        </Row>
        <Row label={i18nText("Trigger で変更")} note={i18nText("TooltipTrigger delay={1500}（Provider より優先）")}>
          <TooltipProvider delay={200}>
            <Tooltip>
              <TooltipTrigger
                delay={1500}
                render={
                  <Button data-testid="tooltip-trigger-delay-trigger" size="icon-sm" variant="ghost" aria-label={i18nText("Trigger の遅延")}>
                    <Info />
                  </Button>
                }
              />
              <TooltipContent data-testid="tooltip-trigger-delay">{i18nText("Trigger の遅延")}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <Tip label={i18nText("パスワードは 12 文字以上で、数字を含めてください")}>
              <Button variant="secondary">{i18nText("パスワードの条件")}</Button>
            </Tip>
          }
          badNote={i18nText("入力に必要な条件を Tooltip だけで伝えている。タッチ操作では読めない。")}
          good={<p className="text-ui text-muted-foreground">{i18nText("パスワードは 12 文字以上で、数字を含める。")}</p>}
          goodNote={i18nText("操作に必要な説明は、画面に文字で示す。")}
        />
      </Section>
    </article>
  )
}
