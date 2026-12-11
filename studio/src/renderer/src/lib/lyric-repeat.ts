import type { LyricSection } from "@/lib/studio"

// Same as exalto/src/lib/lyric-repeat.ts (the app's Slides view); keep them alike.

/**
 * The lyrics in singing order for the Slides view: the chorus after every verse.
 * Hymns are usually written with the chorus once (after verse 1); sung, it follows each verse.
 * A verse that already has a chorus before the next verse is left alone, and a hymn with no chorus is unchanged.
 * With more than one chorus, a verse gets the last chorus written before it (or the first one in the hymn).
 */
export function withChorusAfterVerses(sections: LyricSection[]): LyricSection[] {
  const firstChorus = sections.find((s) => s.type === 'chorus');
  if (!firstChorus) return sections;

  const out: LyricSection[] = [];
  let chorus = firstChorus;
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    if (section.type === 'chorus') chorus = section;
    if (section.type !== 'verse') {
      out.push(section);
      continue;
    }
    // Everything up to the next verse belongs to this one (a bridge, its chorus).
    let end = i + 1;
    while (end < sections.length && sections[end].type !== 'verse') end++;
    const tail = sections.slice(i + 1, end);
    out.push(section, ...tail);
    const written = tail.filter((s) => s.type === 'chorus').pop();
    if (written) chorus = written;
    else out.push(chorus);
    i = end - 1;
  }
  return out;
}
