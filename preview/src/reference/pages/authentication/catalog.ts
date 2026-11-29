import type { PagesCatalogEntry } from "../catalog-types"
import { AccountRecoveryPreview, InitialSetupPreview, SignInPreview, SignUpPreview } from "./authentication-preview"

// Authentication & Onboarding の Reference Pages の個別のプレビューの一覧（担当：06-auth-onboarding）。
// このグループの担当だけが、このファイルと、このディレクトリのファイルを編集する（preview/src/catalog.ts は編集しない）。
// 個別のプレビューは、../../adapter の ReferencePreview に、Registry の Page（registry/pages/authentication/）を接続して作る。
// 4 つのプレビューは、このグループの 4 つの route を同じ枠に接続し、最初に開く画面だけが異なる（authentication-preview.tsx）。
export const authenticationPages: PagesCatalogEntry[] = [
  { id: "pages-sign-in", name: "Sign In", page: SignInPreview, fullscreen: true },
  { id: "pages-sign-up", name: "Sign Up", page: SignUpPreview, fullscreen: true },
  { id: "pages-account-recovery", name: "Account Recovery", page: AccountRecoveryPreview, fullscreen: true },
  { id: "pages-initial-setup", name: "Initial Setup", page: InitialSetupPreview, fullscreen: true },
]
