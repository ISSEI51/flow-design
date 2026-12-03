import { useMemo, useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxCreateItem,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxStatus,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxSearch,
} from "@/components/ui/combobox"
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel, FieldRequiredMark } from "@/components/ui/field"
import { LocalizedMultiSelect, englishPrefecture } from "./multi-select-localization"

import { accounts, prefectures, searchPeople, type Option, type Person } from "../../data/advanced"
import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { usePreviewLocale } from "../../preview-locale"

function AccountCombobox({
  testId,
  value,
  onValueChange,
  defaultValue,
  disabled,
  readOnly,
  name,
}: {
  testId: string
  value?: Option | null
  onValueChange?: (v: Option | null) => void
  defaultValue?: Option | null
  disabled?: boolean
  readOnly?: boolean
  name?: string
}) {
  const __previewLocale = usePreviewLocale()
  return (
    <Combobox
      items={accounts}
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange}
      disabled={disabled}
      readOnly={readOnly}
      name={name}
    >
      <ComboboxTrigger data-testid={testId}>
        <ComboboxValue placeholder={__previewLocale === "en" ? "Please select" : "選択してください"} />
      </ComboboxTrigger>
      <ComboboxContent data-testid={`${testId}-content`}>
        <ComboboxInput placeholder={__previewLocale === "en" ? "Search by business partner name" : "取引先名で検索"} aria-label={__previewLocale === "en" ? "Search for a business partner" : "取引先を検索"} />
        <ComboboxEmpty>{__previewLocale === "en" ? "No matching business partners found" : "一致する取引先がありません"}</ComboboxEmpty>
        <ComboboxList>
          {(item: Option) => (
            <ComboboxItem key={item.value} value={item}>
              {item.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

// Dialog の中の Combobox と Multi Select。メニューは Dialog より前面に表示し、Esc は前面のメニューだけを閉じる。
function InDialog() {
  const __previewLocale = usePreviewLocale()
  const [account, setAccount] = useState<Option | null>(null)
  const [regions, setRegions] = useState<string[]>([])
  const [saved, setSaved] = useState<string | null>(null)
  return (
    <div className="flex flex-col items-start gap-2">
      <Dialog>
        <DialogTrigger render={<Button variant="outline" data-testid="combobox-dialog-trigger" />}>{__previewLocale === "en" ? "Edit delivery terms" : "配送の条件を編集"}</DialogTrigger>
        <DialogContent data-testid="combobox-dialog">
          <DialogHeader>
            <DialogTitle>{__previewLocale === "en" ? "Edit delivery terms" : "配送の条件を編集"}</DialogTitle>
            <DialogDescription>{__previewLocale === "en" ? "Please select a business partner and delivery area." : "取引先と配送エリアを選んでください。"}</DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-6">
            <Field>
              <FieldLabel>{__previewLocale === "en" ? "Business partner" : "取引先"}</FieldLabel>
              <AccountCombobox testId="combobox-dialog-account" value={account} onValueChange={setAccount} />
            </Field>
            <Field>
              <FieldLabel>{__previewLocale === "en" ? "Delivery area" : "配送エリア"}</FieldLabel>
              <div data-testid="combobox-dialog-regions" className="contents">
                <LocalizedMultiSelect options={prefectures} value={regions} onValueChange={setRegions} />
              </div>
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>{__previewLocale === "en" ? "Cancel" : "キャンセル"}</DialogClose>
            <DialogClose
              render={<Button data-testid="combobox-dialog-save" />}
              onClick={() => setSaved(__previewLocale === "en" ? `${account?.label ?? "Not selected"} / ${regions.length} regions` : `${account?.label ?? "未選択"} ／ ${regions.length}件`)}
            >{__previewLocale === "en" ? "Save" : "保存"}</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <p className="text-caption text-muted-foreground" data-testid="combobox-dialog-state">
        {__previewLocale === "en" ? `Saved criteria: ${saved ?? "none"}` : `保存した条件：${saved ?? "なし"}`}
      </p>
    </div>
  )
}

// サーバー側の検索の模擬。選択済みの担当者は、検索結果に含まれなくても選択肢に残す。
function PersonCombobox() {
  const __previewLocale = usePreviewLocale()
  const [value, setValue] = useState<Person | null>(null)
  const search = useComboboxSearch<Person>({ search: searchPeople })
  const items = useMemo(
    () => (value && !search.items.some((p) => p.value === value.value) ? [value, ...search.items] : search.items),
    [value, search.items]
  )
  return (
    <Field className="max-w-sm" name="owner">
      <FieldLabel>{__previewLocale === "en" ? "Contact person" : "担当者"}</FieldLabel>
      <Combobox<Person>
        items={items}
        filter={null}
        value={value}
        onValueChange={setValue}
        onInputValueChange={search.onQueryChange}
        isItemEqualToValue={(a, b) => a.value === b.value}
      >
        <ComboboxTrigger data-testid="combobox-async">
          <ComboboxValue placeholder={__previewLocale === "en" ? "Please select" : "選択してください"} />
        </ComboboxTrigger>
        <ComboboxContent data-testid="combobox-async-content" aria-busy={search.status === "loading" || undefined}>
          <ComboboxInput placeholder={__previewLocale === "en" ? "Search by name or email address" : "名前かメールアドレスで検索"} aria-label={__previewLocale === "en" ? "Search for a representative" : "担当者を検索"} />
          <ComboboxStatus
            status={search.status}
            idleMessage={value ? undefined : (__previewLocale === "en" ? "Enter a name to see suggestions" : "名前を入力すると候補を表示します")}
            loadingMessage={__previewLocale === "en" ? "Searching" : undefined}
            errorMessage={__previewLocale === "en" ? "Could not retrieve search results." : undefined}
            retryLabel={__previewLocale === "en" ? "Retry" : undefined}
            onRetry={search.retry}
          />
          {search.status === "success" && <ComboboxEmpty>{__previewLocale === "en" ? `No people match “${search.query}”` : `「${search.query}」に一致する担当者がいません`}</ComboboxEmpty>}
          <ComboboxList>
            {(p: Person) => (
              <ComboboxItem key={p.value} value={p}>
                <span className="block">{p.label}</span>
                <span className="block text-caption text-muted-foreground">
                  {p.team}・{p.email}
                </span>
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <FieldDescription data-testid="combobox-async-status">
        {__previewLocale === "en" ? `Search status: ${{ idle: "Not searched", loading: "Loading", success: `${search.items.length} results`, error: "Retrieval failed" }[search.status]} (Enter “error” to simulate a failure)` : `検索の状態：${{ idle: "未検索", loading: "読み込み中", success: `${search.items.length} 件`, error: "取得失敗" }[search.status]}（「エラー」を含めると失敗を再現します）`}</FieldDescription>
    </Field>
  )
}

// 常に読み込み中の状態の確認用。
function LoadingCombobox() {
  const __previewLocale = usePreviewLocale()
  const search = useComboboxSearch<Person>({ search: () => new Promise<Person[]>(() => {}), minLength: 0 })
  return (
    <Field className="max-w-sm">
      <FieldLabel>{__previewLocale === "en" ? "Representative (Loading display)" : "担当者（読み込み中の表示）"}</FieldLabel>
      <Combobox<Person> items={[]} filter={null} onInputValueChange={search.onQueryChange}>
        <ComboboxTrigger data-testid="combobox-loading">
          <ComboboxValue placeholder={__previewLocale === "en" ? "Please select" : "選択してください"} />
        </ComboboxTrigger>
        <ComboboxContent aria-busy>
          <ComboboxInput placeholder={__previewLocale === "en" ? "Search by name" : "名前で検索"} aria-label={__previewLocale === "en" ? "Search for a representative" : "担当者を検索"} />
          <ComboboxStatus status={search.status} loadingMessage={__previewLocale === "en" ? "Searching" : undefined} errorMessage={__previewLocale === "en" ? "Could not retrieve search results." : undefined} />
          <ComboboxList>{(p: Person) => <ComboboxItem key={p.value} value={p}>{p.label}</ComboboxItem>}</ComboboxList>
        </ComboboxContent>
      </Combobox>
    </Field>
  )
}

type Tag = Option & { create?: boolean }
const englishTagLabels: Record<string, string> = { "t-1": "Important customer", "t-2": "New", "t-3": "Dormant" }
const displayTag = (tag: Tag, locale: "ja" | "en") => locale === "en" ? { ...tag, label: englishTagLabels[tag.value] ?? tag.label } : tag

export function creatableCategoryOptions(tags: readonly Tag[], query: string, locale: "ja" | "en"): Tag[] {
  const trimmed = query.trim()
  const exists = tags.some((tag) => tag.label === trimmed || englishTagLabels[tag.value] === trimmed)
  return (trimmed && !exists ? [...tags, { value: `create:${trimmed}`, label: trimmed, create: true }] : [...tags]).map((tag) => displayTag(tag, locale))
}

// 新規作成が許可される場合だけ、明示的な「追加」の操作を置く。登録の処理は製品が行う。
function CreatableCombobox() {
  const __previewLocale = usePreviewLocale()
  const [tags, setTags] = useState<Tag[]>([
    { value: "t-1", label: "重要顧客" },
    { value: "t-2", label: "新規" },
    { value: "t-3", label: "休眠" },
  ])
  const [value, setValue] = useState<Tag | null>(null)
  const [query, setQuery] = useState("")
  const items = creatableCategoryOptions(tags, query, __previewLocale)
  const displayedValue = value ? items.find((item) => item.value === value.value) ?? displayTag(value, __previewLocale) : null
  return (
    <Field className="max-w-sm">
      <FieldLabel>{__previewLocale === "en" ? "Category" : "分類"}</FieldLabel>
      <Combobox<Tag>
        items={items}
        value={displayedValue}
        onInputValueChange={setQuery}
        onValueChange={(v) => {
          if (v?.create) {
            // 製品では、ここで登録の API を呼び、権限を確かめる。
            const created = { value: `t-${tags.length + 1}`, label: v.label }
            setTags((t) => [...t, created])
            setValue(created)
          } else setValue(v ? tags.find((tag) => tag.value === v.value) ?? v : null)
        }}
      >
        <ComboboxTrigger data-testid="combobox-creatable">
          <ComboboxValue placeholder={__previewLocale === "en" ? "Please select" : "選択してください"} />
        </ComboboxTrigger>
        <ComboboxContent>
          <ComboboxInput placeholder={__previewLocale === "en" ? "Search categories" : "分類を検索"} aria-label={__previewLocale === "en" ? "Search categories" : "分類を検索"} />
          <ComboboxList>
            {(t: Tag) =>
              t.create ? (
                <ComboboxCreateItem key={t.value} value={t}>
                  {__previewLocale === "en" ? `Add “${t.label}” as a new category` : `「${t.label}」を新しい分類として追加`}
                </ComboboxCreateItem>
              ) : (
                <ComboboxItem key={t.value} value={t}>
                  {t.label}
                </ComboboxItem>
              )
            }
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <FieldDescription>{__previewLocale === "en" ? "Additional actions will only be displayed if there are no matching categories." : "一致する分類がないときだけ、追加の操作が表示されます"}</FieldDescription>
    </Field>
  )
}

function RequiredForm() {
  const __previewLocale = usePreviewLocale()
  const [submitted, setSubmitted] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const v = new FormData(e.currentTarget).get("prefecture")
    setInvalid(!v)
    setSubmitted(v ? String(v) : "")
  }
  return (
    <form noValidate onSubmit={onSubmit} className="flex w-full max-w-sm flex-col gap-4" data-testid="combobox-form">
      <Field name="prefecture" invalid={invalid}>
        <FieldLabel>{__previewLocale === "en" ? "Prefecture of location " : "所在地の都道府県 "}<FieldRequiredMark />
        </FieldLabel>
        <Combobox items={__previewLocale === "en" ? prefectures.map((p) => ({ ...p, label: englishPrefecture(p.value) })) : prefectures} required onValueChange={(v) => v && setInvalid(false)}>
          <ComboboxTrigger data-testid="combobox-required">
            <ComboboxValue placeholder={__previewLocale === "en" ? "Please select" : "選択してください"} />
          </ComboboxTrigger>
          <ComboboxContent>
            <ComboboxInput placeholder={__previewLocale === "en" ? "Search by prefecture name or phonetic reading" : "都道府県名か読みで検索"} aria-label={__previewLocale === "en" ? "Search for a prefecture" : "都道府県を検索"} />
            <ComboboxEmpty>{__previewLocale === "en" ? "No matching prefectures found" : "一致する都道府県がありません"}</ComboboxEmpty>
            <ComboboxList>
              {(p: Option) => (
                <ComboboxItem key={p.value} value={p}>
                  {p.label}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
        <FieldError>{invalid ? (__previewLocale === "en" ? "Select a prefecture" : "都道府県を選んでください") : null}</FieldError>
      </Field>
      <div className="flex items-center gap-4">
        <Button type="submit">{__previewLocale === "en" ? "Send" : "送信"}</Button>
        <output data-testid="combobox-form-result" className="text-ui text-muted-foreground">
          {submitted === null ? "" : (__previewLocale === "en" ? `Submitted value: ${submitted || "(none)"}` : `送信される値：${submitted || "（なし）"}`)}
        </output>
      </div>
    </form>
  )
}

export function ComboboxPage() {
  const __previewLocale = usePreviewLocale()
  const [account, setAccount] = useState<Option | null>(accounts[1])
  const [query, setQuery] = useState("")
  return (
    <article>
      <PageHeader
        name="Combobox"
        lead={__previewLocale === "en" ? "Search and choose one from many options. When closed, it is the same as Select, and the selected result can be checked in the field." : "検索して、多くの選択肢から 1 つを選ぶ。閉じた状態は Select と同じで、選んだ結果を欄で確認できる。"}
      />

      <Section
        title={__previewLocale === "en" ? "Basic" : "基本"}
        lead={__previewLocale === "en" ? "When pressed, the menu opens and the focus moves to the search field within the menu. When you enter characters, the results are filtered. Use ↑↓ to move and Enter to select. When you close with Esc, the search string is discarded and the selected value remains." : "押すとメニューが開き、メニューの中の検索欄にフォーカスが移る。文字を入力すると絞り込み、↑↓ で移動し、Enter で選ぶ。Esc で閉じると、検索文字列は破棄され、選んだ値は残る。"}
      >
        <Row label={__previewLocale === "en" ? "Not selected" : "未選択"} note={__previewLocale === "en" ? "The closed state is the same as Select" : "閉じた状態は Select と同じ"}>
          <Field className="max-w-sm" name="account">
            <FieldLabel>{__previewLocale === "en" ? "Business partner" : "取引先"}</FieldLabel>
            <AccountCombobox testId="combobox-basic" />
          </Field>
        </Row>
        <Row label={__previewLocale === "en" ? "Retain selected values" : "選択済みの値の保持"} note={__previewLocale === "en" ? "Confirmed values remain unchanged during the search" : "検索中も、確定済みの値は変わらない"}>
          <Field className="max-w-sm">
            <FieldLabel>{__previewLocale === "en" ? "Business partner" : "取引先"}</FieldLabel>
            <Combobox items={accounts} value={account} onValueChange={setAccount} onInputValueChange={setQuery}>
              <ComboboxTrigger data-testid="combobox-keep">
                <ComboboxValue placeholder={__previewLocale === "en" ? "Please select" : "選択してください"} />
              </ComboboxTrigger>
              <ComboboxContent>
                <ComboboxInput placeholder={__previewLocale === "en" ? "Search by business partner name" : "取引先名で検索"} aria-label={__previewLocale === "en" ? "Search for a business partner" : "取引先を検索"} />
                <ComboboxEmpty>{__previewLocale === "en" ? "No matching business partners found" : "一致する取引先がありません"}</ComboboxEmpty>
                <ComboboxList>
                  {(item: Option) => (
                    <ComboboxItem key={item.value} value={item}>
                      {item.label}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
            <FieldDescription data-testid="combobox-keep-state">
              {__previewLocale === "en" ? `Selected value: ${account?.label ?? "none"} / Search text: ${query || "none"}` : `確定済みの値：${account?.label ?? "なし"} ／ 検索文字列：${query || "なし"}`}
            </FieldDescription>
          </Field>
        </Row>
        <Row label={__previewLocale === "en" ? "Search by alternative name" : "別名で探す"} note={__previewLocale === "en" ? "Can also be found by pronunciation (hiragana/katakana) and romanization" : "読み（ひらがな・カタカナ）とローマ字でも見つかる"}>
          <Field className="max-w-sm">
            <FieldLabel>{__previewLocale === "en" ? "Prefecture" : "都道府県"}</FieldLabel>
            <Combobox items={__previewLocale === "en" ? prefectures.map((p) => ({ ...p, label: englishPrefecture(p.value) })) : prefectures}>
              <ComboboxTrigger data-testid="combobox-pref">
                <ComboboxValue placeholder={__previewLocale === "en" ? "Please select" : "選択してください"} />
              </ComboboxTrigger>
              <ComboboxContent data-testid="combobox-pref-content">
                <ComboboxInput placeholder={__previewLocale === "en" ? "Example: Tokyo, Tokyo" : "例：とうきょう、Tokyo"} aria-label={__previewLocale === "en" ? "Search for a prefecture" : "都道府県を検索"} />
                <ComboboxEmpty>{__previewLocale === "en" ? "No matching prefectures found" : "一致する都道府県がありません"}</ComboboxEmpty>
                <ComboboxList>
                  {(p: Option) => (
                    <ComboboxItem key={p.value} value={p}>
                      {p.label}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          </Field>
        </Row>
        <Row label={__previewLocale === "en" ? "Long options" : "長い選択肢"} note={__previewLocale === "en" ? "Do not abbreviate, wrap by clause" : "省略せず、文節で折り返す"}>
          <Field className="max-w-sm" data-testid="combobox-long-field">
            <FieldLabel>{__previewLocale === "en" ? "Business partner" : "取引先"}</FieldLabel>
            <AccountCombobox testId="combobox-long" defaultValue={accounts[3]} />
          </Field>
        </Row>
      </Section>

      <Section
        title={__previewLocale === "en" ? "Server-side search" : "サーバー側の検索"}
        lead={__previewLocale === "en" ? "Search after input has stopped for 300ms. Even if the results of an older search are returned later, they will not be overwritten. Distinguish between \"Loading...\", \"No results\", and \"Failed to retrieve\"." : "入力が 300ms 止まってから検索する。古い検索の結果が後から返っても上書きしない。読み込み中、結果なし、取得失敗を区別して示す。"}
      >
        <Row label={__previewLocale === "en" ? "Simulation of asynchronous search" : "非同期検索の模擬"} note={__previewLocale === "en" ? "A search for 1 character takes 1.2 seconds, and a search for 2 or more characters takes 0.4 seconds." : "1 文字の検索は 1.2 秒、2 文字以上は 0.4 秒かかる"}>
          <PersonCombobox />
        </Row>
        <Row label={__previewLocale === "en" ? "Loading" : "読み込み中"}>
          <LoadingCombobox />
        </Row>
      </Section>

      <Section title={__previewLocale === "en" ? "Explicitly create new" : "明示的な新規作成"} lead={__previewLocale === "en" ? "Do not register items using free text entry. Only if the product allows new creation, place the additional operation at the end of the options." : "自由入力で項目を登録しない。製品が新規作成を許可する場合だけ、追加の操作を選択肢の最後に置く。"}>
        <Row label={__previewLocale === "en" ? "Can be added" : "追加できる"}>
          <CreatableCombobox />
        </Row>
      </Section>

      <Section
        title={__previewLocale === "en" ? "Inside the dialog" : "Dialog の中"}
        lead={__previewLocale === "en" ? "The Combobox and Multi Select menus are displayed in front of the Dialog. Esc closes only the menu in the foreground, and pressing it again closes the Dialog." : "Combobox と Multi Select のメニューは Dialog より前面に表示する。Esc は前面のメニューだけを閉じ、もう一度押すと Dialog を閉じる。"}
      >
        <Row label={__previewLocale === "en" ? "Combobox and Multi Select" : "Combobox と Multi Select"}>
          <InDialog />
        </Row>
      </Section>

      <Section title={__previewLocale === "en" ? "Status" : "状態"}>
        <Row label={__previewLocale === "en" ? "Required and Errors" : "必須とエラー"} note={__previewLocale === "en" ? "Validate when sending" : "送信時に検証する"}>
          <RequiredForm />
        </Row>
        <Row label={__previewLocale === "en" ? "Invalid" : "無効"}>
          <Field className="max-w-sm" disabled>
            <FieldLabel>{__previewLocale === "en" ? "Business partner" : "取引先"}</FieldLabel>
            <AccountCombobox testId="combobox-disabled" defaultValue={accounts[0]} disabled />
          </Field>
        </Row>
        <Row label={__previewLocale === "en" ? "Read-only" : "読み取り専用"} note={__previewLocale === "en" ? "The value can be checked, but it cannot be opened" : "値は確認できるが、開かない"}>
          <Field className="max-w-sm">
            <FieldLabel>{__previewLocale === "en" ? "Business partner" : "取引先"}</FieldLabel>
            <AccountCombobox testId="combobox-readonly" defaultValue={accounts[0]} readOnly />
          </Field>
        </Row>
      </Section>

      <Section title={__previewLocale === "en" ? "Use appropriately" : "使い分け"}>
        <Compare
          bad={<p className="text-ui">{__previewLocale === "en" ? "Enter directly into the input field to search, and the characters entered become the value as is." : "入力欄に直接入力して検索し、入力した文字がそのまま値になる"}</p>}
          badNote={__previewLocale === "en" ? "There is no distinction between the characters being searched and the selected value, and a non-existent value is sent." : "検索中の文字と選んだ値の区別がつかず、存在しない値が送信される。"}
          good={<p className="text-ui">{__previewLocale === "en" ? "When closed, it is the same as Select. Searches are performed within the menu." : "閉じた状態は Select と同じ。検索はメニューの中で行う"}</p>}
          goodNote={__previewLocale === "en" ? "The selected value remains in the field, and the search string is discarded when closed." : "選んだ値が欄に残り、検索文字列は閉じると破棄される。"}
        />
      </Section>
    </article>
  )
}
