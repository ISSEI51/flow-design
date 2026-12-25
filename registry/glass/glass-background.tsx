import * as React from "react"

import "./glass.css"
import { cn } from "@/lib/utils"

// Flow Design Glass Background
// ガラスの面の背後に置く、静かな背景（任意）。灰色の薄い面を 6 枚重ねて描く。中心は、行の終わりの側（左から右の画面では右）の下。GlassProvider がなくても使える。
// position: relative と isolation: isolate を持つ要素の、最初の子として置く。支援技術には伝えない。
// 下端を薄くするなどの調整は、使う側が行う。色は glass.css の --glass-background と --glass-background-plane で定義する。
// 定義は docs/web/glass.md を参照。

// 外側から順に、面の縁での灰色の濃さ
const PLANES = [0.2, 0.28, 0.38, 0.46, 0.52, 0.56]
const CENTER = { cx: 1560, cy: 1020 }
const RADIUS = 1480
const STEP = 235
// 縁から内側へ、灰色が消えるまでの長さ
const FADE = 300

function GlassBackground({
  side = "end",
}: {
  /** 面の中心を置く側。始めの側に Sidebar がある画面では start にすると、面の縁が Sidebar の背後を通る */
  side?: "start" | "end"
}) {
  // 1 つの画面に複数置いても、gradient の id が重ならないようにする
  const id = React.useId()
  const planes = PLANES.map((opacity, i) => ({ opacity, r: RADIUS - i * STEP, gradient: `${id}-plane-${i}` }))
  return (
    <svg
      data-slot="glass-background"
      aria-hidden="true"
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
      className={cn("pointer-events-none absolute inset-0 -z-10 size-full", side === "start" ? "ltr:-scale-x-100" : "rtl:-scale-x-100")}
    >
      <defs>
        {planes.map(({ opacity, r, gradient }) => (
          <radialGradient key={gradient} id={gradient} gradientUnits="userSpaceOnUse" {...CENTER} r={r}>
            <stop offset={Math.max(0, 1 - FADE / r)} stopColor="var(--glass-background-plane)" stopOpacity={0} />
            <stop offset={1} stopColor="var(--glass-background-plane)" stopOpacity={opacity} />
          </radialGradient>
        ))}
      </defs>
      <rect width="1440" height="900" fill="var(--glass-background)" />
      {planes.map(({ r, gradient }) => (
        <React.Fragment key={gradient}>
          <circle {...CENTER} r={r} fill="var(--glass-background)" />
          <circle {...CENTER} r={r} fill={`url(#${gradient})`} />
        </React.Fragment>
      ))}
    </svg>
  )
}

export { GlassBackground }
