import { Loader2, Search, Trash2 } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TESTER_FEATURE_INFO as FEATURE_INFO, type FeatureKey as AnyFeatureKey, type FeatureState, type TesterFeatureKey as FeatureKey } from "@/lib/features"
import { formatWhen } from "@/lib/format"
import { isEmail, normalizeEmail } from "@/lib/studio-access"
import { addTester, removeTester, setTesterFeature, setTesterNote, useTesters, type Tester } from "@/lib/testers"
import type { AppUser } from "@/lib/types"
import { getUserEmail, useUsers } from "@/lib/users"

const NONE: Record<FeatureKey, boolean> = { communityHymns: false, composers: false, discover: false, newHymnPush: false }

/**
 * Features → Testers: people who can use features that are still off for everyone else. Owners and admins only
 * (the Features page shows this section to nobody else, and the rules refuse the list to them).
 */
export function TestersSection({ global }: { global: Record<AnyFeatureKey, FeatureState> }) {
  const { data, loading, error } = useTesters(true)
  const [email, setEmail] = useState("")
  const [note, setNote] = useState("")
  const [allow, setAllow] = useState(NONE)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState<string | null>(null)
  const [toRemove, setToRemove] = useState<Tester | null>(null)
  // Who was picked from the search, while the email field still holds their address.
  const [picked, setPicked] = useState<{ name: string; email: string; verified: boolean } | null>(null)

  const clean = normalizeEmail(email)
  const exists = data.some((d) => d.email === clean)
  const cols = FEATURE_INFO.length + 5

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await addTester(clean, note, allow)
      toast.success(`${clean} is now a tester.`)
      setEmail("")
      setNote("")
      setAllow(NONE)
      setPicked(null)
    } catch (err) {
      toast.error(`Couldn't add: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const change = async (tester: Tester, key: FeatureKey, value: boolean) => {
    const title = FEATURE_INFO.find((f) => f.key === key)!.title
    setSaving(`${tester.email}:${key}`)
    try {
      await setTesterFeature(tester, key, value)
      toast.success(value ? `${tester.email} can now use ${title}.` : `${tester.email} no longer has early access to ${title}.`)
    } catch (err) {
      toast.error(`Couldn't change it: ${(err as Error).message}`)
    } finally {
      setSaving(null)
    }
  }

  const saveNote = async (tester: Tester, value: string) => {
    if (value.trim() === (tester.note ?? "")) return
    try {
      await setTesterNote(tester, value)
      toast.success("Note saved.")
    } catch (err) {
      toast.error(`Couldn't save the note: ${(err as Error).message}`)
    }
  }

  const remove = async () => {
    if (!toRemove) return
    try {
      await removeTester(toRemove)
      toast.success(`${toRemove.email} is no longer a tester.`)
    } catch (err) {
      toast.error(`Couldn't remove: ${(err as Error).message}`)
    } finally {
      setToRemove(null)
    }
  }

  return (
    <section className="grid gap-4" aria-labelledby="testers-title">
      <div className="grid gap-1">
        <h2 id="testers-title" className="text-lg font-semibold">Testers</h2>
        <p className="max-w-3xl text-sm text-muted-foreground">
          People who can use a feature while it's still off for everyone else. They see it in the app, the web app and
          Hymn Studio when they're signed in with this email. exalto.app has no sign-in, so it follows the switches above only.
        </p>
      </div>

      <form onSubmit={add} className="flex flex-wrap items-end gap-3 rounded-lg border p-4">
        <PersonSearch
          onPick={(p) => {
            setPicked(p)
            setEmail(p.email)
          }}
        />
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Account email</span>
          <Input
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              setPicked(null)
            }}
            placeholder="name@gmail.com"
            className="w-72"
            required
          />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Note <span className="font-normal text-muted-foreground">(optional)</span></span>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Music team" className="w-56" maxLength={200} />
        </label>
        <div className="flex h-9 items-center gap-4">
          {FEATURE_INFO.map((f) => (
            <label key={f.key} className="flex items-center gap-2 text-sm">
              <Switch checked={allow[f.key]} onCheckedChange={(v) => setAllow((a) => ({ ...a, [f.key]: v }))} />
              {f.title}
            </label>
          ))}
        </div>
        <Button type="submit" disabled={busy || !isEmail(clean) || exists}>{exists ? "Already a tester" : "Add tester"}</Button>
        {picked && picked.email === clean && (
          <p className={`basis-full text-sm ${picked.verified ? "text-muted-foreground" : "text-amber-700 dark:text-amber-400"}`}>
            {picked.verified
              ? `${picked.name}'s sign-in email.`
              : `${picked.name} hasn't verified this email yet, so the apps won't give them early access until they do.`}
          </p>
        )}
        <p className="basis-full text-xs text-muted-foreground">
          Use the email the person signs in with (Google or Apple; an Apple account that hides its email shows the address to use in the app's Settings).
          It works as soon as they sign in, or right away if they already are. Accounts made with an email and password don't count until that email is verified.
        </p>
      </form>

      {error && <p className="text-sm text-destructive">Couldn't load the testers: {error.message}</p>}

      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              {FEATURE_INFO.map((f) => (
                <TableHead key={f.key}>{f.title}</TableHead>
              ))}
              <TableHead>Note</TableHead>
              <TableHead>Added by</TableHead>
              <TableHead>Added</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading &&
              Array.from({ length: 2 }, (_, i) => (
                <TableRow key={i}><TableCell colSpan={cols}><Skeleton className="h-8" /></TableCell></TableRow>
              ))}
            {!loading && data.length === 0 && (
              <TableRow>
                <TableCell colSpan={cols} className="h-24 text-center text-muted-foreground">No testers yet.</TableCell>
              </TableRow>
            )}
            {data.map((d) => (
              <TableRow key={d.email}>
                <TableCell className="font-medium">{d.email}</TableCell>
                {FEATURE_INFO.map((f) => (
                  <TableCell key={f.key}>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={d.features[f.key] === true}
                        disabled={saving === `${d.email}:${f.key}`}
                        onCheckedChange={(v) => void change(d, f.key, v)}
                        aria-label={`${f.title} for ${d.email}`}
                      />
                      {global[f.key].on && <span className="text-xs text-muted-foreground">On for everyone</span>}
                    </div>
                  </TableCell>
                ))}
                <TableCell>
                  <Input
                    key={d.note ?? ""}
                    defaultValue={d.note ?? ""}
                    placeholder="Add a note"
                    maxLength={200}
                    aria-label={`Note for ${d.email}`}
                    className="h-8 w-48"
                    onBlur={(e) => void saveNote(d, e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  />
                </TableCell>
                <TableCell className="text-muted-foreground">{d.addedByName ?? "—"}</TableCell>
                <TableCell className="text-muted-foreground">{formatWhen(d.addedAt)}</TableCell>
                <TableCell>
                  <Button variant="ghost" size="icon" aria-label={`Remove ${d.email}`} onClick={() => setToRemove(d)}>
                    <Trash2 className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={Boolean(toRemove)} onOpenChange={(o) => !o && setToRemove(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {toRemove?.email} from testers?</DialogTitle>
            <DialogDescription>
              They go back to seeing only what's switched on for everyone. Their account, and anything they made while testing, stays as it is.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button variant="destructive" onClick={() => void remove()}>Remove tester</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

/** Find someone who already has an account (by name, @handle or church) and fill in their sign-in email. */
function PersonSearch({ onPick }: { onPick: (p: { name: string; email: string; verified: boolean }) => void }) {
  const { data: users, loading } = useUsers()
  const [q, setQ] = useState("")
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/^@/, "")
    if (!needle) return []
    return users
      .filter((u) => [u.displayName, u.handle, u.church ?? ""].some((v) => v.toLowerCase().includes(needle)))
      .slice(0, 8)
  }, [q, users])

  const pick = async (u: AppUser) => {
    setBusy(u.id)
    try {
      const { email, verified } = await getUserEmail(u.id)
      if (!email) {
        toast.error(`${u.displayName}'s account has no email, so they can't be a tester.`)
        return
      }
      onPick({ name: u.displayName, email, verified })
      setQ("")
      setOpen(false)
    } catch (err) {
      toast.error(`Couldn't look up ${u.displayName}: ${(err as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="relative grid gap-1.5 text-sm">
      <label htmlFor="tester-search" className="font-medium">Find a person</label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id="tester-search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false)
            if (e.key === "Enter") {
              e.preventDefault()
              if (matches[0]) void pick(matches[0])
            }
          }}
          placeholder="Name, @handle or church"
          className="w-64 pl-8"
          autoComplete="off"
          role="combobox"
          aria-expanded={open && q.trim() !== ""}
          aria-controls="tester-search-results"
        />
      </div>
      {open && q.trim() !== "" && (
        <ul
          id="tester-search-results"
          role="listbox"
          className="absolute top-full left-0 z-20 mt-1 max-h-72 w-80 overflow-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {loading && <li className="px-2 py-1.5 text-muted-foreground">Loading accounts…</li>}
          {!loading && matches.length === 0 && <li className="px-2 py-1.5 text-muted-foreground">No accounts match. Type their email instead.</li>}
          {matches.map((u) => (
            <li key={u.id} role="option" aria-selected={false}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void pick(u)}
                disabled={busy !== null}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-accent disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{u.displayName}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[u.handle && `@${u.handle}`, u.church, u.role].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {busy === u.id && <Loader2 className="size-4 animate-spin" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
