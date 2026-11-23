import type { ThemeDefinition } from "../schemas/settings.js";

export const BUILTIN_THEMES: ThemeDefinition[] = [
  {
    id: "autumn",
    name: "Autumn",
    mode: "dark",
    isBuiltin: true,
    variables: {
      primaryColor: "#d4741a",
      primaryHover: "#b86214",
      primaryText: "#1a1815",
      background: "#1a1815",
      surface: "#221f1a",
      surfaceHover: "#332e27",
      surfaceLight: "#2a2620",
      surfaceLightHover: "#3d372e",
      text: "#ece6d8",
      textSecondary: "#b8a898",
      textTertiary: "#8c7d6e",
      tagText: "#1a1815",
      border: "#5a4f3f",
      green: "#879a39",
      orange: "#d4741a",
      red: "#cc523e",
      blue: "#5da0a4",
    },
  },
  /*
   * Catppuccin Mocha color scheme by Catppuccin (MIT License)
   * https://github.com/catppuccin/palette/blob/main/LICENSE
   */
  {
    id: "ctp-mocha",
    name: "Catppuccin Mocha",
    mode: "dark",
    isBuiltin: true,
    variables: {
      primaryColor: "#fab387",
      primaryHover: "#e59c70",
      primaryText: "#11111b",
      background: "#11111b",
      surface: "#1e1e2e",
      surfaceHover: "#45475a",
      surfaceLight: "#313244",
      surfaceLightHover: "#585b70",
      text: "#cdd6f4",
      textSecondary: "#a6adc8",
      textTertiary: "#6c7086",
      tagText: "#11111b",
      border: "#313244",
      green: "#a6e3a1",
      orange: "#fab387",
      red: "#f38ba8",
      blue: "#89b4fa",
    },
  },
  /*
   * Catppuccin Latte color scheme by Catppuccin (MIT License)
   * https://github.com/catppuccin/palette/blob/main/LICENSE
   */
  {
    id: "ctp-latte",
    name: "Catppuccin Latte",
    mode: "light",
    isBuiltin: true,
    variables: {
      primaryColor: "#fe640b",
      primaryHover: "#d8560a",
      primaryText: "#eff1f5",
      background: "#dce0e8",
      surface: "#eff1f5",
      surfaceHover: "#acb0be",
      surfaceLight: "#ccd0da",
      surfaceLightHover: "#bcc0cc",
      text: "#4c4f69",
      textSecondary: "#5c5f77",
      textTertiary: "#8c8fa1",
      tagText: "#eff1f5",
      border: "#ccd0da",
      green: "#40a02b",
      orange: "#fe640b",
      red: "#d20f39",
      blue: "#1e66f5",
    },
  },
  /*
   * Dracula color scheme by Dracula Theme (MIT License)
   * https://github.com/dracula/dracula-theme/blob/main/LICENSE
   */
  {
    id: "dracula",
    name: "Dracula",
    mode: "dark",
    isBuiltin: true,
    variables: {
      primaryColor: "#bd93f9",
      primaryHover: "#a474f0",
      primaryText: "#282a36",
      background: "#282a36",
      surface: "#333645",
      surfaceHover: "#44475a",
      surfaceLight: "#3e4154",
      surfaceLightHover: "#50546b",
      text: "#f8f8f2",
      textSecondary: "#9aa5ce",
      textTertiary: "#6272a4",
      tagText: "#282a36",
      border: "#6272a4",
      green: "#50fa7b",
      orange: "#ffb86c",
      red: "#ff5555",
      blue: "#8be9fd",
    },
  },
  /*
   * Everforest Dark Hard color scheme by sainnhe (MIT License)
   * https://github.com/sainnhe/everforest/blob/master/LICENSE
   */
  {
    id: "everforest-dark-hard",
    name: "Everforest Dark",
    mode: "dark",
    isBuiltin: true,
    variables: {
      primaryColor: "#a7c080",
      primaryHover: "#8ea867",
      primaryText: "#1e2326",
      background: "#1e2326",
      surface: "#272e33",
      surfaceHover: "#414b50",
      surfaceLight: "#2e383c",
      surfaceLightHover: "#414b50",
      text: "#d3c6aa",
      textSecondary: "#9da9a0",
      textTertiary: "#859289",
      tagText: "#1e2326",
      border: "#374145",
      green: "#a7c080",
      orange: "#e69875",
      red: "#e67e80",
      blue: "#7fbbb3",
    },
  },
  /*
   * Everforest Light Soft color scheme by sainnhe (MIT License)
   * https://github.com/sainnhe/everforest/blob/master/LICENSE
   */
  {
    id: "everforest-light-soft",
    name: "Everforest Light",
    mode: "light",
    isBuiltin: true,
    variables: {
      primaryColor: "#8da101",
      primaryHover: "#758600",
      primaryText: "#f3ead3",
      background: "#f3ead3",
      surface: "#eae4ca",
      surfaceHover: "#bec5b2",
      surfaceLight: "#e5dfc5",
      surfaceLightHover: "#d4ceb4",
      text: "#5c6a72",
      textSecondary: "#708089",
      textTertiary: "#939f91",
      tagText: "#f3ead3",
      border: "#ddd8be",
      green: "#8da101",
      orange: "#f57d26",
      red: "#f85552",
      blue: "#3a94c5",
    },
  },
  /*
   * Gruvbox Dark Hard color scheme by Pavel Pertsev (MIT License)
   * https://github.com/morhetz/gruvbox
   */
  {
    id: "gruvbox-dark-hard",
    name: "Gruvbox Dark",
    mode: "dark",
    isBuiltin: true,
    variables: {
      primaryColor: "#d79921",
      primaryHover: "#b88018",
      primaryText: "#1d2021",
      background: "#1d2021",
      surface: "#282828",
      surfaceHover: "#504945",
      surfaceLight: "#3c3836",
      surfaceLightHover: "#504945",
      text: "#ebdbb2",
      textSecondary: "#d5c4a1",
      textTertiary: "#bdae93",
      tagText: "#1d2021",
      border: "#3c3836",
      green: "#98971a",
      orange: "#d65d0e",
      red: "#cc241d",
      blue: "#83a598",
    },
  },
  /*
   * Gruvbox Light Soft color scheme by Pavel Pertsev (MIT License)
   * https://github.com/morhetz/gruvbox
   */
  {
    id: "gruvbox-light-soft",
    name: "Gruvbox Light",
    mode: "light",
    isBuiltin: true,
    variables: {
      primaryColor: "#d79921",
      primaryHover: "#b88018",
      primaryText: "#3c3836",
      background: "#f2e5bc",
      surface: "#fdf4c1",
      surfaceHover: "#bdae93",
      surfaceLight: "#ebdbb2",
      surfaceLightHover: "#d5c4a1",
      text: "#3c3836",
      textSecondary: "#7c6f64",
      textTertiary: "#928374",
      tagText: "#f2e5bc",
      border: "#928374",
      green: "#98971a",
      orange: "#d65d0e",
      red: "#cc241d",
      blue: "#076678",
    },
  },
  /*
   * Nord Polar Night color scheme by Sven Greb (MIT License)
   * https://github.com/nordtheme/nord/blob/develop/license
   */
  {
    id: "nord-polar-night",
    name: "Nord Polar Night",
    mode: "dark",
    isBuiltin: true,
    variables: {
      primaryColor: "#88c0d0",
      primaryHover: "#6faec0",
      primaryText: "#2e3440",
      background: "#2e3440",
      surface: "#3b4252",
      surfaceHover: "#4c566a",
      surfaceLight: "#434c5e",
      surfaceLightHover: "#4c566a",
      text: "#eceff4",
      textSecondary: "#d8dee9",
      textTertiary: "#8190a8",
      tagText: "#2e3440",
      border: "#434c5e",
      green: "#a3be8c",
      orange: "#d08770",
      red: "#bf616a",
      blue: "#81a1c1",
    },
  },
  /*
   * Nord Snow Storm color scheme by Sven Greb (MIT License)
   * https://github.com/nordtheme/nord/blob/develop/license
   */
  {
    id: "nord-snow-storm",
    name: "Nord Snow Storm",
    mode: "light",
    isBuiltin: true,
    variables: {
      primaryColor: "#5e81ac",
      primaryHover: "#4c6d96",
      primaryText: "#eceff4",
      background: "#eceff4",
      surface: "#e5e9f0",
      surfaceHover: "#d8dee9",
      surfaceLight: "#d8dee9",
      surfaceLightHover: "#c8d0e0",
      text: "#2e3440",
      textSecondary: "#4c566a",
      textTertiary: "#616e88",
      tagText: "#eceff4",
      border: "#d8dee9",
      green: "#a3be8c",
      orange: "#d08770",
      red: "#bf616a",
      blue: "#5e81ac",
    },
  },
];
