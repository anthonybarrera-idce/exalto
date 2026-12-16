import { useState } from "react"
import { toast } from "sonner"

import { Page } from "@/components/admin-layout"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { canManageTeam, useAuth } from "@/lib/auth"
import { FEATURE_DEFAULTS, FEATURE_INFO, setFeature, useFeatures, type FeatureKey } from "@/lib/features"
import { formatWhen } from "@/lib/format"
import { AppVersionsSection } from "@/pages/app-versions"
import { TestersSection } from "@/pages/testers"

/** System → Features: switches that turn parts of Exalto on or off in the app, Hymn Studio and exalto.app. */
export function FeaturesPage() {
  const { data, loading, error } = useFeatures()
  const { role } = useAuth()
  const canChange = canManageTeam(role)
  const [pending, setPending] = useState<{ key: FeatureKey; value: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const info = pending && FEATURE_INFO.find((f) => f.key === pending.key)!

  const confirm = async () => {
    if (!pending || !info) return
    setBusy(true)
    try {
      await setFeature(pending.key, pending.value)
      toast.success(`${info.title} is now ${pending.value ? "on" : "off"}.`)
      setPending(null)
    } catch (err) {
      toast.error(`Couldn't change it: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page
      crumbs={[{ label: "System" }, { label: "Features" }]}
      title="Features"
      description="Turn parts of Exalto on or off for everyone. The official hymnals and their hymns are always on. A change reaches the app, Hymn Studio and exalto.app right away."
    >
      {!canChange && <p className="text-sm text-muted-foreground">Only owners and admins can change these.</p>}
      {error && <p className="text-sm text-destructive">Couldn't load the switches: {error.message}</p>}

      <div className="max-w-3xl divide-y rounded-lg border">
        {FEATURE_INFO.map((f) => {
          const s = data[f.key]
          return (
            <div key={f.key} className="flex items-start gap-4 p-4">
              <div className="grid flex-1 gap-1.5">
                <div className="flex items-center gap-2">
                  <label htmlFor={`feature-${f.key}`} className="font-medium">{f.title}</label>
                  {!loading && <Badge variant={s.on ? "default" : "secondary"}>{s.on ? "On" : "Off"}</Badge>}
                </div>
                <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">On:</span> {f.on}</p>
                <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Off:</span> {f.off}</p>
                <p className="text-xs text-muted-foreground">
                  {loading ? "…" : s.by ? `Last changed by ${s.by}, ${formatWhen(s.at)}.` : `Never changed. ${FEATURE_DEFAULTS[f.key] ? "On" : "Off"} is the default.`}
                </p>
              </div>
              {loading ? (
                <Skeleton className="h-5 w-8" />
              ) : (
                <Switch
                  id={`feature-${f.key}`}
                  checked={s.on}
                  disabled={!canChange}
                  onCheckedChange={(value) => setPending({ key: f.key, value })}
                  className="mt-1"
                />
              )}
            </div>
          )
        })}
      </div>

      <AppVersionsSection canChange={canChange} />

      {canChange && <TestersSection global={data} />}

      <Dialog open={Boolean(pending)} onOpenChange={(o) => !o && !busy && setPending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Turn {pending?.value ? "on" : "off"} {info?.title}?</DialogTitle>
            <DialogDescription>{pending?.value ? info?.on : info?.off}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline" disabled={busy}>Cancel</Button></DialogClose>
            <Button onClick={() => void confirm()} disabled={busy}>Turn {pending?.value ? "on" : "off"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  )
}
