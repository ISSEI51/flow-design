import { useEffect } from "react"
import { InitialSetupPreview } from "../../preview/src/reference/pages/authentication/authentication-preview"
import type { Locale } from "./content"

/**
 * The Initial Setup preview of this site. The preview itself starts signed out, so it would show the sign-in screen first. Only the
 * demo account without an organization leads to the setup, so the demo signs in as that account when it opens and after a reset.
 * The preview has set window.__fdReference by then, because React runs a child's effects first, and it shows no screen until the
 * session is known.
 */
export function InitialSetupDemo({ locale }: { locale?: Locale }) {
  useEffect(() => { window.__fdReference?.control.signInAs("usr_nakamura") }, [])
  return <InitialSetupPreview locale={locale} />
}
