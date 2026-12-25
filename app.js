import {
  TIMEZONE_OPTIONS,
  buildIcsCalendar,
  computeFocusStats,
  computeGoldenOverlap,
  decodeShareState,
  defaultState,
  encodeShareState,
  isWithinWorkingHours,
  localHourForUtc,
} from "./logic.mjs";

const STORAGE_KEY = "chronos-grid-state-v1";
const MAX_CLOCKS = 6;

const BLOCK_LABELS = { deep: "DW", meeting: "MT", async: "AS", rest: "·" };

let state = loadInitialState();
let activeBrush = "deep";
let timerSeconds = 50 * 60;
let timerInterval = null;
let selectedMinutes = 50;

function loadInitialState() {
  if (window.location.hash.startsWith("#state=")) {
    try {
      return decodeShareState(window.location.hash.slice(7));
    } catch (_err) {
      // Ignore malformed share links and fall back cleanly.
    }
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.clocks) && Array.isArray(parsed.blocks) && parsed.blocks.length === 24) {
        return parsed;
      }
    }
  } catch (_err) {
    // Ignore unavailable storage.
  }
  return defaultState();
}

function saveState() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (_err) {
    // Storage optional.
  }
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("is-visible");
  window.clearTimeout(showToast._t);
  showToast._t = window.setTimeout(() => el.classList.remove("is-visible"), 2400);
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function formatHourRange(hours) {
  if (!hours.length) return "none (adjust work hours)";
  return hours.map((h) => String(h).padStart(2, "0") + ":00").join(", ");
}

function renderMatrix() {
  const grid = document.getElementById("matrix-grid");
  grid.replaceChildren();
  const overlaps = computeGoldenOverlap(state.clocks);
  const overlapSet = new Set(overlaps);

  grid.appendChild(makeEl("div", "mg-head is-label", "CLOCK / UTC"));
  for (let h = 0; h < 24; h += 1) {
    const cell = makeEl("div", overlapSet.has(h) ? "mg-head is-overlap" : "mg-head", String(h).padStart(2, "0"));
    grid.appendChild(cell);
  }

  state.clocks.forEach((clock) => {
    const labelBox = makeEl("div", "mg-row-label");
    labelBox.appendChild(makeEl("span", "mg-row-title", clock.label));
    labelBox.appendChild(makeEl("span", "mg-row-sub", `${clock.tz} · ${clock.startHour}–${clock.endHour}h`));
    grid.appendChild(labelBox);

    for (let h = 0; h < 24; h += 1) {
      const lh = localHourForUtc(h, clock.tz);
      const working = isWithinWorkingHours(lh, clock.startHour, clock.endHour);
      const cls = ["mg-cell", working ? "is-work" : "", overlapSet.has(h) ? "is-overlap" : ""].filter(Boolean).join(" ");
      grid.appendChild(makeEl("div", cls, String(lh).padStart(2, "0")));
    }
  });

  const planLabel = makeEl("div", "mg-row-label");
  planLabel.appendChild(makeEl("span", "mg-row-title accent-deep", "Your Plan"));
  planLabel.appendChild(makeEl("span", "mg-row-sub", "Click hour to paint"));
  grid.appendChild(planLabel);

  for (let h = 0; h < 24; h += 1) {
    const b = state.blocks[h] || "rest";
    const btn = makeEl("button", `mg-plan-btn blk-${b}`, BLOCK_LABELS[b] || "·");
    btn.type = "button";
    btn.setAttribute("aria-label", `UTC ${String(h).padStart(2, "0")}:00 currently ${b}. Set to ${activeBrush}.`);
    btn.addEventListener("click", () => {
      state.blocks[h] = state.blocks[h] === activeBrush ? "rest" : activeBrush;
      saveState();
      renderAll();
    });
    grid.appendChild(btn);
  }

  renderMetrics(overlaps);
}

function renderMetrics(overlaps) {
  const stats = computeFocusStats(state.blocks);
  document.getElementById("stat-deep").textContent = `${stats.counts.deep}h (${stats.pct.deep}%)`;
  document.getElementById("stat-meeting").textContent = `${stats.counts.meeting}h (${stats.pct.meeting}%)`;
  document.getElementById("stat-streak").textContent = `${stats.longestDeepStreak}h`;
  document.getElementById("stat-overlap").textContent = `${overlaps.length}h`;

  document.getElementById("bar-deep").style.width = `${stats.pct.deep}%`;
  document.getElementById("bar-meeting").style.width = `${stats.pct.meeting}%`;
  document.getElementById("bar-async").style.width = `${stats.pct.async}%`;
  document.getElementById("bar-rest").style.width = `${Math.max(0, 100 - stats.pct.deep - stats.pct.meeting - stats.pct.async)}%`;

  document.getElementById("overlap-summary").textContent = "Golden UTC overlap: " + formatHourRange(overlaps);
}

function renderRoster() {
  const list = document.getElementById("roster-list");
  list.replaceChildren();
  document.getElementById("tz-count").textContent = `${state.clocks.length} / ${MAX_CLOCKS} clocks`;
  const addBtn = document.getElementById("btn-add-tz");
  addBtn.disabled = state.clocks.length >= MAX_CLOCKS;

  state.clocks.forEach((clock) => {
    const row = makeEl("div", "roster-item");
    const info = makeEl("div");
    info.appendChild(makeEl("div", "roster-name", clock.label));
    info.appendChild(makeEl("div", "mono muted", `${clock.tz} · Core ${String(clock.startHour).padStart(2, "0")}:00–${String(clock.endHour).padStart(2, "0")}:00`));
    row.appendChild(info);

    const rm = makeEl("button", "btn-remove", "Remove");
    rm.type = "button";
    rm.disabled = state.clocks.length <= 1;
    rm.addEventListener("click", () => {
      state.clocks = state.clocks.filter((c) => c.id !== clock.id);
      saveState();
      renderAll();
    });
    row.appendChild(rm);
    list.appendChild(row);
  });
}

function renderAll() {
  renderMatrix();
  renderRoster();
}

function updateUtcClock() {
  const now = new Date();
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mm = String(now.getUTCMinutes()).padStart(2, "0");
  const ss = String(now.getUTCSeconds()).padStart(2, "0");
  document.getElementById("utc-clock").textContent = `UTC ${hh}:${mm}:${ss}`;
}

function playEndChime() {
  if (!document.getElementById("sound-toggle").checked) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 528;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.8);
  } catch (_err) {
    // Ignore audio blocked errors.
  }
}

function renderTimer() {
  const m = String(Math.floor(timerSeconds / 60)).padStart(2, "0");
  const s = String(timerSeconds % 60).padStart(2, "0");
  document.getElementById("timer-display").textContent = `${m}:${s}`;
}

function stopTimer() {
  if (timerInterval !== null) {
    window.clearInterval(timerInterval);
    timerInterval = null;
  }
  document.getElementById("btn-timer-start").textContent = "Start";
}

function initControls() {
  // Populate timezone selector
  const select = document.getElementById("tz-select");
  TIMEZONE_OPTIONS.forEach((tz) => {
    const opt = makeEl("option", "", tz);
    opt.value = tz;
    select.appendChild(opt);
  });

  // Brushes
  document.querySelectorAll(".brush-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeBrush = btn.dataset.brush;
      document.querySelectorAll(".brush-btn").forEach((b) => b.classList.toggle("is-active", b === btn));
      renderMatrix();
    });
  });

  // Auto-protect focus: reserve overlaps for meetings, builder core non-overlap for deep work
  document.getElementById("btn-auto-plan").addEventListener("click", () => {
    const overlaps = new Set(computeGoldenOverlap(state.clocks));
    const anchor = state.clocks[0];
    state.blocks = Array.from({ length: 24 }, (_, h) => {
      const lh = localHourForUtc(h, anchor.tz);
      if (!isWithinWorkingHours(lh, anchor.startHour, anchor.endHour)) return "rest";
      if (overlaps.has(h)) return "meeting";
      return "deep";
    });
    saveState();
    renderAll();
    showToast("Auto-protected non-overlap core hours for Deep Work.");
  });

  // Reset
  document.getElementById("btn-reset").addEventListener("click", () => {
    state = defaultState();
    saveState();
    renderAll();
    showToast("Schedule reset to default.");
  });

  // Share link
  document.getElementById("btn-share").addEventListener("click", async () => {
    const token = encodeShareState(state);
    const shareUrl = `${window.location.origin}${window.location.pathname}#state=${token}`;
    window.history.replaceState(null, "", `#state=${token}`);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("Shareable grid URL copied to clipboard.");
    } catch (_err) {
      showToast("Share URL updated in address bar.");
    }
  });

  // ICS Export
  document.getElementById("btn-export-ics").addEventListener("click", () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const ics = buildIcsCalendar(state.blocks, todayIso);
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chronos-grid-${todayIso}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported chronos-grid-${todayIso}.ics`);
  });

  // Add Timezone modal
  const dialog = document.getElementById("tz-dialog");
  document.getElementById("btn-add-tz").addEventListener("click", () => {
    if (state.clocks.length < MAX_CLOCKS) dialog.showModal();
  });
  document.getElementById("btn-dialog-close").addEventListener("click", () => dialog.close());
  document.getElementById("btn-dialog-cancel").addEventListener("click", () => dialog.close());
  document.getElementById("tz-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const label = document.getElementById("tz-label").value.trim();
    const tz = document.getElementById("tz-select").value;
    const startHour = Number(document.getElementById("tz-start").value);
    const endHour = Number(document.getElementById("tz-end").value);
    if (!label || state.clocks.length >= MAX_CLOCKS) return;
    state.clocks.push({ id: `c-${Date.now()}`, label, tz, startHour, endHour });
    saveState();
    dialog.close();
    e.target.reset();
    document.getElementById("tz-start").value = "9";
    document.getElementById("tz-end").value = "18";
    renderAll();
    showToast(`Added ${label} (${tz}).`);
  });

  // Timer controls
  document.querySelectorAll("[data-minutes]").forEach((btn) => {
    btn.addEventListener("click", () => {
      stopTimer();
      selectedMinutes = Number(btn.dataset.minutes);
      timerSeconds = selectedMinutes * 60;
      document.querySelectorAll("[data-minutes]").forEach((b) => b.classList.toggle("is-active", b === btn));
      renderTimer();
    });
  });

  document.getElementById("btn-timer-start").addEventListener("click", () => {
    if (timerInterval !== null) {
      stopTimer();
      return;
    }
    document.getElementById("btn-timer-start").textContent = "Pause";
    timerInterval = window.setInterval(() => {
      timerSeconds -= 1;
      if (timerSeconds <= 0) {
        timerSeconds = 0;
        renderTimer();
        stopTimer();
        playEndChime();
        showToast("Focus block complete.");
        return;
      }
      renderTimer();
    }, 1000);
  });

  document.getElementById("btn-timer-reset").addEventListener("click", () => {
    stopTimer();
    timerSeconds = selectedMinutes * 60;
    renderTimer();
  });
}

initControls();
renderAll();
renderTimer();
updateUtcClock();
window.setInterval(updateUtcClock, 1000);
