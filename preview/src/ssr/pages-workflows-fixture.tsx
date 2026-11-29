import { TooltipProvider } from "@/components/ui/tooltip"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"
import { ImportPage, type ImportRowCheck, type ImportSource, type ImportStartResult } from "@/pages/workflows/import"
import { MultiStepRegistration, type ContractRegistrationResult } from "@/pages/workflows/multi-step-registration"

// Workflows の Pages の、SSR と Hydration の検品用の画面。Registry の Page を、固定の props で描画する（模擬のバックエンドを使わない）。
// サーバーで描画するときは window、document、navigator がない。描画の結果は、サーバーとブラウザで同じでなければならない。
// 送信の処理は、検品が押した回数だけを数える（window.__workflowsSsr）。

declare global {
  interface Window {
    __workflowsSsr?: { submitted: number }
  }
}

const customer = { id: "cus_ssr", name: "株式会社サンプル", detail: "関東・担当 検証 太郎", version: 1 }
const plans = [
  { id: "basic", name: "ベーシック", maxExtraSeats: 3 },
  { id: "pro", name: "プロ", maxExtraSeats: 10 },
]
const terms = [
  { id: "monthly", label: "月契約" },
  { id: "annual", label: "1年契約" },
]
const fees: Record<string, number> = { basic: 10000, pro: 30000 }
const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`
const never = <T,>() => new Promise<T>(() => undefined)

export function PagesWorkflowsSsrFixture() {
  return (
    <TooltipProvider>
      <UnsavedChangesProvider>
        <MultiStepRegistration
          access={{ status: "granted", restriction: null }}
          initialCustomer={{ status: "ready", customer }}
          searchCustomers={async () => [customer]}
          plans={plans}
          terms={terms}
          quote={(planId, seats) => (planId in fees ? fees[planId] + seats * 1000 : null)}
          formatFee={yen}
          startDateRange={{ min: "2026-10-25", max: "2027-11-26" }}
          defaultStartDate="2026-11-25"
          onSubmit={async (): Promise<ContractRegistrationResult> => {
            window.__workflowsSsr = { submitted: (window.__workflowsSsr?.submitted ?? 0) + 1 }
            return { status: "success", contractId: "con_ssr" }
          }}
          onCheckUnknown={() => never()}
          onRegistered={() => undefined}
          onCancel={() => undefined}
        />
        <ImportPage
          access={{ status: "granted", restriction: null, overwriteRestriction: null, verified: true }}
          copy={{ title: "顧客の取り込み", recordName: "顧客" }}
          jobId={null}
          job={null}
          fields={[
            { id: "name", label: "会社名", required: true },
            { id: "email", label: "メールアドレス" },
          ]}
          accept=".csv,text/csv"
          maxBytes={1024 * 1024}
          fileDescription="CSV（UTF-8）、1 MB まで"
          readFile={() => never<ImportSource>()}
          validate={() => never<ImportRowCheck[]>()}
          onStart={() => never<ImportStartResult>()}
          onRetryFailed={() => never<ImportStartResult>()}
          onCheckStart={() => never()}
          onStarted={() => undefined}
          onCheckStatus={() => never()}
          onDownload={() => undefined}
          now={() => new Date(Date.UTC(2026, 10, 25, 1))}
          onCancel={() => undefined}
          onStartOver={() => undefined}
          onOpenList={() => undefined}
        />
      </UnsavedChangesProvider>
    </TooltipProvider>
  )
}
