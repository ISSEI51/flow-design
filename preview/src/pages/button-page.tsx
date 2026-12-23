import { useRef, useState } from "react"
import { ArrowRight, Download, Filter, MoreHorizontal, Plus, Search, Sparkles, Trash2 } from "lucide-react"

import { Button, buttonVariants } from "@/components/ui/button"

import { Compare, Row, Section } from "../layout/section"
import { useInteractionText } from "./interaction-i18n"
import { usePreviewLocale } from "../preview-locale"

const variants = [
  { variant: "default", name: "Primary", note: "最も重要な操作。1 つの操作グループに原則 1 つ", label: "保存する" },
  { variant: "secondary", name: "Secondary", note: "次に重要な操作。補助操作の標準", label: "下書きを保存" },
  { variant: "outline", name: "Outline", note: "操作できる範囲を線で示す必要がある補助操作", label: "書き出す" },
  { variant: "ghost", name: "Ghost", note: "控えめな操作、繰り返し並ぶ操作", label: "編集" },
  { variant: "destructive", name: "Destructive", note: "削除など、危険な操作", label: "削除する" },
  { variant: "link", name: "Link", note: "文章の中の操作", label: "詳細を表示" },
] as const

const sizes = [
  { size: "xs", icon: "icon-xs", name: "Compact", px: "32px", note: "高密度の表、行の中の操作" },
  { size: "sm", icon: "icon-sm", name: "Small", px: "40px", note: "フィルターなど、画面の補助的な操作" },
  { size: "default", icon: "icon", name: "Default", px: "48px", note: "標準。フォームとダイアログ" },
  { size: "lg", icon: "icon-lg", name: "Large", px: "56px", note: "画面の目的そのものになる操作。文字は 16px" },
] as const

function useLoadingDemo() {
  const [loading, setLoading] = useState(false)
  const [count, setCount] = useState(0)
  const timer = useRef<number | undefined>(undefined)
  const run = () => {
    setCount((c) => c + 1)
    setLoading(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setLoading(false), 2000)
  }
  return { loading, count, run }
}

export function ButtonPage() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  const demo = useLoadingDemo()
  const form = useLoadingDemo()
  const [clicks, setClicks] = useState(0)

  return (
    <article>
      <p className="text-caption text-muted-foreground">Components</p>
      <h1 className="mt-2 text-page-title">Button</h1>
      <p className="mt-4 max-w-[40rem] text-body text-muted-foreground">
        {i18nText("処理を実行する操作。ページの移動にはリンクを使う。")}
      </p>

      <Section title={i18nText("種類")} lead={i18nText("重要度の高い順に並べている。補助操作に迷ったら Secondary を使う。")}>
        {variants.map((v) => (
          <Row key={v.variant} label={i18nText(v.name)} note={`variant="${v.variant}"　${i18nText(v.note)}`}>
            <Button data-testid={`variant-${v.variant}`} variant={v.variant}>
              {i18nText(v.label)}
            </Button>
            <Button variant={v.variant} disabled>
              {i18nText(v.label)}
            </Button>
          </Row>
        ))}
      </Section>

      <Section title={i18nText("大きさ")} lead={i18nText("Compact から Default までは文字を 14px、Large だけ 16px にする。")}>
        {sizes.map((s) => (
          <Row key={s.size} label={`${s.name}　${s.px}`} note={`size="${s.size}"　${i18nText(s.note)}`}>
            <Button data-testid={`size-${s.size}`} size={s.size}>
              {i18nText("保存する")}
            </Button>
            <Button size={s.size} variant="outline">
              <Plus />
              {i18nText("追加")}
            </Button>
            <Button data-testid={`size-${s.icon}`} size={s.icon} variant="outline" aria-label={i18nText("検索")}>
              <Search />
            </Button>
          </Row>
        ))}
      </Section>

      <Section title={i18nText("状態")} lead={i18nText("ホバー、押下、フォーカスは、実際に操作して確認する。")}>
        <Row label={i18nText("通常 / ホバー / 押下")} note={i18nText("ポインターを重ね、押して確認する")}>
          <Button data-testid="state-default" onClick={() => setClicks((c) => c + 1)}>
            {i18nText("保存する")}
          </Button>
          <span className="text-ui text-muted-foreground" data-testid="click-count">
            {i18nText("押した回数：")}{i18nText(clicks)}
          </span>
        </Row>
        <Row label={i18nText("フォーカス")} note={i18nText("Tab キーで移動する")}>
          <Button variant="secondary">{i18nText("前へ")}</Button>
          <Button variant="secondary">{i18nText("次へ")}</Button>
        </Row>
        <Row label={i18nText("無効")} note={i18nText("続く理由は近くの文字で示す。接続など、現れて消える理由は、押したときに示す")}>
          <Button data-testid="state-disabled" disabled onClick={() => setClicks((c) => c + 1)}>
            {i18nText("保存する")}
          </Button>
          <span className="text-ui text-muted-foreground">{i18nText("必須の項目を入力すると押せる")}</span>
        </Row>
        <Row label={i18nText("処理中")} note={i18nText("押すと 2 秒間処理中になる。幅は変わらない")}>
          <Button data-testid="state-loading" loading={demo.loading} onClick={demo.run}>
            {i18nText("請求書を送信")}
          </Button>
          <span className="text-ui text-muted-foreground" data-testid="submit-count">
            {i18nText("送信した回数：")}{i18nText(demo.count)}
          </span>
        </Row>
        <Row label={i18nText("フォームの送信")} note={i18nText("Enter キーでも送信できる。処理中は二重に送信しない")}>
          <form
            data-testid="form"
            className="flex w-full flex-wrap items-end gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              form.run()
            }}
          >
            <label className="block w-64">
              <span className="text-ui font-medium">{i18nText("メールアドレス")}</span>
              <input
                data-testid="form-input"
                type="email"
                defaultValue="yamada@example.com"
                className="mt-2 h-control w-full rounded-md border border-input px-4 text-body focus-visible:focus-ring"
              />
            </label>
            <Button data-testid="form-submit" type="submit" loading={form.loading}>
              {i18nText("招待を送信")}
            </Button>
          </form>
          <p role="status" data-testid="form-status" className="w-full text-ui text-muted-foreground">
            {form.loading ? i18nText("招待を送信しています") : form.count > 0 ? (locale === "en" ? `Invitations sent (${form.count} times)` : `招待を送信しました（${form.count} 回）`) : ""}
          </p>
        </Row>
        <Row label={i18nText("処理中（固定）")} note={i18nText("表示の確認用")}>
          <Button data-testid="state-loading-fixed" loading>
            {i18nText("請求書を送信")}
          </Button>
          <Button loading variant="outline">
            {i18nText("書き出す")}
          </Button>
        </Row>
      </Section>

      <Section title={i18nText("アイコン")} lead={i18nText("アイコンは 20px、線の太さは 1.75。文字との間隔は 8px。")}>
        <Row label={i18nText("文字だけ")}>
          <Button variant="secondary">{i18nText("書き出す")}</Button>
        </Row>
        <Row label={i18nText("前にアイコン")} note={i18nText("操作の種類を補足する")}>
          <Button data-testid="icon-start" variant="secondary">
            <Download />
            {i18nText("書き出す")}
          </Button>
        </Row>
        <Row label={i18nText("後ろにアイコン")} note={i18nText("次の段階へ進む操作")}>
          <Button>
            {i18nText("次へ進む")}
            <ArrowRight />
          </Button>
        </Row>
        <Row label={i18nText("アイコンだけ")} note={i18nText("aria-label が必須")}>
          <Button size="icon" variant="ghost" aria-label={i18nText("検索")}>
            <Search />
          </Button>
          <Button size="icon" variant="ghost" aria-label={i18nText("絞り込み")}>
            <Filter />
          </Button>
          <Button size="icon" variant="ghost" aria-label={i18nText("その他の操作")}>
            <MoreHorizontal />
          </Button>
        </Row>
      </Section>

      <Section title={i18nText("ラベル")}>
        <Row label={i18nText("日本語")}>
          <Button lang="ja">保存する</Button>
        </Row>
        <Row label={i18nText("英語")}>
          <Button>Save changes</Button>
        </Row>
        <Row label={i18nText("長いラベル")} note={i18nText("幅 16rem の中。省略せずに折り返す")}>
          <div className="w-64" data-testid="long-container">
            <Button data-testid="long-label" className="w-full">
              {i18nText("請求書をまとめて送信してから一覧に戻る")}
            </Button>
          </div>
          <div className="w-64">
            <Button className="w-full" variant="outline">
              Send all invoices and return to the list
            </Button>
          </div>
        </Row>
      </Section>

      <Section title={i18nText("使用例")}>
        <Row label={i18nText("フォームの操作")} note={i18nText("Primary は 1 つ。右端に置く")}>
          <div className="flex w-full justify-end gap-2">
            <Button variant="secondary">{i18nText("キャンセル")}</Button>
            <Button>{i18nText("保存する")}</Button>
          </div>
        </Row>
        <Row label={i18nText("取り消せない操作")} note={i18nText("結果を文章で示し、操作の名前を具体的にする")}>
          <div className="w-full">
            <p className="text-body">{i18nText("「山田商事」を削除すると、契約の履歴も削除されます。")}</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="secondary">{i18nText("キャンセル")}</Button>
              <Button variant="destructive">
                <Trash2 />
                {i18nText("山田商事を削除")}
              </Button>
            </div>
          </div>
        </Row>
        <Row label={i18nText("ツールバー")} note={i18nText("よく知られたアイコンだけを使う")}>
          <div className="flex items-center gap-1">
            <Button size="icon-sm" variant="ghost" aria-label={i18nText("検索")}>
              <Search />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={i18nText("絞り込み")}>
              <Filter />
            </Button>
            <Button size="sm" variant="secondary">
              <Plus />
              {i18nText("顧客を追加")}
            </Button>
          </div>
        </Row>
        <Row label={i18nText("面の上の補助操作")} note={i18nText("Secondary は面と同じ色になるため、Outline で範囲を示す")}>
          <div className="flex w-full flex-wrap items-center justify-between gap-4 rounded-xl bg-muted p-6">
            <p className="text-ui">{i18nText("CSV ファイルから顧客を読み込めます。")}</p>
            <Button data-testid="outline-on-muted" variant="outline">
              {i18nText("ファイルを選ぶ")}
            </Button>
          </div>
        </Row>
        <Row label={i18nText("ページの移動")} note={i18nText("見た目をそろえる場合も <a> を使う。Button ではない")}>
          <a data-testid="link-outline" href="#/button?from=link" className={buttonVariants({ variant: "outline" })}>
            {i18nText("顧客一覧へ")}
          </a>
          <a data-testid="link-ghost" href="#/button?from=link" className={buttonVariants({ variant: "ghost" })}>
            {i18nText("請求書一覧へ")}
          </a>
          <div className="w-64" data-testid="link-long-container">
            <a
              data-testid="link-long"
              href="#/button?from=link"
              className={buttonVariants({ variant: "secondary", className: "w-full" })}
            >
              {i18nText("今月の請求書と入金の状況をまとめて確認する")}
            </a>
          </div>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <>
              <Button>{i18nText("キャンセル")}</Button>
              <Button>{i18nText("保存する")}</Button>
            </>
          }
          badNote={i18nText("Primary が 2 つあり、どちらが主要な操作かわからない。")}
          good={
            <>
              <Button variant="secondary">{i18nText("キャンセル")}</Button>
              <Button>{i18nText("保存する")}</Button>
            </>
          }
          goodNote={i18nText("主要な操作だけを Primary にする。")}
        />
        <Compare
          bad={
            <>
              <Button variant="outline">{i18nText("キャンセル")}</Button>
              <Button variant="outline">{i18nText("下書きを保存")}</Button>
              <Button>{i18nText("公開する")}</Button>
            </>
          }
          badNote={i18nText("意味のない境界線が並び、画面の静けさを損なう。")}
          good={
            <>
              <Button variant="secondary">{i18nText("キャンセル")}</Button>
              <Button variant="secondary">{i18nText("下書きを保存")}</Button>
              <Button>{i18nText("公開する")}</Button>
            </>
          }
          goodNote={i18nText("補助操作は Secondary を標準にする。")}
        />
        <Compare
          bad={
            <div className="rounded-xl bg-muted p-4">
              <Button variant="secondary">{i18nText("ファイルを選ぶ")}</Button>
            </div>
          }
          badNote={i18nText("面と同じ色になり、押せる範囲がわからない。")}
          good={
            <div className="rounded-xl bg-muted p-4">
              <Button variant="outline">{i18nText("ファイルを選ぶ")}</Button>
            </div>
          }
          goodNote={i18nText("範囲を示す必要がある場所では Outline を使う。")}
        />
        <Compare
          bad={<Button>{i18nText("実行")}</Button>}
          badNote={i18nText("押した結果がわからない。")}
          good={<Button>{i18nText("請求書を送信")}</Button>}
          goodNote={i18nText("押した結果を、具体的な言葉で示す。")}
        />
        <Compare
          bad={
            <Button size="icon" variant="secondary" aria-label={i18nText("要約を作成")}>
              <Sparkles />
            </Button>
          }
          badNote={i18nText("アイコンの意味が広く共有されていない。")}
          good={
            <Button variant="secondary">
              <Sparkles />
              {i18nText("要約を作成")}
            </Button>
          }
          goodNote={i18nText("意味が伝わらないアイコンには文字を添える。")}
        />
        <Compare
          bad={<Button>{i18nText("顧客を削除")}</Button>}
          badNote={i18nText("取り消せない操作が、通常の主要操作と同じ見た目になっている。")}
          good={
            <Button variant="destructive">
              <Trash2 />
              {i18nText("顧客を削除")}
            </Button>
          }
          goodNote={i18nText("取り消せない操作には Destructive を使う。")}
        />
      </Section>
    </article>
  )
}
