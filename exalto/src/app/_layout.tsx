import { DarkTheme, ThemeProvider } from "expo-router";
import { Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_400Regular_Italic,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_500Medium_Italic,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_600SemiBold_Italic,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_700Bold_Italic,
  PlusJakartaSans_800ExtraBold,
  PlusJakartaSans_800ExtraBold_Italic,
  useFonts,
} from "@expo-google-fonts/plus-jakarta-sans";

import { AppSplash } from "@/components/app-splash";
import { AuthActionHandler } from "@/components/auth-action";
import { AccountSheet } from "@/components/account/AccountSheet";
import { WebEntry } from "@/components/web-entry";
import AppTabs from "@/components/app-tabs";
import { PlayerModal } from "@/components/player/PlayerModal";
import { PlaylistSheets } from "@/components/playlists/PlaylistSheets";
import { PushManager } from "@/components/push-manager";
import { QueueSheet } from "@/components/playlists/QueueSheet";
import { SharedHymnOpener } from "@/components/shared-hymn-opener";
import { StoreUpdate } from "@/components/store-update";
import { UpdateBanner } from "@/components/update-banner";
import { AudioProvider } from "@/context/audio-context";
import { AuthProvider } from "@/context/auth-context";
import { FavoritesProvider } from "@/context/favorites-context";
import { HymnsProvider } from "@/context/hymns-context";
import { LocaleProvider } from "@/context/locale-context";
import { PlaylistsProvider } from "@/context/playlists-context";
import { UpdatesProvider } from "@/context/updates-context";
import { ViewModeProvider } from "@/context/view-mode-context";
import { AppBackground } from "@/constants/theme";
import { isTablet } from "@/hooks/use-desktop";

// app.json keeps the app portrait, for phones. Android tablets turn freely, like iPad (whose Info.plist allows
// every orientation). Android 16 already ignores the lock on large screens; this covers older tablets.
// Loaded only there, and guarded: builds made before expo-screen-orientation was added don't have its native code.
if (Platform.OS === "android" && isTablet) {
  try {
    (require("expo-screen-orientation") as typeof import("expo-screen-orientation")).unlockAsync().catch(() => {});
  } catch {}
}

// The app is always dark (app.json userInterfaceStyle "dark"). The navigation theme paints each tab screen, so it
// gets the app's background too, or tab switches flash the theme's own colour.
const NavTheme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: AppBackground } };

export default function TabLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    // Italic words in lyrics.
    PlusJakartaSans_400Regular_Italic,
    PlusJakartaSans_500Medium_Italic,
    PlusJakartaSans_600SemiBold_Italic,
    PlusJakartaSans_700Bold_Italic,
    PlusJakartaSans_800ExtraBold_Italic,
  });
  // The native splash stays up until fonts are ready (AppSplash hides it); fall back to system fonts on error.
  if (!fontsLoaded && !fontError) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={NavTheme}>
        <LocaleProvider>
        <HymnsProvider>
        <AuthProvider>
        <FavoritesProvider>
        <PlaylistsProvider>
        <UpdatesProvider>
          <ViewModeProvider>
            <AudioProvider>
              <AppSplash />
              <AppTabs />
              <PlayerModal />
              <AccountSheet />
              <WebEntry />
              <SharedHymnOpener />
              <QueueSheet />
              <PlaylistSheets />
              <UpdateBanner />
              <StoreUpdate />
              <PushManager />
              <AuthActionHandler />
            </AudioProvider>
          </ViewModeProvider>
        </UpdatesProvider>
        </PlaylistsProvider>
        </FavoritesProvider>
        </AuthProvider>
        </HymnsProvider>
        </LocaleProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
