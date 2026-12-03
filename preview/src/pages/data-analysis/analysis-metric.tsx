import type { ComponentProps, ComponentType } from "react"
import {
  ComparisonValue as RegistryComparisonValue,
  Metric as RegistryMetric,
  MetricDefinition as RegistryMetricDefinition,
  MetricTarget as RegistryMetricTarget,
} from "@/patterns/metric"
import type { MetricFormat } from "@/patterns/metric-format"

import { usePreviewLocale } from "../../preview-locale"
import { localizedMetricFormat } from "./analysis-parts"

export { MetricGroup, Sparkline } from "@/patterns/metric"

function useFormat(format: MetricFormat | undefined) {
  const locale = usePreviewLocale()
  return localizedMetricFormat(format ?? {}, locale)
}

export function Metric(props: ComponentProps<typeof RegistryMetric>) {
  const format = useFormat(props.format)
  return <RegistryMetric {...props} format={format} />
}

export function ComparisonValue(props: ComponentProps<typeof RegistryComparisonValue>) {
  const format = useFormat(props.format)
  return <RegistryComparisonValue {...props} format={format} />
}

export function MetricTarget(props: ComponentProps<typeof RegistryMetricTarget>) {
  const format = useFormat(props.format)
  return <RegistryMetricTarget {...props} format={format} />
}

// The Gallery branch owns the optional Registry locale prop; this Preview branch
// passes it without editing the shared Registry file.
const LocalizedMetricDefinition = RegistryMetricDefinition as ComponentType<ComponentProps<typeof RegistryMetricDefinition> & { locale?: "ja" | "en" }>

export function MetricDefinition(props: ComponentProps<typeof RegistryMetricDefinition>) {
  const locale = usePreviewLocale()
  return <LocalizedMetricDefinition {...props} locale={locale} />
}
