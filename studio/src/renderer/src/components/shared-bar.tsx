import { AlertTriangle, Loader2, Lock, Users } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { useLocale } from "@/hooks/use-locale"
import { useShared, type SharedHymn } from "@/hooks/use-shared"
import { useStudio } from "@/hooks/use-studio"

/** "5 minutes ago" in the app's language. */
function ago(at: number, language: string) {
  const f = new Intl.RelativeTimeFormat(language, { numeric: "auto" })
  const min = Math.round((at - Date.now()) / 60_000)
  if (Math.abs(min) < 60) return f.format(Math.min(min, 0), "minute")
  const hours = Math.round(min / 60)
  return Math.abs(hours) < 24 ? f.format(hours, "hour") : f.format(Math.round(hours / 24), "day")
}

/** One short line about a hymn in a shared project: who is editing it, or who last did (the hymn list's second line). */
export function useSharedLabel() {
  const { t, language } = useLocale()
  const shared = useShared()
  return (slug: string) => {
    const h = shared.hymn(slug)
    if (!h) return undefined
    if (h.lockedBy) return t("share.editingNow", { name: h.lockedBy })
    if (h.remote?.updatedAt && h.remote.rev > 0) return t("share.editedBy", { name: h.remote.updatedByName, when: ago(h.remote.updatedAt, language) })
    return undefined
  }
}

/**
 * Above an open hymn that is in a shared project: someone else is editing it (read-only here; the owner can take
 * over), it changed on both sides (choose a version), or simply who last edited it and whether it is in sync.
 */
export function SharedBar() {
  const { t, language } = useLocale()
  const { slug } = useStudio()
  const shared = useShared()
  const h: SharedHymn | undefined = shared.hymn(slug)
  if (!h || !slug) return null
  const conflict = shared.conflicts.find((c) => c.slug === slug)
  const box = "mb-3 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs"

  if (conflict)
    return (
      <div role="alert" className={`${box} border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40`}>
        <AlertTriangle className="size-4 shrink-0 text-amber-600" />
        <span className="min-w-0 flex-1">{t(conflict.local ? "share.conflictLocal" : "share.conflict", { title: conflict.title, name: conflict.by })}</span>
        <Button size="sm" variant="outline" className="h-7" title={t("share.keepMineHint")} onClick={() => shared.resolve(conflict, "mine")}>{t("share.keepMine")}</Button>
        <Button size="sm" variant="outline" className="h-7" title={t("share.takeTheirsHint")} onClick={() => shared.resolve(conflict, "theirs")}>{t("share.takeTheirs")}</Button>
      </div>
    )
  if (h.lockedBy)
    return (
      <div role="status" className={`${box} border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40`}>
        <Lock className="size-4 shrink-0 text-amber-600" />
        <span className="min-w-0 flex-1">{t("share.lockedBy", { name: h.lockedBy })}</span>
        {h.owner && (
          <Button
            size="sm"
            variant="outline"
            className="h-7"
            title={t("share.takeOverHint", { name: h.lockedBy })}
            onClick={() => shared.takeOver(slug).catch((e) => toast.error(t("share.failed", { error: String(e?.message ?? e).slice(0, 200) })))}
          >
            {t("share.takeOver")}
          </Button>
        )}
      </div>
    )
  const busy = h.status === "pushing" || h.status === "pulling"
  return (
    <div className={`${box} text-muted-foreground`}>
      {busy ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : <Users className="size-3.5 shrink-0" />}
      <span className="font-medium text-foreground">{h.project.name}</span>
      <span className="min-w-0 flex-1 truncate">
        {h.status === "pushing"
          ? t("share.uploading")
          : h.status === "pulling"
            ? t("share.downloading")
            : !shared.online
              ? t("share.offline")
              : h.remote?.updatedAt && h.remote.rev > 0
                ? t("share.editedBy", { name: h.remote.updatedByName, when: ago(h.remote.updatedAt, language) })
                : ""}
      </span>
    </div>
  )
}
