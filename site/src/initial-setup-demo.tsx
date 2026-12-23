import { useEffect, useState } from "react"
import { InitialSetupPreview } from "../../preview/src/reference/pages/authentication/authentication-preview"
import type { Locale } from "./content"

// The address of the frame when it opens, before the preview writes its route there.
const firstAddress = window.location.href

/**
 * The Initial Setup preview of this site. The preview itself starts signed out, so it would show the sign-in screen first. Only the
 * demo account without an organization leads to the setup, so the demo signs in as that account when it opens and after a reset.
 * The preview has set window.__fdReference by then, because React runs a child's effects first, and it shows no screen until the
 * session is known. Reset mounts the demo again but keeps the route in the address, which is the sign-in after a sign-out, so the first
 * address is restored before the preview reads it.
 */
export function InitialSetupDemo({ locale }: { locale?: Locale }) {
  useState(() => { if (window.location.href !== firstAddress) window.history.replaceState(null, "", firstAddress) })
  useEffect(() => { window.__fdReference?.control.signInAs("usr_nakamura") }, [])
  return <InitialSetupPreview locale={locale} />
}
