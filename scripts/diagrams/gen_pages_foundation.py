"""Pages foundation diagrams (pages-*.drawio): the shared base of the 20 Reference Pages.

Usage: python3 -I scripts/diagrams/gen_pages_foundation.py [output_dir]
Saves pages-layers, pages-data-model, pages-request-result and pages-routes.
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
    """折れ線の矢印"""
    d.line(pts, color=color, arrow=arrow, dashed=dashed, sw=sw)


def label(d, x, y, w, text, color=MUTED, size=14, align="center"):
    """線のラベル（複数行）"""
    T(d, x, y, w, text, size, color, align=align, step=19)


def heading(d, x, y, w, text):
    if est(text, S_LABEL, True) > w:
        print(f"WARN heading {text}", file=sys.stderr)
    d.text(x, y, w, 20, text, S_LABEL, MUTED, bold=True)


# ---------------------------------------------------------------- 1 Reference Pages と Reference Application の構成
def layers():
    d = D()
    W = 880
    PW, PH = 400, hh(2)
    AX = W - PW
    # 上段：利用する側（プレビュー）
    heading(d, 0, 0, 500, "プレビュー（preview/src/reference/pages、adapter）")
    state(d, 0, 32, PW, PH, "個別のプレビュー", ["グループごとに、Page を 1 つずつ確かめる", "接続していない移動先は、検証用の表示"])
    state(d, AX, 32, PW, PH, "Reference Application", ["20 種類の Page を、移動と共通のデータで接続する", "Integration Review で接続する"], dashed=True, stroke=LINE, fill="none")
    py = 32 + PH

    # 中段：Registry の Page（両方が、同じ実装を描画する）
    RX, RW = 220, 440
    MY = py + 86
    heading(d, RX, MY - 30, RW, "Registry（製品にコピーするコード）")
    state(d, RX, MY, RW, hh(3), "Pages（registry/pages/）", ["型付きのデータ、コールバック、状態を受け取る", "模擬のデータ、ルーター、API を含まない", "Patterns、Components、Foundation に依存する"], fill=ACCENT_SURFACE, stroke=ACCENT)
    edge(d, [(RX + 80, py + 6), (RX + 80, MY - 36)])
    edge(d, [(RX + RW - 80, py + 6), (RX + RW - 80, MY - 36)], dashed=True)
    label(d, RX + 90, py + 12, 120, "同じ実装を描画", align="left")

    # 下段：模擬のバックエンド
    BY = MY + hh(3) + 96
    heading(d, RX, BY - 30, RW, "模擬のバックエンド（preview/src/reference）")
    state(d, 0, BY, W, hh(2), "api と control", ["api：製品のコードが呼ぶ、模擬の API。control：検証用の操作（保留、失敗、時計、権限）", "種付きの fixture、固定の初期時点から進める模擬の時計、実行と応答を分ける通信の模擬"])
    edge(d, [(100, py + 6), (100, BY - 6)])
    edge(d, [(W - 100, py + 6), (W - 100, BY - 6)], dashed=True)
    label(d, 110, MY + hh(3) + 20, 300, "ページごとに、独立したインスタンス", align="left")
    label(d, W - 110 - 240, MY + hh(3) + 20, 240, "1 つのインスタンスを共有", align="right")
    T(d, 0, BY + hh(2) + 24, W, "Registry から preview への依存はない。プレビューが、Page のコールバックを、移動先と模擬の API に対応させる。", S_SUB, MUTED)
    d.save("pages-layers")


# ---------------------------------------------------------------- 2 共通の業務モデル
def data_model():
    d = D()
    BW, BH = 220, hh(1)
    # 組織の外：利用者
    heading(d, 0, 0, 300, "組織をまたぐもの")
    state(d, 0, 32, BW, BH, "利用者", ["アカウント。個人の設定"])

    # 組織の境界
    OX, OY, OW = 300, 0, 900
    OH = 32 + 4 * (BH + 40) + 16
    d.rect(OX, OY + 28, OW, OH, fill="none", stroke=LINE, r=16, dashed=True, sw=1.2)
    heading(d, OX, OY, 600, "組織（データと認可の境界。ほかの組織の記録は返さない）")
    cx = [OX + 32, OX + 32 + BW + 60, OX + 32 + 2 * (BW + 60)]
    cy = [OY + 60 + k * (BH + 40) for k in range(4)]

    state(d, cx[0], cy[0], BW, BH, "メンバー", ["利用者の、組織での所属"])
    state(d, cx[0], cy[1], BW, BH, "ロール", ["権限の集合（製品のデータ）"])
    state(d, cx[0], cy[2], BW, BH, "招待", ["模擬。メールは送らない"])
    state(d, cx[0], cy[3], BW, BH, "設定", ["組織、通知の配信"])

    state(d, cx[1], cy[0], BW, BH, "顧客", ["取引先の企業。記録の状態"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, cx[1], cy[1], BW, BH, "契約", ["プラン、月額の区間、解約日"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, cx[1], cy[2], BW, BH, "集計", ["MRR、契約企業数、解約"], dashed=True, stroke=LINE, fill="none")
    state(d, cx[1], cy[3], BW, BH, "目標", ["月ごと。未設定は欠損"])

    state(d, cx[2], cy[0], BW, BH, "申込", ["業務の処理の対象"])
    state(d, cx[2], cy[1], BW, BH, "ジョブ", ["システムの処理（取り込み）"])
    state(d, cx[2], cy[2], BW, BH, "業務イベント", ["発生した時点の値を保存"])
    state(d, cx[2], cy[3], BW, BH, "通知", ["イベントと宛先の組に 1 件"])

    mid = BH / 2
    # 利用者 → メンバー
    edge(d, [(BW + 6, 32 + mid), (cx[0] - 6, cy[0] + mid)], arrow=False)
    label(d, BW + 4, 32 + mid - 26, cx[0] - BW - 8, "1 : 多")
    # メンバー → ロール
    edge(d, [(cx[0] + BW / 2, cy[0] + BH + 6), (cx[0] + BW / 2, cy[1] - 6)])
    # 顧客 → 契約 → 集計
    edge(d, [(cx[1] + BW / 2, cy[0] + BH + 6), (cx[1] + BW / 2, cy[1] - 6)], arrow=False)
    label(d, cx[1] + BW / 2 + 8, cy[0] + BH + 10, 80, "1 : 多", align="left")
    edge(d, [(cx[1] + BW / 2, cy[1] + BH + 6), (cx[1] + BW / 2, cy[2] - 6)])
    label(d, cx[1] + BW / 2 + 8, cy[1] + BH + 10, 100, "ここから計算", align="left")
    # 顧客の右辺に入る 3 本の線は、間隔をあける（どの箱から出た線かを読み分けられるようにする）
    # 申込 → 顧客（任意）、ジョブ → 顧客（任意。取り込みが登録、更新した顧客）
    edge(d, [(cx[2] - 6, cy[0] + mid - 22), (cx[1] + BW + 6, cy[0] + mid - 22)], dashed=True)
    edge(d, [(cx[2] - 6, cy[1] + mid), (cx[2] - 20, cy[1] + mid), (cx[2] - 20, cy[0] + mid), (cx[1] + BW + 6, cy[0] + mid)], dashed=True)
    # 業務イベント → 顧客と契約（対象。どちらか、またはほかの記録）
    edge(d, [(cx[2] - 6, cy[2] + mid), (cx[2] - 44, cy[2] + mid), (cx[2] - 44, cy[1] + mid), (cx[1] + BW + 6, cy[1] + mid)], dashed=True)
    edge(d, [(cx[2] - 6, cy[2] + mid), (cx[2] - 44, cy[2] + mid), (cx[2] - 44, cy[0] + mid + 22), (cx[1] + BW + 6, cy[0] + mid + 22)], dashed=True)
    # 通知 → 業務イベント
    edge(d, [(cx[2] + BW / 2, cy[3] - 6), (cx[2] + BW / 2, cy[2] + BH + 6)])
    T(d, 0, OY + 28 + OH + 20, OX + OW, "顧客と契約は別の記録である。顧客を登録しただけでは、契約は増えない（MRR は変わらない）。実線：必ず持つ参照。破線：任意の参照と、計算した値。", S_SUB, MUTED)
    d.save("pages-data-model")


# ---------------------------------------------------------------- 3 要求の結果と、結果が不明の場合の照会
def request_result():
    d = D()
    H = hh(2)
    W = 230
    G = 50
    xs = [k * (W + G) for k in range(4)]
    y = 32
    heading(d, 0, 0, 500, "変更の要求（operationId、スコープ、expectedVersion）")
    state(d, xs[0], y, W, H, "受け付け", ["要求を記録する", "秘密の値は記録しない"])
    state(d, xs[1], y, W, H, "検証", ["セッション、所属、権限", "対象の組織、版"])
    state(d, xs[2], y, W, H, "実行", ["データを変える", "業務イベントと通知"], fill=ACCENT_SURFACE, stroke=ACCENT)
    state(d, xs[3], y, W, H, "応答", ["実行した時点の内容", "遅延、保留、欠落"])
    for k in range(3):
        edge(d, [(xs[k] + W + 6, y + H / 2), (xs[k + 1] - 6, y + H / 2)])

    # 結果
    ry = y + H + 110
    heading(d, 0, ry - 32, 300, "呼び出した側が受け取るもの")
    # 4 種類の結果。幅の合計は、上の段（1070）と同じ
    rw = [235, 235, 250, 290]
    rx = [0, 255, 510, 780]
    state(d, rx[0], ry, rw[0], hh(2), "確定した失敗", ["戻り値 rejected（理由つき）", "処理されていない"])
    state(d, rx[1], ry, rw[1], hh(2), "成功", ["戻り値 succeeded", "replayed：前に処理した結果"])
    state(d, rx[2], ry, rw[2], hh(2), "複数の対象の結果", ["戻り値 batch（対象ごとの結果）", "一部だけ成功した場合を含む"])
    state(d, rx[3], ry, rw[3], hh(2), "結果が不明", ["例外（応答が届かない、503、中止）", "処理されたかはわからない"], fill=ACCENT_SURFACE, stroke=ACCENT)
    # 検証 → 確定した失敗、応答 → 成功 / 複数の対象の結果 / 結果不明（線が交差しないよう、検証の下に確定した失敗を置く）
    edge(d, [(xs[1] + 40, y + H + 6), (xs[1] + 40, y + H + 50), (210, y + H + 50), (210, ry - 6)])
    edge(d, [(xs[3] + 40, y + H + 6), (xs[3] + 40, y + H + 30), (rx[1] + rw[1] / 2, y + H + 30), (rx[1] + rw[1] / 2, ry - 6)])
    edge(d, [(rx[2] + rw[2] / 2, y + H + 30), (rx[2] + rw[2] / 2, ry - 6)])
    edge(d, [(xs[3] + W - 60, y + H + 6), (xs[3] + W - 60, ry - 6)])

    # 照会
    qy = ry + hh(2) + 76
    ux = rx[3]
    state(d, ux, qy, rw[3], hh(2), "operations.status で照会", ["同じ operationId、現在の認可", "自動で再実行しない"])
    edge(d, [(ux + rw[3] / 2, ry + hh(2) + 6), (ux + rw[3] / 2, qy - 6)])
    outs = [("applied", "処理されていた"), ("rejected", "拒否されていた"), ("not-found", "届いていない。もう一度送れる")]
    ow = 300
    for k, (t, s) in enumerate(outs):
        ox = k * (ow + 20) - 0
        oy = qy + hh(2) + 56
        state(d, ox, oy, ow, hh(1), t, [s])
    oy = qy + hh(2) + 56
    bx = ux + rw[3] / 2
    edge(d, [(bx, qy + hh(2) + 6), (bx, oy - 28)], arrow=False)
    edge(d, [(ow / 2, oy - 28), (bx, oy - 28)], arrow=False)
    for k in range(3):
        cx = k * (ow + 20) + ow / 2
        edge(d, [(cx, oy - 28), (cx, oy - 6)])
    T(d, 0, qy + 8, ux - 30, "処理済みの要求を、同じ operationId で送り直すと、処理し直さずに、前の結果を返す。\n拒否された要求は処理し直す。内容を変えた要求には、新しい operationId を使う。\n処理済みの要求の再送信に、現在のセッションと認可で結果を返せない場合も、結果は不明になる。\n照会の applied は、認可が変わった場合、そのときの応答の値を含まない。\n検品は、実行の前と応答の前のどちらでも保留できる。", S_SUB, MUTED)
    d.save("pages-request-result")


# ---------------------------------------------------------------- 4 20 種類の移動先と、認証の前後
def routes():
    d = D()
    CW, RH, PITCH = 250, 44, 52

    def column(x, y, title, items, fill=SURFACE, stroke="none"):
        heading(d, x, y, CW, title)
        for k, name in enumerate(items):
            if est(name, 15) > CW - 16:
                print(f"WARN route {name}", file=sys.stderr)
            d.rect(x, y + 30 + k * PITCH, CW, RH, fill=fill, stroke=stroke, r=10, sw=1.2)
            d.text(x, y + 30 + k * PITCH, CW, RH, name, 15, TEXT, align="center", valign="middle")
        return y + 30 + len(items) * PITCH

    # 認証の前
    heading(d, 0, 0, 300, "ログインの前（public）")
    end_public = column(0, 32, "Authentication", ["Sign In", "Sign Up", "Account Recovery"])
    # ログインの後、組織への所属は不要
    sy = end_public + 40
    heading(d, 0, sy, 300, "ログインの後（session）")
    end_session = column(0, sy + 32, "Onboarding", ["Initial Setup"])

    # 組織への所属が必要
    WX = CW + 110
    cols = [
        ("Dashboard", ["Strategic Dashboard", "Operational Dashboard"]),
        ("Data Management", ["Data List", "Record Detail", "Record Create", "Record Edit"]),
        ("Analytics", ["Analysis Overview", "Comparison Report", "Drill-down Detail"]),
    ]
    cols2 = [
        ("Workflows", ["Multi-step Registration", "Import"]),
        ("Settings", ["Profile Settings", "Organization Settings", "Notification Settings"]),
        ("Administration", ["Member Management", "Role Management"]),
    ]
    heading(d, WX, 0, 700, "ログインと、組織への有効な所属（workspace）。権限は、画面と操作ごとに確かめる")
    bottom = 0
    for k, (title, items) in enumerate(cols):
        bottom = max(bottom, column(WX + 24 + k * (CW + 24), 62, title, items, fill=ACCENT_SURFACE, stroke=ACCENT))
    y2 = bottom + 24
    bottom2 = 0
    for k, (title, items) in enumerate(cols2):
        bottom2 = max(bottom2, column(WX + 24 + k * (CW + 24), y2, title, items, fill=ACCENT_SURFACE, stroke=ACCENT))
    d.rect(WX, 30, 3 * (CW + 24) + 24, bottom2 - 30 + 12, fill="none", stroke=LINE, r=16, dashed=True, sw=1.2)

    # 認証の前後の移動
    ay = 62 + 22
    edge(d, [(CW + 6, ay), (WX - 6, ay)])
    label(d, CW + 4, ay + 8, WX - CW - 8, "ログイン")
    # 招待から登録した利用者は、すでに組織に所属している（Initial Setup を通らない）
    uy = ay + PITCH
    edge(d, [(CW + 6, uy), (WX - 6, uy)])
    label(d, CW + 4, uy + 8, WX - CW - 8, "招待から登録")
    iy = sy + 62 + 22
    edge(d, [(CW + 6, iy), (WX - 6, iy)])
    label(d, CW + 4, iy + 8, WX - CW - 8, "組織を作成")
    # 招待のない登録と、組織に所属していない利用者のログイン（Account Recovery からの移動ではないことを、ラベルで示す）
    edge(d, [(CW / 2, end_public + 6), (CW / 2, sy - 6)], dashed=True)
    label(d, CW / 2 + 10, end_public + 10, CW / 2 - 10, "所属のない利用者", align="left")
    T(d, 0, max(end_session, bottom2) + 36, WX + 3 * (CW + 24) + 24, "移動は、route の ID と型付きの条件で行う。利用者が入力した秘密（パスワード、確認コード）を URL に含めない。\nログインの後の復帰先は、この 20 種類のうち、組織への所属が必要な移動先だけを受け付ける。\n破線：組織に所属していない利用者（招待のない登録を含む）は、Initial Setup で組織を作成する。", S_SUB, MUTED)
    d.save("pages-routes")


layers()
data_model()
request_result()
routes()
