import { ArrowLeft, Download, Library, LibraryBig, PanelLeftClose, PanelLeftOpen, Settings, Share, ChevronRight, Upload } from "lucide-react"
import { useEffect, useState, type DragEvent } from "react"
import { cn } from "@/lib/utils"
import exaltoMark from "@/assets/exalto-mark.svg"
import { ExaltoMark } from "@/components/exalto-mark"
import { StudioProvider, useStudio } from "@/hooks/use-studio"
import { AuthProvider, useAuth } from "@/hooks/use-auth"
import { AccessGate } from "@/components/access-gate"
import { ImportSheet } from "@/components/import-sheet"
import { ProjectNav } from "@/components/project-nav"
import { SharedBar } from "@/components/shared-bar"
import { UpdateBanner } from "@/components/update-banner"
import { SharedProvider } from "@/hooks/use-shared"
import { Button } from "@/components/ui/button"
import { usingEmulators } from "@/lib/firebase"
import { studio } from "@/lib/studio"
import { HymnsPage, useViewName } from "@/pages/hymns"
import { ReviewPage } from "@/pages/review"
import { LyricsPage } from "@/pages/lyrics"
import { PreviewPage } from "@/pages/preview"
import { PracticePage } from "@/pages/practice"
import { ExportDialog } from "@/pages/export"
import { DetailsPage } from "@/pages/details"
import { LibraryPage } from "@/pages/library"
import { HymnalsPage } from "@/pages/hymnals"
import { AttachPage } from "@/pages/attach"
import { Avatar, SettingsPage, ThemeChoice, useRoleLabel } from "@/pages/settings"
import { useT } from "@/hooks/use-locale"
import type { StringKey } from "@/lib/i18n"

/** The tabs of the hymn workspace: they all work on the hymn picked in My hymns. */
const HYMN_TABS = [
  { id: "review", label: "shell.tabScore", el: ReviewPage },
  { id: "lyrics", label: "nav.lyrics", el: LyricsPage },
  { id: "details", label: "nav.details", el: DetailsPage },
  { id: "preview", label: "nav.preview", el: PreviewPage },
  { id: "practice", label: "nav.practice", el: PracticePage },
] as const satisfies readonly { id: string; label: StringKey; el: unknown }[]
type HymnTab = (typeof HYMN_TABS)[number]["id"]
const isHymnTab = (p: PageId): p is HymnTab => HYMN_TABS.some((x) => x.id === p)

/**
 * Places in the sidebar plus the hymn tabs. "import" and "export" aren't pages: going to them opens
 * the Import sheet or the Export dialog, so pages can still call go("import") / go("export").
 */
export type PageId = "hymns" | HymnTab | "settings" | "library" | "hymnals" | "attach" | "import" | "export"

export function App() {
  return (
    <>
      <AuthProvider>
        <AccessGate>
          <StudioProvider>
            <SharedProvider>
              <Shell />
            </SharedProvider>
          </StudioProvider>
        </AccessGate>
      </AuthProvider>
      <UpdateBanner />
    </>
  )
}

const hasFiles = (e: DragEvent) => [...e.dataTransfer.types].includes("Files")

function Shell() {
  const t = useT()
  // Owners, admins and editors can also edit the Exalto hymn library, like in the admin.
  const { canUpload: canEditLibrary } = useAuth()
  const [page, setPage] = useState<PageId>("hymns")
  const [importing, setImporting] = useState(false)
  // The sidebar can be hidden to give the page the whole window (title-bar button or ⌘\ / Ctrl+\); remembered.
  const [sidebar, setSidebar] = useState(() => localStorage.getItem("studio.sidebar") !== "hidden")
  const toggleSidebar = () =>
    setSidebar((on) => {
      localStorage.setItem("studio.sidebar", on ? "hidden" : "shown")
      return !on
    })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  const [exporting, setExporting] = useState(false)
  // Files waiting in the Import sheet; kept when the sheet closes.
  const [inputs, setInputs] = useState<string[]>([])
  const [dropping, setDropping] = useState(false)
  const go = (p: PageId) => {
    if (p === "import") setImporting(true)
    else if (p === "export") setExporting(true)
    else setPage(p)
  }
  const Page =
    page === "settings" ? SettingsPage
    : page === "library" && canEditLibrary ? LibraryPage
    : page === "hymnals" && canEditLibrary ? HymnalsPage
    : page === "attach" && canEditLibrary ? AttachPage
    : HYMN_TABS.find((p) => p.id === page)?.el ?? HymnsPage
  const navClass = (active: boolean) =>
    cn(
      "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm text-sidebar-foreground/80 hover:bg-sidebar-accent",
      active && "bg-sidebar-accent font-medium text-sidebar-foreground",
    )
  const groupLabel = "px-2.5 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground"
  return (
    <div
      className="flex h-screen flex-col bg-background text-foreground"
      // Files dropped anywhere open the Import sheet with them queued.
      onDragEnter={(e) => hasFiles(e) && !importing && setDropping(true)}
      onDragOver={(e) => hasFiles(e) && e.preventDefault()}
      onDrop={(e) => hasFiles(e) && e.preventDefault()}
    >
      {/* macOS draws the traffic lights over this bar (titleBarStyle: hiddenInset) */}
      <header className="flex h-10 shrink-0 items-center gap-2 border-b bg-sidebar pl-20 [-webkit-app-region:drag]">
        <button
          onClick={toggleSidebar}
          aria-label={t(sidebar ? "shell.hideSidebar" : "shell.showSidebar")}
          title={`${t(sidebar ? "shell.hideSidebar" : "shell.showSidebar")} (⌘\\)`}
          aria-pressed={sidebar}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground [-webkit-app-region:no-drag]"
        >
          {sidebar ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
        </button>
        <img src={exaltoMark} alt="" className="size-4 object-contain" />
        <span className="text-[13px] font-medium text-muted-foreground">{t("app.name")}</span>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className={cn("flex w-58 shrink-0 flex-col gap-1 overflow-y-auto border-r bg-sidebar p-3 text-sidebar-foreground", !sidebar && "hidden")}>
          <div className="flex items-center gap-2.5 px-2 pb-3 pt-1">
            <img src={exaltoMark} alt="Exalto" className="size-8 shrink-0 object-contain" />
            <div className="leading-tight">
              <div className="text-[15px] font-semibold">Hymn Studio</div>
              <div className="text-xs text-muted-foreground">{t("nav.subtitle")}</div>
            </div>
          </div>
          <Button className="mb-3 w-full justify-start" onClick={() => setImporting(true)}>
            <Download />
            {t("shell.import")}
          </Button>
          <div className={groupLabel}>{t("shell.myHymns")}</div>
          <ProjectNav active={page === "hymns" || isHymnTab(page)} onPick={() => setPage("hymns")} navClass={navClass} />
          {canEditLibrary && (
            <>
              <div className="h-3" />
              <div className={groupLabel}>{t("shell.exalto")}</div>
              <button onClick={() => setPage("library")} className={navClass(page === "library")}>
                <Library className="size-4" />
                {t("nav.hymnLibrary")}
              </button>
              <button onClick={() => setPage("hymnals")} className={navClass(page === "hymnals")}>
                <LibraryBig className="size-4" />
                {t("nav.hymnals")}
              </button>
            </>
          )}
          <div className="flex-1" />
          <div className="mb-1 flex items-center gap-1">
            <button onClick={() => setPage("settings")} className={cn(navClass(page === "settings"), "flex-1")}>
              <Settings className="size-4" />
              {t("nav.settings")}
            </button>
            <ThemeChoice compact />
          </div>
          <AccountRow open={() => setPage("settings")} />
        </aside>
        <main className="min-w-0 flex-1 overflow-y-auto px-8 pb-6">
          {isHymnTab(page) ? <HymnBar page={page} go={go} /> : <div className="h-6" />}
          {isHymnTab(page) && <SharedBar />}
          <Page go={go} />
        </main>
      </div>
      <ImportSheet open={importing} onClose={() => setImporting(false)} inputs={inputs} setInputs={setInputs} onStarted={() => (setImporting(false), setPage("hymns"))} />
      {exporting && <ExportDialog go={go} onClose={() => setExporting(false)} />}
      {dropping && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-background/80 p-10"
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={() => setDropping(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDropping(false)
            const files = [...e.dataTransfer.files].map((f) => studio.pathForFile(f)).filter(Boolean)
            if (!files.length) return
            setInputs((cur) => [...new Set([...cur, ...files])])
            setImporting(true)
          }}
        >
          <div className="pointer-events-none flex size-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-foreground/40">
            <Upload className="size-8 text-muted-foreground" />
            <div className="text-lg font-semibold">{t("shell.dropToImport")}</div>
            <div className="text-sm text-muted-foreground">{t("shell.dropToImportHelp")}</div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Above every hymn tab: back to My hymns, a switcher for the hymn, the tabs, and Export. */
function HymnBar({ page, go }: { page: HymnTab; go: (p: PageId) => void }) {
  const t = useT()
  const { hymns, visible, slug, select, detail } = useStudio()
  const viewName = useViewName()
  const list = visible.length ? visible : hymns
  return (
    <div className="sticky top-0 z-20 -mx-8 mb-6 flex items-center gap-3 border-b bg-background/95 px-8 py-2.5 backdrop-blur">
      <Button variant="ghost" size="sm" onClick={() => go("hymns")} title={t("shell.back", { name: viewName })} className="max-w-48 shrink-0">
        <ArrowLeft />
        <span className="truncate">{viewName}</span>
      </Button>
      {list.length > 0 && (
        <select
          value={slug ?? ""}
          onChange={(e) => select(e.target.value)}
          aria-label={t("nav.hymn")}
          className="h-8 min-w-0 max-w-64 flex-1 truncate rounded-md border bg-background px-2 text-sm font-medium"
        >
          {list.map((h) => (
            <option key={h.slug} value={h.slug}>
              {h.title}
            </option>
          ))}
        </select>
      )}
      <nav className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
        {HYMN_TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => go(tab.id)}
            aria-current={page === tab.id ? "page" : undefined}
            className={cn(
              "h-7 rounded-md px-3 text-sm text-muted-foreground hover:text-foreground",
              page === tab.id && "bg-background font-medium text-foreground shadow-sm",
            )}
          >
            {t(tab.label)}
          </button>
        ))}
      </nav>
      <div className="flex-1" />
      <Button size="sm" disabled={!detail} onClick={() => go("export")} title={t("shell.exportHint")}>
        <ExaltoMark className="size-4" />
        {t("shell.export")}
      </Button>
    </div>
  )
}

function AccountRow({ open }: { open: () => void }) {
  const { user, role, composer } = useAuth()
  const t = useT()
  const roleLabel = useRoleLabel()
  if (!user) return null
  const name = user.displayName ?? user.email ?? t("nav.signedIn")
  return (
    <button
      onClick={open}
      title={t("nav.accountSettings")}
      className="flex items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2 text-left hover:bg-accent"
    >
      <Avatar photo={user.photoURL} name={name} className="size-7 text-xs" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {roleLabel(role, composer)}
          {usingEmulators ? t("nav.emulator") : ""}
        </span>
      </span>
      <ChevronRight className="size-4 text-muted-foreground" />
    </button>
  )
}
