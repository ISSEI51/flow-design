"""Authentication & Onboarding page diagrams (pages-authentication-*.drawio).

Usage: python3 -I scripts/diagrams/gen_pages_authentication.py [output_dir]
Saves pages-authentication-flow, pages-authentication-reauth and pages-authentication-first-value.
Visual vocabulary and helpers come from gen.py and sa_common.py, as in gen_pages_foundation.py. The output is deterministic.
"""
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sa_common import (  # noqa: E402
    ACCENT, ACCENT_SURFACE, LINE, MUTED, S_LABEL, S_SUB, SURFACE, TEXT, WARNING_C, D, T, est, hh, state,
)


def edge(d, pts, dashed=False, arrow=True, color=LINE, sw=1.5):
    d.line(pts, color=color, arrow=arrow, dashed=dashed, sw=sw)


def label(d, x, y, w, text, color=MUTED, size=14, align="center"):
    T(d, x, y, w, text, size, color, align=align, step=19)


def heading(d, x, y, w, text):
    if est(text, S_LABEL, True) > w:
        print(f"WARN heading {text}", file=sys.stderr)
    d.text(x, y, w, 20, text, S_LABEL, MUTED, bold=True)


# ---------------------------------------------------------------- 1 認証の分岐
def flow():
    d = D()
    W = 260
    G = 110
    X = [0, W + G, 2 * (W + G), 3 * (W + G)]
    H2 = hh(2)
    H3 = hh(3)

    # 1 列目：認証の前の 3 つの画面
    heading(d, X[0], 0, W, "認証の前（public）")
    # 見出しと箱の間に、追加の確認が不要な場合の線（上を回る）を通すため、箱を 60 から置く
    y_in, y_up, y_rec = 60, 60 + H3 + 70, 60 + H3 + 70 + H3 + 70
    state(d, X[0], y_in, W, H3, "Sign In", ["メールアドレスとパスワード", "空かどうかだけを確かめる", "失敗は有無を区別しない文"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, X[0], y_up, W, H3, "Sign Up", ["氏名、メール、パスワード、規約", "要件を入力の前から示す", "招待：メールアドレスを固定"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, X[0], y_rec, W, H3, "Account Recovery", ["申請 → 一般化した案内", "確認コード → 新しいパスワード", "自動でログインしない"], fill=ACCENT_SURFACE, stroke=ACCENT)

    # 2 列目：追加の確認
    heading(d, X[1], 0, W, "同じ画面の中の状態")
    state(d, X[1], y_in, W, H3, "多要素認証", ["確認コードの入力欄は 1 つ", "完了まで認証済みにしない", "再送の後は前の結果を捨てる"])
    state(d, X[1], y_up, W, H3, "メールアドレスの確認", ["送信できた場合だけ送信済み", "有効期限、再送、アドレスの変更", "登録済みでも同じ画面と文"])

    # 3 列目：認証済み
    heading(d, X[2], 0, W, "認証の後")
    state(d, X[2], y_in, W, H3, "移動先を決める", ["所属なし → 組織の作成", "復帰先 → 現在の権限で開ける場合", "それ以外 → 最初に開く画面"], fill=SURFACE, stroke=ACCENT)
    state(d, X[2], y_up, W, H2, "Initial Setup", ["所属する組織がない利用者だけ", "組織を作成した後は利用画面へ"])
    state(d, X[2], y_up + H2 + 40, W, H2, "既存の組織に参加", ["招待のリンクの値で確認済み", "Initial Setup を通らない"])

    # 4 列目：利用画面
    heading(d, X[3], 0, W, "組織への所属が必要な画面")
    state(d, X[3], y_in, W, H2, "復帰先、または最初の画面", ["成功の Dialog を出さない", "履歴を置き換えて移る"], dashed=True, stroke=LINE, fill="none")

    mid3 = H3 / 2
    # Sign In → 多要素認証 / 移動先
    edge(d, [(W + 6, y_in + mid3), (X[1] - 6, y_in + mid3)])
    label(d, W + 4, y_in + mid3 - 26, G - 8, "必要な場合")
    edge(d, [(X[1] + W + 6, y_in + mid3), (X[2] - 6, y_in + mid3)])
    label(d, X[1] + W + 4, y_in + mid3 - 26, G - 8, "一致")
    # Sign In → 移動先（追加の確認が不要）：上を回る
    edge(d, [(W / 2, y_in - 6), (W / 2, 40), (X[2] + W / 2, 40), (X[2] + W / 2, y_in - 6)], dashed=True)
    # 移動先 → 利用画面 / Initial Setup
    edge(d, [(X[2] + W + 6, y_in + mid3), (X[3] - 6, y_in + mid3)])
    edge(d, [(X[2] + W / 2, y_in + H3 + 6), (X[2] + W / 2, y_up - 6)])
    label(d, X[2] + W / 2 + 8, y_in + H3 + 14, W / 2 - 8, "所属がない", align="left")
    # Sign Up → メールの確認 → Initial Setup
    midu = H3 / 2
    edge(d, [(W + 6, y_up + midu), (X[1] - 6, y_up + midu)])
    label(d, W + 4, y_up + midu - 26, G - 8, "招待なし")
    edge(d, [(X[1] + W + 6, y_up + midu), (X[2] - 6, y_up + midu)])
    label(d, X[1] + W + 4, y_up + midu - 26, G - 8, "確認")
    # Sign Up → 既存の組織に参加（招待）
    jy = y_up + H2 + 40 + H2 / 2
    edge(d, [(W + 6, y_up + H3 - 18), (W + G / 2, y_up + H3 - 18), (W + G / 2, jy), (X[2] - 6, jy)])
    label(d, W + G / 2 + 8, jy - 26, X[2] - W - G / 2 - 16, "招待から登録", align="left")
    # 参加 / Initial Setup → 利用画面
    edge(d, [(X[2] + W + 6, jy), (X[3] + W / 2, jy), (X[3] + W / 2, y_in + H2 + 6)])
    edge(d, [(X[2] + W + 6, y_up + H2 / 2), (X[3] + W / 2 - 40, y_up + H2 / 2), (X[3] + W / 2 - 40, y_in + H2 + 6)])
    label(d, X[2] + W + 4, y_up + H2 / 2 + 8, G + W / 2 - 50, "組織を作成", align="left")
    # Account Recovery → Sign In（再設定を知らせる）
    edge(d, [(-6, y_rec + mid3), (-30, y_rec + mid3), (-30, y_in + mid3), (-6, y_in + mid3)])
    label(d, -30 - 150, y_rec - 30, 150, "再設定の後\n（知らせを示す）", align="right")
    # 確認待ちのアカウントのログイン → メールの確認に戻る
    edge(d, [(W - 40, y_in + H3 + 6), (W - 40, y_in + H3 + 30), (X[1] + 40, y_in + H3 + 30), (X[1] + 40, y_up - 6)], dashed=True)
    label(d, W - 20, y_in + H3 + 34, X[1] + 30 - W, "確認が済んでいない", align="left")

    T(d, -180, y_rec + H3 + 36, X[3] + W + 180, "画面の間で引き継ぐメールアドレスは、メモリにだけ持つ（URL、ストレージに入れない）。パスワード、確認コード、再設定の手続きの値は、引き継がない。\n破線（上）：追加の確認が不要な利用者。破線（中）：登録の途中のアカウントは、ログインの画面から確認コードの入力に戻る。", S_SUB, MUTED)
    d.save("pages-authentication-flow")


# ---------------------------------------------------------------- 2 再認証と安全な復帰
def reauth():
    d = D()
    W = 300
    G = 90
    X = [0, W + G, 2 * (W + G)]
    H2, H3 = hh(2), hh(3)
    heading(d, X[0], 0, W, "利用中")
    state(d, X[0], 32, W, H3, "保護された画面", ["Initial Setup の入力", "結果が不明な作成の要求", "入力と要求 ID はメモリに保持"])
    heading(d, X[1], 0, W, "セッションを失った")
    state(d, X[1], 32, W, H3, "枠が保護された画面を外す", ["未保存の確認を出さない（releaseAll）", "背後に機密のデータを描画しない", "結果が不明な要求は捨てない"], fill=SURFACE, stroke=ACCENT)
    heading(d, X[2], 0, W, "再認証（sessionLost）")
    state(d, X[2], 32, W, H3, "もう一度ログイン", ["前の利用者のメールアドレスを固定", "多要素認証も求める", "別のアカウントでログインできる"], fill=ACCENT_SURFACE, stroke=ACCENT)

    m = 32 + H3 / 2
    edge(d, [(W + 6, m), (X[1] - 6, m)])
    label(d, W + 4, m - 26, G - 8, "期限切れ")
    edge(d, [(X[1] + W + 6, m), (X[2] - 6, m)])

    # 下段：分岐
    y2 = 32 + H3 + 96
    state(d, X[2], y2, W, H3, "同じ利用者", ["枠が元の画面を作り直す", "現在の認可で確かめてから", "入力を復元する"])
    state(d, X[1], y2, W, H3, "別の利用者", ["枠が最初の画面に置き換える", "前の利用者の入力と要求を破棄", "照会も再送信もしない"])
    edge(d, [(X[2] + W / 2, 32 + H3 + 6), (X[2] + W / 2, y2 - 6)])
    edge(d, [(X[2] + 40, 32 + H3 + 6), (X[2] + 40, y2 - 40), (X[1] + W / 2, y2 - 40), (X[1] + W / 2, y2 - 6)])
    label(d, X[1] + W / 2 + 8, y2 - 64, 220, "別のアカウント", align="left")

    y3 = y2 + H3 + 80
    state(d, X[2], y3, W, H3, "結果が不明な作成の照会", ["operations.status（同じ ID）", "処理済み → 利用画面へ", "届いていない → 同じ ID で送れる"], fill=SURFACE, stroke=WARNING_C)
    state(d, X[1], y3, W, H2, "照会できない", ["入力を表示せず、照会をやり直す", "（同じ組織を二重に作らない）"], fill=SURFACE, stroke=WARNING_C, dashed=True)
    edge(d, [(X[2] + W / 2, y2 + H3 + 6), (X[2] + W / 2, y3 - 6)])
    label(d, X[2] + W / 2 + 8, y2 + H3 + 14, W / 2 - 8, "要求がある", align="left")
    edge(d, [(X[2] - 6, y3 + H2 / 2), (X[1] + W + 6, y3 + H2 / 2)], dashed=True)
    label(d, X[1] + W + 4, y3 + H2 / 2 + 8, G - 8, "失敗")

    # 左下：置き換えた画面
    state(d, X[0], y2, W, hh(4), "枠が置き換えた画面", ["ログインしていない、所属がない", "replacedFrom に元の移動先", "完了の後、画面は移動しない", "枠が元の移動先を表示する"], dashed=True, stroke=LINE, fill="none")
    T(d, 0, y3 + H3 + 36, X[2] + W, "判断は Registry の planReauthentication と decideReauthenticationRestore（auth-flow.ts）。同じ利用者であることだけで復元しない。\n復帰先（returnTo）は parseReturnTo で解釈し、ログインの後の現在の権限（decideRoute）で開ける場合だけ使う。", S_SUB, MUTED)
    d.save("pages-authentication-reauth")


# ---------------------------------------------------------------- 3 初回の利用と、最初の価値
def first_value():
    d = D()
    W = 260
    G = 90
    H2, H3 = hh(2), hh(3)
    heading(d, 0, 0, 2 * W + G, "Initial Setup（最大 640px。Multi-step Workflow）")
    state(d, 0, 32, W, H3, "1. 組織を作成（必須）", ["組織名だけ", "入力するまで次へ進めない", "Enter で誤りを示す"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, W + G, 32, W, H3, "2. 地域と会計年度（任意）", ["初期値：日本時間、4 月始まり", "変えずに作成できる", "あとで組織の設定で変更"])
    m = 32 + H3 / 2
    edge(d, [(W + 6, m), (W + G - 6, m)])
    label(d, W + 4, m - 26, G - 8, "次へ")

    X3 = 2 * (W + G)
    heading(d, X3, 0, W + 80, "利用画面（成功の画面を挟まない）")
    state(d, X3, 32, W + 80, hh(4), "Getting Started の Checklist", ["実際のデータから完了を求める", "権限のない作業は表示しない", "非表示は完了ではない（再表示できる）", "画面の上部（08 が最初の画面に置く）"], fill=SURFACE, stroke=ACCENT)
    edge(d, [(2 * W + G + 6, m), (X3 - 6, m)])
    label(d, 2 * W + G + 4, m - 26, G - 8, "作成")

    # 作業と、移る先
    TW = 300
    ty = 32 + hh(4) + 70
    tasks = [
        ("最初の顧客を登録する", "Record Create（data.create）"),
        ("既存の顧客を取り込む", "Import（workflow.import）"),
        ("最初の契約を登録する", "Data List（data.list）"),
        ("メンバーを招待する", "Member Management（admin.members）"),
    ]
    heading(d, X3, ty - 30, TW + 260, "作業のボタンは、作業の画面へ移るだけ（押しても完了にしない）")
    for k, (title, dest) in enumerate(tasks):
        y = ty + k * 60
        d.rect(X3, y, TW, 44, fill=SURFACE, stroke="none", r=10)
        d.text(X3 + 12, y, TW - 24, 44, title, 15, TEXT, valign="middle")
        edge(d, [(X3 + TW + 6, y + 22), (X3 + TW + 46, y + 22)])
        T(d, X3 + TW + 54, y + 12, 300, dest, S_SUB, MUTED)
    edge(d, [(X3 + (W + 80) / 2, 32 + hh(4) + 6), (X3 + (W + 80) / 2, ty - 36)])

    # 最初の価値
    vy = ty + 4 * 60 + 40
    edge(d, [(X3 + 60, ty + 22 + 22 + 6), (X3 + 60, ty + 22 + 22 + 14), (X3 - 24, ty + 22 + 22 + 14), (X3 - 24, vy + H2 / 2), (X3 - 6, vy + H2 / 2)])
    label(d, X3 - 24 - 220, vy + H2 / 2 - 26, 210, "顧客を登録した", align="right")
    state(d, X3, vy, W + 80, H2, "最初の価値", ["顧客を登録し、一覧と詳細で確かめる", "完了は Checklist に自動で反映"], fill=ACCENT_SURFACE, stroke=ACCENT)
    # 左下：評価の基準
    state(d, 0, ty, 2 * W + G, hh(5), "評価の基準（計測の仕組みは作らない）", [
        "Time to First Value：登録から最初の価値まで",
        "Activation Rate：最初の価値に達した割合",
        "Setup Completion Rate：必須の設定の完了（任意の省略は失敗にしない）",
        "Step Drop-off：手順ごとの離脱",
        "継続率：最初の価値の後も使い続けている割合",
    ], dashed=True, stroke=LINE, fill="none")
    T(d, 0, vy + H2 + 36, X3 + W + 380, "招待から参加した利用者は Initial Setup を通らない。組織で完了済みの作業は、招待されたメンバーの Checklist に表示しない。\n説明だけの歓迎の画面、強制の Tour、サンプルデータの自動の投入は行わない（サンプルのモードは提供していない）。", S_SUB, MUTED)
    d.save("pages-authentication-first-value")


flow()
reauth()
first_value()
