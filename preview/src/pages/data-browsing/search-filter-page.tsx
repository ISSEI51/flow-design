import { useEffect, useMemo, useRef, useState } from "react"
import { DataAppLink as AppLink } from "./data-app-link"
import { ChevronDown, SlidersHorizontal } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DataTableAppliedFilters, DataTableSearch } from "@/components/ui/data-table"
import { Field, FieldItem, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { useBrowseData } from "@/patterns/browse-data"
import { countActiveFilters, useBrowseQuery } from "@/patterns/browse-query"

import { customers, regions } from "../../data/data-display/customers"
import { companyServer } from "../../data/data-browsing/company-server"
import { Compare, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { Bullets } from "../app-structure/parts"
import { CompanyBrowser } from "./company-browser"
import { localizedRegionLabel } from "./company-parts"
import { DemoControls, DemoFrame, Mock, Radio, Rules } from "./doc-parts"
import { usePreviewLocale } from "../../preview-locale"
import { englishAppliedFilterLabels } from "../data-display/table-control-labels"

// ---------------------------------------------------------------- 入力値と適用した検索語
// サーバー側の検索（300ms の Debounce）と、クライアント側の軽い検索（待たない）を切り替えて、違いを示す。
function SearchStateDemo() {
  const __previewLocale = usePreviewLocale()
  const [mode, setMode] = useState<"server" | "client">("server")
  const browse = useBrowseQuery({ defaultFilters: {}, debounceMs: mode === "server" ? 300 : 0 })
  const requests = useRef(0)
  const [log, setLog] = useState<string[]>([])
  // 模擬の要求。応答の時間を検索語ごとに変え、後に送った要求が先に返る場合を再現する（古い応答は表示しない）。
  const data = useBrowseData({
    query: browse.query.search,
    queryKey: `${mode}:${browse.query.search}`,
    // この模擬の要求は、中止（signal）に従わず、古い要求も応答を返す。古い応答を表示しないことは、要求ごとの番号の判定で確かめる。
    fetcher: (search) => {
      requests.current++
      setLog((l) => [...l.slice(-4), search === "" ? (__previewLocale === "en" ? "(empty)" : "（空）") : search])
      const latency = mode === "client" ? 0 : search.length % 2 === 1 ? 1500 : 150
      return new Promise<number>((resolve) => {
        setTimeout(() => {
          ;(window as unknown as { __fdStaleResponses?: string[] }).__fdStaleResponses?.push(search)
          resolve(customers.filter((c) => c.company.includes(search)).length)
        }, latency)
      })
    },
  })
  return (
    <DemoFrame testId="sf-search-state">
      <div className="flex flex-col gap-4">
        <DemoControls legend={__previewLocale === "en" ? "Search type" : "検索の種類"}>
          <Radio name="sf-mode" checked={mode === "server"} onChange={() => setMode("server")}>{__previewLocale === "en" ? "Server-side search (wait 300ms)" : "サーバー側の検索（300ms 待つ）"}</Radio>
          <Radio name="sf-mode" checked={mode === "client"} onChange={() => setMode("client")}>{__previewLocale === "en" ? "Lightweight client-side search (no waiting)" : "クライアント側の軽い検索（待たない）"}</Radio>
        </DemoControls>
        <DataTableSearch
          data-testid="sf-search-input"
          className="sm:max-w-80"
          placeholder={__previewLocale === "en" ? "Search by company name" : "会社名で検索"}
          value={browse.searchInput}
          onValueChange={browse.setSearchInput}
        />
        <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted-foreground">{__previewLocale === "en" ? "Input value" : "入力値"}</dt>
          <dd data-testid="sf-input-value">{browse.searchInput || (__previewLocale === "en" ? "(empty)" : "（空）")}</dd>
          <dt className="text-muted-foreground">{__previewLocale === "en" ? "Applied search term" : "適用した検索語"}</dt>
          <dd data-testid="sf-applied-value">{browse.query.search || (__previewLocale === "en" ? "(empty)" : "（空）")}</dd>
          <dt className="text-muted-foreground">{__previewLocale === "en" ? "Requested search term" : "要求した検索語"}</dt>
          <dd data-testid="sf-request-log">{log.join(" → ") || (__previewLocale === "en" ? "(none)" : "（なし）")}</dd>
          <dt className="text-muted-foreground">{__previewLocale === "en" ? "Results" : "結果"}</dt>
          <dd data-testid="sf-result" aria-live="polite">
            {data.isCurrent ? (__previewLocale === "en" ? `${data.data!.toLocaleString("en-US")} results for “${browse.query.search}”` : `${data.data!.toLocaleString("ja-JP")}件（「${browse.query.search}」の結果）`) : (__previewLocale === "en" ? "Loading" : "取得中")}
          </dd>
        </dl>
        <p className="text-caption text-muted-foreground">{__previewLocale === "en" ? "During Japanese conversion, neither the input value nor the applied search term change. Count after confirming the conversion. Search terms with an odd number of characters delay the response, ensuring that older responses do not overwrite newer results." : "日本語の変換中は、入力値も適用した検索語も変わらない。変換を確定してから数える。奇数の文字数の検索語は応答を遅らせ、古い応答が新しい結果を上書きしないことを確かめられる。"}</p>
      </div>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------- 少数の追加条件（Popover、即時適用）
type RegionFilters = { regions: string[] }

function PopoverFilterDemo() {
  const __previewLocale = usePreviewLocale()
  // クライアント側の軽い絞り込み。条件は即時に適用し、検索は待たない（debounceMs: 0）。
  const browse = useBrowseQuery<RegionFilters>({ defaultFilters: { regions: [] }, debounceMs: 0 })
  const { search, filters } = browse.query
  const count = useMemo(
    () => customers.filter((c) => c.company.includes(search) && (filters.regions.length === 0 || filters.regions.includes(c.region))).length,
    [search, filters]
  )
  const searchRef = useRef<HTMLInputElement>(null)
  const active = countActiveFilters(filters, { regions: [] })
  return (
    <DemoFrame testId="sf-popover">
      <div className="flex flex-col gap-4">
        <div role="search" aria-label={__previewLocale === "en" ? "Customer search and filtering (Popover example)" : "顧客の検索と絞り込み（Popover の例）"} className="flex flex-wrap items-center gap-3">
          <DataTableSearch ref={searchRef} className="sm:max-w-72" placeholder={__previewLocale === "en" ? "Search by company name" : "会社名で検索"} value={browse.searchInput} onValueChange={browse.setSearchInput} />
          <Popover>
            <PopoverTrigger render={<Button variant="outline" className="text-ui" data-testid="sf-popover-trigger" />}>
              <SlidersHorizontal />{__previewLocale === "en" ? "Region" : "地域"}{/* 隠れている適用済みの条件の数を、追加の条件のボタンに示す */}
              {filters.regions.length > 0 && <span className="tabular-nums">（{filters.regions.length}）</span>}
              <ChevronDown />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[min(22.5rem,calc(100vw-2rem))]">
              <PopoverHeader>
                <PopoverTitle>{__previewLocale === "en" ? "Region" : "地域"}</PopoverTitle>
              </PopoverHeader>
              <Field>
                <FieldSet>
                  <FieldLegend variant="label" className="sr-only">{__previewLocale === "en" ? "Region" : "地域"}</FieldLegend>
                  <div className="grid grid-cols-2 gap-x-4">
                    {regions.map((r) => (
                      <FieldItem key={r}>
                        <Checkbox
                          checked={filters.regions.includes(r)}
                          onCheckedChange={(c) =>
                            browse.setFilters({ regions: c ? [...filters.regions, r] : filters.regions.filter((x) => x !== r) })
                          }
                        />
                        <FieldLabel>{localizedRegionLabel(r, __previewLocale)}</FieldLabel>
                      </FieldItem>
                    ))}
                  </div>
                </FieldSet>
              </Field>
            </PopoverContent>
          </Popover>
        </div>
        {(active > 0 || search) && (
          <div className="flex flex-wrap items-center gap-2">
            <DataTableAppliedFilters
              labels={__previewLocale === "en" ? englishAppliedFilterLabels : undefined}
              filters={filters.regions.map((r) => ({
                id: r,
                label: __previewLocale === "en" ? "Region" : "地域",
                value: localizedRegionLabel(r, __previewLocale),
                onRemove: () => browse.setFilters({ regions: filters.regions.filter((x) => x !== r) }),
              }))}
            />
            {active > 0 && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  // 条件だけを解除する（検索語は残す）
                  browse.resetFilters()
                  searchRef.current?.focus()
                }}
              >{__previewLocale === "en" ? "Clear conditions only" : "条件だけを解除"}</Button>
            )}
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                browse.clearAll()
                searchRef.current?.focus()
              }}
            >{__previewLocale === "en" ? "Clear all search terms and criteria" : "検索語と条件をすべて解除"}</Button>
          </div>
        )}
        <p className="text-ui tabular-nums" data-testid="sf-popover-count" aria-live="polite">
          {__previewLocale === "en" ? `${count.toLocaleString("en-US")} items` : `${count.toLocaleString("ja-JP")}件`}
        </p>
      </div>
    </DemoFrame>
  )
}

function ServerOptions() {
  const __previewLocale = usePreviewLocale()
  const [count, setCount] = useState(companyServer.countMode)
  const [latency, setLatency] = useState(companyServer.latency.list)
  useEffect(() => {
    companyServer.countMode = count
    companyServer.latency.list = latency
    // ほかのページの例に設定を持ち越さない。
    return () => {
      companyServer.countMode = "exact"
      companyServer.latency.list = 600
    }
  }, [count, latency])
  return (
    <div className="flex flex-wrap gap-x-10 gap-y-2">
      <DemoControls legend={__previewLocale === "en" ? "Number of items (from the next retrieval)" : "件数（次の取得から）"}>
        <Radio name="sf-count" checked={count === "exact"} onChange={() => setCount("exact")}>{__previewLocale === "en" ? "Return the exact number of items" : "正確な件数を返す"}</Radio>
        <Radio name="sf-count" checked={count === "unknown"} onChange={() => setCount("unknown")}>{__previewLocale === "en" ? "Do not return the number of items" : "件数を返さない"}</Radio>
      </DemoControls>
      <DemoControls legend={__previewLocale === "en" ? "Time to response" : "応答までの時間"}>
        <Radio name="sf-latency" checked={latency === 600} onChange={() => setLatency(600)}>
          600ms
        </Radio>
        <Radio name="sf-latency" checked={latency === 2500} onChange={() => setLatency(2500)}>{__previewLocale === "en" ? "2.5 seconds" : "2.5 秒"}</Radio>
      </DemoControls>
    </div>
  )
}

export function SearchFilterPage() {
  const __previewLocale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / Data Browsing"
        name="Search & Filter"
        lead={__previewLocale === "en" ? "Search, filter, sort, and paginate to find the information you need. Always display the search field and frequently used criteria, and group together less frequently used criteria. Treat conditions being entered and conditions that have been applied separately." : "目的の情報を見つけるための検索、フィルター、ソート、ページ送り。検索欄とよく使う条件を常に見せ、使う頻度の低い条件はまとめる。入力中の条件と、適用した条件を分けて扱う。"}
      />

      <Section title={__previewLocale === "en" ? "Examples of operations that can be performed" : "操作できる例"} lead={__previewLocale === "en" ? "Server-side search and pagination. The search is applied 300ms after input stops, and other conditions are applied together in the Sheet. On smaller screens, conditions other than the search field are grouped together in the Drawer." : "サーバー側の検索とページ送り。検索は入力が止まってから 300ms 後に適用し、その他の条件は Sheet でまとめて適用する。狭い画面では、検索欄以外の条件を Drawer にまとめる。"}>
        <div className="flex flex-col gap-6">
          <ServerOptions />
          <DemoFrame>
            <CompanyBrowser testId="sf-demo" workspace="hq" />
          </DemoFrame>
          <AppLink href="#/browsing-app?page=customers">{__previewLocale === "en" ? "Open the verification screen (5 combinations)" : "検証画面（5 種類の組み合わせ）を開く"}</AppLink>
        </div>
      </Section>

      <Section title={__previewLocale === "en" ? "Input value and applied search term" : "入力値と、適用した検索語"} lead={__previewLocale === "en" ? "Separate the input value in the search field from the search term used in the request. Do not search for characters that are being converted. Do not overwrite new results with responses to old requests." : "検索欄の入力値と、要求に使う検索語を分ける。変換中の文字では検索しない。古い要求の応答で、新しい結果を上書きしない。"}>
        <SearchStateDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "A few additional conditions" : "少数の追加条件"} lead={__previewLocale === "en" ? "If there are few conditions, group them in the Popover and apply them immediately after selection. The button name indicates whether to clear up to the search term or only the filters." : "条件が少ない場合は Popover にまとめ、選んだらすぐに適用する。検索語まで解除するのか、条件だけを解除するのかを、ボタンの名前で示す。"}>
        <PopoverFilterDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Criteria for decision-making" : "判断基準"}>
        <Rules
          rows={[
            [(__previewLocale === "en" ? "Always display" : "常に表示する"), (__previewLocale === "en" ? "Search fields and common conditions (1 to 3 pieces). Write search targets for placeholders in the search field (search by company name and phone number)" : "検索欄と、よく使う条件（1〜3 個）。検索欄のプレースホルダーには検索の対象を書く（「会社名・電話番号で検索」）")],
            [(__previewLocale === "en" ? "Close" : "まとめる"), (__previewLocale === "en" ? "Low frequency conditions. For a few, Popover is a large number of sheets and mobile is Drawer or Sheet" : "使う頻度の低い条件。少数なら Popover、多数なら Sheet、モバイルは Drawer か Sheet")],
            [(__previewLocale === "en" ? "Apply immediately" : "即時に適用する"), (__previewLocale === "en" ? "Simple conditions such as Select and Checkbox (Principles)" : "Select、Checkbox などの単純な条件（原則）")],
            [(__previewLocale === "en" ? "Apply together" : "まとめて適用する"), (__previewLocale === "en" ? "For multiple combined conditions, apply the edited conditions with Apply. Cancel, Escape, or closing the panel discards the edits." : "複数の条件を組み合わせる場合。編集中の条件を「適用する」で反映し、キャンセル、Escape、閉じる操作では破棄する")],
            ["Debounce", (__previewLocale === "en" ? "Server-side search is 300ms. We don't wait for the client to search for light. High load and high cost search can be executed by search button" : "サーバー側の検索は 300ms。クライアント側の軽い検索は待たない。高負荷・高コストな検索は検索ボタンで実行してよい")],
            [(__previewLocale === "en" ? "1 Back to Page" : "1 ページ目に戻す"), (__previewLocale === "en" ? "Change search terms, filters and sorts. Change the page size to the page containing the line at the beginning of the display (Pagination v0.1)" : "検索語、フィルター、ソートを変えたとき。ページサイズの変更は、表示していた先頭の行を含むページへ移る（Pagination v0.1）")],
            [(__previewLocale === "en" ? "Number" : "件数"), (__previewLocale === "en" ? "Shows only if you know the exact total number. If you don't know, only the range in display. The number of re-acquisitions is different from new results with a thin color" : "正確な総件数がわかる場合だけ示す。わからない場合は表示中の範囲だけを示す。再取得中の件数は、薄い色にして新しい結果と区別する")],
          ]}
        />
      </Section>

      <Section title={__previewLocale === "en" ? "Currently applied filters" : "適用中の条件"}>
        <Bullets
          items={[
            (__previewLocale === "en" ? "The condition that is always displayed (which looks different in Select) does not appear overlapping with Chip." : "常に表示している条件（Select の中に値が見える）は、Chip に重複して表示しない。"),
            (__previewLocale === "en" ? "Show only grouped, hidden conditions as removable chips. Distinguish a chip from a status badge and provide a clear accessible removal name, such as “Remove region: Kanto”, with a usable target size." : "まとめた条件（隠れている条件）だけを Chip で示し、個別に解除できるようにする。Chip は状態を示す Badge と区別し、解除の名前（「地域：関東の条件を解除」）と押せる範囲を持たせる。"),
            (__previewLocale === "en" ? "If there is no condition, neither Chip nor Release button is displayed." : "条件がないときは、Chip も解除のボタンも表示しない。"),
          ]}
        />
      </Section>

      <Section title={__previewLocale === "en" ? "Use/Avoid" : "使う・避ける"}>
        <Compare
          bad={
            <Mock label={__previewLocale === "en" ? "Example of the contract status shown in Select also being displayed in Chip" : "Select に見えている契約状況を、Chip にも重複して表示した例"}>
              <div className="flex gap-2 text-ui">
                <span className="rounded-lg border border-input px-3 py-2">{__previewLocale === "en" ? "Contract status: Under contract" : "契約状況：契約中"}</span>
                <span className="rounded-lg border border-input px-3 py-2">{__previewLocale === "en" ? "Other criteria" : "その他の条件"}</span>
              </div>
              <div className="flex gap-2 text-ui">
                <span className="rounded-sm bg-secondary px-3 py-1">{__previewLocale === "en" ? "Contract status: Under contract ×" : "契約状況：契約中 ×"}</span>
                <span className="rounded-sm bg-secondary px-3 py-1">{__previewLocale === "en" ? "Region: Kanto ×" : "地域：関東 ×"}</span>
              </div>
            </Mock>
          }
          badNote={__previewLocale === "en" ? "If the visible criteria are also listed in the Chip, the same information will be read twice." : "見えている条件を Chip にも並べると、同じ情報を 2 回読むことになる。"}
          good={
            <Mock label={__previewLocale === "en" ? "Example showing only the hidden region criteria in the Chip" : "隠れている地域の条件だけを Chip で示した例"}>
              <div className="flex gap-2 text-ui">
                <span className="rounded-lg border border-input px-3 py-2">{__previewLocale === "en" ? "Contract status: Under contract" : "契約状況：契約中"}</span>
                <span className="rounded-lg border border-input px-3 py-2">{__previewLocale === "en" ? "Other conditions (1)" : "その他の条件（1）"}</span>
              </div>
              <div className="flex gap-2 text-ui">
                <span className="rounded-sm bg-secondary px-3 py-1">{__previewLocale === "en" ? "Region: Kanto ×" : "地域：関東 ×"}</span>
              </div>
            </Mock>
          }
          goodNote={__previewLocale === "en" ? "Only show the hidden criteria and add the number of items to the \"Additional criteria\" button." : "隠れている条件だけを示し、追加の条件のボタンに件数を添える。"}
        />
        <Compare
          bad={
            <Mock label={__previewLocale === "en" ? "Example of displaying \"Approximately 1,000\" when the total number of items is unknown" : "総件数がわからないのに、約 1,000 件と表示した例"}>
              <p className="text-ui">{__previewLocale === "en" ? "Approximately 1,000 items" : "約 1,000件"}</p>
            </Mock>
          }
          badNote={__previewLocale === "en" ? "Fictitious numbers can lead to incorrect judgments." : "架空の件数は、判断を誤らせる。"}
          good={
            <Mock label={__previewLocale === "en" ? "Example showing only the currently displayed range because the total number of items is unknown" : "総件数がわからないため、表示中の範囲だけを示した例"}>
              <p className="text-ui">{__previewLocale === "en" ? "Displaying items 1–20" : "1〜20件目を表示中"}</p>
            </Mock>
          }
          goodNote={__previewLocale === "en" ? "Only the known range is shown, and navigation is controlled by the presence or absence of the next page." : "わかっている範囲だけを示し、次のページの有無で移動を制御する。"}
        />
        <Compare
          bad={
            <Mock label={__previewLocale === "en" ? "Search field with \"Search\" as the only placeholder" : "プレースホルダーが「検索」だけの検索欄"}>
              <span className="rounded-lg border border-input px-4 py-3 text-ui text-muted-foreground">{__previewLocale === "en" ? "Search" : "検索"}</span>
            </Mock>
          }
          badNote={__previewLocale === "en" ? "I don't know what I can search for." : "何で検索できるかがわからない。"}
          good={
            <Mock label={__previewLocale === "en" ? "The placeholder is the search field for \"Search by company name or phone number\"." : "プレースホルダーが「会社名・電話番号で検索」の検索欄"}>
              <span className="rounded-lg border border-input px-4 py-3 text-ui text-muted-foreground">{__previewLocale === "en" ? "Search by company name and phone number" : "会社名・電話番号で検索"}</span>
            </Mock>
          }
          goodNote={__previewLocale === "en" ? "Write the search target in the user's own words." : "検索の対象を、利用者の言葉で書く。"}
        />
      </Section>
    </article>
  )
}
