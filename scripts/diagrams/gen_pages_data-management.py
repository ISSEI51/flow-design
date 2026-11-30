"""Pages / Data Management diagrams (pages-data-management-*.drawio).

Usage: python3 -I scripts/diagrams/gen_pages_data-management.py [output_dir]
Saves pages-data-management-structure (the order of information in the four pages) and
pages-data-management-flow (the transitions of list, quick view, detail, create and edit).
Visual vocabulary and helpers come from gen.py and sa_common.py. The output is deterministic.
"""
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sa_common import (  # noqa: E402
    ACCENT, ACCENT_SURFACE, LINE, MUTED, S_LABEL, S_SUB, SURFACE, T, D, est, hh, state, alabel,
)


def heading(d, x, y, w, text):
    if est(text, S_LABEL, True) > w:
        print(f"WARN heading {text}", file=sys.stderr)
    d.text(x, y, w, 20, text, S_LABEL, MUTED, bold=True)


def column(d, x, w, title, width_note, items, y0=0):
    """1 つの Page の、上から下への情報の順序"""
    heading(d, x, y0, w, title)
    T(d, x, y0 + 26, w, width_note, S_SUB, MUTED)
    y = y0 + 64
    for k, (name, subs, emphasis) in enumerate(items):
        h = hh(len(subs))
        state(d, x, y, w, h, f"{k + 1}  {name}", subs, fill=ACCENT_SURFACE if emphasis else SURFACE, stroke=ACCENT if emphasis else "none")
        if k < len(items) - 1:
            d.line([(x + w / 2, y + h + 2), (x + w / 2, y + h + 22)], color=LINE)
        y += h + 24
    return y


# ---------------------------------------------------------------- 1 4 つの Page の構成（情報の順序）
def structure():
    d = D()
    W, G = 300, 40
    xs = [k * (W + G) for k in range(4)]
    column(d, xs[0], W, "Data List", "幅の上限なし", [
        ("顧客", ["見出しと、登録（主要な操作）", "取り込み（2 番目の操作）"], False),
        ("検索と絞り込み", ["検索欄、契約の状態、担当者", "その他の条件（隠れた条件は Chip）"], False),
        ("件数と操作", ["件数、または選択と一括操作", "エクスポート、表示（列と行の高さ）"], False),
        ("表", ["会社名、契約の状態、月額、担当者", "行の操作（詳細、編集、アーカイブ）"], True),
        ("ページ送り", ["件数の変更は先頭の行を保つ"], False),
        ("簡易の詳細", ["非モーダルの Sheet", "詳細を開く、編集"], False),
    ])
    column(d, xs[1], W, "Record Detail", "最大 960px", [
        ("会社名", ["Breadcrumb、地域と担当者", "編集、その他の操作（削除は分ける）"], False),
        ("状態", ["契約の状態、月額、記録"], True),
        ("基本の情報", ["地域、担当者、連絡先、メモ"], False),
        ("契約", ["契約の一覧、契約の登録"], False),
        ("業務の履歴", ["発生した時点の値", "この領域だけの失敗を示す"], False),
    ])
    column(d, xs[2], W, "Record Create", "最大 640px、左寄せ", [
        ("会社名", ["入力が止まった後に重複を確かめる"], True),
        ("地域", ["電話番号からの推定は、選んだ時だけ"], False),
        ("担当者", ["初期値は登録する本人"], False),
        ("連絡先とメモ", ["必要なときに開く"], False),
        ("保存できない理由と操作", ["登録する、キャンセル", "結果が不明なら照会する"], False),
    ])
    column(d, xs[3], W, "Record Edit", "最大 640px、左寄せ", [
        ("登録と同じ項目と順序", ["保存した値を基準にする", "変更がなければ保存しない"], False),
        ("ほかの人の変更", ["版で検出し、両方の値を示す", "黙って上書きも破棄もしない"], True),
        ("保存できない理由と操作", ["権限、接続、IME、確認中", "結果が不明なら照会する"], False),
    ])
    T(d, 0, 760, 4 * W + 3 * G, "数字は、利用者が理解して行動する順序（上から下）。強調した段は、各 Page で判断の中心になる情報。", S_SUB, MUTED)
    d.save("pages-data-management-structure")


# ---------------------------------------------------------------- 2 画面の間の移動（CRUD）
def flow():
    d = D()
    BW, BH = 220, hh(1)
    LIST = (0, 120)
    SHEET = (330, 0)
    DETAIL = (330, 240)
    EDIT = (660, 240)
    CREATE = (330, 440)
    OTHER = (660, 440)

    def box(p, title, sub, dashed=False, accent=False):
        state(d, p[0], p[1], BW, BH, title, [sub], dashed=dashed, stroke=ACCENT if accent else (LINE if dashed else "none"), fill="none" if dashed else (ACCENT_SURFACE if accent else SURFACE))

    box(LIST, "Data List", "条件、ページ、選択、位置", accent=True)
    box(SHEET, "簡易の詳細（Sheet）", "一覧の上で、続けて確かめる")
    box(DETAIL, "Record Detail", "状態、契約、業務の履歴")
    box(EDIT, "Record Edit", "版を照合して保存する")
    box(CREATE, "Record Create", "最小限の項目から登録する")
    box(OTHER, "ほかの担当の画面", "取り込み、契約の登録", dashed=True)

    cy = lambda p: p[1] + BH / 2  # noqa: E731
    d.line([(LIST[0] + BW, cy(LIST) - 20), (SHEET[0] - 8, cy(SHEET))], color=LINE)
    alabel(d, 310, 100, 120, "行を選ぶ")
    d.line([(SHEET[0] + BW / 2, SHEET[1] + BH + 2), (DETAIL[0] + BW / 2, DETAIL[1] - 8)], color=LINE)
    alabel(d, SHEET[0] + BW / 2 + 70, 150, 120, "詳細を開く", align="left")
    d.line([(LIST[0] + BW, cy(LIST) + 20), (DETAIL[0] - 8, cy(DETAIL))], color=LINE)
    # 一覧から編集へ（行の操作、簡易の詳細の「編集」）。保存とキャンセルは、開いた元の画面（一覧）へ戻る
    d.line([(SHEET[0] + BW, cy(SHEET)), (EDIT[0] + BW / 2, cy(SHEET)), (EDIT[0] + BW / 2, EDIT[1] - 8)], color=LINE)
    alabel(d, EDIT[0] + BW / 2 + 10, 12, 260, "編集（行の操作、Sheet から）", align="left")
    alabel(d, EDIT[0] + BW / 2 + 150, 150, 260, "保存・戻るは、開いた元の画面へ", color=ACCENT, align="left")
    d.line([(DETAIL[0] + BW, cy(DETAIL) - 14), (EDIT[0] - 8, cy(EDIT) - 14)], color=LINE)
    alabel(d, 615, 234, 80, "編集")
    d.line([(EDIT[0] - 2, cy(EDIT) + 14), (DETAIL[0] + BW + 8, cy(DETAIL) + 14)], color=ACCENT)
    alabel(d, 605, 312, 100, "保存・戻る", color=ACCENT)
    d.line([(LIST[0] + BW / 2, LIST[1] + BH + 2), (LIST[0] + BW / 2, cy(CREATE)), (CREATE[0] - 8, cy(CREATE))], color=LINE)
    alabel(d, 230, 452, 120, "登録")
    d.line([(CREATE[0] + BW / 2, CREATE[1] - 2), (DETAIL[0] + BW / 2, DETAIL[1] + BH + 8)], color=ACCENT)
    alabel(d, CREATE[0] + BW / 2 + 112, 392, 200, "登録した顧客（置き換え）", color=ACCENT, align="left")
    d.line([(DETAIL[0], cy(DETAIL) + 30), (LIST[0] + BW + 8, cy(LIST) + 50)], color=ACCENT, dashed=True)
    alabel(d, 200, 262, 140, "戻る（復元）", color=ACCENT)
    d.line([(DETAIL[0] + BW - 60, DETAIL[1] + BH + 2), (OTHER[0] + 40, OTHER[1] - 8)], color=LINE, dashed=True)
    alabel(d, OTHER[0] + 240, 380, 320, "契約の登録（詳細から）、取り込み（一覧から）\n未接続の間は、検証用の表示", align="left")
    T(d, 0, 560, 880, "一覧へ戻ると、検索語、絞り込み、並び順、ページ、ID の選択、縦横のスクロール、開いた行へのフォーカスを復元する。\n対象が条件の外へ変わった、削除された場合は、同じ位置の行か検索欄へフォーカスを移す。削除の後は一覧へ戻る。", S_SUB, MUTED)
    d.save("pages-data-management-flow")


structure()
flow()
