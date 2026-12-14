/**
 * A shared hymn link (https://exalto.app/himno/<id>, or /hymn/<id>) opens the app when it's installed
 * (app.json: iOS associated domains, Android intent filters; the website serves the matching
 * `.well-known` files). The app has no /himno route, so send it Home with the hymn to open;
 * SharedHymnOpener (components/shared-hymn-opener.tsx) opens it in the player.
 */
import { getFeatures } from '@/lib/features';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    const m = /\/(?:himno|hymn)\/([A-Za-z0-9_-]{1,80})\/?(?:[?#].*)?$/.exec(path);
    if (m) return `/?hymn=${m[1]}`;
    // "Abrir Exalto" in Exalto's emails (https://exalto.app/abrir): just open the app.
    if (/^(?:https?:\/\/[^/]+)?\/(?:abrir|open)\/?(?:[?#].*)?$/.test(path)) return '/';
    // "Discover tab" feature off: a link into Discover opens Hymns (a hidden native tab can't be opened).
    if (/(?:^|\/)discover\/?(?:[?#].*)?$/.test(path) && !getFeatures().discover) return '/hymns';
    return path;
  } catch {
    return path;
  }
}
