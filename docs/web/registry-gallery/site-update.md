# 公開済み Registry を変更しない公式サイト単独更新

`pages-manual.yml` は Registry の版を公開する経路で、`main`、選択した版の tag、GitHub Release の対象 commit が同じ場合だけ使う。公開後に公式サイトだけを変更した commit では、この条件を変更せず、独立した `pages-site-update.yml` を使用する。Registry の固定版、tarball、latest の選択、利用側テーマ、tag、Release は変更しない。

対象の版は `registry/releases/manifest.json` の `latest` で決まる。gate が受け付けるのは v0.1.0、v0.1.1、v0.1.2、v0.1.3、v0.1.4、v0.1.5、v0.2.0、v0.2.1、v0.2.2、v0.2.3、v0.2.4、v0.2.5 だけである。v0.2.5 の公開の後の `latest` は v0.2.5 である。

## PR と実行手順

1. サイト変更を PR にまとめる。`registry/` と `package-lock.json` は `latest` の版の tag から変更しない。Registry の新しい版や latest の変更が必要な場合、この経路を使用しない。
2. PR で `Quality` の `plan`、`static`、`site-browser` を確認する。`main` の ruleset は、この 3 件に加えて `registry-install` も必須の check にしている（2026-12-14 時点）。site-only 配信の gate が照合するのは `plan`、`static`、`site-browser` の 3 件である。`static` は固定 lock による依存導入、型、Registry、サイト生成物の検査を含む。`site-browser` は Chromium のサイト検品を含む。既存の正式全件検品とその失敗への対応は[共通の検品規約](../pages/reference-contract.md#全件の検品)に従う。
3. 調整担当が PR を `main` に取り込んだ後、同じ `main` SHA の最新 push `Quality` run と最新 attempt で `plan`、`static`、`site-browser` が成功したことを確認する。失敗を合格まで再実行せず、原因を調査する。
4. `Update Pages website (manual, released Registry unchanged)` を `main` ref と `approved_sha=<その main SHA>` で手動起動する。dispatch 時点と build 時点に `main` が移動した場合、gate は失敗する。
5. build job は次を照合する。
   - v0.1.0 の tag の peeled commit が公開時の `48d9cdaaa0dd567de38aa4855a76e673c882f67d`、公開済み GitHub Release の ID が `473146679` であること。`registry/releases/v0.1.0` と manifest の v0.1.0 の記録がその commit と同じであること。
   - `latest` が v0.1.2 以後の場合は、v0.1.1 についても同じ照合をすること。commit は `71450a721da79e70b43154c321a6428b0f9d9eb3`、GitHub Release の ID は `481067558` である。
   - `latest` が v0.1.3 以後の場合は、v0.1.2 についても同じ照合をすること。commit は `825ce4427ea4ca5b928672f6bac0c7926ec516eb`、GitHub Release の ID は `493772690` である。
   - `latest` が v0.1.4 以後の場合は、v0.1.3 についても同じ照合をすること。commit は `bdb3cdbd0049eb18463ef3a3ea85ffc29494975a`、GitHub Release の ID は `495598602` である。
   - `latest` が v0.1.5 以後の場合は、v0.1.4 についても同じ照合をすること。commit は `e2f1ac2a8444e05842c8246bd1fed2e4ad3757f3`、GitHub Release の ID は `496863675` である。
   - `latest` が v0.2.0 以後の場合は、v0.1.5 についても同じ照合をすること。commit は `d4b2204baf16601c15bd75fda65285a0206ec140`、GitHub Release の ID は `497349740` である。
   - `latest` が v0.2.1 以後の場合は、v0.2.0 についても同じ照合をすること。commit は `388323b954509d230d79d00c21ff98424a1aade8`、GitHub Release の ID は `497651489` である。
   - `latest` が v0.2.2 以後の場合は、v0.2.1 についても同じ照合をすること。commit は `e869385301ab3a981854129a12750012508796ea`、GitHub Release の ID は `499008217` である。
   - `latest` が v0.2.3 以後の場合は、v0.2.2 についても同じ照合をすること。commit は `a00016e7ad8b8203fe9c4e08926bf2d0dc673e2b`、GitHub Release の ID は `499376380` である。
   - `latest` が v0.2.4 以後の場合は、v0.2.3 についても同じ照合をすること。commit は `f588d5799dc94bd5ada2548277c581f35a59d764`、GitHub Release の ID は `500134355` である。
   - `latest` が v0.2.5 の場合は、v0.2.4 についても同じ照合をすること。commit は `d2713604f67127946b650a4b70f4839995e3806e`、GitHub Release の ID は `502255233` である。
   - `latest` の版の tag と公開済み GitHub Release（draft、prerelease ではない）があり、tag の peeled commit が手元の tag と同じであること。`registry/`、lockfile、manifest がその tag の commit と byte 単位で同じであること。
   - 配布物を隔離した出力先に一度生成し、build 前に検査すること。対象は固定版ごとの JSON の SHA-256、tarball の SHA-256/SRI、latest の JSON と `latest` の固定版の一致、互換インストール URL、および公開中の HTTPS の固定版、latest、tarball、catalog、changelog との byte 単位の一致である。v0.2.5 が `latest` の時点では 1409 JSON、12 tarball、latest 120 件を照合する。サイト build 後には、upload 対象の `site/dist` で同じ検査を繰り返す。
6. `github-pages` Environment の main 制限と reviewer 設定を確認する。deploy job は開始直後に公開リポジトリの `refs/heads/main` を読み直し、dispatch SHA と一致しなければ停止する。その後、build job が upload した artifact のみを deploy する。build job の権限は `contents: read` と `actions: read`、deploy job の権限は `pages: write` と `id-token: write`。両 workflow は同じ concurrency group を使う。照合後から deploy API 実行までの間に main が進む競合は、この検査では防げない。
7. 公開後に公開ホストで `node scripts/quality/check-release-http.mjs published` を実行し、固定版、latest、tarball の実 HTTP 応答を検査する。HTTP 408、502、503、504 と接続の切断だけは、同じファイルを最大 3 回まで要求し直し（2、5、15 秒後）、ログに記録する。要求し直した応答にも同じ検査を行う。要求し直すファイルが 3 個を超えた場合と、ほかの失敗では、すぐに不合格にする。サイトの変更箇所も実 URL で確認し、run ID、attempt、SHA、Pages deployment URL と検査結果を記録する。

この workflow は tag、Release、Registry、Pages の設定を書き換えない。2026-12-14 の read-only GitHub API では、`github-pages` Environment の保護規則は `main` の branch policy 1 件だけで、required reviewer はなかった。独立承認を必須にする場合は、調整担当が Environment 設定を別途変更する必要がある。
