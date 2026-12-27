import { useEffect, useSyncExternalStore } from "react"

/** The Gallery starts with the Mobile viewport on these screens. */
export const narrowGallery = "(max-width: 600px)"

const noopSubscribe = () => () => {}
/**
 * False while React takes over the first HTML, then true. The first HTML is the same file for every reader, so a value that depends
 * on the browser (saved theme, screen width, URL query) must render as in that file first; React then updates it before the next paint.
 */
export const useHydrated = () => useSyncExternalStore(noopSubscribe, () => true, () => false)

/** The same conditions as in GlassProvider: with them, it shows the standard surfaces. */
const solidQueries = ["(prefers-reduced-transparency: reduce)", "(prefers-contrast: more)", "(prefers-contrast: custom)", "(forced-colors: active)"]

/**
 * In the head of the first HTML: sets the values that depend on the browser as soon as their elements are read, before the browser paints
 * them, so that they do not change visibly when React starts. Each entry is a selector and its change. The selector is of an element
 * after the changed one, which is then complete. A script beside the element would not do: it waits for the CSS, and the browser then
 * paints the part of the page above it first. The first HTML has the glass surfaces; where GlassProvider shows the standard ones, the
 * script removes the attribute from each element, and the surface selector of the Gallery shows the standard surface.
 */
export const setBrowserValues = `{const values=[
[".search-trigger+*",()=>{if(/mac|iphone|ipad/i.test(navigator.userAgentData?.platform??navigator.platform))document.querySelector(".search-trigger kbd").textContent="⌘K"}],
[".mobile-menu-button",()=>{if(document.documentElement.classList.contains("dark"))document.querySelector(".header-actions [aria-pressed]").setAttribute("aria-pressed","true")}],
[".gallery-viewport-size",()=>{if(matchMedia("${narrowGallery}").matches)document.querySelectorAll(".gallery-segment button").forEach((button,index)=>button.setAttribute("aria-pressed",String(index===2)))}],
[".gallery-toolbar-actions",()=>{if(document.documentElement.classList.contains("dark"))document.querySelector(".gallery-toolbar-selects [data-slot=select-value]").textContent="Dark";
if(solid){const surface=[...document.querySelectorAll(".gallery-toolbar-selects [data-slot=select-trigger]")].at(-1);surface.dataset.disabled="";surface.querySelector("[data-slot=select-value]").textContent=document.documentElement.lang==="en"?"Standard":"標準"}}],
[".tb-preview-status",()=>{if(innerWidth<600)document.getElementById("tb-preview-width").value="auto"}]];
const solid=!(CSS.supports("backdrop-filter","blur(1px)")||CSS.supports("-webkit-backdrop-filter","blur(1px)"))||${JSON.stringify(solidQueries)}.some((query)=>matchMedia(query).matches);
const observer=new MutationObserver(()=>{if(solid)for(const element of document.querySelectorAll("[data-surface]"))element.removeAttribute("data-surface");
for(const value of [...values])if(document.querySelector(value[0])){values.splice(values.indexOf(value),1);value[1]()}});
observer.observe(document,{childList:true,subtree:true});
document.addEventListener("readystatechange",()=>observer.disconnect(),{once:true})}`.replaceAll("\n", "")

type EarlyAction = { element: HTMLElement; value?: string; checked?: boolean }
declare global { interface Window { flowEarlyActions?: Map<HTMLElement, EarlyAction> } }

/** In the head of the first HTML: records the controls that the reader uses before React handles their events. */
export const recordEarlyActions = `{const actions=window.flowEarlyActions=new Map(),add=(event,selector,value)=>{const element=event.target.closest?.("#root "+selector);if(element&&window.flowEarlyActions)actions.set(element,{element,...(!value?{}:element.type==="checkbox"?{checked:element.checked}:{value:element.value})})};addEventListener("click",event=>add(event,"button"),true);addEventListener("input",event=>{add(event,"input",true);add(event,"select",true)},true)}`

/** Applies the recorded actions once React handles events. */
export function useEarlyActions(hydrated: boolean) {
  useEffect(() => {
    if (!hydrated) return
    // After the effect: a change handled during an effect resets a controlled field before its state update reads the new value.
    queueMicrotask(() => {
      const actions = window.flowEarlyActions
      window.flowEarlyActions = undefined
      for (const { element, value, checked } of actions?.values() ?? []) {
        if (!element.isConnected) continue
        if (checked !== undefined) (element as HTMLInputElement).checked = !checked
        if (value === undefined) { element.click(); continue }
        // React reports a change only when the value differs from the last one it knows, so the value is set back first.
        const field = element as HTMLInputElement | HTMLSelectElement
        const prototype = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
        if (field instanceof HTMLInputElement) field.value = ""
        Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, value)
        field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }))
      }
    })
  }, [hydrated])
}
