# 入力系コンポーネントの判断基準

Input、Textarea、Label、Select、Checkbox、Radio Group、Switch、Field に共通する判断基準。個別の仕様は各コンポーネントの資料を参照する。

| コンポーネント | 資料 |
| --- | --- |
| Field | [field.md](field.md) |
| Label | [label.md](label.md) |
| Input | [input.md](input.md) |
| Textarea | [textarea.md](textarea.md) |
| Select | [select.md](select.md) |
| Checkbox | [checkbox.md](checkbox.md) |
| Radio Group | [radio-group.md](radio-group.md) |
| Switch | [switch.md](switch.md) |

## 1. コンポーネントの選び方

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/form-choice-dark.svg">
  <img alt="選ぶ内容と使うコンポーネントの対応。1 つを選ぶ場合は、選択肢が 2 つでも Select。複数を選ぶ、同意する場合は Checkbox。ON/OFF を保存ボタンで反映する場合は Checkbox。ON/OFF を押した時点で反映する場合は Switch。既存の画面と表現をそろえる場合だけ Radio Group を使い、新しいフォームでは使わない。" src="../../diagrams/form-choice-light.svg">
</picture>

### 単一選択は Select を優先する

選択肢が 2 つしかない場合も、原則として Select を使う。

- 選んだ結果が 1 つの欄に残り、フォームを見直すときに確認しやすい（原則 01）。
- フォームの中で単一選択の表現がそろい、選び方を学び直さなくてよい（原則 06）。
- 選択肢の数が変わっても、画面の構造が変わらない。

選択肢の数だけを理由に Radio Group へ変えない。検索が必要なほど選択肢が多い場合は、[Combobox](combobox.md) を使う。

### Checkbox と Switch の違い

| | Checkbox | Switch |
| --- | --- | --- |
| 反映 | 保存ボタンで、フォームとまとめて反映する | 押した時点で反映する |
| 用途 | 複数選択、同意、確認事項、フォームの中の ON/OFF | 設定画面の ON/OFF |
| 失敗したとき | 送信時のエラーとして示す | 元の状態に戻し、原因と次の操作を文字で示す（製品の責務） |

保存ボタンのあるフォームに Switch を置くと、押した時点で反映されたように見える。そのため Checkbox を使う。

## 2. 構造

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/field-anatomy-dark.svg">
  <img alt="入力項目の構造。上から 1 FieldLabel（14px、太さ 500。必須・任意の印はフォームで決める）、2 入力欄（高さ 48px、角丸 12px、余白 16px、文字 16px。エラーは枠を destructive）、3 FieldDescription（任意。14px、muted-foreground。入力の前に知っておくこと）、4 FieldError（14px、アイコンと文字。原因と直し方を示す）。各部分の間隔は 8px で、関連付けは Field が自動で行う。" src="../../diagrams/field-anatomy-light.svg">
</picture>

- ラベルは入力欄の上に置く。左に置くのは、横幅が十分にあり、項目の数が多い設定画面など、上下の移動を減らす理由がある場合に限る。
- プレースホルダーをラベルの代わりにしない。入力を始めると消え、何の欄かわからなくなる。
- 余白は、項目の間を 16px（`FieldGroup`）、関連するまとまりの間を 24〜32px（`FieldSet` を並べる）にする。

## 3. 必須と任意

必須と任意のうち、少ない方に印を付ける。フォーム全体で表現をそろえ、フォームの上に凡例を置く。

| フォームの状況 | 印 | 凡例の例 |
| --- | --- | --- |
| 必須の項目が多い | 任意の項目に「任意」（`FieldOptionalMark`） | 「任意」と書かれていない項目は必須です。 |
| 任意の項目が多い | 必須の項目に `*`（`FieldRequiredMark`） | * は必須の項目です。 |

- どちらを使うかはフォームが決める。Field やコンポーネントは決めない。
- 必須の項目には `required` を付ける。支援技術は「必須」と読み上げるため、`*` は読み上げない（`aria-hidden`）。
- 「任意」はラベルの一部として読み上げられる（例：「電話番号 任意」）。

## 4. エラー

- 入力欄の枠を `destructive` にし、入力欄の直下に `FieldError` で文字を示す。アイコンを添え、色だけで伝えない。
- 原因と直し方を書く。「入力が正しくありません」ではなく「「@」の後にドメイン名を入力してください（例：yamada@example.com）」。
- 非同期の検証で、値が登録済みのデータと重なることが分かった場合（会社名の重複など）に限り、原因だけを書いてよい。正しい直し方が、値を変えることではなく、登録済みのデータを使うことである場合があるため。画面には短い文（「登録済みの会社名です」）を示し、全文（「同じ会社名の顧客が登録されています」）は、入力欄の説明（`aria-describedby`）と、その項目の読み上げの領域（`sr-only` の FieldDescription、`role="status"`）で伝える。形式や文字数などの規則のエラーには使わない（上の「原因と直し方を書く」に従う）。例は [Create & Edit](../patterns/create-and-edit.md) の非同期の検証。
- 非同期の状態（確認中、確認の結果、自動補完の結果）と、Blur で現れるエラーで、押している操作と開いている一覧を動かさない（Item 43）。別の操作を押した `mousedown` で Blur が起きる。押している間に下の Select やボタンが動くと、離した位置が外れて操作が失われるか、開いている一覧の別の候補が選ばれる（Record Create で、会社名の未入力のエラーが地域の Select を 29px 動かし、16 回のうち 16 回、一覧が閉じた）。
  - 入力欄の下に文を出し入れしない。確認中は入力欄の中の Loading のアイコン、結果とエラーはラベルの行の終わりの短い文と入力欄の中のアイコンで示す。全文は入力欄の説明（`aria-describedby`）で伝える。
  - 規則のエラー（未入力、文字数、形式、範囲）は、[Field](field.md) の部品で示す（Item 50）。短い文は `FieldLabelRow` の `status`、アイコンは `FieldControl`（`invalid`）、全文は `className="sr-only"` の `FieldError`。保存の時にサーバーが返したエラーは、これまでどおり入力欄の下の `FieldError` で示す。規則のエラーかは、製品が値から判定する（サーバーのエラーは、規則に合う値に返る）。値を変えた時点で出るエラー（日付の入力欄、入力ごとに確かめる欄）も同じ形で示す。入力中に下の内容が動かない。
  - 規則のエラー（未入力、文字数、形式）の短い文は、直し方を書く（「入力してください」「80 文字以内にしてください」「例：C-0123」「例：you@example.com」）。形式のエラーは、正しい形式の例か、誤りの種類ごとの直し方を示す。メールアドレスは、Sign In、Member Management と Preview のフォームで誤りの種類ごとの直し方にする（「「@」を入力」「「@」を半角に」「「@」の前を入力」「「@」の後を入力」「「@」を 1 つに」「「@」の後を確認」「空白なしで入力」。英語は Add "@"、Half-width "@"、Add before "@"、Add a domain、Use one "@"、Fix the domain、Remove spaces）。例を示す場合は、全文の例と同じ値にする（Record Create のメールアドレスは、短い文と全文の例を you@example.com にそろえた。PR #112 の独立レビュー N4）。範囲のエラーは、範囲を示す（「2026/11/17〜2027/12/19」）。原因だけの短い文は、登録済みのデータと重なった場合に限る（非同期の検証の結果の「登録済みの会社名です」「招待済み」は上の項目。読み込んだ一覧と照らした「登録済みの名前です」も同じ。確かめられなかった場合の「確かめられませんでした」は、入力欄の中の確かめ直すボタンが直し方になる）。
  - 入力欄の近くの文や入力欄そのものが、すでに規則を示す場合は、短い文を置かない（アイコンと全文は示す）。例：席数の上限のエラーは、入力欄の下の説明（「ライトは 5 席まで追加できます」）が上限を示す。[Create & Edit](../patterns/create-and-edit.md) の顧客のフォームの備考の文字数のエラーは、入力欄の下の文字数（「201 / 200文字」）が上限を示す。日付の形式のエラーは、日付の入力欄が形式を示す。説明はエラーの間も置き換えない（文の長さが変わり、下の内容が動くため）。
  - 短い文は、既定の文字の大きさ（16px）で、その項目の行が最も狭くなる幅でもラベルと同じ行に収まる長さにする。ラベルの行の高さを変えないため（短い文が現れても、入力欄と下の内容は動かない）。1 列の項目は 320px の幅で最も狭い。2 列の行（`FormRow`）の項目は 2 列に切り替わる幅で最も狭く（Create & Edit と Form Layout の終了日は 480px で 216px）、Sidebar の横の領域は Sidebar が現れる幅で狭い（検証画面は 768px）。以前は 320px だけで確かめたため、終了日の「開始日以降にしてください」と「Start date or later」、英語の住所の補完の結果、Linux の CI のフォントでの Record Create と Record Edit の英語の会社名の文字数が、16px でも次の行へ送られ、下の内容が 23.25px 動いた（PR #132 の独立レビュー M1。終了日は「開始日以降の日付」と「≥ start」、英語の住所の補完の結果は「From postal code」、会社名は「≤ 80 characters」にした）。Linux の CI のフォント（DejaVu Sans）は macOS のフォントより英字が約 1 割広いため、その幅で確かめる。英語のラベルは長いため、英語の文字数の短い文は「1,000 characters or fewer」の形を基本とし、収まらない項目では「≤ 80 characters」の形にする（Record Create と Record Edit の会社名、Initial Setup の組織名、Role Management）。形式の例は短い値にする（「例：you@example.com」）。「送付先のメールアドレス」のような長いラベルの行には例が収まらないため、誤りの種類ごとの直し方にする。収まらない場合は、入力欄（と行）の幅を広げる（Record Create の電話番号を 240px から 256px にした）か、短い文を短くする（Create & Edit の例の顧客コードの形式のエラーは、「C-0123 の形にしてください」が入力欄の幅（256px）の行に既定の文字の大きさでも収まらず、Chromium で 3〜5px 省かれていたため、全文の例と同じ「例：C-0123」にした。Item 50）か、ラベルを短くする（組織の作成の招待のメールアドレスは、手順の見出し「メンバーを招待」の下で「招待するメンバーのメールアドレス」を「メールアドレス」にした。Preview の英語のラベルは、電話番号を Phone、代表の電話番号を Main phone、送付先のメールアドレスを Recipient email にした。「Phone number (Optional)」と「e.g. 03-1234-5678」は DejaVu Sans で 312px になり、320px の幅の行（288px）に収まらなかった）。検品は、デスクトップの project で幅を 320px と、行が最も狭くなる幅にして、短い文が省かれず、折り返さず、ラベルに重ならないことを確かめる。
  - 短い文を省かない。ブラウザーの文字の大きさを大きくした場合など、ラベルと同じ行に収まらない場合は、`FieldLabelRow` が短い文を次の行の先頭へ送り、その行にも収まらない場合は短い文の中で折り返す。ラベルも、1 つで行の幅を超える場合は折り返す。このときはラベルの行が高くなり、入力欄と下の内容が動く。文字を大きくした場合に限り、動くことを受け入れる（短い文が見えないことの方が、まれに動くことより問題が大きい。所有者の判断、2026-12-21）。以前は収まらない部分を省いた（`truncate`）。全文は `sr-only` で画面にないため、ブラウザーの文字の大きさを 20px にした 320px の幅では、30 例のうち 11〜13 例の短い文が一部しか見えなかった（招待のメールアドレスは「「@」の…」だけ。24px の 390px では 30 例のうち 7 例。PR #112 の独立レビュー M1。WCAG 1.4.4 と 1.4.10 を満たさないおそれがあった）。次の行へ送った場合、ラベルの行は短い文の 1 行（`text-ui` の 0.875rem と `leading-snug` の 1.375）と行の間隔（0.25rem）だけ高くなり、入力欄と下の内容が同じだけ動く。20px の 320px で 29.1px、24px の 390px で 34.9px（Item 50 の測定。収まる項目は動かない）。既定の 16px では 23.3px 動くため、既定の大きさで収まる長さにする（上の項目）。検品は、20px の 320px と 24px の 390px で、短い文がすべて見えること（`scrollWidth` が `clientWidth` を超えず、描画された 1 文字ずつの箱が、短い文の箱、画面、はみ出しを隠す祖先の中にある）と、16px の 1280px、390px、320px と行が最も狭くなる幅で、短い文がラベルと同じ行にあり、入力欄と下の操作が動かないことを確かめる（`preview/tests/pages-label-row-wrap.spec.ts`、`preview/tests/patterns-label-row-wrap.spec.ts`）。
  - 確認の結果の短い文（「使えます」「郵便番号から入力しました」など）や、文字の色と data 属性を製品が決める短い文は、`FieldLabelRow` の子に `FieldStatus` を置く（`variant="muted"` はエラーではない結果）。ラベルの行を手で組み、`truncate` の文を置かない（Record Create の会社名、[Create & Edit](../patterns/create-and-edit.md) の例の顧客コード、郵便番号、住所、招待のメールアドレス、契約の登録の利用人数は、手で組んだ行から `FieldLabelRow` と `FieldStatus` に移した）。
  - 確認中を、操作ボタンの近くの行でも示さない。確認の結果が届いたときにその行が消えると、ボタンの上にある狭い配置で、押しているボタンが動く（393px で 21px。ボタンの下側の 21px を押していた場合は、押した操作が失われた）。`SaveBlockerNotice` は、確認中を支援技術にだけ伝える（[Form Layout](../patterns/form-layout.md) の保存できない理由）。
  - エラーの表示を、ほかの部品の状態に依存させない（Select の一覧が閉じるまでエラーを遅らせない）。
  - `FieldControl` は、アイコンの位置の余白（`padding-inline-end` の 44px）を常に取り、エラーとフォーカスで変えない。余白が変わると、Textarea は折り返しが変わって高さが変わり（`field-sizing: content`）、日付の入力欄はカレンダーのボタンが動く（押している間に動くと、押した操作が失われる）。
  - 入力欄の中のアイコンやボタンのために末尾の余白（`padding-inline-end`）を変える場合は、フォーカスがある間は最も広い値で固定する（`focus:pe-14` など）。WebKit は、フォーカスのある入力欄の余白が変わると、その入力欄が見えるようにページをスクロールする。393px の Record Edit で、会社名にフォーカスを残したまま保存のボタンを押している間に確認が終わると、ページが先頭へスクロールし、押しているボタンが 342px 動いた（Chromium では起きない）。フォーカスのない入力欄は、余白が変わってもスクロールしない。短い文は入力欄の中に置かず、ラベルの行の末尾に置く（文の幅に合わせて余白を変えると、フォーカスがある間に余白が変わる）。以前の [Create & Edit](../patterns/create-and-edit.md) の例の招待のメールアドレスは、短い文を入力欄の中に置いて余白を変えていたため、入力欄にフォーカスが残ったまま画面の外にある間に確認が終わると、WebKit がページを入力欄までスクロールした（Item 43 の独立レビュー：webkit で 489px、webkit-mobile で 393px）。Item 50 でラベルの行に移した（比べた方式と計測は Create & Edit）。
  - 適用した画面は Record Create と Record Edit の会社名、[Create & Edit](../patterns/create-and-edit.md) の例の顧客コード、郵便番号（住所の補完と、形のエラー。Item 50）、招待のメールアドレス、契約の登録の利用人数（確認中の Loading、確認の結果と規則のエラー。Item 50）、[Settings](../patterns/settings.md) の保存の状態。規則のエラー（Item 50）は、Pages の Record Create と Record Edit のメールアドレス、電話番号、メモ、Multi-step Registration の追加の席数と開始日、Initial Setup の組織名、Role Management のロールの名前と説明、Member Management の招待のメールアドレス、Sign In、Sign Up、Account Recovery のメールアドレス。Preview の例では、[Create & Edit](../patterns/create-and-edit.md) の顧客のフォーム（会社名、姓、名、メールアドレス、電話番号、開始日、終了日、備考）と担当者の追加（名前、メールアドレス）、[Form Layout](../patterns/form-layout.md) の請求先（姓、名、送付先のメールアドレス、郵便番号、住所、開始日、終了日、上限の金額）、[Multi-step Workflow](../patterns/multi-step-workflow.md) の契約の登録（開始日、請求書の送付先、カードの名義）、[Unsaved Changes](../patterns/unsaved-changes.md) の例（表示名、所属）、検証画面の連絡先の変更（メールアドレス、電話番号）と設定（会社名、代表の電話番号、宛名、送付先のメールアドレス）、Patterns Integration の顧客の編集（顧客の名前、メールアドレス、電話番号）、System & Account の組織の作成（組織名、招待のメールアドレス）。そのほかの項目のエラーは、まだ入力欄の下に示す。
  - 非同期の検証の結果のエラー（重複など）は、結果が届いた時点で示す（Blur を待たない。[Create & Edit](../patterns/create-and-edit.md) の状態の表。Item 50）。規則のエラーは、これまでどおり入力を終えた時点（Blur）で示す。
- Field の `invalid` を指定すると、入力欄に `aria-invalid="true"` が付き、`FieldError` の文字が `aria-describedby` で入力欄の説明になる。
- 長いフォームでは、送信時にエラーの概要をフォームの上に表示し、フォーカスを移す。概要の各項目から、該当する入力欄へ移動できるようにする（[フォームの例](../../../preview/src/pages/forms/customer-form-page.tsx)）。

### エラーの読み上げ

| 場面 | 知らせ方 | 担当 |
| --- | --- | --- |
| すべてのエラー | 入力欄の `aria-invalid="true"` と、`aria-describedby` による `FieldError` の文。入力欄に戻ったときに読み上げられる | コンポーネント（Field） |
| フォーカスが外れたときに新しく出たエラー | フォームに 1 つ置いた `aria-live="polite"` の領域に、エラーの文を入れる | 製品 |
| 送信時のエラー | エラーの概要（`role="alert"`）だけで知らせる。個別のエラーは知らせない | 製品 |

- `FieldError` には `role="alert"` を付けない。送信時に多くのエラーが一度に読み上げられ、概要と重複するため。
- 表示中のエラーと同じ文は、もう一度は知らせない。入力中の再検証と、IME の変換中は知らせない。
- 実装の例は [フォームの例](../../../preview/src/pages/forms/customer-form-page.tsx) の `announce` を参照する。

自動の検品で確認できるのは、属性（`aria-live`、`aria-invalid`、`aria-describedby`、`role`）と、読み上げ領域に入る文の内容と回数までである。実際にスクリーンリーダーがどう読み上げるか（VoiceOver、NVDA など）は、人が確認する必要がある。

## 5. 検証のタイミング

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/form-validation-dark.svg">
  <img alt="検証のタイミング。入力中はエラーを出さない。フォーカスが外れたらその項目を検証する。エラーの表示中に入力したら、入力ごとに再検証する。送信したらすべて検証し、概要を出す。例外として、文字数の上限は入力中に知らせる。IME で変換中は確定するまで検証しない。選択式（Select、Checkbox）は送信時に検証し、選び直すと再検証する。" src="../../diagrams/form-validation-light.svg">
</picture>

- 何も入力せずにフォーカスが通り過ぎただけの項目には、エラーを出さない。
- IME で変換中の文字は、入力イベントの `isComposing` で判定して検証しない。`compositionend` で確定した値を検証する。
- 選択式の項目は、開閉の操作でフォーカスが移るため、フォーカスが外れたときには検証しない。
- 検証の規則は製品が持つ。コンポーネントは検証をしない。Base UI の Field の `validate` を使うか、製品の処理で `invalid` と `FieldError` を渡す。フォーム管理のライブラリには依存しない。

保存ボタンの有効と無効は、Patterns の [Create & Edit](../patterns/create-and-edit.md) で定めている。業務のフォームの標準は、必須の項目がそろい、クライアント側の検証がすべて成功するまで保存ボタンを押せない状態にし、押せない理由をボタンの近くに示す方式である（[button.md](button.md) の「無効にする場合は、押せない理由を近くの文字で示す」に従う）。保存ボタンは Focusable Disabled（[button.md](button.md#focusable-disabled)。`focusableWhenDisabled`、`aria-disabled="true"`、`aria-describedby` で理由の文）にし、無効の間も Tab で移って理由を聞けるようにする。

Enter による送信は、1 行の入力欄の Enter だけを送信にする（[Create & Edit の「Enter による送信」](../patterns/create-and-edit.md#enter-による送信)）。IME の変換を確定する Enter、修飾キー付きの Enter、Textarea、Select、Combobox、日付の入力欄などの Enter は送信にせず、エラーも表示しない。保存できない状態で明示的な送信（1 行の入力欄の Enter、`requestSubmit`）が行われた場合は、上の図の「送信したらすべて検証する」に従ってすべての項目のエラーを表示し、最初の問題の項目へフォーカスを移す。IME の変換中、保存中、保存の結果が不明な間、非同期の検証の結果を待っている項目だけが理由の間、変更のない編集のフォームでは、送信しても何もしない（保存せず、エラーも表示しない）。エラーの概要は、保存ボタンの近くの理由の表示（`SaveBlockerNotice`）が担う。このページの「フォームの例」（フォームの上に概要を出す方式）は、Components の段階の例として残している。

## 6. 押せる範囲

Checkbox、Radio、Switch を Field（`orientation="horizontal"`）や `FieldItem` の中に置くと、行全体が押せる範囲になる。

- 行の高さは `min-h-control`（48px）以上。ラベルの `after` 疑似要素が行を覆い、本体、ラベル、行の余白のどこを押しても、その項目だけが切り替わる。
- 範囲は行の中に収まるため、縦に並べても隣の行と重ならない。高密度の画面で `--control-height` を小さくした場合も、行の高さに合わせて範囲が小さくなる。
- 横に並べる場合は、項目の間を 16px（`gap-x-4`）以上あける。
- Field の外に単独で置いた本体は、`after` 疑似要素で 48×48px に広げる。表の中など、隣の操作要素との間が 48px より狭い場所では、本体を `FieldItem` で囲むか、セルを押せる範囲にする。
- タッチ操作では、ブラウザが押した位置を近くの操作要素へ補正することがある。

## 7. 共通の見た目

| 項目 | 値 | トークン |
| --- | --- | --- |
| 入力欄の高さ | 48px | `h-control` |
| 角丸 | 12px | `rounded-md` |
| 左右の余白 | 16px | `px-4` |
| 入力文字、プレースホルダー | 16px、太さ 400 | `text-body` |
| 背景、境界線 | `background`、1px の `input` | `bg-background`、`border-input` |
| フォーカス | 2px の線 | `focus-visible:focus-ring` |
| 状態の変化 | 120ms | `duration-(--duration-fast)` |
| ラベル、説明、エラー | 14px | `text-ui` |
| Checkbox、Radio、Switch の行 | 48px 以上。行全体が押せる範囲 | `min-h-control` |

入力文字を 16px にすることで、iOS の Safari がフォーカス時に画面を拡大しない。
