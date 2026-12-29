/* ==========================================================================
   Recallix Dashboard Study Goal Card
   ========================================================================== */

import { getAuthHeaders } from "./app.js";
import { showToast, triggerConfetti } from "./ui.js";

const DAILY_GOAL_KEY = "recallix_daily_goal";
const DEFAULT_DAILY_GOAL = 10;

let todayActivity = 0;
let isGoalLoading = false;

function getSavedDailyGoal() {
  try {
    const raw = localStorage.getItem(DAILY_GOAL_KEY);
    const parsed = Number.parseInt(raw || "", 10);
    return Number.isFinite(parsed) && parsed >= 1 && parsed <= 500 ? parsed : DEFAULT_DAILY_GOAL;
  } catch {
    return DEFAULT_DAILY_GOAL;
  }
}

function saveDailyGoal(goal) {
  try {
    localStorage.setItem(DAILY_GOAL_KEY, String(goal));
  } catch {
    // Ignore storage failures
  }
}

function setGoalStatus(type, message, allowRetry = false) {
  const statusEl = document.getElementById("study-goal-status");
  if (!statusEl) return;

  if (!message) {
    statusEl.hidden = true;
    statusEl.replaceChildren();
    statusEl.className = "upload-status view-status-bar";
    return;
  }

  statusEl.className = `upload-status view-status-bar upload-status--${type}`;
  statusEl.replaceChildren();

  const msgWrap = document.createElement("div");
  msgWrap.className = "view-status-bar__msg";

  if (type === "loading") {
    const spinnerEl = document.createElement("span");
    spinnerEl.className = "spinner upload-status__spinner";
    spinnerEl.setAttribute("aria-hidden", "true");
    msgWrap.appendChild(spinnerEl);
  }

  const textEl = document.createElement("span");
  textEl.textContent = message;
  msgWrap.appendChild(textEl);
  statusEl.appendChild(msgWrap);

  if (allowRetry) {
    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "btn-secondary btn-sm";
    retryBtn.textContent = "Retry";
    retryBtn.addEventListener("click", loadStudyGoal);
    statusEl.appendChild(retryBtn);
  }

  statusEl.hidden = false;
}

const RING_CIRCUMFERENCE = 163.36;
let wasGoalReached = false;

function renderStudyGoal() {
  const goal = getSavedDailyGoal();
  const pct = Math.min(100, Math.round((todayActivity / goal) * 100));
  const reached = todayActivity >= goal;
  const remaining = Math.max(0, goal - todayActivity);

  document.getElementById("study-goal-count").textContent =
    `${todayActivity} / ${goal} actions today`;
  const remainingEl = document.getElementById("study-goal-remaining");
  if (remainingEl) {
    remainingEl.textContent = reached
      ? "Goal reached — great work!"
      : `${remaining} remaining to hit today's goal`;
  }
  document.getElementById("study-goal-percent").textContent = `${pct}%`;
  document.getElementById("study-goal-fill").style.width = `${pct}%`;

  const ringFillEl = document.getElementById("study-goal-ring-fill");
  if (ringFillEl) {
    ringFillEl.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - pct / 100));
  }

  document.getElementById("study-goal-badge").hidden = !reached;

  const cardEl = document.getElementById("study-goal-card");
  if (cardEl) {
    cardEl.classList.toggle("is-celebrating", reached);
  }

  if (reached && !wasGoalReached && todayActivity > 0) {
    showToast("Daily study goal reached!", "success");
    triggerConfetti();
  }
  wasGoalReached = reached;
}

async function loadStudyGoal() {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"] || isGoalLoading) return;

  isGoalLoading = true;
  setGoalStatus("loading", "Loading today's study activity...");

  try {
    const response = await fetch("/api/analytics", { headers });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const detail =
        data && typeof data.detail === "string"
          ? data.detail
          : `Failed to load study goal (HTTP ${response.status}).`;
      throw new Error(detail);
    }

    const week = Array.isArray(data?.week) ? data.week : [];
    const lastDay = week.length > 0 ? week[week.length - 1] : null;
    todayActivity = lastDay ? Number(lastDay.activity || 0) : 0;

    setGoalStatus("", "");
    renderStudyGoal();
  } catch (error) {
    const errMsg = error.message || "Unable to load study goal.";
    setGoalStatus("error", errMsg, true);
  } finally {
    isGoalLoading = false;
  }
}

function initStudyGoalEvents() {
  const editBtn = document.getElementById("study-goal-edit-btn");
  const cancelBtn = document.getElementById("study-goal-cancel-btn");
  const formEl = document.getElementById("study-goal-form");
  const inputEl = document.getElementById("study-goal-input");

  editBtn.addEventListener("click", () => {
    inputEl.value = String(getSavedDailyGoal());
    formEl.hidden = false;
    inputEl.focus();
  });

  cancelBtn.addEventListener("click", () => {
    formEl.hidden = true;
  });

  formEl.addEventListener("submit", (event) => {
    event.preventDefault();
    const nextGoal = Number.parseInt(inputEl.value, 10);
    if (!Number.isFinite(nextGoal) || nextGoal < 1 || nextGoal > 500) {
      showToast("Daily goal must be between 1 and 500.", "error");
      return;
    }
    saveDailyGoal(nextGoal);
    formEl.hidden = true;
    renderStudyGoal();
    showToast(`Daily goal set to ${nextGoal}`, "success");
  });
}

function isDashboardActive() {
  const hash = window.location.hash.replace(/^#/, "").toLowerCase();
  return hash === "" || hash === "dashboard";
}

function initStudyGoalModule() {
  initStudyGoalEvents();
  renderStudyGoal();

  window.addEventListener("recallix:auth-change", (event) => {
    if (event.detail && event.detail.uid) {
      loadStudyGoal();
    } else {
      todayActivity = 0;
      setGoalStatus("", "");
      renderStudyGoal();
    }
  });

  window.addEventListener("recallix:data-updated", () => {
    if (getAuthHeaders()["X-User-Id"]) {
      loadStudyGoal();
    }
  });

  window.addEventListener("hashchange", () => {
    if (getAuthHeaders()["X-User-Id"] && isDashboardActive()) {
      loadStudyGoal();
    }
  });

  if (getAuthHeaders()["X-User-Id"]) {
    loadStudyGoal();
  }
}

document.addEventListener("DOMContentLoaded", initStudyGoalModule);
