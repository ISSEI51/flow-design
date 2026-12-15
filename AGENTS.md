# エージェントの作業前確認

このリポジトリで実装・検品・レビューを担当する全 Bot は、作業前に [共通の検品規約](docs/web/pages/reference-contract.md#全件の検品)を読む。特に「検品失敗への対応」を適用する。検品の具体的な実行条件と判定条件も同じ節に記載している。

作業対象の仕様と関連資料は [README](README.md) から確認する。

操作の入口はリポジトリの直下の `justfile` にまとめている（`just` で一覧。`just test`、`just ci`、`just wt <name>` など）。`just ci` は GitHub Actions の Quality（`.github/workflows/quality.yml`）の job を手元で並列に実行し、結果を JSON の行で出力する（`scripts/verify/local-ci.mjs`）。
