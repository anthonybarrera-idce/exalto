import { httpsCallable } from "firebase/functions"
import { functions } from "@/lib/firebase"

/**
 * Rebuilds the app catalog (`catalog/*`, what the mobile app loads) from every published hymn, with the
 * `rebuildCatalog` Cloud Function (owners and admins only; the same one as Admin → Hymns → "Rebuild app catalog").
 * `syncHymnToCatalog` already copies each hymn write into it; Studio runs this after an upload as well, as a repair.
 */
export async function rebuildCatalog() {
  return (await httpsCallable<void, { hymns: number; largestChunkBytes: number }>(functions, "rebuildCatalog")()).data
}

/**
 * "Notify all app users" after an upload (the `notifyHymnUsers` Cloud Function, owners and admins only; the admin's hymn
 * editor has the same switch). A published hymn goes out with the next automatic hymn notification, within about 5
 * minutes, to everyone with notifications on: "Nuevo himno: …" when `isNew` (not published before), else "Himno
 * actualizado: …". A draft goes out when it's published. Tapping it opens the hymn.
 */
export async function notifyHymnUsers(hymns: { id: string; isNew: boolean }[]) {
  return (await httpsCallable<{ hymns: { id: string; isNew: boolean }[] }, { queued: number; waiting: number }>(functions, "notifyHymnUsers")({ hymns })).data
}
