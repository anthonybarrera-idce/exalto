/**
 * Strings for updates: the required-update screen when a new version is out, and Settings → About.
 * Own file, like i18n-shell.ts; i18n.ts spreads these into `en` and `es`.
 */
export const updateEn = {
  "update.requiredTitle": "Update to Studio {version}",
  "update.requiredBody": "Testers need the newest version of Studio to keep working. Your hymns stay as they are.",
  "update.downloading": "Downloading Studio {version}… {percent}%",
  "update.readyRestartBody": "Restart Studio to finish updating.",
  "update.restart": "Restart now",
  "update.readyOpenBody": "Studio closes and opens the installer. Drag Exalto Hymn Studio to Applications and choose Replace, then open it again.",
  "update.open": "Install",
  "update.failed": "The update couldn’t be downloaded",
  "update.retry": "Try again",
  "update.later": "Later",
  "update.laterOpenBody": "Install it when you’re ready: Studio closes and opens the installer. Otherwise it’s required the next time you open Studio.",
  "update.laterRestartBody": "Restart Studio to install it, or it installs when you quit.",
  "update.check": "Check for updates",
  "update.checking": "Checking…",
  "update.current": "Up to date",
  "update.newer": "Version {version} is available",
  "update.checkFailed": "Couldn’t check for updates",
  "update.unsupported": "Updates are off in development builds.",
  "update.help": "Studio checks for a new version when it opens and every few hours.",
}

export const updateEs: Record<keyof typeof updateEn, string> = {
  "update.requiredTitle": "Actualiza a Studio {version}",
  "update.requiredBody": "Los probadores necesitan la versión más nueva de Studio para seguir trabajando. Tus himnos no cambian.",
  "update.downloading": "Descargando Studio {version}… {percent} %",
  "update.readyRestartBody": "Reinicia Studio para terminar de actualizar.",
  "update.restart": "Reiniciar ahora",
  "update.readyOpenBody": "Studio se cierra y abre el instalador. Arrastra Exalto Hymn Studio a Aplicaciones, elige Reemplazar y vuelve a abrirlo.",
  "update.open": "Instalar",
  "update.failed": "No se pudo descargar la actualización",
  "update.retry": "Reintentar",
  "update.later": "Más tarde",
  "update.laterOpenBody": "Instálala cuando quieras: Studio se cierra y abre el instalador. Si no, se pedirá la próxima vez que abras Studio.",
  "update.laterRestartBody": "Reinicia Studio para instalarla, o se instala cuando lo cierres.",
  "update.check": "Buscar actualizaciones",
  "update.checking": "Buscando…",
  "update.current": "Está al día",
  "update.newer": "Hay una versión nueva: {version}",
  "update.checkFailed": "No se pudo buscar actualizaciones",
  "update.unsupported": "Las actualizaciones están apagadas en las versiones de desarrollo.",
  "update.help": "Studio busca una versión nueva al abrirse y cada pocas horas.",
}
