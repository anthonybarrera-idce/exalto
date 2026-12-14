/**
 * Starting points for Notifications. Words in [brackets] are filled in before sending; the page won't send while
 * one is left. In templates with `hymn`, picking the hymn fills [himno] / [hymn] with its title, and tapping the
 * notification opens it. The automatic "new hymn" notification (admin/functions/src/index.ts, newHymnContent)
 * uses the same wording as "New hymn": change both together.
 */
export type PushTemplate = {
  id: string
  name: string
  /** Asks for a hymn, which opens when the notification is tapped. */
  hymn?: true
  title: string
  body: string
  titleEn: string
  bodyEn: string
}

export const PUSH_TEMPLATES: PushTemplate[] = [
  {
    id: "new-hymn",
    name: "New hymn",
    hymn: true,
    title: "Nuevo himno: [himno]",
    body: "Ya está disponible en Exalto. Ábrelo para ver la letra y escucharlo.",
    titleEn: "New hymn: [hymn]",
    bodyEn: "Now available in Exalto. Open it to see the lyrics and listen.",
  },
  {
    id: "new-recording",
    name: "New recording",
    hymn: true,
    title: "Nueva grabación: [himno]",
    body: "Agregamos una grabación para que puedas aprender las voces y cantar con ella.",
    titleEn: "New recording: [hymn]",
    bodyEn: "We added a recording so you can learn the parts and sing along.",
  },
  {
    id: "hymn-of-the-week",
    name: "Hymn of the week",
    hymn: true,
    title: "Himno de la semana",
    body: "Esta semana te invitamos a aprender “[himno]”.",
    titleEn: "Hymn of the week",
    bodyEn: "This week we invite you to learn “[hymn]”.",
  },
  {
    id: "new-hymnal",
    name: "New hymnal",
    title: "Nuevo himnario: [nombre]",
    body: "Ya puedes encontrar el himnario [nombre] en Exalto.",
    titleEn: "New hymnal: [name]",
    bodyEn: "You can now find the [name] hymnal in Exalto.",
  },
  {
    id: "app-update",
    name: "App update",
    title: "Exalto se actualizó",
    body: "Actualiza la app para ver lo nuevo: [novedad].",
    titleEn: "Exalto has been updated",
    bodyEn: "Update the app to see what's new: [feature].",
  },
]

/** Puts a hymn's title where a template says [himno] / [hymn]. */
export function fillHymn(text: string, hymnTitle: string) {
  return text.replaceAll("[himno]", hymnTitle).replaceAll("[hymn]", hymnTitle)
}

/** The first [placeholder] still in the text, if any. */
export function unfilled(...texts: string[]) {
  for (const t of texts) {
    const m = /\[[^\]\s][^\]]*\]/.exec(t)
    if (m) return m[0]
  }
  return null
}
