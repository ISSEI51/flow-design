import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { useInteractionText } from "../interaction-i18n"

import { usePi } from "./pi-context"

// 横断の検証画面の小さな部品（製品側のコード）。

/** 階層の現在地。リンクは移動の確認（未保存の変更）を通す */
export function PiBreadcrumb({ items, current }: { items: { label: string; href: string }[]; current: string }) {
  const i18nText = useInteractionText()
  const { nav } = usePi()
  return (
    <Breadcrumb>
      <BreadcrumbList>
        {items.map((it) => (
          <span key={it.href} className="contents">
            <BreadcrumbItem>
              <BreadcrumbLink {...nav.linkProps(it.href)}>{i18nText(it.label)}</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </span>
        ))}
        <BreadcrumbItem>
          <BreadcrumbPage>{i18nText(current)}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}

/** 定義の一覧。値は保存済み自由文を含むため、固定値の翻訳は呼び出し側で指定する。 */
export function Facts({ items, testId }: { items: { label: string; value: React.ReactNode; testId?: string }[]; testId?: string }) {
  const i18nText = useInteractionText()
  return (
    <dl className="grid gap-x-6 gap-y-3 text-ui sm:grid-cols-[10rem_1fr]" data-testid={testId}>
      {items.map((it) => (
        <div key={it.label} className="contents">
          <dt className="text-muted-foreground">{i18nText(it.label)}</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]" data-testid={it.testId}>
            {it.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** 保存された自由入力の連絡記録は、表示言語によって書き換えない。 */
export function ContactRecords({ contacts }: { contacts: readonly string[] }) {
  const i18nText = useInteractionText()
  if (contacts.length === 0) return <p className="text-ui text-muted-foreground">{i18nText("記録はありません")}</p>
  return (
    <ul className="flex flex-col gap-2 text-ui" data-testid="contact-list">
      {contacts.map((text, index) => (
        <li key={index} className="[overflow-wrap:anywhere]">{text}</li>
      ))}
    </ul>
  )
}
