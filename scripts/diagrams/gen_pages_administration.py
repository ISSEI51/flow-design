"""Pages / Administration diagrams (pages-administration-*.drawio): Member Management and Role Management.

Usage: python3 -I scripts/diagrams/gen_pages_administration.py [output_dir]
Saves pages-administration-invitation, pages-administration-role-impact and pages-administration-role-editing.
Visual vocabulary and helpers come from gen.py and sa_common.py. The output is deterministic.
"""
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sa_common import (  # noqa: E402
    ACCENT, ACCENT_SURFACE, LINE, MUTED, S_LABEL, S_SUB, SURFACE, D, T, est, hh, state,
)


def edge(d, pts, dashed=False, arrow=True):
    d.line(pts, color=LINE, arrow=arrow, dashed=dashed, sw=1.5)


def label(d, x, y, w, text, align="center"):
    T(d, x, y, w, text, 14, MUTED, align=align, step=19)


def heading(d, x, y, w, text):
    if est(text, S_LABEL, True) > w:
        print(f"WARN heading {text}", file=sys.stderr)
    d.text(x, y, w, 20, text, S_LABEL, MUTED, bold=True)


# ---------------------------------------------------------------- 1 招待と所属
def invitation():
    d = D()
    W, H = 220, hh(2)
    heading(d, 0, 0, 400, "招待（参加する前）")
    heading(d, 520, 0, 400, "所属（組織のメンバー）")
    y1, y2 = 32, 32 + H + 90
    state(d, 0, y1, W, H, "招待中", ["期限は 7 日", "送り直すと期限を延ばす"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, 0, y2, W, H, "期限切れ", ["期限を過ぎた招待", "送り直せる"])
    state(d, 260, y2, W, H, "取り消し", ["招待のリンクは使えない", "一覧に表示しない"], dashed=True, stroke=LINE, fill="none")
    state(d, 520, y1, W, H, "有効", ["選んだロールで利用する", "ロールを変更できる"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, 520, y2, W, H, "利用停止", ["ログインと操作ができない", "所属とロールは残る"])
    state(d, 780, y1 + (H + 90) / 2, W, H, "組織から除外", ["アカウントは削除しない", "ほかの組織の所属は残る"], dashed=True, stroke=LINE, fill="none")
    # 招待中 → 有効（受け入れ）
    edge(d, [(W + 6, y1 + H / 2), (514, y1 + H / 2)])
    label(d, W + 10, y1 + H / 2 - 26, 280, "招待のリンクで参加")
    # 招待中 ⇄ 期限切れ
    edge(d, [(W / 2 - 30, y1 + H + 6), (W / 2 - 30, y2 - 6)])
    label(d, 0, y1 + H + 32, W / 2 - 36, "期限", align="right")
    edge(d, [(W / 2 + 30, y2 - 6), (W / 2 + 30, y1 + H + 6)])
    label(d, W / 2 + 36, y1 + H + 32, W / 2, "送り直す", align="left")
    # 招待中・期限切れ → 取り消し
    edge(d, [(W + 6, y2 + H / 2), (254, y2 + H / 2)])
    edge(d, [(W - 20, y1 + H + 6), (W - 20, y1 + H + 40), (370, y1 + H + 40), (370, y2 - 6)])
    label(d, 250, y1 + H + 14, 240, "取り消す（招待中、期限切れ）", align="left")
    # 有効 ⇄ 利用停止
    edge(d, [(520 + W / 2 - 30, y1 + H + 6), (520 + W / 2 - 30, y2 - 6)])
    label(d, 520, y1 + H + 32, W / 2 - 36, "停止", align="right")
    edge(d, [(520 + W / 2 + 30, y2 - 6), (520 + W / 2 + 30, y1 + H + 6)])
    label(d, 520 + W / 2 + 36, y1 + H + 32, W / 2, "再開", align="left")
    # 有効・利用停止 → 除外
    ry = y1 + (H + 90) / 2 + H / 2
    edge(d, [(520 + W + 6, y1 + H / 2), (760, y1 + H / 2), (760, ry - 12), (774, ry - 12)])
    edge(d, [(520 + W + 6, y2 + H / 2), (760, y2 + H / 2), (760, ry + 12), (774, ry + 12)])
    T(
        d,
        0,
        y2 + H + 40,
        1085,
        "招待は模擬の処理で、実際のメールは送らない。メンバーと同じメールアドレス、招待中のメールアドレスは招待できない（期限切れの送り直しも同じ）。\n"
        "サーバーが拒否する：自分のロールの変更、自分の利用の停止と除外、最後の所有者の喪失、所有者以外による所有者のロールの付与と解除、\n"
        "自分が持たない権限を含むロールの付与、ほかの組織のメンバーへの操作。UI での非表示と無効化は、この検証の代わりにならない。\n"
        "ロールの変更、利用の停止と再開、除外は、組織の認可の版を進め、業務イベント（監査の記録）と、変更された本人への通知を作る。",
        S_SUB,
        MUTED,
    )
    d.save("pages-administration-invitation")


# ---------------------------------------------------------------- 2 権限の変更の影響
def role_impact():
    d = D()
    W, H = 240, hh(2)
    xs = [0, 290, 580, 870]
    y = 32
    heading(d, 0, 0, 900, "ロールの権限の変更（Role Management）。メンバーのロールの変更も、増減の確認、反映、記録は同じ")
    state(d, xs[0], y, W, H, "変更を選ぶ", ["Matrix で権限を選ぶ", "前提の権限を満たすか検証"])
    state(d, xs[1], y, W, H, "影響を確かめる", ["影響を受けるメンバーと人数", "増える操作、減る操作"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, xs[2], y, W, H, "確認して保存", ["確かめた影響のキーを送る", "所有者のロールは再認証"])
    state(d, xs[3], y, W, H, "反映", ["認可の版を進める", "対象の次の要求から変わる"], fill=ACCENT_SURFACE, stroke=ACCENT)
    for k in range(3):
        edge(d, [(xs[k] + W + 6, y + H / 2), (xs[k + 1] - 6, y + H / 2)])
    # 下段：保存の結果
    by = y + H + 90
    state(d, xs[1], by, W, H, "影響が変わった", ["人数が同じでも対象が違えば", "確かめ直す（保存しない）"])
    state(d, xs[2], by, W, H, "結果が不明", ["自動で送り直さない", "同じ要求の ID で照会する"])
    state(d, xs[3], by, W, H, "記録と通知", ["業務イベント（当時の値）", "変更された本人へ通知"])
    edge(d, [(xs[2] + W / 2 - 60, y + H + 6), (xs[2] + W / 2 - 60, y + H + 40), (xs[1] + W / 2, y + H + 40), (xs[1] + W / 2, by - 6)])
    label(d, xs[1] + W / 2 + 10, y + H + 14, 200, "impact-changed", align="left")
    edge(d, [(xs[1] + W / 2 - 40, by - 6), (xs[1] + W / 2 - 40, y + H + 6)], dashed=True)
    edge(d, [(xs[2] + W / 2 + 20, y + H + 6), (xs[2] + W / 2 + 20, by - 6)])
    edge(d, [(xs[3] + W / 2, y + H + 6), (xs[3] + W / 2, by - 6)])
    state(d, xs[0], by, W, H, "権限を確認中", ["保護された内容を表示しない", "入力は保つ。操作は止める"], dashed=True, stroke=LINE, fill="none")
    T(
        d,
        0,
        by + H + 40,
        1110,
        "影響の確認は、ロールの版と、影響を受けるメンバーの集合を表すキー（impactKey）を返す。\n"
        "保存の要求にキーを渡し、確認の後で対象が変わった変更を、サーバーが拒否する。\n"
        "認可の版が進むと、開いている画面は権限を取得し直す。その間は、一覧と詳細を表示せず、操作を許可しない（入力中の内容と確認の表示は保つ）。\n"
        "接続点：変更の結果は、対象の利用者の次の要求から反映される。Data Management と Analytics は、同じ認可の取得で保護の表示を変える。",
        S_SUB,
        MUTED,
    )
    d.save("pages-administration-role-impact")


# ---------------------------------------------------------------- 3 ロールの編集の流れ
def role_editing():
    d = D()
    W, H = 250, hh(2)
    heading(d, 0, 0, 900, "Role Management の画面の状態（route admin.roles の roleId と mode）")
    y = 32
    state(d, 0, y, W, H, "ロールの一覧", ["標準のロールと、組織のロール", "人数"])
    state(d, 310, y, W, H, "詳細（mode=view）", ["できる操作の Matrix", "継承した権限は継承元を示す"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, 620, y, W, H, "編集（mode=edit）", ["名前、説明、権限", "未保存の変更を守る"])
    state(d, 0, y + H + 90, W, H, "作成（mode=new）", ["契約プランの機能が必要", "作成後は詳細を開く"])
    state(d, 310, y + H + 90, W, H, "削除の確認", ["使用中は移行先を選ぶ", "取り消せない"], dashed=True, stroke=LINE, fill="none")
    edge(d, [(W + 6, y + H / 2), (304, y + H / 2)])
    label(d, W + 6, y + H / 2 - 26, 50, "選ぶ")
    edge(d, [(310 + W + 6, y + H / 2 - 12), (614, y + H / 2 - 12)])
    label(d, 310 + W + 6, y + H / 2 - 38, 54, "編集")
    edge(d, [(614, y + H / 2 + 12), (310 + W + 6, y + H / 2 + 12)])
    label(d, 310 + W + 6, y + H / 2 + 18, 54, "保存")
    edge(d, [(310 + W / 2, y + H + 6), (310 + W / 2, y + H + 84)])
    label(d, 310 + W / 2 + 8, y + H + 30, 100, "削除", align="left")
    edge(d, [(W / 2, y + H + 84), (W / 2, y + H + 40), (310 + 50, y + H + 40), (310 + 50, y + H + 6)])
    label(d, W / 2 + 8, y + H + 14, 90, "作成", align="left")
    T(
        d,
        0,
        y + 2 * H + 130,
        900,
        "編集できないロール：標準のロール（読み取り専用）、自分が持っているロール、\n"
        "ロールを管理する権限がない場合、契約プランの機能がない場合。理由は操作の近くに文で示す。\n"
        "編集中に、ほかのロールや表示に切り替える場合は、未保存の変更を確かめてから URL の条件を変える。\n"
        "権限を変える保存は、影響の確認を通る。名前と説明だけの変更は、確かめずに保存する。\n"
        "狭い画面：一覧と詳細を切り替え、Matrix は業務の領域ごとの縦の一覧にする。",
        S_SUB,
        MUTED,
    )
    d.save("pages-administration-role-editing")


invitation()
role_impact()
role_editing()
