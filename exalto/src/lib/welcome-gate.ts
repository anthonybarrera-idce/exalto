import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Sign-in first: when the app opens and nobody is signed in, the account sheet opens on the welcome page.
 * Once the person chooses to go on without an account (or closes the sheet), that choice is remembered on this
 * device and the app opens straight in from then on. Signing out or deleting the account forgets it, so the
 * welcome page shows again on the next launch.
 */
const KEY = 'exalto.guest-chosen.v1';

export async function guestChosen(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === '1';
  } catch {
    return false;
  }
}

export function rememberGuest() {
  AsyncStorage.setItem(KEY, '1').catch(() => {});
}

export function forgetGuest() {
  AsyncStorage.removeItem(KEY).catch(() => {});
}
