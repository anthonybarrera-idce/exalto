import { CalendarClock, Check, ChevronsUpDown, FlaskConical, Loader2, Send, Sparkles, X } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import { Page } from "@/components/admin-layout"
import { Badge } from "@/components/ui/badge"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { canManageTeam, useAuth } from "@/lib/auth"
import { cn } from "@/lib/utils"
import { useFeatures } from "@/lib/features"
import { formatWhen } from "@/lib/format"
import { hymnNumberText } from "@/lib/hymn-number"
import { hymnalName, useHymnals } from "@/lib/hymnals"
import { useHymns } from "@/lib/hymns"
import { cancelPush, sendPush, usePushHistory, useScheduledPushes, type PushInput, type PushSend } from "@/lib/push"
import { fillTemplate, PUSH_TEMPLATES, templatesAbout, unfilled, type PushSubject } from "@/lib/push-templates"

type Target = "me" | "testers" | "all"

const TITLE_MAX = 65
const BODY_MAX = 240
const MAX_AHEAD_MS = 90 * 24 * 60 * 60 * 1000
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

const whenFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
const formatAt = (ms: number) => whenFormat.format(new Date(ms))

/** `<input type="datetime-local">` value for tomorrow at 9:00 in this browser's time zone. */
function tomorrowAtNine() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(9, 0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`
}

/**
 * Community → Notifications: an announcement to every phone with Exalto's announcements on (iOS and Android; the
 * web app doesn't get them). Spanish is required; phones set to English get the English text when it's written.
 * Owners and admins send; everyone on the team sees the history.
 */
export function NotificationsPage() {
  const { role } = useAuth()
  const canSend = canManageTeam(role)
  const { data: hymns } = useHymns()
  const hymnals = useHymnals()
  const scheduled = useScheduledPushes()
  const sends = usePushHistory()
  const features = useFeatures()

  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [titleEn, setTitleEn] = useState("")
  const [bodyEn, setBodyEn] = useState("")
  const [hymnId, setHymnId] = useState<string | null>(null)
  const [hymnOpen, setHymnOpen] = useState(false)
  const [hymnalId, setHymnalId] = useState<string | null>(null)
  const [subject, setSubject] = useState<PushSubject>("hymn")
  const [templateId, setTemplateId] = useState("")
  const [enOpen, setEnOpen] = useState(false)
  /** Who the open confirmation is for. */
  const [confirming, setConfirming] = useState<"testers" | "all" | null>(null)
  const [busy, setBusy] = useState<Target | null>(null)
  const [when, setWhen] = useState<"now" | "later">("now")
  const [at, setAt] = useState(tomorrowAtNine)
  // "Now" for checking the picked time, refreshed every 30 s while scheduling.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (when !== "later") return
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [when])

  // Only published hymns: the app can't open anything else.
  const hymnOptions = useMemo(
    () =>
      hymns
        .filter((h) => h.status === "published")
        .map((h) => {
          const n = hymnNumberText(h)
          return { id: h.id, title: h.title, label: `${n ? `${n} · ` : ""}${h.title} (${hymnalName(h.hymnalId)})` }
        }),
    [hymns],
  )
  const hymn = hymnId ? hymnOptions.find((o) => o.id === hymnId) ?? null : null
  const hymnal = hymnalId ? hymnals.find((h) => h.id === hymnalId) ?? null : null
  const enPartial = Boolean(titleEn.trim()) !== Boolean(bodyEn.trim())
  // datetime-local values are read in this browser's time zone.
  const atMs = when === "later" ? new Date(at).getTime() : null
  const atInvalid = atMs !== null && (!Number.isFinite(atMs) || atMs < now + 60 * 1000 || atMs > now + MAX_AHEAD_MS)
  const placeholder = unfilled(title, body, titleEn, bodyEn)
  const tooLong = title.trim().length > TITLE_MAX || titleEn.trim().length > TITLE_MAX || body.trim().length > BODY_MAX || bodyEn.trim().length > BODY_MAX
  const ready = canSend && Boolean(title.trim() && body.trim()) && !enPartial && !placeholder && !tooLong

  /**
   * Writes the Spanish and English text from a template and the picked hymn or hymnal. Runs on every pick, so it
   * replaces what was typed; edit the text after choosing.
   */
  const compose = (id: string, names: { hymn?: string | null; hymnal?: string | null }) => {
    const t = PUSH_TEMPLATES.find((x) => x.id === id)
    setTemplateId(id)
    if (!t) return
    const fill = (text: string) => fillTemplate(text, names)
    setTitle(fill(t.title))
    setBody(fill(t.body))
    setTitleEn(fill(t.titleEn))
    setBodyEn(fill(t.bodyEn))
    setEnOpen(true)
  }

  /** Hymn, hymnal or other: starts from that kind's first template, with nothing picked yet. */
  const pickSubject = (next: PushSubject) => {
    if (next === subject) return
    setSubject(next)
    setHymnId(null)
    setHymnalId(null)
    const first = templatesAbout(next)[0]
    if (first) compose(first.id, {})
    else setTemplateId("")
  }

  const pickTemplate = (id: string) => compose(id, { hymn: hymn?.title, hymnal: hymnal?.name })

  /** About a hymn, picking it writes the text (from the New hymn template if none is chosen) and makes it open on tap. */
  const pickHymn = (id: string | null) => {
    setHymnId(id)
    setHymnOpen(false)
    const picked = id ? hymnOptions.find((o) => o.id === id) : null
    if (!picked || subject !== "hymn") return
    compose(templateId || templatesAbout("hymn")[0].id, { hymn: picked.title })
  }

  const pickHymnal = (id: string) => {
    setHymnalId(id)
    const picked = hymnals.find((h) => h.id === id)
    if (picked) compose(templateId || templatesAbout("hymnal")[0].id, { hymnal: picked.name })
  }

  const input = (target: Target): PushInput => ({
    title: title.trim(),
    body: body.trim(),
    titleEn: titleEn.trim() || undefined,
    bodyEn: bodyEn.trim() || undefined,
    hymnId: hymn?.id ?? null,
    hymnalId: subject === "hymnal" ? hymnal?.id ?? null : null,
    onlyMe: target === "me",
    toTesters: target === "testers",
    // Tests (to me or to testers) always go out right away.
    sendAt: target === "all" && atMs !== null ? atMs : undefined,
  })

  const send = async (target: Target) => {
    setBusy(target)
    try {
      const r = await sendPush(input(target))
      const devices = `${r.sent} device${r.sent === 1 ? "" : "s"}`
      const extra = r.failed ? ` ${r.failed} couldn't be reached.` : ""
      if (r.scheduled) toast.success(`Scheduled for ${formatAt(atMs!)}.`)
      else if (target === "me") toast.success(`Sent to your ${devices}.${extra}`)
      else if (target === "testers") toast.success(`Sent to testers on ${devices}.${extra}`)
      else toast.success(`Sent to ${devices}.${extra}`)
      setConfirming(null)
      if (target === "all") {
        setTitle("")
        setBody("")
        setTitleEn("")
        setBodyEn("")
        setHymnId(null)
        setHymnalId(null)
        setTemplateId(templatesAbout(subject)[0]?.id ?? "")
        setWhen("now")
      }
    } catch (err) {
      toast.error(`Couldn't send it: ${(err as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Page
      crumbs={[{ label: "Community" }, { label: "Notifications" }]}
      title="Notifications"
      description="Send an announcement to every phone that has Exalto's announcements turned on (iPhone and Android; not the web app). People turn them on or off in the app's Settings."
    >
      {!canSend && <p className="text-sm text-muted-foreground">Only owners and admins can send notifications.</p>}

      {!features.loading && (
        <p className="flex max-w-2xl items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
          <Sparkles className="mt-0.5 size-4 shrink-0" />
          <span>
            When a hymn is published, a &ldquo;New hymn&rdquo; notification goes out automatically within 5 minutes,{" "}
            {features.data.newHymnPush.on
              ? "to everyone with announcements on."
              : "for now only to testers with early access to New hymn notifications."}{" "}
            Change it in System → Features.
          </span>
        </p>
      )}

      <div className="grid max-w-2xl gap-5 rounded-lg border p-5">
        <div className="grid gap-2">
          <Label>What is it about?</Label>
          <div className="inline-flex w-fit rounded-lg bg-muted p-[3px]" role="radiogroup" aria-label="What is it about?">
            {(["hymn", "hymnal", "other"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={subject === k}
                disabled={!canSend}
                onClick={() => pickSubject(k)}
                className={`rounded-md px-3 py-1 text-sm font-medium ${subject === k ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}
              >
                {k === "hymn" ? "A hymn" : k === "hymnal" ? "A hymnal" : "Something else"}
              </button>
            ))}
          </div>
        </div>

        {subject === "hymn" && (
          <div className="grid gap-2">
            <Label htmlFor="push-hymn">Hymn</Label>
            <div className="flex items-center gap-2">
              <Popover open={hymnOpen} onOpenChange={setHymnOpen}>
                <PopoverTrigger asChild>
                  <Button
                    id="push-hymn"
                    variant="outline"
                    role="combobox"
                    aria-expanded={hymnOpen}
                    disabled={!canSend}
                    className="w-full max-w-md justify-between font-normal"
                  >
                    <span className={cn("truncate", !hymn && "text-muted-foreground")}>{hymn ? hymn.label : "Choose a hymn"}</span>
                    <ChevronsUpDown className="opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-(--radix-popover-trigger-width) min-w-80 p-0" align="start">
                  <Command>
                    <CommandInput placeholder="Search by number, title or hymnal" />
                    <CommandList>
                      <CommandEmpty>No published hymn matches.</CommandEmpty>
                      <CommandGroup>
                        {hymnOptions.map((o) => (
                          <CommandItem key={o.id} value={`${o.label} ${o.id}`} onSelect={() => pickHymn(o.id)}>
                            <Check className={cn(hymnId === o.id ? "opacity-100" : "opacity-0")} />
                            <span className="truncate">{o.label}</span>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
              {hymn && (
                <Button variant="ghost" size="icon" disabled={!canSend} onClick={() => pickHymn(null)} aria-label="Don't open a hymn">
                  <X />
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Its title goes into the text in both languages, and tapping the notification opens it.</p>
          </div>
        )}

        {subject === "hymnal" && (
          <div className="grid gap-2">
            <Label htmlFor="push-hymnal">Hymnal</Label>
            <Select value={hymnalId ?? ""} onValueChange={pickHymnal} disabled={!canSend}>
              <SelectTrigger id="push-hymnal" className="w-64">
                <SelectValue placeholder="Choose a hymnal" />
              </SelectTrigger>
              <SelectContent>
                {hymnals.map((h) => (
                  <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Its name goes into the text in both languages, and tapping the notification opens it (app 3.2 and later).</p>
          </div>
        )}

        <div className="grid gap-2">
          <Label htmlFor="push-template">Template</Label>
          <Select value={templateId} onValueChange={pickTemplate} disabled={!canSend}>
            <SelectTrigger id="push-template" className="w-64">
              <SelectValue placeholder="Write your own" />
            </SelectTrigger>
            <SelectContent>
              {templatesAbout(subject).map((t) => (
                <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Fills in the Spanish and English text. Edit it below before sending.</p>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="push-title">Title (Spanish)</Label>
          <Input id="push-title" value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} disabled={!canSend} placeholder="Nuevo himno" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="push-body">Message (Spanish)</Label>
          <Textarea id="push-body" value={body} maxLength={BODY_MAX} rows={3} onChange={(e) => setBody(e.target.value)} disabled={!canSend} />
          <p className="text-xs text-muted-foreground">{body.length}/{BODY_MAX}</p>
        </div>

        <details className="grid gap-4" open={enOpen} onToggle={(e) => setEnOpen(e.currentTarget.open)}>
          <summary className="cursor-pointer text-sm font-medium">English text (optional)</summary>
          <p className="mt-2 text-xs text-muted-foreground">Phones set to English get this instead. Leave both empty to send the Spanish text to everyone.</p>
          <div className="mt-3 grid gap-2">
            <Label htmlFor="push-title-en">Title (English)</Label>
            <Input id="push-title-en" value={titleEn} maxLength={TITLE_MAX} onChange={(e) => setTitleEn(e.target.value)} disabled={!canSend} />
          </div>
          <div className="mt-3 grid gap-2">
            <Label htmlFor="push-body-en">Message (English)</Label>
            <Textarea id="push-body-en" value={bodyEn} maxLength={BODY_MAX} rows={3} onChange={(e) => setBodyEn(e.target.value)} disabled={!canSend} />
          </div>
          {enPartial && <p className="mt-2 text-xs text-destructive">Write both the English title and message, or neither.</p>}
        </details>

        <div className="grid gap-2">
          <Label>When</Label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-muted p-[3px]" role="radiogroup" aria-label="When">
              {(["now", "later"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  role="radio"
                  aria-checked={when === w}
                  disabled={!canSend}
                  onClick={() => {
                    setNow(Date.now())
                    setWhen(w)
                  }}
                  className={`rounded-md px-3 py-1 text-sm font-medium ${when === w ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}
                >
                  {w === "now" ? "Now" : "Schedule"}
                </button>
              ))}
            </div>
            {when === "later" && (
              <Input type="datetime-local" value={at} onChange={(e) => {
                setNow(Date.now())
                setAt(e.target.value)
              }} disabled={!canSend} className="w-auto" aria-label="Date and time" />
            )}
          </div>
          {when === "later" && (
            <p className={`text-xs ${atInvalid ? "text-destructive" : "text-muted-foreground"}`}>
              {atInvalid
                ? "Pick a time from a minute to 90 days from now."
                : `Goes out within 5 minutes of ${formatAt(atMs!)} (${TIME_ZONE} time). You can cancel it until then.`}
            </p>
          )}
        </div>

        {placeholder && <p className="text-xs text-destructive">Replace {placeholder} before sending.</p>}
        {tooLong && <p className="text-xs text-destructive">Titles can be up to {TITLE_MAX} characters and messages up to {BODY_MAX}. Shorten the text.</p>}

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={!ready || busy !== null} onClick={() => send("me")}>
            {busy === "me" && <Loader2 className="animate-spin" />}
            Send to my devices
          </Button>
          <Button variant="outline" disabled={!ready || busy !== null} onClick={() => setConfirming("testers")}>
            <FlaskConical />
            Send to testers…
          </Button>
          <Button disabled={!ready || atInvalid || busy !== null} onClick={() => setConfirming("all")}>
            {when === "later" ? <CalendarClock /> : <Send />}
            {when === "later" ? "Schedule…" : "Send to everyone…"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Try it on your own phone first: sign in to the app with this account and turn on announcements in Settings. Tests (to you or to testers) always go out right away. Testers are the people listed under System → Features → Testers who are signed in with announcements on.</p>
      </div>

      {(scheduled.loading || scheduled.data.length > 0 || scheduled.error) && (
        <div className="max-w-2xl">
          <h2 className="mb-2 text-sm font-medium">Scheduled</h2>
          {scheduled.error && <p className="text-sm text-destructive">Couldn't load scheduled announcements: {scheduled.error.message}</p>}
          {scheduled.loading ? (
            <Skeleton className="h-16" />
          ) : (
            <div className="divide-y rounded-lg border">
              {scheduled.data.map((s) => (
                <ScheduledRow key={s.id} send={s} canCancel={canSend} />
              ))}
            </div>
          )}
        </div>
      )}

      <div className="max-w-2xl">
        <h2 className="mb-2 text-sm font-medium">Sent</h2>
        {sends.error && <p className="text-sm text-destructive">Couldn't load the history: {sends.error.message}</p>}
        {sends.loading ? (
          <Skeleton className="h-16" />
        ) : sends.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing sent yet.</p>
        ) : (
          <div className="divide-y rounded-lg border">
            {sends.data.map((s) => (
              <div key={s.id} className="grid gap-1 p-4">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{s.title}</span>
                  {s.onlyMe && <Badge variant="secondary">Test</Badge>}
                  {s.auto && <Badge variant="secondary">Automatic</Badge>}
                  {s.audience === "testers" && <Badge variant="outline">Testers only</Badge>}
                  {s.requested && <Badge variant="outline">Notify all app users</Badge>}
                  {s.status === "cancelled" && <Badge variant="outline">Cancelled</Badge>}
                  {s.status === "sending" && <Badge variant="secondary">Sending…</Badge>}
                </div>
                <p className="text-sm text-muted-foreground">{s.body}</p>
                <p className="text-xs text-muted-foreground">{historyLine(s)}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <Dialog open={confirming !== null} onOpenChange={(o) => busy === null && !o && setConfirming(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirming === "testers" ? "Send to testers?" : when === "later" ? "Schedule for everyone?" : "Send to everyone?"}</DialogTitle>
            <DialogDescription>
              {confirming === "testers"
                ? "Everyone on the testers list who is signed in on a phone with announcements on gets this now."
                : when === "later"
                ? `Every phone with announcements on gets this ${atMs ? formatAt(atMs) : ""}, and it shows in everyone's Updates inbox (the bell) in the app. You can cancel it until then.`
                : "Every phone with announcements on gets this now, and it shows in everyone's Updates inbox (the bell) in the app, notifications on or off. It can't be taken back."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1 rounded-md border p-3 text-sm">
            <span className="font-medium">{title.trim()}</span>
            <span className="text-muted-foreground">{body.trim()}</span>
            {titleEn.trim() && <span className="mt-2 text-xs text-muted-foreground">English: {titleEn.trim()}</span>}
            {hymn && <span className="mt-2 text-xs text-muted-foreground">Opens: {hymn.label}</span>}
            {!hymn && subject === "hymnal" && hymnal && <span className="mt-2 text-xs text-muted-foreground">Opens: {hymnal.name}</span>}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={busy !== null}>Cancel</Button>
            </DialogClose>
            <Button onClick={() => confirming && send(confirming)} disabled={busy !== null}>
              {(busy === "all" || busy === "testers") && <Loader2 className="animate-spin" />}
              {confirming === "all" && when === "later" ? "Schedule" : "Send"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  )
}

function historyLine(s: PushSend) {
  const wasScheduled = s.scheduledFor ? ` (scheduled for ${formatAt(s.scheduledFor.toMillis())})` : ""
  if (s.status === "cancelled") return `${s.createdByName}${wasScheduled} · cancelled${s.cancelledBy ? ` by ${s.cancelledBy}` : ""}`
  if (s.status === "sending") return `${s.createdByName}, ${formatWhen(s.createdAt)} · sending now`
  return [
    `${s.createdByName}, ${formatWhen(s.sentAt)}${wasScheduled}`,
    `${s.sent ?? 0} of ${s.devices ?? 0} delivered to Apple/Google`,
    s.removed ? `${s.removed} uninstalled, removed` : "",
    s.pendingReceipts ? "checking receipts" : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

/** A scheduled announcement, with Cancel for owners and admins. */
function ScheduledRow({ send: s, canCancel }: { send: PushSend; canCancel: boolean }) {
  const [busy, setBusy] = useState(false)
  const cancel = async () => {
    setBusy(true)
    try {
      await cancelPush(s.id)
      toast.success(`Cancelled "${s.title}".`)
    } catch (err) {
      toast.error(`Couldn't cancel it: ${(err as Error).message}`)
      setBusy(false)
    }
  }
  return (
    <div className="flex items-start gap-4 p-4">
      <div className="grid flex-1 gap-1">
        <span className="font-medium">{s.title}</span>
        <p className="text-sm text-muted-foreground">{s.body}</p>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CalendarClock className="size-3.5" />
          {s.scheduledFor ? formatAt(s.scheduledFor.toMillis()) : "…"} · by {s.createdByName}
        </p>
      </div>
      {canCancel && (
        <Button variant="outline" size="sm" disabled={busy} onClick={cancel}>
          {busy && <Loader2 className="animate-spin" />}
          Cancel
        </Button>
      )}
    </div>
  )
}
