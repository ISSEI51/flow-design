// CSV の簡易な分割（プレビュー専用。Registry には含めない）。
// 元は preview/src/data/forms-workflows/import-data.ts にあった処理を、Pages の共通の基盤の入口（./index.ts）から提供するために移した。
// Forms & Workflows のプレビュー（preview/src/pages/forms-workflows/import-wizard.tsx）も、import-data.ts の再びの export から使う。
// 規則を変える場合は、Pages の検品（pages-foundation-service、pages-workflows-import）と Forms & Workflows の検品（forms-workflows*）の両方を実行する。
// 規則（変更していない）：
// - 先頭の BOM を除く。改行（\r\n、\n）で行に分け、空白だけの行を飛ばす。
// - , で値に分ける。" で囲んだ値の中の , と "" （" 1 文字）を扱う。
// - 引用符の中の改行は扱わない（行が分かれる）。引用符が閉じていない行の検出は、使う側で行う。
// - 1 行目を見出し（headers）、2 行目以降を行（rows）として返す。

export function parseCsv(text: string) {
  const rows: string[][] = []
  for (const line of text.replace(/^﻿/, "").split(/\r?\n/)) {
    if (line.trim() === "") continue
    const cells: string[] = []
    let cur = ""
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"'
          i++
        } else if (ch === '"') quoted = false
        else cur += ch
      } else if (ch === '"') quoted = true
      else if (ch === ",") {
        cells.push(cur)
        cur = ""
      } else cur += ch
    }
    cells.push(cur)
    rows.push(cells)
  }
  return { headers: rows[0] ?? [], rows: rows.slice(1) }
}
