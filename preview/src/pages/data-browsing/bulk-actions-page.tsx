import { useEffect, useState } from "react"
import { DataAppLink as AppLink } from "./data-app-link"

import { companyServer, type BulkMode } from "../../data/data-browsing/company-server"
import { Compare, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { Bullets } from "../app-structure/parts"
import { CompanyBrowser } from "./company-browser"
import { DemoControls, DemoFrame, Mock, Radio, Rules } from "./doc-parts"
import { usePreviewLocale } from "../../preview-locale"

const modes: [BulkMode, string][] = [
  ["success", "すべて成功"],
  ["partial", "一部失敗"],
  ["fail", "すべて失敗"],
  ["unknown", "一部の結果が不明"],
  ["request-unknown", "通信が切れる"],
  ["request-fail", "要求を受け付けない"],
  ["incomplete", "結果が足りない・重複する"],
]
const englishModes: Record<BulkMode, string> = {
  success: "All succeeded", partial: "Partially failed", fail: "All failed", unknown: "Some results unknown",
  "request-unknown": "Connection lost", "request-fail": "Request rejected", incomplete: "Missing or duplicate results",
}

function BulkOptions() {
  const __previewLocale = usePreviewLocale()
  const [mode, setMode] = useState<BulkMode>(companyServer.bulkMode)
  const [progress, setProgress] = useState(companyServer.bulkReportsProgress)
  useEffect(() => {
    companyServer.bulkMode = mode
    companyServer.bulkReportsProgress = progress
    return () => {
      companyServer.bulkMode = "success"
      companyServer.bulkReportsProgress = true
    }
  }, [mode, progress])
  return (
    <div className="flex flex-col gap-2">
      <DemoControls legend={__previewLocale === "en" ? "Results from the simulated server" : "模擬のサーバーの結果"}>
        {modes.map(([v, l]) => (
          <Radio key={v} name="ba-mode" checked={mode === v} onChange={() => setMode(v)}>
            {__previewLocale === "en" ? englishModes[v] : l}
          </Radio>
        ))}
      </DemoControls>
      <DemoControls legend={__previewLocale === "en" ? "Progress" : "進捗"}>
        <Radio name="ba-progress" checked={progress} onChange={() => setProgress(true)}>{__previewLocale === "en" ? "Report actual progress" : "実際の進捗を報告する"}</Radio>
        <Radio name="ba-progress" checked={!progress} onChange={() => setProgress(false)}>{__previewLocale === "en" ? "Do not report progress" : "進捗を報告しない"}</Radio>
      </DemoControls>
    </div>
  )
}

export function BulkActionsPage() {
  const __previewLocale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / Data Browsing"
        name="Bulk Actions"
        lead={__previewLocale === "en" ? "Perform operations on multiple selected rows at once. Distinguish between the scope of selection (this page, all search results) and fix the target when execution begins. Communicate success, failure, and unknown results separately." : "選んだ複数の行に、まとめて操作する。選択の範囲（このページ、検索結果の全件）を区別し、実行を始めた時点で対象を固定する。成功、失敗、結果の不明を分けて伝える。"}
      />

      <Section title={__previewLocale === "en" ? "Examples of operations that can be performed" : "操作できる例"} lead={__previewLocale === "en" ? "When a row is selected, the row showing the number of items changes to a batch operation bar (the position of the table does not change). Select across pages, select all items in the search results, and change or delete the person in charge. If some rows fail, you can leave only the failed rows selected and retry only those rows." : "行を選ぶと、件数の行が一括操作のバーに変わる（表の位置は動かない）。ページをまたいで選び、検索結果の全件を選び、担当者の変更や削除を実行する。一部失敗では、失敗した行だけを選択したまま残し、その行だけを再試行できる。"}>
        <div className="flex flex-col gap-6">
          <BulkOptions />
          <DemoFrame>
            <CompanyBrowser testId="ba-demo" workspace="hq" features={{ bulk: true }} />
          </DemoFrame>
          <AppLink href="#/browsing-app?page=customers">{__previewLocale === "en" ? "On the verification screen, try it in combination with switching the display format." : "検証画面で、表示形式の切り替えと組み合わせて試す"}</AppLink>
        </div>
      </Section>

      <Section title={__previewLocale === "en" ? "Selection range" : "選択の範囲"}>
        <Rules
          rows={[
            [(__previewLocale === "en" ? "Select a page" : "ページ内の選択"), (__previewLocale === "en" ? "The header checkbox selects only selectable rows on the current page. It is indeterminate when only some rows are selected." : "見出しの Checkbox は、表示中のページの選択できる行だけを選ぶ。一部を選んでいるときは Indeterminate")],
            [(__previewLocale === "en" ? "Select Page" : "ページをまたぐ選択"), (__previewLocale === "en" ? "Keep selections by row ID when filters, sorting, or pages change. Show hidden selections, for example, “3 selected (including 2 outside this page).”" : "行の ID で持ち、フィルター、ソート、ページを変えても残す。表示していない件数を「3件を選択中（表示していない 2件を含む）」と示す")],
            [(__previewLocale === "en" ? "All search results" : "検索結果の全件"), (__previewLocale === "en" ? "Another explicit operation after choosing all of the pages. The search condition and the ID of the removed line. If you don't know the exact number of cases, it will not show the number of cases." : "ページ内をすべて選んだ後の、別の明示的な操作。検索条件と、外した行の ID で持つ。正確な件数がわからない場合は件数を示さない")],
            [(__previewLocale === "en" ? "When changing conditions" : "条件を変えたとき"), (__previewLocale === "en" ? "Clear selection of all matching results when conditions change, and announce it so the selection cannot expand silently. Alternatively, keep the original conditions and label the original 580 matches." : "全件の選択は解除し、そのことを知らせる（選択の対象が暗黙に広がらない）。もう 1 つの方式として、元の条件に固定して「元の条件の 580件」と示す方式がある")],
            [(__previewLocale === "en" ? "Relationship with display of details" : "詳細の表示との関係"), (__previewLocale === "en" ? "Keep the selected state for bulk actions (row background) separate from the row whose details are open (leading border)." : "一括操作の選択（面の色）と、詳細を表示中の行（左端の線）を別に持つ")],
            [(__previewLocale === "en" ? "Scope" : "スコープ"), (__previewLocale === "en" ? "Do not carry the selection over to another workspace or account" : "別のワークスペースやアカウントに選択を持ち越さない")],
          ]}
        />
      </Section>

      <Section title={__previewLocale === "en" ? "Implementation and results" : "実行と結果"}>
        <Bullets
          items={[
            (__previewLocale === "en" ? "Put 1 to 3 operations directly, and put them in Dropdown Menu. Based on Secondary and Ghost, dangerous operations make Destructive characters color." : "よく使う操作を 1〜3 個直接置き、その他は Dropdown Menu にまとめる。Secondary と Ghost を基本にし、危険な操作は Destructive の文字の色にする。"),
            (__previewLocale === "en" ? "Confirm irreversible actions such as deletion in an Alert Dialog. State the target, count, change, and whether it can be undone." : "削除などの不可逆な操作は Alert Dialog で確かめる。対象、件数、変更の内容、取り消せるかを示す。"),
            (__previewLocale === "en" ? "Revoke low-risk operations (changes in person) can be executed without checking and revoked by Toast's \"Revert\"." : "取り消せる低リスクの操作（担当者の変更）は、確認を挟まずに実行し、Toast の「元に戻す」で取り消せる。"),
            (__previewLocale === "en" ? "Fix the target at the time of execution. Even if you change the selection or condition while running, the target is not changed. Do not accept the same operation while running." : "実行を始めた時点で対象を固定する。実行中に選択や条件を変えても、対象は変わらない。実行中は同じ操作を受け付けない。"),
            (__previewLocale === "en" ? "Show progress only if you can get actual progress." : "実際の進捗を取得できる場合だけ、進捗を示す。"),
            (__previewLocale === "en" ? "Clear selection for successful rows and retain failed rows. For unknown results, offer status checking instead of a retry button." : "成功した行の選択を解除し、失敗した行は選択を残す。結果が不明な行は再試行のボタンを置かず、最新の状態の確認を促す。"),
            (__previewLocale === "en" ? "Do not report an important partial failure only in a Toast. Keep it above the list until the person closes it." : "重要な部分失敗は、Toast だけで伝えない。一覧の上に、利用者が閉じるまで残す。"),
          ]}
        />
      </Section>

      <Section title={__previewLocale === "en" ? "Use/Avoid" : "使う・避ける"}>
        <Compare
          bad={
            <Mock label={__previewLocale === "en" ? "Only confirming with \"Are you sure?\"" : "「本当によろしいですか？」だけの確認"}>
              <p className="text-heading">{__previewLocale === "en" ? "Are you sure?" : "本当によろしいですか？"}</p>
              <div className="flex justify-end gap-2 text-ui">
                <span className="rounded-md px-3 py-2">{__previewLocale === "en" ? "No" : "いいえ"}</span>
                <span className="rounded-md bg-destructive px-3 py-2 text-destructive-foreground">{__previewLocale === "en" ? "Yes" : "はい"}</span>
              </div>
            </Mock>
          }
          badNote={__previewLocale === "en" ? "I don't know what, how many, how to change, or whether I can cancel it." : "何を、何件、どう変えるのか、取り消せるのかがわからない。"}
          good={
            <Mock label={__previewLocale === "en" ? "Confirmation of deletion indicating the target, number of items, and that it cannot be undone" : "対象、件数、取り消せないことを示した削除の確認"}>
              <p className="text-heading">{__previewLocale === "en" ? "Do you want to delete 12 customers?" : "12件の顧客を削除しますか？"}</p>
              <p className="text-ui text-muted-foreground">{__previewLocale === "en" ? "Targets: Aoba Seisakusho Co., Ltd., Asahi Shoji Co., Ltd., and 10 others. Once deleted, they cannot be restored." : "対象：株式会社青葉製作所、朝日商事 ほか 10件。削除すると元に戻せません。"}</p>
              <div className="flex justify-end gap-2 text-ui">
                <span className="rounded-md px-3 py-2">{__previewLocale === "en" ? "Cancel" : "キャンセル"}</span>
                <span className="rounded-md bg-destructive px-3 py-2 text-destructive-foreground">{__previewLocale === "en" ? "Delete 12 items" : "12件を削除する"}</span>
              </div>
            </Mock>
          }
          goodNote={__previewLocale === "en" ? "The action and the number of items should also be written on the Execute button." : "実行のボタンにも、操作と件数を書く。"}
        />
        <Compare
          bad={
            <Mock label={__previewLocale === "en" ? "Example of notifying some failures only with a Toast that disappears after a few seconds" : "一部の失敗を、数秒で消える Toast だけで知らせた例"}>
              <p className="ml-auto rounded-md bg-foreground px-3 py-2 text-ui text-background">{__previewLocale === "en" ? "Some updates failed" : "一部の更新に失敗しました"}</p>
            </Mock>
          }
          badNote={__previewLocale === "en" ? "It is not possible to determine which rows failed, and it is also unclear which ones should be retried." : "どの行が失敗したかを確かめられず、再試行の対象もわからない。"}
          good={
            <Mock label={__previewLocale === "en" ? "Example of the number of completed and failed items, the failed rows and reasons, and a retry of only the failed rows being left at the top of the list" : "完了と失敗の件数、失敗した行と理由、失敗した行だけの再試行を一覧の上に残した例"}>
              <p className="text-ui font-medium">{__previewLocale === "en" ? "Changes to 9 out of 12 responsible parties have been completed." : "12件のうち、9件の担当者の変更が完了しました"}</p>
              <p className="text-ui text-muted-foreground">{__previewLocale === "en" ? "3 failures: Asahi Trading (being edited by another user)…" : "失敗 3件：朝日商事（ほかの利用者が編集中）…"}</p>
              <span className="w-fit rounded-md bg-secondary px-3 py-1.5 text-ui">{__previewLocale === "en" ? "Retry the 3 failed items" : "失敗した 3件を再試行"}</span>
            </Mock>
          }
          goodNote={__previewLocale === "en" ? "Leave the results at the top of the list and keep only the failed rows selected." : "結果を一覧の上に残し、失敗した行だけを選択したままにする。"}
        />
      </Section>
    </article>
  )
}
