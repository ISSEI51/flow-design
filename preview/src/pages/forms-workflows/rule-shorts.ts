// 規則のエラー（未入力、形式、範囲）の短い文（Item 50）。ラベルの行の終わりに示し（FieldLabelRow の status）、全文は入力欄の説明
// （sr-only の FieldError）で伝える（docs/web/components/forms.md の「エラー」）。短い文は直し方を書き、320px の幅でラベルと同じ行に
// 収まる長さにする。Preview のフォームで共通に使う（日本語と英語）。

export type ShortText = { ja: string; en: string }

export const shortText = (text: ShortText, locale: "ja" | "en") => (locale === "en" ? text.en : text.ja)

export const REQUIRED_SHORT: ShortText = { ja: "入力してください", en: "Required" }

/**
 * メールアドレスの形式のエラーの種類。Preview のフォームの形式（空白なし、「@」が 1 つ、「@」の前と後に文字がある。dot が true の場合は、
 * 「@」の後に「.」を挟んだ文字がある）に合わない理由を 1 つ返す。合う場合は null。
 * 短い文は、例（「例：you@example.com」）の代わりに、誤りの種類ごとの直し方にする。「送付先のメールアドレス」のような長いラベルの行では、
 * 例が 320px に収まらない（Registry の Sign In、Member Management の招待と同じ短い文）。全文（入力欄の説明）は、これまでどおり例を示す
 */
export function emailFormatRule(value: string, { dot = true }: { dot?: boolean } = {}) {
  // 前後の空白も誤りとして示す（前後の空白を取り除いてから確かめるフォームでは、前後の空白でエラーにならない）
  const v = value
  if (v.trim() === "") return null
  if (/[\s　]/.test(v)) return "space" as const
  const ats = v.split("@").length - 1
  if (ats === 0) return v.includes("＠") ? ("fullwidth-at" as const) : ("missing-at" as const)
  if (ats > 1) return "many-at" as const
  const [local, domain] = v.split("@")
  if (local === "") return "missing-local" as const
  if (domain === "") return "missing-domain" as const
  if (dot && !/^.+\..+$/.test(domain)) return "incomplete-domain" as const
  return null
}

export const EMAIL_FORMAT_SHORT: Record<NonNullable<ReturnType<typeof emailFormatRule>>, ShortText> = {
  space: { ja: "空白なしで入力", en: "Remove spaces" },
  "fullwidth-at": { ja: "「@」を半角に", en: "Half-width \"@\"" },
  "missing-at": { ja: "「@」を入力", en: "Add \"@\"" },
  "many-at": { ja: "「@」を 1 つに", en: "Use one \"@\"" },
  "missing-local": { ja: "「@」の前を入力", en: "Add before \"@\"" },
  "missing-domain": { ja: "「@」の後を入力", en: "Add a domain" },
  "incomplete-domain": { ja: "「@」の後を確認", en: "Fix the domain" },
}

/** 電話番号の形式（数字とハイフンの 10〜13 文字）。短い文は、全文と同じ例 */
export const PHONE_SHORT: ShortText = { ja: "例：03-1234-5678", en: "e.g. 03-1234-5678" }
/** 郵便番号の形式（7 桁の数字） */
export const ZIP_SHORT: ShortText = { ja: "7 桁の数字で入力", en: "Enter 7 digits" }
/** 半角の数字だけの値（金額など） */
export const DIGITS_SHORT: ShortText = { ja: "半角数字で入力", en: "Digits only" }
/**
 * 終了日が開始日より前。2 列の行（開始日と終了日）の終了日は、2 列に切り替わる幅（Create & Edit と Form Layout は 480px）で 216px と
 * 最も狭い（ラベルは英語の Linux の CI のフォントで 129.83px、残りは 74px）。以前の「開始日以降にしてください」と「Start date or later」
 * は、その幅で次の行へ送られた（PR #132 の独立レビュー M1）
 */
export const END_AFTER_START_SHORT: ShortText = { ja: "開始日以降の日付", en: "≥ start" }
