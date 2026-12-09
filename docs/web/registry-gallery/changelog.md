# Changelog

Flow Design の公式サイトおよび Registry 配信の公開履歴を示すページ。2026-12-09 時点で公開 HTTPS、固定 Registry、latest、GitHub Release に配信済みの版は v0.1.0 である。main のリリースマニフェストに記録された v0.1.1 は、配信と正式な承認が完了するまで公開版として案内しない。

## 情報源

Registry 担当の `registry/releases/manifest.json` はリリース内容の正本とする。公開済みかどうかは、正式な tag と GitHub Release、および公開 HTTPS の固定版と latest を照合して判定する。配信成果物 `/flow-design/r/changelog.json` は承認済みの公開版だけを取り出し、サイトはこの成果物からバージョン、公開日、追加機能、改善、不具合修正、影響する Registry アイテム、互換性のない変更、移行方法、安全性の修正を日英で表示する。[GitHub Releases](https://github.com/ISSEI51/flow-design/releases) の本文は対応する公開版のマニフェストから生成する。未公開の候補を正式なリリースとして表示しない。

## 現在の状態

Components v0.1、Patterns v0.1、Pages v0.1 の既存の確定記録は、それぞれの [Components Integration Review](../components/integration-review.md)、[Patterns Integration Review](../patterns/integration-review.md)、[Pages Integration Review](../pages/integration-review.md) にある。これは Registry & Gallery の正式リリース履歴とは区別する。
