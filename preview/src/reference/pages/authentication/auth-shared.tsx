import { usePageText } from "@/pages/authentication/page-locale"
import { useState, type ReactNode } from "react"

import {
  classifyReferenceError,
  decideRoute,
  DEMO_PASSWORD,
  demoAccounts,
  destination,
  parseReturnTo,
  startDestination,
  type AccessGrant,
  type MockMessage,
  type ReferenceBackend,
  type ReferenceDestination,
  type SessionInfo,
} from "../.."

// Authentication & Onboarding のプレビューの共通の部品（プレビュー専用。Registry には含めない）。
// - 製品のロゴ（Flow Business は Reference Application の仮の名前）
// - 検証用の案内（模擬の環境であること、検証用のアカウント、模擬の送信の記録）。製品の UI ではないことを明記する
// - 認証の後の移動先の決定（復帰先の解釈と、現在の権限での確認）
// - 画面の間で受け渡す値（メモリだけに持つ。URL とストレージに書かない）

/** 製品のロゴ（製品名を含む）。Reference Application の仮の名前 */
export function ProductLogo() {
  return (
    <span className="flex items-center gap-3 text-ui font-semibold" data-testid="auth-product-logo">
      <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-lg bg-primary text-ui font-semibold text-primary-foreground">
        F
      </span>
      Flow Business
    </span>
  )
}

/**
 * 画面の間で受け渡す値。プレビューの枠の外（個別のプレビューの最上位の state）に、メモリだけで持つ。
 * - email：ログインの画面と、再設定・登録の画面の間で、入力していたメールアドレスを引き継ぐ（URL に入れない。個人情報のため）
 * - verification：ログインの画面から、確認の途中の登録に戻る
 * - setup：初回のセットアップの入力と、結果が不明な作成の要求（再認証の後の復元に使う）
 */
export type AuthHandoff = {
  email: string | null
  verification: { email: string } | null
  setup: SetupDraft | null
  /** セッションを失って、再認証の画面を表示した（Initial Setup の入力を、再認証の後にだけ復元するため） */
  sessionLost: boolean
}

export type SetupDraft = {
  userId: string
  values: { name: string; timeZone: string; fiscalYearStartMonth: string }
  step: "organization" | "region"
  /** 結果が不明な作成の要求の ID（照会するまで捨てない）と、その要求で送った内容 */
  pendingOperationId: string | null
  pendingValues?: { name: string; timeZone: string; fiscalYearStartMonth: string } | null
}

export const createHandoff = (): AuthHandoff => ({ email: null, verification: null, setup: null, sessionLost: false })

/** 例外を、認証の画面の「サービスの障害」と「通信の失敗」に分ける。障害（503）は、応答の型で返す */
export const isServiceUnavailable = (error: unknown) => classifyReferenceError(error) === "unavailable"

/**
 * ログイン（または登録、参加）の後の移動先。組織に所属していない利用者は、初回のセットアップ。
 * 復帰先（returnTo）は parseReturnTo で解釈し、現在の権限（access.get）で開けることを確かめた場合だけ使う。
 * 解釈できない、開けない、権限を確かめられなかった場合は、個人の設定の「最初に開く画面」（取得できなければ既定の画面）へ移る
 */
export async function destinationAfterSignIn(backend: ReferenceBackend, returnTo: string | undefined): Promise<ReferenceDestination> {
  let session: SessionInfo | null
  try {
    session = await backend.api.auth.session()
  } catch {
    return startDestination()
  }
  if (!session) return startDestination()
  if (session.needsSetup) return destination("auth.initial-setup")
  let preferred = startDestination()
  try {
    const prefs = await backend.api.settings.getPreferences({ userId: session.userId })
    preferred = startDestination(prefs.values.startPage)
  } catch {
    // 既定の画面
  }
  // 枠は、利用できる最初の組織を選ぶ（同じ規則で、権限を確かめる）
  const workspaceId = session.memberships.find((m) => m.status === "active")?.workspaceId
  if (!workspaceId) return preferred
  let grant: AccessGrant
  try {
    grant = await backend.api.access.get({ userId: session.userId, workspaceId })
  } catch {
    // 権限を確かめられない：復帰先には移らない。最初に開く画面へ移る（移動先の画面も、要求ごとに認可を確かめ、権限なしを示す）
    return preferred
  }
  const allowed = (d: ReferenceDestination) => decideRoute(d.route, { signedIn: true, hasWorkspace: true, grant }).allowed
  const target = parseReturnTo(returnTo)
  if (target && allowed(target)) return target
  // 最初に開く画面も、現在の権限で開けることを確かめる。開けない場合は、開ける画面（個人の設定は、権限なしで開ける）
  return [preferred, startDestination("dashboard.strategic"), startDestination("data.list"), destination("settings.profile")].find(allowed) ?? destination("settings.profile")
}

const mailLabels: Record<MockMessage["kind"], string> = {
  "mfa-code": "多要素認証の確認コード",
  "email-verification": "メールアドレスの確認コード",
  "recovery-code": "パスワードの再設定の確認コード",
  invitation: "招待",
  "already-registered": "登録済みのお知らせ（確認コードなし）",
}

const formatTime = (at: number, locale: "ja" | "en") => new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at))

/**
 * 検証用の案内（製品の UI ではない）。模擬の環境であること、検証用のアカウント、模擬の送信の記録を示す。
 * 実際のメールは送信しない。確認コードは、ここで確かめる。招待のリンクは、検証用の操作として開ける
 */
export function DemoNotice({
  backend,
  email,
  showAccounts = false,
  invitations,
  revision,
  testId = "auth-demo",
  locale = "ja",
}: {
  backend: ReferenceBackend
  /** 送信の記録を示すメールアドレス（入力中の値） */
  email?: string | null
  showAccounts?: boolean
  /** 招待のリンクを開く（検証用） */
  invitations?: { onOpen: (token: string) => void }
  /** 送信の記録を読み直すきっかけ（画面の要求の後に変える） */
  revision?: number
  testId?: string
  locale?: "ja" | "en"
}) {
  const t = usePageText()
  const [open, setOpen] = useState(false)
  const to = email?.trim() ?? ""
  const messages = to ? backend.control.outbox(to).slice(-3).reverse() : []
  const pending = invitations ? backend.control.data().invitations.filter((i) => i.status === "pending") : []
  const now = backend.clock.now()
  return (
    <section aria-labelledby={`${testId}-title`} className="flex flex-col gap-3 rounded-lg bg-muted p-4 text-ui" data-testid={testId} data-revision={revision}>
      <h2 id={`${testId}-title`} className="text-ui font-semibold">{t("検証用の環境です")}</h2>
      <p className="text-muted-foreground [word-break:auto-phrase]">{t("実際のパスワードや認証情報を入力しないでください。メールは送信せず、模擬の送信の記録だけを残します。")}</p>
      {t(showAccounts && (
        <details className="group" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary className="min-h-10 cursor-pointer content-center rounded-sm font-medium outline-none focus-visible:focus-ring">{t("検証用のアカウント")}</summary>
          {t(open && (
            <div className="flex flex-col gap-2 pt-2">
              <p className="text-muted-foreground">{t("パスワードはすべて ")}<code className="font-mono text-foreground">{t(DEMO_PASSWORD)}</code>
              </p>
              <ul className="flex flex-col gap-1" data-testid={`${testId}-accounts`}>
                {t(demoAccounts.map((a) => (
                  <li key={a.userId} className="flex min-w-0 flex-col">
                    <span className="[word-break:break-all]">{t(a.email)}</span>
                    <span className="text-caption text-muted-foreground">{t(a.note)}</span>
                  </li>
                )))}
              </ul>
            </div>
          ))}
        </details>
      ))}
      {t(to && (
        <div className="flex flex-col gap-1" data-testid={`${testId}-outbox`}>
          <p className="font-medium">{t("模擬の送信の記録（")}{t(to)}）</p>
          {t(messages.length === 0 ? (
            <p className="text-muted-foreground" data-testid={`${testId}-outbox-empty`}>{t("送信の記録はありません。")}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {t(messages.map((m, i) => (
                <li key={`${m.at}-${i}`} data-testid={`${testId}-message`} data-kind={m.kind}>
                  {t(formatTime(m.at, locale))} {t(mailLabels[m.kind])}
                  {t(m.code && (
                    <>
                      ：<code className="font-mono text-foreground" data-testid={`${testId}-code`}>{t(m.code)}</code>
                    </>
                  ))}
                  {t(m.expiresAt !== null && <span className="text-muted-foreground">（{t(m.expiresAt > now ? `${formatTime(m.expiresAt, locale)} まで有効` : "期限切れ")}）</span>)}
                </li>
              )))}
            </ul>
          ))}
        </div>
      ))}
      {t(invitations && pending.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="font-medium">{t("招待のリンク（模擬）")}</p>
          <ul className="flex flex-col">
            {t(pending.map((i) => (
              <li key={i.id}>
                <button type="button" className="min-h-10 rounded-sm text-left underline underline-offset-4 outline-none focus-visible:focus-ring [overflow-wrap:anywhere]" onClick={() => invitations.onOpen(i.token)} data-testid={`${testId}-invitation`} data-email={i.email}>
                  {t(i.email)}{t(" あての招待を開く")}</button>
              </li>
            )))}
          </ul>
        </div>
      ))}
    </section>
  )
}

/** 利用規約への同意の文（プレビュー）。実際の規約の文書はないため、リンクを置かない */
export const termsLabel: ReactNode = "利用規約とプライバシーポリシーに同意する"
export const marketingLabel: ReactNode = "製品のお知らせをメールで受け取る（任意）"

/** 初回のセットアップで選べるタイムゾーン（製品の例） */
export const setupTimeZones = [
  { value: "Asia/Tokyo", label: "日本時間（東京）" },
  { value: "Asia/Seoul", label: "韓国時間（ソウル）" },
  { value: "Asia/Singapore", label: "シンガポール時間" },
  { value: "Europe/London", label: "イギリス時間（ロンドン）" },
  { value: "America/New_York", label: "米国東部時間（ニューヨーク）" },
] as const
