import { useAnalysisQuery as registryUseAnalysisQuery } from "@/patterns/analysis-query"

// The Gallery integration supplies this optional locale in the shared hook.
// The Preview page passes it while retaining the existing query and result types.
export const useAnalysisQuery = registryUseAnalysisQuery as <F extends object>(
  options: Parameters<typeof registryUseAnalysisQuery<F>>[0] & { locale?: "ja" | "en" },
) => ReturnType<typeof registryUseAnalysisQuery<F>>
