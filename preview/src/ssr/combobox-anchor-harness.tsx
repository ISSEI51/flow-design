import { StrictMode, useCallback, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox"

import { Button } from "@/components/ui/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from "@/components/ui/combobox"

// Combobox のメニューの基準（anchor）と ComboboxTrigger の ref の検品用の画面（preview/tests/advanced.spec.ts の
// 「Combobox anchor and trigger ref」）。画面には置かない。preview/ssr.html の client のスクリプトを、このファイルに置き換えて開く。
// StrictMode で描画する。
// - ComboboxTrigger を使わず、検索欄（Base UI の Combobox.Input）を InputGroup に入れてメニューの外に置く構成。
//   InputGroup の左に 48px の余白があり、Input は InputGroup より狭い。メニューは Base UI の既定の基準（InputGroup）に揃う
// - ComboboxTrigger に、後始末の関数を返す ref（React 19）を渡す構成。呼ばれた順を window.__anchorHarness.log に記録する。
//   「描画し直す」で親を描画し直し、「外す」で Combobox を外す

const cities = ["札幌", "仙台", "東京", "横浜", "名古屋", "大阪", "福岡"]

type HarnessWindow = Window & { __anchorHarness?: { log: string[] }; __anchorHarnessReady?: boolean }
const harnessWindow = window as HarnessWindow
const log: string[] = []
harnessWindow.__anchorHarness = { log }

function CityItems() {
  return (
    <>
      <ComboboxEmpty>一致する都市がありません</ComboboxEmpty>
      <ComboboxList>
        {(item: string) => (
          <ComboboxItem key={item} value={item}>
            {item}
          </ComboboxItem>
        )}
      </ComboboxList>
    </>
  )
}

function InputOutsidePopup() {
  return (
    <Combobox items={cities}>
      <ComboboxPrimitive.InputGroup
        data-testid="anchor-group"
        className="flex w-80 items-center rounded-md border border-input bg-background pr-2 pl-12"
      >
        <ComboboxPrimitive.Input data-testid="anchor-input" aria-label="都市（メニューの外の検索欄）" className="min-w-0 flex-1 py-2 text-body outline-none" />
      </ComboboxPrimitive.InputGroup>
      <ComboboxContent data-testid="anchor-content">
        <CityItems />
      </ComboboxContent>
    </Combobox>
  )
}

function TriggerWithCallbackRef() {
  const [renders, setRenders] = useState(0)
  const [mounted, setMounted] = useState(true)
  const ref = useCallback((node: HTMLButtonElement | null) => {
    log.push(node ? "attach" : "null")
    return () => {
      log.push("cleanup")
    }
  }, [])
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <Button variant="outline" data-testid="ref-rerender" onClick={() => setRenders((n) => n + 1)}>
          描画し直す（{renders}）
        </Button>
        <Button variant="outline" data-testid="ref-unmount" onClick={() => setMounted(false)}>
          外す
        </Button>
      </div>
      {mounted && (
        <div className="w-80">
          <Combobox items={cities}>
            <ComboboxTrigger ref={ref} data-testid="ref-trigger" aria-label="都市（ref）">
              <ComboboxValue placeholder="選択してください" />
            </ComboboxTrigger>
            <ComboboxContent data-testid="ref-content">
              <ComboboxInput aria-label="都市を検索" />
              <CityItems />
            </ComboboxContent>
          </Combobox>
        </div>
      )}
    </div>
  )
}

function Harness() {
  useEffect(() => {
    harnessWindow.__anchorHarnessReady = true
  }, [])
  return (
    <main className="flex flex-col gap-10 p-4">
      <h1>Combobox anchor harness</h1>
      <InputOutsidePopup />
      <TriggerWithCallbackRef />
    </main>
  )
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Harness />
  </StrictMode>
)
