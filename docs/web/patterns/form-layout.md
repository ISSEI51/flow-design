# Form Layout

フォームの項目の並び、まとまり、間隔、操作ボタンの位置を決める。

状態：v0.1 確定（2026-11-28。Patterns Integration Review の最終承認） ・ 実装：[`registry/patterns/form-layout.tsx`](../../../registry/patterns/form-layout.tsx) ・ 全体：[Forms & Workflows](forms-and-workflows.md)

## 目的

利用者が考える順に項目を並べ（原則 03）、必要な項目だけを、必要なときに示す（原則 04、07）。入力した内容を失わせず、入力の負荷を減らす（原則 07、08）。

## 使用条件

登録、編集、設定など、入力欄を含むフォームのすべてで使う。一覧の検索の条件は [Search & Filter](search-and-filter.md) で扱う。

## 構成

| 部分 | 部品 | 仕様 |
| --- | --- | --- |
| フォームの幅 | `PageLayout width="focused"`（App Structure） | 最大 40rem（640px、`--page-width-focused`）。既存の rem の指定を変えない |
| 入力項目 | Field、FieldLabel、Input、Select など（Components） | ラベルは入力欄の上。ラベルと入力欄の間は 8px（Field の `gap-2`） |
| 項目の並び | FieldGroup | 項目の間は 16px（`gap-4`） |
| 関係の強い項目の行 | `FormRow` | 姓と名、開始日と終了日、最小値と最大値、数値と単位だけ。置かれた領域が狭いと 1 列 |
| 意味のまとまり | FieldSet、FieldLegend（`variant="label"`） | 行にまとめた項目の名前（「担当者の氏名」「契約の期間」）。凡例と最初の行の間は 8px |
| 情報のグループ、セクション | Section、SectionStack（App Structure） | グループの間は 24〜32px（FieldSet を並べる、または `SectionStack spacing="group"` の 32px）。セクションの間は 32〜48px（`SectionStack` の既定 `section` の 48px） |
| 必須・任意 | `FieldOptionalMark`、`FieldRequiredMark` | 少ない方に印を付け、フォームの上に凡例を置く。`FieldOptionalMark` の既定の文字は「任意」なので、英語の画面では "Optional" を渡す |
| 補足 | FieldDescription | 入力の形式や制約など、判断に必要なことだけ |
| 操作ボタン | `FormActions` | フォームの末尾。キャンセル（Secondary）を左、保存（Primary）を右 |
| 保存できない理由 | `SaveBlockerNotice`（`blockers`、`hidden`、`reason`、`detail`、`detailLimit`、`goal`、`unchanged`、`onFocusField`、`holdWhilePressed`） | 操作ボタンの近く。下の「保存できない理由」と [create-and-edit.md](create-and-edit.md) |
| フォーカスの移動 | `focusFormControl(id)` | 理由の一覧やエラーから、該当する入力欄へ移る |

### 列とまとまり

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/form-columns-dark.svg">
  <img alt="フォームの列と間隔の図。左は使う例で、1 列にし、強く関係する項目だけを同じ行に置く。基本情報のまとまりに姓と名が同じ行で並び、その下にメールアドレスがある。契約のまとまりには開始日と終了日、金額と短い単位が同じ行に並ぶ。右の注記に、ラベルと入力欄は 8px、項目の間は 16px、セクションの間は 32〜48px、グループの間は 24〜32px とある。右は避ける例で、空いた幅を埋めるために、会社名と電話番号、住所とメールアドレスなど関係のない項目を 2 列の格子に並べ、関係のない項目が同じ行に並んで読む順序がわかりにくくなると書かれている。下の帯に、狭い領域では 1 列になる（DOM の順序のまま）とある。" src="../../diagrams/form-columns-light.svg">
</picture>

## バリエーション

| 種類 | 指定 | 用途 |
| --- | --- | --- |
| 同じ重みの 2 項目 | `<FormRow>`（`columns="equal"`） | 姓と名、開始日と終了日、最小値と最大値。領域が 28rem（`@md/form-row`）以上で 2 列 |
| 値と短い項目 | `<FormRow columns="value-unit">` | 数値と単位、金額と通貨。`minmax(0,1fr)` と `minmax(0,10rem)` の 2 列 |
| 末尾の操作ボタン | `<FormActions>` | 標準 |
| 固定した操作ボタン | `<FormActions sticky>` | 長いフォーム、Sheet。画面の幅が 640px 以上のときだけ画面の下に固定する |
| 左に置くラベル | 部品を用意していない | 横幅が十分にあり、項目の数が多い専門的な業務の画面など、上下の移動を減らす理由がある場合だけ |
| 幅を狭めた入力欄 | 入力欄の `className`（例：顧客コード `max-w-48`、郵便番号 `max-w-40`、電話番号 `max-w-64`） | 短い数値、コード、単位。入力した内容が見えなくなるほど狭めない |

## 動作

### 列

- 原則は 1 列にする。空いた幅を埋めるためだけに複数の列にしない。
- `FormRow` は、画面の幅ではなく、置かれた領域の幅（Container Query）で列を切り替える。Sheet や 2 列のページの中でも、領域が狭ければ 1 列になる。
- 視覚の順序は DOM の順序と同じにする（左から右、狭い領域では上から下）。`order` などで入れ替えない。キーボードの移動の順序も同じになる。

### ラベルと必須・任意

- ラベルは入力欄の上に置く。プレースホルダーをラベルの代わりにしない。
- 必須と任意のうち、少ない方に印を付ける。同じフォームでは同じ方式にし、凡例で意味を示す（例：「「任意」と書かれていない項目は必須です。」）。
- 色だけで必須を伝えない。印は「任意」の文字か `*` にする。
- 視覚の印と実際の必須の条件を一致させる。`useFormState` の `inputProps` は、表示していて必須の項目にだけ `required` を付ける（条件で必須が変わる項目も、現在の値で判断する）。

### 項目の順序とまとまり

- 利用者が考える順に並べる（例：種類、会社名、担当者の氏名、顧客コード → 連絡先 → 契約）。
- 関連する項目を、意味のある単位でまとめる。見出しは Section の `SectionTitle` に置き、意味のない見出しは置かない。
- 区切りは余白から検討する（美的基準 03）。Card や区切り線を加えない。

### 補足の説明と条件付きの入力

- 補足の説明は、入力の形式や制約など、判断に必要なことだけにする。
- 条件によって不要になる入力欄は、表示しない。`useFormState` の項目の `active` に表示の条件を渡す。
- 表示していない項目の値は消さずに残し、条件が戻ったときに再び表示する。表示していない項目は、検証、保存の可否、送信する値（`getSubmitValues`）、未保存の判定から除く。
- 例：顧客の種類が「個人」のときは会社名を表示しない。請求先の送付の方法が「メール」のときは送付先のメールアドレス、「郵送」のときは郵便番号と住所を表示する（`#/form-layout`、送信する値を画面に示す）。

### 入力の負荷

- 自動補完、既存のデータの再利用、合理的な初期値を使う。自動補完した値は、利用者が直せる。
- 遅れて届いた自動補完の結果で、利用者が直した値を上書きしない。補完を始める時点で `captureEdits(["address"])` を記録し（`AutofillToken`）、結果を `applyAutofill(token, patch)` に渡す。その間に利用者が変えた項目、ほかの自動補完が値を入れた項目には入れない。`reset` とスコープの変更（`scopeKey`）の後に届いた応答では、値を変えない。同じ項目の自動補完を続けて実行した場合も、古い応答で新しい値を上書きしない。
- 例の郵便番号からの住所の補完は、補完を始める時点で住所に利用者が入力した値がある場合（前回の補完の値でない場合）は補完しない。結果は住所の下の `role="status"` の文で示す（「郵便番号から入力しました。番地を続けて入力してください」「入力した住所を残しました（郵便番号からの補完で上書きしていません）」など）。
- 自動補完で入れた値は、入力を終えた値として扱い、問題があればすぐにエラーを示す。利用者の編集の回数には数えない。
- 契約の条件、金額、権限などの重要な選択肢を、初期値で選ばない（例：契約プランは未選択から始める）。

### 操作ボタン

- フォームの末尾に置く。保存の対象が複数ある画面（設定など）では、各フォームの末尾に、そのフォームの `FormActions` を置く。
- キャンセルは Secondary、保存は Primary を基本にする。
- `notice` に渡した文（`SaveBlockerNotice` など）は、ボタンの左に表示する。`FormActions` の領域が 32rem（`@lg/form-actions`）より狭い場合は、ボタンの下に表示する（画面の下に固定した領域が貼り付いている間は、ボタンの上）。
- 文の高さが変わっても、ボタンを画面の上で動かさない（Item 50）。押している間にボタンが動くと、離した位置がボタンの外になり、押した操作が失われる。以前はボタンの上に文を置いていたため、393px と 412px の Record Create と Record Edit で、会社名の重複の結果が届くとボタンが 69px、確かめられなかった場合は 69〜90px 下へ動き、押した操作が失われた（mobile と webkit-mobile、ボタンの中央と高さの 85% の位置を押して、32 回のうち 32 回）。1280px では、横に並べた文に合わせてボタンが行の中央に揃い、10.5px 動いた。領域が画面の下に貼り付いていた場合（webkit の Record Edit）は上へ動き、高さの 85% の位置を押した操作が失われた（2 回のうち 2 回）。
  - 領域が画面の下に貼り付いていない（固定しない領域、640px より狭い画面、入力中の解除、フォームの末尾まで見えている）間は、領域の上端が動かず、下へ伸びる。ボタンを上端に置き、文をボタンの下に置く。横に並べる配置では、ボタンを行の上端に揃える。
  - 貼り付いている間は、領域の下端が動かず、上へ伸びる。文をボタンの上に置き、横に並べる配置ではボタンを行の下端に揃える。
  - 置き方は、文の高さが変わったときと、貼り付き方が変わったとき（スクロール、入力中の固定の解除、画面の高さの変化）に決め直す。文の高さが変わったときは、変わる前の置き方と比べて、ボタンの動きが小さい方を選ぶ。貼り付き方が変わったときは、ボタンを押していない間に、貼り付き方に合う置き方へ戻す。戻しておくと、この後で文の高さが変わっても、ボタンは動かない。文がある間に戻すと、スクロールの途中で、ボタンが文の高さと間の分だけ移る。押している間は戻さず、次のスクロールなどの機会に送る。以前は文の高さが変わったときだけ決め直したため、貼り付いた状態で文をボタンの上に置いた後にフォームの末尾までスクロールすると、次に文の高さが変わったときにボタンが動いた（PR #93 の自動レビューの指摘。動く量は、変わる前後の文の高さの差と、変わる前の文の高さに間を足した値の、小さい方）。
  - 押している間（文書のどこかでポインターを押してから、離した後の `click` まで）は、文の領域を低くしない（押す前に書いた最小の高さを、押している間は書き直さない）。高くなる変化はそのまま示す。スクロールの範囲の末尾まで見ている間に領域が低くなると、ブラウザがスクロールの位置を範囲に合わせて戻し、領域より上のすべて（保存のボタン、開いている一覧）が下へ動く。PR #93 の最初の版では、文をボタンの下に置く配置で、スクロールの範囲の末尾で文が低くなると、保存のボタンが下へ動いた（検品で確認。Record Create の項目へ移動するボタンの文がなくなる場合。393px と 412px で 20〜81px、1280×600 で領域を 400px にした場合は 81px。動く量はスクロールの位置が戻る量で、ページの高さで変わる。main は文をボタンの上に置いており、文が低くなる分と、スクロールの位置が戻る分が打ち消し合っていた）。押している間は、`FormActions` は style を書かない。保持（文の領域の inline の `min-height`）は押す前に書いておく。押していない間は、文の領域の `min-height` を、領域の自身の高さ（inline の値を外して測った高さ）にする。文の領域が CSS の最小の高さ（縦に積む配置では 0、横に並べる配置ではボタンの高さ）にある間は、inline の値を置かない。合わせ直すのは、描画のたび、文の変化（`MutationObserver`。`FormActions` が描画されない変化と、保持した領域の中で文が短くなった場合）、大きさの変化（`ResizeObserver`）、押した操作が終わった後。大きさの変化の通知の中では書かず、次の描画の前に合わせ直す（通知の中で書くと、同じ通知の中で操作の領域の高さが変わり、WebKit で "ResizeObserver loop completed with undelivered notifications" になった。PR #115 の独立レビューの試作 B）。値が変わる場合だけ新しい値にする（保持がある間は、測るために一時的に外し、同じ処理の中で戻す）。スクロールでは文の領域の高さが変わらないため、測り直さない。以前（PR #93 の後の main）は、押した時点（`pointerdown`）で今の高さを書いていた（文がない領域では 0px か 48px）。PR #115 の最初の版は、CSS の最小の高さにある間は書かず、それより高い場合は押した時点で書いていた。webkit-mobile の Reference Application では、押している間に style を書くと、その後のレイアウトで文書のスクロールの位置が 140 から 0 に変わることがあり、押したボタンが 140px 下へ動いて、離した位置がボタンの外になった（取り込みの実行のボタンで、main で 40 回のうち 8 回。項目の対応付けの手順で、文書をページのスクリプトで末尾までスクロールした場合に、PR #115 の最初の版で 36 回の押下のうち 24 回。PR #115 の独立レビュー M1）。文書が 140px スクロールできるのは、Preview が確かめるための領域（`reference-verify`）を App Shell の下に置くためで、App Shell と Minimal Shell（`h-dvh`、`overflow-hidden`）だけの画面では文書はスクロールしない。文書のスクロールの位置を 0 に変える処理（WebKit の中）は確かめていない。ほかの部品が押している間に DOM を変える場合も同じことが起きうる（Base UI の Select は、マウスの押下では `mousedown` で一覧を開く。PR #115 の独立レビューの Info 1）。`FormActions` ではこれを防げない。押した操作は、主ボタン（左ボタン、タッチ、ペン）の押下だけで始める。`pointerup` が届かない押下も終える：どのボタンも押していないポインターの移動（ほかのウィンドウで離した場合など）と、`contextmenu`（macOS の control キーと主ボタンの押下）。`pointercancel`、ウィンドウの `blur` でも終える。押した操作が終わると、押している間に文が短くなっていても、保持を領域の自身の高さに合わせ直す（以前の文の高さの空きを残さない）。押している間に `FormActions` が外れた場合（unmount）は、inline の値を外す。以前は副ボタン（右ボタン）の押下でも保持し、`pointerup` が届かないと、次の `pointerup` かウィンドウの `blur` まで、以前の文の高さの空きが残った（PR #93 の独立レビュー L3。合成の `pointerdown` で、1 秒後も 69px）。保持は、`notice` の要素が残っている間だけ働く（`null` を渡すと、文の領域は表示されない）。
  - 横に並べるか縦に積むかは、CSS（`@lg/form-actions` の Container Query）が決めた並び（`flex-direction`）を読む。以前は `clientWidth`（整数に丸めた幅）で判断し、511.6px の領域では CSS が縦に積み、置き方は横に並べる配置として決めたため、文がボタンの上に入り、ボタンが動いた。
  - 縦に積む配置では、視覚の順序と DOM の順序を同じにするため、文とボタンの DOM の順序を入れ替える（`order` を使わない）。入れ替えは `key` で要素を移し、作り直さない（文の中の状態と読み上げの領域を保つ。以前は文の要素を作り直し、32rem より狭い領域では、読み込みのたびに文が 2 回作られた）。DOM の中で移した要素にフォーカスがあった場合は、フォーカスを戻す。フォーカスが文の中（項目へ移動するボタン）にある間は、文をボタンの後ろへ移さない。以前は、領域の幅が 32rem をまたぐと、文の中のボタンにあったフォーカスが失われた。
  - 最初の描画（サーバーの描画と、測る前）は、ボタンを DOM の先に置き、横に並べる配置だけ CSS で逆にする（`flex-row-reverse`。測った後は DOM の順序を入れ替え、`flex-row` にする。見た目は同じ）。縦に積む配置で、領域が画面の下に貼り付いていない場合（640px より狭い画面など）は、Hydration の後もボタンが動かない。以前は最初の描画で文をボタンの前に置き、393px では Hydration の後の最初の測定で文をボタンの後ろへ移し、ボタンが 21px 上へ動いた（PR #93 の独立レビュー L2。`ssr-forms-workflows.spec.ts` で確かめる）。サーバーは貼り付き方を知らないため、縦に積む配置で貼り付いている場合（640px 以上で、領域が 32rem より狭い場合）は、最初の測定で文をボタンの上へ移し、ボタンが文の高さと間の分だけ下へ動く。
  - 横に並べる配置では、文の領域の最小の高さをボタンの高さ（`--control-height`）にし、文を縦の中央に置く。文がボタンの高さを超えるまで、行の高さは変わらない。縦に積む配置では、文の領域が表示されている間（`notice` の要素がある間）、文が画面に見えるかに関係なく、文とボタンの間を 0.75rem（12px）空ける（flex の `gap`。main と同じ）。PR #93 の以前の版は、文が見える間だけ間を空け（`mt-3`、`mb-3`）、間は文が現れた後の 2 回目の描画で付いた。Chromium では、貼り付いていない縦に積む配置でスクロールの範囲の末尾まで見ている間に、押している保存のボタンが間の分だけ上へ動き、押した操作が失われた（PR #93 の独立レビュー M2。1280×600 で領域を 400px にした Record Create と Record Edit、ルートの文字の大きさが 16px と 20px の 16 回のうち 13 回で 12px か 15px。スクロールの位置は、間が付いた描画で 230 から 242 へ進んだ。間を付けない場合、間を一定にした場合、フォームの後ろの要素を `overflow-anchor: none` にした場合、会社名の入力欄からフォーカスを外した場合は、16 回のうち 16 回で 0px。WebKit はすべて 0px。scroll anchoring が、間が付く描画でフォームの後ろの要素を基準に選び、その要素が間の分だけ下がったためと推測している）。
  - 計測（Item 50。保存のボタンの中央と高さの 85% の位置を押している間に、会社名の重複か、確かめられなかった結果が届く）：Record Create と Record Edit の 64 回で、ボタンは 0px 動き、離した位置がボタンの外になったのは 0 回（393px と 412px の mobile と webkit-mobile、1280px の desktop と webkit。1280px のうち、領域が画面の下に貼り付いていたのは webkit の Record Edit の 4 回）。検品（`pages-data-management-forms.spec.ts`）は、desktop と webkit で 393×852、1280×900（フォームの末尾まで見えている）、1280×600（貼り付いている）を、mobile と webkit-mobile で端末の幅を確かめる。1280×600 で領域を 400px にし、スクロールの範囲の末尾まで見ている場合（貼り付いていない縦に積む配置。ルートの文字の大きさが 16px と 20px）は、4 つの project で確かめる。
- 画面の幅が 640px より狭い場合は、ボタンの文字を折り返さず（`whitespace-nowrap`）、幅を広げて並べ、収まらないボタンを次の行に送る。

固定した操作ボタン（`sticky`）：

- 画面の幅が 640px 以上（`STICKY_QUERY`、`(min-width: 40rem)`）のときだけ、スクロールの領域の下に固定する。狭い画面では、理由の文と折り返したボタンが画面の多くを覆うため、フォームの末尾に置く。
- 固定する間は、最も近いスクロールの領域（`AppShellMain` の main など）の `scroll-padding-bottom` に、操作ボタンの高さと 16px を設定する。フォーカスした入力欄、エラー、理由の一覧からの移動先が、固定した操作ボタンの下に隠れない。1 つのスクロールの領域に 1 つまで置く。通知（Toast）の表示中は、この値と、スクロールの領域の通知の並びの分の余白（`--toast-scroll-padding`。[Toast](../components/toast.md)）の大きい方を使う。
- 下の余白に Safe Area（`--app-safe-bottom`）を含める。
- タッチ操作の端末（`pointer: coarse`）で文字の入力欄にフォーカスがある間は、固定を解除する（`data-typing`）。ソフトウェアキーボードの上に固定の領域を残さない。固定を解除しても、フォームの末尾の位置は変わらない。

### 保存できない理由

`SaveBlockerNotice` は、保存ボタンが押せない理由を、操作ボタンの近くに示す。`id` を保存ボタンの `aria-describedby` に渡す。

| 状態 | 表示 |
| --- | --- |
| 未入力・入力の途中の項目がある（`missing`、`incomplete`） | 「あと N 項目を入力すると保存できます」 |
| エラーを表示している項目がある（`invalid`） | 「N 項目に修正が必要です」。未入力の項目もあれば「未入力の項目が N つ、修正が必要な項目が N つあります」 |
| 非同期の検証ができなかった項目がある（`check-failed`） | 「{項目の名前}を確かめられませんでした。確かめ直すと{goal}」。未入力や修正が必要な項目と同時の場合は、件数の文の後に「{項目の名前}を確かめられませんでした」 |
| 非同期の検証の結果を待っている（`checking`） | 画面には示さない（その項目の入力欄の中の Loading で示す）。支援技術にだけ「{項目の名前}を確認しています」を伝える（`sr-only`）。ほかの理由がある間は、ほかの理由を示す |
| 変更のない編集のフォーム（`unchanged`） | 画面には示さない。支援技術にだけ「変更がありません。変更すると保存できます」を伝える（`sr-only`） |
| 保存の結果が不明（`reason="unknown"`） | 「保存されたかを確かめると{goal}」（画面に示す）。項目の理由は示さない |
| 保存中（`reason="submitting"`） | 画面には示さない（保存ボタンの Loading で示す）。支援技術にだけ「保存しています」を伝える（`sr-only`） |
| IME の変換中（`reason="composing"`） | 画面には示さない。支援技術にだけ「文字を変換しています。確定すると、入力した値を確かめます」を伝える（`sr-only`） |
| 理由がない | 何も表示しない。要素は残し、`aria-describedby` の参照先を保つ |
| `hidden` | 理由を示さない（`reason` の文は示す） |

- Focusable Disabled の保存ボタンの `aria-describedby` の参照先を空にしない。項目の理由がなく、保存の結果が不明、保存中、変換中のために押せない場合は、`reason` を渡す（例：`reason={form.status === "unknown" ? "unknown" : form.submitting ? "submitting" : form.composing ? "composing" : undefined}`）。以前は `hidden={form.submitting || form.composing}` で理由を消していたため、結果が不明の間と保存中に、保存ボタンの説明が空になっていた（検品：「edit with an unknown result: the focusable disabled save button is described by the reason and does not save」）。`hidden` は互換のため残す。確定した仕様（変換中は理由を画面に示さない）は変えず、支援技術への説明だけを加えた（検品：「IME composition is not validated and blocks saving until committed」は、画面の文がないことと、保存ボタンの説明を確かめる）。変更の記録：`reason` は追加の API。代替案（製品が別の要素に文を書き、`aria-describedby` に複数の id を渡す）は、製品ごとに文と参照がずれるため標準にしない。

- 文は上の表の順に 1 つだけ示す。「保存できます」の部分は `goal` で変える（ステップでは「次へ進めます」）。
- `locale="en"` の文では、項目の名前を文の途中に置く形にする。先頭だけが大文字の名前は小文字にし、the を付ける（"Could not check the number of users. Check again and you can save"）。略語の名前（"URL"）はそのまま。form-state の既定の英語の文と同じ規則。以前は "Could not check Number of users" だった。
- 確認中を画面に示さない理由（Item 43）：確認の結果は通信の後に届く。画面に示した行が、結果が届いたときに消えると、ボタンの上に理由を置く配置（`FormActions` の幅が 32rem 未満）で保存ボタンが 21px 上へ動き、ボタンの下側を押していた操作が失われた。確認中は、項目の入力欄の中の Loading で示す（[forms.md](../components/forms.md) のエラー）。確認の結果が保存できない理由になる場合（重複、確かめられなかった）は、これまでどおり行が現れる。行が現れても、ボタンは動かない（上の「操作ボタン」。Item 50）。
- `detail` と `onFocusField` を渡すと、該当する項目へ移動するボタンを置く。理由の項目が `detailLimit`（既定 3）以下なら項目ごとに並べ（「会社名（未入力）」「顧客コード（確認できなかった）」）、超える場合は「最初の項目（会社名）へ移動」だけを置く。修正が必要な項目、確認できなかった項目、未入力と入力の途中の項目の順に並べる。
- `DialogFooter` と `SheetFooter` に置いた理由の文は、640px 未満の幅でも 1 行を占め、ボタンはその下の行に並ぶ（Item 50。PR #119 のレビューの M1）。下端は、640px 未満で子をボタンの行に均等の幅で並べる（`*:flex-1`）。以前は理由の文もボタンの行に入り、ボタンが文の高さまで伸びた（エラーがなくても 63〜126px）。文が変わるとボタンの高さと位置が変わり、顧客の連絡先の Sheet では、キャンセルの上端が 15px か 36px 動き、高さの 20% の位置のタッチのタップが 4 回のうち 3 回失われた（mobile と webkit-mobile、日本語と英語）。見える文がない間は、理由の文は行を作らない（空の行と行の間隔を残さない。支援技術に伝える文は残る）。
  - 指定は `SaveBlockerNotice` が持つ（下端の直下の理由の文を、`:is(下端)>理由の文` のセレクターで指定する）。理由の文の `className` に渡す `basis-full` は、下端の `*:flex-1`（`:is(.\*\:flex-1>*)`）と詳細度が同じで、Tailwind がバリアントの付いたクラスを後に出力するため効かない。`DialogFooter` と `SheetFooter` には置かない（ui の部品は、パターンの部品を知らない）。
- `holdWhilePressed`（Item 50）：中央に置く Dialog と、下端に付く Sheet で、押している間に行の数が変わりうる理由の文に指定する。対象は、理由の文を下端（`DialogFooter`、`SheetFooter`）か本文に置き、下端のボタンを押した時点（`pointerdown` の後の Blur）で項目の規則のエラーが現れる場合。エラーが現れると、文は「あと N 項目を入力すると…」から「…修正が必要…」に変わり、行の数が変わる。中央に置く Dialog は高さの変化の半分だけ、下端に付く Sheet は変化の分だけ、押しているキャンセルが動く（計測：Create & Edit の担当者の追加の Dialog で 10〜42.5px、4 つの project のすべて。顧客の連絡先の Sheet で 15〜36px、mobile と webkit-mobile。Member Management の招待の Dialog で 9.2〜11.5px、Dialog が画面の高さの上限より低い場合）。離した位置がボタンの外になると、押した操作が失われる。
  - 保つのは、見えている文だけ：要約の文（項目の数の文と、保存の結果が不明の文）と、`detail` の項目のボタンの見える文（項目、順序、項目名と種類）。同じ下端のボタンを主ボタンで押した時点（`pointerdown`）の文を示し続ける。
  - 理由の文の中のボタン（`detail` の項目のボタンと「最初の項目へ移動」）の押下でも保つ。入力の直後に項目のボタンを押すと、押した時点の Blur で種類が「入力の途中」から「修正が必要」に変わる。以前は項目のボタンの押下では保たず、Member Management の招待の Dialog（英語、393x1000）では、項目のボタンの行が変わって押したボタンが動き、ロールとメールアドレスの項目のボタンへの押下が、4 つの project のすべてで項目のボタンの一覧（`ul`）に届いた（フォーカスは移らない。マウスとタップ、8 回のうち 8 回）。project の大きさでは、webkit-mobile の日本語と英語で 4 回のうち 4 回、ほかの 12 回は届いた（検品の試作、PR #119 の後の main と同じ押下の処理）。
  - 終わり（マウスとペン）：`pointerup`、`pointercancel`、`lostpointercapture` の早いもの（`click` は待たない。ボタンの外で離した場合も、その時点で今の文を示す）。ペン（`pointerType` が `pen`）はマウスと同じに扱い、`click` まで保つのは `pointerType` が `touch` の場合だけ。ペンのタップで、互換の `mousedown` と `click` が `pointerup` の後に届くブラウザーがあれば、そこではタッチの以前（`pointerup` で終えた場合）と同じく、文が変わった後の配置で当たり判定をする（確かめていない。検品の環境にペンの入力の再現がない）。マウスでは、入力欄の Blur は `mousedown`（`pointerdown` の直後）で起きる。`click` で終えるのはタッチの保持だけで、マウスで押している間の `click`（キーボードで項目のボタンを押した場合）では終えない。
  - 終わり（タッチ）：指を離した後の `click`。タッチのタップでは、イベントは `pointerdown`、`pointerup`、`touchend`、互換の `mousedown`（ここで Blur）、`mouseup`、`click` の順に届き（Chromium と WebKit）、`mouseup` は Blur の後の配置で当たり判定をする。以前は `pointerup` で終えていたため、タッチでは文を保たなかった（36 回のタップで 0 回。PR #119 のレビューの M1）。`click` が続かない場合（長押し、取り消し）は、`pointercancel` か、離してから 1 秒で終える。1 秒は、ダブルタップの拡大のために `click` を 300〜350ms 遅らせるブラウザーでも、`click` の前に終わらない長さ（計測では、`click` は `pointerup` の 10〜15ms 後）。
  - `click` の前に次の押下が始まった場合（`click` が続かなかったタップの後）は、保持をその押下の終わり（その押下の種類の終わり：マウスとペンは `pointerup`、タッチは `click`）まで続け、文を変えない。1 秒の上限は止め、その押下を離した時点から数え直す。以前は次の `pointerdown` で保持を終えたため、その押下の下で文が変わった（PR #119 の差分のレビュー：`click` が続かないキャンセルのタップの 300ms 後に、英語の招待の Dialog でメールアドレスの項目のボタンをタップすると、種類が「needs correction」に変わって項目のボタンの行が変わり、`click` がロールの項目のボタンに届いた。2 回のうち 2 回。`click` が続かないタップは `touchend` の `preventDefault`、文の変化はキャンセルの `pointerdown` での Blur で、どちらも検品のスクリプトで起こした。実際の操作で `click` が続かないタップの間に文が変わるかは確かめていない）。
  - キーボードの操作は保たない。Tab でボタンへ移った時点で Blur が起き、押す前に文が変わるため、キーボードの押下の間に保つ文の変化はない。このため検品では確かめられない（Space の押下で保つように変えても、検品は通る）。保持を `pointerdown` だけで始めるコードで守る。
  - 押した時点では DOM に何も書かない（再描画もしない）。押している間に文が変わったときだけ、その描画で押した時点の文を示す（`data-held`）。WebKit は、押している間の DOM の変更の後のレイアウトで、文書のスクロール位置を変えることがある（PR #115 のレビュー）。
  - 支援技術に伝える文は保たない。要約の文は、見える文を `aria-hidden` にし、今の文を `sr-only` で置く（保存ボタンの `aria-describedby` の参照先）。`detail` の項目のボタンは、見える項目名と種類を `aria-hidden` にし、今の項目名と種類を `sr-only` で置く（ボタンの名前。1 回だけ読まれる）。保つ間と保たない間で DOM の形を変えないため、押していない間も同じ形にする。
  - 保持で示しているだけの項目のボタンは、押されると今の状態で動く：今も理由の項目なら、その項目へ移動する。理由でなくなった項目は何もしない（`aria-disabled`。今の種類がないため、名前も見える文と同じ押した時点の項目名と種類。例：「ロール （未入力）」）。「最初の項目へ移動」は、今の最初の項目へ移動する。保持の間に項目のボタンが押されるのは、項目のボタン自身の押下（押した時点の Blur で文が変わる）、キーボードで押した場合、`click` が続かなかったタップの後の次の押下（保持はその押下の終わりまで続く。上の「終わり」）。
  - 項目のエラー（ラベルの行の短い文、入力欄の中のアイコン、入力欄の説明の全文）と、保存ボタンを押せるかは、決して保たない。Blur の時点で変わる。
  - `FormActions` の中では指定しない（`FormActions` は、文をボタンの下か横に置き、押している間は文の領域を低くしない。上の「操作ボタン」）。
  - Member Management の招待の Dialog（registry）は指定する（PR #119 のレビューの L1）。理由の文は本文（`DialogBody`）に置き、`detail` がある。Dialog が画面の高さの上限より低い場合（例：393x1000、412x1000）に、キャンセルを押した時点のメールアドレスの Blur で理由の文の高さが変わり、キャンセルが動いた（計測、指定の前：日本語は要約の文が 1 行から 2 行になり 9.2〜10.5px。412x915 で 9.2px、393x1000、412x1000、412x1200 で 10.5px。英語は要約の文が 2 行から 1 行になるが、種類が「修正が必要」に変わって項目のボタンが 1 行から 2 行になり 11.5px。要約の文だけを保つと、英語では 2 行の要約の文と 2 行の項目のボタンが重なり、22px 動く）。4 つの project の大きさでは、Dialog が上限に達していて動かなかった。
- 変更のない編集のフォームで、押せない理由を画面に足さない方式は、v0.1 でも維持する（[create-and-edit.md](create-and-edit.md) の「変更のない編集のフォーム」）。

### 検証

保存ボタンの有効と無効、検証のタイミング、Enter による送信、Focusable Disabled は [create-and-edit.md](create-and-edit.md) の仕様にそろえる。

## アンチパターン

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| 空いた幅を埋めるために 2 列にする | 関係のない項目が並び、読む順序がわからなくなる | 1 列。関係の強い項目だけ `FormRow` |
| 画面の幅だけで列を切り替える | Sheet や狭い領域の中で項目がつぶれる | 置かれた領域の幅で切り替える（`FormRow`） |
| `order` で視覚の順序を入れ替える | キーボードと読み上げの順序が視覚と一致しない | DOM の順序で並べる |
| プレースホルダーをラベルの代わりにする | 入力を始めると、何の欄かわからなくなる | ラベルを上に置く |
| 必須を色だけで示す | 色を区別できない利用者に伝わらない | 「任意」か `*` と凡例 |
| 項目ごとに Card で囲む、区切り線を多く引く | 区切りが多く、関係がわかりにくい | 余白と Section の見出し |
| 条件で不要になった項目を表示したままにする | 判断と入力の負荷が増える | `active` で表示しない |
| 表示していない項目の値を消す、または送信する | 条件を戻したときに入力が失われる。不要な値を送る | 値を残し、送信と検証から除く |
| 遅れて届いた自動補完で、利用者の修正を上書きする | 入力した値が失われる | `captureEdits` と `applyAutofill` |
| 変更のない編集のフォームに、押せない理由の文を画面に足す | 見ればわかることを示し、画面の情報が増える | `unchanged` で支援技術にだけ伝える |
| 金額や契約の条件を初期値で選ぶ | 意図しない契約や請求になる | 未選択から始める |
| 狭い画面で操作ボタンを固定する | 入力欄とエラーが隠れる | 640px より狭い画面では末尾に置く（`FormActions`） |

## 状態管理

- `FormRow` は状態を持たない。
- `FormActions` は、タッチ操作の端末での入力中かどうか（`typing`）と、理由の文の置き方（文とボタンの順序、揃える端。上の「操作ボタン」）だけを持つ。押している間に文の領域を低くしないための高さは、描画の状態ではなく、文の領域の inline の `min-height`（押す前に書く、領域の自身の高さ。測るときは inline の値を外して高さを読み、同じ処理の中で、読んだ高さを書き直す。CSS の最小の高さにある間は書かない。押している間は書き直さず、離した後の `click` の後に合わせ直す）で保つ。
- `SaveBlockerNotice` の `holdWhilePressed` は、押した時点の文を ref に控える（描画の状態にしない。押した時点では再描画せず、DOM に何も書かない）。押している間に文が変わったときだけ、その描画で控えた文を示す。保持の終わり（マウスとペンは離した時点、タッチはタップの後の `click`。`click` の前に次の押下が始まれば、その押下の終わり。上の「保存できない理由」）では、示していた文が今の文と違う場合だけ描き直す。支援技術に伝える文は、いつも今の文。
- 項目の表示の条件、値、エラーは `useFormState` が持つ（`isActive`、`values`、`error`）。表示の条件は描画のたびに現在の値から計算する。

## アクセシビリティ

- ラベルと入力欄、説明、エラーの関連付けは Field が行う（`aria-describedby`、`aria-invalid`）。
- 行にまとめた項目は FieldSet と FieldLegend で囲み、まとまりの名前を伝える。凡例を見せない場合は `className="sr-only"`。
- 必須の項目には `required` を付ける。`*` は読み上げない（`aria-hidden`）。「任意」はラベルの一部として読み上げられる。
- 視覚の順序、DOM の順序、Tab の順序を一致させる。
- `SaveBlockerNotice` の id を保存ボタンの `aria-describedby` に渡し、押せない理由をボタンの説明にする。保存ボタンは Focusable Disabled（`focusableWhenDisabled`、`aria-disabled="true"`）にし、無効の間も Tab で移って理由を聞けるようにする（[create-and-edit.md](create-and-edit.md#focusable-disabled)）。
- `focusFormControl(id)` は、id の要素がフォーカスを受けない部品では、次の操作部品にフォーカスを移す。フォーカスの後に、操作部品を画面の中央へスクロールする。フォーカスが移った場合に `true` を返す。
  - Checkbox と Switch（id が隠れた input に付く）：同じ Field の操作部品（`role="checkbox"`、`role="switch"`、`role="radio"`）。
  - フォーカスを受ける要素（入力欄、日付の入力欄、Select と Combobox のトリガー、`tabindex` を付けたまとまり）：その要素。
  - フォーカスを受けない要素：中の操作できる部品（無効、`aria-disabled`、`aria-hidden` を除く）。Radio Group（id がグループの要素 `role="radiogroup"` か、選択肢を囲む要素に付く）では、選ばれている選択肢、なければ最初の選べる選択肢（Tab キーでグループに入ったときと同じ選択肢）。Checkbox を並べたまとまりなどでは、最初の操作できる部品。以前はその要素に `focus()` を呼ぶだけで、フォーカスは移らなかった（Member Management の招待のロール：ロールの項目のボタンと、ロールだけが足りない状態の Enter での送信。Multi-step Registration のプランと契約期間：契約の内容の手順での Enter での送信）。選ばれている選択肢へ移るのは、サーバーのエラーで、選ばれている選択肢の項目が理由に残るとき（Multi-step Registration：ページを開いた後でサーバーが提供しなくなったプランで登録すると、サーバーはプランの項目のエラーを返し、画面は契約の内容の手順へ戻る。プランは選ばれたままで、Enter での送信はそのプランへフォーカスを移す）。無効の選択肢を飛ばすのは、たとえば管理者が開いた招待（最初のロールの所有者は選べないため、管理者のロールへ移る。所有者が開くと、5 つのロールはすべて選べる）。
- 固定した操作ボタンは、`scroll-padding-bottom` でフォーカスした要素を隠さない。

## 製品側の責務

- 項目の選び方、順序、まとまりの見出し。
- 表示の条件（`active`）と、条件で必須が変わる項目の規則。
- 自動補完の API と、補完を始める条件。
- 入力欄の id の決め方（`focusFormControl` に渡す id と、`blockers` の項目名の対応）。
- ラベルを左に置く場合のレイアウト（部品を用意していない）。

## 実装例

```tsx
const form = useFormState<BillingValues>({
  initialValues,
  fields: {
    lastName: { label: "姓", required: true },
    firstName: { label: "名", required: true },
    delivery: { label: "送付の方法", required: true },
    email: { label: "送付先のメールアドレス", required: true, active: (v) => v.delivery === "email" },
    zip: { label: "郵便番号", required: true, active: (v) => v.delivery === "post" },
    // …
  },
})
const id = (n: keyof BillingValues) => `billing-${n}`

<PageLayout width="focused">
  <form noValidate onSubmit={(e) => void save(e)} onKeyDown={(e) => submitOnEnter(e, save)} className="flex flex-col gap-8">
    <p className="text-ui text-muted-foreground">「任意」と書かれていない項目は必須です。</p>
    <SectionStack>
      <Section>
        <SectionHeader><SectionTitle>宛名</SectionTitle></SectionHeader>
        <FieldSet>
          <FieldLegend variant="label">氏名</FieldLegend>
          <FormRow>
            <Field invalid={!!form.error("lastName")}>
              <FieldLabel>姓</FieldLabel>
              <Input {...form.inputProps("lastName")} id={id("lastName")} autoComplete="family-name" />
              {form.error("lastName") && <FieldError>{form.error("lastName")}</FieldError>}
            </Field>
            <Field invalid={!!form.error("firstName")}>…</Field>
          </FormRow>
        </FieldSet>
      </Section>
      <Section>
        <SectionHeader><SectionTitle>送付先</SectionTitle></SectionHeader>
        <FieldGroup>
          <Field>
            <FieldLabel>送付の方法</FieldLabel>
            <Select items={deliveries} value={form.values.delivery} onValueChange={(v) => form.setValue("delivery", v, { commit: true })}>…</Select>
          </Field>
          {form.isActive("email") && <Field invalid={!!form.error("email")}>…</Field>}
        </FieldGroup>
      </Section>
    </SectionStack>
    <FormActions sticky notice={<SaveBlockerNotice id="billing-notice" blockers={form.blockers} reason={form.composing ? "composing" : undefined} />}>
      <Button type="button" variant="secondary" onClick={cancel}>キャンセル</Button>
      <Button type="submit" disabled={!form.canSubmit} focusableWhenDisabled aria-describedby="billing-notice">請求先を登録</Button>
    </FormActions>
  </form>
</PageLayout>
```

プレビュー：`#/form-layout`、`#/forms-app?page=customer-new`（固定した操作ボタン）。
