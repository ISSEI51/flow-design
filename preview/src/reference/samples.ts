// Pages の共通の基盤：取り込みの検証のための、小さなサンプルの CSV（プレビュー専用。架空のデータ）。
// 共通の fixture（既定の種）の「本社営業部」に取り込むことを想定した内容で、次の行を含む。
// - 登録できる行（2〜5 行目、8 行目）
// - 同じ会社名の顧客が登録済みの行（6 行目。既定の種の fixture の「株式会社青葉商事」と同じ会社名。検証で警告になる）
// - メールアドレスの形式が正しくない行（7 行目。エラー）
// - 会社名がない行（9 行目。エラー）
// - 同じファイルの中で会社名が重なる行（10 行目。エラー）
// - 先頭が 0 の電話番号（数値として読むと、先頭の 0 が失われる）
// TEL は英国 Ofcom のドラマ用 No area 範囲（01632 960000〜960999）を使う。日本の市外局番ではない。
// https://www.ofcom.org.uk/phones-and-broadband/phone-numbers/numbers-for-drama?language=en
// 見出しは、同じ名前の列（「メモ」が 2 つ）を含む。列は、見出しではなく安定した識別子で区別する。
// CSV の解析は、各ページの担当が、既存の小さな処理（preview/src/pages/forms-workflows/import-wizard.tsx の解析など）で行う。
// 汎用の CSV の解析の部品と、新しい依存は追加しない。

export const sampleImportFileName = "sample-customers.csv"

export const sampleImportCsv = [
  "会社名,エリア,氏名,メール,TEL,担当,メモ,メモ",
  "株式会社はるかぜ工房,関東,春日 遥,info@harukaze.example.com,01632-960101,ken.takahashi@example.com,展示会で名刺を交換,",
  "有限会社みずうみ印刷,近畿,湖山 透,contact@mizuumi.example.com,01632-960102,,,紹介",
  "株式会社やまびこ物流,中部,山彦 響,sales@yamabiko.example.com,01632-960103,daisuke.ito@example.com,,",
  "ひだまり食品株式会社,北海道・東北,日向 灯,info@hidamari.example.com,01632-960104,,資料を送付済み,",
  "株式会社青葉商事,関東,青木 陽子,info@aoba.example.com,01632-960105,,既存の顧客と同じ会社名,",
  "株式会社そらいろ設計,関東,空野 晴,info＠sorairo,01632-960106,,メールアドレスの形式が正しくない,",
  "株式会社つきあかり企画,中国・四国,月岡 明,hello@tsukiakari.example.com,01632-960107,hanako.sato@example.com,,",
  ",関東,名無し,nobody@example.com,01632-960108,,会社名がない,",
  "株式会社はるかぜ工房,関東,春日 遥,info@harukaze.example.com,01632-960101,,2 行目と同じ会社名,",
].join("\n")
