import { Download, RefreshCw, RotateCw, X } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { useT } from "@/hooks/use-locale"
import { rawStudio } from "@/lib/studio"

export type UpdateState = Awaited<ReturnType<typeof rawStudio.updateState>>

/** The updater's state (main/updater.ts), kept current. */
export function useUpdateState() {
  const [s, setS] = useState<UpdateState>({ status: "idle" })
  useEffect(() => {
    rawStudio.updateState().then(setS)
    return rawStudio.onUpdateState(setS)
  }, [])
  return s
}

/**
 * Testers must run the newest Studio. A version found when Studio opens (`blocking`) covers the app with
 * an update screen until it's installed. One found while Studio is running only shows a banner at the
 * bottom left, so no one loses unsaved work; it can be installed from there, or is required next launch.
 * The download starts by itself; then Install (Mac tester builds: opens the .dmg and quits) or Restart now
 * (Windows / Developer ID signed Macs). A failed download offers Try again. A failed check (e.g. offline)
 * shows nothing: only a known newer version does.
 */
export function UpdateBanner() {
  const t = useT()
  const s = useUpdateState()
  const [hidden, setHidden] = useState<string | null>(null)
  const version = "version" in s ? s.version : undefined
  if (!version) return null
  if (s.status !== "available" && s.status !== "downloading" && s.status !== "ready" && s.status !== "error") return null

  const percent = s.status === "downloading" ? s.percent : 0
  const busy = s.status === "available" || s.status === "downloading"
  let body: string
  let action: { label: string; icon: typeof Download; run: () => unknown } | null = null
  switch (s.status) {
    case "available":
    case "downloading":
      body = t("update.downloading", { version, percent })
      break
    case "ready":
      body = s.blocking
        ? t(s.mode === "restart" ? "update.readyRestartBody" : "update.readyOpenBody")
        : t(s.mode === "restart" ? "update.laterRestartBody" : "update.laterOpenBody")
      action = { label: t(s.mode === "restart" ? "update.restart" : "update.open"), icon: s.mode === "restart" ? RotateCw : Download, run: () => rawStudio.installUpdate() }
      break
    case "error":
      body = `${t("update.failed")}: ${s.message}`
      action = { label: t("update.retry"), icon: RefreshCw, run: () => rawStudio.downloadUpdate() }
      break
  }
  const Icon = action?.icon

  if (!s.blocking) {
    // While Studio is running: a banner, never in the way of unsaved work. "Later" hides it until the state changes.
    const key = `${s.status}:${version}`
    if (hidden === key) return null
    return (
      <div role="status" className="fixed bottom-4 left-4 z-50 w-[22rem] rounded-lg border bg-popover p-4 text-popover-foreground shadow-lg">
        <div className="flex items-start gap-3">
          <RefreshCw className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{t("update.newer", { version })}</div>
            <p className="mt-1 text-xs break-words text-muted-foreground">{body}</p>
            {busy && <Progress value={percent} className="mt-2 h-1.5" />}
            {action && Icon && (
              <div className="mt-3 flex gap-2">
                <Button size="sm" onClick={() => void action.run()}>
                  <Icon />
                  {action.label}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setHidden(key)}>{t("update.later")}</Button>
              </div>
            )}
          </div>
          {!busy && (
            <button onClick={() => setHidden(key)} aria-label={t("update.later")} title={t("update.later")} className="text-muted-foreground hover:text-foreground">
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="update-title"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background/90 backdrop-blur-sm [-webkit-app-region:no-drag]"
    >
      <div className="w-[26rem] rounded-xl border bg-popover p-6 text-popover-foreground shadow-xl">
        <div className="flex items-center gap-2">
          <RefreshCw className="size-5 text-muted-foreground" />
          <h2 id="update-title" className="text-base font-semibold">{t("update.requiredTitle", { version })}</h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{t("update.requiredBody")}</p>
        <p className="mt-3 text-sm break-words">{body}</p>
        {busy && <Progress value={percent} className="mt-3 h-1.5" />}
        {action && Icon && (
          <Button className="mt-4 w-full" onClick={() => void action.run()}>
            <Icon />
            {action.label}
          </Button>
        )}
      </div>
    </div>
  )
}
