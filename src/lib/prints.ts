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
  water: number; // where the still water starts, as a share of the sheet's height (past 1: this print has no open water)
  density: number; // how much falls, 0 to 1
  slide?: number; // tucked into the corner: how far right to slide the sheet, as a share of its width, so its subject clears the name
  ink: { night: Ink; day: Ink }; // the colours the app takes from this print, so its buttons belong to the picture
}
// press: what you press (white words on it). hover: the same, pointed at. link: words and marks in that colour.
// paper: the ground busy pages sink into, and the tint of the panes at night.
export interface Ink { press: string; hover: string; link: string; paper: string }

const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const pair = (a: string, b: string): [RGB, RGB] => [hex(a), hex(b)];

export const PRINTS: Print[] = [
  { id: "winter", name: "Winter", holiday: false, when: "December to February", fall: "snow", night: pair("#edf2fa", "#dfe7f2"), day: pair("#dbe5f2", "#ffffff"), water: 0.91, density: 0.34,
    ink: { night: { press: "#2f5fa6", hover: "#3a6cb6", link: "#94b6ee", paper: "#090d15" }, day: { press: "#23487f", hover: "#1c3b69", link: "#23487f", paper: "#e9eff6" } } },
  { id: "spring", name: "Spring", holiday: false, when: "March to May", fall: "petal", night: pair("#fad0de", "#fff0f5"), day: pair("#ee9cb8", "#f7c6d6"), water: 0.96, density: 0.2,
    ink: { night: { press: "#a3426f", hover: "#b04d7b", link: "#f0a6c6", paper: "#0b1019" }, day: { press: "#8f3560", hover: "#7a2b51", link: "#8f3560", paper: "#ecf1f8" } } },
  { id: "summer", name: "Summer", holiday: false, when: "June to August", fall: "firefly", night: pair("#d8f27a", "#ffe58a"), day: pair("#f4f7e4", "#fffbe6"), water: 0.95, density: 0.16,
    ink: { night: { press: "#1b6591", hover: "#1f6f9e", link: "#8ccbf0", paper: "#071019" }, day: { press: "#17587f", hover: "#114666", link: "#17587f", paper: "#e8f2f9" } } },
  { id: "autumn", name: "Autumn", holiday: false, when: "September to November", fall: "leaf", night: pair("#d8452e", "#ec8a2f"), day: pair("#c8361f", "#e07b1c"), water: 0.95, density: 0.19,
    ink: { night: { press: "#a9471b", hover: "#b54e20", link: "#f5ad84", paper: "#150c08" }, day: { press: "#963c14", hover: "#7e310f", link: "#963c14", paper: "#f6eeea" } } },
  { id: "newyear", name: "New Year", holiday: true, when: "December 26 to January 1", fall: "spark", night: pair("#ffd77a", "#fff4d6"), day: pair("#d9a63a", "#f2c766"), water: 0.945, density: 0.2,
    ink: { night: { press: "#84610f", hover: "#8c6812", link: "#ecc871", paper: "#100d09" }, day: { press: "#73520b", hover: "#5f4308", link: "#73520b", paper: "#f4f0e8" } } },
  { id: "valentine", name: "Valentine's Day", holiday: true, when: "February 8 to 14", fall: "petal", night: pair("#e2445e", "#f7a3b6"), day: pair("#c92c47", "#ec8199"), water: 1.2, density: 0.2,
    ink: { night: { press: "#b8324f", hover: "#c03a58", link: "#ffabbb", paper: "#180e18" }, day: { press: "#a02843", hover: "#861f37", link: "#a02843", paper: "#fbeff2" } } },
  { id: "july4", name: "Fourth of July", holiday: true, when: "June 28 to July 4", fall: "spark", night: pair("#ff6b5a", "#cfe0ff"), day: pair("#d63a2b", "#5a7fd6"), water: 0.93, density: 0.2, slide: 0.32,
    ink: { night: { press: "#5348b8", hover: "#5f54c6", link: "#b7b0fb", paper: "#0c0a18" }, day: { press: "#433a9a", hover: "#372f82", link: "#433a9a", paper: "#eeedf7" } } },
  { id: "halloween", name: "Halloween", holiday: true, when: "October 25 to 31", fall: "firefly", night: pair("#ff9a3c", "#ffc46b"), day: pair("#e0701a", "#f0a040"), water: 1.2, density: 0.14, slide: 0.17,
    ink: { night: { press: "#7a45a8", hover: "#8750b6", link: "#cfa6f0", paper: "#110a17" }, day: { press: "#65358f", hover: "#542a79", link: "#65358f", paper: "#f1ecf5" } } },
  { id: "thanksgiving", name: "Thanksgiving", holiday: true, when: "Thanksgiving week, Monday to Sunday", fall: "leaf", night: pair("#e0892e", "#c9542a"), day: pair("#d07a1c", "#b8441f"), water: 1.2, density: 0.19,
    ink: { night: { press: "#965310", hover: "#9f5a14", link: "#f3b877", paper: "#0c0f18" }, day: { press: "#80450c", hover: "#6a3908", link: "#80450c", paper: "#f1f2f6" } } },
  { id: "christmas", name: "Christmas", holiday: true, when: "December 19 to 25", fall: "snow", night: pair("#f3f6fb", "#ffe2a8"), day: pair("#dbe5f2", "#ffffff"), water: 1.2, density: 0.38,
    ink: { night: { press: "#1c6b45", hover: "#217a50", link: "#8fdcb2", paper: "#080c18" }, day: { press: "#17593a", hover: "#10472d", link: "#17593a", paper: "#ebf1f8" } } },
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
