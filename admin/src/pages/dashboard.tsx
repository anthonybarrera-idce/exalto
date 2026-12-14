import { AlertCircle, BookOpen, Heart, Inbox, RefreshCw, UserCheck, Users } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Link } from "react-router"
import { toast } from "sonner"

import { Page } from "@/components/admin-layout"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { canManageTeam, useAuth } from "@/lib/auth"
import { formatWhen } from "@/lib/format"
import { useHymnals } from "@/lib/hymnals"
import { useAuditLog } from "@/lib/hymns"
import { useFeatures } from "@/lib/features"
import { useDashboardStats, useHymnalCounts, type DailyStat, type WeekCount } from "@/lib/stats"
import { recountLikes, useMostLiked, useTopHymns, type UsageKind, type UsageRange } from "@/lib/usage"
import type { HymnStatus } from "@/lib/types"

const fmt = new Intl.NumberFormat("en")
const plural = (n: number, word: string) => `${fmt.format(n)} ${word}${n === 1 ? "" : "s"}`
const shortDate =(d: Date) => d.toLocaleDateString("en", { month: "short", day: "numeric" })

function Stat({ label, value, hint, icon: Icon, loading, to }: { label: string; value: number | undefined; hint: ReactNode; icon: typeof BookOpen; loading: boolean; to?: string }) {
  const body = (
    <Card className={to ? "h-full transition-colors hover:bg-muted/40" : "h-full"}>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardDescription className="font-medium">{label}</CardDescription>
        <Icon className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        {loading || value === undefined ? <Skeleton className="h-8 w-16" /> : <div className="text-3xl font-bold tracking-tight tabular-nums">{fmt.format(value)}</div>}
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  )
  return to ? <Link to={to}>{body}</Link> : body
}

/** Single-series weekly columns with a hover readout; the newest week is on the right. */
function WeekBars({ data, noun }: { data: WeekCount[]; noun: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((d) => d.value))
  const total = data.reduce((a, d) => a + d.value, 0)
  const shown = hover ?? data.length - 1
  return (
    <div>
      <p className="mb-3 text-sm text-muted-foreground" aria-live="polite">
        <span className="font-medium text-foreground tabular-nums">{fmt.format(data[shown]?.value ?? 0)}</span> {noun} in the week of {data[shown] ? shortDate(data[shown].start) : ""}
        <span className="mx-1.5">·</span>
        {fmt.format(total)} in {data.length} weeks
      </p>
      <div className="relative flex h-36 items-end gap-0.5 border-b border-border" onMouseLeave={() => setHover(null)}>
        <span className="pointer-events-none absolute -top-1 left-0 text-[11px] text-muted-foreground tabular-nums">{fmt.format(max)}</span>
        <div className="pointer-events-none absolute inset-x-0 top-2 border-t border-dashed border-border" />
        {data.map((d, i) => (
          <button
            key={d.start.toISOString()}
            type="button"
            aria-label={`Week of ${shortDate(d.start)}: ${d.value} ${noun}`}
            className="flex h-full flex-1 items-end outline-none"
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
          >
            <div
              className={`mx-auto w-full max-w-7 rounded-t-[4px] ${i === shown ? "bg-primary" : "bg-primary/45"}`}
              style={{ height: d.value ? `calc(${(d.value / max) * 100}% - 8px)` : 0, minHeight: d.value ? 3 : 0 }}
            />
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">
        <span>{data[0] && shortDate(data[0].start)}</span>
        <span>This week</span>
      </div>
    </div>
  )
}

/** Daily line of accounts active in the last 30 days, from the nightly `stats` docs, with a crosshair readout. */
function ActiveLine({ data }: { data: DailyStat[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 600
  const H = 150
  const max = Math.max(1, ...data.map((d) => d.active30))
  const x = (i: number) => (data.length === 1 ? W / 2 : (i / (data.length - 1)) * W)
  const y = (v: number) => H - 4 - (v / max) * (H - 16)
  const points = data.map((d, i) => `${x(i)},${y(d.active30)}`).join(" ")
  const idx = hover ?? data.length - 1
  const shown = data[idx]
  const at = (date: string) => shortDate(new Date(`${date}T12:00:00`))
  return (
    <div>
      <p className="mb-3 text-sm text-muted-foreground" aria-live="polite">
        {at(shown.date)}: <span className="font-medium text-foreground tabular-nums">{fmt.format(shown.active30)}</span> active in 30 days
        <span className="mx-1.5">·</span>
        {fmt.format(shown.active7)} in 7 days<span className="mx-1.5">·</span>
        {fmt.format(shown.users)} accounts
      </p>
      <div className="relative">
        <span className="pointer-events-none absolute -top-1 left-0 text-[11px] text-muted-foreground tabular-nums">{fmt.format(max)}</span>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="h-36 w-full overflow-visible border-b border-border"
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setHover(Math.min(data.length - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (data.length - 1)))))
          }}
          onMouseLeave={() => setHover(null)}
          role="img"
          aria-label={`Accounts active in the last 30 days, daily from ${at(data[0].date)} to ${at(data[data.length - 1].date)}`}
        >
          <line x1={0} x2={W} y1={y(max)} y2={y(max)} className="stroke-border" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          <polyline points={points} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="stroke-muted-foreground" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        </svg>
        {/* Marker drawn in HTML so it stays round when the SVG stretches. */}
        <span
          className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary"
          style={{ left: `${(x(idx) / W) * 100}%`, top: `${(y(shown.active30) / H) * 100}%` }}
        />
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">
        <span>{at(data[0].date)}</span>
        <span>{at(data[data.length - 1].date)}</span>
      </div>
    </div>
  )
}

/** Labelled horizontal bars, values on the right; for small category breakdowns. */
function RowBars({ rows }: { rows: { label: ReactNode; value: number; key: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <div key={r.key} className="grid grid-cols-[minmax(0,9rem)_1fr_3rem] items-center gap-3 text-sm">
          <span className="truncate">{r.label}</span>
          <div className="h-2 rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value ? 4 : 0 }} />
          </div>
          <span className="text-right tabular-nums text-muted-foreground">{fmt.format(r.value)}</span>
        </div>
      ))}
    </div>
  )
}

const STATUS_LABEL: Record<HymnStatus, string> = { published: "Published", draft: "Draft", review: "Needs review", hidden: "Hidden" }

function Row({ label, value, to }: { label: string; value: number | undefined; to?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-sm">
      {to ? (
        <Link to={to} className="underline-offset-4 hover:underline">
          {label}
        </Link>
      ) : (
        <span>{label}</span>
      )}
      {value === undefined ? <Skeleton className="h-4 w-8" /> : <span className="font-medium tabular-nums">{fmt.format(value)}</span>}
    </div>
  )
}

const KIND_LABEL: Record<UsageKind, string> = { plays: "Played", views: "Opened", favorites: "Favorited" }
const RANGE_LABEL: Record<UsageRange, string> = { "7": "7 days", "30": "30 days", all: "All time" }

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Record<T, string>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border p-0.5">
      {(Object.keys(options) as T[]).map((k) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={k === value}
          onClick={() => onChange(k)}
          className={`rounded-[5px] px-2.5 py-1 text-xs font-medium transition-colors ${k === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          {options[k]}
        </button>
      ))}
    </div>
  )
}

/** Most played, opened and favorited hymns, from the anonymous hymn counters (lib/usage.ts). */
function TopHymnsCard({ version }: { version: number }) {
  const features = useFeatures()
  const top = useTopHymns(version)
  const [kind, setKind] = useState<UsageKind>("plays")
  const [range, setRange] = useState<UsageRange>("7")
  const on = features.data.usageCounters.on
  const rows = top.data?.top[range][kind] ?? []
  return (
    <Card>
      <CardHeader>
        <CardTitle>Top hymns</CardTitle>
        <CardDescription>
          {features.loading ? "…" : on ? "Counted in the app and web app without saying who. Days are UTC." : "Hymn counters are off, so nothing new is counted."}{" "}
          <Link to="/features" className="underline underline-offset-4">
            {on ? "Switch" : "Turn on"} in Features
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {/* Below the header, not in CardAction: in a half-width card the two controls squeezed the title into a narrow column. */}
        <div className="flex flex-wrap gap-2">
          <Segmented label="What to rank by" value={kind} options={KIND_LABEL} onChange={setKind} />
          <Segmented label="Time range" value={range} options={RANGE_LABEL} onChange={setRange} />
        </div>
        {top.error ? (
          <p className="text-sm text-muted-foreground">The counters aren't readable yet. They start once the new rules are deployed.</p>
        ) : !top.data ? (
          <Skeleton className="h-40" />
        ) : rows.length === 0 ? (
          <p className="flex h-28 items-center justify-center rounded-md border border-dashed px-6 text-center text-sm text-muted-foreground">
            {on ? `No hymns ${KIND_LABEL[kind].toLowerCase()} in this range yet.` : "Nothing counted yet. Turn on Hymn counters in Features to start."}
          </p>
        ) : (
          <ol className="flex flex-col gap-2.5">
            {rows.map((r, i) => (
              <li key={r.id} className="grid grid-cols-[1.5rem_minmax(0,14rem)_1fr_3.5rem] items-center gap-3 text-sm">
                <span className="text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                <Link to={`/hymns/${r.id}`} className="truncate underline-offset-4 hover:underline">
                  {top.data!.titles[r.id] ?? "Removed hymn"}
                </Link>
                <div className="h-2 rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${(r.count / rows[0].count) * 100}%`, minWidth: 4 }} />
                </div>
                <span className="text-right tabular-nums text-muted-foreground">{fmt.format(r.count)}</span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}

/** Hymns liked on the most signed-in accounts (lib/usage.ts useMostLiked). */
function MostLikedCard({ version }: { version: number }) {
  const [recounted, setRecounted] = useState(0)
  const [recounting, setRecounting] = useState(false)
  const liked = useMostLiked(version + recounted)
  const { role } = useAuth()
  const rows = liked.data?.rows ?? []
  const recount = async () => {
    setRecounting(true)
    try {
      const r = await recountLikes()
      toast.success(`Likes recounted on ${plural(r.accounts, "account")}.`)
      setRecounted((n) => n + 1)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setRecounting(false)
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Heart className="size-4 text-muted-foreground" /> Most liked hymns
        </CardTitle>
        <CardDescription>
          {liked.data
            ? `Likes saved on ${plural(liked.data.accounts, "account")}. Guests' likes stay on their phone and aren't counted.`
            : "Likes saved on signed-in accounts."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {liked.error ? (
          <p className="text-sm text-muted-foreground">Couldn't load likes: {liked.error.message}</p>
        ) : liked.data === undefined ? (
          <Skeleton className="h-40" />
        ) : liked.data === null ? (
          <div className="flex h-28 flex-col items-center justify-center gap-3 rounded-md border border-dashed px-6 text-center text-sm text-muted-foreground">
            Likes haven't been counted yet.
            {canManageTeam(role) && (
              <Button variant="outline" size="sm" disabled={recounting} onClick={recount}>
                <RefreshCw className={recounting ? "animate-spin" : undefined} /> Count likes
              </Button>
            )}
          </div>
        ) : rows.length === 0 ? (
          <p className="flex h-28 items-center justify-center rounded-md border border-dashed px-6 text-center text-sm text-muted-foreground">
            No liked hymns on accounts yet.
          </p>
        ) : (
          <ol className="flex flex-col gap-2.5">
            {rows.map((r, i) => (
              <li key={r.id} className="grid grid-cols-[1.5rem_minmax(0,14rem)_1fr_3.5rem] items-center gap-3 text-sm">
                <span className="text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                <Link to={`/hymns/${r.id}`} className="truncate underline-offset-4 hover:underline">
                  {liked.data!.titles[r.id] ?? "Removed hymn"}
                </Link>
                <div className="h-2 rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${(r.count / rows[0].count) * 100}%`, minWidth: 4 }} />
                </div>
                <span className="text-right tabular-nums text-muted-foreground">{fmt.format(r.count)}</span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}

export function DashboardPage() {
  const stats = useDashboardStats()
  const hymnals = useHymnals()
  const [version, setVersion] = useState(0)
  const byHymnal = useHymnalCounts(
    hymnals.map((h) => h.id),
    version,
  )
  const audit = useAuditLog(8)
  const s = stats.data
  const loading = stats.loading && !s

  return (
    <Page
      crumbs={[{ label: "Overview" }, { label: "Dashboard" }]}
      title="Dashboard"
      description="How Exalto is doing. Counts only; people are on the Users page."
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            stats.refresh()
            setVersion((v) => v + 1)
          }}
          disabled={stats.loading}
        >
          <RefreshCw className={stats.loading ? "animate-spin" : ""} />
          {stats.loadedAt ? `Updated ${stats.loadedAt.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })}` : "Refresh"}
        </Button>
      }
    >
      {stats.error && (
        <Card className="border-destructive/50">
          <CardContent className="flex items-center gap-2 text-sm text-destructive">
            <AlertCircle className="size-4" /> Couldn't load the numbers: {stats.error.message}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Published hymns" value={s?.byStatus.published} hint={s ? `of ${fmt.format(s.hymnsTotal)} hymns · ${fmt.format(s.hymnsWithRecordings)} with audio` : "…"} icon={BookOpen} loading={loading} to="/hymns" />
        <Stat label="Accounts" value={s?.usersTotal} hint={s ? `${fmt.format(s.new30)} new in the last 30 days` : "…"} icon={Users} loading={loading} />
        <Stat label="Active in 7 days" value={s?.active7} hint={s ? `${fmt.format(s.active30)} in 30 days · signed-in only` : "…"} icon={UserCheck} loading={loading} />
        <Stat
          label="Waiting on the team"
          value={s ? s.byStatus.review + s.pendingComposerRequests : undefined}
          hint={s ? `${plural(s.byStatus.review, "hymn")} to review · ${plural(s.pendingComposerRequests, "composer request")}` : "…"}
          icon={Inbox}
          loading={loading}
          to={s && s.pendingComposerRequests > 0 && s.byStatus.review === 0 ? "/composer-requests" : "/hymns"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>New accounts</CardTitle>
            <CardDescription>Accounts created each week</CardDescription>
          </CardHeader>
          <CardContent>{s ? <WeekBars data={s.newUsersPerWeek} noun="new" /> : <Skeleton className="h-44" />}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Hymns added</CardTitle>
            <CardDescription>New hymns each week, from Studio, the app and the admin</CardDescription>
          </CardHeader>
          <CardContent>{s ? <WeekBars data={s.newHymnsPerWeek} noun="added" /> : <Skeleton className="h-44" />}</CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Active accounts</CardTitle>
            <CardDescription>Signed-in people who opened an Exalto app in the last 30 days, recorded each night</CardDescription>
          </CardHeader>
          <CardContent>
            {!s ? (
              <Skeleton className="h-44" />
            ) : s.daily && s.daily.length >= 2 ? (
              <ActiveLine data={s.daily} />
            ) : (
              <p className="flex h-44 items-center justify-center rounded-md border border-dashed px-6 text-center text-sm text-muted-foreground">
                {s.daily === null
                  ? "The daily history isn't readable yet. It starts once the dailyStats function and the new rules are deployed."
                  : "The line appears after two nights of history. One point is saved each night at 3 a.m. (Chicago)."}
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Hymns</CardTitle>
            <CardDescription>By hymnal and by status</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {byHymnal ? (
              <RowBars rows={hymnals.map((h) => ({ key: h.id, label: h.name, value: byHymnal[h.id] ?? 0 }))} />
            ) : (
              <Skeleton className="h-20" />
            )}
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 border-t pt-3 sm:grid-cols-4">
              {(Object.keys(STATUS_LABEL) as HymnStatus[]).map((k) => (
                <div key={k}>
                  <div className="text-xs text-muted-foreground">{STATUS_LABEL[k]}</div>
                  {s ? <div className="text-lg font-semibold tabular-nums">{fmt.format(s.byStatus[k])}</div> : <Skeleton className="mt-1 h-6 w-10" />}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <TopHymnsCard version={version} />
        <MostLikedCard version={version} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>People and access</CardTitle>
            <CardDescription>Roles and lists</CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            <Row label="Composers" value={s?.composers} to="/users" />
            <Row label="Team (owners, admins, editors, moderators)" value={s?.team} to="/settings" />
            <Row label="Hymn Studio access list" value={s?.studioAccess} to="/studio-access" />
            <Row label="Pending composer requests" value={s?.pendingComposerRequests} to="/composer-requests" />
            <Row label="Recordings on hymns" value={s?.recordings} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Waiting for review</CardTitle>
            <CardDescription>Hymns that aren't live yet</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {!s && <Skeleton className="h-16" />}
            {s && s.reviewQueue.length === 0 && <p className="text-sm text-muted-foreground">Nothing waiting. New uploads show up here.</p>}
            {s?.reviewQueue.map((h) => (
              <div key={h.id} className="flex items-center gap-3">
                <BookOpen className="size-4 shrink-0 text-muted-foreground" />
                <span className="flex-1 truncate font-medium">{h.title}</span>
                <Button size="sm" variant="outline" asChild>
                  <Link to={`/hymns/${h.id}`}>Review</Link>
                </Button>
              </div>
            ))}
            {s && s.byStatus.review > s.reviewQueue.length && (
              <Link to="/hymns" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
                {s.byStatus.review - s.reviewQueue.length} more on the Hymns page
              </Link>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent admin activity</CardTitle>
            <CardDescription>{s ? `${fmt.format(s.adminChanges30)} changes in the last 30 days` : "From the audit log"}</CardDescription>
            <CardAction>
              <Button size="sm" variant="ghost" asChild>
                <Link to="/audit-log">All</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {audit.loading && <Skeleton className="h-16" />}
            {!audit.loading && audit.data.length === 0 && <p className="text-sm text-muted-foreground">No changes yet.</p>}
            {audit.data.map((e) => (
              <div key={e.id} className="flex items-baseline gap-3 text-sm">
                <span className="shrink-0 font-medium">{e.actorName}</span>
                <span className="flex-1 truncate text-muted-foreground">
                  {e.action} {e.target}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatWhen(e.at)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </Page>
  )
}
