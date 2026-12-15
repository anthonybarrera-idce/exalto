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
