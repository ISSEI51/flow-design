import type { ComponentProps } from "react"

import { MultiSelect } from "@/components/ui/multi-select"

import { prefectures } from "../../data/advanced"
import { usePreviewLocale } from "../../preview-locale"

export function englishPrefecture(value: string) {
  return value[0]?.toUpperCase() + value.slice(1)
}

const englishLabels = {
  more: (count: number) => `${count} more`,
  remove: (label: string) => `Remove ${label}`,
  clearAll: "Clear all",
  selected: (count: number, max?: number) => max ? `${count} selected (maximum ${max})` : `${count} selected`,
  maxReached: (max: number) => `Select up to ${max} items. Remove one to add another.`,
}

export function LocalizedMultiSelect(props: ComponentProps<typeof MultiSelect>) {
  const en = usePreviewLocale() === "en"
  if (!en) return <MultiSelect {...props} />
  const options = props.options === prefectures
    ? prefectures.map((p) => ({ ...p, label: englishPrefecture(p.value) }))
    : props.options
  return <MultiSelect
    {...props}
    options={options}
    placeholder={props.placeholder ?? "Select"}
    searchPlaceholder={props.searchPlaceholder ?? "Search"}
    searchLabel={props.searchLabel ?? "Search options"}
    emptyMessage={props.emptyMessage ?? "No matching options"}
    labels={{ ...englishLabels, ...props.labels }}
  />
}
