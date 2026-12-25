/** Pure schedule, timezone overlap, analytics, URL state, and ICS export helpers. */

export const BLOCK_TYPES = ["deep", "meeting", "async", "rest"];

export const TIMEZONE_OPTIONS = [
  "Asia/Kolkata",
  "America/New_York",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "UTC",
];

export function defaultState() {
  const blocks = Array.from({ length: 24 }, (_, hour) => {
    if (hour >= 4 && hour <= 7) return "deep";
    if (hour === 13 || hour === 14) return "meeting";
    if (hour >= 8 && hour <= 12) return "async";
    return "rest";
  });
  return {
    clocks: [
      { id: "c1", label: "Builder (IST)", tz: "Asia/Kolkata", startHour: 10, endHour: 21 },
      { id: "c2", label: "Product (London)", tz: "Europe/London", startHour: 9, endHour: 18 },
      { id: "c3", label: "Eng (New York)", tz: "America/New_York", startHour: 9, endHour: 17 },
    ],
    blocks,
  };
}

/** Return the local integer hour (0-23) corresponding to a given UTC hour on referenceDate. */
export function localHourForUtc(utcHour, tz, referenceDate = new Date("2026-12-26T00:00:00Z")) {
  const d = new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate(), utcHour, 0, 0));
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" });
  return Number(fmt.format(d)) % 24;
}

export function isWithinWorkingHours(localHour, startHour, endHour) {
  if (startHour < endHour) {
    return localHour >= startHour && localHour < endHour;
  }
  return localHour >= startHour || localHour < endHour;
}

/** Compute UTC hours (0-23) where every active clock is inside its working window. */
export function computeGoldenOverlap(clocks, referenceDate = new Date("2026-12-26T00:00:00Z")) {
  if (!clocks.length) return [];
  const overlaps = [];
  for (let h = 0; h < 24; h += 1) {
    const allWorking = clocks.every((c) => isWithinWorkingHours(localHourForUtc(h, c.tz, referenceDate), c.startHour, c.endHour));
    if (allWorking) overlaps.push(h);
  }
  return overlaps;
}

export function computeFocusStats(blocks) {
  const counts = { deep: 0, meeting: 0, async: 0, rest: 0 };
  let streak = 0;
  let longestStreak = 0;
  blocks.forEach((b) => {
    const key = counts[b] !== undefined ? b : "rest";
    counts[key] += 1;
    if (key === "deep") {
      streak += 1;
      if (streak > longestStreak) longestStreak = streak;
    } else {
      streak = 0;
    }
  });
  const total = Math.max(1, blocks.length);
  return {
    counts,
    pct: {
      deep: Math.round((counts.deep / total) * 100),
      meeting: Math.round((counts.meeting / total) * 100),
      async: Math.round((counts.async / total) * 100),
      rest: Math.round((counts.rest / total) * 100),
    },
    longestDeepStreak: longestStreak,
  };
}

export function buildIcsCalendar(blocks, baseDateIso = "2026-12-26") {
  const [y, m, d] = baseDateIso.split("-").map(Number);
  const pad = (n) => String(n).padStart(2, "0");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Project 365 Studio//Chronos Grid//EN",
    "CALSCALE:GREGORIAN",
  ];
  let idx = 0;
  while (idx < 24) {
    const type = blocks[idx];
    if (type !== "deep" && type !== "meeting" && type !== "async") {
      idx += 1;
      continue;
    }
    let end = idx + 1;
    while (end < 24 && blocks[end] === type) end += 1;
    const summary = type === "deep" ? "Deep Work Block" : type === "meeting" ? "Team Meeting Window" : "Async Collaboration";
    const dtStart = `${y}${pad(m)}${pad(d)}T${pad(idx)}0000Z`;
    const dtEnd = end === 24 ? `${y}${pad(m)}${pad(d + 1)}T000000Z` : `${y}${pad(m)}${pad(d)}T${pad(end)}0000Z`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:chronos-${y}${pad(m)}${pad(d)}-${idx}@project365.invalid`,
      `DTSTAMP:${y}${pad(m)}${pad(d)}T000000Z`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `SUMMARY:${summary}`,
      "END:VEVENT"
    );
    idx = end;
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

export function encodeShareState(state) {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decodeShareState(token) {
  const normalized = token.replaceAll("-", "+").replaceAll("_", "/");
  const bin = atob(normalized);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  if (!parsed || !Array.isArray(parsed.clocks) || !Array.isArray(parsed.blocks) || parsed.blocks.length !== 24) {
    throw new Error("Invalid shared state payload");
  }
  return parsed;
}
