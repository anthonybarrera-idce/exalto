import { Download, RefreshCw, X } from "lucide-react"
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
 * Bottom-left card when a new version is out: Download (Mac tester builds), the progress, then
 * Install / Restart now. "Later" hides it until the next version (or the next launch).
 */
export function UpdateBanner() {
  const t = useT()
  const s = useUpdateState()
  const [hidden, setHidden] = useState<string | null>(null)
  const version = "version" in s ? s.version : undefined
  if (!version || hidden === `${s.status}:${version}`) return null
  if (s.status !== "available" && s.status !== "downloading" && s.status !== "ready" && s.status !== "error") return null
  const later = () => setHidden(`${s.status}:${version}`)

  let title: string
  let body: string | null = null
  let action: { label: string; run: () => unknown } | null = null
  switch (s.status) {
    case "available":
      title = t("update.availableTitle", { version })
      body = t("update.availableBody")
      action = { label: t("update.download"), run: () => rawStudio.downloadUpdate() }
      break
    case "downloading":
      title = t("update.downloading", { version, percent: s.percent })
      break
    case "ready":
      title = t(s.mode === "restart" ? "update.readyRestartTitle" : "update.readyOpenTitle", { version })
      body = t(s.mode === "restart" ? "update.readyRestartBody" : "update.readyOpenBody")
      action = { label: t(s.mode === "restart" ? "update.restart" : "update.open"), run: () => rawStudio.installUpdate() }
      break
    case "error":
      title = t("update.failed")
      body = s.message
      action = { label: t("update.retry"), run: () => rawStudio.downloadUpdate() }
      break
  }

  return (
    <div role="status" className="fixed bottom-4 left-4 z-50 w-[22rem] rounded-lg border bg-popover p-4 text-popover-foreground shadow-lg">
      <div className="flex items-start gap-3">
        <RefreshCw className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{title}</div>
          {body && <p className="mt-1 text-xs break-words text-muted-foreground">{body}</p>}
          {s.status === "downloading" && <Progress value={s.percent} className="mt-2 h-1.5" />}
          {action && (
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => void action.run()}>
                <Download />
                {action.label}
              </Button>
              <Button size="sm" variant="ghost" onClick={later}>{t("update.later")}</Button>
            </div>
          )}
        </div>
        {s.status !== "downloading" && (
          <button onClick={later} aria-label={t("update.dismiss")} title={t("update.dismiss")} className="text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        )}
      </div>
    </div>
  )
}
