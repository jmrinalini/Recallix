/* ==========================================================================
   Recallix Learning Techniques (Pomodoro Timer)
   ========================================================================== */

import { getAuthHeaders } from "./app.js";
import { showToast, triggerConfetti } from "./ui.js";

const POMODORO_MODES = {
  focus: { seconds: 25 * 60, label: "25-minute focus session" },
  short_break: { seconds: 5 * 60, label: "5-minute short break" },
  long_break: { seconds: 15 * 60, label: "15-minute long break" }
};

let currentMode = "focus";
let totalSeconds = POMODORO_MODES.focus.seconds;
let remainingSeconds = totalSeconds;
let timerStatus = "idle"; // "idle" | "running" | "paused"
let endTimestamp = 0;
let intervalId = null;

function formatClock(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

const POMODORO_CIRCUMFERENCE = 439.82;
let completedFocusToday = 0;

function renderTimerUI() {
  const displayEl = document.getElementById("pomodoro-display");
  const phaseEl = document.getElementById("pomodoro-phase-label");
  const progressEl = document.getElementById("pomodoro-progress-fill");
  const ringEl = document.getElementById("pomodoro-ring-fill");
  const countEl = document.getElementById("pomodoro-session-count");
  const toggleBtn = document.getElementById("pomodoro-toggle-btn");
  const toggleLabel = document.getElementById("pomodoro-toggle-label");
  if (!displayEl || !phaseEl || !progressEl || !toggleBtn || !toggleLabel) return;

  displayEl.textContent = formatClock(remainingSeconds);
  phaseEl.textContent = POMODORO_MODES[currentMode].label;
  if (countEl) {
    countEl.textContent = `${completedFocusToday} focus session${completedFocusToday === 1 ? "" : "s"} today`;
  }

  const elapsed = Math.max(0, totalSeconds - remainingSeconds);
  const pct = totalSeconds > 0 ? Math.min(100, Math.round((elapsed / totalSeconds) * 100)) : 0;
  progressEl.style.width = `${pct}%`;
  if (ringEl) {
    ringEl.style.strokeDashoffset = String(POMODORO_CIRCUMFERENCE * (1 - pct / 100));
  }

  document.querySelectorAll("[data-pomodoro-mode]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.pomodoroMode === currentMode);
  });

  let nextLabel = "Start";
  let nextIcon = "play";
  if (timerStatus === "running") {
    nextLabel = "Pause";
    nextIcon = "pause";
  } else if (timerStatus === "paused") {
    nextLabel = "Resume";
    nextIcon = "play";
  }

  toggleLabel.textContent = nextLabel;
  const oldIcon = toggleBtn.querySelector("svg, i");
  const newIcon = document.createElement("i");
  newIcon.setAttribute("data-lucide", nextIcon);
  if (oldIcon) {
    oldIcon.replaceWith(newIcon);
  }

  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function stopTimerInterval() {
  if (intervalId !== null) {
    window.clearInterval(intervalId);
    intervalId = null;
  }
}

function switchMode(mode) {
  if (!POMODORO_MODES[mode]) return;
  stopTimerInterval();
  timerStatus = "idle";
  currentMode = mode;
  totalSeconds = POMODORO_MODES[mode].seconds;
  remainingSeconds = totalSeconds;
  renderTimerUI();
}

async function recordCompletedFocusSession() {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"]) return;
  try {
    const res = await fetch("/api/activity/focus", {
      method: "POST",
      headers
    });
    if (res.ok) {
      const data = await res.json();
      const xp = Number(data?.gamification?.xp_awarded || 0);
      if (xp > 0) {
        showToast(`Focus session recorded! +${xp} XP`, "success");
      }
      window.dispatchEvent(new CustomEvent("recallix:data-updated"));
    }
  } catch {
    // Keep timer completion resilient if network is temporarily unavailable
  }
}

function handleSessionComplete() {
  stopTimerInterval();
  timerStatus = "idle";
  const completedMode = currentMode;
  if (completedMode === "focus") {
    completedFocusToday += 1;
    triggerConfetti();
  }
  const doneMsg =
    completedMode === "focus"
      ? "Focus session complete! Time for a break."
      : "Break finished! Ready for your next focus session.";
  showToast(doneMsg, "success");
  remainingSeconds = totalSeconds;
  renderTimerUI();

  if (completedMode === "focus") {
    recordCompletedFocusSession();
  }
}

function toggleTimer() {
  if (timerStatus === "running") {
    stopTimerInterval();
    remainingSeconds = Math.max(0, Math.ceil((endTimestamp - Date.now()) / 1000));
    timerStatus = "paused";
    renderTimerUI();
    return;
  }

  if (remainingSeconds <= 0) {
    remainingSeconds = totalSeconds;
  }
  endTimestamp = Date.now() + remainingSeconds * 1000;
  timerStatus = "running";
  renderTimerUI();

  stopTimerInterval();
  intervalId = window.setInterval(() => {
    const secsLeft = Math.max(0, Math.ceil((endTimestamp - Date.now()) / 1000));
    remainingSeconds = secsLeft;
    renderTimerUI();

    if (secsLeft <= 0) {
      handleSessionComplete();
    }
  }, 250);
}

function resetTimer() {
  stopTimerInterval();
  timerStatus = "idle";
  totalSeconds = POMODORO_MODES[currentMode].seconds;
  remainingSeconds = totalSeconds;
  renderTimerUI();
}

function initTechniquesModule() {
  document.querySelectorAll("[data-pomodoro-mode]").forEach((btn) => {
    btn.addEventListener("click", () => switchMode(btn.dataset.pomodoroMode));
  });

  const toggleBtn = document.getElementById("pomodoro-toggle-btn");
  const resetBtn = document.getElementById("pomodoro-reset-btn");
  if (toggleBtn) toggleBtn.addEventListener("click", toggleTimer);
  if (resetBtn) resetBtn.addEventListener("click", resetTimer);

  // Stop timer on sign-out so it doesn't keep ticking on the login screen
  window.addEventListener("recallix:auth-change", (event) => {
    if (!event.detail || !event.detail.uid) {
      resetTimer();
    }
  });

  renderTimerUI();
}

document.addEventListener("DOMContentLoaded", initTechniquesModule);
