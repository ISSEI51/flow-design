import { useState } from "react"

import { Button } from "@/components/ui/button"
import {
  CursorPagination,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  PaginationControls,
} from "@/components/ui/pagination"

import { fetchCustomersByCursor } from "../../data/data-display/customers"
import { PageHeader } from "../../layout/page-header"
import { Row, Section } from "../../layout/section"
import { usePreviewLocale } from "../../preview-locale"
import { englishPaginationLabels } from "./table-control-labels"


function Controlled({
  total,
  testId,
  initialPage = 1,
  initialSize = 50,
  disabled,
}: {
  total?: number
  testId: string
  initialPage?: number
  initialSize?: number
  disabled?: boolean
}) {
  const en = usePreviewLocale() === "en"
  const [page, setPage] = useState(initialPage)
  const [size, setSize] = useState(initialSize)
  return (
    <div data-testid={testId} className="w-full">
      <PaginationControls
        page={page}
        pageSize={size}
        totalCount={total}
        hasNextPage={total === undefined ? page < 4 : undefined}
        disabled={disabled}
        unit={en ? " items" : undefined}
        labels={en ? englishPaginationLabels : undefined}
        aria-label={en ? "Pagination" : undefined}
        onPageChange={setPage}
        onPageSizeChange={(s, p) => {
          setSize(s)
          setPage(p)
        }}
      />
      <p className="mt-2 text-caption text-muted-foreground" data-testid={`${testId}-state`}>
        page={page} pageSize={size}
      </p>
    </div>
  )
}

// 絞り込みで総件数が減る例。存在しないページは表示しない。
function Shrinking() {
  const en = usePreviewLocale() === "en"
  const [total, setTotal] = useState(580)
  const [page, setPage] = useState(12)
  return (
    <div data-testid="pagination-shrink" className="w-full">
      <div className="mb-4 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setTotal(580)}>
          {en ? "580 items" : "580件"}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setTotal(130)} data-testid="pagination-shrink-130">
          {en ? "Filter to 130 items" : "絞り込み（130件）"}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setTotal(0)} data-testid="pagination-shrink-0">
          {en ? "Filter to 0 items" : "絞り込み（0件）"}
        </Button>
      </div>
      <PaginationControls page={page} pageSize={50} totalCount={total} onPageChange={setPage} unit={en ? " items" : undefined} labels={en ? englishPaginationLabels : undefined} aria-label={en ? "Pagination" : undefined} />
      <p className="mt-2 text-caption text-muted-foreground" data-testid="pagination-shrink-state">
        page={page}
      </p>
    </div>
  )
}

function Cursor() {
  const en = usePreviewLocale() === "en"
  const [cursor, setCursor] = useState<string | null>(null)
  const [size, setSize] = useState(25)
  const result = fetchCustomersByCursor(cursor, size)
  return (
    <div data-testid="pagination-cursor" className="w-full">
      <CursorPagination
        hasPrevious={result.prev !== null}
        hasNext={result.next !== null}
        onPrevious={() => setCursor(result.prev)}
        onNext={() => setCursor(result.next)}
        shownCount={result.rows.length}
        pageSize={size}
        onPageSizeChange={(s) => {
          setSize(s)
          setCursor(null)
        }}
        unit={en ? " items" : undefined}
        labels={en ? englishPaginationLabels : undefined}
        aria-label={en ? "Cursor pagination" : undefined}
      />
      <p className="mt-2 text-caption text-muted-foreground" data-testid="pagination-cursor-state">
        {en ? "First: " : "先頭："}{result.rows[0]?.id}
      </p>
    </div>
  )
}

// プレビューでは移動しない。製品ではルーターのリンクとして使う。
const stay = (e: { preventDefault: () => void }) => e.preventDefault()

export function PaginationPage() {
  const en = usePreviewLocale() === "en"
  const copy = (ja: string, english: string) => en ? english : ja
  return (
    <article>
      <PageHeader
        name="Pagination"
        lead={copy("多くのデータの中で、いまどこを見ているかと全体の量を示しながら移動する。表の下に置く。", "Move through a large data set while showing the current position and total. Place pagination below the table.")}
      />

      <Section title={copy("標準の組み合わせ", "Standard controls")} lead={copy("表示範囲と総件数、表示件数、ページ番号、前後の移動。表示件数の初期値は 50 件。", "Show the range, total, page size, page numbers, and previous and next controls. The initial page size is 50.")}>
        <Row label={copy("1 ページだけ", "One page")} note={copy("30 件。前へと次へは無効にし、ページ番号は 1 だけ", "30 items; only page 1 is available")}>
          <Controlled total={30} testId="pagination-single" />
        </Row>
        <Row label={copy("少ないページ", "Few pages")} note={copy("ページ数が 7 以下なら、すべてのページを並べる", "Show every page when there are seven or fewer")}>
          <Controlled total={180} testId="pagination-few" />
        </Row>
        <Row label={copy("多いページ", "Many pages")} note={copy("省略記号を使う。並びの長さを一定にし、押す位置を動かさない。最初と最後への移動を付ける", "Use an ellipsis, keep controls in stable positions, and offer first and last page actions")}>
          <Controlled total={5800} initialPage={20} testId="pagination-many" />
        </Row>
        <Row label={copy("最初・最後のページ", "First and last pages")} note={copy("前へ（最初）と次へ（最後）を無効にする", "Disable unavailable navigation actions")}>
          <div className="flex w-full flex-col gap-6">
            <Controlled total={580} testId="pagination-first" />
            <Controlled total={580} initialPage={12} testId="pagination-last" />
          </div>
        </Row>
      </Section>

      <Section title={copy("件数の変化", "Changing totals")} lead={copy("表示件数を変えたときは、表示していた先頭の項目を含むページへ移る。絞り込みでページ数が減ったときは、存在するページへ移る。", "When the page size changes, retain the first visible item. When filtering reduces the page count, move to an existing page.")}>
        <Row label={copy("総件数が減る", "Total decreases")} note={copy("12 ページ目を表示中に絞り込む", "Filter while viewing page 12")}>
          <Shrinking />
        </Row>
        <Row label={copy("0 件", "Zero items")} note={copy("範囲の代わりに 0 件と示し、移動を無効にする", "Show zero instead of a range and disable navigation")}>
          <Controlled total={0} testId="pagination-zero" />
        </Row>
        <Row label={copy("処理中", "Loading")} note={copy("disabled。読み込み中は移動を受け付けない。現在のページは示したままにする", "Disable navigation during loading while keeping the current page visible")}>
          <Controlled total={580} initialPage={3} testId="pagination-disabled" disabled />
        </Row>
      </Section>

      <Section title={copy("総件数がわからないとき", "Unknown total")} lead={copy("取得していない総件数、ページ数、現在の位置を推測して表示しない。", "Do not guess a total, page count, or position the server has not returned.")}>
        <Row label={copy("総件数不明", "Total unknown")} note={copy("現在のページの範囲だけを示す。次のページがあるかはサーバーが返す", "Show the current range; the server reports whether another page exists")}>
          <Controlled testId="pagination-unknown" />
        </Row>
        <Row label={copy("カーソル", "Cursor")} note={copy("総件数の取得に時間がかかる大きなデータ。前後だけに移動する", "Use previous and next when counting the total is expensive")}>
          <Cursor />
        </Row>
      </Section>

      <Section title={copy("部品", "Parts")} lead={copy("shadcn/ui と同じ部品で組み立てることもできる。URL でページを表す場合は href を渡し、<a> で描画する。", "Build controls from the individual parts. Provide href when a page has a URL.")}>
        <Row label={copy("リンク", "Links")} note={copy("href がある場合は <a>、ない場合は <button>", "href renders a link; otherwise it renders a button")}>
          <Pagination data-testid="pagination-links" aria-label={en ? "Pagination links" : undefined}>
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious href="?page=1" onClick={stay} text={en ? "Previous" : undefined} aria-label={en ? "Previous page" : undefined} />
              </PaginationItem>
              {[1, 2, 3].map((n) => (
                <PaginationItem key={n}>
                  <PaginationLink href={`?page=${n}`} onClick={stay} isActive={n === 2} aria-label={en ? `Page ${n}` : `${n}ページ目`}>
                    {n}
                  </PaginationLink>
                </PaginationItem>
              ))}
              <PaginationItem>
                <PaginationNext href="?page=3" onClick={stay} text={en ? "Next" : undefined} aria-label={en ? "Next page" : undefined} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        </Row>
      </Section>
    </article>
  )
}
