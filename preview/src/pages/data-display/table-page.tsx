import { useState, type ReactNode } from "react"

import { Checkbox } from "@/components/ui/checkbox"

import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableNoValue,
  TableRow,
  TableTruncate,
  type TableDensity,
} from "@/components/ui/table"

import { customers, formatDate, formatYen, statusLabel } from "../../data/data-display/customers"
import { PageHeader } from "../../layout/page-header"
import { Compare, Row, Section } from "../../layout/section"
import { StatusText } from "./customer-parts"
import { usePreviewLocale } from "../../preview-locale"

const few = customers.slice(0, 5)
const many = customers.slice(0, 12)
const money = (amount: number, locale: "ja" | "en") => locale === "en" ? `¥${amount.toLocaleString("en-US")}` : formatYen(amount)
const date = (value: string, locale: "ja" | "en") => locale === "en" ? new Date(`${value}T00:00:00`).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : formatDate(value)

function FewColumns({ variant = "lines", density, bordered, testId, rows = few }: {
  variant?: "lines" | "striped"
  density?: TableDensity
  bordered?: boolean
  testId?: string
  rows?: typeof few
}) {
  const __previewLocale = usePreviewLocale()
  return (
    <Table variant={variant} density={density} bordered={bordered} data-testid={testId}>
      <TableCaption className="sr-only">{__previewLocale === "en" ? `Customers (${rows.length} items)` : `顧客（${rows.length}件）`}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{__previewLocale === "en" ? "Company name" : "会社名"}</TableHead>
          <TableHead>{__previewLocale === "en" ? "Contact person" : "担当者"}</TableHead>
          <TableHead align="right">{__previewLocale === "en" ? "Monthly fee" : "月額"}</TableHead>
          <TableHead>{__previewLocale === "en" ? "Date updated" : "更新日"}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((c) => (
          <TableRow key={c.id}>
            <TableCell className="min-w-44 font-medium">{c.company}</TableCell>
            <TableCell className="whitespace-nowrap">{c.owner}</TableCell>
            <TableCell align="right" className="whitespace-nowrap">
              {c.monthlyFee === null ? <TableNoValue label={__previewLocale === "en" ? "Not set" : "未設定"} /> : money(c.monthlyFee, __previewLocale)}
            </TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{c.renewalDate ? date(c.renewalDate, __previewLocale) : <TableNoValue label={__previewLocale === "en" ? "TBD" : "未定"} />}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function ManyColumns({ variant = "striped", testId, rows = many }: { variant?: "lines" | "striped"; testId?: string; rows?: typeof many }) {
  const __previewLocale = usePreviewLocale()
  return (
    <Table variant={variant} data-testid={testId}>
      <TableCaption className="sr-only">{__previewLocale === "en" ? `Customers (${rows.length} items, 8 columns)` : `顧客（${rows.length}件、8 列）`}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{__previewLocale === "en" ? "Customer ID" : "顧客ID"}</TableHead>
          <TableHead>{__previewLocale === "en" ? "Company name" : "会社名"}</TableHead>
          <TableHead>{__previewLocale === "en" ? "Contract status" : "契約状況"}</TableHead>
          <TableHead>{__previewLocale === "en" ? "Contact person" : "担当者"}</TableHead>
          <TableHead>{__previewLocale === "en" ? "Region" : "地域"}</TableHead>
          <TableHead align="right">{__previewLocale === "en" ? "Monthly fee" : "月額"}</TableHead>
          <TableHead align="right">{__previewLocale === "en" ? "Number of users" : "利用者数"}</TableHead>
          <TableHead>{__previewLocale === "en" ? "Date updated" : "更新日"}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((c) => (
          <TableRow key={c.id}>
            <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{c.id}</TableCell>
            <TableCell className="min-w-48">{c.company}</TableCell>
            <TableCell>
              <StatusText status={c.status} />
            </TableCell>
            <TableCell className="whitespace-nowrap">{c.owner}</TableCell>
            <TableCell className="whitespace-nowrap">{c.region}</TableCell>
            <TableCell align="right" className="whitespace-nowrap">
              {c.monthlyFee === null ? <TableNoValue label={__previewLocale === "en" ? "Not set" : "未設定"} /> : money(c.monthlyFee, __previewLocale)}
            </TableCell>
            <TableCell align="right" className="whitespace-nowrap">
              {__previewLocale === "en" ? `${c.seats.toLocaleString("en-US")} users` : `${c.seats.toLocaleString("ja-JP")}人`}
            </TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{c.renewalDate ? date(c.renewalDate, __previewLocale) : <TableNoValue label={__previewLocale === "en" ? "TBD" : "未定"} />}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function Block({ children }: { children: ReactNode }) {
  return <div className="w-full min-w-0">{children}</div>
}

const values = [
  { item: "基本料金", kind: "金額", value: 120000, date: "2026-11-01" },
  { item: "追加の利用者（12 人）", kind: "金額", value: 36000, date: "2026-11-01" },
  { item: "サポート（無料のプラン）", kind: "金額", value: 0, date: "2026-11-01" },
  { item: "割引", kind: "金額", value: -15000, date: "2026-11-05" },
  { item: "保守費用（見積もり中）", kind: "金額", value: null, date: null },
]

const stateRows = [
  { label: "通常", selected: false, active: false },
  { label: "通常（偶数行）", selected: false, active: false },
  { label: "選択中", selected: true, active: false },
  { label: "詳細を表示中", selected: false, active: true },
  { label: "選択中（偶数行）", selected: true, active: false },
  { label: "選択中かつ詳細を表示中", selected: true, active: true },
]

// 行の状態の見本。Checkbox で選択を切り替えられる。
function RowStates() {
  const __previewLocale = usePreviewLocale()
  const [selected, setSelected] = useState(() => stateRows.map((r) => r.selected))
  return (
    <Table variant="striped" data-testid="table-states">
      <TableHeader>
        <TableRow>
          <TableHead>
            <span className="sr-only">{__previewLocale === "en" ? "Selection" : "選択"}</span>
          </TableHead>
          <TableHead>{__previewLocale === "en" ? "Status" : "状態"}</TableHead>
          <TableHead>{__previewLocale === "en" ? "Company name" : "会社名"}</TableHead>
          <TableHead>{__previewLocale === "en" ? "Customer ID" : "顧客ID"}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {stateRows.map((r, i) => (
          <TableRow
            key={r.label}
            interactive
            data-testid={`table-state-${i}`}
            data-state={selected[i] ? "selected" : undefined}
            data-active={r.active || undefined}
            aria-current={r.active ? "true" : undefined}
          >
            <TableCell>
              <Checkbox
                aria-label={__previewLocale === "en" ? `Select ${customers[i].company}` : `${customers[i].company}を選択`}
                checked={selected[i]}
                onCheckedChange={(v) => setSelected((list) => list.map((x, j) => (j === i ? v : x)))}
              />
            </TableCell>
            <TableCell>{__previewLocale === "en" ? ["Normal", "Normal (even row)", "Selected", "Details open", "Selected (even row)", "Selected with details open"][i] : r.label}</TableCell>
            <TableCell>
              <a href={`#/table`} onClick={(e) => e.preventDefault()} className="rounded-xs font-medium underline-offset-4 outline-none hover:underline focus-visible:focus-ring">
                {customers[i].company}
              </a>
            </TableCell>
            <TableCell className="text-muted-foreground tabular-nums">{customers[i].id}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function TablePage() {
  const __previewLocale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        name="Table"
        lead={__previewLocale === "en" ? "Arrange structured information in an easy-to-read manner. Use thin horizontal lines or subtle alternating background colors for separators, and avoid using vertical lines and outer borders." : "構造化された情報を、読みやすく並べる。区切りは薄い横線か、控えめな交互の背景色で表し、縦の線と外枠は使わない。"}
      />

      <Section
        title={__previewLocale === "en" ? "Horizontal lines and alternating background colors" : "横線と交互の背景色"}
        lead={__previewLocale === "en" ? "The product is selected based on the amount of information. Use 6 or more columns or 10 or more rows as an initial guideline for considering alternating background colors. The appearance does not change even if the number of items displayed changes." : "情報量に応じて製品が選ぶ。6 列以上、または 10 行以上を、交互の背景色を検討する初期の目安にする。表示件数が変わっても見た目は切り替えない。"}
      >
        <Row label={__previewLocale === "en" ? "Horizontal line" : "横線"} note={__previewLocale === "en" ? "There are few columns and rows. The background is background, and there are no vertical lines." : "列と行が少ない。背景は background、縦の線はない"}>
          <Block>
            <FewColumns testId="table-lines" />
          </Block>
        </Row>
        <Row label={__previewLocale === "en" ? "Alternating background colors" : "交互の背景色"} note={__previewLocale === "en" ? "There are many columns and rows. Mute even-numbered rows and omit the horizontal lines in the body. Leave the border with the header." : "列と行が多い。偶数行を muted にし、本文の横線を省く。ヘッダーとの境界線は残す"}>
          <Block>
            <ManyColumns testId="table-striped" />
          </Block>
        </Row>
      </Section>

      <Section title={__previewLocale === "en" ? "Number of columns and rows" : "列と行の数"} lead={__previewLocale === "en" ? "Compare the appearance of the same table based on the number of columns and rows. When using horizontal lines in tables with a large number of rows, it can be difficult to visually follow the rows." : "同じ表の見た目を、列と行の数で比べる。多い表で横線を使うと、目で行を追いにくい。"}>
        <Compare
          bad={
            <Block>
              <ManyColumns variant="lines" testId="table-many-lines" />
            </Block>
          }
          badNote={__previewLocale === "en" ? "Only horizontal lines for tables with many columns. It's easy to move to the next row while trying to follow a row with your eyes." : "多い列に横線だけ。行を目で追う途中で、隣の行に移りやすい"}
          good={
            <Block>
              <ManyColumns testId="table-many-striped" />
            </Block>
          }
          goodNote={__previewLocale === "en" ? "Alternating background colors. The grouping of rows is visible as a block, and the number of lines does not increase." : "交互の背景色。行のまとまりが面で見え、線が増えない"}
        />
        <Row label={__previewLocale === "en" ? "Fewer columns, more rows" : "少ない列・多い行"} note={__previewLocale === "en" ? "4 columns, 12 rows. Consider alternating background colors due to the large number of rows." : "4 列・12 行。行が多いため交互の背景色を検討する"}>
          <Block>
            <FewColumns variant="striped" rows={many} testId="table-few-columns-many-rows" />
          </Block>
        </Row>
      </Section>

      <Section title={__previewLocale === "en" ? "Information density" : "情報密度"} lead={__previewLocale === "en" ? "Choose the minimum row height from 3 options. The font size remains unchanged. For multi-line text or enlarged display, the lines will expand." : "行の最小の高さを 3 段階から選ぶ。文字の大きさは変えない。複数行の文字や拡大表示では、行が伸びる。"}>
        {(
          [
            ["compact", "Compact", "36px。多くの行を見比べる業務画面"],
            ["default", "Default", "48px。標準"],
            ["comfortable", "Comfortable", "64px。行ごとに読む画面"],
          ] as const
        ).map(([d, name, note]) => (
          <Row key={d} label={name} note={__previewLocale === "en" ? ({ compact: "36px for comparing many rows", default: "48px standard height", comfortable: "64px for reading each row" } as const)[d] : note}>
            <Block>
              <FewColumns density={d} rows={few.slice(0, 3)} testId={`table-density-${d}`} />
            </Block>
          </Row>
        ))}
      </Section>

      <Section title={__previewLocale === "en" ? "Outer frame" : "外枠"} lead={__previewLocale === "en" ? "The standard is to have no outer border. Only when it is necessary to distinguish it as an independent table within the page, add 12px rounded corners and a 1px border." : "外枠なしを標準にする。ページの中で独立した表として区別する必要がある場合だけ、12px の角丸と 1px の境界線を付ける。"}>
        <Row label={__previewLocale === "en" ? "None" : "なし"} note={__previewLocale === "en" ? "Standard. Separate with margins and headings." : "標準。余白と見出しで区切る"}>
          <Block>
            <FewColumns rows={few.slice(0, 3)} testId="table-unbordered" />
          </Block>
        </Row>
        <Row label={__previewLocale === "en" ? "Yes" : "あり"} note={__previewLocale === "en" ? "Bordered. The line of the last row does not overlap with the outer border." : "bordered。最後の行の線は外枠と重ねない"}>
          <Block>
            <FewColumns bordered rows={few.slice(0, 3)} testId="table-bordered" />
          </Block>
        </Row>
      </Section>

      <Section title={__previewLocale === "en" ? "Cell contents" : "セルの内容"} lead={__previewLocale === "en" ? "Align text to the left and align amounts and quantities to the right, ensuring digits are aligned. The absence of a value is indicated by \"—\" to distinguish it from 0." : "文字は左、金額と数量は右に寄せて桁をそろえる。値がないことは「—」で示し、0 と区別する。"}>
        <Row label={__previewLocale === "en" ? "Text, amounts, dates, missing values" : "文字・金額・日付・欠損値"} note={__previewLocale === "en" ? "Distinguish between an amount of 0 yen and an amount that is undecided (-). Negative values are indicated with a sign." : "金額 0 円と未定（—）を区別する。負の値は符号を付ける"}>
          <Block>
            <Table data-testid="table-values">
              <TableCaption className="sr-only">{__previewLocale === "en" ? "Invoice breakdown" : "請求の内訳"}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>{__previewLocale === "en" ? "Item" : "項目"}</TableHead>
                  <TableHead>{__previewLocale === "en" ? "Type" : "種類"}</TableHead>
                  <TableHead align="right">{__previewLocale === "en" ? "Amount" : "金額"}</TableHead>
                  <TableHead>{__previewLocale === "en" ? "Billing date" : "請求日"}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {values.map((v) => (
                  <TableRow key={v.item}>
                    <TableCell>{__previewLocale === "en" ? ({ "基本料金": "Base fee", "追加の利用者（12 人）": "Additional users (12)", "サポート（無料のプラン）": "Support (free plan)", "割引": "Discount", "保守費用（見積もり中）": "Maintenance fee (estimate pending)" } as Record<string, string>)[v.item] : v.item}</TableCell>
                    <TableCell>{__previewLocale === "en" ? "Amount" : v.kind}</TableCell>
                    <TableCell align="right" data-testid="table-amount">
                      {v.value === null ? <TableNoValue label={__previewLocale === "en" ? "TBD" : "未定"} /> : `${v.value < 0 ? "−" : ""}${money(Math.abs(v.value), __previewLocale)}`}
                    </TableCell>
                    <TableCell className="tabular-nums">{v.date ? date(v.date, __previewLocale) : <TableNoValue label={__previewLocale === "en" ? "TBD" : "未定"} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Block>
        </Row>
        <Row label={__previewLocale === "en" ? "Long text" : "長い文字"} note={__previewLocale === "en" ? "Wrap without omitting. In Japanese, wrap at phrase boundaries." : "省略せずに折り返す。日本語は文節で折り返す"}>
          <Block>
            <Table data-testid="table-long">
              <TableHeader>
                <TableRow>
                  <TableHead>{__previewLocale === "en" ? "Company name" : "会社名"}</TableHead>
                  <TableHead>{__previewLocale === "en" ? "Remarks" : "備考"}</TableHead>
                  <TableHead align="right">{__previewLocale === "en" ? "Monthly fee" : "月額"}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="min-w-40">{__previewLocale === "en" ? "East Japan General Logistics Service Holdings & Partners Co., Ltd." : "株式会社東日本総合物流サービスホールディングス・アンド・パートナーズ"}</TableCell>
                  <TableCell className="min-w-48">{__previewLocale === "en" ? "Invoices are closed at the end of the month and mailed on the 10th of the following month. Prior notification is required for changes in the person in charge." : "請求書は月末締め、翌月 10 日に郵送。担当の変更は事前に連絡が必要。"}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">
                    {money(186000, __previewLocale)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>International Precision Instruments and Advanced Manufacturing Solutions Ltd.</TableCell>
                  <TableCell>Invoices are issued at the end of each month and sent by post.</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">
                    {money(98000, __previewLocale)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </Block>
        </Row>
        <Row label={__previewLocale === "en" ? "When omission is necessary" : "省略が必要なとき"} note={__previewLocale === "en" ? "Only when it is necessary to maintain the column width. In tables without row details, make it expandable and only place \"Show full text\" in the truncated cells." : "列の幅を保つ必要がある場合だけ。行の詳細がない表では expandable で、省略されたセルにだけ「全文を表示」を置く"}>
          <Block>
            <Table data-testid="table-truncate" className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-1/2">{__previewLocale === "en" ? "Company name" : "会社名"}</TableHead>
                  <TableHead>{__previewLocale === "en" ? "Contract status" : "契約状況"}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customers.slice(12, 15).map((c, i) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <TableTruncate expandable expandLabel={__previewLocale === "en" ? "Show full text" : undefined} collapseLabel={__previewLocale === "en" ? "Collapse" : undefined}>{i === 0 ? (__previewLocale === "en" ? "Komorebi Medical Association, Community Home Care Center" : "医療法人社団 こもれび会 地域連携在宅医療推進センター") : c.company}</TableTruncate>
                    </TableCell>
                    <TableCell>{__previewLocale === "en" ? ({ active: "Active", trial: "Trial", paused: "Paused", cancelled: "Cancelled" } as const)[c.status] : statusLabel[c.status]}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Block>
        </Row>
      </Section>

      <Section
        title={__previewLocale === "en" ? "Row status" : "行の状態"}
        lead={__previewLocale === "en" ? "Only clickable (interactive) rows should have a hover effect. The selected area is neutral and takes precedence over alternating background colors. Rows with details displayed are distinguished by the line at the beginning of the cell." : "押せる行（interactive）だけにホバーの面を付ける。選択中の面はニュートラルで、交互の背景色より優先する。詳細を表示中の行は、先頭のセルの線で区別する。"}
      >
        <Row label={__previewLocale === "en" ? "Normal/Selected/Details Displayed" : "通常・選択中・詳細を表示中"} note={__previewLocale === "en" ? "The brand color is only used for the Checkbox and the line indicating that details are being displayed. Check hover and keyboard focus by interacting with them." : "ブランドカラーは Checkbox と詳細を表示中の線だけに使う。ホバーとキーボードのフォーカスは操作して確かめる"}>
          <Block>
            <RowStates />
          </Block>
        </Row>
      </Section>

      <Section title={__previewLocale === "en" ? "Expressions to avoid" : "避ける表現"}>
        <Compare
          bad={
            <Block>
              <div className="rounded-xl border border-border p-6">
                <table className="w-full border-collapse text-ui">
                  <tbody>
                    {few.slice(0, 3).map((c) => (
                      <tr key={c.id}>
                        <td className="border border-border-strong px-4 py-2">{c.company}</td>
                        <td className="border border-border-strong px-4 py-2 text-right tabular-nums">{__previewLocale === "en" ? `${c.seats} users` : `${c.seats}人`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Block>
          }
          badNote={__previewLocale === "en" ? "Enclose the table with cards and separate it with grid lines. There are many lines, and the borders stand out more than the content." : "表をカードで囲み、格子の線で区切る。線が多く、内容より枠が目立つ"}
          good={
            <Block>
              <FewColumns rows={few.slice(0, 3)} />
            </Block>
          }
          goodNote={__previewLocale === "en" ? "Horizontal lines only. Use margins and only the necessary lines to separate sections." : "横線だけ。区切りは余白と、必要な線だけで表す"}
        />
      </Section>
    </article>
  )
}
