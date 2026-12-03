import { useState } from "react"
import { CircleCheck, CloudOff, Plus, SearchX, Users } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"

import { Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { usePreviewLocale } from "../../preview-locale"

export function EmptyPage() {
  const [retried, setRetried] = useState(0)
  const en = usePreviewLocale() === "en"
  const copy = (ja: string, english: string) => en ? english : ja
  return (
    <article>
      <PageHeader
        name="Empty"
        lead={copy("データがない理由と、次に行う操作を示す。取得の失敗は、データが 0 件の状態と区別する。", "Explain why no data appears and what to do next. Distinguish a failed request from an empty result.")}
      />

      <Section title={copy("状態による使い分け", "Choose by state")} lead={copy("次に行う操作があるときだけ、ボタンを置く。", "Show a button only when there is a useful next action.")}>
        <Row label={copy("データ未登録", "No data yet")} note={copy("最初の登録を促す", "Prompt the first entry")}>
          <Empty data-testid="empty-none" status="empty">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Users />
              </EmptyMedia>
              <EmptyTitle>{copy("顧客がまだ登録されていません", "No customers yet")}</EmptyTitle>
              <EmptyDescription>{copy("最初の顧客を登録すると、ここに一覧が表示されます。", "Add your first customer to see them listed here.")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button>
                <Plus />
                {copy("顧客を登録", "Add customer")}
              </Button>
              <Button variant="secondary">{copy("CSV から取り込む", "Import from CSV")}</Button>
            </EmptyContent>
          </Empty>
        </Row>
        <Row label={copy("検索結果なし", "No search results")} note={copy("条件の変更・解除を促す", "Suggest changing or clearing filters")}>
          <Empty data-testid="empty-no-results" status="no-results">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchX />
              </EmptyMedia>
              <EmptyTitle>{copy("条件に一致する顧客がいません", "No customers match your filters")}</EmptyTitle>
              <EmptyDescription>{copy("「東京都」「休眠」の条件で検索しました。条件を減らすと見つかる場合があります。", "You searched for customers in Tokyo with an inactive status. Try removing a filter.")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="secondary">{copy("条件をリセット", "Reset filters")}</Button>
            </EmptyContent>
          </Empty>
        </Row>
        <Row label={copy("対応すべき項目なし", "Nothing needs attention")} note={copy("正常な状態。操作は置かない", "A normal state with no action")}>
          <Empty data-testid="empty-complete" status="complete">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CircleCheck />
              </EmptyMedia>
              <EmptyTitle>{copy("承認待ちの申請はありません", "No requests awaiting approval")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        </Row>
        <Row label={copy("取得失敗", "Request failed")} note={copy("原因と再試行の手段を示す。0 件とは表現を分ける", "Explain the cause and offer a retry") }>
          <Empty data-testid="empty-error" status="error">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CloudOff />
              </EmptyMedia>
              <EmptyTitle>{copy("顧客の一覧を読み込めませんでした", "Could not load customers")}</EmptyTitle>
              <EmptyDescription>
                {copy("サーバーに接続できませんでした。時間をおいて再試行してください。", "Could not connect to the server. Please try again later.")}
                {retried > 0 && (en ? ` (retry ${retried})` : `（再試行 ${retried} 回目）`)}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => setRetried((n) => n + 1)}>
                {copy("再試行", "Retry")}
              </Button>
            </EmptyContent>
          </Empty>
        </Row>
      </Section>

      <Section title={copy("要素の省略", "Optional elements")} lead={copy("アイコン、説明、ボタンは必須ではない。タイトルだけでも伝わる場合は、それ以外を置かない。", "Icons, descriptions, and buttons are optional. Use only a title when it is enough.")}>
        <Row label={copy("タイトルのみ", "Title only")}>
          <Empty data-testid="empty-title-only">
            <EmptyHeader>
              <EmptyTitle>{copy("メモはありません", "No notes")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        </Row>
        <Row label={copy("狭い表示領域", "Narrow container")} note={copy("アイコンを省略し、文字だけにする", "Use text without an icon")}>
          <div className="w-60 rounded-md border border-border" data-testid="empty-narrow">
            <Empty className="px-4 py-6">
              <EmptyHeader>
                <EmptyTitle className="text-body font-semibold">{copy("通知はありません", "No notifications")}</EmptyTitle>
                <EmptyDescription>{copy("新しい通知が届くと、ここに表示されます。", "New notifications will appear here.")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        </Row>
        <Row label={copy("長い文章", "Long text")} note={copy("中央にそろえ、30rem で折り返す", "Center the text and wrap it at 30rem")}>
          <Empty data-testid="empty-long">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchX />
              </EmptyMedia>
              <EmptyTitle>{copy("2026年度上期の全国営業所別の売上実績に一致するデータが見つかりませんでした", "No sales records match the first half of fiscal 2026 across all regional offices")}</EmptyTitle>
              <EmptyDescription>
                No records match the selected fiscal period, sales offices, and product lines. Try widening the period or removing some of the filters.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="secondary">{copy("条件をリセット", "Reset filters")}</Button>
            </EmptyContent>
          </Empty>
        </Row>
      </Section>
    </article>
  )
}
