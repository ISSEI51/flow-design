// Standalone Preview keeps its local demo images. Public site frame bundles
// use AvatarFallback and omit these images and their paths.
declare const __FD_PUBLIC_SITE_PREVIEW__: boolean
const publicSitePreview = typeof __FD_PUBLIC_SITE_PREVIEW__ !== "undefined" && __FD_PUBLIC_SITE_PREVIEW__

export const landscapeAvatarSource = publicSitePreview ? undefined : "/avatars/landscape.png"
export const portraitAvatarSource = publicSitePreview ? undefined : "/avatars/portrait.png"
