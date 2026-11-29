# Role Management

ロールの一覧から対象を選び、ロールで実際にできる操作を確かめ、組織が作ったロールを作成、編集、削除する画面。グループの全体と共通の判断は [administration.md](administration.md) にある。

- 状態：実装済み（2026-11-29。Pages v0.1 の Administration。Integration Review の前）
- Registry：[`registry/pages/administration/role-management.tsx`](../../../registry/pages/administration/role-management.tsx)（共通の部品：[`administration-parts.tsx`](../../../registry/pages/administration/administration-parts.tsx)）
- route：`admin.roles`（条件：`roleId`、`mode`（`view`、`edit`、`new`））
- プレビュー：`#/pages-role-management`。継承の表示と取得の状態は `#/pages-administration-checks?case=…`（検品用。固定のデータ）

## 目的と利用者

| | 内容 |
| --- | --- |
| 目的 | ロールの名前だけでなく、実際にできる操作を確かめ、必要な権限の集合を安全に定義する |
| 利用者 | ロールを管理する人（作成、変更、削除）。ロールを閲覧できる人（閲覧だけ） |
| 目的の達成 | 一覧 → 詳細（Matrix）→ 編集（未保存の変更を守る）→ 影響を確かめて保存 → 対象のメンバーの権限、通知、業務イベントに反映 |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-administration-role-editing-dark.svg">
  <img alt="Role Management の画面の状態。ロールの一覧から選ぶと詳細（mode=view）を表示し、編集（mode=edit）へ進み、保存すると詳細に戻る。詳細から削除の確認を開く。作成（mode=new）は、作成の後に詳細を開く。編集できないロールは、標準のロール、自分が持っているロール、管理する権限がない場合、契約プランの機能がない場合。狭い画面では、一覧と詳細を切り替え、Matrix を業務の領域ごとの縦の一覧にする。" src="../../diagrams/pages-administration-role-editing-light.svg">
</picture>

## 構成

| 部分 | 内容 | 使っている Patterns・Components |
| --- | --- | --- |
| Page Header | 見出し「ロール」、管理する組織、「ロールを作成」 | Page Header、Page Layout（`wide`）、Restricted Action |
| ロールの一覧 | 名前、標準か組織が作成したか、人数。選んでいるロールは `aria-current` | 製品の構成（ボタンの一覧） |
| 詳細 | 名前、種類（標準のロールは変更できない）、説明、メンバーと招待の人数（「メンバーを見る」）、できる操作 | Section の構成、Permission States |
| 権限の Matrix | 業務の領域（行）× 操作（列：閲覧、登録、変更、削除、出力、管理）。存在しない組み合わせには選択肢を置かない。継承した権限は継承元を示す | `PermissionMatrix`（administration-parts。Table） |
| 編集と作成 | 名前、説明（任意）、権限。前提の権限の検証、保存すると増える・減る操作 | Create & Edit（`useFormState`、`FormActions`、`SaveBlockerNotice`）、Unsaved Changes |
| 影響の確認 | 影響を受けるメンバーの人数と名前、増える操作、減る操作 | Confirmation（`ConfirmActionDialog` の `targetKey`） |
| 削除 | 使用中は移行先のロールを選ぶ。移行で変わる操作を示す | Confirmation、Select |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-administration-role-impact-dark.svg">
  <img alt="ロールの権限の変更の流れ。変更を選び、影響を確かめ（影響を受けるメンバーと人数、増える操作と減る操作）、確かめた影響のキーを送って保存し、認可の版を進めて対象の次の要求から反映する。保存の後で影響が変わった場合は、人数が同じでも対象が違えば確かめ直す。結果が不明の場合は、自動で送り直さず照会する。反映すると、業務イベントと、変更された本人への通知を作る。権限の確認中は、保護された内容を表示せず、入力は保ち、操作を止める。" src="../../diagrams/pages-administration-role-impact-light.svg">
</picture>

## 使用の条件と API

| props | 内容 |
| --- | --- |
| `organizationName`、`access`、`permissions` | 組織の名前、`useAccess` の結果、権限の ID（`{ view, manage, feature? }`。`feature` はロールの作成と変更に必要な契約プランの機能） |
| `scopeKey`、`dataScopeKey` | 画面のスコープと、取得したデータのスコープ |
| `catalog` | 権限の一覧（業務の領域、操作、名前、前提の権限）。製品のデータ |
| `fetchRoles` | ロールの一覧（`RoleItem`：種類、所有者か、権限、`sources`（付与の由来）、人数、自分のロールか、版） |
| `actions` | `impact`、`create`、`update`（`expectedImpactKey`）、`delete`（`reassignTo`） |
| `selection`、`onSelectionChange` | 選んでいるロールと表示。未保存の変更は、Page が確かめてから `onSelectionChange` を呼ぶ（製品は `replaceParams` で URL に反映する） |
| `onOpenMembers` | このロールのメンバーの一覧を開く（Member Management） |
| `onReauthenticate`、`availability`、`refreshToken` | 再認証、接続とサービスの状態、ほかの人の変更の知らせ |
| `limits` | 名前と説明の文字数の上限（製品の値。省略すると 40 と 200） |

`sources` に `{ source: "inherited", from }` を渡した権限は、Matrix に「〈継承元〉から継承」と示し、編集では外せない（継承元で変更する）。保存の値には、明示的に付与した権限だけを含める。継承の計算は製品が行う。

## 状態

| 状態 | 表示 |
| --- | --- |
| 標準のロール | 「標準のロール（変更できません）」。編集と削除を置かない。URL が `mode=edit` でも詳細を示し、変更できない理由を示す |
| 自分が持っているロール | 編集と削除を無効にし、理由を示す |
| 契約プランに機能がない（スタンダード） | 管理する権限を持つ人に、「ロールの作成と変更は、現在の契約プランでは利用できません」 |
| 管理する権限がない | 閲覧だけ（作成、編集、削除を置かない） |
| 権限の確認中、確認の失敗、再確認中 | Member Management と同じ。再確認中は内容を隠し、編集中の入力は保つ |
| ロールが見つからない | 「ロールが見つかりません」（削除された場合や、ほかの組織の ID の場合も同じ文）と、最初のロールへの移動 |
| 前提の権限の不足 | 「「顧客を閲覧」も選んでください（顧客を登録、顧客を編集に必要です）」。保存しない |
| 影響の確認の後に、影響を受けるメンバーが変わった | 確認の表示を新しい影響にし、「変更後の内容を確かめました」を押すまで保存しない |
| 保存の結果が不明 | 「保存されたかを確認」（作成は「登録されたかを確認」）で照会するまで、保存を止める（入力は保つ） |
| 編集中に、ほかの人がロールを変更した | 編集を始めた時点の版を基準にして送る（サーバーが競合として拒否する）。「ほかの人がこのロールを変更しました」と「最新の内容で編集し直す」を示す |
| ロールの一覧の取得し直しに失敗した（編集中） | 編集の画面を残し、上に取得の失敗を示す（入力を捨てない） |

## 動作

- 保存のボタンは「保存する」（作成は「登録する」）、影響の確認の実行も「保存する」（button.md の「同じ意味の操作の名前」）。
- 成功は Toast で知らせる（組織を切り替えたら閉じる）。
- 表示を切り替えた後（編集、キャンセル、保存、登録、削除、ロールの選択、狭い画面の一覧と詳細の切り替え）は、切り替えた先の見出しへフォーカスを移す。押したボタンが描画されなくなるため（URL の条件の変更では、枠と App Shell はフォーカスを動かさない）。利用者が自分で別の場所へフォーカスを移していた場合は、奪わない。
- 影響を受けるメンバーの名前は、認可を確認している間は示さない。

## レスポンシブ

- 広い画面：一覧（16rem）と詳細の 2 列。Matrix は表。
- 狭い画面（md 未満）：一覧と詳細を切り替える（「ロールの一覧」で戻る）。Matrix は業務の領域ごとの縦の一覧にし、各項目に権限の名前と「できる」「できない」を示す（列の見出しとの対応を、項目の名前で保つ）。チェックボックスは行の全体が押せる範囲で、キーボードでも操作できる。

## アクセシビリティ

- Matrix は `th scope="col"` と `th scope="row"`。記号（✓、—）は `aria-hidden` にし、「できる」「できない」を読み上げる。選択肢のないセルは「この操作はありません」。
- 前提の権限の説明は、各チェックボックスの `aria-describedby` で関連付ける（広い画面では「前提となる権限」の details にまとめる。狭い画面では、各項目の名前のすぐ下に示す）。
- Matrix のすべてのセルに、実際の権限の名前を示す（列の名前だけでは、何ができるかわからないため）。
- 不足のエラーは `role="alert"`。保存できない理由は `SaveBlockerNotice`。

## アンチパターン

| 避けること | 理由 |
| --- | --- |
| ロールの名前だけを示す | 実際にできる操作がわからない |
| 存在しない組み合わせ（分析の削除など）のチェックボックスを置く | 意味のない選択肢を増やす |
| 人数だけで影響を確かめる | 人数が同じでも対象が変わる |
| 使用中のロールを、移行先なしで削除する | メンバーのロールがなくなる |
| 前提の権限を自動で付ける | 利用者が選んでいない権限を、知らせずに増やす |

## 製品の責務

ロールのモデル（権限の一覧、前提、継承）、認可の検証、影響の計算と影響のキー、版の競合の検出、監査の記録と通知、削除のときの移行の業務ルール。

## 検品の例

`preview/tests/pages-administration-roles.spec.ts`：Matrix の名前と状態、存在しない組み合わせ、影響を確かめた編集と反映、人数が同じで対象が変わった場合の確かめ直し、前提の検証、未保存の変更、作成、移行先を選んだ削除、自分のロールと契約プラン、閲覧だけ、結果不明の照会、再確認中の入力の保持、狭い画面の縦の一覧、継承の表示（固定のデータ）、取得の状態。
