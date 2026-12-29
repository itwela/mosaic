// The icon a new project starts with: one that goes with its name, or a plain one no other project is using.
const WORDS: [string, RegExp][] = [
  ["case", /^(work|jobs?|careers?|business|clients?|office|interviews?|resumes?|freelance)$/],
  ["book", /^(school|class|classes|course|courses|study|studying|college|university|books?|reading|research|learn|learning|notes?|writing|blog)$/],
  ["music", /^(music|songs?|beats?|albums?|guitar|piano|dj|band|playlists?)$/],
  ["mic", /^(podcasts?|voice|interviewing|radio|recordings?)$/],
  ["video", /^(videos?|content|youtube|tiktok|films?|movies?|reels?|editing)$/],
  ["camera", /^(photos?|photography|pictures?|instagram|camera)$/],
  ["studio", /^(design|designs|art|brand|branding|logos?|creative|paint|painting|drawing|ui)$/],
  ["bag", /^(shop|shopping|store|merch|clothes|clothing|fashion|orders)$/],
  ["card", /^(money|finance|finances|budget|taxes|tax|bills?|bank|payments?|invoices?|cards?)$/],
  ["heart", /^(life|health|fitness|gym|family|wedding|personal|love|dating|wellness|me)$/],
  ["home", /^(home|house|apartment|kitchen|rent|moving|garden)$/],
  ["globe", /^(travel|trips?|web|websites?|sites?|world|vacation|marketing)$/],
  ["term", /^(code|coding|dev|apps?|software|api|server|backend|frontend|games?)$/],
  ["bolt", /^(agents?|ai|automations?|bots?|ideas?|experiments?)$/],
];
const PLAIN = ["star", "blossom", "globe", "bolt", "heart", "book", "studio", "music", "home", "camera", "term", "bag"];

// The first word that says something wins. Nothing when the name gives no clue.
export function iconForName(name: string): string | undefined {
  for (const w of name.toLowerCase().split(/[^\p{L}\p{N}]+/u)) for (const [icon, re] of WORDS) if (re.test(w)) return `g:${icon}`;
}
export function firstIcon(name: string, used: (string | undefined)[]): string {
  const free = PLAIN.find((p) => !used.includes(`g:${p}`));
  return iconForName(name) ?? `g:${free ?? PLAIN[used.length % PLAIN.length]}`;
}
