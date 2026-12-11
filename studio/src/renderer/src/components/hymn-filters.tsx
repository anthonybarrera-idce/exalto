import { ListFilter, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useLocale } from "@/hooks/use-locale"
import { FILTER_KEYS, FILTER_OPTIONS, NO_FILTERS, SORTS, activeFilters, type FilterKey, type HymnFilters } from "@/lib/hymn-filters"

/**
 * My hymns' filter settings: a Filters button (with how many are on) that opens every filter and the sort,
 * and the filters that are on as chips you can take off one by one.
 */
export function HymnFiltersBar({ value, onChange }: { value: HymnFilters; onChange: (next: HymnFilters) => void }) {
  const { t } = useLocale()
  const on = activeFilters(value)
  // Every value has its string (lib/hymn-filters.ts names them); TypeScript can't see that through the template.
  const label = (k: FilterKey, v: string) => (v === "any" ? t("filters.any") : t(`filters.${k}.${v}` as Parameters<typeof t>[0]))
  const set = (patch: Partial<HymnFilters>) => onChange({ ...value, ...patch })
  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="gap-1.5">
            <ListFilter />
            {t("filters.button")}
            {on.length > 0 && <span className="ml-0.5 rounded-full bg-foreground px-1.5 text-xs font-semibold text-background tabular-nums">{on.length}</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80">
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2.5">
            {FILTER_KEYS.map((k) => (
              <Row key={k} id={`filter-${k}`} title={t(`filters.${k}`)}>
                <Select value={value[k]} onValueChange={(v) => set({ [k]: v } as Partial<HymnFilters>)}>
                  <SelectTrigger id={`filter-${k}`} size="sm" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {FILTER_OPTIONS[k].map((v) => (
                      <SelectItem key={v} value={v}>{label(k, v)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Row>
            ))}
            <div className="col-span-2 my-0.5 border-t" />
            <Row id="filter-sort" title={t("filters.sort")}>
              <Select value={value.sort} onValueChange={(v) => set({ sort: v as HymnFilters["sort"] })}>
                <SelectTrigger id="filter-sort" size="sm" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SORTS.map((v) => (
                    <SelectItem key={v} value={v}>{t(`filters.sort.${v}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Row>
          </div>
          <div className="mt-3 flex justify-end">
            <Button variant="ghost" size="sm" disabled={!on.length && value.sort === NO_FILTERS.sort} onClick={() => onChange({ ...NO_FILTERS })}>
              {t("filters.clear")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {on.map((k) => (
        <span key={k} className="inline-flex h-7 items-center gap-1 rounded-full bg-muted pr-1 pl-2.5 text-xs font-medium">
          <span className="text-muted-foreground">{t(`filters.${k}`)}:</span> {label(k, value[k])}
          <button
            className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground [&_svg]:size-3"
            aria-label={t("filters.remove", { name: t(`filters.${k}`) })}
            onClick={() => set({ [k]: "any" } as Partial<HymnFilters>)}
          >
            <X />
          </button>
        </span>
      ))}
    </>
  )
}

function Row({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <>
      <Label htmlFor={id} className="text-xs text-muted-foreground">{title}</Label>
      {children}
    </>
  )
}
