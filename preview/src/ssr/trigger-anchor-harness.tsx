import { StrictMode, useCallback, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox"
import { Select as SelectPrimitive } from "@base-ui/react/select"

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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

// Combobox と Select のメニューの基準（anchor）と、トリガーの ref の検品用の画面（preview/tests/advanced.spec.ts の
// 「Combobox anchor and trigger ref」と「Select trigger ref」）。画面には置かない。preview/ssr.html の client のスクリプトを、
// このファイルに置き換えて開く。StrictMode で描画する。
// - ComboboxTrigger を使わず、検索欄（Base UI の Combobox.Input）を InputGroup に入れてメニューの外に置く構成。
//   InputGroup の左に 48px の余白があり、Input は InputGroup より狭い。メニューは Base UI の既定の基準（InputGroup）に揃う
// - SelectTrigger を使わず、Base UI の Select.Trigger を直接使う構成。メニューは Base UI の既定の基準（Select.Trigger）に揃う
// - ComboboxTrigger と SelectTrigger に、後始末の関数を返す ref（React 19）を渡す構成。呼ばれた順を
//   window.__anchorHarness.logs の combobox と select に記録する。「描画し直す」で親を描画し直し、「外す」でメニューの部品を外す。
//   トリガーを囲む要素（ref-<種類>-frame）は、検品が transform の動きを付けるために使う

const cities = ["札幌", "仙台", "東京", "横浜", "名古屋", "大阪", "福岡"]

type RefKind = "combobox" | "select"
type HarnessWindow = Window & { __anchorHarness?: { logs: Record<RefKind, string[]> }; __anchorHarnessReady?: boolean }
const harnessWindow = window as HarnessWindow
const logs: Record<RefKind, string[]> = { combobox: [], select: [] }
harnessWindow.__anchorHarness = { logs }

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

function SelectWithPrimitiveTrigger() {
  return (
    <Select items={cities.map((city) => ({ value: city, label: city }))}>
      <SelectPrimitive.Trigger
        data-testid="primitive-select-trigger"
        aria-label="都市（Base UI の Select.Trigger）"
        className="flex w-72 items-center justify-between rounded-md border border-input bg-background px-4 py-2 text-body"
      >
        <SelectValue placeholder="選択してください" />
      </SelectPrimitive.Trigger>
      <SelectContent data-testid="primitive-select-content">
        {cities.map((city) => (
          <SelectItem key={city} value={city}>
            {city}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function TriggerWithCallbackRef({ kind }: { kind: RefKind }) {
  const [renders, setRenders] = useState(0)
  const [mounted, setMounted] = useState(true)
  const ref = useCallback(
    (node: HTMLButtonElement | null) => {
      logs[kind].push(node ? "attach" : "null")
      return () => {
        logs[kind].push("cleanup")
      }
    },
    [kind]
  )
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <Button variant="outline" data-testid={`ref-${kind}-rerender`} onClick={() => setRenders((n) => n + 1)}>
          描画し直す（{renders}）
        </Button>
        <Button variant="outline" data-testid={`ref-${kind}-unmount`} onClick={() => setMounted(false)}>
          外す
        </Button>
      </div>
      {mounted && (
        <div className="w-80" data-testid={`ref-${kind}-frame`}>
          {kind === "combobox" ? (
            <Combobox items={cities}>
              <ComboboxTrigger ref={ref} data-testid="ref-combobox-trigger" aria-label="都市（Combobox の ref）">
                <ComboboxValue placeholder="選択してください" />
              </ComboboxTrigger>
              <ComboboxContent data-testid="ref-combobox-content">
                <ComboboxInput aria-label="都市を検索" />
                <CityItems />
              </ComboboxContent>
            </Combobox>
          ) : (
            <Select items={cities.map((city) => ({ value: city, label: city }))}>
              <SelectTrigger ref={ref} data-testid="ref-select-trigger" aria-label="都市（Select の ref）">
                <SelectValue placeholder="選択してください" />
              </SelectTrigger>
              <SelectContent data-testid="ref-select-content">
                {cities.map((city) => (
                  <SelectItem key={city} value={city}>
                    {city}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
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
      <h1>Trigger anchor harness</h1>
      <InputOutsidePopup />
      <SelectWithPrimitiveTrigger />
      <TriggerWithCallbackRef kind="combobox" />
      <TriggerWithCallbackRef kind="select" />
    </main>
  )
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Harness />
  </StrictMode>
)
