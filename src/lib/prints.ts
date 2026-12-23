// The prints that sit under Mosaic: one for each season, and one for each
// holiday. Left to itself, Mosaic hangs the print for today's date: a holiday's
// print on its days, otherwise the season's. Anyone can pin a print instead.
// Seasons follow the calendar months (spring is March to May, and so on). A holiday hangs for the week
// leading up to it (Thanksgiving for its whole week, Monday to Sunday), and New Year for the week after Christmas.

export type PrintId = "winter" | "spring" | "summer" | "autumn" | "newyear" | "valentine" | "july4" | "halloween" | "thanksgiving" | "christmas";
// What drifts through the print.
export type Fall = "snow" | "petal" | "firefly" | "leaf" | "spark";
type RGB = [number, number, number];

export interface Print {
  id: PrintId;
  name: string;
  holiday: boolean;
  when: string; // the days it hangs on its own, in words
  fall: Fall;
  // two colours for what falls, by night and by day
  night: [RGB, RGB];
  day: [RGB, RGB];
  water: number; // where the still water starts, as a share of the sheet's height
  density: number; // how much falls, 0 to 1
  top: number; // where the art starts, as a share of the sheet's height from its top: the words stay above it
  sink?: number; // a tall print sits this much lower (a share of its height), so it stays below the words
}

const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const pair = (a: string, b: string): [RGB, RGB] => [hex(a), hex(b)];

export const PRINTS: Print[] = [
  { id: "winter", name: "Winter", holiday: false, when: "December to February", fall: "snow", night: pair("#edf2fa", "#dfe7f2"), day: pair("#dbe5f2", "#ffffff"), water: 0.835, top: 0.6, density: 0.34 },
  { id: "spring", name: "Spring", holiday: false, when: "March to May", fall: "petal", night: pair("#fad0de", "#fff0f5"), day: pair("#ee9cb8", "#f7c6d6"), water: 0.875, top: 0.59, density: 0.2 },
  { id: "summer", name: "Summer", holiday: false, when: "June to August", fall: "firefly", night: pair("#d8f27a", "#ffe58a"), day: pair("#f4f7e4", "#fffbe6"), water: 0.87, top: 0.61, density: 0.16 },
  { id: "autumn", name: "Autumn", holiday: false, when: "September to November", fall: "leaf", night: pair("#d8452e", "#ec8a2f"), day: pair("#c8361f", "#e07b1c"), water: 0.875, top: 0.61, density: 0.19 },
  { id: "newyear", name: "New Year", holiday: true, when: "December 26 to January 1", fall: "spark", night: pair("#ffd77a", "#fff4d6"), day: pair("#d9a63a", "#f2c766"), water: 0.833, top: 0.41, density: 0.2, sink: 0.05 },
  { id: "valentine", name: "Valentine's Day", holiday: true, when: "February 8 to 14", fall: "petal", night: pair("#e2445e", "#f7a3b6"), day: pair("#c92c47", "#ec8199"), water: 0.847, top: 0.49, density: 0.2, sink: 0.03 },
  { id: "july4", name: "Fourth of July", holiday: true, when: "June 28 to July 4", fall: "spark", night: pair("#ff6b5a", "#cfe0ff"), day: pair("#d63a2b", "#5a7fd6"), water: 0.85, top: 0.54, density: 0.2, sink: 0.06 },
  { id: "halloween", name: "Halloween", holiday: true, when: "October 25 to 31", fall: "firefly", night: pair("#ff9a3c", "#ffc46b"), day: pair("#e0701a", "#f0a040"), water: 0.886, top: 0.57, density: 0.14 },
  { id: "thanksgiving", name: "Thanksgiving", holiday: true, when: "Thanksgiving week, Monday to Sunday", fall: "leaf", night: pair("#e0892e", "#c9542a"), day: pair("#d07a1c", "#b8441f"), water: 0.854, top: 0.54, density: 0.19 },
  { id: "christmas", name: "Christmas", holiday: true, when: "December 19 to 25", fall: "snow", night: pair("#f3f6fb", "#ffe2a8"), day: pair("#dbe5f2", "#ffffff"), water: 0.885, top: 0.52, density: 0.38 },
];

export const PRINT = Object.fromEntries(PRINTS.map((p) => [p.id, p])) as Record<PrintId, Print>;

// The fourth Thursday of November in a given year, as a day of the month.
export function thanksgivingDay(year: number) {
  const first = new Date(year, 10, 1).getDay(); // 0 Sunday … 4 Thursday
  return 1 + ((4 - first + 7) % 7) + 21;
}

// The print for a date, in the computer's own time zone.
export function printFor(d: Date): PrintId {
  const m = d.getMonth() + 1, day = d.getDate();
  // the week ending on a holiday (month, day), both ends included
  const weekTo = (hm: number, hd: number) => m === hm && day >= hd - 6 && day <= hd;
  if ((m === 12 && day >= 26) || (m === 1 && day === 1)) return "newyear";
  if (weekTo(12, 25)) return "christmas";
  if (weekTo(2, 14)) return "valentine";
  if (weekTo(7, 4) || (m === 6 && day >= 28)) return "july4";
  if (weekTo(10, 31)) return "halloween";
  // Thanksgiving week: Monday to Sunday around the fourth Thursday, which can run into December 1
  if (m === 11 || (m === 12 && day === 1)) {
    const y = d.getFullYear(), t = new Date(y, 10, thanksgivingDay(y)), at = new Date(y, m - 1, day);
    const away = Math.round((at.getTime() - t.getTime()) / 86_400_000);
    if (away >= -3 && away <= 3) return "thanksgiving";
  }
  if (m >= 3 && m <= 5) return "spring";
  if (m >= 6 && m <= 8) return "summer";
  if (m >= 9 && m <= 11) return "autumn";
  return "winter";
}
