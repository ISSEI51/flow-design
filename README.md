# Flow Design

Registry & Gallery の共通基盤（Phase 1）の契約は [foundation.md](docs/web/registry-gallery/foundation.md) に記録しています。公式サイトと Registry v0.1.0（2026-12-08）、v0.1.1（2026-12-14）、v0.1.2（2026-12-23）、v0.1.3（2026-12-24）、v0.1.4（2026-12-25）、v0.1.5（2026-12-25）、v0.2.0（2026-12-25）、v0.2.1（2026-12-27）、v0.2.2（2026-12-27）、v0.2.3（2026-12-27）は公開済みです。その後の版と公開日は [GitHub Releases](https://github.com/ISSEI51/flow-design/releases) に記載しています。

**Design the journey, not just the interface.**

A design philosophy for effortless understanding and intuitive interaction.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/journey-dark.svg">
  <img alt="目的（達成したいことがある）から、理解（状況が抵抗なく頭に入る）、判断（次に何をするか迷わない）、行動（自然に操作できる）を経て、ゴール（目的を達成する）へ進む流れ" src="docs/diagrams/journey-light.svg">
</picture>

画面ではなく、目的からゴールまでをデザインする。ユーザーは画面を見るためではなく、目的を達成するためにソフトウェアを使うからである。

## デザイン思想

デザインとは、複雑さを設計者が引き受け、ユーザーには自然な理解・判断・行動を提供することである。

目指すのは、情報が抵抗なく頭に入り、迷うことなく行動でき、自然に目的を達成できる体験である。

シンプルさは、情報や機能を削ることではない。理解と目的達成に必要な負荷を削ることである。要素を減らすかどうかは、目的達成までの総負荷が減るかどうかで判断する。

機能性だけでなく、美しさと心地よさも追求する。

この思想は、特定のプロダクト、フレームワーク、AI エージェントに依存しない。

## 8つの設計原則

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/principles-dark.svg">
  <img alt="8つの設計原則の関係。01「考えなくてもわかる」が目指すことであり、02から07がそれを支える。構造をつくる原則として02「すべてに理由がある」と03「考える順に並べる」、伝え方を整える原則として04「意味のない要素を置かない」と05「普段の言葉で伝える」、操作を軽くする原則として06「慣れた形と言葉を使う」と07「少ない負荷で目的に届く」がある。08「必要なものは削らない」は、02から07の減らしすぎを防ぐ。" src="docs/diagrams/principles-light.svg">
</picture>

### 01 考えなくてもわかる

Cognitive Ease（認知負荷の最小化）

理解、探索、判断、記憶に必要な負荷を最小にする。ユーザーにソフトウェアの使い方を学ばせない。減らすのは情報の量ではなく、理解に必要な労力である。必要な情報は、必要なときに示す。

### 02 すべてに理由がある

Logic（論理性）

すべての設計判断に理由を持たせる。構造は、情報どうしの関係から決める。起点はコンポーネントではなく、ユーザーの目的である。システム内部の構造を、そのまま画面に出さない。

### 03 考える順に並べる

Flow（理解と行動の流れ）

目的からゴールまでの体験全体を設計する。情報を並べるのではなく理解する順序を設計し、ユーザーが考える順序と情報を示す順序を一致させる。体験にはストーリーを持たせる。スクロールを無理に減らすより、自然な情報の流れを優先する。

### 04 意味のない要素を置かない

Semantic Economy（意味の経済性）

見ればわかることを文章で説明しない。見出しと説明文で同じ意味を繰り返さない。理解、判断、行動、美しさのいずれにも役立たない装飾、アイコン、バッジ、カードは置かない。

ただし、必要な説明と、アクセシビリティのための重複は残す。

情報を正確にすることと、利用者が理解しやすくすることは、必ずしも一致しない。すべての条件や例外を書き添えると、文言は正確になるが、読む量が増え、判断に必要な情報が埋もれる。文言を置くかどうかは、その文言が利用者の判断、行動、失敗からの回復を変えるかで決める。

- 毎回の判断に必要な文言は、常に表示する。
- 特定の状態（比べられない、権限がない、データが足りない、結果がわからない）でだけ判断を変える文言は、その状態のときだけ表示する。
- 一部の利用者だけが判断に使う補足は、文脈の近くで開ける詳細にする。
- 見出し、選択中の値、単位、図表、操作の結果からわかることは、文章で繰り返さない。判断を変えない文言は、Tooltip や情報のアイコンへ移さずに削除する。

軽微な誤解を防ぐための説明が、すべての利用者の読む負荷を増やす場合は、その説明を省く。たとえば、月を選んで前月と比べる画面に、月ごとに日数が異なることを毎回書き添えない。

### 05 普段の言葉で伝える

Linguistic Clarity（言葉の明快さ）

ユーザーが普段使う言葉を選び、難しい熟語、一般的でない言葉、不要な英語や略語を避ける。文字数の短さより、わかりやすさを優先する。一方で、対象ユーザーが共通して理解している専門用語は積極的に使う。ボタンには、押した結果がわかる名前を付ける。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/wording-dark.svg">
  <img alt="原則04と05の例。避ける：見出し「顧客管理」の下に「顧客情報を管理できます。」と書く。使う：見出し「顧客管理」だけにする。言葉の言い換え：事業概況は事業の状況に、検索条件の初期化は条件をリセットに、対象レコードが存在しませんはデータがありませんにする。" src="docs/diagrams/wording-light.svg">
</picture>

### 06 慣れた形と言葉を使う

Familiarity（共通認識）

すでに広く知られているアイコン、操作のパターン、言葉を活用し、独自の操作方法を不用意に持ち込まない。同じ意味には、同じ表現を使う。初めて使う人でも直感的に操作できることを重視する。

### 07 少ない負荷で目的に届く

Interaction Efficiency（操作効率）

クリック、画面の移動、入力、待ち時間、覚えておくことを減らす。よく使う機能には、すぐにたどり着けるようにする。優先するのはクリック数そのものではなく、目的達成までの総負荷を減らすことである。

ただし、重大な操作には、誤操作を防ぐために必要な手順を残す。

### 08 必要なものは削らない

Functional Integrity（機能的完全性）

02〜07 は、要素や手順を減らす方向に働く。この原則は、減らしすぎを防ぐためにある。

美しさやシンプルさのために、必要な機能を削除しない。安全性、実用性、アクセシビリティを犠牲にしない。情報や操作を隠すことで、かえって負荷を増やさない。

文言を減らすときも、次の情報は、必要な場面で必ず示す。省いてよいのは、誤解しても判断や結果が変わらない軽微な説明だけである。

- 重要な操作の結果（保存、送信、削除の成否、結果がわからない状態、もう一度実行してよいか）
- 権限（操作できない理由と、回復の方法）
- 金額と、課金や契約への影響
- データの完全性（対象、件数、部分的な成功、取り消せないこと）
- 安全と、法令や契約で求められる表示
- アクセシビリティ（操作の名前、状態、代替テキスト）
- 判断を変える条件と、重大な誤解を防ぐための説明

### 04 と 08 の判断：常に表示する文言

文言ごとに、上から順に確かめる。

| | 問い | はい | いいえ |
| --- | --- | --- | --- |
| 1 | なくなると、利用者の判断、行動、失敗からの回復が変わるか | 2 へ | 削除する（Tooltip にも移さない） |
| 2 | 判断を変えるのは、特定の状態のときだけか | その状態のときだけ表示する | 3 へ |
| 3 | 判断に使うのは、一部の利用者だけか | 文脈の近くで開ける詳細にする | 常に表示する |

結果、権限、金額、データ、安全、法令や契約、アクセシビリティに関わる文言は、1 で「いいえ」にしない。2 と 3 で表示する場面を決める。

| する | しない |
| --- | --- |
| 選んだ期間、比較の相手、単位、差を示す | 月を選んで比べる画面に「比較の方式：暦の期間」を重ねる |
| 比べられない場合に、理由と、条件を変える方法を示す | 月ごとに日数が違うことを、判断が変わらない場面でも毎回書く |
| 適用中の条件を、解除の操作とともに示す | 何も絞り込んでいないときに「絞り込みなし」と書く |
| 鮮度が判断を変える場合に、集計の時刻を示す | 確定した過去の期間に、集計の時刻を常に添える |
| 取り込みの失敗の原因と対処、件数、部分的な成功を示す | 正常な処理の内部の手順を逐一説明する |
| 操作できない理由と回復の方法を、支援技術にも伝える | 文章を減らすために、警告や操作の名前まで消す |
| 判断を変えない説明は削除する | 判断を変えない説明を Tooltip や情報のアイコンへ移して残す |

## 8つの美的基準

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/visual-language-dark.svg">
  <img alt="8つの美的基準の一覧。01 静けさと上品さ、02 豊かな余白、03 区切りは余白から、04 大胆な文字の強弱、05 柔らかな形、06 意図のある色、07 リズムとバランス、08 自然な動き。" src="docs/diagrams/visual-language-light.svg">
</picture>

### 01 静けさと上品さ

Quiet Elegance

派手な装飾ではなく、秩序、調和、細部の精度によって美しさをつくる。

### 02 豊かな余白

Whitespace

情報の関係、まとまり、階層を、まず余白で表す。そのための余白を惜しまない。

### 03 区切りは余白から

Spatial Organization

情報を区切る手段は、余白 → 文字の階層 → 細い線 → 背景色 → カード・コンテナの順に検討する。カードは禁止しないが、使う理由を求める。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/layout-dark.svg">
  <img alt="避ける例：アイコンとバッジの付いた同じ形のカードを、3列2行の均一なグリッドで並べた画面。使う例：大きな見出しの下に、余白と文字の大きさの差で2つのまとまりを分け、まとまりの間には細い線を1本だけ引いた画面。" src="docs/diagrams/layout-light.svg">
</picture>

### 04 大胆な文字の強弱

Bold Typography

重要度に応じて文字の大きさに大胆な差を付け、すべてを同じように強調しない。

### 05 柔らかな形

Soft Geometry

柔らかな角丸を好む。ただし過剰に丸めず、要素の役割と大きさに合わせて調整する。

### 06 意図のある色

Intentional Color

ブランドカラーや意味のある色を積極的に使う。色ごとの役割を明確にし、画面全体の静けさを保つ。

### 07 リズムとバランス

Rhythm & Balance

整列、余白、強弱、比率で視覚的なリズムをつくる。同じ形のカードを均一に並べない。

### 08 自然な動き

Natural Motion

動きは状態の変化や位置の関係を伝えるために使い、操作を妨げない。動きを減らすアクセシビリティ設定にも対応する。

## 8つの設計ステップ

見た目から始めず、目的から順に決めていく。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/process-dark.svg">
  <img alt="8つの設計ステップ。知る：01 目的、02 ユーザー。設計する：03 構造、04 順序、05 操作、06 見た目。つくる：07 実装。確かめる：08 確認。確認の結果に応じて、必要なステップへ戻って直す。" src="docs/diagrams/process-light.svg">
</picture>

| | ステップ | すること |
| --- | --- | --- |
| 01 | 目的 | ユーザーの目的を定義する。 |
| 02 | ユーザー | ユーザーの知識、経験、置かれた状況を理解する。 |
| 03 | 構造 | 必要な情報と、その関係を整理する。 |
| 04 | 順序 | 理解・判断・行動の順序を設計する。 |
| 05 | 操作 | 操作と状態の移り変わりを設計する。 |
| 06 | 見た目 | 余白、文字、色、形、動きを設計する。 |
| 07 | 実装 | 01〜06 で決めたことを実装する。 |
| 08 | 確認 | 実際にできあがったものを確認し、改善する。 |

## 11の避けるべきパターン

| | パターン | 反する原則・基準 |
| --- | --- | --- |
| 01 | あらゆる情報をカードで囲む | 基準 03 区切りは余白から |
| 02 | 意味の薄いバッジやアイコンを多用する | 原則 04 意味のない要素を置かない |
| 03 | 理由なくグラデーションや影を使う | 原則 02 すべてに理由がある<br>基準 01 静けさと上品さ |
| 04 | 見出しと同じ意味の説明文を添える | 原則 04 意味のない要素を置かない |
| 05 | 簡単なことを難しい言葉で表す | 原則 05 普段の言葉で伝える |
| 06 | すべての情報を同じ重要度で表す | 基準 04 大胆な文字の強弱 |
| 07 | 考える順序を無視した均一なグリッドを使う | 原則 03 考える順に並べる<br>基準 07 リズムとバランス |
| 08 | 主要な機能をメニューの奥に隠す | 原則 07 少ない負荷で目的に届く |
| 09 | テンプレートやコンポーネントを起点に設計する | 原則 02 すべてに理由がある |
| 10 | シンプルさを理由に必要な機能を削る | 原則 08 必要なものは削らない |
| 11 | 操作や理解を妨げるアニメーションを使う | 基準 08 自然な動き |

## このリポジトリについて

実装・検品・レビューを始める前に、全担当は [共通の検品規約と検品失敗への対応](docs/web/pages/reference-contract.md#全件の検品)を確認する。Pages の資料内にある節だが、リポジトリ全体に適用する。検品環境、全件検品の判定、排他も同じ節に記載している。CI の台帳、変更範囲、原票と判定は [CI 検品の運用](docs/quality/ci-verification.md) に記載している。

思想、原則、デザイントークンを定め、コンポーネント（39 種、v0.1）と Patterns（27 種）を作った。Components の段階は、全体統合検品（[integration-review.md](docs/web/components/integration-review.md)）を終えて完了した。Patterns の段階は、全体の統合の検品（[Patterns Integration Review](docs/web/patterns/integration-review.md)）と最終の承認（2026-11-28）を終えて完了した。

初期の 20 種類の Reference Pages と、20 種類を 1 つの模擬のバックエンドで接続した Reference Application は、横断の検品とオーナーの最終承認を経て 2026-12-02（JST）に **Pages v0.1** として正式に確定した。[Pages Integration Review](docs/web/pages/integration-review.md#11-オーナー最終承認)

独立再レビューの Low 2 件を修正し、`3944959` の変更箇所の独立確認では新規製品指摘は 0 件だった。候補の正式全件検品は full-pair の内部 2 回とも失敗 0 件で完了した。実機（iOS Safari、Android）とスクリーンリーダー（VoiceOver、NVDA）による検品は未実施。[限定検品・追加目視と未確認範囲](docs/web/pages/integration-review-low-fixes.md)、[検品結果と先行起動の記録](docs/web/pages/integration-review.md#最終候補の正式全件検品第8回)

### ロードマップ

| | 段階 | 状態 |
| --- | --- | --- |
| 1 | Philosophy（思想、原則） | 完了 |
| 2 | Technology Stack | 完了 |
| 3 | Design Tokens v0.1 | 完了 |
| 4 | Components v0.1（39 種） | 完了 |
| 5 | Patterns v0.1（27 種。複数のコンポーネントを組み合わせた画面の型） | 完了（v0.1 確定。2026-11-28） |
| 6 | Pages（Reference Pages。Registry の第 4 層） | 完了（v0.1 確定。2026-12-02 JST。初期の 20 種類と Reference Application） |
| 7 | Registry & Gallery | 公開済み（Registry v0.1.0: 2026-12-08、v0.1.1: 2026-12-14、v0.1.2: 2026-12-23、v0.1.3: 2026-12-24、v0.1.4: 2026-12-25、v0.1.5: 2026-12-25、v0.2.0: 2026-12-25、v0.2.1: 2026-12-27、v0.2.2: 2026-12-27、v0.2.3: 2026-12-27。その後の版は [GitHub Releases](https://github.com/ISSEI51/flow-design/releases)） |
| 8 | Agent Skills | 公開済み（v0.1.0: 2026-12-23。v0.1.1 の公開日は tag `agent-skills-v0.1.1` の日付。[導入方法](docs/agent-skills/installation.md)） |
| 9 | Benchmarks | 未着手 |

Registry の版の公開前後の検品と配信手順は [Registry 公開準備](docs/web/registry-gallery/release-preparation.md)、公開済みの Registry を変更せずに公式サイトだけを更新する手順は [公式サイト単独更新](docs/web/registry-gallery/site-update.md) に記録している。

Registry は、Design Tokens、Components、Patterns、Pages の 4 つの層で構成する。Pages は第 4 層で、Components と Patterns を組み合わせた業務の画面の参照の実装である。全体は 30 種類で、初期の 20 種類（Dashboard 2、Data Management 4、Analytics 3、Workflows 2、Settings 3、Authentication & Onboarding 4、Administration 2）を先に作る。初期の 20 種類は、共有する業務モデル、模擬のバックエンド、画面の移動の契約、検品の方式（共通の基盤）の上に実装し、Reference Applicationで接続した（[Pages](docs/web/pages/overview.md)、[Pages の共通の契約](docs/web/pages/reference-contract.md)、[Pages Integration Review](docs/web/pages/integration-review.md)）。残りの 10 種類は将来の対象である。

今後、AI エージェントが再現できるデザインシステムへ発展させることを目標にしている。

### Patterns

Components が個々の UI の部品であるのに対し、Patterns はユーザーの目的を達成するための部品の組み合わせと、その判断基準である。再利用できるコードは `registry/patterns/`、資料は `docs/web/patterns/` に置く。

| グループ | 内容 | 状態 |
| --- | --- | --- |
| App Structure | App Shell、Navigation、Page Header、Page Layout、Section Layout（[app-structure.md](docs/web/patterns/app-structure.md)） | v0.1 確定 |
| Data Browsing | Search & Filter、List & Detail、Bulk Actions、View Switching、Data States（[data-browsing.md](docs/web/patterns/data-browsing.md)） | v0.1 確定 |
| Forms & Workflows | Form Layout、Create & Edit、Unsaved Changes、Confirmation、Multi-step Workflow、Import & Export（[forms-and-workflows.md](docs/web/patterns/forms-and-workflows.md)） | v0.1 確定 |
| Data Analysis | Metric Overview、Dashboard Layout、Analysis Filters、Period Comparison、Drill-down（[data-analysis.md](docs/web/patterns/data-analysis.md)） | v0.1 確定 |
| System & Account | Authentication、Settings、Onboarding、Permission States、System States、Notifications（[system-and-account.md](docs/web/patterns/system-and-account.md)） | v0.1 確定 |

Web で実装するときの技術構成は [Web 技術スタック](docs/web/stack.md)、余白・文字・色などの値は [デザイントークン v0.1](docs/web/tokens.md)、コンポーネントは [コンポーネント](docs/web/components/README.md)、画面の構造の Patterns は [App Structure](docs/web/patterns/app-structure.md)、一覧の検索と閲覧の Patterns は [Data Browsing](docs/web/patterns/data-browsing.md)、登録・編集と手続きの Patterns は [Forms & Workflows](docs/web/patterns/forms-and-workflows.md)、分析とダッシュボードの Patterns は [Data Analysis](docs/web/patterns/data-analysis.md)、認証、設定、権限、障害、通知などの共通の体験の Patterns は [System & Account](docs/web/patterns/system-and-account.md) にまとめている。Pattern をまたぐ状態の管理、hook の選び方、横断の検品、Pages への引き継ぎは [Patterns Integration Review](docs/web/patterns/integration-review.md) にまとめている。

図は [draw.io](https://www.drawio.com/) で作成している。図を変えるときは `docs/diagrams/*.drawio` を編集し、ライト用とダーク用の SVG をそこから書き出して掲載する。`.drawio` は `scripts/diagrams/gen.py`（Advanced Components の図は `gen_advanced.py`、Data Display の図は `gen_data_display.py`、App Structure の図は `gen_app_structure.py`、Data Browsing の図は `gen_data_browsing.py`、Forms & Workflows の図は `gen_forms_workflows.py`、Data Analysis の図は `gen_data_analysis.py`、System & Account の図は `gen_system_account.py` と `sa_*.py`、Patterns Integration Review の図は `gen_patterns_integration.py`、Pages の図は `gen_pages_<グループ>.py`（共通の基盤は `gen_pages_foundation.py`、Integration Review は `gen_pages_integration.py`））で生成し、`scripts/diagrams/build.sh` で SVG まで書き出せる。

Flow Design が権利を有する部分には [MIT ライセンス](LICENSE)を適用する。第三者由来の部分は [第三者通知](registry/THIRD_PARTY_NOTICES.md)を参照（Registryの導入の検品が記録した shadcn/ui の応答は [その通知](scripts/quality/shadcn-pin/THIRD_PARTY_NOTICES.md)）。Home・Gallery の掲載画像に表示される第三者要素の通知は [掲載画像の第三者通知](SOURCE_IMAGE_NOTICES.md)を参照。来歴を確認できていない素材について、MIT による利用許諾を表明するものではない。権利確認の状況は [ライセンス監査](docs/web/registry-gallery/license-audit.md)に記録している。
