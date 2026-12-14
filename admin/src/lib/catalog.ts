import { httpsCallable } from "firebase/functions"

import { functions } from "@/lib/users"

/**
 * Rebuilds the app catalog (`catalog/*`) from every published hymn. The `syncHymnToCatalog` function keeps it up to
 * date on its own; this is for the first time after deploying it, and as a repair. Owners and admins only.
 */
export async function rebuildCatalog() {
  const res = await httpsCallable<void, { hymns: number; largestChunkBytes: number }>(functions, "rebuildCatalog")()
  return res.data
}
