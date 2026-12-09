// Contrato visual compartilhado com src/styles/tokens.css.
// Alteracoes de cores institucionais devem ser replicadas nos dois ambientes.
export const theme = Object.freeze({
  colors: {
    brand: "#303894",
    brandDeep: "#252C78",
    brandDark: "#14294C",
    accent: "#FACC15",
    background: "#F5F6FB",
    surface: "#FFFFFF",
    surfaceAlt: "#F8FAFC",
    text: "#202020",
    muted: "#586174",
    border: "#DDE3ED",
    success: "#15803D",
    successBg: "#DCFCE7",
    warning: "#854D0E",
    warningBg: "#FEF3C7",
    danger: "#B91C1C",
    dangerBg: "#FEE2E2",
  },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radius: { sm: 6, md: 10, lg: 16, pill: 999 },
});
