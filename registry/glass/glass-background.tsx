import "./glass.css"

// Flow Design Glass Background
// ガラスの面の背後に置く、静かな背景（任意）。左下と右上を中心にした、淡い色の輪を描く。GlassProvider がなくても使える。
// position: relative と isolation: isolate を持つ要素の、最初の子として置く。支援技術には伝えない。
// 色は glass.css の --glass-background-* で定義する。定義は docs/web/glass.md を参照。

// 色の番号、最初の半径、輪の数
const BANDS: readonly (readonly [1 | 2 | 3, number, number])[] = [[1, 210, 5], [2, 500, 4], [3, 780, 4], [1, 1070, 5]]
const WIDTH = 44

function GlassBackground() {
  return (
    <svg
      data-slot="glass-background"
      aria-hidden="true"
      viewBox="0 0 1200 820"
      preserveAspectRatio="xMidYMid slice"
      className="pointer-events-none absolute inset-0 -z-10 size-full"
    >
      <rect width="1200" height="820" fill="var(--glass-background)" />
      {BANDS.flatMap(([color, from, count]) =>
        Array.from({ length: count }, (_, i) => (
          <circle
            key={`${from}-${i}`}
            cx="40"
            cy="960"
            r={from + i * WIDTH}
            fill="none"
            stroke={`var(--glass-background-${color})`}
            strokeWidth={WIDTH + 1}
            strokeOpacity={0.3 + (i * 0.7) / (count - 1)}
          />
        ))
      )}
      {[0, 1, 2, 3].map((i) => (
        <circle
          key={i}
          cx="1190"
          cy="-20"
          r={60 + i * WIDTH}
          fill="none"
          stroke="var(--glass-background-2)"
          strokeWidth={WIDTH + 1}
          strokeOpacity={0.9 - i * 0.22}
        />
      ))}
    </svg>
  )
}

export { GlassBackground }
