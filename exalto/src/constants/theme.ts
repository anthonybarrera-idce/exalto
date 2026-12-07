import "@/global.css";

import { Platform } from "react-native";

export const AccentColor = "#04C1FF";
export const AppBackground = "#1A120A";

/** Exalto palette, taken from the Figma file. */
export const Palette = {
  bg: "#1A120A",
  surface: "#221A11",
  surface2: "#2E2419",
  sheetTop: "#241B12",
  sheetBottom: "#3C2E1E",
  line: "#3A2C20",
  text: "#F0E0D1",
  muted: "#958A7F",
  amber: "#F5C080",
  cyan: "#04C1FF",
  orange: "#EDA145",
  pill: "#5A4632",
  field: "#4A4038",
} as const;

/** Cyan → amber, used on borders, badges and accents. */
export const BrandGradient = ["#04C1FF", "#EDA145"] as const;

/** On web, fall back to the system UI font (never the browser's serif default) if a face hasn't loaded. */
const face = (name: string) =>
  Platform.OS === "web" ? `${name}, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif` : name;

/** Plus Jakarta Sans faces, loaded in app/_layout.tsx. */
export const FontFamily = {
  regular: face("PlusJakartaSans_400Regular"),
  medium: face("PlusJakartaSans_500Medium"),
  semibold: face("PlusJakartaSans_600SemiBold"),
  bold: face("PlusJakartaSans_700Bold"),
  extrabold: face("PlusJakartaSans_800ExtraBold"),
} as const;

/** Italic faces, for italic words in lyrics (lib/lyric-format.ts). */
const ItalicFamily = {
  regular: face("PlusJakartaSans_400Regular_Italic"),
  medium: face("PlusJakartaSans_500Medium_Italic"),
  semibold: face("PlusJakartaSans_600SemiBold_Italic"),
  bold: face("PlusJakartaSans_700Bold_Italic"),
  extrabold: face("PlusJakartaSans_800ExtraBold_Italic"),
} as const;

/** The face for a run of lyric text: `weight` is the surrounding text's; bold is 700, or 800 inside semibold text. */
export function lyricFont(weight: number, bold: boolean, italic: boolean) {
  const key = bold ? (weight >= 600 ? "extrabold" : "bold") : weight >= 600 ? "semibold" : weight >= 500 ? "medium" : "regular";
  return (italic ? ItalicFamily : FontFamily)[key];
}

export function fontForWeight(weight?: string | number) {
  const w = Number(weight ?? 500);
  if (w >= 800) return FontFamily.extrabold;
  if (w >= 700) return FontFamily.bold;
  if (w >= 600) return FontFamily.semibold;
  if (w >= 500) return FontFamily.medium;
  return FontFamily.regular;
}

export const Colors = {
  light: {
    text: "#000000",
    background: "#ffffff",
    backgroundElement: "#F0F0F3",
    backgroundSelected: "#E0E1E6",
    textSecondary: "#60646C",
  },
  dark: {
    text: "#F0E0D1",
    background: AppBackground,
    backgroundElement: "#2E2419",
    backgroundSelected: "#3A2C20",
    textSecondary: "#958A7F",
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: "system-ui",
    serif: "ui-serif",
    rounded: "ui-rounded",
    mono: "ui-monospace",
  },
  default: {
    sans: "normal",
    serif: "serif",
    rounded: "normal",
    mono: "monospace",
  },
  web: {
    sans: "var(--font-display)",
    serif: "var(--font-serif)",
    rounded: "var(--font-rounded)",
    mono: "var(--font-mono)",
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const MiniPlayerHeight = 64;
export const BottomTabInset = Platform.select({ ios: 50, android: 80, web: 80 }) ?? 0;
export const MaxContentWidth = 800;
