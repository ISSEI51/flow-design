# Linux 全件検品の失敗記録と v0.1.0 公開判断

[公開判断の基準](../web/registry-gallery/quality-release.md#publication-decision-for-verification-findings)を適用する。この文書は失敗の一件ごとの記録方法を定める。現行の台帳、Linuxブラウザのlane、raw artifact、`preview-full-review` と `preview-full` の判定契約は[CI検品の運用](ci-verification.md)に記す。v0.1.0 Pages gate は同一SHA・最新attemptの `plan`、`static`、`site-browser`、`registry-install` の成功を別に判定し、全件laneの終了を待たない。

## 順序と原票

1. 固定候補の正式Linux Qualityで必要なjobと`LANES`（`scripts/quality/parallel-selection.mjs`）の排他的な全ブラウザlaneを起動する。失敗を予期しても省略しない。公開と並行でき、v0.1.0 Pages gateは終了を待たない。run ID、attempt、checkout SHA/tree、runner、Node/Playwright/ブラウザ、各job・laneのexit、`selection.json`、`selection.txt`、Playwright `report.json`、`raw-verdict.json`、最終 `verdict.json`、ログ、利用可能なtrace・screenshot、GitHub artifact ID/digestと実ZIPを、得られた時点で保全する。生のfailをpassに書き換えず、後の合格でも消さない。
2. 失敗した各test・job・laneを原ログと照合し、期待値、実際値、停止した操作、まだ到達していない保証を分ける。限定対照や製品の実操作で原因と影響を調べる。別OSや再実行の合格だけでCI固有・解消済みと断定しない。
3. 結果を得た一件ごとに、重大な製品・安全性・セキュリティ・データ整合・アクセシビリティ・権利の問題か、測定できたCI/試験条件か、軽微な問題か、未確定かを記録する。重大な問題は修正または安全に除外し、除外できなければ公開を保留する。未確定の保証を合格として扱わず、利用者向け既知事項に記す。v0.1.0初回公開では全件合格や全失敗の例外承認を必須としない。公開後に得た原票も同じ手順で記録する。
4. 製品・試験・配布物を変更した場合は通常PR、独立レビュー、必要な限定対照、新しい固定候補の正式Linux原票を用意する。期待値の緩和、期限延長、skip、retry追加で合格を作らない。公開日だけの差分は別に[日付限定条件](../web/registry-gallery/quality-release.md#publication-decision-for-verification-findings)を証明する。

## 各失敗の記録

各test・job・laneに一つの記録を作り、次を含める。

- 候補SHA/treeと成果物digest、run ID/attempt、job・lane・OS・runner・browser・project、正確なtest名またはjob名、元のstatus・exit・期限・retry。
- 期待値と実際値、失敗位置、通過済みと未到達の操作・保証、ログ・trace・screenshotの保存パスとhash。ない証拠は「なし」と書く。
- 確認した原因と推定を区別した製品影響、対象利用者・環境、重大度、実施した対照と未実施の理由。分類に足りない場合は未確定とする。
- 修正、公開範囲からの除外、既知事項としての開示、次のIssue/PRと担当、独立レビューと調整担当の判断。公開向けの文章は実証した事実だけを述べる。

公開判断では、固定候補の短い型検査、公式サイトのproduction buildと成果物、主要操作、clean Vite/Next導入とbuild、権利・ライセンス・source/archive、Releaseと実Pages応答も別途確認する。これらの結果も一件ごとの失敗評価から推定しない。詳細は[公開手順](../web/registry-gallery/release-preparation.md)。

## v0.1.1 公開での扱い

2026-12-11 の所有者判断により、v0.1.1 の Pages gate は v0.1.0 と同じ条件（承認SHAの最新 `main` push の Quality run の最新attemptで、`plan`、`static`、`site-browser`、`registry-install` が成功していること）を使用し、`preview-full-run1`、`preview-full-review`、`preview-full` の結果を要求しない。正式 Linux 全件検品は承認SHAで起動し、上の手順で原票を保全する。生の失敗は成功に書き換えず、承認済みとしても扱わない。失敗ごとの記録は、既知事項として v0.1.1 GitHub Release の補足に開示する。Pages の deploy より前に、最終の全件検品で、製品・安全・セキュリティ・データ完全性・アクセシビリティ・権利に関する重大な不具合、または原因が不明な失敗が示された場合は、まだ行っていない公開の手順を行わず、所有者が判断する。Pages の deploy の後に示された場合は、Release の補足に追記し、対応を所有者が判断する。[手順](../web/registry-gallery/release-preparation.md#v011-publication-condition)を参照する。

## v0.1.2 公開での扱い

2026-12-21 の所有者判断により、v0.1.2 の Pages gate は v0.1.1 と同じ条件を使用する。正式 Linux 全件検品は承認SHAで起動し、原票の保全、失敗の記録、公開の手順を止める条件は、上の v0.1.1 と同じに扱う。失敗ごとの記録は、既知事項として v0.1.2 GitHub Release の補足に開示する。[手順](../web/registry-gallery/release-preparation.md#v012-publication-condition)を参照する。

## v0.1.3 公開での扱い

v0.1.3 の Pages gate は v0.1.2 と同じ条件を使用する。正式 Linux 全件検品は承認SHAで起動し、原票の保全、失敗の記録、公開の手順を止める条件は、上の v0.1.1 と同じに扱う。失敗ごとの記録は、既知事項として v0.1.3 GitHub Release の補足に開示する。[手順](../web/registry-gallery/release-preparation.md#v013-publication-condition)を参照する。

## v0.1.4 公開での扱い

v0.1.4 の Pages gate は v0.1.3 と同じ条件を使用する。正式 Linux 全件検品は承認SHAで起動し、原票の保全、失敗の記録、公開の手順を止める条件は、上の v0.1.1 と同じに扱う。失敗ごとの記録は、既知事項として v0.1.4 GitHub Release の補足に開示する。[手順](../web/registry-gallery/release-preparation.md#v014-publication-condition)を参照する。

## v0.1.5 公開での扱い

v0.1.5 の Pages gate は v0.1.4 と同じ条件を使用する。正式 Linux 全件検品は承認SHAで起動し、原票の保全、失敗の記録、公開の手順を止める条件は、上の v0.1.1 と同じに扱う。失敗ごとの記録は、既知事項として v0.1.5 GitHub Release の補足に開示する。[手順](../web/registry-gallery/release-preparation.md#v015-publication-condition)を参照する。

## v0.2.0 公開での扱い

v0.2.0 の Pages gate は v0.1.5 と同じ条件を使用する。正式 Linux 全件検品は承認SHAで起動し、原票の保全、失敗の記録、公開の手順を止める条件は、上の v0.1.1 と同じに扱う。失敗ごとの記録は、既知事項として v0.2.0 GitHub Release の補足に開示する。[手順](../web/registry-gallery/release-preparation.md#v020-publication-condition)を参照する。

## v0.2.1 公開での扱い

v0.2.1 の Pages gate は v0.2.0 と同じ条件を使用する。正式 Linux 全件検品は承認SHAで起動し、原票の保全、失敗の記録、公開の手順を止める条件は、上の v0.1.1 と同じに扱う。失敗ごとの記録は、既知事項として v0.2.1 GitHub Release の補足に開示する。[手順](../web/registry-gallery/release-preparation.md#v021-publication-condition)を参照する。

## v0.2.2 公開での扱い

v0.2.2 の Pages gate は v0.2.1 と同じ条件を使用する。正式 Linux 全件検品は承認SHAで起動し、原票の保全、失敗の記録、公開の手順を止める条件は、上の v0.1.1 と同じに扱う。失敗ごとの記録は、既知事項として v0.2.2 GitHub Release の補足に開示する。[手順](../web/registry-gallery/release-preparation.md#v022-publication-condition)を参照する。

## v0.2.3 公開での扱い

v0.2.3 の Pages gate は v0.2.2 と同じ条件を使用する。正式 Linux 全件検品は承認SHAで起動し、原票の保全、失敗の記録、公開の手順を止める条件は、上の v0.1.1 と同じに扱う。失敗ごとの記録は、既知事項として v0.2.3 GitHub Release の補足に開示する。[手順](../web/registry-gallery/release-preparation.md#v023-publication-condition)を参照する。

## v0.2.4 公開での扱い

v0.2.4 の Pages gate は v0.2.3 と同じ条件を使用する。正式 Linux 全件検品は承認SHAで起動し、原票の保全、失敗の記録、公開の手順を止める条件は、上の v0.1.1 と同じに扱う。失敗ごとの記録は、既知事項として v0.2.4 GitHub Release の補足に開示する。[手順](../web/registry-gallery/release-preparation.md#v024-publication-condition)を参照する。

## v0.2.5 公開での扱い

v0.2.5 の Pages gate は v0.2.4 と同じ条件を使用する。正式 Linux 全件検品は承認SHAで起動し、原票の保全、失敗の記録、公開の手順を止める条件は、上の v0.1.1 と同じに扱う。失敗ごとの記録は、既知事項として v0.2.5 GitHub Release の補足に開示する。[手順](../web/registry-gallery/release-preparation.md#v025-publication-condition)を参照する。
