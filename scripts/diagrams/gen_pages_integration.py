"""Pages Integration Review diagrams (pages-integration-*.drawio): the Reference Application.

Usage: python3 -I scripts/diagrams/gen_pages_integration.py [output_dir]
Saves pages-integration-app (structure of the Reference Application) and pages-integration-flows
(the main transitions between the 20 pages). Helpers come from gen.py and sa_common.py. The output is deterministic.
"""
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sa_common import (  # noqa: E402
    ACCENT, ACCENT_SURFACE, LINE, MUTED, S_LABEL, S_SUB, WARNING_C, D, T, est, hh, state,
)


def edge(d, pts, dashed=False, arrow=True, color=LINE, sw=1.5):
    d.line(pts, color=color, arrow=arrow, dashed=dashed, sw=sw)


def label(d, x, y, w, text, color=MUTED, size=14, align="center"):
    T(d, x, y, w, text, size, color, align=align, step=19)


def heading(d, x, y, w, text):
    if est(text, S_LABEL, True) > w:
        print(f"WARN heading {text}", file=sys.stderr)
    d.text(x, y, w, 20, text, S_LABEL, MUTED, bold=True)


# ---------------------------------------------------------------- 1 Reference Application の構成
def app():
    d = D()
    heading(d, 0, 0, 1100, "Reference Application（Flow Business。#/reference-app）の構成")
    # 1 つの模擬のバックエンド
    y0 = 40
    state(d, 0, y0, 1100, hh(2), "1 つの模擬のバックエンド（createReferenceBackend。ページのメモリだけ）",
          ["顧客、契約、ジョブ、通知、メンバー、ロール、設定を、20 種類の画面が共有する",
           "認証、認可、スコープ、版、冪等キー、結果の照会を、要求ごとに検証する"], fill=ACCENT_SURFACE, stroke=ACCENT)
    # 枠
    y1 = y0 + hh(2) + 40
    state(d, 0, y1, 1100, hh(2), "枠（ReferencePreview）：ルーター、未保存の変更、セッション、スコープ",
          ["画面の内容は、スコープ、route、対象、履歴の項目ごとに作り直す。layout は作り直さない",
           "セッションを失ったら再認証の画面。別の利用者なら最初の画面。検証用の操作は製品の UI の外"])
    edge(d, [(550, y0 + hh(2) + 4), (550, y1 - 4)])
    # layout の 2 種類
    y2 = y1 + hh(2) + 40
    LW = 520
    state(d, 0, y2, LW, hh(4), "認証の画面（Minimal Shell）",
          ["Sign In、Sign Up、Account Recovery", "Initial Setup（組織に所属していない利用者）", "layout は囲まない", "画面が自分の main を持つ"])
    state(d, 580, y2, LW, hh(4), "組織の画面（App Shell。app-shell.tsx）",
          ["Sidebar（権限で入口を絞る）",
           "アカウントメニュー（組織の切り替え、ログアウト）",
           "通知センター、System Banner（接続とサービスの状態）",
           "ホームの上部に Getting Started の Checklist"], fill=ACCENT_SURFACE, stroke=ACCENT)
    edge(d, [(260, y1 + hh(2) + 4), (260, y2 - 4)])
    edge(d, [(840, y1 + hh(2) + 4), (840, y2 - 4)])
    # Sidebar の入口
    y3 = y2 + hh(4) + 40
    heading(d, 580, y3, LW, "Sidebar の入口（業務の順序。20 種類すべては並べない）")
    items = [
        ("ホーム", "Strategic Dashboard（閲覧できない利用者は顧客の一覧）"),
        ("業務の状況", "Operational Dashboard"),
        ("顧客", "Data List → Detail、Create、Edit、契約の登録"),
        ("分析", "Analysis Overview → Comparison、Drill-down"),
        ("取り込み", "Import"),
        ("管理", "Member Management、Role Management"),
        ("設定", "Profile → Organization、Notification Settings"),
    ]
    for k, (name, sub) in enumerate(items):
        state(d, 580, y3 + 32 + k * (hh(1) + 10), LW, hh(1), name, [sub])
    # 個別のプレビュー
    state(d, 0, y3 + 32, LW, hh(3), "個別のプレビュー（#/pages-<page>）",
          ["同じ Registry の Page と、同じ接続（各グループの route の描画）", "ページごとに独立した模擬のバックエンド",
           "ほかのグループの route は、検証用の表示"], dashed=True)
    T(d, 0, y3 + 32 + 7 * (hh(1) + 10) + 16, 1100,
      "Registry の Page（registry/pages/）は、データ、コールバック、状態だけを受け取る。\nReference Application は、Page と接続のコードを複製しない（reference-app.tsx が route の描画を集める）。",
      S_SUB, MUTED)
    d.save("pages-integration-app")


# ---------------------------------------------------------------- 2 主な画面の移動
def flows():
    d = D()
    heading(d, 0, 0, 1200, "主な画面の移動（Reference Application）")
    W, H = 230, hh(1)
    col = [0, 290, 580, 870]
    # 行 1：認証からホームへ
    y = 40
    state(d, col[0], y, W, H, "Sign In / Sign Up", ["招待から登録"])
    state(d, col[1], y, W, H, "Initial Setup", ["組織がない利用者だけ"])
    state(d, col[2], y, W, H, "ホーム", ["Strategic Dashboard"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, col[3], y, W, H, "Getting Started", ["ホームの上部の Checklist"])
    edge(d, [(col[0] + W + 4, y + H / 2), (col[1] - 4, y + H / 2)])
    edge(d, [(col[1] + W + 4, y + H / 2), (col[2] - 4, y + H / 2)])
    edge(d, [(col[2] + W + 4, y + H / 2), (col[3] - 4, y + H / 2)], dashed=True, arrow=False)
    edge(d, [(col[0] + W / 2, y + H + 4), (col[0] + W / 2, y + H + 24), (col[2] + W / 2 - 40, y + H + 24), (col[2] + W / 2 - 40, y + H + 4)], dashed=True)
    label(d, col[0], y + H + 26, col[2] - col[0] + W - 40, "組織に所属している利用者は、ログインの後の画面（個人の設定）へ")
    # 行 2：顧客
    y2 = y + H + 130
    state(d, col[0], y2, W, H, "Data List", ["検索、絞り込み、選択"])
    state(d, col[1], y2, W, H, "簡易の詳細（Sheet）", ["非モーダル"])
    state(d, col[2], y2, W, H, "Record Detail", ["契約、業務の履歴"])
    state(d, col[3], y2, W, H, "Record Edit", ["保存 → 元の画面へ"])
    edge(d, [(col[0] + W + 4, y2 + H / 2), (col[1] - 4, y2 + H / 2)])
    edge(d, [(col[1] + W + 4, y2 + H / 2), (col[2] - 4, y2 + H / 2)])
    edge(d, [(col[2] + W + 4, y2 + H / 2), (col[3] - 4, y2 + H / 2)])
    edge(d, [(col[3] + W / 2, y2 - 4), (col[3] + W / 2, y2 - 20), (col[0] + W / 2, y2 - 20), (col[0] + W / 2, y2 - 4)], dashed=True)
    label(d, col[1], y2 - 44, 2 * 290, "戻る：条件、ページ、選択、スクロール（AppShellMain）、フォーカスを復元")
    # 行 3：契約と指標
    y3 = y2 + H + 70
    state(d, col[0], y3, W, H, "Record Create", ["Checklist の作業から"])
    state(d, col[2], y3, W, H, "契約の登録", ["Multi-step Registration"])
    state(d, col[3], y3, W, H, "ホーム、分析の MRR", ["契約から集計し直す"], fill=ACCENT_SURFACE, stroke=ACCENT)
    edge(d, [(col[0] + W + 4, y3 + H / 2), (col[2] - 4, y3 + H / 2)])
    label(d, col[0] + W, y3 + H / 2 - 26, col[2] - col[0] - W, "登録 → Detail（MRR は変わらない）")
    edge(d, [(col[2] + W / 2, y2 + H + 4), (col[2] + W / 2, y3 - 4)])
    edge(d, [(col[2] + W + 4, y3 + H / 2), (col[3] - 4, y3 + H / 2)])
    # 行 4：分析
    y4 = y3 + H + 70
    state(d, col[0], y4, W, H, "Analysis Overview", ["ホームから同じ条件で"])
    state(d, col[1], y4, W, H, "Comparison Report", ["期間を比べる"])
    state(d, col[2], y4, W, H, "Drill-down Detail", ["実際に集計した期間と条件"])
    state(d, col[3], y4, W, H, "Record Detail / Edit", ["戻ると明細の行へフォーカス"])
    for k in range(3):
        edge(d, [(col[k] + W + 4, y4 + H / 2), (col[k + 1] - 4, y4 + H / 2)])
    # 行 5：取り込みと処理の状況
    y5 = y4 + H + 70
    state(d, col[0], y5, W, H, "Import", ["一覧の「CSV から取り込む」"])
    state(d, col[1], y5, W, H, "処理の結果", ["jobId。失敗した行の再処理"])
    state(d, col[2], y5, W, H, "通知センター", ["処理の完了の通知"])
    state(d, col[3], y5, W, H, "Operational Dashboard", ["「取り込みの結果を確認」"])
    edge(d, [(col[0] + W + 4, y5 + H / 2), (col[1] - 4, y5 + H / 2)])
    edge(d, [(col[1] + W + 4, y5 + H / 2), (col[2] - 4, y5 + H / 2)])
    edge(d, [(col[3] + W / 2, y5 + H + 4), (col[3] + W / 2, y5 + H + 24), (col[1] + W / 2, y5 + H + 24), (col[1] + W / 2, y5 + H + 4)])
    label(d, col[1] + W / 2, y5 + H + 26, col[3] - col[1], "結果が不明のジョブは、再実行ではなく照会")
    # 行 6：設定と権限
    y6 = y5 + H + 90
    state(d, col[0], y6, W, H, "Notification Settings", ["アプリ内の配信の有無"])
    state(d, col[1], y6, W, H, "通知センター", ["配信しない種類は届かない"])
    state(d, col[2], y6, W, H, "Member / Role", ["ロールと権限の変更"])
    state(d, col[3], y6, W, H, "関連する画面", ["Sidebar の入口と操作を保護"], stroke=WARNING_C)
    edge(d, [(col[0] + W + 4, y6 + H / 2), (col[1] - 4, y6 + H / 2)])
    edge(d, [(col[2] + W + 4, y6 + H / 2), (col[3] - 4, y6 + H / 2)])
    T(d, 0, y6 + H + 28, 4 * 290 - 60,
      "通知から対象へ：未保存の変更を確かめ、実際に移動したときだけ既読にする。削除された対象は「見つかりません」と一覧へ戻る操作。\n組織の切り替え（A → B → A）、ログアウト、セッションの失効：前の利用者と組織のデータ、通知、Toast、入力、応答を混ぜない。",
      S_SUB, MUTED)
    d.save("pages-integration-flows")


app()
flows()
