export const englishPaginationLabels = {
  pageSize: "Items per page",
  previous: "Previous page",
  next: "Next page",
  first: "First page",
  last: "Last page",
  page: (page: number) => `Page ${page}`,
  compactPage: (page: number, total: number) => `Page ${page} of ${total}`,
  range: (from: number, to: number, total?: number) => {
    const count = (value: number) => value.toLocaleString("en-US")
    return total === 0
      ? { text: "0 items", label: "0 items" }
      : total === undefined
        ? { text: `${count(from)}–${count(to)} items`, label: `Items ${count(from)} to ${count(to)}` }
        : { text: `${count(from)}–${count(to)} of ${count(total)} items`, label: `Items ${count(from)} to ${count(to)} of ${count(total)}` }
  },
  shownCount: (count: number) => `Showing ${count.toLocaleString("en-US")} items`,
}

export const englishSelectionLabels = {
  region: "Selected row actions",
  selectedCount: (count: number) => `${count.toLocaleString("en-US")} selected`,
  hiddenCount: (count: number) => ` (including ${count.toLocaleString("en-US")} outside this page)`,
  allSelected: (matching: number | undefined, excluded: number) => {
    if (matching === undefined) return excluded ? `All matching items selected except ${excluded.toLocaleString("en-US")}` : "All matching items selected"
    return excluded ? `${(matching - excluded).toLocaleString("en-US")} of ${matching.toLocaleString("en-US")} matching items selected` : `All ${matching.toLocaleString("en-US")} matching items selected`
  },
  selectAll: (matching?: number) => matching === undefined ? "Select all matching items" : `Select all ${matching.toLocaleString("en-US")} matching items`,
  clearSelection: "Clear selection",
}

export const englishAppliedFilterLabels = {
  group: "Applied filters",
  separator: ": ",
  remove: (label: string, value: string) => `Remove ${label}: ${value}`,
  clearAll: "Clear all",
}

export const englishColumnOptionLabels = {
  group: "Column settings",
  alwaysVisible: "Always visible",
  pin: (column: string) => `Pin ${column}`,
  moveLeft: (column: string) => `Move ${column} left`,
  moveRight: (column: string) => `Move ${column} right`,
}

export const englishTableAnnouncements = {
  loading: "Loading",
  refreshing: "Refreshing",
  sortCleared: "Sorting cleared",
  sorted: (column: string, direction: "asc" | "desc") => `Sorted by ${column}, ${direction === "asc" ? "ascending" : "descending"}`,
  resize: (column: string) => `Resize ${column} column`,
}
