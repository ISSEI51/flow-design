import type { ComponentProps, ComponentType } from "react"
import { GranularitySelect as RegistryGranularitySelect } from "@/patterns/analysis-controls"

// The Gallery branch provides the optional Registry locale prop. Keep this
// page-level bridge until that shared implementation is part of the base.
export const GranularitySelect = RegistryGranularitySelect as ComponentType<
  ComponentProps<typeof RegistryGranularitySelect> & { locale?: string }
>
