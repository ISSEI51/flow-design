import { createContext, useContext, useMemo, type ReactNode } from "react"

import { useConnectivity, type BrowserOnlineSource, type ConnectivityOptions } from "@/patterns/system-status-hooks"

import type { ReferenceBackend } from "../backend"

// 接続の状態の共有（プレビュー専用。製品側のコードの例）。
// - 製品の枠（app-shell.tsx）がある場合は、枠が 1 つだけ確かめ、ヘッダーの System Banner と、すべてのページが同じ値を使う。
//   別々に確かめると、ヘッダーが「オフライン」の間に、ページが「接続を確認しています」と示すなど、食い違う。
// - 個別のプレビューには枠がないため、ページが自分で確かめる。

type Connectivity = ReturnType<typeof useConnectivity>

const SharedConnectivity = createContext<Connectivity | null>(null)

export function ReferenceConnectivityProvider({ value, children }: { value: Connectivity; children: ReactNode }) {
  return <SharedConnectivity.Provider value={value}>{children}</SharedConnectivity.Provider>
}

/** 端末のオンラインの状態。検証用の操作の「オフライン」も、端末がネットワークから切れた状態として扱う（通知を待たずに切り替わる） */
export function useReferenceBrowserOnline(backend: ReferenceBackend): BrowserOnlineSource {
  return useMemo(
    () => ({
      get: () => navigator.onLine && !backend.control.isOffline(),
      subscribe: (onChange) => {
        const unsubscribe = backend.subscribe((e) => (e.type === "system" || e.type === "reset" ? onChange() : undefined))
        window.addEventListener("online", onChange)
        window.addEventListener("offline", onChange)
        return () => {
          unsubscribe()
          window.removeEventListener("online", onChange)
          window.removeEventListener("offline", onChange)
        }
      },
    }),
    [backend]
  )
}

/** 枠が共有している接続の状態。枠がない場合は、options で自分で確かめる。shared は、ヘッダーに同じ状態が見えているか */
export function useReferenceConnectivity(backend: ReferenceBackend, options?: ConnectivityOptions): Connectivity & { shared: boolean } {
  const shared = useContext(SharedConnectivity)
  const browserOnline = useReferenceBrowserOnline(backend)
  // 枠が確かめている間は、ページからは要求を送らない
  const own = useConnectivity({ browserOnline, now: () => backend.clock.now(), ...options, probe: shared ? undefined : ({ signal }) => backend.api.system.probe({ signal }) })
  return shared ? { ...shared, shared: true } : { ...own, shared: false }
}
