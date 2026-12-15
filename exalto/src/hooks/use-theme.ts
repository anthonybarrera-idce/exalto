import { Colors } from '@/constants/theme';

/**
 * Exalto is always dark: its screens draw on the dark brown background whatever the device setting, so
 * themed text and views always use the dark colours. (Following the device made text black in light mode,
 * e.g. on the Practice screen on an iPad set to light.)
 */
export function useTheme() {
  return Colors.dark;
}
