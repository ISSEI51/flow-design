"""Pages analytics diagrams (pages-analytics-*.drawio): Analysis Overview, Comparison Report, Drill-down Detail.

Usage: python3 -I scripts/diagrams/gen_pages_analytics.py [output_dir]
Saves pages-analytics-flow, pages-analytics-comparison and pages-analytics-drill.
Visual vocabulary and helpers come from gen.py and sa_common.py. The output is deterministic.
"""
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sa_common import (  # noqa: E402
    ACCENT, ACCENT_SURFACE, LINE, MUTED, S_LABEL, S_SUB, SURFACE, TEXT, D, T, est, hh, state,
)


def edge(d, pts, dashed=False, arrow=True, color=LINE, sw=1.5):
    d.line(pts, color=color, arrow=arrow, dashed=dashed, sw=sw)


def label(d, x, y, w, text, color=MUTED, size=14, align="center"):
    T(d, x, y, w, text, size, color, align=align, step=19)


def heading(d, x, y, w, text):
    if est(text, S_LABEL, True) > w:
        print(f"WARN heading {text}", file=sys.stderr)
    d.text(x, y, w, 20, text, S_LABEL, MUTED, bold=True)


def steps(d, x, y, w, title, items, accent=False):
    """画面の枠と、考える順の領域"""
    h = 40 + len(items) * 52 + 12
    d.rect(x, y, w, h, fill="none", stroke=ACCENT if accent else LINE, r=16, sw=1.2)
    T(d, x + 16, y + 12, w - 32, title, 16, TEXT, bold=True)
    for k, it in enumerate(items):
        state(d, x + 16, y + 44 + k * 52, w - 32, 44, it, fill=ACCENT_SURFACE if accent else SURFACE, tsize=15)
    return h


# ---------------------------------------------------------------- 1 分析の流れと、画面の間の移動
def flow():
    d = D()
    W = 300
    G = 90
    xs = [0, W + G, 2 * (W + G)]
    heading(d, 0, 0, 900, "考える順：現在の状況 → 変化 → 原因（内訳） → 具体的な対象（明細） → 次の操作")
    y = 36
    h1 = steps(d, xs[0], y, W, "Analysis Overview", ["主要な指標（3〜5 個）", "推移（指標、集計単位、表示）", "内訳（区分を選ぶと絞り込む）", "明細の上位と、次の操作"], accent=True)
    h2 = steps(d, xs[1], y, W, "Comparison Report", ["現在の期間と比較期間", "主要な差", "時系列（現在と比較期間）", "分類別の差、増減の内訳", "詳細表（目標との差）"], accent=True)
    h3 = steps(d, xs[2], y, W, "Drill-down Detail", ["元の指標、期間、条件、区分", "件数と、指標の母集団の違い", "検索、並べ替え、ページ", "簡易の詳細（Sheet）"], accent=True)
    # 画面の間の移動
    ay = y + 70
    edge(d, [(xs[0] + W + 6, ay), (xs[1] - 6, ay)])
    label(d, xs[0] + W, ay - 26, G, "同じ条件")
    edge(d, [(xs[1] - 6, ay + 24), (xs[0] + W + 6, ay + 24)])
    by = y + max(h1, h2, h3) + 40
    # Overview と Comparison から明細へ
    edge(d, [(xs[0] + W / 2, y + h1 + 6), (xs[0] + W / 2, by), (xs[2] + W / 2 - 40, by), (xs[2] + W / 2 - 40, y + h3 + 6)])
    edge(d, [(xs[1] + W / 2, y + h2 + 6), (xs[1] + W / 2, by)], arrow=False)
    label(d, xs[0] + W / 2 + 10, by + 8, 600, "明細へ：実際に集計した期間（固定の日付）、条件、選んだ区分（「その他」は区分の集合）", align="left")
    # 戻る
    ry = by + 60
    edge(d, [(xs[2] + W / 2 + 40, y + h3 + 6), (xs[2] + W / 2 + 40, ry), (xs[0] + 40, ry), (xs[0] + 40, y + h1 + 6)], dashed=True)
    label(d, xs[0] + 50, ry + 8, 700, "戻る：履歴を戻り、条件、内訳の選択、スクロール、押したリンクへのフォーカスを復元する", align="left")
    # 業務の画面
    dy = ry + 70
    state(d, xs[2], dy, W, hh(1), "顧客の詳細と編集", ["Data Management の画面"], dashed=True, stroke=LINE, fill="none")
    edge(d, [(xs[2] + W - 30, y + h3 + 6), (xs[2] + W - 30, dy - 6)])
    T(d, xs[2] + W - 20, dy - 52, 200, "Sheet から", S_SUB, MUTED)
    T(d, 0, dy + 12, xs[2] - 40, "検索語は URL に入れず、履歴の項目の記録に持つ。\n並び順、ページ、開いている明細は URL の条件。\n戻ったときは、開いていた行のボタンへフォーカスを戻す。", S_SUB, MUTED)
    d.save("pages-analytics-flow")


# ---------------------------------------------------------------- 2 比較の意味
def comparison():
    d = D()
    CW = 280
    heading(d, 0, 0, 900, "指標の種類ごとに、比較の方式を決める（Registry の comparisonRange）")
    kinds = [
        ("時点の値", "MRR、契約企業数", "同じ時点", "期間の最終日と、比較期間の最終日"),
        ("期間の合計", "売上、解約した企業", "分析の条件の方式", "暦の期間、または同じ経過日数"),
        ("率", "解約率", "分析の条件の方式", "差は pt。分母も示す"),
    ]
    for k, (kind, ex, basis, sub) in enumerate(kinds):
        x = k * (CW + 40)
        state(d, x, 36, CW, hh(1), kind, [ex])
        edge(d, [(x + CW / 2, 36 + hh(1) + 6), (x + CW / 2, 36 + hh(1) + 50)])
        state(d, x, 36 + hh(1) + 56, CW, hh(1), basis, [sub], fill=ACCENT_SURFACE, stroke=ACCENT)
    y = 36 + 2 * hh(1) + 100
    heading(d, 0, y, 900, "増減を示さず、理由を示す場合")
    cases = [
        ("公平でない比較", "今日を含む（集計の途中）\n日数が異なる暦の期間"),
        ("比べられない値", "欠損（0 として扱わない）\n有限でない値"),
        ("使えなくなった比較", "期間が重なる比較期間\n黙って別の比較にしない"),
    ]
    for k, (t, s) in enumerate(cases):
        x = k * (CW + 40)
        d.rect(x, y + 32, CW, 96, fill=SURFACE, r=12)
        T(d, x + 16, y + 44, CW - 32, t, 16, TEXT, bold=True)
        T(d, x + 16, y + 72, CW - 32, s, S_SUB, MUTED)
    y2 = y + 160
    heading(d, 0, y2, 900, "比較の対象と表記")
    T(d, 0, y2 + 32, 3 * CW + 80, "比較の対象：前月、前四半期、前年同期、直前の同じ長さの期間、期間の指定、比較しない。\n目標は、比較の対象とは別の条件（1 か月の全体の期間で、絞り込みがない場合だけ）。\n基準値が 0 か負の場合は増減率を示さず、実数差を示す。目標 0 は「0 を目標にする」設定で、未設定（欠損）とは別。\n線の種類：現在は実線、比較期間は灰色の破線、目標は紫の破線とラベル、集計の途中の区間は点線。凡例と説明の文でも区別する。", S_SUB, MUTED)
    d.save("pages-analytics-comparison")


# ---------------------------------------------------------------- 3 Drill-down の条件の引き継ぎ
def drill():
    d = D()
    W = 260
    heading(d, 0, 0, 1000, "明細の条件は、集計に実際に使った値の積集合にする（Registry の scopeFilters と同じ規則）")
    srcs = [
        ("実際の期間", ["応答の meta の期間", "相対期間も固定の日付"]),
        ("ページ全体の条件", ["プラン、地域、契約期間", "担当者"]),
        ("内訳の選択", ["推移と明細にだけ適用", "主要な指標には適用しない"]),
        ("選んだ区分", ["区分の集合を渡す", "「その他」は含まれる区分"]),
    ]
    for k, (t, s) in enumerate(srcs):
        state(d, k * (W + 24), 36, W, hh(2), t, s)
    total = 4 * W + 3 * 24
    my = 36 + hh(2) + 60
    for k in range(4):
        cx = k * (W + 24) + W / 2
        edge(d, [(cx, 36 + hh(2) + 6), (cx, my - 18)], arrow=False)
    edge(d, [(W / 2, my - 18), (total - W / 2, my - 18)], arrow=False)
    edge(d, [(total / 2, my - 18), (total / 2, my - 6)])
    state(d, total / 2 - 200, my, 400, hh(1), "明細の条件（積集合）", ["analytics.details に、そのまま渡す"], fill=ACCENT_SURFACE, stroke=ACCENT)
    oy = my + hh(1) + 60
    BW = (total - 40) / 2
    edge(d, [(total / 2 - 100, my + hh(1) + 6), (total / 2 - 100, oy - 30), (BW / 2, oy - 30), (BW / 2, oy - 6)])
    edge(d, [(total / 2 + 100, my + hh(1) + 6), (total / 2 + 100, oy - 30), (total - BW / 2, oy - 30), (total - BW / 2, oy - 6)])
    state(d, 0, oy, BW, hh(2), "重なる：明細", ["件数と、指標の値・母集団の違いを示す", "閲覧の権限がない明細は除き、方針に従い件数を示す"])
    state(d, total - BW, oy, BW, hh(2), "重ならない：対象なし（conflict）", ["全件の明細にしない", "分析の画面で、条件か区分を選び直す"], dashed=True, stroke=LINE, fill="none")
    T(d, 0, oy + hh(2) + 28, total, "率の明細は分子（解約した企業）。時点の指標の明細は、期間の最終日に該当する記録。不正な条件は、サーバーが拒否する（再試行を置かない）。", S_SUB, MUTED)
    d.save("pages-analytics-drill")


flow()
comparison()
drill()
