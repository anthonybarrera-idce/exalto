import { NativeTabs } from "expo-router/native-tabs";

import { AppBackground } from "@/constants/theme";
import { useLocale } from "@/context/locale-context";
import { useFeatures } from "@/lib/features";

const ACTIVE_TINT = "#04C1FF"; // Figma: cyan when selected
const INACTIVE_TINT = "#F5C080"; // amber otherwise

// Tab icons are the lucide outlines from the Figma "Store / Tab bar" component (127:7644), exported as
// 24pt template PNGs (@1x/@2x/@3x) so iconColor tints them on iOS and Android. The web bar draws the same lucide icons.
export default function AppTabs() {
  const { t } = useLocale();
  // "Discover tab" feature (admin → Features). A hidden native tab is left out of the bar and can't be opened;
  // changing it while the app is open remounts the tabs (Expo: "will remount the navigator"), so the app
  // goes back to Home at that moment.
  const { discover } = useFeatures();
  return (
    <NativeTabs
      // iPad: the tabs can become a sidebar (iPadOS 18+). iPhone keeps the bottom tab bar.
      sidebarAdaptable
      backgroundColor={AppBackground}
      tintColor={ACTIVE_TINT}
      iconColor={{ default: INACTIVE_TINT, selected: ACTIVE_TINT }}
      indicatorColor="transparent"
      labelStyle={{
        default: { color: INACTIVE_TINT },
        selected: { color: ACTIVE_TINT },
      }}
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>{t("tabs.home")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require("@/assets/images/tabIcons/house.png")}
          renderingMode="template"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="hymns">
        <NativeTabs.Trigger.Label>{t("tabs.hymns")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require("@/assets/images/tabIcons/book-open.png")}
          renderingMode="template"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="discover" hidden={!discover}>
        <NativeTabs.Trigger.Label>{t("tabs.discover")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require("@/assets/images/tabIcons/compass.png")}
          renderingMode="template"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="library">
        <NativeTabs.Trigger.Label>{t("tabs.library")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require("@/assets/images/tabIcons/list-music.png")}
          renderingMode="template"
        />
      </NativeTabs.Trigger>

      {/* <NativeTabs.Trigger name="profile">
        <NativeTabs.Trigger.Icon
          sf={{ default: 'person.circle', selected: 'person.circle.fill' }}
          src={require('@/assets/images/tabIcons/home.png')}
          renderingMode="template"
        />
      </NativeTabs.Trigger> */}
    </NativeTabs>
  );
}
