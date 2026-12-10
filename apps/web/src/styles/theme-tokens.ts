export const themeTokens = {
  colorBrand: '#23483d',
  colorBrandHover: '#193e32',
  colorText: '#242a27',
  colorTextMuted: '#66716b',
  colorBackground: '#f7f7f2',
  colorSurface: '#ffffff',
  colorSurfaceMuted: '#eeefe9',
  colorBorder: '#dedfd8',
  colorAccent: '#815d3b',
  colorSuccess: '#286044',
  colorError: '#a33b34',
  borderRadius: 6,
  controlHeight: 44,
  fontSans: '"Segoe UI", Arial, Helvetica, sans-serif',
  fontSerif: 'Georgia, "Times New Roman", serif',
} as const;

export const staffSidebarTokens = {
  background: '#193e32',
  markBackground: '#815d3b',
  roleColor: '#ffc24a',
  roleBackground: 'rgba(255,189,63,.15)',
  text: '#d4e5e7',
  sectionText: '#b2d2d2',
  selectedBackground: '#e9e3d9',
  selectedText: '#23483d',
} as const;

export function applyThemeCssVariables() {
  const root = document.documentElement;

  root.style.setProperty('--color-brand', themeTokens.colorBrand);
  root.style.setProperty('--color-brand-hover', themeTokens.colorBrandHover);
  root.style.setProperty('--color-text', themeTokens.colorText);
  root.style.setProperty('--color-text-muted', themeTokens.colorTextMuted);
  root.style.setProperty('--color-background', themeTokens.colorBackground);
  root.style.setProperty('--color-surface', themeTokens.colorSurface);
  root.style.setProperty('--color-surface-muted', themeTokens.colorSurfaceMuted);
  root.style.setProperty('--color-border', themeTokens.colorBorder);
  root.style.setProperty('--color-accent', themeTokens.colorAccent);
  root.style.setProperty('--color-success', themeTokens.colorSuccess);
  root.style.setProperty('--color-error', themeTokens.colorError);
  root.style.setProperty('--radius-control', `${themeTokens.borderRadius}px`);
  root.style.setProperty('--control-height', `${themeTokens.controlHeight}px`);
  root.style.setProperty('--font-sans', themeTokens.fontSans);
  root.style.setProperty('--font-serif', themeTokens.fontSerif);

  root.style.setProperty('--staff-sidebar-background', staffSidebarTokens.background);
  root.style.setProperty('--staff-sidebar-mark-background', staffSidebarTokens.markBackground);
  root.style.setProperty('--staff-sidebar-role-color', staffSidebarTokens.roleColor);
  root.style.setProperty('--staff-sidebar-role-background', staffSidebarTokens.roleBackground);
  root.style.setProperty('--staff-sidebar-text', staffSidebarTokens.text);
  root.style.setProperty('--staff-sidebar-section-text', staffSidebarTokens.sectionText);
  root.style.setProperty('--staff-sidebar-selected-background', staffSidebarTokens.selectedBackground);
  root.style.setProperty('--staff-sidebar-selected-text', staffSidebarTokens.selectedText);

  // Backward-compatible aliases for legacy workspace styles.
  root.style.setProperty('--green', themeTokens.colorBrand);
  root.style.setProperty('--muted', themeTokens.colorTextMuted);
  root.style.setProperty('--cream', themeTokens.colorBackground);
}
