# Pages Integration Review（Pages v0.1）

20 種類の Reference Pages を、1 つの模擬のバックエンドで接続した Reference Application と、20 種類の横断の検品の記録である。Pages の分類と進め方は [overview.md](overview.md)、共通の契約は [reference-contract.md](reference-contract.md) にある。

- 初期の 20 種類の Reference Pages と Reference Application は、2026-12-02（JST）のオーナー最終承認を経て **Pages v0.1 確定**。[最終承認の記録](#11-オーナー最終承認)
- 統合 PR は [#15](https://github.com/ISSEI51/flow-design/pull/15)（`fix/pages-integration → main`）。基点は `origin/main` の `57cf779ec63dcfb493e605d61c379002e2bf0ddd`（Phase 2 の 7 グループ（PR #7〜#13）と、検品の安定化（PR #14）を統合した後）
- Reference Application：`#/reference-app`（`preview/src/reference/pages/app/`）
- 検品：`preview/tests/pages-app-*.spec.ts`（`test:pages` と全件の検品に含まれる）、`preview/tests/overlay-opening-order.spec.ts`

## 1. 20 種類の Page の対応表

| グループ | Page | route の ID | Registry（`registry/pages/`） | 接続（`preview/src/reference/pages/`） | 資料 | 状態 |
| --- | --- | --- | --- | --- | --- | --- |
| Dashboard | Strategic Dashboard | `dashboard.strategic` | `dashboard/strategic-dashboard.tsx` | `dashboard/strategic-preview.tsx` | [strategic-dashboard.md](strategic-dashboard.md) | Pages v0.1 確定、Reference Application に接続 |
| | Operational Dashboard | `dashboard.operational` | `dashboard/operational-dashboard.tsx` | `dashboard/operational-preview.tsx` | [operational-dashboard.md](operational-dashboard.md) | 同上 |
| Data Management | Data List | `data.list` | `data-management/data-list.tsx` | `data-management/screens.tsx` | [data-list.md](data-list.md) | 同上 |
| | Record Detail | `data.detail` | `data-management/record-detail.tsx` | 同上 | [record-detail.md](record-detail.md) | 同上 |
| | Record Create | `data.create` | `data-management/record-create.tsx` | 同上 | [record-create.md](record-create.md) | 同上 |
| | Record Edit | `data.edit` | `data-management/record-edit.tsx` | 同上 | [record-edit.md](record-edit.md) | 同上 |
| Analytics | Analysis Overview | `analytics.overview` | `analytics/analysis-overview.tsx` | `analytics/overview-screen.tsx` | [analysis-overview.md](analysis-overview.md) | 同上 |
| | Comparison Report | `analytics.comparison` | `analytics/comparison-report.tsx` | `analytics/comparison-screen.tsx` | [comparison-report.md](comparison-report.md) | 同上 |
| | Drill-down Detail | `analytics.drill-down` | `analytics/drill-down-detail.tsx` | `analytics/drill-down-screen.tsx` | [drill-down-detail.md](drill-down-detail.md) | 同上 |
| Workflows | Multi-step Registration | `workflow.contract-registration` | `workflows/multi-step-registration.tsx` | `workflows/contract-registration-preview.tsx` | [multi-step-registration.md](multi-step-registration.md) | 同上 |
| | Import | `workflow.import` | `workflows/import.tsx` | `workflows/import-preview.tsx` | [import.md](import.md) | 同上 |
| Settings | Profile Settings | `settings.profile` | `settings/profile-settings.tsx` | `settings/settings-preview.tsx` | [profile-settings.md](profile-settings.md) | 同上 |
| | Organization Settings | `settings.organization` | `settings/organization-settings.tsx` | 同上 | [organization-settings.md](organization-settings.md) | 同上 |
| | Notification Settings | `settings.notifications` | `settings/notification-settings.tsx` | 同上 | [notification-settings.md](notification-settings.md) | 同上 |
| Authentication & Onboarding | Sign In | `auth.sign-in` | `authentication/sign-in.tsx` | `authentication/sign-in-preview.tsx` | [sign-in.md](sign-in.md) | 同上 |
| | Sign Up | `auth.sign-up` | `authentication/sign-up.tsx` | `authentication/sign-up-preview.tsx` | [sign-up.md](sign-up.md) | 同上 |
| | Account Recovery | `auth.recovery` | `authentication/account-recovery.tsx` | `authentication/account-recovery-preview.tsx` | [account-recovery.md](account-recovery.md) | 同上 |
| | Initial Setup | `auth.initial-setup` | `authentication/initial-setup.tsx` | `authentication/initial-setup-preview.tsx` | [initial-setup.md](initial-setup.md) | 同上 |
| Administration | Member Management | `admin.members` | `administration/member-management.tsx` | `administration/admin-screens.tsx` | [member-management.md](member-management.md) | 同上 |
| | Role Management | `admin.roles` | `administration/role-management.tsx` | 同上 | [role-management.md](role-management.md) | 同上 |

初期の 20 種類は 20 種類とも実装し、個別のプレビュー（`#/pages-<page>`）と Reference Application の両方から、同じ Registry の Page と同じ接続のコードを描画する。将来の対象の 10 種類（overview.md の表。10 種類目は名前が未確定）は実装していない。

### 利用している Patterns（グループごと。`registry/pages/<グループ>/` の import から）

| グループ | Patterns |
| --- | --- |
| Dashboard | access-decision、analysis-controls、analysis-period、analysis-region、browse-data、comparison、confirm-action、data-states、drill-down、job-status、metric、metric-format、page-header、page-layout、restricted-action、section-layout、service-state、system-status、table-scroll-area |
| Data Management | access-decision、access-state、browse-data、browse-query、bulk-actions、bulk-selection、confirm-action、data-states、export、form-layout、form-state、list-detail、page-header、page-layout、restricted-action、scope-guard、section-layout、system-status、table-scroll-area、unsaved-changes |
| Analytics | analysis-controls、analysis-period、analysis-query、analysis-region、browse-data、browse-query、comparison、data-states、drill-down、list-detail、metric、metric-format、page-header、page-layout、section-layout、table-scroll-area、view-switcher |
| Workflows | access-state、data-states、export、form-layout、form-state、import-mapping、import-review、job-status、page-header、page-layout、step-flow、stepper、system-status、table-scroll-area、unsaved-changes |
| Settings | access、access-state、data-states、page-header、page-layout、password-input、section-layout、setting-resolve、setting-save、setting-status、settings-layout、unsaved-changes |
| Authentication & Onboarding | app-shell、auth-feedback、auth-flow、auth-layout、form-layout、form-state、password-input、scope-guard、step-flow、stepper、unsaved-changes、verification-code-input |
| Administration | access、access-state、auth-flow、browse-data、browse-query、bulk-actions、bulk-selection、confirm-action、data-states、form-layout、form-state、list-detail、page-header、page-layout、password-input、restricted-action、scope-guard、table-scroll-area、unsaved-changes |
| Reference Application（App Shell） | app-shell、sidebar-nav、notification-center、notification-feed、notification-indicator、scope-guard、system-banner、system-status、system-status-hooks（useConnectivity、useStableIssues）、access、browse-data、getting-started と onboarding（Authentication の接続を再利用） |

## 2. Reference Application

20 種類を接続した統合プレビューは **Pages v0.1 確定**。[最終承認の記録](#11-オーナー最終承認)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-integration-app-dark.svg">
  <img alt="Reference Application の構成。1 つの模擬のバックエンドを、枠（ReferencePreview）が 20 種類の画面に渡す。認証の画面は Minimal Shell、組織の画面は App Shell（Sidebar、アカウントメニュー、通知センター、System Banner、ホームの上部の Getting Started の Checklist）で囲む。Sidebar の入口は、ホーム、業務の状況、顧客、分析、取り込み、管理（メンバー、ロール）、設定の 7 つで、20 種類すべては並べない。個別のプレビューは、同じ Page と同じ接続を、ページごとに独立した模擬のバックエンドで描画する。" src="../../diagrams/pages-integration-app-light.svg">
</picture>

| ファイル（`preview/src/reference/pages/app/`） | 内容 |
| --- | --- |
| `reference-app.tsx` | 20 種類の route の描画を、各グループの接続から集めて 1 つの `ReferencePreview` に渡す。ログインしていない状態から始める。模擬の時計は実時間に合わせて進める（取り込みのジョブの進行のため）。セッションを失った場合は再認証の画面 |
| `app-shell.tsx` | `layout`。組織への所属が必要な画面だけを Registry の App Shell で囲む。Sidebar、アカウントメニュー、通知センター、System Banner、ホームの Checklist |
| `app-notifications.tsx` | 通知センター。`useNotificationFeed` と `NotificationCenter` に `notifications.*` を接続する |
| `catalog.ts` | プレビューの一覧への登録（`reference-app`） |

### 入口と現在地

- Sidebar の入口は、業務の順序で 7 つ（ホーム、業務の状況、顧客、分析、取り込み、管理（メンバー、ロール）、設定）。20 種類すべては並べない。深い画面（詳細、登録、編集、比較、明細、契約の登録、組織と通知の設定）へは、画面の中の移動でたどり着く。
- 権限のない入口は示さない（画面の表示の判断であり、認可の代わりではない。画面と模擬の API が、要求ごとに認可を確かめる）。権限の変更の知らせ（`useAccessSignal`）で取得し直し、入口を更新する。
- ホームは、経営の指標を閲覧できる利用者は Strategic Dashboard、閲覧できない利用者は顧客の一覧、どちらもできない利用者は個人の設定（`homeDestination`）。
- 深い画面の現在地は、たどってきた入口にする（顧客の詳細と契約の登録は「顧客」、比較と明細は「分析」、設定の 3 種類は「設定」）。現在地の判定は、`layout` が受け取る `destination` で行う（契約の 12 章）。
- アカウントメニュー：所属する組織が 2 つ以上なら組織の切り替え（`setWorkspace`。未保存の変更の確認を通す。やめたら選択の表示を戻す）、プロフィール、通知の設定、ログアウト（未保存の変更を確かめてから、ログインの画面へ移り、ログアウトする）。モバイルでは Sidebar（Sheet）の下部にある。
- ログインの後の最初の画面は、個人の設定の「ログインの後に開く画面」（既定はホーム。Authentication の `destinationAfterSignIn` が、現在の権限で開けることを確かめる）。

### 通知センター

- ヘッダーの右に、未読の件数のボタンと、Sheet の通知センター（`NotificationCenter`）。取得したデータのスコープに、利用者、組織、認可の版を含める（前の組織、前の権限の通知を表示しない）。
- 新着は `notifications.subscribe`（宛先のセッションにだけ届く）。通知センターを開いている間は、新着を保留する（`holdIncoming`）。開いただけでは既読にしない。一括既読は、開始した時点の最も新しい通知（`sequence`）までに固定する。
- 通知から対象へ：移動先は `destinationForTarget`。未保存の変更の確認を通し、実際に移動したときだけ既読にする（やめた場合は未読のまま）。対象が削除されている場合は、移動先の画面が「見つかりません」と一覧へ戻る操作を示す。対象を閲覧できるかは、移動先の画面が確かめる。
- 権限の確認中は、通知の内容（顧客の名前を含む）を表示しない（`canViewContent`）。
- 通知の設定（Notification Settings）でアプリ内の配信を止めた種類の通知は、作られない（通知センターに届かない）。

### System Banner

- 製品の全体に関わる問題を 1 か所に示す：オフライン（すぐに示す）、機能ごとの障害、応答の遅れ、メンテナンス（`useStableIssues` で、短い問題を表示しない）。
- 領域ごとの影響と、操作を止めた理由は、各画面がその場所に示す（Banner と同じ文を、画面に重ねて書かない。Data List の「オフラインのため操作できません」は、無効にした操作の説明にし、操作を押したときだけ、その近くに示す）。

### Getting Started の Checklist

- ホーム（ログインの後の最初の画面）の上部にだけ置く。Authentication の接続（`useGettingStarted`、`GettingStartedPanel`、`GettingStartedReopen`）を再利用し、配置の幅と余白だけを、ホームの Page Layout の左端にそろえた（`GettingStartedPanel` の `className`）。
- 作業の完了は実際のデータから求める（ボタンは作業の画面へ移るだけで、完了にしない）。権限のない作業は示さない。非表示は完了ではない（ヘッダーに再表示の入口）。
- すべて完了した組織は、Registry の Onboarding の規則のとおり「完了しました」を 1 回示し、「閉じる」と以後は示さない（表示の状態はサーバーに保存する）。既存の組織（本社営業部）でも、最初は完了の表示が出る（判断の理由は 5 章）。
- Checklist を置くかは、取得の後に決まる（閉じた場合と、作業がない場合は置かない）。決まるまでは、ホームのページを描画したまま（ページの取得は並行して進める）、押せない読み込み中の状態にする（押せる要素を同じ大きさの Skeleton の見た目にし、`inert`。`main` に `aria-busy`）。権限の取得中は、ホームになりうる画面（事業の状況、顧客、プロフィール）で同じように扱う。Checklist が入ったときに、ページの操作を下へ動かさない（`app-shell.tsx` の `LayoutPending`）。Checklist は、枠が取得した権限を使う（別に取得すると、応答の順序によって、ホームが決まる前に Checklist の状態が決まる）。ホームが決まるまで、Sidebar の「ホーム」は、ほかの入口と同じく示さない。最初の権限の取得に失敗した場合は、どの利用者も開けるプロフィールをホームにする。

### 検証用の操作

枠の `VerificationPanel`（「検証用の操作（模擬のデータ。製品の画面ではありません）」）を、App Shell の外（画面の下）に置く。利用者、組織、時計、接続、サービスの状態、初期化を切り替える。製品の UI から模擬の操作を呼ばない。

## 3. 統合の流れ

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-integration-flows-dark.svg">
  <img alt="主な画面の移動。Sign In と Sign Up から、組織がない利用者は Initial Setup を経てホームへ。ホームの上部に Getting Started。Data List から簡易の詳細、Record Detail、Record Edit へ進み、戻ると条件、ページ、選択、スクロール、フォーカスを復元する。Record Create で登録しても MRR は変わらず、Record Detail から契約の登録をすると、ホームと分析の MRR が変わる。Analysis Overview、Comparison Report、Drill-down Detail、Record Detail の順に進み、戻ると明細の行へフォーカスが戻る。Import から処理の結果、通知センターへ。Operational Dashboard から取り込みの結果を開く。結果が不明のジョブは照会する。Notification Settings でアプリ内の配信を止めた種類は通知センターに届かない。Member と Role の変更で、関連する画面の入口と操作が保護される。" src="../../diagrams/pages-integration-flows-light.svg">
</picture>

## 4. 横断の検品（シナリオ）

`preview/tests/pages-app-shell.spec.ts`、`pages-app-flows.spec.ts`、`pages-app-review-gaps.spec.ts`、`pages-app-screenshots.spec.ts`。現候補の実測件数は末尾の限定検品報告を参照。project は desktop と mobile（Pixel 7）、`@webkit` を付けた検品は webkit と webkit-mobile（iPhone 15）でも実行する。模擬の時計は `page.clock.setFixedTime` で止め、ジョブは `clock.advance` で進める。応答の順序は `control.hold` と `release` で決める。固定の時間の待機はない。

| シナリオ | 検品 | 確かめること |
| --- | --- | --- |
| ログインと最初の画面 | shell「signing in opens home…」（`@webkit`） | 認証の画面は Minimal Shell。ログインの後はホーム、上部に Checklist、見出しにフォーカス。ホームを離れると Checklist は出ない |
| 認可と Sidebar | shell「the sidebar shows only the entries…」 | 役割ごとの入口。別の利用者のログインでは前の画面を出さず、ログインの画面で「続ける」を選ぶ。ほかの管理者が閲覧の権限を外すと、入口が消え、表示中の一覧は権限なしを示す |
| 通知の到着と移動 | shell「a new notification arrives…」（`@webkit`） | 未読の件数、対象の詳細への移動、移動したときだけ既読 |
| 削除された対象への通知 | shell「a notification for a deleted customer…」 | 「見つかりません」と一覧へ戻る操作。通知は残る |
| 通知と未保存の変更 | shell「leaving an edit with unsaved changes…」 | 確認を出す。やめると入力が残り、通知は未読のまま |
| 組織の切り替え A → B → A | shell「A → B → A shows only…」 | 前の組織の行と遅れた応答を表示しない。九州支店の通知は本社の通知センターに出ない |
| 組織の切り替えと未保存の変更 | shell「switching the workspace with unsaved changes…」 | 確認を出す。やめると組織と入力が残り、メニューの選択も戻る |
| オフラインと部分障害 | shell「offline and a service outage…」 | System Banner に 1 か所で示す。回復すると消える |
| ログアウト | shell「signing out with unsaved changes…」 | 確認の後にログインの画面。前の画面へ戻る復帰先を付けない。セッションがない |
| セッションの失効 | shell「an expired session…」 | 再認証の画面（App Shell を外す）。同じ利用者がログインし直すと、同じ画面に戻る |
| 初回の利用 | flows「a user without an organization…」 | Sign In → Initial Setup → ホーム → Checklist の作業 → Record Create → Detail。顧客の登録だけでは契約と MRR は 0 のまま。Checklist は実際のデータで 1 件完了 |
| 一覧・詳細・編集の連続性 | flows「list → sheet → detail → edit → save → list…」 | 検索、絞り込み、ページ、選択、フォーカス、AppShellMain のスクロールの復元。保存の値が詳細に反映。Sidebar から開いた一覧は条件を引き継がない。最初の表示で並べ替えを読み上げない |
| 業務データと指標の整合 | flows「registering a customer does not change MRR…」 | 顧客の登録だけでは MRR は変わらない。詳細から契約を登録すると、模擬の API の MRR とホームの MRR が、サーバーの月額の分だけ増える |
| 分析の移動と復元 | flows「home → analysis → comparison → drill-down → customer → back…」 | 実際の期間（先月 10/01〜10/31）、比較から明細（`source`）、顧客の詳細へ、戻ると明細の行と比較の行へフォーカス |
| 分析の集計と明細の一致 | flows「the drill-down count equals…」 | 分析の画面の明細の件数と、模擬の API の集計値が一致 |
| Import と Data Management | flows「data list → import → result…」 | 一覧から取り込み、処理の結果、通知、Operational Dashboard から同じ結果、一覧に取り込んだ顧客 |
| Settings と通知 | flows「turning off in-app business notifications…」 | 止めた間の業務の通知は作られない。戻すと届く |
| Settings と権限（編集中の権限の喪失） | flows「removing the edit permission while editing…」 | 保存を止め、入力は残す |
| 開く途中の Overlay の中のメニュー | `overlay-opening-order.spec.ts`（5 件、`@webkit`） | 7 章 |

保存の結果が不明な場合（照会で確かめ、再実行しない）、バージョンの競合、一括の操作の結果の照合、取り込みの失敗した行の再処理、ジョブの結果不明の照会は、各グループの検品（`pages-<グループ>-*.spec.ts`）が、同じ接続のコードで確かめている。ただし画面の寿命が変わる経路は個別の検品では代替できない。独立レビュー後、申込の結果不明の画面往復、通知の対象認可、Administration の再認証・不完全応答・古い操作を App Shell 上で追加した（[修正と限定検品](integration-review-fixes.md)）。

## 5. 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| Reference Application の route の ID | `reference-app`（`#/reference-app`） | catalog の型（`PagesCatalogEntry`）が、この ID を予約している |
| 最初の画面（`initial`） | ログインの画面。ログインしていない状態から始める | 認証の前後の Shell と、ログインの後の移動（個人の設定の最初の画面、復帰先）を、製品と同じ順序で確かめるため。別の利用者に切り替わった場合も、ログインの画面（ログイン済みの表示。「続ける」か「別のアカウント」）に置き換わる（Authentication の確定した表示） |
| App Shell の範囲 | 組織への所属が必要な画面だけを囲む。認証の画面、再認証、置き換えの知らせは囲まない | 認証の画面は自分の `main`（Minimal Shell）を持つ。`main` を入れ子にしない |
| スクロールの要素 | 一覧、分析、メンバーの位置の記録と復元に、実際にスクロールする要素（App Shell の中では `AppShellMain`）を渡す（`adapter/scroll-element.ts`） | 各 Page は文書（`document.scrollingElement`）を既定にしており、App Shell の中では位置を記録も復元もしていなかった（統合の検品で発見）。Page の `scrollElement` の props は既存のもので、Registry は変えていない |
| Checklist の完了の表示 | Registry の規則のとおり、すべて完了した組織にも「完了しました」を 1 回示す | 完了を示し、閉じると以後は出ない、が確定した Onboarding の規則である。既存の組織だけ示さない判定は、Registry の外の製品の判断（組織の作成日など）が必要になる |
| 通知の移動の前の権限の確認 | 移動先の画面に任せる（通知センターでは、スコープの確認だけをする） | 通知は、作った時点で対象を閲覧できる宛先にだけ作られる。その後の権限の変更は、移動先の画面が現在の権限で確かめ、権限なしか見つからないを示す |
| Settings の個別のプレビューの Shell | 変えない（`SettingsShellLayout` を残す） | 個別のプレビューの検品（`pages-settings-*`）が、その Shell の操作を確かめている。Reference Application の Shell は別に作り、Settings の画面の接続は同じものを使う |
| Data Table の並べ替えの読み上げ | Components の不具合として直した（`registry/components/ui/data-table.tsx`） | 「最初の 1 回だけ飛ばす」印が、StrictMode の effect の再実行で使い切られ、開発の描画で最初に「並べ替えを解除しました」が読み上げ領域に入っていた。前回に判断した並べ替えと比べる方式に変えた。公開 API は変えていない |
| ResizeObserver の通知 | 7 章 | Orchestrator の承認（2 回） |

## 6. 引き継いだ事項の判断

Phase 1〜2 の担当と、検品の安定化の担当から引き継いだ事項（Orchestrator の記録）を、すべて判断した。区分：**対応**（この PR で直した）、**判断**（変えない理由を記録した）、**残存**（残存課題。8 章の区分）。

| 由来 | 事項 | 区分 | 判断と対応 |
| --- | --- | --- | --- |
| 06（Phase 1） | Getting Started の Checklist の配置 | 対応 | Reference Application のホームの上部（2 章） |
| 00（Phase 1） | WebKit で、App Shell の中の確認を通った移動の後に、見出しではなく最初の操作できる要素にフォーカスが移る | 残存（Registry & Gallery） | 閉じたダイアログ（Base UI）が `main` の中へフォーカスを戻し、`AppShellMain` が見出しへの移動を取りやめる。直すには、Unsaved Changes の Alert Dialog の、確定した移動のときのフォーカスの戻し方（Patterns）を変える必要がある。フォーカスは `body` に落ちない（新しい画面の中に留まる） |
| 00（Phase 1） | reference-contract.md の検証用の利用者の表の、山本 翔の記載漏れ | 対応 | 九州支店のメンバーとして行を分けた |
| 00（Phase 1） | overview.md と README の実装状態 | 対応 | 統合レビュー時に Pages v0.1 確定候補として記録し、オーナー最終承認後に v0.1 確定へ更新した |
| 07 | 役割の継承、所属（部署） | 残存（将来） | 20 種類の Page の要求にない。共通の基盤に加えると、ロールの影響の確認と集計の規則が変わる |
| llm-server 試験 | Linux の日本語のフォント（WenQuanYi Zen Hei）で、レイアウトの余裕が数 px しかない（Bottom Navigation のラベル、表の端の影、compact の行の高さ） | 残存（公開前） | macOS の検品の環境では起きない。原因はフォントの字幅と行の高さの違いで、Pages の Page ではなく Components とトークン（フォントの指定の順序、行の高さ、ラベルの折り返し）の範囲である。製品としては、Linux と Windows の利用者が同じ見た目になる可能性がある（推測）。Registry & Gallery の複数の OS とフォントでの目視と検品の対象にする。Pages v0.1 では、確定した見た目を変えない |
| 05 | 狭い画面で設定のカテゴリの一覧を開く route がない | 判断 | route は追加しない。カテゴリの一覧は Settings の Page の中の表示の状態で、戻る操作で復元する（`router.records`）。route の 20 種類と契約を変えない。Reference Application の「設定」はプロフィールを開き、狭い画面では「設定」へ戻るリンクで一覧を示す |
| 05 | 結果が不明のときの移動の確認で、共通の UnsavedChangesProvider の「変更を破棄」が実際には何も破棄しない場合がある | 残存（Registry & Gallery） | 文言は Patterns（Unsaved Changes）の共通部品の確定した文言。Settings の Page だけで変えない |
| 05 | `settings.getOrganization` が、閲覧の権限だけの利用者にもポリシーの値を返す | 判断（個別製品の責務） | ポリシーは、組織のメンバーが従う規則（多要素認証の必須など）であり、模擬の API は秘密として扱っていない。変更は `settings.org.edit` で拒否する。値の公開の範囲は製品の方針 |
| 07 | `members.get`、削除の影響キーがない | 残存（将来） | Page は一覧の取得（`members.list`）と影響の確認（`members.impact`、`roles.impact`）で対応している |
| 07 | BulkResultAlert に理由つきの無効の引数がない | 残存（Registry & Gallery） | Patterns の API の追加になる |
| 07 | 同じインスタンスでのスコープの変更の経路を、プレビューで検品できない | 判断 | 枠は、スコープの変更で画面を作り直す（`key`）。Reference Application でも同じで、製品の画面は同じインスタンスのままスコープを変えない |
| 04 | 結果が不明な行を、行ごとに照会する API がない | 残存（将来） | Page は `imports.get` の取り直しで照合する |
| 04 | ImportIssueTable の狭い画面の表示（最小幅 36rem と横スクロール） | 残存（Registry & Gallery） | Patterns の改善の提案。表は `TableScrollArea` の中で横にスクロールする（workflows.md の判断） |
| 04 | WebKit（iPhone 15）で Select の操作の検品が 1 回 30 秒で停止 | 判断 | 再現しない。PR #14 で特定した Mission Control の事象（verification-stability.md 2 章の B）と同じ形と推定する。ポインターの入力の確認が、入力が届くまで待つ |
| 03 | AnalysisRegion の狭い画面の余白、Base UI の Switch に `focusableWhenDisabled` がない | 残存（Registry & Gallery） | Components と Patterns の変更になる |
| 07 | 一括のロールの変更で、画面に表示していない行の利用者が所有者になった場合 | 判断（個別製品の責務） | 模擬のサービスは、所有者の付与を項目ごとに検証して拒否する（5 章）。「所有者が関わる項目を常に拒否する」は製品の方針の選択で、共通の基盤では採らない |
| 02、PR #14 | Overlay の中の ResizeObserver の報告と page-errors の扱い、開く途中の順序の検品 | 対応 | 7 章 |
| 02 | Data Table の StrictMode での「並べ替えを解除しました」 | 対応 | 5 章 |
| 06 | 完了済みの組織での完了の表示 | 判断 | 5 章 |
| 06 | patterns/integration-review.md 10 章への GettingStartedChecklist の `disabled`、`disabledReason` の集約 | 対応 | 10 章に「Pages v0.1 で追加した API」を加えた |
| 05 | `preview/src/data/data-analysis/subscriptions.ts` の、読み込み時の Date によるタイムゾーンの依存 | 残存（将来） | Patterns の Data Analysis の検証画面のデータで、Pages は使っていない。表に出ない |
| 01 の全件検品 | 全件の負荷のもとで WebKit のホバーと選択の検品が不定期に失敗 | 判断 | PR #14 で原因（Mission Control）を特定し、ポインターの入力の確認を加えた。この PR の全件の検品では `pointerGuard` の件数を報告する |
| 01 | Reference Application での接続 | 対応 | 2 章 |
| 01 | Analytics とのグラフ部品の共有 | 判断 | 共有しない。どちらも Registry の Components（Chart）と Patterns（metric、analysis-region）を使っており、Page の中の部品（`dashboard-parts.tsx`、`analytics-parts.tsx`）は画面ごとの構成である。共通化そのものを目的にしない |
| 01 | 申込の一覧の 500 件の上限 | 判断（個別製品の責務） | 製品の量に合わせた取得の方式（ページ送り）は製品が決める |
| 01 | 画面を離れた後の結果不明の照会 | 対応（独立レビュー M1） | バックエンド・利用者・組織ごとのクライアントメモリに要求 ID を保持し、戻っても元の ID の照会まで再送を止める。文書の再読込を越える永続化は製品の責務 |
| 07 | Data Table の行のチェックボックスに説明を関連付ける引数がない | 残存（Registry & Gallery） | Components の API の追加になる |
| 07 | Administration の `focusAfter` が `requestAnimationFrame` の方式 | 判断 | 移動先が描画されるまで毎フレーム確かめる方式で、描画の前にフォーカスを移す問題（PR #14 の規則 4）には当たらない |
| 07 | 照合が不完全な一括の応答、再認証後のフォーカス | 対応 | App Shell の4 projectで検品。再認証後の body へのフォーカス脱落を修正（修正記録参照） |
| 07 | administration.md の「検品の結果」の節が未記入 | 対応 | PR #9 の本文の結果を記入した |
| 04 | lost の表示とフォーカス、認可確認後も残る制限 | 対応 | 権限変更後の結果照会で lost を検品。verified と restriction の組は接続で発生しないため Registry 境界のブラウザ fixture で検品 |
| 02 | 一覧から開いた印（`openedFromList`）の共有方法 | 判断 | プレビューのメモリの値（`connect.tsx`）のまま。Reference Application は 1 つの枠のため、同じ値で動く |
| 02 | 契約の登録と取り込みの接続 | 判断 | 取り込みは顧客だけを登録し、契約は登録しない（顧客の登録だけで MRR を増やさない）。契約は顧客の詳細から登録する |
| 02 | 組織のタイムゾーンでの時刻の表示 | 残存（将来） | 表示は検証用のタイムゾーン（`REFERENCE_TIME_ZONE`、東京）。組織のタイムゾーンを変えた場合の表示は製品の責務 |
| 02 | 実際の空の組織での確認 | 対応 | 初回の利用の検品で、新しい組織（顧客 0 件）からの登録と Checklist を確かめた |

## 7. ResizeObserver の通知の扱い

[検品の安定化](verification-stability.md) の 7 章にまとめた。要点：

- Components の修正（メニューの幅の決め方、外側の拡大の動き）は、確定した外観と動きの変更になるため行わず、Registry & Gallery へ引き継ぐ。
- 開く途中の順序の検品を戻した（`overlay-opening-order.spec.ts`。Dialog の中の Combobox、Multi Select、Select、Popover の中の Select、Alert Dialog の中の Select）。外側の開く動きを途中で止めてメニューを開き、動きが終わった後の幅、位置、選択を確かめる。20 件（5 × 4 project）すべてで報告が出た。
- `page-errors.ts` は、実測に合わせた狭い条件（文言、error なし、filename が空か文書の URL で行と列が 0、メニューと外側の Overlay の両方が開いている、WebKit の対の pageerror）をすべて満たす報告だけを失敗にせず、記録、注記、件数に残す。条件は Orchestrator の承認（2 回）を受けた。

## 8. 残存課題

| 区分 | 事項 |
| --- | --- |
| 目視の未確認範囲 | 全状態と全幅の組み合わせ、横スクロール先・内部スクロール外などは [追加目視の報告](integration-review-low-fixes.md) に記録した |
| Registry & Gallery へ | ResizeObserver の通知を止める Components の修正（メニューの幅、外側の拡大の動き）。WebKit の確認を通った移動の後のフォーカス（Unsaved Changes の Alert Dialog）。「変更を破棄」の文言（結果が不明のとき）。BulkResultAlert の理由つきの無効、Data Table の行のチェックボックスの説明、Base UI の Switch の `focusableWhenDisabled`、AnalysisRegion の狭い画面の余白、ImportIssueTable の狭い画面の表示。実際のルーター（React Router、TanStack Router、Next.js App Router）での接続。Node.js の LTS の固定、Vite の cacheDir |
| 公開前 | Linux と Windows の日本語のフォントでのレイアウトの余裕（6 章）。実機（iOS Safari、Android）、スクリーンリーダー（VoiceOver、NVDA）、実際の IME、パスワードマネージャー、実際の表計算ソフト。ライセンス、バージョニング、公開、CI |
| 個別製品の責務 | 本番の認証、認可、API、データベース、決済、メールとプッシュ通知の配信、外部の連携。ポリシーの値の公開の範囲。一括のロールの変更の方針。申込の一覧の量に合わせた取得。集計値の公開の範囲 |
| 将来 | 将来の対象の 10 種類の Page。役割の継承と所属、`members.get`、削除の影響キー、行ごとの結果の照会 API。文書を再読込した後の要求追跡の永続化。組織のタイムゾーンでの時刻の表示。Data Analysis の検証画面のデータの、読み込み時のタイムゾーンの依存 |

## 9. 検品の環境と結果

| 項目 | 内容 |
| --- | --- |
| 検品のポート | 全件の検品 5488、手動の `preview:dev` 5188（契約の 13 章） |
| 全件の検品 | `scripts/verify/full-pair.sh` を `caffeinate -i -s` と共有ロックで1回起動し、内部2回を連続実行。macOS 26.6.2（arm64）、Node.js v26.13.1 LTS（Lithium、公式 tarball の SHA-256 照合済み）、npm 11.20.0、Vite 8.3.8、Playwright 1.65.1、Chromium 159.0.8154.6、WebKit 27.2、3 workers |
| スクリーンショット | `pages-app-screenshots.spec.ts`。Desktop 1280 と 1440、幅 320px、Pixel 7、WebKit（デスクトップと iPhone 15）。20 種類の画面、通知センター、オフライン、見つからない顧客、権限のない画面、モバイルの Sidebar。構成と追加目視の実施範囲は [3944959の画像確認](integration-review-low-fixes.md) |
| 未検証 | 実機（iOS Safari、Android）、VoiceOver、NVDA、実際の IME、パスワードマネージャー、実際の表計算ソフト、Next.js App Router。検証していない結果を成功としない |

### 最終候補の正式全件検品（第8回）

2026-12-02 12:26:50 JST に起動し、15:06:43 JST に `verdict.json` の `pass`（理由なし）、実終了コード `0` で完了。検品した候補は `a51671461cb53343dd85618bfcfb09f0c1768b3d`、開始・終了時に直接確認したリモート main は `57cf779ec63dcfb493e605d61c379002e2bf0ddd`。内部各回の前後も同じ候補で作業ツリーは clean。検品後の資料差分と最終 PR head の完全 SHA は [PR #15](https://github.com/ISSEI51/flow-design/pull/15) に記録する。

| 内部回 | 開始〜終了 JST | 成功 | 失敗 | skip | flaky | 中断 | 未実行 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 12:27:31〜13:47:23 | 11,043 | 0 | 1,131 | 0 | 0 | 0 |
| 2 | 13:48:03〜15:06:43 | 11,043 | 0 | 1,131 | 0 | 0 | 0 |

両回とも typecheck、preview:build、test:tokens は終了0。Playwright の各回の成功／skip は SSR 200／0、Patterns 2,966／200、Pages 1,646／266、Components 6,231／665。各段階の延べ件数で、Components に含まれる試験は他の段階とも重なる。skip は既存の project・端末幅・ブラウザー機能ごとの適用範囲による。例としてデスクトップ専用の単体試験、モバイル専用操作、Chromium CDP の IME 模擬がある。WebKit は既定の `@webkit` 選択を使用し、選択対象外は成功数に含めない。

未説明例外／製品コンソールエラーは両回0／0。既定分類の環境例外は0／8（2回目 Components）、ResizeObserver は101／102、環境コンソールは1,099／1,108。ポインター再試行は18／17件で全件配送、未確認0／0。Vite の更新・再読み込み・再最適化、接続拒否・ポート競合・V8異常・SIGABRT、`ERR_NETWORK_CHANGED` は0。1,751回の外部観測でAC・蓋開の逸脱と接続状態変化は0、OSログのスリープ・復帰も0。WindowServer／Dock の Space 関連71件（Current Space Changed 48件）の時刻を記録した。個別の入力との対応は未確認。共有ロックの解放と5488の空きを確認した。

### 先行7起動の原判定

原本は検品ホストに保管。成功へ読み替えず、第8回の合格と区別する。下表の失敗件数は内部1回目／2回目の順。

| 起動 | 検品候補 | 生の判定／実終了 | 結果と観測 |
| --- | --- | --- | --- |
| 1 | `a4f82c8` | `fail`／1 | 1／2件。Settings の読み込みで `ERR_NETWORK_CHANGED`（原分類の製品コンソール59）、WebKit の Alert Dialog と申込の検品でタイムアウト。ACの逸脱も記録 |
| 2 | `5f53ad3` | `fail`／1 | 1／18件。`useAccess` の応答後の判定不一致と、別の区間のAC逸脱・蓋閉じスリープ／接続変化 |
| 3 | `defdc35` | `fail`／1 | 1／0件。Chromium モバイルの Notifications 読み込みで `ERR_NETWORK_CHANGED`（原分類の製品コンソール79） |
| 4 | `defdc35` | `fail`／1 | 0／1件。Chromium モバイルの Header Shell 左シートで、開く途中の位置が検査された可能性を限定再現で確認 |
| 5 | `a516714` | `fail`／1 | 0／1件。WebKit モバイルの iframe クリックが計数されず、限定検品で再発せず |
| 6 | `a516714` | 判定生成前中断／143 | バッテリー移行と蓋閉じスリープで所有する実行を停止。4段階完了、1段階途中、9段階未起動 |
| 7 | `a516714` | `fail`／1 | 0／1件。デスクトップ WebKit の取り込み列選択で非有限座標の入力とタイムアウトを記録。Space 変更は成果物の26.637秒前、入力との因果は未確定。限定180件は成功 |

## 10. 5486868 の独立レビュー後

H1（通知の対象認可）、M1（画面往復後の結果不明）、M2（ErrorEvent.error の null 判定）、M3（WebKit の一対一対応）を修正した。追加検品と失敗履歴、環境の中断、残る工程は [修正と限定検品](integration-review-fixes.md) を参照。d621fb6 の独立再レビューは Critical/High/Medium 0、Low 2。Lowを修正した3944959の独立確認では新規製品指摘は全重要度0。最初の限定検品は41成功/1失敗（蓋閉じスリープと対応するWebKit分析フロー）、追加回帰16成功と分析別実行1成功は別結果として保持する。詳細は [再レビュー後の修正報告](integration-review-low-fixes.md) を参照。

同報告に、3944959の既存673画像を引き継いだ追加目視も反映した。mobile/WebKitのStandalone状態、320pxの原寸相当分割、Chromiumモバイル長画面の最下部、1440pxの状態別全体構成、認証末尾等の補助撮影を確認し、新たな重大表示不具合は未発見。縮小構成確認と原寸詳細、撮影のみと目視済み、補助撮影の失敗と訂正、未確認範囲を区別した。

後続の `5f53ad3`（処理中・申込照会）、`defdc35`（`useAccess` の要求と応答）、`4ba3615`（Header Shell 左シート）、`a516714`（モバイル Sidebar）は各対象の試験同期を別の作業ツリーで独立確認した。再現範囲で期待する操作と結果を維持し、試験の不要な skip や固定待ちの延長を加えていない。最終候補の正式全件検品は 9 章の第 8 回。

## 11. オーナー最終承認

2026-12-02（JST）、オーナーが [PR #15](https://github.com/ISSEI51/flow-design/pull/15) の承認時 head `646b82375e2e63b63c97e4306090d3509376e063` と検品対象 `a51671461cb53343dd85618bfcfb09f0c1768b3d` を指定し、実装・統合、独立レビュー、正式全件検品の結果を最終承認した。初期の 20 種類の Reference Pages と Reference Application（Flow Business）を Pages v0.1 として確定した。

正式全件検品は最新 main `57cf779ec63dcfb493e605d61c379002e2bf0ddd` を基点に実施した。第 8 回は内部 2 回とも 11,043 成功・0 失敗・1,131 skip、flaky・中断・未実行は各 0、判定 `pass`、実終了コード `0`。検品対象から承認時 head までの差分は `README.md` と本資料の記録のみ。最終確定は README と Pages の Markdown 資料への記録で反映した。[正式全件検品の内訳](#最終候補の正式全件検品第8回)

残存課題は 6〜9 章に記録した。ResizeObserver の Components 側の修正、WebKit の画面遷移後のフォーカス、実ルーター（Next.js App Router を含む）での接続、Node.js LTS の正式固定は Registry & Gallery に引き継ぐ。WebKit の検品環境で観測した例外と先行起動の経緯は 9 章に残す。実機と VoiceOver／NVDA などの支援技術、CI は公開前の課題とする。
