import { Check, Loader2, RefreshCw, UserMinus, UserPlus, Users, X } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Modal } from "@/components/attach-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useLocale } from "@/hooks/use-locale"
import { useShared } from "@/hooks/use-shared"
import type { StudioPerson } from "@/lib/shared"
import type { Workflow } from "@/lib/studio"

/**
 * Share a project: start sharing it, add people by @handle or email, see who is in it, remove someone,
 * stop sharing (owner) or leave (member). Also where a hymn changed on both sides gets its answer.
 */
export function ShareDialog({ workflow, onClose }: { workflow: Workflow; onClose: () => void }) {
  const { t } = useLocale()
  const shared = useShared()
  const project = shared.projectOf(workflow.id)
  const owner = !!project && project.ownerUid === shared.uid
  const [who, setWho] = useState("")
  const [busy, setBusy] = useState<null | "share" | "add" | "end" | string>(null)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const conflicts = shared.conflicts.filter((c) => c.workflowId === workflow.id)
  // People who can open Studio, to pick from. Stays null (typing only) if the list can't be loaded.
  const [people, setPeople] = useState<StudioPerson[] | null>(null)
  const canPick = owner && shared.available
  useEffect(() => {
    if (!canPick) return
    let live = true
    shared.people().then((p) => live && setPeople(p), () => live && setPeople(null))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canPick])
  const memberUids = new Set(project?.members.map((m) => m.uid) ?? [])
  const query = who.trim().replace(/^@/, "").toLowerCase()
  const choices = (people ?? [])
    .filter((p) => !memberUids.has(p.uid))
    .filter((p) => !query || p.name.toLowerCase().includes(query) || p.handle.toLowerCase().includes(query))

  const fail = (e: unknown) => {
    const code = String((e as { code?: string })?.code ?? "")
    const text =
      code.endsWith("not-found") && busy === "add" ? t("share.notFound")
      : code.endsWith("resource-exhausted") ? t("share.full")
      : code.endsWith("permission-denied") || code.endsWith("functions/not-found") || code.endsWith("internal") ? t("share.unavailable")
      : code.endsWith("unavailable") ? t("share.offline")
      : t("share.failed", { error: String((e as Error)?.message ?? e).slice(0, 200) })
    toast.error(text)
  }
  const run = async (what: NonNullable<typeof busy>, fn: () => Promise<void>) => {
    setBusy(what)
    try {
      await fn()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }
  const start = () =>
    run("share", async () => {
      await shared.share(workflow)
      toast.success(t("share.started", { name: workflow.name }))
    })
  const pick = (p: StudioPerson) =>
    run(p.uid, async () => {
      const r = await shared.invite(workflow.id, { uid: p.uid })
      toast.success(t(r.already ? "share.already" : "share.added", { name: r.name }))
      setWho("")
    })
  const add = () => {
    const value = who.trim()
    if (!value) return
    return run("add", async () => {
      const r = await shared.invite(workflow.id, value)
      toast.success(t(r.already ? "share.already" : "share.added", { name: r.name }))
      setWho("")
    })
  }
  const end = () =>
    run("end", async () => {
      if (owner) await shared.stopSharing(workflow.id)
      else await shared.leave(workflow.id)
      toast.success(t(owner ? "share.stopped" : "share.left", { name: workflow.name }))
      onClose()
    })

  return (
    <Modal onClose={onClose} className="w-[520px]">
      <div className="flex items-center gap-2 border-b px-5 py-3.5">
        <Users className="size-4 text-muted-foreground" />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{t("share.title", { name: workflow.name })}</h2>
        <Button variant="ghost" size="icon" className="size-7" aria-label={t("share.close")} title={t("share.close")} onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4 text-sm">
        {!shared.available ? (
          <p className="text-muted-foreground">{t("share.signIn")}</p>
        ) : !project ? (
          <>
            <p className="text-muted-foreground">{t("share.intro")}</p>
            <Button className="self-start" disabled={busy !== null} onClick={start}>
              {busy === "share" ? <Loader2 className="animate-spin" /> : <Users />}
              {t(busy === "share" ? "share.starting" : "share.start")}
            </Button>
          </>
        ) : (
          <>
            <p className="text-muted-foreground">
              {owner ? t("share.intro") : t("share.introMember", { owner: project.members.find((m) => m.role === "owner")?.name ?? "" })}
            </p>
            {conflicts.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40">
                <div className="mb-2 text-xs font-semibold">{t("share.needsChoice")}</div>
                <ul className="flex flex-col gap-2">
                  {conflicts.map((c) => (
                    <li key={c.slug} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1">{t(c.local ? "share.conflictLocal" : "share.conflict", { title: c.title, name: c.by })}</span>
                      <Button size="sm" variant="outline" title={t("share.keepMineHint")} onClick={() => shared.resolve(c, "mine")}>{t("share.keepMine")}</Button>
                      <Button size="sm" variant="outline" title={t("share.takeTheirsHint")} onClick={() => shared.resolve(c, "theirs")}>{t("share.takeTheirs")}</Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {owner && (
              <form
                className="flex flex-col gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault()
                  void add()
                }}
              >
                <div className="flex gap-2">
                  <Input value={who} maxLength={200} autoFocus placeholder={t("share.addPlaceholder")} aria-label={t("share.addPlaceholder")} onChange={(e) => setWho(e.target.value)} />
                  <Button type="submit" disabled={!who.trim() || busy !== null}>
                    {busy === "add" ? <Loader2 className="animate-spin" /> : <UserPlus />}
                    {t("share.add")}
                  </Button>
                </div>
                <span className="text-xs text-muted-foreground">{t("share.addHelp")}</span>
                {people && (
                  <div className="mt-1">
                    <div className="mb-1.5 text-xs font-semibold text-muted-foreground">{t("share.pick")}</div>
                    {choices.length === 0 ? (
                      <p className="text-xs text-muted-foreground">{t(query ? "share.noMatch" : "share.noneLeft")}</p>
                    ) : (
                      <ul className="max-h-48 divide-y overflow-y-auto rounded-lg border">
                        {choices.map((p) => (
                          <li key={p.uid} className="flex items-center gap-2 px-3 py-1.5">
                            <div className="min-w-0 flex-1">
                              <div className="truncate">{p.name}</div>
                              {p.handle && <div className="truncate text-xs text-muted-foreground">@{p.handle}</div>}
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={busy !== null}
                              aria-label={t("share.addName", { name: p.name })}
                              onClick={() => void pick(p)}
                            >
                              {busy === p.uid ? <Loader2 className="animate-spin" /> : <UserPlus />}
                              {t("share.add")}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </form>
            )}
            <div>
              <div className="mb-1.5 text-xs font-semibold text-muted-foreground">{t("share.members")}</div>
              <ul className="divide-y rounded-lg border">
                {project.members.map((m) => (
                  <li key={m.uid} className="flex items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {m.name}
                        {m.uid === shared.uid && <span className="font-normal text-muted-foreground"> ({t("share.you")})</span>}
                      </div>
                      {m.handle && <div className="truncate text-xs text-muted-foreground">@{m.handle}</div>}
                    </div>
                    <Badge variant="secondary">{t(m.role === "owner" ? "share.owner" : "share.editor")}</Badge>
                    {owner && m.role !== "owner" && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        disabled={busy !== null}
                        aria-label={t("share.remove", { name: m.name })}
                        title={t("share.remove", { name: m.name })}
                        onClick={() =>
                          run(m.uid, async () => {
                            await shared.removeMember(workflow.id, m.uid)
                            toast.success(t("share.removed", { name: m.name }))
                          })
                        }
                      >
                        {busy === m.uid ? <Loader2 className="animate-spin" /> : <UserMinus />}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {shared.progress ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  {t("share.syncing", { done: shared.progress.done + 1, total: shared.progress.total })}
                </>
              ) : !shared.online ? (
                t("share.offline")
              ) : (
                <>
                  {conflicts.length === 0 && <Check className="size-3.5" />}
                  {conflicts.length === 0 && t("share.allSynced")}
                </>
              )}
              <Button variant="ghost" size="sm" className="ml-auto h-7 text-xs" onClick={shared.syncNow}>
                <RefreshCw />
                {t("share.syncNow")}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              {confirmEnd ? (
                <>
                  <span className="min-w-0 flex-1 text-xs text-muted-foreground">{t(owner ? "share.stopHelp" : "share.leaveHelp")}</span>
                  <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setConfirmEnd(false)}>{t("share.cancel")}</Button>
                  <Button variant="destructive" size="sm" disabled={busy !== null} onClick={end}>
                    {busy === "end" && <Loader2 className="animate-spin" />}
                    {t(owner ? "share.stopConfirm" : "share.leaveConfirm")}
                  </Button>
                </>
              ) : (
                <Button variant="outline" size="sm" className="ml-auto" onClick={() => setConfirmEnd(true)}>{t(owner ? "share.stop" : "share.leave")}</Button>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
