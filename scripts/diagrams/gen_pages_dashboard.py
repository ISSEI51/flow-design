"""Pages Dashboard diagrams (pages-dashboard-*.drawio): Strategic Dashboard and Operational Dashboard.

Usage: python3 -I scripts/diagrams/gen_pages_dashboard.py [output_dir]
Saves pages-dashboard-flow (the reading order and the regions of both pages)
and pages-dashboard-connections (where each page leads, and which routes are not connected yet).
Visual vocabulary and helpers come from gen.py and sa_common.py. The output is deterministic.
"""
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sa_common import (  # noqa: E402
    ACCENT, ACCENT_SURFACE, LINE, MUTED, S_LABEL, S_SUB, SURFACE, D, T, est, hh, num, state,
)


def edge(d, pts, dashed=False, arrow=True, color=LINE, sw=1.5):
    d.line(pts, color=color, arrow=arrow, dashed=dashed, sw=sw)


def heading(d, x, y, w, text):
    if est(text, S_LABEL, True) > w:
        print(f"WARN heading {text}", file=sys.stderr)
    d.text(x, y, w, 20, text, S_LABEL, MUTED, bold=True)


def label(d, x, y, w, text, color=MUTED, size=14, align="center"):
    T(d, x, y, w, text, size, color, align=align, step=19)


# ---------------------------------------------------------------- 1 2 つの Page の思考の順と構成
def flow():
    d = D()
    W = 470
    GAP = 80
    LX, RX = 36, 36 + W + GAP + 36
    strategic = [
        ("現在の状況", "主要な指標", ["MRR（48px）と 3〜4 個の指標（28px）", "過去との比較と、目標を別に示す"], True),
        ("推移", "選んだ指標の推移（全幅、320px）", ["今回の期間と、比較の期間の系列", "集計の途中の区間は点線"], False),
        ("増減の要因と内訳", "MRR の増減、プラン別・地域別", ["期首 + 増減 = 期末。プランの行の合計 = 全体", "行の選択で、ほかの領域を絞り込む"], False),
        ("確認が必要な事項", "実際の判断の対象だけ", ["解約率の上限の超過、MRR の減少", "対象がなければ、領域を置かない"], False),
        ("次の操作", "分析、明細、一覧へ", ["実際に集計した期間と条件を渡す"], False),
    ]
    operational = [
        ("異常", "対応が必要な事項", ["接続、機能の障害、結果を確認できない処理", "確認できるまで「問題なし」とせず、操作を止める"], True),
        ("状況と進捗", "今日の状況", ["処理した件数と目標、業務時間の経過", "業務の実績とジョブの件数を分ける"], False),
        ("処理の対象", "処理を待っている申込", ["承認、却下（確認の後）、結果不明は状態を確認", "新着は件数を示し、押したときに加える"], False),
        ("詳細", "システムの処理の状況（ジョブ）", ["キャンセルの要求 ≠ 停止、結果不明 ≠ 失敗", "取り込みの結果へ移る"], False),
    ]

    def column(x, title, rows):
        heading(d, x - 36, 0, W + 36, title)
        y = 36
        for k, (step, name, subs, primary) in enumerate(rows):
            h = hh(len(subs) + 1)
            num(d, str(k + 1), x - 18, y + h / 2)
            state(d, x, y, W, h, name, [f"〈{step}〉", *subs], fill=ACCENT_SURFACE if primary else SURFACE, stroke=ACCENT if primary else "none")
            if k < len(rows) - 1:
                edge(d, [(x + W / 2, y + h + 4), (x + W / 2, y + h + 26)])
            y += h + 30
        return y

    b1 = column(LX, "Strategic Dashboard（経営の判断）", strategic)
    b2 = column(RX, "Operational Dashboard（業務の対応）", operational)
    bottom = max(b1, b2)
    T(d, 0, bottom + 8, RX + W, "どちらも、ページの最大幅は 1440px。自然な縦のスクロールで読み、狭い画面では 1 列にする（並びの順は変えない）。\n領域ごとに取得し、読み込み、再取得、失敗を示す。1 つの領域の失敗で、ほかの領域を隠さない。\nOperational Dashboard は、モバイルでも、対応が必要な事項と今日の進捗が最初に来る。", S_SUB, MUTED)
    d.save("pages-dashboard-flow")


# ---------------------------------------------------------------- 2 画面の間の移動
def connections():
    d = D()
    BW = 300
    H2 = hh(2)
    # 中央：2 つの Page
    CX = 380
    state(d, CX, 40, BW, H2, "Strategic Dashboard", ["dashboard.strategic", "期間、比較、絞り込み、指標を URL に"], fill=ACCENT_SURFACE, stroke=ACCENT)
    OY = 40 + H2 + 200
    state(d, CX, OY, BW, H2, "Operational Dashboard", ["dashboard.operational", "jobId：示す処理"], fill=ACCENT_SURFACE, stroke=ACCENT)
    heading(d, CX, 0, BW + 40, "Dashboard（この担当）")

    # 右：Strategic から移る先
    RX = CX + BW + 140
    heading(d, RX, 0, BW, "Analytics、Data Management")
    targets = [
        ("Analysis Overview", ["analytics.overview", "同じ期間、比較、絞り込み、指標"]),
        ("Comparison Report", ["analytics.comparison", "2 つの期間を表で比べる"]),
        ("Drill-down Detail", ["analytics.drill-down", "指標、期間、条件、区分、source"]),
        ("Data List", ["data.list", "契約中、地域、プラン"]),
    ]
    ty = 40
    sy = 40 + H2 / 2
    for k, (name, subs) in enumerate(targets):
        state(d, RX, ty, BW, H2, name, subs, dashed=True, stroke=LINE, fill="none")
        # 線が交差しないよう、最初の行き先は水平に、ほかは下から出す線ほど左で折り返す
        if k == 0:
            edge(d, [(CX + BW + 6, ty + H2 / 2), (RX - 6, ty + H2 / 2)])
        else:
            bx = CX + BW + 30 + (len(targets) - k) * 18
            ey = sy + k * 12
            edge(d, [(CX + BW + 6, ey), (bx, ey), (bx, ty + H2 / 2), (RX - 6, ty + H2 / 2)])
        ty += H2 + 20
    label(d, CX + BW + 4, sy - 70, 130, "移動の前に\n位置と選択を記録", align="left")

    # 右下：Operational から移る先
    oy2 = ty + 30
    heading(d, RX, oy2 - 30, BW, "Workflows、Data Management")
    state(d, RX, oy2, BW, H2, "Import", ["workflow.import", "jobId：取り込みの結果"], dashed=True, stroke=LINE, fill="none")
    state(d, RX, oy2 + H2 + 20, BW, H2, "Record Detail", ["data.detail", "customerId：申込の顧客"], dashed=True, stroke=LINE, fill="none")
    # Operational Dashboard の下から出す（Strategic Dashboard からの線と交差させない）
    edge(d, [(CX + BW - 90, OY + H2 + 6), (CX + BW - 90, oy2 + H2 / 2), (RX - 6, oy2 + H2 / 2)])
    edge(d, [(CX + BW - 150, OY + H2 + 6), (CX + BW - 150, oy2 + H2 * 1.5 + 20), (RX - 6, oy2 + H2 * 1.5 + 20)])

    # 左：入口
    LX = 0
    heading(d, LX, 0, 320, "入口（Integration Review で接続）")
    state(d, LX, 40, 280, H2, "ログインの後の既定の画面", ["startDestination", "Sidebar から開く（新しい状態）"], dashed=True, stroke=LINE, fill="none")
    state(d, LX, OY, 280, H2, "通知", ["ジョブの通知（取り込み以外）", "destinationForTarget → jobId"], dashed=True, stroke=LINE, fill="none")
    edge(d, [(286, 40 + H2 / 2), (CX - 6, 40 + H2 / 2)])
    edge(d, [(286, OY + H2 / 2), (CX - 6, OY + H2 / 2)])
    # 戻る
    edge(d, [(CX + BW / 2, 40 + H2 + 6), (CX + BW / 2, OY - 6)], dashed=True)
    label(d, CX + BW / 2 + 8, 40 + H2 + 70, BW / 2, "Sidebar（08）", align="left")

    bottom = max(oy2 + 2 * H2 + 20, OY + H2)
    T(d, 0, bottom + 32, RX + BW, "実線の箱：この担当の Page。破線の箱：ほかの担当の Page（個別のプレビューでは、検証用の表示になる）。\n戻る・進むで Strategic Dashboard に戻ると、条件（URL）、スクロール、押したリンクへのフォーカス、Cross-filtering の選択を復元する。\n結果が不明の処理は、移動の先で再実行せずに照会する（Import は jobId の結果、Operational Dashboard は jobs.get）。", S_SUB, MUTED)
    d.save("pages-dashboard-connections")


flow()
connections()
