import { useSurface } from "@/lib/surface"
import { cn } from "@/lib/utils"

import { previewBackground } from "../../../preview-surface"

// 業務アプリの例の App Shell を、ガラスの面で表示するときの構成（プレビュー専用）。
// Reference Application（app-shell.tsx）、Settings の個別のプレビュー（settings-connect.tsx）、認証の個別のプレビューの
// ログインの後の画面（authentication-preview.tsx）が、同じ構成を使う。

/**
 * glass：浮かぶ Sidebar（variant="floating"）と、パネルの下まで広げる main（AppShell の overlay）にする。
 * background：背後に GlassBackground を置く。枠の面を透明にし、ページを角丸の不透明の面に置く。
 *   個別のプレビューの枠が、画面の代わりに示す知らせ（接続していない移動先など。reference-preview.tsx の Notice）も、同じ面に置く。
 *   利用開始の準備（GettingStartedPanel）の Checklist、保存の知らせ、読み込みの失敗も、背後が透けない面にする
 *   （背景の図形の上では、補助の文字のコントラストが 4.5:1 に届かない）。枠がページの上に示す知らせ（別の利用者がログインした、など。
 *   reference-preview.tsx の reference-frame-status）も同じ。面は影で文字の外側へ広げ、文字とページの位置を変えない。
 * 標準の面では、どちらも false、className はどちらも undefined（標準の面の HTML を変えない）
 */
export function useGlassShell() {
  const glass = useSurface("sidebar") === "glass"
  const background = glass && previewBackground()
  return {
    glass,
    background,
    shellClassName:
      cn(
        glass && "isolate",
        background && "[&_[data-slot=page-layout]]:rounded-3xl [&_[data-slot=page-layout]]:bg-background",
        background && "[&_div:has(>[data-testid=reference-frame-status]+section)]:rounded-3xl [&_div:has(>[data-testid=reference-frame-status]+section)]:bg-background",
        background && "[&_[data-testid=getting-started]>*]:bg-background [&_[data-testid=getting-started-error]>*]:bg-background",
        background && "[&_[data-testid=reference-frame-status]:not(.sr-only)]:rounded-sm [&_[data-testid=reference-frame-status]:not(.sr-only)]:bg-background [&_[data-testid=reference-frame-status]:not(.sr-only)]:shadow-[0_0_0_0.5rem_var(--background)]"
      ) || undefined,
    bodyClassName: background ? "bg-transparent" : undefined,
  }
}
