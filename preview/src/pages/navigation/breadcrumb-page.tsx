import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { ArrowLeft, House } from "lucide-react"

import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { useInteractionText } from "../interaction-i18n"
import { usePreviewLocale } from "../../preview-locale"

// プレビューの中ではページを移動しない。製品ではルーティングのライブラリのリンクを render に渡す。
const stay = (e: MouseEvent) => e.preventDefault()

function Home() {
  const i18nText = useInteractionText()
  return (
    <BreadcrumbItem>
      <BreadcrumbLink href="#/breadcrumb" onClick={stay} aria-label={i18nText("ホーム")}>
        <House />
      </BreadcrumbLink>
    </BreadcrumbItem>
  )
}

function Level({ children, first }: { children: ReactNode; first?: boolean }) {
  const i18nText = useInteractionText()
  return (
    <>
      <BreadcrumbItem>
        <BreadcrumbLink href="#/breadcrumb" onClick={stay} data-first={first || undefined}>
          {i18nText(children)}
        </BreadcrumbLink>
      </BreadcrumbItem>
      <BreadcrumbSeparator />
    </>
  )
}

const deepPath = ["顧客", "株式会社山田商事", "契約", "C-2026-0142", "請求書"]

function DeepBreadcrumb() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  const [expanded, setExpanded] = useState(false)
  const ref = useRef<HTMLElement>(null)
  // 現在位置と直近の親を残し、間の階層を省略する。
  const hidden = deepPath.slice(0, -2)
  const shown = expanded ? deepPath : deepPath.slice(-2)
  // 展開すると押したボタンがなくなるため、表示した最初の階層へフォーカスを移す。
  useEffect(() => {
    if (expanded) ref.current?.querySelector<HTMLElement>("[data-first]")?.focus()
  }, [expanded])
  return (
    <Breadcrumb ref={ref} data-testid="breadcrumb-deep" aria-label={locale === "en" ? "Breadcrumb" : "パンくずリスト"}>
      <BreadcrumbList>
        <Home />
        <BreadcrumbSeparator />
        {!expanded && (
          <>
            <BreadcrumbItem>
              <BreadcrumbEllipsis
                data-testid="breadcrumb-expand"
                label={locale === "en" ? `Show ${hidden.length} hidden levels` : `省略した ${hidden.length} つの階層を表示`}
                render={<button type="button" tabIndex={0} onClick={() => setExpanded(true)} />}
              />
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </>
        )}
        {shown.map((name, i) => (
          <Level key={name} first={i === 0}>
            {i18nText(name)}
          </Level>
        ))}
        <BreadcrumbItem>
          <BreadcrumbPage>{i18nText("2026年11月分")}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}

export function BreadcrumbPageDemo() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        name="Breadcrumb"
        lead={i18nText("現在位置と、上位の階層との関係を示す。閲覧の履歴ではなく、情報の階層を表す。")}
      />

      <Section title={i18nText("基本")} lead={i18nText("ホームのアイコンと階層を並べる。上位の階層はリンク、現在位置は文字だけにする。")}>
        <Row label={i18nText("標準")} note={i18nText("文字 14px、要素の間 8px、区切りは ChevronRight（16px）")}>
          <Breadcrumb data-testid="breadcrumb-basic" aria-label={locale === "en" ? "Breadcrumb" : "パンくずリスト"}>
            <BreadcrumbList>
              <Home />
              <BreadcrumbSeparator />
              <Level>{i18nText("顧客")}</Level>
              <BreadcrumbItem>
                <BreadcrumbPage data-testid="breadcrumb-current">{i18nText("株式会社山田商事")}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </Row>
        <Row label={i18nText("英語")} note={i18nText("ホームのアイコンの名前も画面の言語に合わせる")}>
          <Breadcrumb aria-label="Breadcrumb">
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink href="#/breadcrumb" onClick={stay} aria-label="Home">
                  <House />
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <Level>Customers</Level>
              <BreadcrumbItem>
                <BreadcrumbPage>Yamada Trading Co., Ltd.</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </Row>
      </Section>

      <Section
        title={i18nText("深い階層")}
        lead={i18nText("間の階層を省略し、現在位置と直近の親を残す。省略した部分を押すと、すべての階層を表示する。")}
      >
        <Row label={i18nText("省略と展開")}>
          <DeepBreadcrumb />
        </Row>
      </Section>

      <Section title={i18nText("モバイル")} lead={i18nText("横幅を超えないよう、狭い画面では間の階層を省略する。長いラベルは折り返す。")}>
        <Row label={i18nText("狭い画面で省略")} note={i18nText("640px 未満で、間の階層を省略する")}>
          <Breadcrumb data-testid="breadcrumb-responsive" aria-label={locale === "en" ? "Breadcrumb" : "パンくずリスト"}>
            <BreadcrumbList>
              <Home />
              <BreadcrumbSeparator />
              <BreadcrumbItem className="sm:hidden">
                <BreadcrumbEllipsis />
              </BreadcrumbItem>
              <BreadcrumbSeparator className="sm:hidden" />
              <BreadcrumbItem className="max-sm:hidden">
                <BreadcrumbLink href="#/breadcrumb" onClick={stay}>
                  {i18nText("顧客")}
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="max-sm:hidden" />
              <BreadcrumbItem className="max-sm:hidden">
                <BreadcrumbLink href="#/breadcrumb" onClick={stay}>
                  {i18nText("株式会社山田商事")}
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="max-sm:hidden" />
              <Level>{i18nText("契約")}</Level>
              <BreadcrumbItem>
                <BreadcrumbPage>C-2026-0142</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </Row>
        <Row label={i18nText("長いラベル")} note={i18nText("日本語と英語")}>
          <div className="flex w-full max-w-sm flex-col gap-4">
            <Breadcrumb data-testid="breadcrumb-long" lang="ja">
              <BreadcrumbList>
                <Home />
                <BreadcrumbSeparator />
                <Level>北日本精密機械工業株式会社 札幌第二工場</Level>
                <BreadcrumbItem>
                  <BreadcrumbPage>2026年度 保守サービス契約（年間）</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
            <Breadcrumb aria-label="Breadcrumb">
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink href="#/breadcrumb" onClick={stay} aria-label="Home">
                    <House />
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <Level>Global Precision Holdings Incorporated</Level>
                <BreadcrumbItem>
                  <BreadcrumbPage>Annual Maintenance Service Agreement 2026</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </Row>
      </Section>

      <Section
        title={i18nText("浅い階層")}
        lead={i18nText("一覧と詳細の 2 階層だけの場合は、Breadcrumb の代わりに戻る操作を置いてよい。Sidebar で現在位置がわかる単純な一覧の画面では、どちらも置かない。")}
      >
        <Row label={i18nText("戻るリンク")}>
          <a
            href="#/breadcrumb"
            onClick={stay}
            data-testid="breadcrumb-back"
            className="inline-flex min-h-8 items-center gap-2 rounded-xs text-ui text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:focus-ring"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {i18nText("顧客一覧へ戻る")}
          </a>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <nav aria-label={i18nText("パンくずリスト（悪い例）")} className="text-ui text-muted-foreground">
              <a href="#/breadcrumb" onClick={stay} className="underline">
                {i18nText("検索結果")}
              </a>
              {" / "}
              <a href="#/breadcrumb" onClick={stay} className="underline">
                {i18nText("前のページ")}
              </a>
              {" / "}
              <a href="#/breadcrumb" onClick={stay} className="text-foreground underline">
                {i18nText("株式会社山田商事")}
              </a>
            </nav>
          }
          badNote={i18nText("閲覧の履歴を並べ、現在位置もリンクにする。どの階層にいるのかがわからず、押しても同じページが開く。")}
          good={
            <Breadcrumb aria-label={i18nText("パンくずリスト（良い例）")}>
              <BreadcrumbList>
                <Home />
                <BreadcrumbSeparator />
                <Level>{i18nText("顧客")}</Level>
                <BreadcrumbItem>
                  <BreadcrumbPage>{i18nText("株式会社山田商事")}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          }
          goodNote={i18nText('情報の階層を並べ、現在位置は aria-current="page" の文字にする。')}
        />
      </Section>
    </article>
  )
}
