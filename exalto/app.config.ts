import type { ExpoConfig } from 'expo/config';

/**
 * Extends app.json. Google sign-in's native plugin needs the iOS URL scheme (the reversed iOS OAuth client ID,
 * `com.googleusercontent.apps.…`). It's added only when EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is set, so builds keep
 * working before the Google client exists; without it the app simply hides the Google button.
 *
 * Android push notifications need Firebase's `google-services.json` (exalto-fe127's Android app) built in, or
 * getting the Expo push token fails and turning on announcements says it couldn't. EAS builds get it from the
 * GOOGLE_SERVICES_JSON file variable (`eas env`); for a local build, set it to the file's path. Keep the file out of git.
 */
export default ({ config }: { config: ExpoConfig }): ExpoConfig => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const iosUrlScheme = iosClientId
    ? `com.googleusercontent.apps.${iosClientId.replace('.apps.googleusercontent.com', '')}`
    : undefined;
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  return {
    ...config,
    android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) },
    plugins: [
      ...(config.plugins ?? []),
      ...(iosUrlScheme ? [['@react-native-google-signin/google-signin', { iosUrlScheme }] as [string, object]] : []),
    ],
  };
};
