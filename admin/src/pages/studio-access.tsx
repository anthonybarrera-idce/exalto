import { Search, Trash2 } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import { Page } from "@/components/admin-layout"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { canManageTeam, useAuth } from "@/lib/auth"
import { formatWhen } from "@/lib/format"
import { inviteMember, useMembers, type InviteRole } from "@/lib/users"
import {
  grantStudioAccess,
  isEmail,
  listExaltoUsers,
  normalizeEmail,
  revokeStudioAccess,
  useStudioAccess,
  type ExaltoUser,
  type StudioAccess,
} from "@/lib/studio-access"

/** "studio" = Hymn Studio only (no team role); the others also invite them to the team with that role. */
type AccessRole = "studio" | InviteRole
const ROLE_OPTIONS: { value: AccessRole; label: string; desc: string }[] = [
  { value: "studio", label: "Studio only", desc: "Can use Hymn Studio but can't upload to Exalto." },
  { value: "composer", label: "Composer", desc: "Creates their own hymnals and uploads and manages only their own hymns." },
  { value: "editor", label: "Editor", desc: "Can upload from Hymn Studio and edit hymns, hymnals and featured content." },
  { value: "moderator", label: "Moderator", desc: "Handles reports, users and composer requests. Can't upload." },
  { value: "admin", label: "Admin", desc: "Everything except the owner role, including uploading from Hymn Studio." },
]
const ROLE_LABEL: Record<string, string> = { composer: "Composer", owner: "Owner", admin: "Admin", editor: "Editor", moderator: "Moderator" }

export function StudioAccessPage() {
  const { data, loading, error } = useStudioAccess()
  const { role } = useAuth()
  const isOwner = canManageTeam(role)
  const [email, setEmail] = useState("")
  const [note, setNote] = useState("")
  const [newRole, setNewRole] = useState<AccessRole>("studio")
  const members = useMembers()
  const memberRole = new Map(members.data.map((m) => [m.email, m]))
  const [busy, setBusy] = useState(false)
  const [toRemove, setToRemove] = useState<StudioAccess | null>(null)

  const clean = normalizeEmail(email)
  const exists = data.some((d) => d.email === clean)

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      // Team role first: the server checks it (owners/admins only, never the owner role), so a refusal adds nothing.
      const status = newRole === "studio" ? null : await inviteMember(clean, newRole)
      await grantStudioAccess(clean, note)
      const label = ROLE_OPTIONS.find((o) => o.value === newRole)!.label
      toast.success(
        status === null
          ? `${clean} can now use Hymn Studio.`
          : status === "active"
            ? `${clean} can now use Hymn Studio and is now ${label}.`
            : `${clean} can now use Hymn Studio and becomes ${label} when they first sign in.`,
      )
      setEmail("")
      setNote("")
      setNewRole("studio")
    } catch (err) {
      toast.error(`Couldn't add: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!toRemove) return
    try {
      await revokeStudioAccess(toRemove.email)
      toast.success(`${toRemove.email} can no longer use Hymn Studio.`)
    } catch (err) {
      toast.error(`Couldn't remove: ${(err as Error).message}`)
    } finally {
      setToRemove(null)
    }
  }

  return (
    <Page
      crumbs={[{ label: "System" }, { label: "Studio access" }]}
      title="Studio access"
      description="Who can sign in to Hymn Studio, the desktop app for converting hymn slides. Owners, admins and editors can always use it."
    >
      {isOwner ? (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3 rounded-lg border p-4">
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Google email</span>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" className="w-72" required />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Note <span className="font-normal text-muted-foreground">(optional)</span></span>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Music team" className="w-56" maxLength={80} />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Role</span>
            <Select value={newRole} onValueChange={(v) => setNewRole(v as AccessRole)}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ROLE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          <Button type="submit" disabled={busy || !isEmail(clean) || exists}>{exists ? "Already added" : "Give access"}</Button>
          <p className="basis-full text-xs text-muted-foreground">
            {ROLE_OPTIONS.find((o) => o.value === newRole)!.desc} They sign in to Hymn Studio with this Google account. Removing someone locks the app for them the next time it checks (right away if it's open and online).
          </p>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">Only owners and admins can change who has access.</p>
      )}

      {error && <p className="text-sm text-destructive">Couldn't load the list: {error.message}</p>}

      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Note</TableHead>
              <TableHead>Added by</TableHead>
              <TableHead>Added</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading &&
              Array.from({ length: 3 }, (_, i) => (
                <TableRow key={i}><TableCell colSpan={6}><Skeleton className="h-8" /></TableCell></TableRow>
              ))}
            {!loading && data.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">Nobody yet besides owners, admins and editors.</TableCell>
              </TableRow>
            )}
            {data.map((d) => (
              <TableRow key={d.email}>
                <TableCell className="font-medium">{d.email}</TableCell>
                <TableCell className="text-muted-foreground">
                  {(() => {
                    const m = memberRole.get(d.email)
                    if (!m) return "Studio only"
                    return `${ROLE_LABEL[m.role] ?? m.role}${m.status === "invited" ? " (invited)" : ""}`
                  })()}
                </TableCell>
                <TableCell className="text-muted-foreground">{d.note ?? "—"}</TableCell>
                <TableCell className="text-muted-foreground">{d.addedByName ?? "—"}</TableCell>
                <TableCell className="text-muted-foreground">{formatWhen(d.addedAt)}</TableCell>
                <TableCell>
                  {isOwner && (
                    <Button variant="ghost" size="icon" aria-label={`Remove ${d.email}`} onClick={() => setToRemove(d)}>
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {isOwner && <ExaltoUsers onList={new Set(data.map((d) => d.email))} />}

      <Dialog open={Boolean(toRemove)} onOpenChange={(o) => !o && setToRemove(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {toRemove?.email}?</DialogTitle>
            <DialogDescription>They won't be able to use Hymn Studio. Hymns they already uploaded stay as they are.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button variant="destructive" onClick={() => void remove()}>Remove access</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  )
}

const ACCESS_LABEL: Record<NonNullable<ExaltoUser["access"]>, string> = { role: "Team role", composer: "Composer", list: "On the list" }
const SHOW = 100

/** Every Exalto account, searchable by name, @handle or email, with a one-click "Give access" for those who can't use Studio yet. */
function ExaltoUsers({ onList }: { onList: Set<string> }) {
  const [users, setUsers] = useState<ExaltoUser[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [show, setShow] = useState<"all" | "with" | "without">("all")
  const [granting, setGranting] = useState<string | null>(null)

  useEffect(() => {
    listExaltoUsers()
      .then(setUsers)
      .catch((err) => setLoadError((err as Error).message))
  }, [])

  // The access list above is live; an account added there (or here) counts as "On the list" right away.
  const withAccess = (u: ExaltoUser) => u.access ?? (u.email && onList.has(u.email) ? "list" : null)

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^@/, "")
    return (users ?? []).filter((u) => {
      const access = u.access ?? (u.email && onList.has(u.email) ? "list" : null)
      if (show === "with" && !access) return false
      if (show === "without" && access) return false
      if (!q) return true
      return u.name.toLowerCase().includes(q) || u.handle.toLowerCase().includes(q) || (u.email ?? "").includes(q)
    })
  }, [users, search, show, onList])

  const give = async (u: ExaltoUser) => {
    if (!u.email) return
    setGranting(u.uid)
    try {
      await grantStudioAccess(u.email, "")
      toast.success(`${u.name || u.email} can now use Hymn Studio.`)
    } catch (err) {
      toast.error(`Couldn't add: ${(err as Error).message}`)
    } finally {
      setGranting(null)
    }
  }

  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-base font-semibold">Exalto users</h2>
        <p className="text-sm text-muted-foreground">Everyone with an Exalto account. Find someone and give them Studio access without typing their email.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, @handle or email"
            aria-label="Search Exalto users"
            className="w-80 pl-8"
          />
        </div>
        <Select value={show} onValueChange={(v) => setShow(v as typeof show)}>
          <SelectTrigger className="w-48" aria-label="Filter by Studio access"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everyone</SelectItem>
            <SelectItem value="without">Can't use Studio</SelectItem>
            <SelectItem value="with">Can use Studio</SelectItem>
          </SelectContent>
        </Select>
        {users && (
          <span className="text-sm text-muted-foreground">
            {rows.length === users.length ? `${users.length} accounts` : `${rows.length} of ${users.length} accounts`}
          </span>
        )}
      </div>

      {loadError && <p className="text-sm text-destructive">Couldn't load Exalto users: {loadError}</p>}

      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Hymn Studio</TableHead>
              <TableHead className="w-32" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {!users && !loadError &&
              Array.from({ length: 4 }, (_, i) => (
                <TableRow key={i}><TableCell colSpan={4}><Skeleton className="h-8" /></TableCell></TableRow>
              ))}
            {users && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="h-20 text-center text-muted-foreground">No accounts match.</TableCell>
              </TableRow>
            )}
            {rows.slice(0, SHOW).map((u) => {
              const access = withAccess(u)
              return (
                <TableRow key={u.uid}>
                  <TableCell>
                    <div className="font-medium">{u.name || "Unnamed"}</div>
                    {u.handle && <div className="text-xs text-muted-foreground">@{u.handle}</div>}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {u.email ?? "—"}
                    {u.email && !u.verified && <Badge variant="outline" className="ml-2">Not verified</Badge>}
                  </TableCell>
                  <TableCell>
                    {access ? <Badge variant="secondary">{ACCESS_LABEL[access]}</Badge> : <span className="text-muted-foreground">No</span>}
                  </TableCell>
                  <TableCell className="text-right">
                    {!access && u.email && (
                      <Button size="sm" variant="outline" disabled={granting === u.uid} onClick={() => void give(u)}>
                        {granting === u.uid ? "Adding…" : "Give access"}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      {rows.length > SHOW && <p className="text-xs text-muted-foreground">Showing the newest {SHOW}. Search to find someone else.</p>}
    </section>
  )
}
