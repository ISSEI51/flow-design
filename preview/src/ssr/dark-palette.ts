/** 暗い色のテーマは Registry の配布物に含まれない。サイトの Gallery が使う値（site/src/preview-theme.css）で確かめる */
const dark = { background: "#151515", foreground: "#f5f5f5", card: "#202020", "card-foreground": "#f5f5f5", popover: "#242424", "popover-foreground": "#f5f5f5", primary: "#ededed", "primary-foreground": "#202020", secondary: "#2b2b2b", "secondary-foreground": "#f5f5f5", muted: "#272727", "muted-foreground": "#b4b4b4", accent: "#303030", "accent-foreground": "#f5f5f5", border: "#3a3a3a", "border-strong": "#888888", ring: "#f5f5f5", destructive: "#ff8585", "destructive-foreground": "#151515", success: "#65d992", warning: "#ffca75", info: "#86b6ff", sidebar: "#272727", "sidebar-accent": "#303030", "sidebar-border": "#888888" }

export function setDark(on: boolean) {
  const { style, classList } = document.documentElement
  for (const [name, value] of Object.entries(dark)) if (on) style.setProperty(`--${name}`, value); else style.removeProperty(`--${name}`)
  classList.toggle("dark", on)
  style.colorScheme = on ? "dark" : ""
}
