import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"

import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Command, CommandDialog, CommandInput } from "@/components/ui/command"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Sidebar, SidebarContent, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { GlassProvider } from "@/glass/glass"
import { GlassBackground } from "@/glass/glass-background"
import { ConfirmActionDialog } from "@/patterns/confirm-action"
import { DiscardChangesAlert, UnsavedChangesProvider, useNavigationGuard, useUnsavedChanges } from "@/patterns/unsaved-changes"

import { GlassParts } from "./glass-parts"

// 画面を暗くする Overlay の上に表示する部品を、1 つずつ開く検品用の画面（preview/tests/glass.spec.ts の「above an overlay」）。
// ?part=background は、GlassBackground を 2 つ並べる（「grey planes」）。画面には置かない。?part= で部品を選ぶ。preview/ssr.html の client のスクリプトを、このファイルに置き換えて開く。

const none = () => {}

function UnsavedChanges() {
  useUnsavedChanges({ dirty: true })
  const guard = useNavigationGuard()
  return <Button data-testid="open" onClick={() => guard?.confirmNavigation(none)}>移動</Button>
}

/** 名前は、部品が面に付ける data-slot */
const parts: Record<string, () => React.ReactNode> = {
  "dialog-content": () => <Dialog open><DialogContent className="min-h-60"><DialogTitle>確認</DialogTitle></DialogContent></Dialog>,
  "command-dialog": () => <CommandDialog open><Command items={[]}><CommandInput /></Command></CommandDialog>,
  "alert-dialog-content": () => <AlertDialog open><AlertDialogContent className="min-h-60"><AlertDialogTitle>確認</AlertDialogTitle></AlertDialogContent></AlertDialog>,
  "confirm-action-dialog": () => <ConfirmActionDialog open onOpenChange={none} title="顧客を削除しますか" confirmLabel="削除する" onConfirm={none} />,
  "unsaved-changes-dialog": () => <UnsavedChangesProvider><UnsavedChanges /></UnsavedChangesProvider>,
  "discard-changes-alert": () => <DiscardChangesAlert open onOpenChange={none} onDiscard={none} />,
  "sheet-content": () => <Sheet open><SheetContent><SheetTitle>詳細</SheetTitle></SheetContent></Sheet>,
  "drawer-popup": () => <Drawer open><DrawerContent className="min-h-60"><DrawerTitle>条件</DrawerTitle></DrawerContent></Drawer>,
  "date-picker-drawer": () => <DatePicker aria-label="日付" />,
  sidebar: () => <SidebarProvider><Sidebar><SidebarContent /></Sidebar><SidebarTrigger data-testid="open" /></SidebarProvider>,
  nested: () => (
    <Sheet open>
      <SheetContent>
        <SheetTitle>詳細</SheetTitle>
        <AlertDialog open>
          <AlertDialogContent className="min-h-60" data-testid="nested"><AlertDialogTitle>確認</AlertDialogTitle><AlertDialogFooter><AlertDialogCancel>戻る</AlertDialogCancel></AlertDialogFooter></AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  ),
  background: () => (["end", "start"] as const).map((side) => <div key={side} data-testid={side} className="relative isolate h-[50dvh]"><GlassBackground side={side} /></div>),
  "sheet-not-modal": () => <Sheet open modal={false}><SheetContent><SheetTitle>詳細</SheetTitle></SheetContent></Sheet>,
}

/** glass.md の表の部品。GlassProvider を自分で持つ */
const table = new URLSearchParams(window.location.search).get("part") === "table"

function Harness() {
  const [part] = useState(() => parts[new URLSearchParams(window.location.search).get("part") ?? ""])
  return <GlassProvider>{part()}</GlassProvider>
}

createRoot(document.getElementById("root")!).render(<StrictMode>{table ? <GlassParts /> : <Harness />}</StrictMode>)
document.documentElement.dataset.ready = ""
