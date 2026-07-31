// Helpers de cor — mapeia identificador CMYK ('c'/'m'/'y'/'k') pra variável CSS
// usada nos cards, badges e indicadores visuais ao longo da SPA.

export const inkColor = (ink) => ({
  c: 'var(--c)',
  m: 'var(--m)',
  y: 'var(--y)',
  k: 'var(--k)',
}[ink] || 'var(--ink)')
