# Preview data and analysis locale audit

Scope: published Preview catalog entries whose implementation is under `preview/src/pages/{advanced,data-display,data-browsing,data-analysis}`. The catalog ID and data keys remain stable across locales. Japanese remains the default when no locale is supplied. The source changes use `usePreviewLocale()` inside the existing demonstration; Registry behavior and fixture values are retained. This record does not claim a completed browser or formal full-pair check.

| Catalog ID | English coverage and representative interaction to verify | Current check |
| --- | --- | --- |
| `combobox` | Search options, required-field error, selected value, empty result, and accessible search name | Source and type check; browser pending |
| `multi-select` | Selected chips, limit and required states, result text, item labels, remove names | Source and type check; browser pending |
| `command` | Command groups, searchable results, no result, shortcut and selection notice | Source and type check; browser pending |
| `calendar` | Calendar locale, weekday and month names, single/multiple/range choices and result dates | Source and type check; browser pending |
| `date-picker` | Typed date and range, preset labels, unavailable/out-of-range/nonexistent dates and reversed range | Source and type check; browser pending |
| `file-upload` | Drop/select, progress, retry/cancel/remove accessible names and duplicate/type/size/count rejections | Source and type check; browser pending |
| `empty` | Empty, loading, retry and unavailable examples with announcements | Source and type check; browser pending |
| `report-filter` | Applied period and region, date validation, result count and reset | Source and type check; browser pending |
| `csv-import` | File validation, column mapping, preview, progress, completion and error messages | Source and type check; browser pending |
| `table` | Header, cell and numeric/date formatting, sort and selection controls | Source and type check; browser pending |
| `data-table` | Search, filters, column menu, selection announcements, page count/unit and accessible pagination names | Source and type check; browser pending |
| `pagination` | Numbered, compact and cursor controls, range/count/unit, page-size and accessible names | Source and type check; browser pending |
| `chart` | Figure title, axis, tooltip, legend, data table, empty/missing/zero and palette controls | Source and type check; browser pending |
| `dashboard` | KPI, chart and table labels, dates, counts, JPY values and drill controls | Source and type check; browser pending |
| `search-filter` | Server/client search, IME composition, applied query, count, loading and request log | Source and type check; browser pending |
| `list-detail` | Row selection, detail panel, dates, status and accessible detail names | Source and type check; browser pending |
| `bulk-actions` | Selection, result counts, partial failure, unknown result, retry and error announcement | Source and type check; shared Registry locale integration and browser pending |
| `view-switching` | List/board/calendar views, persistent selection, status and renewal date | Source and type check; browser pending |
| `data-states` | Initial/refresh/empty/error states, stale data, export progress and cancellation | Source and type check; browser pending |
| `browsing-app` | Company search/filter, table selection/pagination, create/edit, bulk actions, detail and notices | Source and type check; shared Registry locale integration and browser pending |
| `metric-overview` | Metric value/loading/definition, comparison/target, trend, number and JPY format controls | Source and type check; shared Registry metric integration and browser pending |
| `dashboard-layout` | Dashboard arrangements, KPI/chart labels and displayed values | Source and type check; browser pending |
| `analysis-filters` | Global filters, period/region/plan, applied conditions, validation and reset | Source and type check; browser pending |
| `period-comparison` | Alignment and fairness, comparison status, dates, chart/table values | Source and type check; browser pending |
| `drill-down` | Scope, selection, breadcrumb, breakdown and error/empty states | Source and type check; browser pending |
| `analysis-app` | Business/operations/retention dashboards, cross-filter, drill navigation, stale/error/retry, dates and values | Source and type check; shared Registry region/metric integration and browser pending |

Shared Registry implementation dependencies are owned by the Preview and Gallery integrators: Pagination/DataTable/FileUpload/DatePicker/DataValue locale labels, AnalysisRegion `stalePrefix`/`refreshLabel`/`retryLabel`, AnalysisPeriodFilter/ComparisonSelect/GranularitySelect locale, useAnalysisQuery locale, Metric format/definition/loading, and BulkResultAlert `locale`/`formatMessage`. This branch changes only Preview call sites and page-local helpers. AppLink announces its standalone new-tab behavior in the current language. DataAppLink uses fixed managed embeds for `browsing-app?page=customers`, `browsing-app?page=customers&view=board`, and `analysis-app?page=business|retention|operations`; the Preview foundation owns the corresponding embed allowlist and initial hash. The Gallery integration must run type/build and the formal browser checks with those shared commits present before publication.

Independent static review of PR #34 identified Japanese validation controls on the Analysis App and mismatched English parentheses in the comparison examples; both page-local findings were fixed in `c9e724e`. Follow-up source inspection found dynamic Japanese region, plan, contract-period and comparison labels in English analysis filters, charts, details and breadcrumbs; these display values were fixed in `f14e5ed` while filter keys and Japanese labels stayed unchanged. A separate detached integration worktree combines this branch with Gallery `5944349`; its local integration commit `eb84ce8` removes the temporary Registry prop casts and checks real typed calls, and `e92ecf5` adds SSR assertions for the dynamic analysis labels after the follow-up merge. Fixed Node 26 Preview/Site typechecks, Preview build, site build and static verification passed. Its Node SSR check confirms Japanese defaults and English period/comparison/granularity, restored query notice, analysis data labels, region refresh/retry, metric definition, and partial/unknown bulk results. The integration commits are distinct from this PR branch, which still targets Preview; browser interaction and formal full-pair checks remain pending.

Further static inspection found Japanese values in applied filters for Data Browsing and Data Display. The display labels for status, region, JPY range and renewal-date range now follow the Preview locale; the status and region filter values are unchanged. The browsing date-range editor supplies English input and calendar labels. The Retention dashboard's sort choices and selected-plan filter label also follow the locale. These changes have passed the Preview typecheck and still require browser confirmation.

The View Switching examples now use English view names, grouping choices, selected status and renewal dates. The creatable Combobox translates its three seeded category labels for English display while keeping their item IDs and stored Japanese fixture labels; newly created categories retain the user's entered text. Both source updates have passed the Preview typecheck and still require browser interaction checks.

A second independent review found that an English Combobox query using a seeded category's stored Japanese name could offer a duplicate creation item. `creatableCategoryOptions` now checks both stored and English display names in either locale; the selected ID and free-text creation path are unchanged. The browsing filter heading now says "Renewal date" in English to match the input names and applied chip, while `renewalFrom`/`renewalTo` and removal behavior are unchanged. `site/scripts/verify-preview-data-locale.mjs` verifies all six seeded names in both locales, a distinct new name, unchanged option IDs, Japanese and English filter labels, removal patches, and the date editor captions using Node 26.14.0. Browser interaction checks remain pending.
