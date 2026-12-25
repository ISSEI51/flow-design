# App Shell

製品の画面全体の骨組み。ナビゲーション、メインの内容、スクロールの領域の関係を決める。

状態：v0.1 確定（2026-11-28。Patterns Integration Review の最終承認） ・ 実装：[`registry/patterns/app-shell.tsx`](../../../registry/patterns/app-shell.tsx) ・ 全体：[App Structure](app-structure.md)

## 目的

利用者が、どの画面にいても同じ場所でナビゲーションと内容を見つけられるようにする。画面の構造を覚える負荷を減らし（原則 01、06）、主要な機能へ少ない操作で移動できるようにする（原則 07）。

## 使用条件

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/app-shell-types-dark.svg">
  <img alt="App Shell の 4 種類。Sidebar Shell は左に Sidebar、右にメインの内容で、業務 SaaS と管理画面の標準。Header Shell は上部にナビゲーションを置き、主要な機能が少ないサービスで使う。Hybrid Shell は上部で機能群を切り替え、左の Sidebar に選んだ機能群の機能を並べ、大規模な製品で使う。Minimal Shell はナビゲーションを置かず中央に内容を置き、ログインや集中して行う操作で使う。4 種類は 1 つの部品の Variant にせず、AppShell、Sidebar、AppShellHeader、MinimalShell の組み合わせで作る。" src="../../diagrams/app-shell-types-light.svg">
</picture>

| 構造 | 使う場面 | 組み立て方 |
| --- | --- | --- |
| Sidebar Shell（標準） | 業務 SaaS、管理画面。機能が多く、機能の間を頻繁に移動する | `AppShell` + `Sidebar` + `AppShellBody` + `AppShellMain` |
| Header Shell | 主要な機能が少ない（目安 5 個以下）サービス | `AppShell keyboardShortcut={false}` + `AppShellBody`。`AppShellHeader` に上部のナビゲーション。モバイルは左から開く `Sheet` |
| Hybrid Shell | 大規模な製品で、機能群（営業、請求、分析など）を切り替える | `AppShellHeader` で機能群、`Sidebar` で選んだ機能群の機能 |
| Minimal Shell | ログイン、認証、集中して行う操作（取り込み、見積もりの作成など） | `MinimalShell`。ナビゲーションを置かず、作業を終える操作（閉じる）だけを置く |

迷った場合は Sidebar Shell を選ぶ。Header Shell で機能が増えたら、上部のナビゲーションを増やさず Sidebar Shell に移る。

## 構成

### Sidebar Shell

| 部分 | 仕様 |
| --- | --- |
| Sidebar | 展開時 240px、折りたたみ時 64px。背景は `sidebar` トークン（薄いニュートラル）で、メインとの境界線は引かない（[Sidebar](../components/sidebar.md)） |
| Sidebar の上部 | 製品名（ホームへのリンク）。デスクトップでは折りたたみのボタン（`SidebarTrigger`）を置ける |
| Sidebar の中央 | メインメニュー（[Navigation](navigation.md)）。内容が収まらない場合は `SidebarContent` が独立してスクロールする |
| Sidebar の下部 | 製品の設定とアカウント |
| グローバルヘッダー（`AppShellHeader`） | 全画面に共通の操作（検索、お知らせ、機能群の切り替え）がある場合だけ置く。デスクトップで不要な場合も、モバイルではメニューを開くボタンのために置く（`className="md:hidden"`） |
| メイン（`AppShellMain`） | `<main>`。縦にスクロールする唯一の領域 |

### 領域とスクロール

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/scroll-regions-dark.svg">
  <img alt="スクロールの領域とレスポンシブ。デスクトップでは、main と Sidebar のメニューがそれぞれ独立して縦にスクロールし、ページ全体（document）はスクロールしない。モバイルの業務アプリでは、上部のヘッダーにメニューのボタンを置き、main がスクロールする。メニューは左から開く Sheet で、移動したら閉じる。一般消費者向けのモバイルでは、Bottom Navigation をレイアウトの中に置き、下端に Safe Area の余白を取り、入力中は隠す。レスポンシブでは、列の数を内容の領域の幅で決め（Container Query）、狭い領域ではメインと補足を DOM の順のまま 1 列に並べる。表など領域の中の横スクロールは許容し、ページ全体の横スクロールは禁止する。" src="../../diagrams/scroll-regions-light.svg">
</picture>

- `AppShell` は画面の高さを `100dvh` に固定し、`overflow: hidden` にする。document はスクロールしない。
- `AppShellMain`（`<main>`）だけが縦にスクロールする（`overflow-y: auto`、`overscroll-behavior: contain`）。
- Sidebar のメニューは `SidebarContent` の中で独立してスクロールする。
- 読み込みが終わって内容が新しい要素に置き換わっても、main のスクロールの位置は先頭や途中まで戻らない。内容が短くなって元の位置まで届かない場合は、新しい末尾になる。WebKit は、Container Query の基準の要素（`PageLayout` など）の中を置き換えると、スクロールできる範囲が一時的に短くなって位置が戻るため、`AppShellMain` と `MinimalShell` が、内容と同じ高さの見えない要素を main に置いて範囲を保つ。スクロールの位置は書き換えない。Chromium と Firefox には、この要素を置かない。
- 見えている文が動かないことは保証しない。既知の制限は次のとおり。
  - Safari 26.3：ブラウザの位置の調整（`overflow-anchor`）がない。見ている位置より上の内容の高さが変わると、見えている文が動く。
  - 位置の調整を持つ新しい WebKit（Playwright WebKit 27.2 で確認）：見ていた内容を置き換えると、位置が大きく先へ進むことがある。また、この要素の高さが変わった前後のスクロールでは、ブラウザの位置の調整が働かないことがある。Reference Application の 16 画面で 1000 回ずつ読み込みの完了を測ると、文がこの要素を置かない場合より大きく動いたのは、macOS で 4 回（置いた場合と置かない場合：787px と 467px、766px と 645px、156px と 121px、123px と 74px）、Linux で 6 回（788px と 468px、766px と 645px、156px と 121px、156px と 23px、123px と 74px、123px と 0px）だった。
  - main ではなく document や製品の要素がスクロールする場合は、WebKit で位置が戻る。
  - WebKit で、次の変化によって内容が短くなった場合は、次に main の中が変わるまで、末尾に空白の範囲が残ることがある：DOM も main の子の大きさも変えない変化（高さを固定した要素の中の内容や、絶対配置のパネルを、`:hover` やメディアクエリで消すなど）、`element.animate()` によるアニメーションの終わり。CSS の transition と animation の終わりと中止では、範囲を合わせ直す。
- ナビゲーションとヘッダーは `position: fixed` で内容に重ねず、レイアウトの中に置く。そのため、メインの内容の操作対象を隠さない。内容をパネルの下まで広げる場合だけ、`overlay` を使う（[パネルの下まで広げる構成](#パネルの下まで広げる構成overlay)）。

### パネルの下まで広げる構成（overlay）

`<AppShell overlay>` は、`main` を画面全体に広げ、浮かぶ Sidebar（`<Sidebar variant="floating">`）、`AppShellHeader`、`BottomNav` を上に重ねる。既定は `false` で、指定しない場合の表示と動作は変わらない。Sidebar は、`AppShell` の直接の子として `AppShellBody` の前に置く。ほかの要素で囲んだ Sidebar には重ならず、`overlay` を使わない場合と同じく `main` の横に並ぶ。

`main` は、パネルが覆う大きさと同じ余白とスクロールの余白を取る。スクロールする前の内容は、パネルの横と下から始まる。大きさは、次の CSS 変数で読める。

| CSS 変数 | 値 |
| --- | --- |
| `--app-shell-cover-start` | 行の始めの側（左から右の画面では左）を覆う幅。展開時 240px、折りたたみ時 64px（`--sidebar-width`、`--sidebar-width-icon`）。768px 未満、`collapsible="offcanvas"` で閉じている間、`AppShell` の直接の子に浮かぶ Sidebar がない場合は 0px |
| `--app-shell-cover-top` | `AppShellHeader` の高さ（64px と `--app-safe-top` 以上）。表示しない場合は 0px |
| `--app-shell-cover-bottom` | `BottomNav` が覆う高さ（Safe Area を含む）。表示しない場合と、入力中に隠す間は 0px |

`main` の中に置く製品の `sticky` の要素は、`top: 0` と `bottom: 0` のままで、パネルのすぐ横にとどまる。`main` が同じ大きさの余白を取り、`sticky` の位置は余白の内側から計算されるため。変数の値を `top` や `bottom` に加えると、2 回分ずれる。`fixed` と `absolute` の要素には、変数の値を使う。`main` の中に縦のスクロールの領域を別に置く場合は、その要素で 3 つの変数を `0px` にする。

ヘッダーの形は `AppShellHeader` の `variant` で選ぶ。

| 値 | 形 |
| --- | --- |
| `auto`（既定） | 768px 未満は `bar`、以上は `buttons` |
| `bar` | 角丸の 1 つのパネル。狭い画面では、ページの操作がボタンの間を通ると読み分けにくいため、こちらを使う |
| `buttons` | ボタンを 1 つずつ丸いパネルにする。ボタンの間は押せず、下の内容を操作できる。下を通る内容は上端で薄くなる。印刷と強制カラーでは薄くしない |

- `buttons` で丸いパネルになるのは、`AppShellHeader` に直接置いたボタンと、1 つの `div` でまとめたボタンである。無効なボタンの面も不透明で、下の内容は透けない。
- 同じ位置に置いた `nav` は、すべてのリンクを囲む 1 つのパネルになる。リンクは両端を丸くする。現在地の面の色は、製品が指定したままになる。
- ボタンと `nav` 以外の文字とリンクは面を持たない。文字は `md:sr-only`（`auto`）か `sr-only`（`buttons`）で視覚的に隠し、支援技術には残す。見える文字が必要なヘッダーでは `bar` を使う。
- `BottomNav` は、画面の端から 8px 離したバーになる。下端は、8px か、Safe Area から 6px を引いた値の大きい方だけ離す。
- 横にスクロールする表は、`TableScrollArea` の `underPanel` で浮かぶ Sidebar の下まで広げられる（[List & Detail](list-and-detail.md#table-の横スクロール)）。
- `useStableScrollRange`、移動の後のフォーカス、`100dvh` の動作は変わらない。

```tsx
<AppShell overlay>
  <Sidebar variant="floating">…</Sidebar>
  <AppShellBody>
    <AppShellHeader>
      <SidebarTrigger />
      <span className="text-ui font-semibold md:sr-only">Flow 営業管理</span>
    </AppShellHeader>
    <AppShellMain pageKey={pathname}>…</AppShellMain>
  </AppShellBody>
</AppShell>
```

## 設計の判断基準

- 構造は機能の数と移動の頻度で選び、見た目の好みで選ばない（原則 02）。
- グローバルヘッダーは、置く理由（全画面に共通の操作）がある場合だけ置く（原則 04）。Sidebar と同じナビゲーションをヘッダーに重ねない。
- 製品名を Sidebar とヘッダーの両方に置かない（Hybrid Shell ではヘッダーに置く）。
- アカウントと製品の設定は、業務の流れの外にあるため Sidebar の下部に置く。

## 操作とレスポンシブ

| 幅 | Sidebar Shell の表示 |
| --- | --- |
| 768px（`md`）以上 | Sidebar を常に表示する。`SidebarTrigger`、`SidebarRail`（ポインターだけ）、Ctrl / ⌘ + B で展開と折りたたみを切り替える |
| 768px 未満 | Sidebar を表示せず、`AppShellHeader` のボタンで左から開く Sheet にする。項目を選んで移動したら閉じる |

- 一般消費者向けで、主要な機能が 3〜5 個のサービスでは、モバイルで Bottom Navigation を使ってよい（[Navigation](navigation.md#bottom-navigation)）。
- 高さは `100dvh`。モバイルのブラウザの表示領域の変化に追従する。
- Safe Area：ヘッダーの上（`--app-safe-top`）、Bottom Navigation の下（`--app-safe-bottom`）、左右（`--app-safe-left`、`--app-safe-right`）に余白を取る。既定値は `env(safe-area-inset-*)`。768px 以上（横向きのスマートフォンを含む）でも左右の値を保つ。デスクトップの Sidebar が左端にある場合は、main の左の余白を取らない。製品の HTML に `viewport-fit=cover` が必要。
- ソフトウェアキーボード：Bottom Navigation は、タッチ操作の端末で文字の入力欄にフォーカスがある間は隠す。ヘッダーは main の外にあるため、入力欄の上に重ならない。

## アクセシビリティ

| 項目 | 実装 |
| --- | --- |
| ランドマーク | `AppShellHeader` は `<header>`、メインメニューは `<nav aria-label="メインメニュー">`、`AppShellMain` は `<main>`。main は画面に 1 つ |
| スキップリンク | `AppShell` の最初の要素。最初の Tab で左上に表示する。押すと main にフォーカスを移す（`tabindex="-1"`）。URL のハッシュは変えない |
| キーボード | Sidebar の開閉は `SidebarTrigger` と Ctrl / ⌘ + B。折りたたみ時の子の項目は Dropdown Menu（[Navigation](navigation.md)） |
| 移動の後のフォーカス | `AppShellMain` の `pageKey` が変わったら、main を先頭までスクロールし、ページの h1 にフォーカスを移す（`focusOnNavigate`、既定は `"heading"`）。h1 がなければ main。モバイルのメニューから移動した場合は、Sheet が閉じてから移す。最初の表示では動かさない（「ページの移動の後のフォーカスとスクロール」） |
| モバイルのメニュー | Sheet の中にフォーカスを閉じ込め、Escape で閉じてメニューのボタンへ戻す（Sidebar と Sheet の仕様） |
| SSR と Hydration | サーバーでは window と document を参照しない。サーバーの HTML はデスクトップの表示で、Hydration の後にモバイルの表示へ切り替わる。モバイルの幅では、Hydration の前も CSS（`md` 未満で非表示）で Sidebar を隠す |
| 動きを減らす設定 | Sidebar の幅の変化は `--duration-layout` で、動きを減らす設定では 0ms |

## ページの移動の後のフォーカスとスクロール

`AppShellMain` の `pageKey` が変わったときに行う。`pageKey` はページを表す値（パス、ルートの名前と id など）で、同じページの中の状態（Tabs など）では変えない。

| 条件 | 動作 |
| --- | --- |
| 最初の表示 | フォーカスもスクロールも動かさない |
| `focusOnNavigate="heading"`（既定）で h1 がある | main を先頭までスクロールし、h1 に `tabindex="-1"` を付けてフォーカスを移す（`preventScroll`） |
| h1 がない | main にフォーカスを移す |
| `focusOnNavigate="main"` | 常に main |
| `focusOnNavigate={false}` | フォーカスを移さない（押したリンクにフォーカスが残る） |
| `scrollOnNavigate={false}` | スクロールの位置を変えない。製品が自分の effect で位置を復元する |
| モバイルのメニュー（Sidebar の Sheet）から移動した | Sheet が閉じ、Base UI がフォーカスをメニューのボタンに戻した後に移す |
| Header Shell の Sheet から移動した | Sheet が閉じた後、h1 にフォーカスが移ることを検品（Chromium、WebKit）で確かめた。共通の待ち合わせは追加していない。この結果は Base UI 1.9 の、閉じるときにフォーカスを戻す処理の挙動に依存する（公開された仕様としては確かめていない）。Base UI を更新するときは、この検品で確かめ直す |
| 短い間に続けて移動した | 前の移動の処理を取り消し、最後のページにだけフォーカスを移す |
| フォーカスを移した h1 を、製品が置き換えた（読み込み中の表示の h1 を、読み込みの後の表示の h1 に置き換えたなど） | フォーカスしていた要素が文書から外れ、フォーカスが body に移った場合だけ、置き換えた後の h1 へ移す。h1 がない（`inert` の中を含む）場合は main へ移し、`focusHeading()` で後から h1 へ移せるようにする。利用者がほかの要素へ移した後と、h1 からフォーカスを外した後（body）は移さない。`focusHeading()` で移した h1 も同じ（v0.1.2） |

- フォーカスは `preventScroll` で移す。製品が復元したスクロールの位置（`scrollOnNavigate={false}` の場合）を変えない。戻る・進むで位置を復元する場合は、その移動だけ `focusOnNavigate={false}` にし、前に押したリンクへフォーカスを戻す方法もある（製品が判断する）。
- h1 を探すのは、移動の描画の後の 1 回だけ。データの読み込みの後に表示する見出しは探さない。例外は、フォーカスを移した h1 を製品が取り除き、フォーカスが body に移った場合で、そのときに表示している h1 を探す（上の表）。
- App Shell が置き換えを追うのは、App Shell がフォーカスを移した h1 から、フォーカスが離れていない間だけである。フォーカスが h1 からほかの要素（または body）へ移った後に、同じ h1 へ戻った場合（製品のダイアログが閉じるときに h1 へフォーカスを戻した場合など）は追わない（離れた時点と同じタスクの中で戻った場合を除く）。その後に製品が h1 を置き換えると、フォーカスは body に移る。この場合は、製品が置き換えた後の h1 へフォーカスを移す（v0.1.2）。
- 読み込み中の表示と読み込みの後の表示で h1 を別の要素として描画する場合も、フォーカスは置き換えた後の h1 に移る。ただし、支援技術が同じ見出しを 2 回読み上げる場合がある（読み込み中の h1 と、置き換えた後の h1。推測であり、画面の読み上げソフトでは確かめていない）。1 回にする場合は、読み込み中と読み込みの後で h1 を同じ要素のまま描画する（同じ位置に同じ部品を置き、文だけを変える）。

### 遅れて表示する見出し

- 推奨：ページの見出しは、移動と同時に描画する。タイトルがルートから決まる場合は、内容の読み込み中も h1 を先に表示し、読み込み中の表示（Skeleton など）は h1 の下に置く。
- 見出しがデータで決まる場合（顧客の名前など）：移動の直後は main にフォーカスが移る。製品は見出しを表示した後に `useAppShell().focusHeading()` を呼ぶ（戻り値は移したかどうか）。`focusHeading` が h1 へフォーカスを移すのは、次をすべて満たす場合だけである。
  - 直前のページの移動で、`focusOnNavigate="heading"` で h1 がなく（`inert` の中の h1 を含む）、main にフォーカスした。または、App Shell がフォーカスを移した h1 を、製品が h1 のない表示に置き換え、App Shell が main へフォーカスを移した（v0.1.2。上の表）。
  - その後もフォーカスが main にある（利用者がほかの要素へ移していない）。
  - 最初の表示ではない（最初の表示ではフォーカスを動かさない）。
- そのため、製品は「最初の表示か、移動の後か」を判定せずに、見出しを表示した後に毎回 `focusHeading()` を呼んでよい。
- 読み込み中のページを `inert`（押せずフォーカスも受けない状態）にする場合、`inert` の中の h1 はフォーカスを受けない。h1 がない場合と同じく main にフォーカスする。製品は `inert` を外した後に `focusHeading()` を呼ぶ（v0.1.2）。

## 実装例

```tsx
import { SidebarTrigger } from "@/components/ui/sidebar"
import { AppShell, AppShellBody, AppShellHeader, AppShellMain } from "@/patterns/app-shell"

export function ProductShell({ pathname, children }) {
  const [open, setOpen] = useState(true) // 保存は製品の方法で
  return (
    <AppShell sidebarOpen={open} onSidebarOpenChange={setOpen}>
      <ProductSidebar />
      <AppShellBody>
        <AppShellHeader className="md:hidden">
          <SidebarTrigger />
          製品名
        </AppShellHeader>
        <AppShellMain pageKey={pathname}>{children}</AppShellMain>
      </AppShellBody>
    </AppShell>
  )
}
```

Sidebar を置かない構成（Header Shell、Bottom Navigation だけの製品）では、`keyboardShortcut={false}` を渡す。既定のままでは、開く対象のない Ctrl / ⌘ + B を受け取り、ブラウザの既定の操作（ブックマークの表示など）を止める。

Hybrid Shell は、ヘッダーを Sidebar の外に置き、Sidebar の高さを残りの領域に合わせる（`className="h-full"`）。

```tsx
<AppShell>
  <div className="flex h-full min-h-0 w-full flex-col">
    <AppShellHeader>{/* 機能群の切り替え */}</AppShellHeader>
    <div className="flex min-h-0 flex-1">
      <Sidebar className="h-full">…</Sidebar>
      <AppShellBody>
        <AppShellMain pageKey={pathname}>…</AppShellMain>
      </AppShellBody>
    </div>
  </div>
</AppShell>
```

Minimal Shell：

```tsx
<MinimalShell header={<ProductName />}>
  <PageLayout width="compact" align="center">…</PageLayout>
</MinimalShell>
```

プレビュー：`#/app-shell`、`#/structure-app?page=home`、`#/shell-examples?type=header`（`hybrid`、`minimal`、`bottom`）。

## アンチパターン

| 避けること | 理由 |
| --- | --- |
| ヘッダーとフッターを `position: fixed` で内容に重ねる | 内容とフォーカスした要素が隠れる。Safe Area とキーボードの扱いも難しくなる。重ねる場合は、余白とスクロールの余白を合わせる `overlay` を使う |
| ページの中に縦のスクロールの領域を増やす（入れ子の領域） | ホイールやスワイプがどこに効くかわからなくなる |
| 同じナビゲーションを Sidebar とヘッダーに重ねて置く | 移動先の候補が 2 か所に増え、選ぶ負荷が増える |
| 業務アプリのモバイルに、6 個以上の項目の Bottom Navigation を置く | 項目が入りきらず、アイコンだけの項目になる。Sheet のメニューを使う |
| 目的のないグローバルヘッダー（製品名だけ）をデスクトップに置く | 縦の領域を使うだけで、判断と操作に役立たない |

## 製品側の責務

- ルーティング、現在地の判定、認証、権限、データの取得。
- Sidebar の開閉の状態の保存（cookie、localStorage、サーバー）。`AppShell` は `sidebarOpen` と `onSidebarOpenChange` で状態を受け取るだけで、保存しない。
- `pageKey` に、ページを表す値（パス、ルートの名前と id など）を渡す。同じページの中の状態（Tabs など）では変えない。
- 戻る・進むでのスクロールの復元。document ではなく main がスクロールするため、ブラウザとルーターの既定の復元（`window.scrollY`）は効かない。必要な場合は、`useAppShell().mainRef` の `scrollTop` を履歴の項目ごとに保存し、戻ったときに設定する。その場合は `scrollOnNavigate={false}` にする。
- viewport の meta の `viewport-fit=cover`。キーボードの表示で画面の高さを変える場合は `interactive-widget=resizes-content`。
- ページの移動の前の未保存の変更の確認（Forms & Workflows で扱う）。
- 認証の前の画面（ログイン）では Minimal Shell を使い、メインメニューを表示しない。
