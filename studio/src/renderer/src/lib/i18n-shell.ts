/**
 * Strings for the app shell: the sidebar (My hymns, Exalto), the My hymns list, the Import sheet,
 * the hymn workspace tabs and the Export dialog. Own file, like i18n-workflows.ts, so other edits to
 * i18n.ts don't collide; i18n.ts spreads these into `en` and `es`.
 */
export const shellEn = {
  "shell.import": "Import",
  "shell.myHymns": "MY HYMNS",
  "shell.exalto": "EXALTO",
  "shell.hymnsSub": "Hymns converted on this computer. Open one to check its score, lyrics and details, then export or upload it.",
  "shell.open": "Open",
  "shell.openTitle": "Open “{title}”",
  "shell.noHymns": "No hymns yet. Import a slide deck or PDF to start.",
  "shell.back": "Back to {name}",
  "shell.tabScore": "Score",
  "shell.export": "Upload to Exalto",
  "shell.exportHint": "Save the files, or upload the hymn to Exalto",
  "shell.close": "Close",
  "shell.hideSidebar": "Hide sidebar",
  "shell.showSidebar": "Show sidebar",
  "shell.dropToImport": "Drop to import",
  "shell.dropToImportHelp": ".pptx, PDF, or a .txt file of links",
  "shell.projectActions": "Project actions",
}

export const shellEs: Record<keyof typeof shellEn, string> = {
  "shell.import": "Importar",
  "shell.myHymns": "MIS HIMNOS",
  "shell.exalto": "EXALTO",
  "shell.hymnsSub": "Himnos convertidos en esta computadora. Abre uno para revisar su partitura, letra y detalles, y luego expórtalo o súbelo.",
  "shell.open": "Abrir",
  "shell.openTitle": "Abrir “{title}”",
  "shell.noHymns": "Todavía no hay himnos. Importa una presentación o un PDF para empezar.",
  "shell.back": "Volver a {name}",
  "shell.tabScore": "Partitura",
  "shell.export": "Subir a Exalto",
  "shell.exportHint": "Guarda los archivos o sube el himno a Exalto",
  "shell.close": "Cerrar",
  "shell.hideSidebar": "Ocultar la barra lateral",
  "shell.showSidebar": "Mostrar la barra lateral",
  "shell.dropToImport": "Suelta para importar",
  "shell.dropToImportHelp": ".pptx, PDF o un archivo .txt con enlaces",
  "shell.projectActions": "Acciones del proyecto",
}
