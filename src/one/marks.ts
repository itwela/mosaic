// A picture and a colour for every teammate, taken from what they do. The same drawings are used in the
// Content Map (public/agent-marks.js there), so a teammate looks the same everywhere.
// Each one: [its colour, its drawing on a 48 by 48 tile].
export const MARKS = {
  megaphone: ["#DB3B73", '<path fill="#FBFAF6" d="M10 20h8L33 11v26L18 28h-8a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z"/><path fill="#7C1540" d="M12 28h7l2.500 9.500h-6z"/><path fill="#FFC94D" d="M35.500 18.500a6 6 0 0 1 0 11z"/><path fill="#7C1540" d="M18 20v8h-3v-8z"/>'],
  clipboard: ["#17806F", '<rect fill="#FBFAF6" x="12" y="11" width="24" height="28" rx="2.500"/><rect fill="#0A4339" x="18" y="8" width="12" height="7" rx="2"/><path fill="none" stroke="#17806F" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round" d="m16 21 2 2 3.500-4M16 31l2 2 3.500-4"/><path fill="none" stroke="#0A4339" stroke-width="2.600" stroke-linecap="round" d="M26 21.500h6M26 31.500h6"/>'],
  compass: ["#2E6FB7", '<circle fill="#FBFAF6" cx="24" cy="24" r="15.500"/><circle fill="none" stroke="#123A68" stroke-width="2.400" cx="24" cy="24" r="11.500"/><path fill="#FF7A59" d="M31.500 16.500 26.500 26.500 21.500 21.500z"/><path fill="#123A68" d="M16.500 31.500l5-10 5 5z"/>'],
  flame: ["#E2571E", '<path fill="#FBFAF6" d="M25 7c1.500 6 9.500 9 9.500 18.500C34.500 32.500 30 38 24 38s-10.500-5-10.500-11.500c0-5 3-7.500 4.500-11 2 1 3 2.800 3.200 5C24 17.500 25.500 12.500 25 7z"/><path fill="#FFD04A" d="M24.500 21c.5 3.500 4.500 5 4.500 10 0 4-2.300 7-5 7s-5-2.800-5-6.500c0-4 4-5.500 5.500-10.500z"/><path fill="#7A2407" d="M10 37.500h28v3.500H10z"/>'],
  ticket: ["#2166DD", '<path fill="#FBFAF6" d="M8 15h32v6a3.500 3.500 0 0 0 0 7v6H8v-6a3.500 3.500 0 0 0 0-7z"/><path fill="none" stroke="#2166DD" stroke-width="2.400" stroke-dasharray="2.800 2.400" d="M30 16v17"/><path fill="#0C2F73" d="M14 20h11v2.800H14zM14 26h7v2.800h-7z"/><path fill="#FFCB47" d="M34 21.500h3v6h-3z"/>'],
  receipt: ["#5A48D8", '<path fill="#FBFAF6" d="M13 8h22v32l-3.700-2.800L27.700 40 24 37.200 20.300 40l-3.600-2.800L13 40z"/><path fill="#251A73" d="M17.500 13.500h13v2.800h-13zM17.500 19.500h8v2.800h-8z"/><path fill="#5FE3B3" d="M17.500 27h13v5h-13z"/>'],
  rocket: ["#D4482A", '<path fill="#641806" d="M17 24l-7 7v6l8-4zM31 24l7 7v6l-8-4z"/><path fill="#FBFAF6" d="M24 6c6 5 8 11 8 17.500L30 34H18l-2-10.500C16 17 18 11 24 6z"/><circle fill="#D4482A" cx="24" cy="20" r="3.800"/><path fill="#FFC44D" d="M19.500 35.500h9L24 43z"/>'],
  parcel: ["#C0801A", '<path fill="#FBFAF6" d="M9 18 24 10l15 8v15l-15 8-15-8z"/><path fill="#5E3A02" d="M9 18l15 8v15L9 33z"/><path fill="#FFF0C2" d="M24 26l15-8v15l-15 8z"/><path fill="#C0801A" d="M16 14.300 31 22.300v6.200l3.500-1.900v-6.200L19.500 12.400z"/>'],
  rank1: ["#3C93C2", '<rect fill="#FBFAF6" x="8" y="10" width="32" height="28" rx="3"/><path fill="#12465F" d="M11 10h26a3 3 0 0 1 3 3v3H8v-3a3 3 0 0 1 3-3z"/><path fill="none" stroke="#3C93C2" stroke-width="3.400" stroke-linejoin="miter" d="m17 30 7-6 7 6"/>'],
  rank2: ["#2C68BD", '<rect fill="#FBFAF6" x="8" y="10" width="32" height="28" rx="3"/><path fill="#0F2F62" d="M11 10h26a3 3 0 0 1 3 3v3H8v-3a3 3 0 0 1 3-3z"/><path fill="none" stroke="#2C68BD" stroke-width="3.400" d="m17 27.500 7-6 7 6M17 34l7-6 7 6"/>'],
  rank3: ["#3340A8", '<rect fill="#FBFAF6" x="8" y="10" width="32" height="28" rx="3"/><path fill="#141A57" d="M11 10h26a3 3 0 0 1 3 3v3H8v-3a3 3 0 0 1 3-3z"/><path fill="none" stroke="#3340A8" stroke-width="2.800" d="m17 25.500 7-5.500 7 5.500M17 30.500l7-5.500 7 5.500M17 35.500l7-5.500 7 5.500"/>'],
  crown: ["#1D2129", '<path fill="#F6B73C" d="M8 15l8.500 7L24 10l7.500 12 8.500-7-3.500 18h-25z"/><path fill="#8A5B00" d="M11.500 33h25v5h-25z"/><circle fill="#FBFAF6" cx="24" cy="27.500" r="2.600"/><circle fill="#FBFAF6" cx="16.500" cy="28.500" r="1.700"/><circle fill="#FBFAF6" cx="31.500" cy="28.500" r="1.700"/>'],
  cover: ["#9B2C3C", '<path fill="#4A0B16" d="M13 8h22a2 2 0 0 1 2 2v30H15a4 4 0 0 1-4-4V10a2 2 0 0 1 2-2z"/><path fill="#FBFAF6" d="M15.500 8H35a2 2 0 0 1 2 2v25H15.500z"/><path fill="#9B2C3C" d="M20 13h5.500v5.500H20zM27 20h5.500v5.500H27z"/><path fill="#F5B84C" d="M27 13h5.500v5.500H27zM20 20h5.500v5.500H20z"/><path fill="#4A0B16" d="M20 29h12.500v2.600H20z"/>'],
  photos: ["#1E8F86", '<rect fill="#0A4A46" x="15" y="9" width="24" height="24" rx="2" transform="rotate(9 27 21)"/><rect fill="#FBFAF6" x="9" y="12" width="26" height="27" rx="2"/><rect fill="#1E8F86" x="12" y="15" width="20" height="17"/><circle fill="#FFB84D" cx="26.500" cy="20" r="2.800"/><path fill="#0A4A46" d="m12 32 7-9 5 6 3-3 5 6z"/>'],
  layout: ["#7553B8", '<rect fill="#FBFAF6" x="11" y="8" width="26" height="32" rx="2"/><path fill="#FFC75A" d="M15 12h18v9H15z"/><path fill="#34205F" d="M15 24.500h8v2.400h-8zM15 29h8v2.400h-8zM15 33.500h8v2.400h-8zM25 24.500h8v2.400h-8zM25 29h8v2.400h-8zM25 33.500h5v2.400h-5z"/>'],
  quill: ["#3B7A4B", '<path fill="#FBFAF6" d="M38 7C24 8 14 17 14.500 32c9 1.500 14.500-3 17-8.500l-5 .5 7-4.500c2-3.500 3.500-7.500 4.500-12.500z"/><path fill="none" stroke="#14391F" stroke-width="2.200" stroke-linecap="round" d="M31 14.500C22 21 16 29 12 39"/><path fill="#FFD98A" d="M18 37h19v2.800H18z"/>'],
  jacket: ["#B4552B", '<path fill="#571F07" d="M6 12h8v26H6zM34 12h8v26h-8z"/><path fill="#FBFAF6" d="M14 9h9v29h-9zM26 9h9v29h-9z"/><path fill="#FFD27A" d="M22 9h4.500v29H22z"/><path fill="#B4552B" d="M28.500 14h4.500v4.500h-4.500z"/><path fill="#571F07" d="M28.500 21h4.500v2h-4.500zM16.500 14H20v2h-3.500zM16.500 18H20v2h-3.500zM16.500 22H20v2h-3.500z"/>'],
  check: ["#1C8C55", '<path fill="none" stroke="#083F24" stroke-width="6" stroke-linecap="round" d="m30.500 30.500 8 8"/><circle fill="#FBFAF6" cx="21" cy="21" r="13"/><path fill="none" stroke="#1C8C55" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" d="m15 21.500 4.500 4.500 8-9.500"/>'],
  palette: ["#B63E98", '<path fill="#FBFAF6" d="M24 9C14.500 9 8 15.500 8 24s6.500 15 15 15c3 0 4-1.800 4-3.500 0-2.300-2-3-2-5 0-1.800 1.500-3 3.500-3H33c4 0 7-2.800 7-6.500C40 14 33 9 24 9z"/><circle fill="#B63E98" cx="16" cy="24" r="2.900"/><circle fill="#FFD04A" cx="19.500" cy="16.500" r="2.900"/><circle fill="#2BB3A3" cx="28" cy="15.500" r="2.900"/><circle fill="#571446" cx="34" cy="21" r="2.700"/>'],
  clapper: ["#CF2F3B", '<path fill="#FBFAF6" d="M9 21h30v17a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2z"/><path fill="#22060A" d="M9 21h30v-5H9z"/><path fill="#FBFAF6" d="M14 16h5l-3 5h-5zM24 16h5l-3 5h-5zM34 16h5l-3 5h-5z"/><path fill="#22060A" d="m8.500 14.200 28.800-7.800 1.300 4.800L9.800 19z"/><path fill="#FBFAF6" d="m14.500 12.600 4.800-1.300-1.500 5.600-4.800 1.300zM24.200 10l4.800-1.300-1.500 5.600-4.800 1.300z"/><path fill="#CF2F3B" d="M20.500 25v11l9-5.500z"/>'],
  mic: ["#7B3BC9", '<path fill="none" stroke="#35116A" stroke-width="3" stroke-linecap="round" d="M14 22a10 10 0 0 0 20 0M24 32.500V39M18 39.500h12"/><rect fill="#FBFAF6" x="18" y="7" width="12" height="21" rx="6"/><path fill="#FFC94D" d="M18 15h12v2.600H18zM18 20h12v2.600H18z"/>'],
  telescope: ["#1B2B5E", '<path fill="#5E78D6" d="m22 26-6 14h3.800L24 30l4.200 10H32l-6-14z"/><path fill="#FBFAF6" d="m9.500 22 20-11.500 5 8.700-20 11.500z"/><path fill="#FFD166" d="m29.500 8.500 3.500-2 7.500 13-3.500 2z"/><path fill="#5E78D6" d="m6.500 25.500 3-1.700 3.200 5.500-3 1.700z"/><path fill="#FFD166" d="M12 8l1.100 2.900L16 12l-2.900 1.100L12 16l-1.100-2.900L8 12l2.900-1.100z"/>'],
  binoculars: ["#23707F", '<path fill="#0A3540" d="M14 9h7v6h-7zM27 9h7v6h-7zM21 18h6v8h-6z"/><path fill="#FBFAF6" d="M13.500 13.500h8V31H8zM26.500 13.500h8L40 31H26.500z"/><circle fill="#FBFAF6" cx="14.800" cy="31" r="7.300"/><circle fill="#FBFAF6" cx="33.200" cy="31" r="7.300"/><circle fill="#FFC15A" cx="14.800" cy="31" r="4"/><circle fill="#FFC15A" cx="33.200" cy="31" r="4"/>'],
  rosette: ["#D08A12", '<path fill="#C9372C" d="m16 25-4 15 6.500-2.500L22 42l3-13zM32 25l4 15-6.500-2.500L26 42l-3-13z"/><circle fill="#FBFAF6" cx="24" cy="19.500" r="13"/><circle fill="none" stroke="#D08A12" stroke-width="2" cx="24" cy="19.500" r="9.800"/><path fill="#6B3C00" d="m24 12.500 2.100 4.400 4.800.6-3.500 3.300.9 4.800-4.300-2.400-4.300 2.400.9-4.800-3.500-3.300 4.800-.6z"/>'],
  nib: ["#EC6A2C", '<path fill="#FBFAF6" d="M24 6c2.500 7 10 11 10 19l-5 9H19l-5-9c0-8 7.500-12 10-19z"/><path fill="#24324A" d="M18 35.500h12V41H18z"/><path fill="none" stroke="#7A2A04" stroke-width="2.200" d="M24 8v15"/><circle fill="#7A2A04" cx="24" cy="25" r="3"/>'],
  hammer: ["#8B5E34", '<path fill="#FFC44D" d="m22.500 19.500 5 5L14 40.500a3.500 3.500 0 0 1-5-5z"/><path fill="#FBFAF6" d="M18 13.500 26 7l13.500 13.500-3.500 3.500-3-1-5 5-9-9 4-4.500z"/><path fill="#3D2409" d="M33 23l3.500-3.500 4 4-3.500 3.500z"/>'],
  tee: ["#F0B41C", '<path fill="#FBFAF6" d="M18 9 7 15l4 8 4-2v18h18V21l4 2 4-8-11-6a6 6 0 0 1-12 0z"/><path fill="#7A5200" d="M17 9h2.500a4.500 4.500 0 0 0 9 0H31a7 7 0 0 1-14 0z"/><path fill="#E0452F" d="m24 20 1.700 3.600 3.900.5-2.900 2.700.8 3.900-3.500-1.900-3.500 1.900.8-3.900-2.900-2.700 3.900-.5z"/>'],
  hoodie: ["#2B7F52", '<path fill="#FBFAF6" d="M17 14 9 19 7 38h6l1-9v11h20V29l1 9h6l-2-19-8-5z"/><path fill="#0D3C24" d="M24 6c-5.500 0-9 4-9 9.500 2.500 3 5.500 4.500 9 4.500s6.500-1.500 9-4.500C33 10 29.500 6 24 6z"/><path fill="#2B7F52" d="M24 9.500c-3 0-5 2-5 5 1.500 1.500 3 2 5 2s3.500-.5 5-2c0-3-2-5-5-5z"/><path fill="#E9C46A" d="M21 19.800h1.900v6H21zM25.100 19.800H27v6h-1.900z"/><path fill="#0D3C24" d="M18.500 30h11l2.500 6H16z"/>'],
  shield: ["#33506E", '<path fill="#FBFAF6" d="M24 7l14 5v11c0 8.500-6 14.500-14 18-8-3.500-14-9.500-14-18V12z"/><path fill="#5FD3A5" d="M24 11.500V36c-6-3-10-7.500-10-13.500V15z"/>'],
  chart: ["#4A7A1E", '<path fill="#FBFAF6" d="M9 28h7v11H9zM20.500 21h7v18h-7zM32 13h7v26h-7z"/><path fill="none" stroke="#FFD04A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="m10 20 9-7 6 3 9-8"/>'],
  chat: ["#2A86C8", '<path fill="#0D3F66" d="M20 19h20v15h-4v6l-6-6H20z"/><path fill="#FBFAF6" d="M8 9h25v18H19l-6 6v-6H8z"/><path fill="#2A86C8" d="M13 14h15v2.800H13zM13 19.500h9v2.800h-9z"/>'],
  toolbox: ["#566173", '<path fill="none" stroke="#222A36" stroke-width="3.200" d="M18 17v-5h12v5"/><path fill="#FBFAF6" d="M8 17h32v21H8z"/><path fill="#222A36" d="M8 25h32v3H8z"/><path fill="#FFB84D" d="M21 22.500h6v8h-6z"/>'],
} satisfies Record<string, [string, string]>;
export type MarkId = keyof typeof MARKS;

// The first line that fits wins. A name is read before a job title, and a job title before the role.
const WORDS: [MarkId, RegExp][] = [
  ["telescope", /\b(antigravity|explorer|scout)\b/],
  ["flame", /\bcreative (pm|producer|director|manager)\b/],
  ["crown", /\b(l(10|[4-9])|principal|chief|ceo)\b/],
  ["compass", /\bsenior\b.*\b(pm|manager|planner)\b/],
  ["clipboard", /\b(pm|project manager|product manager|planner|coordinator)\b/],
  ["rosette", /\b(grader|judge|critic|reviewer)\b/],
  ["check", /\b(qa|verifier|tester|testing|checker)\b/],
  ["ticket", /\b(jira|tickets?|issues?)\b/],
  ["receipt", /\b(invoic\w*|billing|stripe|bookkeeper|accountant|finance|payments?)\b/],
  ["parcel", /\b(cro|shipping|courier|delivery|orders)\b/],
  ["rocket", /\b(release|deploy\w*|devops|launch)\b/],
  ["shield", /\b(security|safety|privacy)\b/],
  ["hoodie", /\b(hoodies?|sweatshirts?|apparel|fashion)\b/],
  ["tee", /\b(tee|tees|t-?shirts?|shirts?|merch)\b/],
  ["jacket", /\b(jackets?)\b/],
  ["cover", /\b(covers?|books?)\b/],
  ["photos", /\b(photos?|photographer|albums?)\b/],
  ["layout", /\b(layouts?|pages?|typeset\w*)\b/],
  ["clapper", /\b(videos?|films?|footage|editor|animator)\b/],
  ["mic", /\b(promo|audio|sound|voice|podcasts?|music)\b/],
  ["palette", /\b(images?|pictures?|illustrat\w*|art|artist)\b/],
  ["quill", /\b(poems?|poet|writer|copy|copywriter|newsletter|blog|author)\b/],
  ["megaphone", /\b(marketing|marketer|social|content|growth|ads?|scripts?|hooks?)\b/],
  ["binoculars", /\b(research\w*)\b/],
  ["chart", /\b(data|analy\w*|sales|numbers)\b/],
  ["chat", /\b(support|community|assistant|concierge|inbox)\b/],
  ["nib", /\b(design\w*|brand\w*)\b/],
  ["hammer", /\b(builder|maker|handyman|maintainer)\b/],
  ["rank1", /\b(l1|junior) .*\b(engineer|developer)\b/],
  ["rank3", /\b(l3|senior) .*\b(engineer|developer)\b/],
  ["rank2", /\b(engineer|developer|programmer|coder)\b/],
];
const ROLES: Record<string, MarkId> = { ceo: "crown", cto: "rank3", cmo: "megaphone", cfo: "receipt", security: "shield", engineer: "rank2", designer: "nib", pm: "clipboard", qa: "check", devops: "rocket", researcher: "binoculars", general: "toolbox" };

export function markFor(w: { name: string; title?: string | null; role?: string }): MarkId {
  for (const text of [w.name, w.title]) for (const [id, re] of WORDS) if (text && re.test(text.toLowerCase())) return id;
  return ROLES[w.role ?? ""] ?? "toolbox";
}
