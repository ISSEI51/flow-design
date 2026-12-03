import { useState } from "react"

import { Button } from "@/components/ui/button"
import { PageLayout } from "@/patterns/page-layout"
import { Section, SectionDescription, SectionHeader, SectionHeading, SectionTitle } from "@/patterns/section-layout"

import { analysisServer, type AnalysisRequestKind } from "../../data/data-analysis/analysis-server"
import { useSession } from "./analysis-session"
import { opsTicker } from "./operations-dashboard"
import { usePreviewLocale } from "../../preview-locale"

// 検証用の操作（製品の画面には含めない）。模擬のサーバーの応答の時間、取得の失敗、権限、予測の有無、リアルタイムの更新を切り替える。

const regionsByPage: Record<string, [AnalysisRequestKind, string][]> = {
  business: [
    ["overview", "主要な指標"],
    ["trend", "MRR の推移"],
    ["bridge", "増減の内訳"],
    ["profit", "地域別の営業利益"],
  ],
  retention: [
    ["retention", "解約の状況"],
    ["trend", "解約率の推移"],
    ["breakdown", "内訳"],
    ["accounts", "解約した企業"],
    ["account", "企業の詳細"],
  ],
  "retention-accounts": [["accounts", "企業の一覧"]],
  account: [["account", "企業の詳細"]],
  operations: [["ops-transfers", "口座振替の処理状況"]],
}
const englishRegionLabels: Record<string, string> = {
  "主要な指標": "Key metrics", "MRR の推移": "MRR trend", "増減の内訳": "Change breakdown",
  "地域別の営業利益": "Operating income by region", "解約の状況": "Churn overview",
  "解約率の推移": "Churn-rate trend", "内訳": "Breakdown", "解約した企業": "Churned companies",
  "企業の詳細": "Company details", "企業の一覧": "Company list", "口座振替の処理状況": "Bank-transfer processing status",
}

export function AnalysisControls({ page, onReload }: { page: string; onReload: () => void }) {
  const __previewLocale = usePreviewLocale()
  const { session, setSession } = useSession()
  const [, force] = useState(0)
  const set = (fn: () => void) => {
    fn()
    force((n) => n + 1)
  }
  const radio = (name: string, value: string, current: string, label: string, onChange: () => void) => (
    <label key={value} className="flex min-h-10 cursor-pointer items-center gap-2">
      <input type="radio" name={name} value={value} checked={current === value} onChange={onChange} className="size-4 accent-[var(--primary)]" />
      {label}
    </label>
  )
  const targets = regionsByPage[page] ?? []
  return (
    <PageLayout width="wide" className="pt-0" data-testid="analysis-controls">
      <Section divider>
        <SectionHeader>
          <SectionHeading>
            <SectionTitle>{__previewLocale === "en" ? "Operations for verification" : "検証用の操作"}</SectionTitle>
            <SectionDescription>{__previewLocale === "en" ? "Configuration of a simulated server. Not included in the product screen. Changes will be reflected from the next retrieval (they will be reflected immediately with \"Rebuild screen\")." : "模擬のサーバーの設定。製品の画面には含めない。変更は次の取得から反映する（「画面を作り直す」ですぐに反映する）。"}</SectionDescription>
          </SectionHeading>
        </SectionHeader>
        <div className="grid gap-6 text-ui @3xl/page:grid-cols-2">
          <fieldset className="flex flex-wrap items-center gap-x-4">
            <legend className="mb-1 font-medium">{__previewLocale === "en" ? "Time to response" : "応答までの時間"}</legend>
            {(
              [
                [100, "短い（100ms）"],
                [350, "標準（350ms）"],
                [3000, "長い（3 秒）"],
              ] as const
            ).map(([ms, label]) => radio("analysis-latency", String(ms), String(analysisServer.latency.default), __previewLocale === "en" ? ({ 100: "Short (100 ms)", 350: "Standard (350 ms)", 3000: "Long (3 seconds)" } as Record<number, string>)[ms] : label, () => set(() => (analysisServer.latency = { default: ms }))))}
          </fieldset>
          <fieldset className="flex flex-wrap items-center gap-x-4">
            <legend className="mb-1 font-medium">{__previewLocale === "en" ? "Workspace (data scope)" : "ワークスペース（データのスコープ）"}</legend>
            {radio("analysis-ws", "hq", session.workspace, __previewLocale === "en" ? "Head office (all regions)" : "本社（すべての地域）", () => setSession({ workspace: "hq" }))}
            {radio("analysis-ws", "kyushu", session.workspace, __previewLocale === "en" ? "Kyushu branch" : "九州支店", () => setSession({ workspace: "kyushu" }))}
          </fieldset>
          <fieldset className="flex flex-wrap items-center gap-x-4">
            <legend className="mb-1 font-medium">{__previewLocale === "en" ? "Permission to view details" : "明細の閲覧の権限"}</legend>
            {radio("analysis-role", "manager", session.role, __previewLocale === "en" ? "Manager (all companies)" : "管理者（すべて）", () => setSession({ role: "manager" }))}
            {radio("analysis-role", "staff", session.role, __previewLocale === "en" ? "Staff (some companies excluded)" : "担当者（一部の取引先を除く）", () => setSession({ role: "staff" }))}
          </fieldset>
          <fieldset className="flex flex-wrap items-center gap-x-4">
            <legend className="mb-1 font-medium">{__previewLocale === "en" ? "Number of details in the list that cannot be viewed" : "一覧の、閲覧できない明細の件数"}</legend>
            {radio("analysis-hidden", "show", session.hiddenCountPolicy, __previewLocale === "en" ? "Show the count" : "件数を示す", () => setSession({ hiddenCountPolicy: "show" }))}
            {radio("analysis-hidden", "hide", session.hiddenCountPolicy, __previewLocale === "en" ? "Hide the count in lists" : "一覧では件数を示さない", () => setSession({ hiddenCountPolicy: "hide" }))}
            <p className="w-full text-caption text-muted-foreground">{__previewLocale === "en" ? "Setting to hide only the number of items in the list. Regardless of whether there are details that cannot be viewed, the response and text in the list will be in the same format. Since the aggregated indicator (number of companies that have canceled) is displayed, it can be inferred from the difference between the indicator and the number of items in the list. The scope of disclosure of aggregated values is determined separately by the product." : "一覧の件数だけを隠す設定。閲覧できない明細の有無にかかわらず、一覧の応答と文は同じ形になる。集計の指標（解約した企業数）は表示するため、指標と一覧の件数の差から推測できる。集計値の公開の範囲は、製品が別に決める。"}</p>
          </fieldset>
          <fieldset className="flex flex-wrap items-center gap-x-4">
            <legend className="mb-1 font-medium">{__previewLocale === "en" ? "Details of companies without viewing permissions" : "閲覧の権限がない企業の詳細"}</legend>
            {radio("analysis-forbidden", "forbidden", session.forbiddenDetail, __previewLocale === "en" ? "Show a permission error" : "権限不足として示す", () => setSession({ forbiddenDetail: "forbidden" }))}
            {radio("analysis-forbidden", "not-found", session.forbiddenDetail, __previewLocale === "en" ? "Show the same message as not found" : "存在しない場合と同じに示す", () => setSession({ forbiddenDetail: "not-found" }))}
            <p className="w-full text-caption text-muted-foreground">{__previewLocale === "en" ? "When shown as insufficient authority, it is clear that the company exists and is included in the aggregation. If the existence of the company itself is confidential, it is shown in the same way as if it did not exist (the difference in the actual response is eliminated by the backend)." : "権限不足として示すと、企業が存在し、集計に含まれることがわかる。企業の存在そのものが機密の場合は、存在しない場合と同じに示す（実際の応答の違いはバックエンドがなくす）。"}</p>
          </fieldset>
          <fieldset className="flex flex-wrap items-center gap-x-4">
            <legend className="mb-1 font-medium">{__previewLocale === "en" ? "Aggregation time zone" : "集計のタイムゾーン"}</legend>
            {radio("analysis-tz", "Asia/Tokyo", session.timeZone, "Asia/Tokyo", () => setSession({ timeZone: "Asia/Tokyo" }))}
            {radio("analysis-tz", "America/New_York", session.timeZone, "America/New_York", () => setSession({ timeZone: "America/New_York" }))}
          </fieldset>
          <label className="flex min-h-10 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={analysisServer.ignoreAbort}
              onChange={(e) => set(() => (analysisServer.ignoreAbort = e.target.checked))}
              className="size-4 accent-[var(--primary)]"
              data-testid="ignore-abort"
            />{__previewLocale === "en" ? "API that ignores cancellation (old responses will also arrive later)" : "中止を無視する API（古い応答も後から届く）"}</label>
          {page === "business" && (
            <fieldset className="flex flex-wrap items-center gap-x-4">
              <legend className="mb-1 font-medium">{__previewLocale === "en" ? "Forecast data" : "予測のデータ"}</legend>
              {radio("analysis-forecast", "on", analysisServer.forecast ? "on" : "off", __previewLocale === "en" ? "Return forecast data" : "返す", () => set(() => (analysisServer.forecast = true)))}
              {radio("analysis-forecast", "off", analysisServer.forecast ? "on" : "off", __previewLocale === "en" ? "Do not return forecast data" : "返さない", () => set(() => (analysisServer.forecast = false)))}
            </fieldset>
          )}
          {targets.length > 0 && (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 font-medium">{__previewLocale === "en" ? "Area where retrieval fails (always fails)" : "取得を失敗させる領域（常に失敗）"}</legend>
              <div className="flex flex-wrap gap-x-4">
                {targets.map(([kind, label]) => (
                  <label key={kind} className="flex min-h-10 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(analysisServer.alwaysFail[kind])}
                      onChange={(e) => set(() => (analysisServer.alwaysFail[kind] = e.target.checked))}
                      className="size-4 accent-[var(--primary)]"
                      data-testid={`fail-${kind}`}
                    />
                    {__previewLocale === "en" ? englishRegionLabels[label] ?? label : label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {page === "operations" && (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" size="xs" onClick={() => opsTicker.reset()}>{__previewLocale === "en" ? "Reset the monitoring time to 14:30" : "監視の時刻を 14:30 に戻す"}</Button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 @3xl/page:col-span-2">
            <Button variant="outline" size="xs" onClick={onReload} data-testid="analysis-rebuild">{__previewLocale === "en" ? "Recreate the screen" : "画面を作り直す"}</Button>
          </div>
        </div>
      </Section>
    </PageLayout>
  )
}
