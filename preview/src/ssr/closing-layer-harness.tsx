import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { StrictMode, useState, type ReactElement } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { AlertDialog, AlertDialogContent, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Combobox, ComboboxContent, ComboboxItem, ComboboxList, ComboboxTrigger, ComboboxValue } from "@/components/ui/combobox"
import { CommandDialog, Command, CommandItem, CommandList } from "@/components/ui/command"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Toaster, ToastProvider, useToast } from "@/components/ui/toast"

// 閉じた面（Dialog、Menu、Toast など）の後ろの操作の検品だけに使う画面（preview/tests/closing-layer.spec.ts が ssr.html の client.tsx の代わりに開く）。
// 後ろは、ウィンドウの全体を占める 1 つのボタン。面の中の操作（data-inner）を押すと、すぐ（answer が null）か、__layer.close() で閉じる。
const calls: string[] = []
const params = new URLSearchParams(window.location.search)
const kind = params.get("kind")!
const waits = params.has("waits")
// 閉じると同時に、同じ配置の次の Dialog を開く
const chained = params.has("next")

function Layer({ open, set }: { open: boolean; set: (open: boolean) => void }): ReactElement {
  const { toast } = useToast()
  const inner = (
    <button type="button" data-inner="" className="h-12 w-40 border" onClick={() => (calls.push("inner"), waits || set(false))}>
      却下する
    </button>
  )
  const root = { open, onOpenChange: (next: boolean) => set(next) }
  // open の shadow root の中のボタン（Web Components）
  const shadow = (
    <div
      data-inner=""
      className="h-12 w-40 border"
      ref={(host) => {
        if (!host || host.shadowRoot) return
        const button = Object.assign(document.createElement("button"), { textContent: "却下する", onclick: () => (calls.push("inner"), set(false)) })
        button.style.cssText = "width: 100%; height: 100%"
        host.attachShadow({ mode: "open" }).append(button)
      }}
    />
  )
  const trigger = <button type="button" data-trigger="" className="fixed top-24 left-1/2 z-10 h-10 w-40 -translate-x-1/2 border bg-background" />
  const pick = () => void calls.push("inner")
  switch (kind) {
    case "dialog":
      return <Dialog {...root}><DialogContent><DialogTitle>題名</DialogTitle>{inner}</DialogContent></Dialog>
    case "dialog-shadow":
      return <Dialog {...root}><DialogContent><DialogTitle>題名</DialogTitle>{shadow}</DialogContent></Dialog>
    case "dialog-kept":
      return <Dialog {...root}><DialogPortal keepMounted><DialogOverlay /><DialogPrimitive.Popup className="fixed inset-20 z-50 bg-background"><DialogTitle>題名</DialogTitle>{inner}</DialogPrimitive.Popup></DialogPortal></Dialog>
    case "alert-dialog":
      return <AlertDialog {...root}><AlertDialogContent><AlertDialogTitle>題名</AlertDialogTitle>{inner}</AlertDialogContent></AlertDialog>
    case "sheet":
    case "sheet-view":
      return <Sheet mode={kind === "sheet" ? "edit" : "view"} {...root}><SheetContent><SheetTitle>題名</SheetTitle>{inner}</SheetContent></Sheet>
    case "drawer":
      return <Drawer {...root}><DrawerContent><DrawerTitle>題名</DrawerTitle>{inner}</DrawerContent></Drawer>
    case "popover":
      return <Popover {...root}><PopoverTrigger render={trigger}>開く</PopoverTrigger><PopoverContent>{inner}</PopoverContent></Popover>
    case "menu":
      return <DropdownMenu {...root}><DropdownMenuTrigger render={trigger}>開く</DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem data-inner="" closeOnClick={!waits} onClick={pick}>却下する</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
    case "select":
      return <div className="fixed top-24 left-1/2 z-10 w-60 -translate-x-1/2"><Select {...root} items={{ a: "選択肢 A" }} onValueChange={pick}><SelectTrigger data-trigger=""><SelectValue /></SelectTrigger><SelectContent><SelectItem value="a" data-inner="">選択肢 A</SelectItem></SelectContent></Select></div>
    case "combobox":
      return <div className="fixed top-24 left-1/2 z-10 w-60 -translate-x-1/2"><Combobox {...root} items={["選択肢 A"]} onValueChange={pick}><ComboboxTrigger data-trigger=""><ComboboxValue /></ComboboxTrigger><ComboboxContent><ComboboxList>{(item: string) => <ComboboxItem key={item} value={item} data-inner="">{item}</ComboboxItem>}</ComboboxList></ComboboxContent></Combobox></div>
    case "date-picker":
      return <div className="fixed top-24 left-1/2 z-10 w-60 -translate-x-1/2"><DatePicker aria-label="日付" onValueChange={pick} /></div>
    case "command":
      return <CommandDialog {...root}><Command items={[{ value: "a", label: "選択肢 A" }]}><CommandList>{(item: { value: string; label: string }) => <CommandItem key={item.value} value={item} data-inner="" onClick={() => (pick(), waits || set(false))}>{item.label}</CommandItem>}</CommandList></Command></CommandDialog>
    default:
      Object.assign(window, { __toast: () => toast({ title: "削除しました", action: { label: "元に戻す", onClick: pick } }) })
      return <></>
  }
}

function NextDialog({ open, close }: { open: boolean; close: () => void }): ReactElement {
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogTitle>題名</DialogTitle>
        <button type="button" data-next="" className="h-12 w-40 border" onClick={() => (calls.push("next"), close())}>
          却下する
        </button>
      </DialogContent>
    </Dialog>
  )
}

function Page() {
  const [next, setNext] = useState(false)
  const [open, setOpen] = useState(false)
  Object.assign(window, { __layer: { calls, set: (next: boolean) => flushSync(() => setOpen(next)) } })
  return (
    <ToastProvider>
      <button type="button" data-behind="" className="fixed inset-0" onPointerDown={() => calls.push("behind down")} onMouseDown={() => calls.push("behind mousedown")} onContextMenu={(event) => (event.preventDefault(), calls.push("behind menu"))} onClick={() => calls.push("behind")}>
        後ろ
      </button>
      <Layer open={open} set={(value) => (setOpen(value), chained && !value && setNext(true))} />
      <NextDialog open={next} close={() => setNext(false)} />
      <Toaster />
    </ToastProvider>
  )
}

createRoot(document.getElementById("root")!).render(<StrictMode><Page /></StrictMode>)
