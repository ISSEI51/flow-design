// Pages の共通の基盤：React の接続の公開の入口（プレビュー専用。Registry からは import しない）。
// 契約の資料：docs/web/pages/reference-contract.md

export { ReferenceProvider, useAccessSignal, useDataSignal, useMockNow, useReferenceBackend, useReferenceEvents, useReferenceSession, useReferenceSignal, type ReferenceSessionState } from "./reference-context"
export { clearEntryRecords, useReferenceRouter, type Arrival, type EntryRecords, type NavigateOptions, type ReferenceRouter } from "./reference-router"
export { ReferencePreview, UnconnectedDestination, type ReferenceLayoutContext, type ReferencePageContext, type ReferencePreviewProps, type ReferenceRouteRenderers, type SessionLostContext } from "./reference-preview"
export { VerificationPanel } from "./verification-panel"
export { ReferenceConnectivityProvider, useReferenceConnectivity } from "./reference-connectivity"
export { contentScrollElement, getContentScrollElement } from "./scroll-element"
