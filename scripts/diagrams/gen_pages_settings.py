"""Settings Pages diagrams (pages-settings-*.drawio): Profile, Organization and Notification Settings.

Usage: python3 -I scripts/diagrams/gen_pages_settings.py [output_dir]
Saves pages-settings-navigation, pages-settings-save-units and pages-settings-inheritance.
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


# ---------------------------------------------------------------- 1 設定のナビゲーション
def navigation():
    d = D()
    EW = 250
    # 左：入口
    heading(d, 0, 0, EW, "入口（App Shell）")
    entries = [
        ("Sidebar の「設定」", "プロフィールを開く"),
        ("アカウントメニュー", "「プロフィール」「通知の設定」"),
        ("設定の検索（Command）", "項目へ移動（route の item）"),
        ("通知、ほかの画面のリンク", "移動先と item（型付きの条件）"),
    ]
    EH = hh(1)
    for k, (t, s) in enumerate(entries):
        state(d, 0, 32 + k * (EH + 16), EW, EH, t, [s])
    entries_bottom = 32 + len(entries) * (EH + 16) - 16

    # 中央：カテゴリの一覧
    NX, NW = EW + 90, 300
    heading(d, NX, 0, NW + 40, "カテゴリの一覧（3 つの Page で同じ）")
    groups = [
        ("個人の設定（利用者の名前）", ["プロフィール", "通知"]),
        ("組織の設定（組織の名前）", ["組織", "メンバー", "ロール"]),
    ]
    y = 32
    rows = {}
    for title, items in groups:
        T(d, NX + 12, y, NW, title, S_SUB, MUTED)
        y += 26
        for it in items:
            d.rect(NX, y, NW, 40, fill=SURFACE, r=8)
            d.text(NX + 16, y, NW - 32, 40, it, 15, TEXT, valign="middle")
            rows[it] = y + 20
            y += 46
        y += 14
    nav_bottom = y
    d.rect(NX - 12, 22, NW + 24, nav_bottom - 22, fill="none", stroke=LINE, r=14, dashed=True, sw=1.2)
    mid = (32 + entries_bottom) / 2
    edge(d, [(EW + 6, mid), (NX - 18, mid)])

    # 右：移動先
    PX, PW = NX + NW + 110, 300
    heading(d, PX, 0, PW + 40, "移動先（route）")
    targets = [
        ("プロフィール", "Profile Settings", "settings.profile", True),
        ("通知", "Notification Settings", "settings.notifications", True),
        ("組織", "Organization Settings", "settings.organization", True),
        ("メンバー", "Member Management", "admin.members（Administration）", False),
        ("ロール", "Role Management", "admin.roles（Administration）", False),
    ]
    for k, (row, name, rid, own) in enumerate(targets):
        ty = 32 + k * (hh(1) + 14)
        state(d, PX, ty, PW, hh(1), name, [rid], fill=ACCENT_SURFACE if own else "none", stroke=ACCENT if own else LINE, dashed=not own)
        edge(d, [(NX + NW + 6, rows[row]), (NX + NW + 50, rows[row]), (NX + NW + 50, ty + hh(1) / 2), (PX - 6, ty + hh(1) / 2)], dashed=not own)
    right_bottom = 32 + len(targets) * (hh(1) + 14)

    # 下：狭い領域
    by = max(nav_bottom, right_bottom, entries_bottom) + 48
    W = PX + PW
    heading(d, 0, by, 600, "狭い領域（48rem 未満）")
    LW = 300
    state(d, 0, by + 32, LW, hh(2), "カテゴリの一覧", ["同じ Page の中の表示（入力は残る）", "戻ると、開いていたリンクへ"])
    state(d, LW + 120, by + 32, LW, hh(2), "個別のページ", ["上に「設定」（一覧へ戻るリンク）", "移ると、カテゴリの見出しへ"])
    cy = by + 32 + hh(2) / 2
    edge(d, [(LW + 6, cy - 10), (LW + 114, cy - 10)])
    edge(d, [(LW + 114, cy + 10), (LW + 6, cy + 10)])
    T(d, 2 * LW + 160, by + 40, W - (2 * LW + 160), "ほかのカテゴリを選ぶと、\nその Page へ移動する。\n戻る操作で、一覧に戻る。", S_SUB, MUTED)
    T(d, 0, by + 32 + hh(2) + 28, W, "破線：Administration の画面（このグループの Page ではない。個別のプレビューでは、接続していない移動先の検証用の表示）。\n閲覧の権限がないカテゴリと、設定の検索の候補は、一覧に含めない。移動は、未保存の変更を確かめてから行う。", S_SUB, MUTED)
    d.save("pages-settings-navigation")


# ---------------------------------------------------------------- 2 保存の単位
def save_units():
    d = D()
    CW = 340
    cols = [
        ("Profile Settings", [
            ("明示的な保存", "アカウント（氏名）", "useSettingsForm・版を照合"),
            ("即時保存（項目ごと）", "表示（言語、密度、最初の画面）", "useInstantSettings・版を照合"),
            ("1 回だけの操作", "パスワードの変更", "再認証の後・operationId で照会"),
        ]),
        ("Organization Settings", [
            ("明示的な保存", "組織の情報", "useSettingsForm・版を照合"),
            ("即時保存（項目ごと）", "組織の標準（言語、通知）", "useInstantSettings・版を照合"),
            ("即時保存（項目ごと）", "セキュリティのポリシー", "強める変更は、保存の前に確かめる"),
        ]),
        ("Notification Settings", [
            ("即時保存（項目ごと）", "種類 × チャネル", "useInstantSettings・版を照合"),
            ("複数の項目の保存", "標準に戻す（範囲の項目だけ）", "changeMany・項目ごとの結果"),
            ("明示的な保存", "まとめて受け取る、控える時間", "useSettingsForm・版を照合"),
        ]),
    ]
    UH = hh(2)
    for c, (title, units) in enumerate(cols):
        x = c * (CW + 32)
        heading(d, x, 0, CW, title)
        for k, (kind, target, how) in enumerate(units):
            y = 32 + k * (UH + 18)
            explicit = kind.startswith("明示")
            state(d, x, y, CW, UH, kind, [target, how], fill=ACCENT_SURFACE if explicit else SURFACE, stroke=ACCENT if explicit else "none", dashed=False)
    bottom = 32 + 3 * (UH + 18)
    W = 3 * CW + 64
    heading(d, 0, bottom + 16, W, "保存の結果（どの単位も同じ規則）")
    results = [
        ("成功", "サーバーが返した値を表示"),
        ("確定した失敗", "即時は戻す。明示は入力を残す"),
        ("競合", "戻さない。「保存されたかを確認」"),
        ("結果が不明", "戻さない。照会まで送らない"),
    ]
    RW = (W - 3 * 16) / 4
    for k, (t, s) in enumerate(results):
        state(d, k * (RW + 16), bottom + 48, RW, hh(1), t, [s], fill="none", stroke=LINE)
    T(d, 0, bottom + 48 + hh(1) + 24, W, "強調の枠：明示的な保存のフォーム（未保存の変更として、移動の前に確かめる。結果が不明か競合の間は「保存されていません」と示さない）。\nある単位の保存は、ほかの単位の未保存の入力を変えない。組織と利用者が変わったら、前のスコープの応答を反映しない（A → B → A も同じ）。", S_SUB, MUTED)
    d.save("pages-settings-save-units")


# ---------------------------------------------------------------- 3 継承と通知の配信
def inheritance():
    d = D()
    BW, BH = 210, hh(2)
    GAP = 46
    layers = [
        ("製品の必須", ["無効にできない通知", "アプリ内のセキュリティ"]),
        ("組織のポリシー", ["メンバーは変えられない", "例：セキュリティのメール"]),
        ("個人の設定", ["利用者が選んだ値", "固定の間も保持する"]),
        ("組織の標準", ["個人で選んでいない項目", "Organization Settings"]),
        ("製品の標準", ["組織が決めていない項目", ""]),
    ]
    heading(d, 0, 0, 900, "実際に適用される値（左ほど優先。値がない場合だけ右の値を使う）")
    for k, (t, subs) in enumerate(layers):
        x = k * (BW + GAP)
        state(d, x, 32, BW, BH, t, [s for s in subs if s], fill=ACCENT_SURFACE if k == 2 else SURFACE, stroke=ACCENT if k == 2 else "none")
        if k < len(layers) - 1:
            edge(d, [(x + BW + 6, 32 + BH / 2), (x + BW + GAP - 6, 32 + BH / 2)])
    W = len(layers) * (BW + GAP) - GAP
    ry = 32 + BH + 60
    state(d, 0, ry, W, hh(2), "Switch に示す値（実際に適用される値）と、その出所", ["固定の項目は readOnly にし、理由を示す。個人の値が標準と異なる項目は「あなたが選んだ設定です（標準：…）」と示す", "「標準に戻す」は、個人の設定を外す（範囲の項目だけ。固定の項目は送らない）"])
    for k in range(len(layers)):
        cx = k * (BW + GAP) + BW / 2
        edge(d, [(cx, 32 + BH + 6), (cx, ry - 6)], dashed=True)
    dy = ry + hh(2) + 48
    heading(d, 0, dy, 900, "配信と既読は別")
    PW = (W - 2 * 40) / 3
    state(d, 0, dy + 32, PW, hh(2), "製品の配信の設定", ["この画面で保存する値", "メールとプッシュ通知は送らない（模擬）"])
    state(d, PW + 40, dy + 32, PW, hh(2), "端末の通知の許可", ["OS、ブラウザの設定", "この画面では求めない。届かないことだけを示す"], fill="none", stroke=LINE, dashed=True)
    state(d, 2 * (PW + 40), dy + 32, PW, hh(2), "通知の既読", ["アプリ内で通知を開いたとき", "メールで届いても既読にならない"], fill="none", stroke=LINE)
    T(d, 0, dy + 32 + hh(2) + 24, W, "アプリ内の配信が無効な種類の通知は作られない（通知センターに反映される）。時刻（まとめ、控える時間）は組織のタイムゾーンで判定し、\n開始が終了より遅い場合は翌日の終了の時刻までとする。親（控える時間）をオフにしても、時刻は保持する。", S_SUB, MUTED)
    d.save("pages-settings-inheritance")


navigation()
save_units()
inheritance()
