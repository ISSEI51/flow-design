import { expect, test } from "@playwright/test"
import { createElement } from "react"
import { renderToString } from "react-dom/server"

import { GettingStartedChecklist } from "@/patterns/getting-started"
import { deriveChecklist, type ChecklistVisibility, type OnboardingTaskDefinition } from "@/patterns/onboarding"

// Getting Started Checklist（registry/patterns/getting-started.tsx）の disabled（表示の状態の保存中、結果が不明の間）の検品。ブラウザを使わない。
// - 既定（disabled を渡さない）では、以前と同じ描画になる（後方互換）。
// - disabled の間は、表示の状態の変更（折りたたみ、非表示、閉じる）だけを、フォーカスできるまま無効にし、理由を説明として関連付ける。
//   作業の画面への移動は止めない。
// 期待値は資料（docs/web/patterns/onboarding.md の「Getting Started Checklist」）の規則から決める。

type Id = "a" | "b" | "c"
const tasks: OnboardingTaskDefinition<Id, string>[] = [
  { id: "a", title: "作業 A", scope: "workspace" },
  { id: "b", title: "作業 B", scope: "workspace" },
  { id: "c", title: "作業 C", scope: "workspace" },
]
const checklistOf = (visibility: ChecklistVisibility, done: Id[] = ["a"]) =>
  deriveChecklist<Id, string>({ tasks, permissions: [], audience: "creator", results: { account: [], workspace: done }, visibility })

const render = (props: { visibility?: ChecklistVisibility; done?: Id[]; disabled?: boolean; disabledReason?: string; locale?: "ja" | "en" }) =>
  renderToString(
    createElement(GettingStartedChecklist<Id>, {
      checklist: checklistOf(props.visibility ?? "expanded", props.done),
      onVisibilityChange: () => undefined,
      onOpenTask: () => undefined,
      actionLabel: (item) => `${item.title}の画面へ`,
      disabled: props.disabled,
      disabledReason: props.disabledReason,
      locale: props.locale,
    })
  )

/** ボタンの開始タグ（ボタンの文で探す） */
const buttonTag = (html: string, label: string) => {
  const end = html.indexOf(`>${label}<`)
  expect(end, label).toBeGreaterThan(-1)
  const start = html.lastIndexOf("<button", end)
  return html.slice(start, html.indexOf(">", start) + 1)
}

test.describe("Getting Started Checklist: disabled while the visibility is being saved", () => {
  test("English labels retain progress and the existing visibility controls", () => {
    const html = render({ locale: "en" })
    expect(html).toContain("Getting started")
    expect(html).toContain("1 of 3 complete")
    expect(html).toContain("Collapse")
    expect(html).toContain("Hide")
    expect(html).not.toContain("件中")
  })
  test("by default (no disabled), nothing is disabled and the output equals disabled={false}", () => {
    const html = render({})
    expect(html).not.toContain("aria-disabled")
    expect(html).not.toContain('data-slot="getting-started-disabled-reason"')
    expect(html).toBe(render({ disabled: false, disabledReason: "表示の状態を保存しています。" }))
    expect(render({ done: ["a", "b", "c"] })).toBe(render({ done: ["a", "b", "c"], disabled: false }))
  })

  test("disabled stops only the visibility controls, keeps them focusable and describes the reason", () => {
    const html = render({ disabled: true, disabledReason: "表示の状態を保存しています。" })
    for (const label of ["折りたたむ", "非表示にする"]) {
      const tag = buttonTag(html, label)
      // フォーカスできるまま無効（Base UI の focusableWhenDisabled は、disabled 属性ではなく aria-disabled を付ける）
      expect(tag, label).toContain('aria-disabled="true"')
      expect(tag, label).not.toMatch(/\sdisabled(=""|\s|>)/)
      expect(tag, label).toMatch(/aria-describedby="[^"]+-disabled-reason"/)
    }
    expect(html).toContain('data-slot="getting-started-disabled-reason"')
    expect(html).toContain("表示の状態を保存しています。")
    // 作業の画面への移動は止めない
    expect(buttonTag(html, "作業 Bの画面へ")).not.toContain("aria-disabled")
  })

  test("the completed presentation's close button is also disabled; without a reason no description is attached", () => {
    const completed = render({ done: ["a", "b", "c"], disabled: true })
    const close = buttonTag(completed, "閉じる")
    expect(close).toContain('aria-disabled="true"')
    expect(close).not.toContain("aria-describedby")
    expect(completed).not.toContain('data-slot="getting-started-disabled-reason"')
    const collapsed = render({ visibility: "collapsed", disabled: true, disabledReason: "保存できたかを確認するまで、表示を変えられません。" })
    expect(buttonTag(collapsed, "作業を表示")).toContain('aria-disabled="true"')
  })
})
