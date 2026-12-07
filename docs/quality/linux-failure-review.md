# Linux 全件検品の失敗評価

この手順は Quality の正式な Linux 7 段階を実施した後、個別の失敗を評価する場合だけに適用する。生の `preview-full-run1` job、終了コード、`out/verdict.json` と全ログは失敗のまま保存する。生の合格は追加承認なしで `raw-pass` となる。

## GitHub の設定と通常の手順

リポジトリ管理者は `linux-full-failure-review` Environment にUserのrequired reviewerとprevent self-reviewを設定し、管理者による保護規則のbypassを無効にする。登録Userにはリポジトリのread以上の権限が必要で、write/admin権限は要求しない。`preview-full` はGitHub APIから設定、承認履歴、承認Userの権限とIDを読み、登録User本人との一致を確かめる。Teamだけをrequired reviewerに登録した場合は、Team所属をこの候補が独立に検証しないため拒否する。設定、権限API、承認のいずれかが欠ければ失敗する。ブランチ保護、ruleset、PRの通常の独立レビュー、required checkの名前と他の必須jobは維持する。Environmentの承認は`preview-full`の追加条件であり、通常のPRレビューの代わりにはならない。

1. 対象 PR または main の Quality run/attempt と checkout SHA/tree を固定する。PRでは run・job・artifact metadata の `head_sha` はPR headで、`GITHUB_SHA`と検品記録のHEADはmerge commitである。runに結び付いたPRのhead/base、現在のPR、merge commitの親とtreeがすべて一致しなければ拒否する。PRのhead/base更新後に古いcheckoutを現在のPRとして採用しない。main pushでは両SHAが一致する。attempt別jobs APIから `preview-full-run1` と `preview-full-review` のGitHub job ID、同runとrun metadataの `head_sha`、終了状態を確認する。runのartifact一覧から `preview-full-<run_id>-<attempt>-run1` の一意なGitHub artifact IDと `sha256:` digestを確認し、取得したZIPのSHA-256がdigestと一致することを確かめて展開する。
2. `node scripts/quality/preview-failure-review.mjs <展開したartifact>` で失敗テストのID・段階・名前を列挙する。`summary.jsonl` の失敗件数と個別のログが一致しない場合、評価しない。
3. 各失敗のログ、trace、限定再現、製品動作を調査する。CI環境固有なら測定した原因と製品影響、テスト定義固有なら正常な製品動作の独立証拠、軽微な製品問題なら影響と既知Issueを用意する。いずれにも分類できない場合と重大な製品・安全・アクセシビリティ問題は修正または公開保留とする。
4. 設定済みEnvironmentの独立reviewerが、下記JSONを承認コメントとして投稿する。PRではreviewerをPR作成者と別の人にする。各 `failures` 要素は生成された全IDに一対一で対応させる。artifact ID/digestと両job IDも当該attemptで取得した値を記録する。別のcommitやattempt、失敗の追加・消失には新しいQuality実行と評価が必要になる。
5. `preview-full` のartifactに `raw-pass` または `evaluated-failures` と生の理由を確認する。公開gateは同じmain Quality run/attemptの判定artifactの一意なGitHub IDとdigestを取得し、ZIPの実バイトのSHA-256との一致を確かめる。macOS正式2連続成功、Linux static/site-browser/registry-install、権利確認は別途必須である。

```json
{
  "schema": 1,
  "repository": "ISSEI51/flow-design",
  "workflow": "ISSEI51/flow-design/.github/workflows/quality.yml@refs/pull/37/merge",
  "runId": 123456789,
  "attempt": 1,
  "sha": "<40-character checkout commit SHA>",
  "tree": "<40-character checkout tree SHA>",
  "rawArtifactId": 1234567890,
  "rawArtifactDigest": "sha256:<64-character ZIP SHA-256>",
  "rawJobId": 1234567891,
  "reviewJobId": 1234567892,
  "failures": [
    {
      "id": "<64-character ID from the inventory command>",
      "classification": "test-definition",
      "cause": "Measured cause and why the assertion does not reflect required behavior",
      "impact": "Measured product behavior and the scope of affected users",
      "evidence": "https://github.com/ISSEI51/flow-design/issues/123",
      "productProof": "https://github.com/ISSEI51/flow-design/pull/123",
      "knownIssue": null
    }
  ]
}
```

`classification` は `ci-environment`、`test-definition`、`minor-product` のいずれかだけとする。`test-definition` の `productProof` は失敗原因の `evidence` と別の、正常な製品動作を示す同リポジトリの資料URLとする。他の分類では `productProof` を `null` とする。`minor-product` は `knownIssue` に同リポジトリのIssue URLを指定し、他の分類では `null` とする。JSONの形式とリンクの所在は機械的に照合し、原因・影響・証拠の内容そのものは独立reviewerが確認する。未調査の説明を記入して承認してはならない。

この候補は GitHub の Environment 設定を変更しない。2026-12-07時点で対象リポジトリのEnvironmentは0件であり、対象リポジトリでの保護設定と承認は未検証である。別リポジトリのREST GETでは `can_admins_bypass:false` を取得できた。管理者は通常の設定画面でEnvironmentを作成し、required reviewers、prevent self-review、管理者bypass禁止を設定した後、対象リポジトリのREST GETでこれらの値を確認する。`can_admins_bypass` が欠ける場合も失敗評価経路は成立しない。承認履歴はrun単位でattempt番号を返さないため、コメントのattempt、当該attemptのjob IDとartifact ID/digestを合わせて照合する。実GitHubでのこの接続は正式候補への取り込み後に確認が必要である。

日付だけを変更する将来の限定検証器との接続では、入力したrun番号ではなく GitHub の基点run/attemptと同じ判定artifactを取得し、`decision`、SHA/tree、生の結果と承認状態を検証する。基点が未評価、artifactが欠落、または静的・サイト・Registry・権利条件の最終SHAに対する検査が未完なら、日付だけの確証を公開許可として扱わない。この接続は本候補には含めない。

GitHub の仕様: [Environment の作成と保護設定](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)、[workflow run の承認履歴API](https://docs.github.com/en/rest/actions/workflow-runs#get-the-review-history-for-a-workflow-run)、[artifact の取得API](https://docs.github.com/en/rest/actions/artifacts#download-an-artifact)。
