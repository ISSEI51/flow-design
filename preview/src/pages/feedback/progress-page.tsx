import { useEffect, useRef, useState } from "react"
import { CircleAlert, CircleCheck, Pause } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Progress, ProgressCircle, ProgressLabel, ProgressValue } from "@/components/ui/progress"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { useInteractionText } from "../interaction-i18n"
import { usePreviewLocale } from "../../preview-locale"

const TOTAL = 40

// 実際に処理した件数から進捗率を出す。時間の経過で進捗を作らない。
function useBulkSend() {
  const [done, setDone] = useState(0)
  const [state, setState] = useState<"idle" | "running" | "complete" | "error" | "paused">("idle")
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearInterval(timer.current), [])
  const start = (failAt?: number) => {
    window.clearInterval(timer.current)
    setDone(0)
    setState("running")
    let n = 0
    timer.current = window.setInterval(() => {
      n += 1
      setDone(n)
      if (failAt && n === failAt) {
        window.clearInterval(timer.current)
        setState("error")
      } else if (n === TOTAL) {
        window.clearInterval(timer.current)
        setState("complete")
      }
    }, 60)
  }
  const pause = () => {
    window.clearInterval(timer.current)
    setState("paused")
  }
  return { done, state, start, pause }
}

export function ProgressPage() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  const job = useBulkSend()
  const value = job.state === "idle" ? 0 : Math.floor((job.done / TOTAL) * 100)
  const status = job.state === "error" ? "error" : job.state === "paused" ? "paused" : "default"
  return (
    <article>
      <PageHeader name="Progress" lead={i18nText("処理の進み具合を伝える。進捗率は、実際に処理した量から出す。")} />

      <Section title={i18nText("状態")} lead={i18nText("0%、途中、100%（実際に完了した場合だけ）、不明、失敗、中断を区別する。")}>
        {[
          ["0%", 0],
          [i18nText("途中"), 45],
          [i18nText("完了"), 100],
        ].map(([label, v]) => (
          <Row key={label} label={label as string}>
            <Progress data-testid={`progress-${v}`} value={v as number} className="max-w-md">
              <ProgressLabel>{v === 100 ? i18nText("送信が完了しました") : i18nText("請求書を送信しています")}</ProgressLabel>
              <ProgressValue />
            </Progress>
          </Row>
        ))}
        <Row label={i18nText("進捗が不明")} note={i18nText("aria-valuenow を出さない")}>
          <Progress data-testid="progress-indeterminate" value={null} className="max-w-md">
            <ProgressLabel>{i18nText("送信の準備をしています")}</ProgressLabel>
          </Progress>
        </Row>
        <Row label={i18nText("失敗")} note={i18nText("色と文字とアイコンで示す")}>
          <div className="w-full max-w-md">
            <Progress data-testid="progress-error" value={62} status="error">
              <ProgressLabel>{i18nText("請求書の送信を中止しました")}</ProgressLabel>
              <ProgressValue />
            </Progress>
            <p className="mt-2 flex items-center gap-2 text-ui text-destructive">
              <CircleAlert aria-hidden="true" className="size-4" />
              {i18nText("25 件目でメールサーバーに接続できなくなりました")}
            </p>
          </div>
        </Row>
        <Row label={i18nText("失敗（進捗が不明だった場合）")} note={i18nText("失敗と中断では動かさない")}>
          <Progress data-testid="progress-error-indeterminate" value={null} status="error" className="max-w-md">
            <ProgressLabel>{i18nText("送信の準備を中止しました")}</ProgressLabel>
          </Progress>
        </Row>
        <Row label={i18nText("中断")}>
          <div className="w-full max-w-md">
            <Progress data-testid="progress-paused" value={30} status="paused">
              <ProgressLabel>{i18nText("送信を一時停止しています")}</ProgressLabel>
              <ProgressValue />
            </Progress>
          </div>
        </Row>
      </Section>

      <Section title={i18nText("範囲と値")} lead={i18nText("min と max を変えられる。範囲外の値は範囲の端に収め、数値でない値は進捗不明として扱う。")}>
        <Row label="min 0、max 40" note="value=10 → 25%">
          <Progress data-testid="progress-range" min={0} max={40} value={10} className="max-w-md">
            <ProgressLabel>{i18nText("請求書を送信しています")}</ProgressLabel>
            <ProgressValue />
          </Progress>
        </Row>
        <Row label={i18nText("範囲外")} note="value=-20 → 0%">
          <Progress data-testid="progress-under" value={-20} className="max-w-md">
            <ProgressLabel>{i18nText("請求書を送信しています")}</ProgressLabel>
            <ProgressValue />
          </Progress>
        </Row>
        <Row label={i18nText("数値でない")} note={i18nText("value=NaN → 進捗不明")}>
          <Progress data-testid="progress-nan" value={Number.NaN} className="max-w-md">
            <ProgressLabel>{i18nText("送信の準備をしています")}</ProgressLabel>
          </Progress>
        </Row>
        <Row label={i18nText("円形の 0%")}>
          <ProgressCircle data-testid="circle-zero" value={0} aria-label={i18nText("送信の進み具合")} />
          <ProgressCircle data-testid="circle-range" min={0} max={40} value={30} aria-label={i18nText("送信の進み具合（件数）")} />
        </Row>
      </Section>

      <Section title={i18nText("実際の動き")} lead={i18nText("40 件の請求書を送信する。件数を併記する。")}>
        <Row label={i18nText("一括送信")}>
          <div className="flex w-full max-w-md flex-col gap-4">
            <Progress data-testid="progress-live" value={value} status={status}>
              <ProgressLabel>
                {job.state === "complete"
                  ? i18nText("送信が完了しました")
                  : job.state === "error"
                    ? i18nText("送信に失敗しました")
                    : job.state === "paused"
                      ? i18nText("送信を中断しました")
                      : i18nText("請求書を送信しています")}
              </ProgressLabel>
              <ProgressValue />
            </Progress>
            <p data-testid="progress-count" className="flex items-center gap-2 text-ui text-muted-foreground tabular-nums">
              {job.state === "complete" && <CircleCheck aria-hidden="true" className="size-4 text-success" />}
              {job.state === "paused" && <Pause aria-hidden="true" className="size-4" />}
              {locale === "en" ? `${job.done} / ${TOTAL} invoices` : `${job.done} / ${TOTAL} 件`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button data-testid="progress-start" size="sm" variant="secondary" onClick={() => job.start()}>
                {i18nText("送信を始める")}
              </Button>
              <Button data-testid="progress-start-fail" size="sm" variant="secondary" onClick={() => job.start(25)}>
                {i18nText("途中で失敗させる")}
              </Button>
              <Button
                data-testid="progress-pause"
                size="sm"
                variant="secondary"
                disabled={job.state !== "running"}
                onClick={job.pause}
              >
                {i18nText("中断する")}
              </Button>
            </div>
          </div>
        </Row>
      </Section>

      <Section title={i18nText("円形")} lead={i18nText("スペースが限られる場合の補助的な形式。値の扱いは横方向と同じ。")}>
        <Row label="48 / 64 / 96px">
          <ProgressCircle data-testid="circle-sm" size="sm" value={25} aria-label={i18nText("送信の進み具合")} />
          <ProgressCircle data-testid="circle-default" value={60} aria-label={i18nText("送信の進み具合")} />
          <ProgressCircle data-testid="circle-lg" size="lg" value={100} aria-label={i18nText("送信の進み具合")} />
        </Row>
        <Row label={i18nText("不明・失敗")}>
          <ProgressCircle data-testid="circle-indeterminate" value={null} aria-label={i18nText("送信の準備")} />
          <ProgressCircle value={62} status="error" aria-label={i18nText("送信の進み具合（失敗）")} />
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <Progress value={99} className="max-w-xs">
              <ProgressLabel>{i18nText("処理しています")}</ProgressLabel>
              <ProgressValue />
            </Progress>
          }
          badNote={i18nText("時間の経過で進捗を進め、99% で止まる。実際の処理と関係がない。")}
          good={
            <Progress value={null} className="max-w-xs">
              <ProgressLabel>{i18nText("処理しています")}</ProgressLabel>
            </Progress>
          }
          goodNote={i18nText("進捗がわからない場合は、不明の表示にする。")}
        />
      </Section>
    </article>
  )
}
