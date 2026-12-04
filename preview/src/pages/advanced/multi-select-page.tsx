import { useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { useComboboxSearch } from "@/components/ui/combobox"
import { Field, FieldDescription, FieldError, FieldLabel, FieldRequiredMark } from "@/components/ui/field"
import { LocalizedMultiSelect } from "./multi-select-localization"

import { accounts, prefectures, searchPeople, type Person } from "../../data/advanced"
import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { usePreviewLocale } from "../../preview-locale"
import { englishPrefecture } from "./multi-select-localization"

const names = (ids: string[], en: boolean) => ids.map((id) => en ? englishPrefecture(id) : prefectures.find((p) => p.value === id)?.label).join(en ? ", " : "、")

function ServerMultiSelect() {
  const en = usePreviewLocale() === "en"
  const [value, setValue] = useState<string[]>([])
  const search = useComboboxSearch<Person>({ search: searchPeople })
  return (
    <Field className="max-w-md">
      <FieldLabel>{en ? "People to notify" : "通知する担当者"}</FieldLabel>
      <LocalizedMultiSelect
        options={search.items}
        value={value}
        onValueChange={setValue}
        filter={null}
        onSearchChange={search.onQueryChange}
        searchStatus={search.status}
        searchIdleMessage={en ? "Enter a name to see options" : "名前を入力すると候補を表示します"}
        onSearchRetry={search.retry}
        searchPlaceholder={en ? "Search name or email" : "名前かメールアドレスで検索"}
        searchLabel={en ? "Search people" : "担当者を検索"}
        emptyMessage={en ? "No matching people" : "一致する担当者がいません"}
      />
      <FieldDescription data-testid="multi-server-value">{en ? "Selected IDs: " : "選択中の ID："}{value.join(", ") || (en ? "None" : "なし")}</FieldDescription>
    </Field>
  )
}

function RequiredForm() {
  const en = usePreviewLocale() === "en"
  const [submitted, setSubmitted] = useState<string[] | null>(null)
  const [invalid, setInvalid] = useState(false)
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const v = new FormData(e.currentTarget).getAll("regions").map(String)
    setInvalid(v.length === 0)
    setSubmitted(v)
  }
  return (
    <form noValidate onSubmit={onSubmit} className="flex w-full max-w-md flex-col gap-4" data-testid="multi-form">
      <Field name="regions" invalid={invalid}>
        <FieldLabel>
          {en ? "Delivery regions" : "配送エリア"} <FieldRequiredMark />
        </FieldLabel>
        <LocalizedMultiSelect
          options={prefectures}
          name="regions"
          required
          defaultValue={["tokyo", "kanagawa"]}
          onValueChange={(v) => v.length && setInvalid(false)}
          searchPlaceholder={en ? "Search prefectures" : "都道府県名か読みで検索"}
        />
        <FieldError>{invalid ? en ? "Select at least one delivery region" : "配送エリアを 1 つ以上選んでください" : null}</FieldError>
      </Field>
      <div className="flex items-center gap-4">
        <Button type="submit">{en ? "Submit" : "送信"}</Button>
        <output data-testid="multi-form-result" className="text-ui text-muted-foreground">
          {submitted === null ? "" : en ? `Submitted values: ${submitted.join(", ") || "(none)"}` : `送信される値：${submitted.join(", ") || "（なし）"}`}
        </output>
      </div>
    </form>
  )
}

export function MultiSelectPage() {
  const en = usePreviewLocale() === "en"
  const copy = (ja: string, english: string) => en ? english : ja
  const [many, setMany] = useState(["tokyo", "kanagawa", "chiba", "saitama", "ibaraki", "tochigi", "gunma", "yamanashi"])
  const [instant, setInstant] = useState<string[]>(["osaka"])
  return (
    <article>
      <PageHeader
        name="Multi Select"
        lead={copy("多くの選択肢から、検索して複数を選ぶ。選ぶたびに欄の表示が変わり、選んだ内容を閉じた状態でも確認できる。少ない選択肢は Checkbox を使う。", "Search and select multiple items from a large set. Selected items remain visible when the menu closes. Use checkboxes for a small set of options.")}
      />

      <Section
        title={copy("選択済みの表示", "Showing selected items")}
        lead={copy("3 件までは個別に表示し、残りは「他 N 件」で示す。個別に表示した項目は、× で解除できる。すべての選択内容は、メニューを開くと先頭に並ぶ。", "Show up to three items individually, then summarize the rest. Remove individual items with ×. The menu pins all selected items to the top.")}
      >
        <Row label={copy("0 件", "None selected")}>
          <Field className="max-w-md">
            <FieldLabel>{copy("配送エリア", "Delivery regions")}</FieldLabel>
            <div data-testid="multi-0" className="contents">
              <LocalizedMultiSelect options={prefectures} searchPlaceholder={copy("都道府県名か読みで検索", "Search prefectures")} />
            </div>
          </Field>
        </Row>
        <Row label={copy("1 件", "One selected")}>
          <Field className="max-w-md">
            <FieldLabel>{copy("配送エリア", "Delivery regions")}</FieldLabel>
            <div data-testid="multi-1" className="contents">
              <LocalizedMultiSelect options={prefectures} defaultValue={["hokkaido"]} />
            </div>
          </Field>
        </Row>
        <Row label={copy("3 件", "Three selected")} note={copy("すべて個別に表示する", "Show each item separately")}>
          <Field className="max-w-md">
            <FieldLabel>{copy("配送エリア", "Delivery regions")}</FieldLabel>
            <div data-testid="multi-3" className="contents">
              <LocalizedMultiSelect options={prefectures} defaultValue={["tokyo", "kanagawa", "chiba"]} />
            </div>
          </Field>
        </Row>
        <Row label={copy("多数", "Many selected")} note={copy("3 件を個別に表示し、残りを件数で示す", "Show three items and summarize the rest")}>
          <Field className="max-w-md">
            <FieldLabel>{copy("配送エリア", "Delivery regions")}</FieldLabel>
            <div data-testid="multi-many" className="contents">
              <LocalizedMultiSelect options={prefectures} value={many} onValueChange={setMany} />
            </div>
            <FieldDescription data-testid="multi-many-value">{many.length}{copy(" 件：", " selected: ")}{names(many, en)}</FieldDescription>
          </Field>
        </Row>
        <Row label={copy("表示する件数", "Display limit")} note={copy("狭い欄では 1 件にする", "Show one item in a narrow field")}>
          <Field className="max-w-60">
            <FieldLabel>{copy("配送エリア", "Delivery regions")}</FieldLabel>
            <div data-testid="multi-limit1" className="contents">
              <LocalizedMultiSelect options={prefectures} defaultValue={["tokyo", "kanagawa", "chiba"]} displayLimit={1} />
            </div>
          </Field>
        </Row>
        <Row label={copy("長い項目名", "Long labels")} note={copy("欄の幅を超えず、省略して表示する。全文はメニューで確認できる", "Truncate within the field; show full labels in the menu")}>
          <Field className="max-w-md" data-testid="multi-long-field">
            <FieldLabel>{copy("取引先", "Account")}</FieldLabel>
            <div data-testid="multi-long" className="contents">
              <LocalizedMultiSelect options={accounts} defaultValue={["a-004", "a-006"]} searchPlaceholder={copy("取引先名で検索", "Search accounts")} />
            </div>
          </Field>
        </Row>
      </Section>

      <Section
        title={copy("選択と反映", "Selecting items")}
        lead={copy("選ぶたびに欄の表示を更新し、メニューは閉じない。確定ボタンは置かない。Esc で閉じても、選んだ内容は残る。", "Update the field after each selection without closing the menu. There is no confirmation button. Escape closes the menu without discarding selections.")}
      >
        <Row label={copy("即時反映", "Immediate updates")} note={copy("欄の表示と値が、選ぶたびに変わる", "The field updates after every selection")}>
          <Field className="max-w-md">
            <FieldLabel>{copy("配送エリア", "Delivery regions")}</FieldLabel>
            <div data-testid="multi-instant" className="contents">
              <LocalizedMultiSelect options={prefectures} value={instant} onValueChange={setInstant} />
            </div>
            <FieldDescription data-testid="multi-instant-value">{copy("選択中：", "Selected: ")}{names(instant, en) || copy("なし", "None")}</FieldDescription>
          </Field>
        </Row>
        <Row label={copy("選べる件数の上限", "Selection limit")} note={copy("上限に達すると、ほかの選択肢を選べなくなり、理由を示す", "Disable other options at the limit and explain why")}>
          <Field className="max-w-md">
            <FieldLabel>{copy("比較する都道府県", "Prefectures to compare")}</FieldLabel>
            <div data-testid="multi-max" className="contents">
              <LocalizedMultiSelect options={prefectures} max={3} defaultValue={["tokyo", "osaka"]} />
            </div>
            <FieldDescription>{copy("3 件まで選べます", "Select up to three")}</FieldDescription>
          </Field>
        </Row>
        <Row label={copy("サーバー側の検索", "Server search")} note={copy("検索結果に含まれない選択済みの項目も残る", "Keep selected items outside the current search results")}>
          <div data-testid="multi-server" className="contents">
            <ServerMultiSelect />
          </div>
        </Row>
      </Section>

      <Section title={copy("状態", "States")}>
        <Row label={copy("必須とエラー", "Required and invalid")} note={copy("送信時に検証する。値は選んだ ID の配列で送信される", "Validate on submit; submit an array of selected IDs")}>
          <RequiredForm />
        </Row>
        <Row label={copy("無効", "Disabled")}>
          <Field className="max-w-md" disabled>
            <FieldLabel>{copy("配送エリア", "Delivery regions")}</FieldLabel>
            <div data-testid="multi-disabled" className="contents">
              <LocalizedMultiSelect options={prefectures} defaultValue={["tokyo"]} disabled />
            </div>
          </Field>
        </Row>
        <Row label={copy("読み取り専用", "Read only")}>
          <Field className="max-w-md">
            <FieldLabel>{copy("配送エリア", "Delivery regions")}</FieldLabel>
            <div data-testid="multi-readonly" className="contents">
              <LocalizedMultiSelect options={prefectures} defaultValue={["tokyo", "osaka"]} readOnly />
            </div>
          </Field>
        </Row>
      </Section>

      <Section title={copy("使い分け", "When to use it")}>
        <Compare
          bad={<p className="text-ui">{copy("5 つの選択肢を Multi Select に入れる", "Put five options in Multi Select")}</p>}
          badNote={copy("すべてを見るために開く操作が増える。", "Opening the menu adds a step to see every option.")}
          good={<p className="text-ui">{copy("5 つ程度なら Checkbox を並べる", "Show about five options as checkboxes")}</p>}
          goodNote={copy("すべての選択肢と選んだ状態が、開かずに見える。", "Every option and selection stays visible.")}
        />
      </Section>
    </article>
  )
}
