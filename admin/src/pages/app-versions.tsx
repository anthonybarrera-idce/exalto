import { useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { checkStoresNow, compareVersions, setAppVersions, useAppVersions, useStoreSync, VERSION_PATTERN, type StoreCheck } from "@/lib/app-versions"
import { formatWhen } from "@/lib/format"

type Form = { latestIos: string; latestAndroid: string; minVersion: string }

/**
 * System → Features → App versions: tells the app which store version is newest, so people on an older one see an
 * "Update" banner, and optionally the oldest version that still works (older ones must update to go on).
 */
export function AppVersionsSection({ canChange }: { canChange: boolean }) {
  const { data, loading, error } = useAppVersions()
  const [form, setForm] = useState<Form>({ latestIos: "", latestAndroid: "", minVersion: "" })
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const sync = useStoreSync()
  const [checking, setChecking] = useState(false)

  const checkNow = async () => {
    setChecking(true)
    try {
      const { raised } = await checkStoresNow()
      toast.success(raised.length ? `Updated: ${raised.join(", ")}.` : "Checked. Nothing newer in the stores.")
    } catch (err) {
      toast.error(`Couldn't check: ${(err as Error).message}`)
    } finally {
      setChecking(false)
    }
  }
  const storeLine = (name: string, c?: StoreCheck) =>
    !c ? `${name}: not checked yet.` : c.ok ? `${name}: ${c.version} is live.` : `${name}: couldn't check. ${c.error ?? ""}`

  useEffect(() => {
    if (!loading) setForm({ latestIos: data.latestIos, latestAndroid: data.latestAndroid, minVersion: data.minVersion })
  }, [loading, data.latestIos, data.latestAndroid, data.minVersion])

  const clean: Form = { latestIos: form.latestIos.trim(), latestAndroid: form.latestAndroid.trim(), minVersion: form.minVersion.trim() }
  const bad = (Object.keys(clean) as (keyof Form)[]).filter((k) => clean[k] && !VERSION_PATTERN.test(clean[k]))
  const minTooNew =
    clean.minVersion &&
    !bad.length &&
    [clean.latestIos, clean.latestAndroid].some((l) => !l || compareVersions(clean.minVersion, l) > 0)
  const changed = clean.latestIos !== data.latestIos || clean.latestAndroid !== data.latestAndroid || clean.minVersion !== data.minVersion
  const minChanged = clean.minVersion !== data.minVersion

  const save = async () => {
    setBusy(true)
    try {
      await setAppVersions(clean)
      toast.success("App versions saved. The app picks them up right away.")
      setConfirming(false)
    } catch (err) {
      toast.error(`Couldn't save: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const field = (key: keyof Form, label: string, hint: string) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`version-${key}`}>{label}</Label>
      <Input
        id={`version-${key}`}
        value={form[key]}
        placeholder="e.g. 3.3.0"
        inputMode="decimal"
        disabled={!canChange || loading}
        aria-invalid={bad.includes(key)}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className="w-36"
      />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )

  return (
    <section className="grid max-w-3xl gap-3">
      <div>
        <h2 className="text-lg font-semibold">App versions</h2>
        <p className="text-sm text-muted-foreground">
          Every hour Exalto checks the App Store and Google Play and raises the latest versions here by itself; you can
          also type one in. Phones with an older version show &ldquo;A new version of Exalto is in the
          App Store / Google Play&rdquo; with an Update button (each person can dismiss it once per version). Updates sent over the air
          don&rsquo;t need this: the app restarts into them by itself. The web app always runs the latest version.
        </p>
      </div>
      {error && <p className="text-sm text-destructive">Couldn&rsquo;t load them: {error.message}</p>}
      <div className="grid gap-4 rounded-lg border p-4">
        <div className="flex flex-wrap gap-6">
          {field("latestIos", "Latest on the App Store", "iPhone and iPad.")}
          {field("latestAndroid", "Latest on Google Play", "Android phones and tablets.")}
          {field("minVersion", "Minimum version (optional)", "Older versions must update to keep using the app.")}
        </div>
        <div className="grid gap-1 rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">
          <p>{sync.loading ? "…" : storeLine("App Store", sync.data?.ios)}</p>
          <p className={sync.data?.android && !sync.data.android.ok ? "text-destructive" : undefined}>
            {sync.loading ? "…" : storeLine("Google Play", sync.data?.android)}
          </p>
          <div className="mt-1 flex items-center gap-3">
            <Button size="sm" variant="outline" onClick={() => void checkNow()} disabled={!canChange || checking}>
              {checking ? "Checking…" : "Check the stores now"}
            </Button>
            {sync.data?.checkedAt && <span>Last checked {formatWhen(sync.data.checkedAt)}.</span>}
          </div>
        </div>
        {bad.length > 0 && <p className="text-sm text-destructive">Write versions as numbers with dots, like 3.3.0, or leave them empty.</p>}
        {minTooNew && <p className="text-sm text-destructive">The minimum can&rsquo;t be newer than the latest version in either store.</p>}
        <div className="flex items-center gap-3">
          <Button onClick={() => setConfirming(true)} disabled={!canChange || loading || !changed || bad.length > 0 || Boolean(minTooNew)}>
            Save versions
          </Button>
          <p className="text-xs text-muted-foreground">
            {loading ? "…" : data.by ? `Last changed by ${data.by}, ${formatWhen(data.at)}.` : "Not set yet: the app shows no banner."}
          </p>
        </div>
      </div>

      <Dialog open={confirming} onOpenChange={(o) => !o && !busy && setConfirming(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save app versions?</DialogTitle>
            <DialogDescription>
              {[
                clean.latestIos ? `iPhones and iPads older than ${clean.latestIos} see the update banner.` : "No banner on iPhone and iPad.",
                clean.latestAndroid ? `Android phones older than ${clean.latestAndroid} see the update banner.` : "No banner on Android.",
              ].join(" ")}
            </DialogDescription>
          </DialogHeader>
          {minChanged && clean.minVersion && (
            <p className="rounded-md border border-destructive/50 p-3 text-sm">
              Anyone on a version older than <span className="font-medium">{clean.minVersion}</span> can&rsquo;t use the app until they update
              from the store. Only do this when that version is live in both stores.
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={busy}>Cancel</Button>
            </DialogClose>
            <Button onClick={() => void save()} disabled={busy}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
