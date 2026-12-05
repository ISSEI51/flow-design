# Registry 42ファイルの来歴照合と配布条件（固定 `bd22f2f24dc36697e650668e8517335c1fb0d822`）

2026-12-04。コードの基準は `bd22f2f24dc36697e650668e8517335c1fb0d822`、修正前の監査文書は `dd03a1cad24c9ec6e7ff335a04353b359c566f4b`。対象42パスは下の「ファイル別の照合」表に全件列挙した `registry/components/ui/` の40件と `registry/hooks/use-mobile.ts`、`registry/lib/utils.ts` の2件である。表の42パスは重複がなく、固定 `6dcd2de1015b91ecec9aa8a1012a07d755032566` のツリーに全件存在する。下表の「導入」は `git log --all --diff-filter=A` で確認した最初のコミットであり、取得元を単独で証明するものではない。

## 確認方法と判断

- 比較元は導入前の [shadcn/ui 固定コミット `055aa6b7`](https://github.com/shadcn-ui/ui/tree/055aa6b7837b1808456a24beb4c97a677864aa82)（2026-11-23 06:28:25 UTC）である。表の同名上流37ファイルは後日の固定コミット `f4f76b7`（2026-12-03 10:03:06 UTC）と各ファイルのSHA-256が37/37件一致したため、表の対応箇所は導入前にも存在した。これは当時取得された `base-nova` JSONの本文や版との一致を証明しない。公式ソースの [MIT](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/LICENSE.md) は `Copyright (c) 2023 shadcn` を含む。現行の [Registry通知](../../../registry/THIRD_PARTY_NOTICES.md) はMIT本文と著作権表示を保持する。
- 対応箇所は空白を除いた24文字以上の非import・非コメント行を同名ファイルで比較し、最長の一致部分を包含する行範囲と一致行の合計を記録した。範囲内には、比較対象から除いた行や変更行が含まれる場合がある。表の「コード対応確認」は比較上の一致を、「設計・API参照」は同名・仕様上の関係を示し、いずれも実際の取得経路や全行の著作者を確定しない。Git導入差分、各 [Components仕様](../components/README.md) の「元にした実装」、現行のimportと併せて評価した。
- `N` は候補カタログ上の通知依存・配置条件を表す。固定 `bd22f2f` の `registry/metadata/catalog.json` では対象42/42パスがRegistry itemに存在し、各itemの依存閉包に `third-party-notices` が入る。同itemは [shadcn/ui のMIT本文と著作権表示](../../../registry/THIRD_PARTY_NOTICES.md) を `src/flow-design/THIRD_PARTY_NOTICES.md` に配置する。Flow Designが制作した変更部分にはルート [MIT](../../../LICENSE) が適用される。`@base-ui/react`、`@tanstack/react-table`、`recharts`、`react-day-picker` などのimportはnpmパッケージの利用であり、ソース転用と区別する。各パッケージの配布条件はそのパッケージに従う。正式版の実配布と受信側のCLIインストールはこの照合で検証していない。
- `command-shortcut.ts` は `dad5d4e` の同一リポジトリ内の `command.tsx` から移動した関数である。Data Tableは `6b8a0e2`、Date Picker、File Upload、Multi Selectは `cdedbb1` で仕様文書と同時に導入された。これらに同名のshadcn/ui配布ファイルはない。公式の [Data Table手順](https://ui.shadcn.com/docs/components/radix/data-table) と [Date Picker例](https://ui.shadcn.com/docs/components/radix/date-picker) は設計上の参照先として記録する。
- 既存の導入記録に `base-nova` の公式JSON取得操作はあるが、その応答本文、正確な版、全ファイルの生成操作ログは保存されていない。Git導入差分と固定版照合からは、全行の著作者や第三者コードを使っていないことまで断定できない。今回、shadcn/ui以外で出典・許諾を特定できない**コピーされたコードの箇所**は検出しなかったため、根拠のない一括置換は行わない。後日該当箇所が特定されたら、その行と利用箇所を対象に置換する。

## ファイル別の照合

| 対象パス | 導入 | 対応の確度・参照先 | 対応範囲 | 候補の通知条件 |
| --- | --- | --- | --- | --- |
| `registry/components/ui/accordion.tsx` | `47009a1` | コード対応確認：[shadcn/ui bases/base/ui/accordion.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/accordion.tsx) | accordion.tsx:84–85 ↔ 上流:33–34（12行一致） | N |
| `registry/components/ui/alert-dialog.tsx` | `359a9c1` | コード対応確認：[shadcn/ui bases/base/ui/alert-dialog.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/alert-dialog.tsx) | alert-dialog.tsx:32–33 ↔ 上流:30–31（15行一致） | N |
| `registry/components/ui/alert.tsx` | `c58b4af` | 設計・API参照：[shadcn/ui bases/base/ui/alert.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/alert.tsx) | 24文字以上の行で連続2行の一致なし（合計4行） | N |
| `registry/components/ui/avatar.tsx` | `c58b4af` | コード対応確認：[shadcn/ui bases/base/ui/avatar.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/avatar.tsx) | avatar.tsx:88–89 ↔ 上流:45–46（7行一致） | N |
| `registry/components/ui/badge.tsx` | `c58b4af` | 設計・API参照：[shadcn/ui bases/base/ui/badge.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/badge.tsx) | 24文字以上の行で連続2行の一致なし（合計2行） | N |
| `registry/components/ui/breadcrumb.tsx` | `47009a1` | コード対応確認：[shadcn/ui bases/base/ui/breadcrumb.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/breadcrumb.tsx) | breadcrumb.tsx:28–31 ↔ 上流:19–22（8行一致） | N |
| `registry/components/ui/button.tsx` | `81be80c` | 設計・API参照：[shadcn/ui bases/base/ui/button.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/button.tsx) | 24文字以上の行で連続2行の一致なし（合計1行） | N |
| `registry/components/ui/calendar.tsx` | `cdedbb1` | コード対応確認：[shadcn/ui new-york-v4/ui/calendar.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/new-york-v4/ui/calendar.tsx) | calendar.tsx:126–128 ↔ 上流:190–192（6行一致） | N |
| `registry/components/ui/card.tsx` | `47009a1` | コード対応確認：[shadcn/ui bases/base/ui/card.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/card.tsx) | card.tsx:66–69 ↔ 上流:42–45（7行一致） | N |
| `registry/components/ui/chart.tsx` | `6b8a0e2` | コード対応確認：[shadcn/ui bases/base/ui/chart.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/chart.tsx) | chart.tsx:291–298 ↔ 上流:194–201（59行一致） | N |
| `registry/components/ui/checkbox.tsx` | `dcea9d8` | コード対応確認：[shadcn/ui bases/base/ui/checkbox.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/checkbox.tsx) | checkbox.tsx:30–31 ↔ 上流:18–19（5行一致） | N |
| `registry/components/ui/combobox.tsx` | `cdedbb1` | コード対応確認：[shadcn/ui new-york-v4/ui/combobox.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/new-york-v4/ui/combobox.tsx) | combobox.tsx:105–110 ↔ 上流:106–111（23行一致） | N |
| `registry/components/ui/command-shortcut.ts` | `dad5d4e` | 同一リポジトリ内移動：`command.tsx` から関数を移動 | 該当する同名上流ファイルなし | N |
| `registry/components/ui/command.tsx` | `cdedbb1` | 設計・API参照：[shadcn/ui bases/base/ui/command.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/command.tsx) | 24文字以上の行で連続2行の一致なし（合計7行） | N |
| `registry/components/ui/data-table.tsx` | `6b8a0e2` | 設計・API参照：shadcn/ui Data Table の手順、TanStack Table の API | 該当する同名上流ファイルなし | N |
| `registry/components/ui/date-picker.tsx` | `cdedbb1` | 設計・API参照：shadcn/ui Date Picker の例、Calendar と Popover | 該当する同名上流ファイルなし | N |
| `registry/components/ui/dialog.tsx` | `359a9c1` | コード対応確認：[shadcn/ui bases/base/ui/dialog.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/dialog.tsx) | dialog.tsx:102–103 ↔ 上流:31–32（17行一致） | N |
| `registry/components/ui/drawer.tsx` | `359a9c1` | コード対応確認：[shadcn/ui bases/base/ui/drawer.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/drawer.tsx) | drawer.tsx:115–116 ↔ 上流:71–72（21行一致） | N |
| `registry/components/ui/dropdown-menu.tsx` | `359a9c1` | コード対応確認：[shadcn/ui bases/base/ui/dropdown-menu.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/dropdown-menu.tsx) | 対応範囲（一部変更）：dropdown-menu.tsx:149–163 ↔ 上流:130–144。`alignOffset` -9 / -3、`sideOffset` 4 / 0（40行一致） | N |
| `registry/components/ui/empty.tsx` | `cdedbb1` | コード対応確認：[shadcn/ui bases/base/ui/empty.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/empty.tsx) | empty.tsx:39–42 ↔ 上流:17–20（7行一致） | N |
| `registry/components/ui/field.tsx` | `dcea9d8` | コード対応確認：[shadcn/ui bases/base/ui/field.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/field.tsx) | field.tsx:87–97 ↔ 上流:73–83（9行一致） | N |
| `registry/components/ui/file-upload.tsx` | `cdedbb1` | 設計・API参照：HTML file input、Flow Design Button・Progress | 該当する同名上流ファイルなし | N |
| `registry/components/ui/input.tsx` | `dcea9d8` | 設計・API参照：[shadcn/ui bases/base/ui/input.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/input.tsx) | 24文字以上の行で連続2行の一致なし（合計1行） | N |
| `registry/components/ui/label.tsx` | `dcea9d8` | 設計・API参照：[shadcn/ui bases/base/ui/label.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/label.tsx) | 24文字以上の行で連続2行の一致なし（合計1行） | N |
| `registry/components/ui/multi-select.tsx` | `cdedbb1` | 設計・API参照：Base UI Combobox multiple、Flow Design Combobox | 該当する同名上流ファイルなし | N |
| `registry/components/ui/pagination.tsx` | `6b8a0e2` | 設計・API参照：[shadcn/ui bases/base/ui/pagination.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/pagination.tsx) | 24文字以上の行で連続2行の一致なし（合計5行） | N |
| `registry/components/ui/popover.tsx` | `359a9c1` | コード対応確認：[shadcn/ui bases/base/ui/popover.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/popover.tsx) | popover.tsx:36–39 ↔ 上流:28–31（14行一致） | N |
| `registry/components/ui/progress.tsx` | `c58b4af` | コード対応確認：[shadcn/ui bases/base/ui/progress.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/progress.tsx) | progress.tsx:70–76 ↔ 上流:23–29（11行一致） | N |
| `registry/components/ui/radio-group.tsx` | `dcea9d8` | コード対応確認：[shadcn/ui bases/base/ui/radio-group.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/radio-group.tsx) | radio-group.tsx:15–18 ↔ 上流:17–20（4行一致） | N |
| `registry/components/ui/select.tsx` | `dcea9d8` | コード対応確認：[shadcn/ui bases/base/ui/select.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/select.tsx) | 対応範囲（一部変更）：select.tsx:112–119 ↔ 上流:81–87。Flow 114行目に `anchor={anchor}` を追加（28行一致） | N |
| `registry/components/ui/separator.tsx` | `47009a1` | 設計・API参照：[shadcn/ui bases/base/ui/separator.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/separator.tsx) | 24文字以上の行で連続2行の一致なし（合計2行） | N |
| `registry/components/ui/sheet.tsx` | `359a9c1` | コード対応確認：[shadcn/ui bases/base/ui/sheet.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/sheet.tsx) | 対応範囲（一部変更）：sheet.tsx:121–128 ↔ 上流:23–29。Flow 124行目にコメントを追加（16行一致） | N |
| `registry/components/ui/sidebar.tsx` | `47009a1` | コード対応確認：[shadcn/ui bases/base/ui/sidebar.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/sidebar.tsx) | sidebar.tsx:593–600 ↔ 上流:519–526（84行一致） | N |
| `registry/components/ui/skeleton.tsx` | `c58b4af` | 設計・API参照：[shadcn/ui bases/base/ui/skeleton.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/skeleton.tsx) | 24文字以上の行で連続2行の一致なし（合計1行） | N |
| `registry/components/ui/switch.tsx` | `dcea9d8` | 設計・API参照：[shadcn/ui bases/base/ui/switch.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/switch.tsx) | 24文字以上の行で連続2行の一致なし（合計1行） | N |
| `registry/components/ui/table.tsx` | `6b8a0e2` | コード対応確認：[shadcn/ui new-york-v4/ui/table.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/new-york-v4/ui/table.tsx) | table.tsx:103–106 ↔ 上流:41–44（6行一致） | N |
| `registry/components/ui/tabs.tsx` | `47009a1` | コード対応確認：[shadcn/ui bases/base/ui/tabs.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/tabs.tsx) | tabs.tsx:73–82 ↔ 上流:49–58（6行一致） | N |
| `registry/components/ui/textarea.tsx` | `dcea9d8` | 設計・API参照：[shadcn/ui bases/base/ui/textarea.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/textarea.tsx) | 24文字以上の行で連続2行の一致なし（合計0行） | N |
| `registry/components/ui/toast.tsx` | `c58b4af` | 設計・API参照：[shadcn/ui bases/base/ui/toast.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/toast.tsx) | 24文字以上の行で連続2行の一致なし（合計1行） | N |
| `registry/components/ui/tooltip.tsx` | `c58b4af` | コード対応確認：[shadcn/ui bases/base/ui/tooltip.tsx](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/ui/tooltip.tsx) | tooltip.tsx:95–98 ↔ 上流:41–44（9行一致） | N |
| `registry/hooks/use-mobile.ts` | `47009a1` | 設計・API参照：[shadcn/ui bases/base/hooks/use-mobile.ts](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/hooks/use-mobile.ts) | 24文字以上の行で連続2行の一致なし（合計2行） | N |
| `registry/lib/utils.ts` | `81be80c` | 設計・API参照：[shadcn/ui bases/base/lib/utils.ts](https://github.com/shadcn-ui/ui/blob/055aa6b7837b1808456a24beb4c97a677864aa82/apps/v4/registry/bases/base/lib/utils.ts) | 24文字以上の行で連続2行の一致なし（合計0行） | N |

## 他の上流候補と配布確認

- 導入前の同一shadcn/uiリポジトリに `base-nova` を含む5パスがある。`apps/v4/registry/__components__/base-nova.tsx` は生成されたimport表でコンポーネント本文ではない。`packages/registry/test/fixtures/transform-corpus/` の `base-nova--badge.tsx`、`--select.tsx`、`--sheet.tsx` は別の比較候補で、初回導入時点の長い行の一致件数は順に2、29、17だった。4つ目のfixtureは `base-nova--context-menu.tsx` で、42対象に同名ファイルはない。対応する `bases/base` との比較結果も同数であり、fixtureが実際の取得元だったとは断定できない。これらはshadcn/uiのMIT範囲にある。
- [Base UI](https://github.com/mui/base-ui/blob/master/LICENSE) はMITで、Registryは `@base-ui/react` の公開APIをimportする。Base UIのライブラリ本体をRegistryへ複製した証拠はない。`toast.tsx` は公式shadcn/uiのToastと長い一致がなく、導入コミット `c58b4af` はBase UI Toastを使う実装として記録している。
- [TanStack Table](https://github.com/TanStack/table/blob/main/LICENSE) はMITで、`data-table.tsx` は `@tanstack/react-table` のAPIをimportする。公式Data Table手順との関係は操作・構成であり、今回の固定shadcn/ui配布ファイルに同名の実装はない。
- [Recharts](https://github.com/recharts/recharts/blob/master/LICENSE) はMITで、`chart.tsx` はRechartsをimportする。同ファイルにはshadcn/uiのChartとコード対応があり、shadcn/uiのMIT通知で扱う。
- npm依存の宣言ライセンスと実配布JS/CSSの通知は [既存のライセンス監査](license-audit.md) が扱う。本表はRegistryソース42ファイルに限定する。

## 残る証拠上の限界

導入前の上流固定版と表の37ファイルが対応しても、導入時のJSON応答本文と生成・取得の完全なログは確認できない。全42件の取得版と全行の著作者は未確定である。これは確認したshadcn/uiのMIT通知を省略する根拠にはならない。`registry/releases/manifest.json` は `latest: null`、`versions: {}` であり、正式版の実配布と受信側CLIインストールは未検証である。公開履歴には既存ソースが残るため、作業ツリーの置換だけで過去の公開内容は変わらない。

`dd03a1c` での前回検品では、Node.js 26.14.0で `npm run typecheck` は終了コード0、`npm run registry:verify` は終了コード0だった。後者は111 item・141個の一意なファイルとtarget、および通知SHA-256 `5381fb566772ddc48c9c49afc7fdcbcb6ed798011d76205f1c23915ca7e3ef7b` を確認した。Registry実装ファイルは変更していない。

この文書修正後の静的検証では、42行のパスと導入コミット、37件の上流リンク先ファイル、37/37件の導入前後のバイト一致を確認した。対応範囲23件は空白除去後の逐語一致20件と明記した変更あり3件に分かれた。固定 `bd22f2f` のカタログで42/42件の通知依存閉包、通知SHA-256とMIT本文、文書内の相対リンク、未公開のrelease manifestも確認した。型検査、Registry生成、正式な全件検品、正式版の実配布は、この文書だけの修正では再実行していない。
