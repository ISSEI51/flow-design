# Changelog

Flow Design の公式サイトおよび Registry 配信の公開履歴を示すページ。現行のリリースマニフェストには、2026-12-08 公開の v0.1.0、2026-12-14 公開の v0.1.1、2026-12-23 公開の v0.1.2、2026-12-24 公開の v0.1.3、2026-12-25 公開の v0.1.4、2026-12-25 公開の v0.1.5、2026-12-25 公開の v0.2.0、2026-12-27 公開の v0.2.1、2026-12-27 公開の v0.2.2、2026-12-27 公開の v0.2.3、2026-12-29 公開の v0.2.4 が正式リリースとして、公開日とともに記録されている。その後の版は、公開のための commit でこのマニフェストに正式リリースとして加わる。

## 情報源

Registry 担当の `registry/releases/manifest.json` にリリース情報を記録し、サイトと GitHub Releases の内容はこのファイルから作る。配信成果物 `/flow-design/r/changelog.json` は `status=released` のリリースだけを取り出し、サイトは同じリリース情報（`site:verify` がこの成果物との一致を確かめる）からバージョン、公開日、追加機能、改善、不具合修正、影響する Registry アイテム、互換性のない変更、移行方法、安全性の修正を日英で表示する。[GitHub Releases](https://github.com/ISSEI51/flow-design/releases) の本文は同じマニフェストから生成する。未公開の候補を正式なリリースとして表示しない。

## 現在の状態

Components v0.1、Patterns v0.1、Pages v0.1 の既存の確定記録は、それぞれの [Components Integration Review](../components/integration-review.md)、[Patterns Integration Review](../patterns/integration-review.md)、[Pages Integration Review](../pages/integration-review.md) にある。これは Registry & Gallery の正式リリース履歴とは区別する。
