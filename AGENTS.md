# エージェントの作業前確認

このリポジトリで実装・検品・レビューを担当する全 Bot は、作業前に [共通の検品規約](docs/web/pages/reference-contract.md#全件の検品)を読む。特に「検品失敗への対応」を適用する。検品の具体的な実行条件と判定条件も同じ節に記載している。

作業対象の仕様と関連資料は [README](README.md) から確認する。

操作の入口はリポジトリの直下の `justfile` にまとめている（`just` で一覧。`just test`、`just ci`、`just wt <name>` など）。`just ci` は GitHub Actions の Quality（`.github/workflows/quality.yml`）の job を手元で並列に実行し、結果を JSON の行で出力する（`scripts/verify/local-ci.mjs`）。plan が選ぶ preview（全件の検品 `scripts/verify/full-pair.sh`。共有のロックを 2 回の全件の間持つ）は `just ci --with-preview` の場合だけ実行し、付けない場合は preview を not-run と記録して、全体は incomplete（終了コード 3）になる。Node.js が `.node-version` と違う場合、`node_modules` が `package-lock.json` と違う場合、`quality.yml` に手元で再現できない書き方がある場合、`quality.yml` の job、選択の条件、plan の outputs、手元の別の処理が代わる 9 つの job（plan、preview の 7 つ、quality-summary）の行、手順を実行する 5 つの job の `needs:`、`runs-on:`、`timeout-minutes:`、`permissions:` の行が `local-ci.mjs` の対応と違う場合、手元が飛ばす action（checkout、setup-node、upload-artifact）の `with:` と手順の key に CI の結果を変えうる値がある場合は、何も実行せずに終了コード 2 で終わる（これらの job を変えたら、手元の plan、`full-pair.sh`、summary が同じ内容を実行することを確かめてから `REPLACED_JOBS_DIGEST` を、終了コード 2 の行が示す値に更新する。Dependabot がこれらの job の `uses:` の行を変える PR も、値を更新するまで static の job が失敗する。手元はこれらの action を使わないため、変わった行が `uses:` の行だけであることを確かめて、同じ branch で更新する。5 つの job の行を変えた場合も、CI がその job を同じく実行することを確かめてから `STEP_JOBS_SETUP_DIGEST` を更新する）。最上位の `permissions:` などの値は比べない。
