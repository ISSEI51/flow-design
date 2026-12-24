# Agent Skill と固定 Registry の接続

この資料は Agent Skill `flow-design` の [registry](../../skills/flow-design/references/registry.md) と [implementation](../../skills/flow-design/references/implementation.md) の根拠と検証範囲を記録する。基点は `bdb3cdbd0049eb18463ef3a3ea85ffc29494975a`（Registry `v0.1.3` の公開 commit）、Registry は `v0.1.3`。Skill の tag `agent-skills-v0.1.1` は Registry の tag と別に扱う。

## 参照する資料と導入先

| 情報 | 参照する資料 | Skill の扱い |
| --- | --- | --- |
| 用途、使わない場面、代替 | `docs/web/components/`、`docs/web/patterns/`、`docs/web/pages/` | よくある判断だけを参照に要約。詳細は選択した項目の資料を読む。 |
| 検索、層、文書、ファイル、依存 | `registry/metadata/catalog.json` と固定 `registry/releases/v0.1.3/catalog.json` | inventory を手動で複製しない。`auxiliary` は直接の候補から外す。 |
| 配布 bytes と固定 URL | `registry/releases/v0.1.3/` と `registry/releases/manifest.json` | SHA-256 を確認。`/r/v0.1.3/{name}.json` を使う。 |
| CLI の版 | `registry/releases/manifest.json` の `cli: "4.23.1"` | 公開版の検証値として維持する。現行 CLI の試験結果を別記する。 |

固定ソースのリンクは `https://github.com/ISSEI51/flow-design/blob/bdb3cdbd0049eb18463ef3a3ea85ffc29494975a/<path>`、機械取得が必要な場合は同 SHA の `raw.githubusercontent.com`。配信 URL は `https://issei51.github.io/flow-design/r/v0.1.3/`。最新版 alias は固定版の証拠にしない。既存製品では導入済みの Flow Design と `components.json` を先に確認し、Registry のコードが置く `src/flow-design/` と製品の既存ファイルの差分を確かめる。

導入の例（React、TypeScript、Tailwind CSS v4 と有効な shadcn `components.json` がある製品）：

```sh
npx shadcn@4.23.1 add https://issei51.github.io/flow-design/r/v0.1.3/button.json --dry-run
npx shadcn@4.23.1 add https://issei51.github.io/flow-design/r/v0.1.3/button.json --dry-run --diff
# 差分と追加依存を承認した後だけ、依頼された導入を実行する
npx shadcn@4.23.1 add https://issei51.github.io/flow-design/r/v0.1.3/button.json
```

既存 `components.json` に `@flow-design` を設定する場合は、`registries` の `"@flow-design": "https://issei51.github.io/flow-design/r/v0.1.3/{name}.json"` を追加する。既存の同名 namespace を上書きする前に用途を確認する。設定後は `@flow-design/button` を指定できる。導入時に `--overwrite` を付けない。更新では既存の製品側の修正、変更履歴、ブランド変数、各ファイルの diff を確認し、必要な差分だけ適用する。Foundation CSS は製品の global CSS に自動 import されない。

別の版の Flow Design を導入済みの製品では、固定版の項目を追加すると二つの版が混在し得る。Skill 0.1.1 は、dry run が既存ファイルを `overwrite` と表示した場合に追加を止め、更新するかを利用者に尋ねる。shadcn `4.23.1` では、dry run の後の `add` で上書きの確認に「いいえ」と答えると、新しいファイルだけが追加されて exit 0 になり、版が混在する（2026-12-24、公開済みの `v0.1.1` と `v0.1.2` で確認）。dry run が差を表示するのは、追加する項目に、版の間で変わったファイルが含まれる場合だけである。

## この担当の公開 URL 実測

2026-12-08 JST、基点 `48d9cdaaa0dd567de38aa4855a76e673c882f67d` の専用 worktree から確認。公開 URL の `button.json` は HTTP 200、`content-type: application/json; charset=utf-8`。受信ファイルの SHA-256 は `30d8fab9f997292edf4888ab32073242c3fbd41775e91f4b5b38d58e435876c0` で、固定 manifest の `button.json` と一致した。受信ヘッダーと JSON の原票は、Git の外のローカル一時ファイル `registry-http-headers.txt` と `registry-button.json`。

分離した一時的な Vite 構成（Git の外のローカル一時ディレクトリ）で `npx --yes shadcn@4.24.1 --version` は `4.24.1`、固定 URL の `add --dry-run --yes` は exit 0 で 5 ファイルと 5 npm 依存を表示した。同じ URL の `add --yes` は exit 0 で `src/flow-design/components/ui/button.tsx` を含む 5 ファイルを作成した。固定 namespace `@flow-design/button` の `add --dry-run --diff --yes` も exit 0 で 5 ファイルすべて `No changes`。原票は Git の外のローカル一時ファイル `cli-{dry-run,add,diff}.log`。これは現行 CLI `4.24.1` の Button の実測であり、全項目・既存製品での互換性の証明を兼ねない。

別の一時構成（Git の外のローカル一時ディレクトリ）では、manifest の CLI `4.23.1` の `--version`、固定 namespace `@flow-design/button` の `add --dry-run --yes` と `add --yes` がすべて exit 0。dry-run は 5 ファイルと 5 npm 依存を表示し、実導入では同じ 5 ファイルを作成した。原票は Git の外のローカル一時ファイル `cli-4231-{version,dry-run,add}.log`。`4.24.1` の直接 URL と `4.23.1` の固定 namespace は別々に確認した。

この担当は public Button 以外の全項目導入、各クライアントの Skill 認識、7 課題×2 クライアント、公開後のサイト全 route、正式全件検品を実行していない。これらをこの実測から成功とは判定しない。公開 Registry の archive、manifest、tag、Release は変更していない。
