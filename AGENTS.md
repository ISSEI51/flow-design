# エージェントの作業前確認

このリポジトリで実装・検品・レビューを担当する全 Bot は、作業前に [共通の検品規約](docs/web/pages/reference-contract.md#全件の検品)を読む。特に「検品失敗への対応」を適用する。検品の具体的な実行条件と判定条件も同じ節に記載している。

作業対象の仕様と関連資料は [README](README.md) から確認する。

操作の入口はリポジトリの直下の `justfile` にまとめている（`just` で一覧。`just test`、`just ci`、`just wt <name>` など）。`just ci` は GitHub Actions の Quality（`.github/workflows/quality.yml`）の job を手元で並列に実行し、結果を JSON の行で出力する（`scripts/verify/local-ci.mjs`）。plan が選ぶ preview（全件の検品 `scripts/verify/full-pair.sh`。共有のロックを 2 回の全件の間持つ）は `just ci --with-preview` の場合だけ実行し、付けない場合は preview を not-run と記録して、全体は incomplete（終了コード 3）になる。Node.js が `.node-version` と違う場合、`node_modules` が `package-lock.json` と違う場合、`quality.yml` に手元で再現できない書き方がある場合、`quality.yml` の job、選択の条件、plan の outputs、preview の job の行が `local-ci.mjs` の対応と違う場合は、何も実行せずに終了コード 2 で終わる（preview の job を変えたら、`full-pair.sh` が同じ内容を実行することを確かめてから `PREVIEW_JOBS_DIGEST` を更新する）。
