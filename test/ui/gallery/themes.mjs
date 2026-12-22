/** The colour variables the editor gives a webview, for its default themes. */
const fonts = {
  '--vscode-font-family': '"Liberation Sans", sans-serif',
  '--vscode-font-size': '13px',
  '--vscode-editor-font-family': 'ui-monospace, monospace',
};

export const THEMES = {
  light: {
    bodyClass: 'vscode-light',
    vars: {
      ...fonts,
      '--vscode-sideBar-background': '#f8f8f8',
      '--vscode-editor-background': '#ffffff',
      '--vscode-foreground': '#3b3b3b',
      '--vscode-descriptionForeground': '#6c6c6c',
      '--vscode-input-background': '#ffffff',
      '--vscode-input-foreground': '#3b3b3b',
      '--vscode-input-border': '#cecece',
      '--vscode-errorForeground': '#f85149',
      '--vscode-list-hoverBackground': '#f2f2f2',
      '--vscode-textCodeBlock-background': '#f2f2f2',
      '--vscode-menu-background': '#ffffff',
    },
  },
  dark: {
    bodyClass: 'vscode-dark',
    vars: {
      ...fonts,
      '--vscode-sideBar-background': '#181818',
      '--vscode-editor-background': '#1f1f1f',
      '--vscode-foreground': '#cccccc',
      '--vscode-descriptionForeground': '#9d9d9d',
      '--vscode-input-background': '#313131',
      '--vscode-input-foreground': '#cccccc',
      '--vscode-input-border': '#3c3c3c',
      '--vscode-errorForeground': '#f85149',
      '--vscode-list-hoverBackground': '#2a2d2e',
      '--vscode-textCodeBlock-background': '#2b2b2b',
      '--vscode-menu-background': '#1f1f1f',
    },
  },
  contrast: {
    bodyClass: 'vscode-high-contrast',
    vars: {
      ...fonts,
      '--vscode-sideBar-background': '#000000',
      '--vscode-editor-background': '#000000',
      '--vscode-foreground': '#ffffff',
      '--vscode-descriptionForeground': '#ffffff',
      '--vscode-input-background': '#000000',
      '--vscode-input-foreground': '#ffffff',
      '--vscode-contrastBorder': '#6fc3df',
      '--vscode-contrastActiveBorder': '#f38518',
      '--vscode-errorForeground': '#f85149',
      '--vscode-button-background': '#000000',
      '--vscode-button-foreground': '#ffffff',
    },
  },
};
