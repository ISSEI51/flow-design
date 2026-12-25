// Code for an inline script of a page without a language (index.html and 404.html). It sets `language`: the saved language, otherwise
// the first language of the browser that the site has, otherwise English. preferredLocale in site/src/preferences.ts has the same rule.
export const preferredLanguage = "let saved;try{saved=localStorage.getItem('flow-design-language')}catch{}const language=[saved,...(navigator.languages||[]).map(x=>x.split('-')[0].toLowerCase())].find(x=>x==='ja'||x==='en')||'en';"
