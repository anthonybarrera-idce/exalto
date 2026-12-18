/**
 * Starting points for Notifications, in Spanish and English. Each one is about a hymn, a hymnal or nothing in
 * particular (`about`). Picking the hymn or hymnal fills [himno] / [hymn] or [himnario] / [hymnal] with its name in
 * both languages; tapping a hymn notification opens the hymn. Words still in [brackets] (like [novedad]) are filled in
 * by hand, and the page won't send while one is left. The automatic hymn notification (admin/functions/src/index.ts,
 * newHymnContent) uses the same wording as "New hymn" and, with "Notify all app users" on, "Updated hymn": change both
 * together.
 */
export type PushSubject = "hymn" | "hymnal" | "other"

export type PushTemplate = {
  id: string
  name: string
  about: PushSubject
  title: string
  body: string
  titleEn: string
  bodyEn: string
}

export const PUSH_TEMPLATES: PushTemplate[] = [
  {
    id: "new-hymn",
    name: "New hymn",
    about: "hymn",
    title: "Nuevo himno: [himno]",
    body: "Ya está disponible en Exalto. Ábrelo para ver la letra y escucharlo.",
    titleEn: "New hymn: [hymn]",
    bodyEn: "Now available in Exalto. Open it to see the lyrics and listen.",
  },
  {
    id: "updated-hymn",
    name: "Updated hymn",
    about: "hymn",
    title: "Himno actualizado: [himno]",
    body: "Este himno se actualizó en Exalto. Ábrelo para ver lo nuevo.",
    titleEn: "Updated hymn: [hymn]",
    bodyEn: "This hymn has been updated in Exalto. Open it to see what's new.",
  },
  {
    id: "new-recording",
    name: "New recording",
    about: "hymn",
    title: "Nueva grabación: [himno]",
    body: "Agregamos una grabación para que puedas aprender las voces y cantar con ella.",
    titleEn: "New recording: [hymn]",
    bodyEn: "We added a recording so you can learn the parts and sing along.",
  },
  {
    id: "hymn-of-the-week",
    name: "Hymn of the week",
    about: "hymn",
    title: "Himno de la semana",
    body: "Esta semana te invitamos a aprender “[himno]”.",
    titleEn: "Hymn of the week",
    bodyEn: "This week we invite you to learn “[hymn]”.",
  },
  {
    id: "new-hymnal",
    name: "New hymnal",
    about: "hymnal",
    title: "Nuevo himnario: [himnario]",
    body: "Ya puedes encontrar el himnario [himnario] en Exalto.",
    titleEn: "New hymnal: [hymnal]",
    bodyEn: "You can now find the [hymnal] hymnal in Exalto.",
  },
  {
    id: "hymnal-new-hymns",
    name: "New hymns in a hymnal",
    about: "hymnal",
    title: "Nuevos himnos en [himnario]",
    body: "Agregamos himnos nuevos a [himnario]. Ábrelo en Exalto para verlos.",
    titleEn: "New hymns in [hymnal]",
    bodyEn: "We added new hymns to [hymnal]. Open it in Exalto to see them.",
  },
  {
    id: "app-update",
    name: "App update",
    about: "other",
    title: "Exalto se actualizó",
    body: "Actualiza la app para ver lo nuevo: [novedad].",
    titleEn: "Exalto has been updated",
    bodyEn: "Update the app to see what's new: [feature].",
  },
]

export const templatesAbout = (subject: PushSubject) => PUSH_TEMPLATES.filter((t) => t.about === subject)

/** Puts the hymn's title and the hymnal's name where a template asks for them. Names stay as written in both languages. */
export function fillTemplate(text: string, names: { hymn?: string | null; hymnal?: string | null }) {
  let out = text
  if (names.hymn) out = out.replaceAll("[himno]", names.hymn).replaceAll("[hymn]", names.hymn)
  if (names.hymnal) out = out.replaceAll("[himnario]", names.hymnal).replaceAll("[hymnal]", names.hymnal)
  return out
}

/** The first [placeholder] still in the text, if any. */
export function unfilled(...texts: string[]) {
  for (const t of texts) {
    const m = /\[[^\]\s][^\]]*\]/.exec(t)
    if (m) return m[0]
  }
  return null
}
