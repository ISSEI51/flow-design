# v0.1.0 公開後の公式サイト単独更新

初回公開用の `pages-manual.yml` は、`main`、v0.1.0 tag、GitHub Release の対象 commit が同じ場合だけ使う。公開後に公式サイトだけを変更した commit では、この条件を変更せず、独立した `pages-site-update.yml` を使用する。Registry の固定版、tarball、latest の選択、利用側テーマ、tag、Release は変更しない。

## PR と実行手順

1. サイト変更を PR にまとめる。`registry/` と `package-lock.json` は v0.1.0 tag から変更しない。Registry の新しい版や latest の変更が必要な場合、この経路を使用しない。
2. PR で `Quality` の `plan`、`static`、`site-browser` を確認する。`static` は固定 lock による依存導入、型、Registry、サイト生成物の検査を含む。`site-browser` は Chromium のサイト検品を含む。既存の正式全件検品とその失敗への対応は[共通の検品規約](../pages/reference-contract.md#全件の検品)に従う。
3. 調整担当が PR を `main` に取り込んだ後、同じ `main` SHA の最新 push `Quality` run と最新 attempt で `plan`、`static`、`site-browser` が成功したことを確認する。失敗を合格まで再実行せず、原因を調査する。
4. `main` に追加された `Update Pages website (manual, v0.1.0 unchanged)` を `main` ref と `approved_sha=<その main SHA>` で手動起動する。dispatch 時点と build 時点に `main` が移動した場合、gate は失敗する。
5. build job は v0.1.0 tag の peeled commit を公開時の SHA `48d9cdaaa0dd567de38aa4855a76e673c882f67d`、公開済み GitHub Release の ID を `473146679` と照合する。`registry/` と lockfile が tag の commit と同じであること、manifest が byte 単位で同じで `latest=v0.1.0` のみであることを確認する。さらに、配布物を一度隔離した出力先に生成し、113 JSON の SHA-256、1 tarball の SHA-256/SRI、latest JSON と固定版の一致、互換インストール URL を build 前に検査する。サイト build 後には、upload 対象の `site/dist` で同じ Registry 検査とサイト生成物の検査を行う。
6. `github-pages` Environment の main 制限と reviewer 設定を確認する。deploy job は開始直後に公開リポジトリの `refs/heads/main` を読み直し、dispatch SHA と一致しなければ停止する。その後、build job が upload した artifact のみを deploy する。build job の権限は `contents: read` と `actions: read`、deploy job の権限は `pages: write` と `id-token: write`。両 workflow は同じ concurrency group を使う。照合後から deploy API 実行までの間に main が進む競合は、この検査では防げない。
7. 公開後に公開ホストで `node scripts/quality/check-release-http.mjs published` を実行し、固定版、latest、tarball の実 HTTP 応答を検査する。サイトの変更箇所も実 URL で確認し、run ID、attempt、SHA、Pages deployment URL と検査結果を記録する。

この workflow は tag、Release、Registry、Pages の設定を書き換えない。2026-12-08 の read-only GitHub API では、`github-pages` Environment に `main` の branch policy が 1 件あり、required reviewer はなかった。独立承認を必須にする場合は、調整担当が Environment 設定を別途変更する必要がある。この PR は設定を変更しない。実 HTTP 応答は公開後に確認する。
