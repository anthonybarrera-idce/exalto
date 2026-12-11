/**
 * Strings for a meter change inside a hymn (Review score: one bar in 2/4 inside a 4/4 hymn, 9/8 then 6/8).
 * Own file, like i18n-share.ts, so other edits to i18n.ts don't collide; i18n.ts spreads these into `en` and `es`.
 * "Compás" is both the measure and the time signature in Spanish, so the time signature is "compás (tiempo)" here
 * only where both appear together.
 */
export const meterEn = {
  "meter.label": "Time signature",
  "meter.hint": "Some hymns change meter for a bar or two (a 2/4 bar inside 4/4, or 9/8 then 6/8). Set this bar's own time signature; it holds until the next change.",
  "meter.same": "Same as before ({ts})",
  "meter.onlyThis": "Back to {ts} after this bar",
  "meter.changesTo": "changes to {ts}",
  "meter.barTitle": "Measure {n} (page {page}) · {ts}",
  "meter.measuresHelp": "Every voice should fill its measure ({beats} beats in {ts}; a measure with its own time signature uses that one). Click one to edit it.",
}

export const meterEs: Record<keyof typeof meterEn, string> = {
  "meter.label": "Compás (tiempo)",
  "meter.hint": "Algunos himnos cambian de compás por uno o dos compases (un 2/4 dentro de un 4/4, o 9/8 y luego 6/8). Pon aquí el tiempo propio de este compás; sigue así hasta el próximo cambio.",
  "meter.same": "Igual que antes ({ts})",
  "meter.onlyThis": "Volver a {ts} después de este compás",
  "meter.changesTo": "cambia a {ts}",
  "meter.barTitle": "Compás {n} (página {page}) · {ts}",
  "meter.measuresHelp": "Cada voz debe llenar su compás ({beats} tiempos en {ts}; un compás con su propio tiempo usa ese). Haz clic en uno para editarlo.",
}
