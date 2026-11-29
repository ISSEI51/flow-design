# Administration（Member Management、Role Management）

組織のメンバー、招待、ロールを管理する 2 種類の Reference Pages。共通の基盤の契約は [reference-contract.md](reference-contract.md)、Pages の全体は [overview.md](overview.md) にある。

- 状態：実装済み（2026-11-29。担当 07、ブランチ `feat/pages-administration`。Integration Review（08）の前）
- Page：[Member Management](member-management.md)（`admin.members`）、[Role Management](role-management.md)（`admin.roles`）
- 検品：`preview/tests/pages-administration-*.spec.ts`（`npm run test:pages` に含まれる）

## ファイル

| 種類 | ファイル |
| --- | --- |
| Registry の Page | `registry/pages/administration/member-management.tsx`、`role-management.tsx` |
| Registry の共通の部品 | `registry/pages/administration/administration-parts.tsx`（`PermissionMatrix`、`PermissionChanges`、`ReauthenticateDialog`、`useAdminOperations`、`OperationStatus`、型 `AdminResult`、`PermissionCatalog`、`PermissionGrantSource`）。2 つの Page をコピーする場合は、このファイルも含める |
| 個別のプレビュー | `preview/src/reference/pages/administration/`：`previews.tsx`（2 つの個別のプレビュー）、`admin-screens.tsx`（route の接続）、`admin-connect.tsx`（模擬の API との対応、要求の ID、接続の状態）、`checks-page.tsx`（検品用の画面）、`catalog.ts` |
| SSR の検品 | `preview/src/ssr/pages-administration-fixture.tsx`、`pages-administration-client.tsx`、`preview/tests/pages-administration-ssr.spec.ts` |
| 検品 | `pages-administration-members.spec.ts`、`pages-administration-roles.spec.ts`、`pages-administration-screenshots.spec.ts` |
| 図 | `scripts/diagrams/gen_pages_administration.py` → `docs/diagrams/pages-administration-{invitation,role-impact,role-editing}`（.drawio、ライト、ダーク） |

## Registry とプレビューの責務

| | Registry の Page | プレビュー（製品の側の役割） |
| --- | --- | --- |
| 持つもの | 画面の構成、条件の入力、選択、確認、フォームの状態、結果の表示、スコープの照合 | 模擬の API の呼び出し、要求の ID（冪等性）と照会、URL と記録への同期、ロールを付与できるかの規則、担当の記録と除外のときの扱い、招待の期限と模擬であることの文、接続の状態 |
| 使う hook と関数 | `useBrowseQuery`、`useBrowseData`、`useBulkSelection`、`useBulkAction`、`useFormState`、`useUnsavedChanges`、`useNavigationGuard`、`useScopeGuard`、`resolveContentAccess`、`decideAccess`、`presentAction`、`diffPermissions`、`checkEmailFormat` | `useAccess`（認可の知らせで取得し直す）、`useBrowseData`（ロールの一覧）、`useConnectivity`（疎通の確認は `system.probe`。確かめるまでは「確認していない」として変更を止める） |
| 含めないもの | 特定の製品の名前、ロールと権限の固定の定義、模擬のデータ、ルーター、`backend` | Registry の Page の複製 |

Page は、変更の結果を `AdminResult` で受け取る。結果が不明の場合は、製品が返す `check` で照会する（要求の ID を Page は知らない）。プレビューの `createOperationTracker` は、同じ内容の要求に、結果が確定するまで同じ `operationId` を使う（照会が `not-found` の後の送り直しを含む）。記録は、利用者と組織ごとに 1 つ持つ（枠の描画のたびに作り直さない）。

## データの契約と、画面の接続

| 事項 | 内容 |
| --- | --- |
| 模擬の API | `members.list`、`impact`、`invite`、`changeRole`、`bulkChangeRole`、`deactivate`、`reactivate`、`remove`、`revokeInvitation`、`resendInvitation`、`roles.list`、`impact`、`create`、`update`、`delete`、`auth.reauthenticate`、`operations.status`、`system.probe`、`system.status`、`access.get`。共通の基盤の API を変更していない |
| 業務イベントと通知 | 共通の基盤が、処理の成功の後に記録する（招待、取り消し、ロールの変更、利用の停止と再開、除外、ロールの作成、変更、削除）。ロールの変更とロールの権限の変更は、変更された本人にセキュリティの通知を作る |
| 認可の反映（接続点） | 変更の結果は、対象の利用者の次の要求（`access.get`、各 API の検証）から反映される。Data Management と Analytics の保護の表示は、同じ `useAccess` の取得で変わる（検品：ロールを閲覧者に変えた後、対象の利用者の権限に `customers.create` がない） |
| 通知からの移動 | メンバーの通知は `admin.members` の `open`（簡易の詳細を開く）、ロールは `admin.roles` の `roleId` |
| 2 つの Page の間 | メンバーの「できる操作を見る」→ `admin.roles`（`roleId`）。ロールの「メンバーを見る」→ `admin.members`（`roleIds`）。戻ると、検索語と位置を復元する（`router.records`、戻る・進むのときだけ） |
| ほかのグループへの移動 | 置いていない（Administration の画面から、ほかのグループの画面へ移る操作はない） |

## 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| 共通の部品のファイル | `administration-parts.tsx` を Registry の Page のグループに置いた | Matrix、再認証、結果不明の扱いを、2 つの Page で重ねて実装しないため。Patterns には追加していない（Permission States は、Matrix を Patterns の部品にしないと定めている） |
| 変更の結果の型 | `AdminResult`（`succeeded`、`rejected`、`unknown` と `check`）を Page の契約にした | Page が要求の ID と照会の API を知らずに、結果不明の照会を示せるようにするため。冪等性は製品の責務 |
| 結果が不明の間 | 確認の Dialog とロールの変更の結果が不明の間は、その画面の変更の操作をすべて止める。フォーム（招待、ロールの作成と編集）の結果が不明の間は、そのフォームの送信を止める（Create & Edit の `useFormState` の規則） | 対象ごとに止めると、同じ対象への別の操作（停止と除外）が先に処理される場合がある |
| 再確認中の表示 | 一覧、詳細、ロールの内容を隠し、画面は作り直さない（入力中の招待、ロールの編集、開いている確認を保つ）。開いている Dialog は閉じずに、対象の名前と影響を隠す | 認可の変更だけで、関係のない未保存の変更を失わないため（Patterns の確定した仕様）。確認の Dialog を閉じると、実行中の要求の結果を捨てる |
| 編集の基準の版 | 編集を始めた時点のロールの版と権限を基準にする。取得し直しで版が変わっても、送る版を変えない | ほかの管理者の変更を、確かめずに上書きしないため（独立レビューの指摘） |
| Matrix のセル | すべてのセルに権限の名前を示す | 「管理」の列の「契約を登録・変更・解約」のように、列の名前と実際の操作が一致しないため |
| 状態の Badge | 利用停止、招待中、期限切れだけを Badge にし、有効は文字で示す | 通常の状態に Badge を付けると、注意が必要な状態が目立たない |
| ロールの変更の確認 | Dialog で、ロールの選択と、増える操作・減る操作を同時に示す | 選択だけで即時に認可が変わると、誤った選択を取り消せない。確認の手順を 1 つにした |
| 一括の操作 | ロールの変更だけ | 指示書の「必要な例のみ」。除外と停止は、対象ごとの影響（担当の顧客、最後の所有者）を確かめる必要がある |
| 前提の権限 | 自動で付けず、不足を示して保存を止める | 利用者が選んでいない権限を、知らせずに増やさないため |
| 継承 | `sources` を任意で受け取り、表示する。Reference のプレビューには継承がない | 共通の基盤のモデルに継承がない（Orchestrator の判断。下の未対応の事項） |
| 所属の絞り込み | 置いていない | 共通の基盤のモデルに、部署などの所属の項目がない |
| 成功の知らせ | Toast。組織が変わったら、前の組織で出した Toast を閉じる | 前の組織の結果を、新しい組織の画面に残さないため |
| 簡易の詳細の対象が一覧にない | 「メンバーが見つかりません」と示す | 共通の基盤に、1 人のメンバーを取得する API がない（下の未対応の事項） |

## 未対応の事項（Integration Review と製品への引き継ぎ）

| 事項 | 状況 |
| --- | --- |
| ロールの継承 | 共通の基盤の業務モデル（`Role`）、fixture、模擬のサービスに継承がない。Registry の Page は `sources` で表示できる。検品は固定のデータ（`#/pages-administration-checks?case=inherited`）で行った。共通の基盤への追加は Integration Review（08）が引き継ぐ |
| 所属（部署など）の絞り込み | 共通の基盤のモデルに項目がない。ロールと状態の絞り込みだけを実装した |
| 1 人のメンバーの取得 | `members.get` がないため、通知から開いたメンバーが表示中のページにない場合、「メンバーが見つかりません」を示す（ページの件数の既定は 25 件。種付きのデータでは起きない） |
| 招待の結果不明のまま Dialog を閉じた場合 | 照会の手段は Dialog の中だけにある（閉じる前に「保存されたかを確認できていません」と確かめる）。ロールの作成と編集の結果不明のまま編集をやめた場合も同じ |
| ロールの削除の影響のキー | 共通の基盤の `roles.delete` は、移行するメンバーの集合を照合しない（人数と版だけで確認し直す）。人数が同じで対象が入れ替わった場合の確認し直しは、共通の基盤の追加（`roles.impact` と同じ影響のキー）が必要 |
| 実行中の表示 | `useAdminOperations` の実行中の状態は 1 つだけ。実行中は、行のメニューと Sheet の変更の操作を止める |
| 所有者が関わる一括のロールの変更 | 模擬のサービスは、対象ごとに再認証を求める。一括の操作には再認証の経路がないため、該当する人は「パスワードをもう一度確かめる必要があります」として結果に示す（実行しない） |
| 招待の結果不明のまま破棄した後の、同じ招待 | 同じ内容の要求は、結果が確定するまで同じ要求の ID を使うため、後で同じ招待を送ると、前の処理の結果が返る（その間に取り消されていても「招待しました」と示す場合がある） |
| 共通の基盤の文言 | 権限の名前（「閲覧を限った顧客を閲覧」）とロールの説明（「操作の記録」と「監査ログ」）は、共通の基盤の fixture の値。Page は受け取った値を示す |
| 監査ログの独立した Page | 作らない（指示書）。業務イベントは共通の fixture に記録される |
| 実機、スクリーンリーダー、実際のパスワードマネージャー | 未検証（公開前） |

## 独立レビューの記録

実装に関与していないレビュー担当（サブエージェント）が、差分と指示書・確定した仕様の場所だけを受け取って確かめた。観点は、A：安全性と状態管理、B：UI/UX とアクセシビリティ、C：Registry と品質。

### 1 回目（対象：`82545a4..5a94e20`）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A | 0 | 1 | 5 | 6 |
| B | 0 | 1 | 7 | 15 |
| C | 0 | 2 | 10 | 7 |

A-H1 と C-H1 は同じ指摘（1 件として扱った）。High はすべて修正した。

| ID | 指摘 | 対応 |
| --- | --- | --- |
| A-H1、C-H1 | ロールの編集で、一覧を取得し直すと送る版が最新になり、ほかの管理者の変更を上書きする | 編集を始めた時点の版と権限を基準にした。変わったことを示し、「最新の内容で編集し直す」を置いた。検品を追加した |
| B-H1 | Role Management で表示を切り替えると、押したボタンがなくなり、フォーカスが body に落ちる | 切り替えた先の見出しへフォーカスを移す。検品を追加した |
| C-H2 | 古いロールの応答、Role Management の A → B → A、ほかの組織のロール、再確認の後の応答の順序の検品がない | 検品を追加した（`roles.list` の保留と解放、ほかの組織のロールの更新と削除の拒否、2 回の認可の変更の応答を逆の順に返す） |

Medium の対応：A-M1（取得の失敗で編集を捨てる）、A-M2・C-M5（要求の ID の記録が作り直される）、A-M3・C-M4（接続を確かめる前に接続済みとして扱う。`useConnectivity` にした）、A-M4・C-M1（招待と一括の Toast が組織の切り替えで残る）、A-M5・C-M10（古いコールバックからの開始）、B-M1（操作の名前を button.md に合わせた）、B-M2（Matrix のセルに権限の名前）、B-M3（無効の操作の理由の関連付け）、B-M4（狭い画面で状態を名前の下に）、B-M5（前提の文の位置）、B-M6（行のメニューから開いた場合も影響を取得）、B-M7（スクリーンショットの状態）、C-M2（招待の期限、文字数の上限、担当の顧客の固定を、製品のデータにした）、C-M3（`diffPermissions`、`checkEmailFormat` を使う）、C-M6（影響の取得のスコープ。下の注）、C-M7（再認証の後の認可の確かめ直し）、C-M8（再確認中に氏名が見えないことを確かめる）、C-M9（Role Management の 320px の検品）。すべて修正した。

C-M6 の注：影響の取得に認可の版を含めると、確認の表示中の認可の変更で表示が消えて作り直され、「対象が変わった」の確認ができなくなった（検品で確かめた）。利用者と組織のスコープで取得し、認可を確認している間は名前を隠す（concealed）方式にした。管理の権限を失うと編集の画面は外れる。

Low の対応：修正した（B：一括の確認の文、参加日・招待日の列の名前、期限切れの文、有効の Badge、Sheet の縦位置、空の Live Region の間隔、成功の知らせ方の統一、「次の操作から」の文言、期限切れの招待の説明、結果不明のロールの変更の Dialog を閉じない、存在しない id の参照、絞り込みの幅。C：公開 API の不要な値、型の import、資料の不一致、名前のない操作の列、弱い期待値、招待の送り直しの資料の文。A：再認証の後の認可、送り直しの実行中の抑止、再確認中の Dialog の内容、一括の結果不明の照会）。記録だけにしたもの：A-L4（共通の基盤に削除の影響のキーがない。未対応の事項）、A-L6（推測。認可を失って戻った場合の選択の復元。選択のスコープは契約どおり利用者と組織）、B（320px のメールアドレスの改行位置、自分と招待の行の選択の理由、Matrix の凡例。名前をすべてのセルに示したため、記号の意味は文でわかる）、C-L3（実行中の状態は 1 つ。未対応の事項）。

### 2 回目（対象：`82545a4..37d1e59`。1 回目の修正の確認を含む）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A | 0 | 0 | 4 | 10 |
| B | 0 | 0 | 5 | 8 |
| C | 0 | 0 | 4 | 10 |

Medium はすべて修正した：A-M1・C-M1（一括の結果不明を一覧から推測していた。製品の照会 `checkBulkChangeRole` にした。プレビューは、照会の `applied` が一括の結果を返さない不具合も直した）、A-M2（Dialog と確認の状態を、スコープの文字列ではなく `capture` の世代で持つ。古い世代からの実行を始めない）、A-M3（ロールの削除の直前の認可の確かめ直し）、A-M4（再認証の後の削除の拒否を示す）、B-M1（1280px で Matrix の列がはみ出す。列の最小の幅を下げた）、B-M2・C-L1（案内の文のボタンの名前）、B-M3（Sheet の操作の後のフォーカス）、B-M4（削除の移行先に `canAssign`）、B-M5（一括の確認に、今のロールごとの増える操作・減る操作）、C-M2（影響の取得の条件に認可の版を含め、表示を保ったまま取得し直す）、C-M3・C-M4（変更を保留して A → B → A の後に返す検品、権限の応答を逆の順に返す検品）。

Low の対応：修正した（A：再認証の後の結果不明、再認証の重なり、競合の後の Dialog の版、実行中の行のメニュー、例外を投げる製品の実装。B：無効の理由の関連付け、操作の名前、削除の説明の 0 件、狭い画面の Matrix の見出しと group、スクリーンショットの状態、見出しの文字の大きさ。C：使っていない props、`limits` のプレビューの値、Registry の業務ルールの文、コメント、弱い期待値、業務イベントと認可の版の検品、SSR のコメント、資料の節）。記録だけにしたもの：A-L4（再認証の間の接続の変化。送信は結果不明として扱われ、照会できる）、A-L5（所有者が関わる一括の変更の再認証は、一括の操作に再認証の経路がない。実行されず、理由を示す。未対応の事項）、A-L8（サービスの状態の確認の前は「利用できる」として扱う。サーバーは 503 を返し、結果不明として扱う）、B-L2（メニューの無効の項目の理由。Dialog と Sheet では理由を示す）、B-L5（320px のロールの列と行のメニュー。行を押すと Sheet から操作できる）、C-L10（招待の期限の 7 日は、共通の基盤の定数を入口から読めないため、プレビューの文に書いた）。招待の結果不明のまま破棄した場合の再生（A-M1 の付記）は、未対応の事項に記録した。

### 3 回目（対象：`37d1e59..e1e7dd9`。2 回目の修正の確認）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A | 0 | 0 | 1 | 4 |
| B | 0 | 0 | 4 | 5 |
| C | 0 | 0 | 2 | 5 |

Medium はすべて修正した：B-M3・C-M2（Role Management の再認証の Dialog の状態も `capture` の世代で持つ）、C-M1（製品の実装の例外で、確認が成功と同じに閉じる。結果が不明として扱い、ほかの変更を止める。照会の手段がないため、「状態を確認」は、ページを読み込み直して確かめるよう示す）、B-M1（再認証の後のロールの変更の結果が、モーダルの後ろに隠れる。再認証へ進むときに Dialog を閉じ、続きの結果を一覧の上と Sheet の中に示す）、B-M2（除外と取り消しの後のフォーカス。行が一覧から消えるまで待ってから検索欄へ移す）、B-M4（Sheet が一覧を覆う狭い画面で、拒否の理由と結果不明が見えない。Sheet の中にも示す）、A-M1（一括の照会の間に、新しい一括の変更を始めない）。Low の対応：修正した（照会の結果の `retryable` をサーバーの値にする、Sheet の実行中の理由、資料のボタンの名前、削除の直前の判断の理由の文、一括の確認の中の landmark、照会の失敗の知らせ、権限の応答を逆の順に返す検品の期待値、一括の照会の not-found の検品、Sheet の中の競合の検品、移動先を data-testid ではなく data 属性で探す）。記録だけにしたもの：A-L・C の、同じインスタンスのままスコープが変わる経路の検品（プレビューの枠はスコープごとに Page を作り直すため、Dialog の状態の世代の照合は、プレビューでは働かない。Reference Application（08）で、枠と Page の作り直しの構成を決めるときに確かめる）。

### 4 回目（対象：`e1e7dd9..6f43009`。3 回目の修正の確認。3 つの観点を 1 人のレビュー担当が確かめた）

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 0 | 2 | 5 |

Medium は修正した：M-1（Sheet の中に、別のメンバーへの拒否の文が出る。結果の文に対象を持たせ、その対象の Sheet にだけ示す。検品を追加した）、M-2（一括の照会の間に、失敗した行の再試行を押せる。照会の間は再試行も止める）。Low の対応：修正した（照会できない結果不明の案内の文、行の ID をセレクターに埋め込まない、入れ替わったボタンを自分の Sheet の中で探す、固定のフレーム数の待機を検品から除いた、再認証へ進むときにロールの変更の Dialog が閉じることの検品）。記録だけにしたもの：L-5 の再認証の Dialog を閉じた後のフォーカスの戻り先（未検証。再認証の Dialog は Base UI の既定の戻り先を使う。Reference Application（08）の横断の検品で確かめる）、L-4 の古い権限の応答の検品は、古い応答を反映していれば管理の操作が消えることで確かめる（古い応答の処理の完了を示す信号は、共通の基盤にない）。

### 5 回目（対象：`6f43009..f662d80`。4 回目の修正の確認。1 人のレビュー担当）

| Critical | High | Medium | Low |
| --- | --- | --- | --- |
| 0 | 0 | 1 | 2 |

Medium は修正した：照会の結果の文（拒否、照会の失敗、照会できない操作）と、実行の直前の認可の拒否の文に対象がなく、Sheet の中に出なかった。結果が不明の要求と、認可の拒否の文に、操作の対象を持たせた。Low は記録だけにした：一括の照会の間、再試行のボタンを止めるために、Registry の `BulkResultAlert` の `retrying`（実行中の表示）を使っている（`BulkResultAlert` に、理由つきで無効にする引数がない。Registry & Gallery への引き継ぎ）。権限の応答を逆の順に返す検品は、古い応答の処理の完了を示す信号がないため、4 回目の記録のとおり。

## 検品の結果

（全件の検品の後に記録する）
