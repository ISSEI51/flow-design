import { useId, useRef, type ReactNode } from "react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"

/** The select of the site controls. Its label is visible beside it, unless hideLabel is set. */
export function SiteSelect<V extends string>({ label, hideLabel = false, value, options, onValueChange, disabled, icon, className }: {
  label: string
  hideLabel?: boolean
  value: V
  options: readonly { value: V; label: string; lang?: string }[]
  onValueChange: (value: V) => void
  disabled?: boolean
  icon?: ReactNode
  className?: string
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  return <span className="site-select-field">
    {!hideLabel && <span id={id} className="site-select-label" onClick={() => trigger.current?.focus()}>{label}</span>}
    <Select items={options} value={value} disabled={disabled} onValueChange={(next) => { if (next !== null) onValueChange(next) }}>
      <SelectTrigger ref={trigger} size="sm" aria-label={hideLabel ? label : undefined} aria-labelledby={hideLabel ? undefined : id} className={cn("site-select", className)}>
        {icon}
        {/* setBrowserValues can write the value for the current theme into the first HTML. */}
        <SelectValue suppressHydrationWarning/>
      </SelectTrigger>
      <SelectContent align="end">{options.map((option) => <SelectItem key={option.value} className="pointer-coarse:min-h-11" value={option.value} lang={option.lang}>{option.label}</SelectItem>)}</SelectContent>
    </Select>
  </span>
}
