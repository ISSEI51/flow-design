"""Pages Workflows diagrams (pages-workflows-*.drawio): Multi-step Registration and Import.

Usage: python3 -I scripts/diagrams/gen_pages_workflows.py [output_dir]
Saves pages-workflows-registration, pages-workflows-import and pages-workflows-recovery.
Visual vocabulary and helpers come from gen.py and sa_common.py. The output is deterministic.
"""
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sa_common import (  # noqa: E402
    ACCENT, ACCENT_SURFACE, LINE, MUTED, S_LABEL, S_SUB, WARNING_C, D, T, est, hh, num, state,
)


def edge(d, pts, dashed=False, arrow=True, color=LINE, sw=1.5):
    d.line(pts, color=color, arrow=arrow, dashed=dashed, sw=sw)


def label(d, x, y, w, text, color=MUTED, size=14, align="center"):
    T(d, x, y, w, text, size, color, align=align, step=19)


def heading(d, x, y, w, text):
    if est(text, S_LABEL, True) > w:
        print(f"WARN heading {text}", file=sys.stderr)
    d.text(x, y, w, 20, text, S_LABEL, MUTED, bold=True)


# ---------------------------------------------------------------- 1 契約の登録の手順と、登録の結果
def registration():
    d = D()
    W, H, G = 220, hh(2), 56
    xs = [k * (W + G) for k in range(4)]
    y = 40
    heading(d, 0, 0, 900, "契約の登録（Multi-step Registration）の手順")
    state(d, xs[0], y, W, H, "1 顧客", ["検索して、有効な顧客を選ぶ", "詳細から開くと完了済み"])
    state(d, xs[1], y, W, H, "2 契約の内容", ["プラン、追加の席数（任意）", "契約期間、開始日、月額"])
    state(d, xs[2], y, W, H, "3 確認", ["重要な項目と「変更」", "確認の Dialog を重ねない"])
    state(d, xs[3], y, W, H, "登録", ["handleSubmit で 1 回だけ", "operationId と顧客の版"], fill=ACCENT_SURFACE, stroke=ACCENT)
    for k in range(3):
        edge(d, [(xs[k] + W + 6, y + H / 2 - 10), (xs[k + 1] - 6, y + H / 2 - 10)])
        edge(d, [(xs[k + 1] - 6, y + H / 2 + 14), (xs[k] + W + 6, y + H / 2 + 14)], dashed=True)
    label(d, xs[0] + W, y + H / 2 - 34, G, "次へ")
    label(d, xs[0] + W, y + H / 2 + 20, G, "戻る")
    # 依存：プラン → 追加の席数の上限
    dy = y + H + 28
    T(d, xs[0], dy, 4 * W + 3 * G, "次へは、手順の入力が完了したときだけ押せる。完了した手順へは Stepper から移る。\nプランを変えると、追加の席数の上限を確かめ直す（値は消さず、上限を超えた理由を示す）。", S_SUB, MUTED)

    # 登録の結果
    ry = dy + 140
    heading(d, 0, ry - 84, 900, "登録の結果（模擬の API：contracts.create）")
    RW, RH = 250, hh(2)
    rx = [k * (RW + 30) for k in range(4)]
    state(d, rx[0], ry, RW, RH, "成功", ["顧客の詳細の契約へ移る", "履歴を置き換える"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, rx[1], ry, RW, RH, "確定した失敗（入力）", ["版の不一致：最新の顧客を示す", "項目のエラー：その手順へ戻る"])
    state(d, rx[2], ry, RW, RH, "確定した失敗（権限）", ["送信の前に最新の認可で止める", "入力は残る"])
    state(d, rx[3], ry, RW, RH, "結果が不明", ["送り直さない", "「登録されたかを確認」"], stroke=WARNING_C)
    for k in range(4):
        edge(d, [(xs[3] + W / 2, y + H + 6), (xs[3] + W / 2, ry - 44), (rx[k] + RW / 2, ry - 44), (rx[k] + RW / 2, ry - 6)])
    # 照会
    qy = ry + RH + 60
    QW = 250
    state(d, rx[1], qy, QW, hh(2), "登録されていた", ["顧客の詳細へ移る", "入力を変えていたら内容を示す"])
    state(d, rx[2], qy, QW, hh(2), "届いていなかった", ["同じ内容は、同じ operationId", "で送り直せる"])
    state(d, rx[3], qy, QW, hh(2), "拒否されていた", ["理由を示す", "入力は残る"])
    for k in (1, 2, 3):
        edge(d, [(rx[3] + RW / 2, ry + RH + 6), (rx[3] + RW / 2, qy - 24), (rx[k] + QW / 2, qy - 24), (rx[k] + QW / 2, qy - 6)])
    label(d, rx[3] + RW / 2 + 8, ry + RH + 8, 200, "operations.status", align="left")
    T(d, 0, qy + hh(2) + 28, 4 * (RW + 30), "未保存の入力は、移動の前に確かめる。権限の確認中と権限を失った間は、入力を隠すだけで捨てない。組織や利用者が変わると、画面を作り直す。", S_SUB, MUTED)
    d.save("pages-workflows-registration")


# ---------------------------------------------------------------- 2 取り込みの手順と、結果の分岐
def import_flow():
    d = D()
    W, H, G = 190, hh(2), 34
    xs = [k * (W + G) for k in range(5)]
    y = 40
    heading(d, 0, 0, 1000, "取り込み（Import）の手順。取り込みは「内容の確認」で始め、始めた後は前の手順へ移れない")
    state(d, xs[0], y, W, H, "1 ファイル", ["選ぶと読み込む", "行番号を保つ"])
    state(d, xs[1], y, W, H, "2 対応付け", ["列は位置の key", "曖昧な列は選ばせる"])
    state(d, xs[2], y, W, H, "3 検証", ["全行をサーバーで", "行番号、項目、直し方"])
    state(d, xs[3], y, W, H, "4 確認", ["件数と除く行", "検証した行だけを送る"])
    state(d, xs[4], y, W, H, "5 結果", ["実際の進捗", "照合した件数"], fill=ACCENT_SURFACE, stroke=ACCENT)
    for k in range(4):
        edge(d, [(xs[k] + W + 6, y + H / 2), (xs[k + 1] - 6, y + H / 2)])
    # 無効にする規則
    iy = y + H + 24
    T(d, 0, iy, 5 * W + 4 * G, "ファイルを替えたら、前のファイルの対応付けと検証を使わない。対応付けを変えたら、検証をやり直す。\n遅れて届いた、前のファイルの読み込みと、前の対応付けの検証の応答は使わない。", S_SUB, MUTED)

    # ジョブの状態
    jy = iy + 100
    heading(d, 0, jy - 30, 900, "ジョブ（模擬の時計で、数行ずつ処理する）")
    JW = 200
    state(d, 0, jy, JW, hh(1), "待機中、処理中", ["処理した行 / 対象の行"])
    state(d, JW + 60, jy, JW + 40, hh(1), "キャンセルを要求しました", ["停止の確認ではない"])
    state(d, 2 * JW + 160, jy, JW, hh(1), "キャンセルしました", ["処理済みの行は残る"])
    edge(d, [(JW + 6, jy + hh(1) / 2), (JW + 54, jy + hh(1) / 2)])
    edge(d, [(2 * JW + 106, jy + hh(1) / 2), (2 * JW + 154, jy + hh(1) / 2)])

    # 結果の分岐
    ry = jy + hh(1) + 130
    heading(d, JW / 2 + 16, jy + hh(1) + 24, 900, "終わった後の結果（reconcileImportResult で、送った行と照合する）")
    RW = 230
    rx = [k * (RW + 22) for k in range(4)]
    state(d, rx[0], ry, RW, hh(4), "成功", ["顧客の一覧へ", "契約は変わらない"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, rx[1], ry, RW, hh(4), "一部失敗、失敗", ["再試行できる行だけを再処理", "atomic・方式不明はすべての", "失敗が再試行できる時だけ", "失敗した行を保存できる"])
    state(d, rx[2], ry, RW, hh(4), "結果が不明", ["行の結果、件数が欠けた", "再処理しない。状態を確認"], stroke=WARNING_C)
    state(d, rx[3], ry, RW, hh(4), "応答の矛盾だけ", ["件数で判定し、成功の形に", "しない。矛盾を一覧で示す"])
    for k in range(4):
        edge(d, [(JW / 2, jy + hh(1) + 6), (JW / 2, ry - 44), (rx[k] + RW / 2, ry - 44), (rx[k] + RW / 2, ry - 6)])
    T(d, 0, ry + hh(4) + 28, 4 * (RW + 22), "登録するのは顧客だけ（MRR は変わらない）。終わったら、始めた利用者に処理の完了の通知を作る。通知からは、jobId でこの結果を開く。", S_SUB, MUTED)
    d.save("pages-workflows-import")


# ---------------------------------------------------------------- 3 失敗と回復
def recovery():
    d = D()
    heading(d, 0, 0, 1000, "失敗と回復：同じ処理を 2 回行わない")
    CW = 300
    cols = [0, CW + 40, 2 * (CW + 40)]
    y = 40
    # 列 1：開始と再処理の結果が不明
    num(d, "1", cols[0] + 12, y + 12)
    T(d, cols[0] + 32, y + 2, CW - 32, "開始と再処理の応答が届かない", 16, MUTED, bold=True)
    state(d, cols[0], y + 40, CW, hh(2), "始められたかを確認できていません", ["実行のボタンを止める", "「確認」で operations.status"], stroke=WARNING_C)
    sy = y + 40 + hh(2) + 50
    state(d, cols[0], sy, CW, hh(1), "始まっていた", ["そのジョブの結果を示す"])
    state(d, cols[0], sy + hh(1) + 20, CW, hh(1), "始まっていなかった", ["同じ内容は、同じ operationId"])
    state(d, cols[0], sy + 2 * (hh(1) + 20), CW, hh(1), "権限が変わり、示せない", ["もう一度は始めさせない"])
    edge(d, [(cols[0] + CW / 2, y + 40 + hh(2) + 6), (cols[0] + CW / 2, sy - 6)])

    # 列 2：行の結果
    num(d, "2", cols[1] + 12, y + 12)
    T(d, cols[1] + 32, y + 2, CW - 32, "行の結果", 16, MUTED, bold=True)
    state(d, cols[1], y + 40, CW, hh(2), "確定した失敗", ["サーバーが再試行できるとした行", "だけを、新しいジョブで再処理"])
    state(d, cols[1], y + 40 + hh(2) + 20, CW, hh(2), "ファイルを直す失敗", ["再処理の対象にしない", "件数を分けて示す"])
    state(d, cols[1], y + 40 + 2 * (hh(2) + 20), CW, hh(2), "結果が不明な行", ["再処理しない。「状態を確認」", "確かめられない行を示す"], stroke=WARNING_C)

    # 列 3：契約の登録
    num(d, "3", cols[2] + 12, y + 12)
    T(d, cols[2] + 32, y + 2, CW - 32, "契約の登録", 16, MUTED, bold=True)
    state(d, cols[2], y + 40, CW, hh(2), "登録されたかを確認できていません", ["登録のボタンを止める（Enter も）", "入力は残る。移動の前に確かめる"], stroke=WARNING_C)
    state(d, cols[2], y + 40 + hh(2) + 20, CW, hh(2), "顧客が途中で変わった", ["版の不一致。最新の顧客を示し", "新しい operationId で登録し直す"])
    state(d, cols[2], y + 40 + 2 * (hh(2) + 20), CW, hh(2), "権限を失った", ["送信の前に止める。入力は隠す", "権限が戻れば続けられる"])

    by = max(y + 40 + 3 * (hh(2) + 20), sy + 3 * (hh(1) + 20)) + 20
    d.rect(0, by, 3 * CW + 80, 64, fill=ACCENT_SURFACE, stroke=ACCENT, r=12, sw=1.2)
    T(d, 16, by + 10, 3 * CW + 48, "通信の例外と中止は、サーバーで処理されなかったことを意味しない。結果が不明の処理は、照会するまで送り直さない。\n接続が回復しても、送り直さない。照会にも、現在の認可が必要である。", S_SUB, ACCENT)
    d.save("pages-workflows-recovery")


registration()
import_flow()
recovery()
