/* ==========================================================================
   Recallix Frontend Shell, Dashboard & Firebase Authentication
   ========================================================================== */

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { showToast, triggerConfetti } from "./ui.js";
import {
  getAuth,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  updateProfile
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

// Firebase Web configuration for Recallix (recallix-7e957)
const firebaseConfig = {
  apiKey: "AIzaSyCp2jI18PvlsBafaX29kbArNGDf5rmoLNc",
  authDomain: "recallix-7e957.firebaseapp.com",
  projectId: "recallix-7e957",
  storageBucket: "recallix-7e957.firebasestorage.app",
  messagingSenderId: "115924382033",
  appId: "1:115924382033:web:35bbac2614130df5f8e370",
  measurementId: "G-P137DH6W82"
};

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);

const EMPTY_DASHBOARD = {
  stats: {
    materials_uploaded: 0,
    flashcards_generated: 0,
    cards_mastered: 0,
    cards_revision: 0,
    learning_progress: 0,
    decks_count: 0,
    quizzes_taken: 0,
    average_quiz_score: 0
  },
  streak: {
    current: 0,
    longest: 0,
    total_active_days: 0,
    studied_today: false
  },
  week: [],
  recent_materials: [],
  recent_decks: [],
  recent_activity: []
};

const PUBLIC_HOME_ANCHORS = ["home", "features", "how-it-works", "about"];
const AUTH_VIEWS = ["login", "signup", "forgot-password"];
const APP_VIEWS = [
  "dashboard",
  "upload",
  "spaces",
  "documents",
  "flashcards",
  "quiz",
  "analytics",
  "revision",
  "techniques"
];

let currentUser = null;
let authResolved = false;
let pendingDisplayName = "";
let lastCelebratedMilestone = 0;
let lastKnownLevel = null;
let lastUnlockedKeys = null;
let lastMissionsDone = null;

// Escape HTML before inserting text into templates
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Minimal inline SVG fallback paths if Lucide CDN is slow or unavailable
const FALLBACK_SVG_PATHS = {
  "file-up": "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z M14 2v4a2 2 0 0 0 2 2h4 M12 12v6 M9 15l3-3 3 3",
  "file-text": "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z M14 2v4a2 2 0 0 0 2 2h4 M10 9H8 M16 13H8 M16 17H8",
  layers: "M12 2 2 7l10 5 10-5-10-5Z M2 17l10 5 10-5 M2 12l10 5 10-5",
  "trending-up": "M22 7 13.5 15.5 8.5 10.5 2 17 M16 7h6v6",
  zap: "M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z",
  timer: "M10 2h4 M12 14l4-4 M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z",
  sparkles: "M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3Z",
  award: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z M8.21 13.89 7 23l5-3 5 3-1.21-9.12",
  "check-circle-2": "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z M9 12l2 2 4-4",
  "rotate-ccw": "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
  "trash-2": "M3 6h18 M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6 M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  plus: "M5 12h14 M12 5v14",
  repeat: "m17 2 4 4-4 4 M3 11v-1a4 4 0 0 1 4-4h14 M7 22l-4-4 4-4 M21 13v1a4 4 0 0 1-4 4H3",
  "sliders-horizontal": "M21 4h-7 M10 4H3 M21 12h-9 M8 12H3 M21 20h-5 M12 20H3 M14 2v4 M8 10v4 M16 18v4",
  "arrow-right": "M5 12h14 M12 5l7 7-7 7",
  "circle-help": "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3 M12 17h.01",
  folder: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",
  "bar-chart-3": "M3 3v18h18 M18 17V9 M13 17V5 M8 17v-3",
  menu: "M4 12h16 M4 6h16 M4 18h16",
  target: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  trophy: "M6 9H4.5a2.5 2.5 0 0 1 0-5H6 M18 9h1.5a2.5 2.5 0 0 0 0-5H18 M4 22h16 M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22 M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22 M18 2H6v7a6 6 0 0 0 12 0V2Z",
  flame: "M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5Z",
  "alert-circle": "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z M12 8v4 M12 16h.01",
  "book-open": "M12 7v14 M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z",
  play: "M6 3l14 9-14 9V3z",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  snowflake: "M2 12h20 M12 2v20 M20 16l-4-4 4-4 M4 8l4 4-4 4 M16 4l-4 4-4-4 M8 20l4-4 4 4",
  shield: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
  crown: "M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z M5 21h14"
};

function renderFallbackIcons() {
  const SVG_NS = "http://www.w3.org/2000/svg";
  document.querySelectorAll("i[data-lucide]").forEach((el) => {
    const name = el.getAttribute("data-lucide") || "";
    const d = FALLBACK_SVG_PATHS[name] || FALLBACK_SVG_PATHS.sparkles;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.85");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("class", `lucide lucide-${name}`);
    svg.setAttribute("aria-hidden", "true");
    d.split(" M").forEach((part, idx) => {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", idx === 0 ? part : `M${part}`);
      svg.appendChild(path);
    });
    el.replaceWith(svg);
  });
}

// Refresh Lucide icons across static and dynamically rendered elements
function renderLucideIcons() {
  if (window.lucide && typeof window.lucide.createIcons === "function") {
    window.lucide.createIcons();
  }
  renderFallbackIcons();
}

// Resolve a friendly display name from Firebase user profile or email
function getUserDisplayName(user) {
  if (user && user.displayName && user.displayName.trim()) {
    return user.displayName.trim();
  }
  if (pendingDisplayName) {
    return pendingDisplayName;
  }
  if (user && user.email) {
    return user.email.split("@")[0];
  }
  return "Learner";
}

// Return local YYYY-MM-DD so streaks and missions align with the user's timezone
function getLocalDateIso() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// Development-only user headers (unverified X-User-Id; replace with Bearer ID token for production)
export function getAuthHeaders() {
  if (!currentUser) return {};
  return {
    "X-User-Id": currentUser.uid,
    "X-User-Email": currentUser.email || "",
    "X-User-Name": getUserDisplayName(currentUser),
    "X-Local-Date": getLocalDateIso()
  };
}

// Compute 1-2 character initials for the sidebar monogram
function getUserInitials(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "U";
}

// Map Firebase Auth error codes to concise user-facing messages
function getAuthErrorMessage(error) {
  const code = error && error.code ? error.code : "";
  const messages = {
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/invalid-credential": "Incorrect email or password. Please try again.",
    "auth/user-not-found": "No account was found with that email address.",
    "auth/wrong-password": "Incorrect password. Please try again.",
    "auth/email-already-in-use": "An account with this email already exists.",
    "auth/weak-password": "Password must be at least 6 characters long.",
    "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
    "auth/network-request-failed": "Network error. Check your connection and try again."
  };
  return messages[code] || "Something went wrong. Please try again.";
}

// Show or clear an inline alert inside an auth form
function setAlert(elementId, message, type = "error") {
  const alertEl = document.getElementById(elementId);
  if (!alertEl) return;

  if (!message) {
    alertEl.hidden = true;
    alertEl.innerHTML = "";
    alertEl.className = "auth-alert";
    return;
  }

  const iconName = type === "success" ? "check-circle-2" : "alert-circle";
  alertEl.className = `auth-alert auth-alert--${type}`;
  alertEl.innerHTML = `
    <i data-lucide="${iconName}"></i>
    <span>${escapeHtml(message)}</span>
  `;
  alertEl.hidden = false;
  renderLucideIcons();
}

function clearAllAuthAlerts() {
  setAlert("login-alert", "");
  setAlert("signup-alert", "");
  setAlert("forgot-alert", "");
}

// Toggle submit button busy state during async auth requests
function setButtonLoading(buttonId, isLoading, loadingLabel, defaultLabel) {
  const buttonEl = document.getElementById(buttonId);
  if (!buttonEl) return;
  buttonEl.disabled = isLoading;
  buttonEl.textContent = isLoading ? loadingLabel : defaultLabel;
}

// Render a clean empty state inside a dashboard list panel
function renderPanelEmpty(listEl, message, actionHref, actionLabel) {
  const emptyLi = document.createElement("li");
  emptyLi.className = "panel-empty";

  const textEl = document.createElement("p");
  textEl.textContent = message;
  emptyLi.appendChild(textEl);

  if (actionHref && actionLabel) {
    const linkEl = document.createElement("a");
    linkEl.href = actionHref;
    linkEl.className = "panel-link";
    linkEl.textContent = actionLabel;
    emptyLi.appendChild(linkEl);
  }

  listEl.replaceChildren(emptyLi);
}

// Build a 7-day fallback calendar if week data is not yet loaded
function buildFallbackWeek() {
  const shortDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const items = [];
  const now = new Date();
  for (let back = 6; back >= 0; back -= 1) {
    const day = new Date(now);
    day.setDate(now.getDate() - back);
    const yyyy = day.getFullYear();
    const mm = String(day.getMonth() + 1).padStart(2, "0");
    const dd = String(day.getDate()).padStart(2, "0");
    items.push({
      date: `${yyyy}-${mm}-${dd}`,
      label: shortDays[day.getDay()],
      activity: 0,
      active: false,
      is_today: back === 0
    });
  }
  return items;
}

// Render the 7-day weekly study activity calendar with interactive day inspection
function renderWeeklyStreakCalendar(rawWeek) {
  const calendarEl = document.getElementById("streak-week-calendar");
  const inspectorEl = document.getElementById("streak-day-inspector");
  if (!calendarEl) return;

  const weekItems = Array.isArray(rawWeek) && rawWeek.length === 7 ? rawWeek : buildFallbackWeek();
  const shortDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  calendarEl.replaceChildren();

  const cellEls = [];
  function selectStreakDay(idx) {
    const entry = weekItems[idx];
    if (!entry) return;
    const count = Number(entry.activity || 0);
    const isToday = entry.is_today !== undefined ? Boolean(entry.is_today) : idx === weekItems.length - 1;
    cellEls.forEach((el, i) => el.classList.toggle("is-selected", i === idx));
    if (inspectorEl) {
      let dayLabel = entry.label || "Day";
      if (entry.date) {
        const parsed = new Date(`${entry.date}T00:00:00`);
        dayLabel = Number.isNaN(parsed.getTime())
          ? entry.date
          : parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      }
      const suffix = isToday ? " (Today)" : "";
      if (entry.frozen && count === 0) {
        inspectorEl.textContent = `${dayLabel}${suffix}: Protected by Streak Freeze`;
      } else {
        inspectorEl.textContent = `${dayLabel}${suffix}: ${count} study action${count === 1 ? "" : "s"}`;
      }
    }
  }

  weekItems.forEach((entry, idx) => {
    const count = Number(entry.activity || 0);
    const isActive = entry.active !== undefined ? Boolean(entry.active) : count > 0;
    const isFrozen = Boolean(entry.frozen) && !isActive;
    const isToday = entry.is_today !== undefined ? Boolean(entry.is_today) : idx === weekItems.length - 1;

    let label = entry.label ? String(entry.label) : "";
    if (!label && entry.date) {
      const parsed = new Date(`${entry.date}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) {
        label = shortDays[parsed.getDay()];
      }
    }

    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "streak-day-flame";
    if (isActive) cell.classList.add("is-active");
    if (isFrozen) cell.classList.add("is-frozen");
    if (isToday) cell.classList.add("is-today");
    cell.setAttribute("role", "listitem");
    const dateText = entry.date ? String(entry.date) : label;
    const statusText = isFrozen
      ? "Protected by Streak Freeze"
      : count === 1
        ? "1 study action"
        : `${count} study actions`;
    cell.title = `${dateText}: ${statusText}`;
    cell.setAttribute("aria-label", `${dateText}: ${statusText}`);

    const labelEl = document.createElement("span");
    labelEl.className = "streak-day-flame__label";
    labelEl.textContent = label.slice(0, 1).toUpperCase();

    const flameWrap = document.createElement("span");
    flameWrap.className = "streak-day-flame__icon";
    flameWrap.setAttribute("aria-hidden", "true");
    flameWrap.innerHTML = isFrozen
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12h20M12 2v20M19 16l-3-4 3-4M5 8l3 4-3 4M16 5l-4 3-4-3M8 19l4-3 4 3"/></svg>`
      : `<svg viewBox="0 0 28 32" fill="none"><path class="streak-mini-outer" d="M14.5 2C15 7 19.5 9.5 22 13.5C24.5 17.5 25 23.5 21 27.5C18.8 29.8 16.5 31 14 31C9 31 4 27 4 21.5C4 16.5 7.2 13.2 9 10C10.2 7.8 10.6 5.2 10.3 3.5C12 4.3 13.5 3.6 14.5 2Z"/><path class="streak-mini-inner" d="M14.2 12.5C15.5 15.8 18.8 17.5 18.8 21.8C18.8 25.8 16.2 28.5 13.5 28.5C10.6 28.5 8.5 26 8.5 22.5C8.5 19.3 10.8 17.3 12.3 14.8C13.2 13.3 13.8 12.8 14.2 12.5Z"/></svg>`;

    cell.appendChild(flameWrap);
    cell.appendChild(labelEl);
    cell.addEventListener("mouseenter", () => selectStreakDay(idx));
    cell.addEventListener("click", () => selectStreakDay(idx));

    calendarEl.appendChild(cell);
    cellEls.push(cell);
  });

  if (weekItems.length > 0) {
    selectStreakDay(weekItems.length - 1);
  }
}

// Compute a personalized AI Study Coach recommendation from real SQLite stats
function renderAiStudyRecommendation(stats, streak, decks) {
  const titleEl = document.getElementById("dash-ai-title");
  const msgEl = document.getElementById("dash-ai-message");
  const ctaEl = document.getElementById("dash-ai-action-btn");
  const ctaLabelEl = document.getElementById("dash-ai-action-label");
  if (!titleEl || !msgEl || !ctaEl || !ctaLabelEl) return;

  const materials = Number(stats.materials_uploaded || 0);
  const totalCards = Number(stats.flashcards_generated || 0);
  const mastered = Number(stats.cards_mastered || 0);
  const revisionCount = Number(stats.cards_revision || 0);
  const unmastered = Math.max(0, totalCards - mastered);
  const quizzes = Number(stats.quizzes_taken || 0);
  const avgQuiz = Number(stats.average_quiz_score || 0);
  const studiedToday = Boolean(streak.studied_today);
  const topDeck = Array.isArray(decks) && decks.length > 0 ? decks[0] : null;
  const deckLabel = topDeck ? (topDeck.title || topDeck.filename || "your active deck") : "your active deck";

  if (materials === 0 || totalCards === 0) {
    titleEl.textContent = "Turn your notes into AI flashcards";
    msgEl.textContent =
      "Upload a PDF, DOCX, PPTX, or TXT file—or paste lecture notes—to generate your first interactive study deck.";
    ctaEl.href = "#upload";
    ctaLabelEl.textContent = "Upload Material";
  } else if (revisionCount > 0) {
    titleEl.textContent = `${revisionCount} card${revisionCount === 1 ? "" : "s"} flagged for revision`;
    msgEl.textContent = `Revisit your ${revisionCount} Still Learning card${revisionCount === 1 ? "" : "s"} to strengthen weak areas and raise mastery above ${Number(stats.learning_progress || 0)}%.`;
    ctaEl.href = "#revision";
    ctaLabelEl.textContent = "Start Revision";
  } else if (unmastered > 0) {
    titleEl.textContent = `${unmastered} card${unmastered === 1 ? "" : "s"} ready for active recall`;
    msgEl.textContent = studiedToday
      ? `Great consistency today! Continue studying "${deckLabel}" to push your mastery beyond ${Number(stats.learning_progress || 0)}%.`
      : `Keep your streak alive today—review "${deckLabel}" in the 3D study queue.`;
    ctaEl.href = "#flashcards";
    ctaLabelEl.textContent = "Continue Studying";
  } else if (quizzes === 0) {
    titleEl.textContent = "All flashcards mastered — test yourself!";
    msgEl.textContent =
      "You've mastered every generated card. Challenge your recall with an AI multiple-choice quiz.";
    ctaEl.href = "#quiz";
    ctaLabelEl.textContent = "Take AI Quiz";
  } else if (avgQuiz < 70) {
    titleEl.textContent = `Quiz average is ${avgQuiz}% — sharpen recall`;
    msgEl.textContent = `Take a focused quiz on "${deckLabel}" to reinforce concepts and push your accuracy past 80%.`;
    ctaEl.href = "#quiz";
    ctaLabelEl.textContent = "Retake Quiz";
  } else {
    titleEl.textContent = "Strong momentum across your decks";
    msgEl.textContent = `You've mastered ${mastered} cards with a ${avgQuiz}% quiz average. Explore topic insights or add new material.`;
    ctaEl.href = "#analytics";
    ctaLabelEl.textContent = "Explore Analytics";
  }
}

function formatActivityTime(ts) {
  if (!ts) return "";
  const raw = String(ts).trim();
  const hasZone = raw.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(raw);
  const iso = raw.includes("T") ? (hasZone ? raw : `${raw}Z`) : `${raw.replace(" ", "T")}Z`;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return raw.slice(0, 10);
  return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const MISSION_ROUTES = {
  upload_doc: "#upload",
  review_cards: "#flashcards",
  revise_cards: "#revision",
  complete_quiz: "#quiz"
};

function renderGamification(gam) {
  const data = gam || {
    total_xp: 0,
    level: "Beginner",
    next_level: "Learner",
    xp_in_level: 0,
    xp_for_next: 100,
    progress_percent: 0,
    streak_freezes: 0,
    missions: [],
    achievements: []
  };

  const levelEl = document.getElementById("dash-level-name");
  const xpTotalEl = document.getElementById("dash-xp-total");
  const xpFillEl = document.getElementById("dash-xp-fill");
  const xpNextEl = document.getElementById("dash-xp-next");
  const freezeCountEl = document.getElementById("dash-freeze-count");

  if (levelEl) levelEl.textContent = data.level || "Beginner";
  if (xpTotalEl) xpTotalEl.textContent = `${Number(data.total_xp || 0)} XP`;
  if (xpFillEl) xpFillEl.style.width = `${Number(data.progress_percent || 0)}%`;
  if (xpNextEl) {
    if (data.next_level) {
      const rem = Math.max(0, Number(data.xp_for_next || 0) - Number(data.xp_in_level || 0));
      xpNextEl.textContent = `${rem} XP to ${data.next_level}`;
    } else {
      xpNextEl.textContent = "Max level reached!";
    }
  }
  if (freezeCountEl) freezeCountEl.textContent = String(Number(data.streak_freezes || 0));

  if (lastKnownLevel && data.level && lastKnownLevel !== data.level) {
    showToast(`Level up! You are now a ${data.level}`, "success");
    triggerConfetti();
  }
  lastKnownLevel = data.level || "Beginner";

const MISSION_META = {
  upload_doc: { icon: "file-up", tone: "emerald", desc: "Add lecture notes or a PDF to your library" },
  review_cards: { icon: "layers", tone: "violet", desc: "Practice active recall with your flashcards" },
  revise_cards: { icon: "repeat", tone: "amber", desc: "Turn Still Learning cards into Mastered" },
  complete_quiz: { icon: "circle-help", tone: "sky", desc: "Test your understanding with an AI quiz" }
};

  // Today's Missions challenge cards
  const missions = Array.isArray(data.missions) ? data.missions : [];
  const missionsListEl = document.getElementById("dash-missions-list");
  const missionsMetaEl = document.getElementById("dash-missions-meta");
  const missionsBadgeEl = document.getElementById("dash-missions-badge");
  const completedCount = missions.filter((m) => Boolean(m.completed_at)).length;
  const allDone = missions.length > 0 && completedCount === missions.length;

  if (missionsMetaEl) {
    missionsMetaEl.textContent = `${completedCount} of ${missions.length} completed`;
  }
  if (missionsBadgeEl) {
    missionsBadgeEl.hidden = !allDone;
  }
  if (lastMissionsDone === false && allDone) {
    showToast("All daily missions completed!", "success");
    triggerConfetti();
  }
  lastMissionsDone = allDone;

  if (missionsListEl) {
    missionsListEl.replaceChildren();
    if (missions.length === 0) {
      const emptyLi = document.createElement("li");
      emptyLi.className = "panel-empty";
      emptyLi.textContent = "Missions will appear as soon as your workspace loads.";
      missionsListEl.appendChild(emptyLi);
    } else {
      missions.forEach((m) => {
        const done = Boolean(m.completed_at);
        const current = Number(m.current_count || 0);
        const target = Math.max(1, Number(m.target_count || 1));
        const pct = Math.min(100, Math.round((current / target) * 100));
        const meta = MISSION_META[m.mission_key] || {
          icon: "sparkles",
          tone: "violet",
          desc: "Complete this study challenge"
        };

        const li = document.createElement("li");
        li.className = `dash-mission-card dash-mission-card--${meta.tone}${done ? " is-done" : ""}`;
        li.setAttribute("role", "button");
        li.setAttribute("tabindex", "0");
        const navigateMission = () => {
          window.location.hash = MISSION_ROUTES[m.mission_key] || "#upload";
        };
        li.addEventListener("click", navigateMission);
        li.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            navigateMission();
          }
        });

        const iconBox = document.createElement("span");
        iconBox.className = `dash-mission-card__icon dash-tone--${meta.tone}`;
        const iconEl = document.createElement("i");
        iconEl.setAttribute("data-lucide", done ? "check-circle-2" : meta.icon);
        iconBox.appendChild(iconEl);

        const bodyEl = document.createElement("div");
        bodyEl.className = "dash-mission-card__body";

        const topRow = document.createElement("div");
        topRow.className = "dash-mission-card__top";

        const titleEl = document.createElement("span");
        titleEl.className = "dash-mission-card__title";
        titleEl.textContent = m.title || "Study mission";

        const xpEl = document.createElement("span");
        xpEl.className = "dash-mission-xp";
        xpEl.textContent = done ? `✓ +${Number(m.xp_reward || 0)} XP` : `+${Number(m.xp_reward || 0)} XP`;

        topRow.appendChild(titleEl);
        topRow.appendChild(xpEl);

        const descEl = document.createElement("div");
        descEl.className = "dash-mission-card__desc";
        descEl.textContent = meta.desc;

        const progRow = document.createElement("div");
        progRow.className = "dash-mission-card__prog";

        const barEl = document.createElement("div");
        barEl.className = "dash-mission-bar";
        const barFill = document.createElement("div");
        barFill.className = "dash-mission-bar__fill";
        barFill.style.width = `${pct}%`;
        barEl.appendChild(barFill);

        const countEl = document.createElement("span");
        countEl.className = "dash-mission-count";
        countEl.textContent = `${current}/${target}`;

        progRow.appendChild(barEl);
        progRow.appendChild(countEl);

        bodyEl.appendChild(topRow);
        bodyEl.appendChild(descEl);
        bodyEl.appendChild(progRow);

        li.appendChild(iconBox);
        li.appendChild(bodyEl);
        missionsListEl.appendChild(li);
      });
    }
  }

  // Study Achievements Badge Collection
  const achievements = Array.isArray(data.achievements) ? data.achievements : [];
  const achGridEl = document.getElementById("dash-achievements-grid");
  const achMetaEl = document.getElementById("dash-achievements-meta");
  const unlockedList = achievements.filter((a) => Boolean(a.unlocked));

  if (achMetaEl) {
    achMetaEl.textContent = `${unlockedList.length} of ${achievements.length} unlocked`;
  }

  const currentKeys = new Set(unlockedList.map((a) => a.key));
  if (lastUnlockedKeys !== null) {
    unlockedList.forEach((a) => {
      if (!lastUnlockedKeys.has(a.key)) {
        showToast(`Achievement unlocked: ${a.title}!`, "success");
        triggerConfetti();
      }
    });
  }
  lastUnlockedKeys = currentKeys;

  if (achGridEl) {
    achGridEl.replaceChildren();
    achievements.forEach((ach) => {
      const tone = ach.tone || "violet";
      const tile = document.createElement("div");
      tile.className = `dash-badge-tile dash-badge-tile--${tone}${ach.unlocked ? " is-unlocked" : ""}`;
      tile.title = `${ach.title}: ${ach.desc}`;

      const iconWrap = document.createElement("span");
      iconWrap.className = `dash-badge-tile__icon dash-tone--${tone}`;
      const iconEl = document.createElement("i");
      iconEl.setAttribute("data-lucide", ach.icon || "award");
      iconWrap.appendChild(iconEl);

      const titleEl = document.createElement("span");
      titleEl.className = "dash-badge-tile__title";
      titleEl.textContent = ach.title;

      const descEl = document.createElement("span");
      descEl.className = "dash-badge-tile__desc";
      descEl.textContent = ach.desc || "";

      const xpTag = document.createElement("span");
      xpTag.className = "dash-badge-tile__xp";
      xpTag.textContent = ach.unlocked ? "Unlocked" : `+${Number(ach.xp || 25)} XP`;

      tile.appendChild(iconWrap);
      tile.appendChild(titleEl);
      tile.appendChild(descEl);
      tile.appendChild(xpTag);
      achGridEl.appendChild(tile);
    });
  }
}

// Render dashboard heading, stat cards, materials, and flashcard decks from real DB data
function renderDashboard(user, summary = EMPTY_DASHBOARD) {
  const displayName = getUserDisplayName(user);
  const headingEl = document.getElementById("welcome-heading");
  const subtitleEl = document.getElementById("welcome-subtitle");
  const statsGridEl = document.getElementById("stats-grid");
  const materialsListEl = document.getElementById("recent-materials-list");
  const decksListEl = document.getElementById("recent-decks-list");

  const stats = summary.stats || EMPTY_DASHBOARD.stats;
  const streak = summary.streak || EMPTY_DASHBOARD.streak;
  const materials = Array.isArray(summary.recent_materials) ? summary.recent_materials : [];
  const decks = Array.isArray(summary.recent_decks) ? summary.recent_decks : [];
  const activityList = Array.isArray(summary.recent_activity) ? summary.recent_activity : [];
  const activityListEl = document.getElementById("recent-activity-list");

  const streakDays = Number(streak.current || 0);
  const longestDays = Number(streak.longest || 0);
  const totalActiveDays = Number(streak.total_active_days || 0);
  const studiedToday = Boolean(streak.studied_today);
  const streakNumEl = document.getElementById("streak-current-number");
  const streakValueEl = document.getElementById("streak-current-value");
  const streakLongestEl = document.getElementById("streak-longest-value");
  const streakTotalEl = document.getElementById("streak-total-days");
  const streakBadgeEl = document.getElementById("streak-today-badge");
  const streakFlameEl = document.getElementById("streak-flame-icon");
  const streakMilestoneEl = document.getElementById("streak-milestone-badge");
  const streakCardEl = document.getElementById("study-streak-card");

  if (streakNumEl) {
    streakNumEl.textContent = String(streakDays);
  }
  if (streakValueEl) {
    streakValueEl.textContent = `${streakDays} day${streakDays === 1 ? "" : "s"} streak`;
  }
  if (streakLongestEl) {
    streakLongestEl.textContent = `Longest: ${longestDays} day${longestDays === 1 ? "" : "s"}`;
  }
  if (streakTotalEl) {
    streakTotalEl.textContent = `Active days: ${totalActiveDays}`;
  }
  if (streakBadgeEl) {
    streakBadgeEl.textContent = studiedToday
      ? "Studied today"
      : totalActiveDays > 0 && streakDays === 0
        ? "Study today to restart"
        : "Study today";
    streakBadgeEl.className = studiedToday ? "dash-today-status is-done" : "dash-today-status";
  }
  if (streakFlameEl) {
    const isActive = streakDays > 0 || studiedToday;
    streakFlameEl.classList.toggle("is-active", isActive);
    if (studiedToday) {
      streakFlameEl.classList.remove("is-pulsing");
      void streakFlameEl.offsetWidth;
      streakFlameEl.classList.add("is-pulsing");
    }
  }
  const milestoneHit = [3, 7, 14, 30, 100].includes(streakDays);
  if (streakMilestoneEl) {
    streakMilestoneEl.hidden = !milestoneHit;
    if (milestoneHit) {
      streakMilestoneEl.textContent = `${streakDays}-day milestone!`;
      if (lastCelebratedMilestone !== streakDays) {
        lastCelebratedMilestone = streakDays;
        showToast(`🔥 ${streakDays}-day study streak milestone!`, "success");
        triggerConfetti();
      }
    }
  }
  if (streakCardEl) {
    streakCardEl.classList.toggle("is-celebrating", milestoneHit);
  }
  renderWeeklyStreakCalendar(summary.week);
  renderAiStudyRecommendation(stats, streak, decks);
  renderGamification(summary.gamification);

  const duePillEl = document.getElementById("dash-due-pill");
  const dueToday = Number(summary.due_summary?.due_today || 0);
  if (duePillEl) {
    duePillEl.hidden = dueToday <= 0;
    if (dueToday > 0) {
      duePillEl.textContent = `${dueToday} due for review`;
    }
  }

  headingEl.textContent = `Welcome back, ${displayName}`;
  if (streakDays >= 3) {
    subtitleEl.textContent = `${streakDays}-day streak going strong. Keep the momentum alive today.`;
  } else if (stats.materials_uploaded > 0) {
    subtitleEl.textContent = "Your personal study space is ready. Pick up where you left off.";
  } else {
    subtitleEl.textContent = "Upload your first study document to generate AI flashcards and start studying.";
  }

  // Continue Learning Spotlight + Top Button
  const topDeck = decks.length > 0 ? decks[0] : null;
  const topMat = materials.length > 0 ? materials[0] : null;
  const continueTitleEl = document.getElementById("dash-continue-title");
  const continueMetaEl = document.getElementById("dash-continue-meta");
  const continueFillEl = document.getElementById("dash-continue-fill");
  const continuePctEl = document.getElementById("dash-continue-pct");
  const continueBtnEl = document.getElementById("dash-continue-btn");
  const continueTopBtn = document.getElementById("dash-continue-top-btn");

  if (topDeck) {
    const deckTitle = topDeck.title || topDeck.filename || "Study Deck";
    const cardCount = Number(topDeck.card_count || 0);
    const pct = Number(topDeck.progress || 0);
    if (continueTitleEl) continueTitleEl.textContent = deckTitle;
    if (continueMetaEl) {
      continueMetaEl.textContent = `${topDeck.filename ? `${topDeck.filename} · ` : ""}${cardCount} flashcard${cardCount === 1 ? "" : "s"}`;
    }
    if (continueFillEl) continueFillEl.style.width = `${pct}%`;
    if (continuePctEl) continuePctEl.textContent = `${pct}%`;
    if (continueBtnEl) {
      continueBtnEl.onclick = () => {
        if (topDeck.deck_id) {
          window.dispatchEvent(new CustomEvent("recallix:open-deck", { detail: { deckId: topDeck.deck_id } }));
        }
        window.location.hash = "#flashcards";
      };
    }
    if (continueTopBtn) {
      continueTopBtn.href = "#flashcards";
      continueTopBtn.onclick = (e) => {
        if (topDeck.deck_id) {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent("recallix:open-deck", { detail: { deckId: topDeck.deck_id } }));
          window.location.hash = "#flashcards";
        }
      };
    }
  } else if (topMat) {
    if (continueTitleEl) continueTitleEl.textContent = topMat.filename || "Uploaded Document";
    if (continueMetaEl) continueMetaEl.textContent = `${Number(topMat.card_count || 0)} flashcards · Ready to study`;
    if (continueFillEl) continueFillEl.style.width = "0%";
    if (continuePctEl) continuePctEl.textContent = "0%";
    if (continueBtnEl) {
      continueBtnEl.onclick = () => {
        window.location.hash = "#documents";
      };
    }
    if (continueTopBtn) {
      continueTopBtn.href = "#documents";
      continueTopBtn.onclick = null;
    }
  } else {
    if (continueTitleEl) continueTitleEl.textContent = "Start your first study deck";
    if (continueMetaEl) continueMetaEl.textContent = "Upload a PDF, DOCX, PPTX, or TXT file to begin.";
    if (continueFillEl) continueFillEl.style.width = "0%";
    if (continuePctEl) continuePctEl.textContent = "0%";
    if (continueBtnEl) {
      continueBtnEl.onclick = () => {
        window.location.hash = "#upload";
      };
    }
    if (continueTopBtn) {
      continueTopBtn.href = "#upload";
      continueTopBtn.onclick = null;
    }
  }

  const statCards = [
    {
      label: "Materials Uploaded",
      value: String(stats.materials_uploaded),
      meta: stats.materials_uploaded === 1 ? "1 study document" : `${stats.materials_uploaded} study documents`,
      icon: "file-text",
      href: stats.materials_uploaded > 0 ? "#documents" : "#upload"
    },
    {
      label: "Flashcards Generated",
      value: String(stats.flashcards_generated),
      meta: `${stats.decks_count} active deck${stats.decks_count === 1 ? "" : "s"}`,
      icon: "layers",
      href: "#flashcards"
    },
    {
      label: "Learning Progress",
      value: `${stats.learning_progress}%`,
      meta:
        stats.quizzes_taken > 0
          ? `${stats.cards_mastered} of ${stats.flashcards_generated} mastered · ${stats.average_quiz_score}% quiz avg`
          : `${stats.cards_mastered} of ${stats.flashcards_generated} mastered`,
      icon: "trending-up",
      href: "#analytics"
    }
  ];

  statsGridEl.replaceChildren();
  statCards.forEach((stat) => {
    const linkCard = document.createElement("a");
    linkCard.href = stat.href;
    linkCard.className = "dash-kpi";

    const topEl = document.createElement("div");
    topEl.className = "dash-kpi__top";

    const labelEl = document.createElement("span");
    labelEl.className = "dash-kpi__label";
    labelEl.textContent = stat.label;

    const iconEl = document.createElement("i");
    iconEl.setAttribute("data-lucide", stat.icon);
    iconEl.className = "dash-kpi__icon";

    topEl.appendChild(labelEl);
    topEl.appendChild(iconEl);

    const valueEl = document.createElement("div");
    valueEl.className = "dash-kpi__value";
    valueEl.textContent = stat.value;

    const metaEl = document.createElement("div");
    metaEl.className = "dash-kpi__meta";
    metaEl.textContent = stat.meta;

    linkCard.appendChild(topEl);
    linkCard.appendChild(valueEl);
    linkCard.appendChild(metaEl);
    statsGridEl.appendChild(linkCard);
  });

  if (materials.length === 0) {
    renderPanelEmpty(
      materialsListEl,
      "No materials uploaded yet.",
      "#upload",
      "Upload your first document"
    );
  } else {
    materialsListEl.replaceChildren();
    materials.forEach((item) => {
      const li = document.createElement("li");
      li.className = "dash-feed-row dash-feed-row--clickable";
      li.title = "Open in Document Library";
      li.addEventListener("click", () => {
        window.location.hash = "#documents";
      });

      const main = document.createElement("div");
      main.className = "dash-feed-row__main";

      const iconEl = document.createElement("i");
      iconEl.setAttribute("data-lucide", "file-text");
      iconEl.className = "dash-feed-row__icon";

      const textWrap = document.createElement("div");
      textWrap.className = "dash-feed-row__text";

      const fname = item.filename || "Document";
      const extParts = fname.split(".");
      const extLabel = extParts.length > 1 ? extParts.pop().toUpperCase() : "FILE";

      const titleEl = document.createElement("div");
      titleEl.className = "dash-feed-row__title";
      titleEl.textContent = fname;

      const subEl = document.createElement("div");
      subEl.className = "dash-feed-row__sub";
      const pages = Number(item.page_count || 0);
      subEl.textContent = `${extLabel} · ${pages} page${pages === 1 ? "" : "s"}`;

      textWrap.appendChild(titleEl);
      textWrap.appendChild(subEl);
      main.appendChild(iconEl);
      main.appendChild(textWrap);

      const metaRight = document.createElement("span");
      metaRight.className = "dash-feed-row__meta";
      metaRight.textContent = `${Number(item.card_count || 0)} cards`;

      li.appendChild(main);
      li.appendChild(metaRight);
      materialsListEl.appendChild(li);
    });
  }

  if (decks.length === 0) {
    renderPanelEmpty(
      decksListEl,
      "No flashcard decks yet.",
      "#upload",
      "Generate a deck"
    );
  } else {
    decksListEl.replaceChildren();
    decks.forEach((deck) => {
      const li = document.createElement("li");
      li.className = "dash-feed-row";

      const main = document.createElement("div");
      main.className = "dash-feed-row__main";

      const iconEl = document.createElement("i");
      iconEl.setAttribute("data-lucide", "layers");
      iconEl.className = "dash-feed-row__icon";

      const textWrap = document.createElement("div");
      textWrap.className = "dash-feed-row__text";

      const titleEl = document.createElement("div");
      titleEl.className = "dash-feed-row__title";
      titleEl.textContent = deck.title || deck.filename || "Study Deck";

      const subEl = document.createElement("div");
      subEl.className = "dash-feed-row__sub";
      subEl.textContent = `${deck.filename || ""} · ${Number(deck.card_count || 0)} cards`;

      textWrap.appendChild(titleEl);
      textWrap.appendChild(subEl);
      main.appendChild(iconEl);
      main.appendChild(textWrap);

      const rightWrap = document.createElement("div");
      rightWrap.className = "dash-feed-row__actions";

      const progressPct = Number(deck.progress || 0);
      const pctEl = document.createElement("span");
      pctEl.className = "dash-feed-row__meta";
      pctEl.textContent = `${progressPct}%`;
      rightWrap.appendChild(pctEl);

      if (deck.deck_id !== undefined && deck.deck_id !== null) {
        const studyBtn = document.createElement("button");
        studyBtn.type = "button";
        studyBtn.className = "dash-text-btn";
        studyBtn.textContent = "Study";
        studyBtn.addEventListener("click", () => {
          window.dispatchEvent(
            new CustomEvent("recallix:open-deck", { detail: { deckId: deck.deck_id } })
          );
          window.location.hash = "#flashcards";
        });
        rightWrap.appendChild(studyBtn);

        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "icon-btn icon-btn--danger";
        const deckName = deck.title || deck.filename || "deck";
        deleteBtn.setAttribute("aria-label", `Delete ${deckName}`);
        deleteBtn.title = "Delete deck";
        const trashIcon = document.createElement("i");
        trashIcon.setAttribute("data-lucide", "trash-2");
        deleteBtn.appendChild(trashIcon);
        deleteBtn.addEventListener("click", () => {
          window.dispatchEvent(
            new CustomEvent("recallix:request-delete-deck", {
              detail: {
                deck_id: deck.deck_id,
                title: deck.title,
                filename: deck.filename
              }
            })
          );
        });
        rightWrap.appendChild(deleteBtn);
      }

      li.appendChild(main);
      li.appendChild(rightWrap);
      decksListEl.appendChild(li);
    });
  }

  if (activityListEl) {
    if (activityList.length === 0) {
      renderPanelEmpty(
        activityListEl,
        "No study activity recorded yet.",
        "#upload",
        "Upload a document"
      );
    } else {
      activityListEl.replaceChildren();
      activityList.forEach((act) => {
        const li = document.createElement("li");
        li.className = "dash-feed-row dash-feed-row--clickable";
        li.setAttribute("role", "link");
        li.setAttribute("tabindex", "0");
        const navigateActivity = () => {
          if (act.type === "flashcard" && act.deck_id && act.href === "#flashcards") {
            window.dispatchEvent(
              new CustomEvent("recallix:open-deck", { detail: { deckId: act.deck_id } })
            );
          }
          if (act.href) window.location.hash = act.href;
        };
        li.addEventListener("click", navigateActivity);
        li.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            navigateActivity();
          }
        });

        const main = document.createElement("div");
        main.className = "dash-feed-row__main";

        let iconName = "sparkles";
        let iconTone = "";
        if (act.type === "upload") {
          iconName = "file-up";
          iconTone = " dash-feed-row__icon--violet";
        } else if (act.type === "quiz") {
          iconName = "award";
          iconTone = " dash-feed-row__icon--navy";
        } else if (act.type === "flashcard") {
          iconName = act.rating === "known" ? "check-circle-2" : "rotate-ccw";
          iconTone = act.rating === "known" ? " dash-feed-row__icon--success" : " dash-feed-row__icon--amber";
        }
        const iconEl = document.createElement("i");
        iconEl.setAttribute("data-lucide", iconName);
        iconEl.className = `dash-feed-row__icon${iconTone}`;

        const textWrap = document.createElement("div");
        textWrap.className = "dash-feed-row__text";

        const titleEl = document.createElement("div");
        titleEl.className = "dash-feed-row__title";
        titleEl.textContent = act.title || "Study activity";

        const subEl = document.createElement("div");
        subEl.className = "dash-feed-row__sub";
        subEl.textContent = act.detail || "";

        textWrap.appendChild(titleEl);
        textWrap.appendChild(subEl);
        main.appendChild(iconEl);
        main.appendChild(textWrap);

        const timeEl = document.createElement("span");
        timeEl.className = "dash-feed-row__meta";
        timeEl.textContent = formatActivityTime(act.timestamp) || "Recent";

        li.appendChild(main);
        li.appendChild(timeEl);
        activityListEl.appendChild(li);
      });
    }
  }

  renderLucideIcons();
}

// Fetch dashboard statistics and recent items from SQLite backend
async function loadDashboardData() {
  if (!currentUser) return;
  try {
    const response = await fetch("/api/dashboard", { headers: getAuthHeaders() });
    if (!response.ok) return;
    const summary = await response.json();
    if (currentUser) {
      renderDashboard(currentUser, summary);
    }
  } catch (error) {
    console.warn("Unable to load dashboard data:", error);
  }
}

// Populate sidebar user footer and load dashboard for the active user
function renderUserSession(user) {
  const displayName = getUserDisplayName(user);
  document.getElementById("sidebar-user-initials").textContent = getUserInitials(displayName);
  document.getElementById("sidebar-user-name").textContent = displayName;
  document.getElementById("sidebar-user-email").textContent = user.email || "";
  renderDashboard(user, EMPTY_DASHBOARD);
  loadDashboardData();
}

// Switch visible view between public Home, Auth views, and protected App shell
function handleRoute() {
  if (!authResolved) return;

  const publicHomeEl = document.getElementById("public-home");
  const authShellEl = document.getElementById("auth-shell");
  const appContainerEl = document.getElementById("app-container");
  const hashName = window.location.hash.replace(/^#/, "").toLowerCase();

  if (!currentUser) {
    appContainerEl.hidden = true;

    if (AUTH_VIEWS.includes(hashName)) {
      if (publicHomeEl) publicHomeEl.hidden = true;
      authShellEl.hidden = false;
      clearAllAuthAlerts();
      document.querySelectorAll(".auth-view").forEach((section) => {
        section.classList.toggle("is-active", section.dataset.authView === hashName);
      });
      return;
    }

    // Default unauthenticated visitors (empty hash, #home, #features, #how-it-works, #about) to public Home
    if (publicHomeEl) publicHomeEl.hidden = false;
    authShellEl.hidden = true;
    closePublicMobileMenu();

    if (hashName && PUBLIC_HOME_ANCHORS.includes(hashName) && hashName !== "home") {
      const targetSection = document.getElementById(hashName);
      if (targetSection) {
        targetSection.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } else if (hashName === "home") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    return;
  }

  if (publicHomeEl) publicHomeEl.hidden = true;
  authShellEl.hidden = true;
  appContainerEl.hidden = false;

  const activeAppView = APP_VIEWS.includes(hashName) ? hashName : "dashboard";
  if (hashName !== activeAppView) {
    window.location.hash = `#${activeAppView}`;
    return;
  }

  document.querySelectorAll(".view").forEach((section) => {
    section.classList.toggle("is-active", section.dataset.view === activeAppView);
  });

  document.querySelectorAll(".nav-link").forEach((link) => {
    link.classList.toggle("is-active", link.dataset.nav === activeAppView);
  });

  closeSidebar();
}

function closePublicMobileMenu() {
  const menuEl = document.getElementById("pub-mobile-menu");
  const toggleEl = document.getElementById("pub-menu-toggle");
  if (menuEl) menuEl.hidden = true;
  if (toggleEl) toggleEl.setAttribute("aria-expanded", "false");
}

function initPublicHomeMenu() {
  const menuEl = document.getElementById("pub-mobile-menu");
  const toggleEl = document.getElementById("pub-menu-toggle");
  if (!menuEl || !toggleEl) return;

  toggleEl.addEventListener("click", () => {
    const nextHidden = !menuEl.hidden;
    menuEl.hidden = nextHidden;
    toggleEl.setAttribute("aria-expanded", String(!nextHidden));
  });

  menuEl.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", closePublicMobileMenu);
  });
}

function initPublicPreview() {
  const cardBtn = document.getElementById("pub-preview-card");
  const flipBtn = document.getElementById("pub-preview-flip");
  const nextBtn = document.getElementById("pub-preview-next");
  const deckEl = document.getElementById("pub-preview-deck");
  const countEl = document.getElementById("pub-preview-count");
  const sideEl = document.getElementById("pub-preview-side");
  const qEl = document.getElementById("pub-preview-question");
  const aEl = document.getElementById("pub-preview-answer");
  if (!cardBtn || !flipBtn || !nextBtn || !qEl || !aEl) return;

  const samples = [
    {
      deck: "Biology 101 · Active Recall",
      question: "How does ATP synthase generate ATP across the inner mitochondrial membrane?",
      answer: "Proton flow down the electrochemical gradient drives rotation of the F0F1 complex, phosphorylating ADP to ATP."
    },
    {
      deck: "Algorithms · Spaced Practice",
      question: "Why does binary search run in O(log n) time?",
      answer: "Each comparison halves the remaining search interval, so at most log2(n) steps are needed to locate the target."
    },
    {
      deck: "Macroeconomics · Key Concepts",
      question: "What happens to bond prices when central bank interest rates rise?",
      answer: "Existing fixed-rate bond prices fall because newly issued bonds offer higher yields, making older lower-yield bonds less attractive."
    }
  ];

  let idx = 0;
  let revealed = false;

  function renderSample() {
    const item = samples[idx];
    if (deckEl) deckEl.textContent = item.deck;
    if (countEl) countEl.textContent = `${idx + 1} / ${samples.length}`;
    qEl.textContent = item.question;
    aEl.textContent = item.answer;
    aEl.hidden = !revealed;
    if (sideEl) sideEl.textContent = revealed ? "Answer · Tap to hide" : "Question · Tap to reveal";
    flipBtn.textContent = revealed ? "Hide Answer" : "Reveal Answer";
    cardBtn.setAttribute("aria-pressed", String(revealed));
  }

  function toggleReveal() {
    revealed = !revealed;
    renderSample();
  }

  cardBtn.addEventListener("click", toggleReveal);
  flipBtn.addEventListener("click", toggleReveal);
  nextBtn.addEventListener("click", () => {
    idx = (idx + 1) % samples.length;
    revealed = false;
    renderSample();
  });

  renderSample();
}

function initDashboardTabs() {
  const tabs = document.querySelectorAll("[data-dash-tab]");
  const panels = document.querySelectorAll("[data-dash-panel]");
  if (!tabs.length || !panels.length) return;

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.dashTab;
      tabs.forEach((btn) => {
        const isSelected = btn.dataset.dashTab === target;
        btn.classList.toggle("is-active", isSelected);
        btn.setAttribute("aria-selected", String(isSelected));
      });
      panels.forEach((panel) => {
        panel.hidden = panel.dataset.dashPanel !== target;
      });
    });
  });
}

// Mobile sidebar drawer controls
const sidebarEl = document.getElementById("sidebar");
const backdropEl = document.getElementById("sidebar-backdrop");
const menuToggleEl = document.getElementById("menu-toggle");

function openSidebar() {
  sidebarEl.classList.add("is-open");
  backdropEl.classList.add("is-open");
  menuToggleEl.setAttribute("aria-expanded", "true");
}

function closeSidebar() {
  sidebarEl.classList.remove("is-open");
  backdropEl.classList.remove("is-open");
  menuToggleEl.setAttribute("aria-expanded", "false");
}

function initMobileMenu() {
  menuToggleEl.addEventListener("click", () => {
    if (sidebarEl.classList.contains("is-open")) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });

  backdropEl.addEventListener("click", closeSidebar);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeSidebar();
    }
  });
}

// Show/hide password toggle buttons on auth inputs
function initPasswordToggles() {
  document.querySelectorAll("[data-toggle-password]").forEach((button) => {
    button.addEventListener("click", () => {
      const inputId = button.dataset.togglePassword;
      const inputEl = document.getElementById(inputId);
      if (!inputEl) return;

      const isHidden = inputEl.type === "password";
      inputEl.type = isHidden ? "text" : "password";
      button.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
      button.innerHTML = `<i data-lucide="${isHidden ? "eye-off" : "eye"}"></i>`;
      renderLucideIcons();
    });
  });
}

// Bind Login, Sign Up, Forgot Password, and Logout handlers
function initAuthForms() {
  const loginForm = document.getElementById("login-form");
  const signupForm = document.getElementById("signup-form");
  const forgotForm = document.getElementById("forgot-form");
  const logoutBtn = document.getElementById("logout-btn");

  // Login
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setAlert("login-alert", "");

    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;

    if (!email || !password) {
      setAlert("login-alert", "Please enter both your email and password.");
      return;
    }

    setButtonLoading("login-submit", true, "Signing in...", "Sign in");
    try {
      await signInWithEmailAndPassword(auth, email, password);
      loginForm.reset();
    } catch (error) {
      setAlert("login-alert", getAuthErrorMessage(error));
    } finally {
      setButtonLoading("login-submit", false, "Signing in...", "Sign in");
    }
  });

  // Sign Up
  signupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setAlert("signup-alert", "");

    const fullName = document.getElementById("signup-name").value.trim();
    const email = document.getElementById("signup-email").value.trim();
    const password = document.getElementById("signup-password").value;
    const confirmPassword = document.getElementById("signup-confirm").value;

    if (!fullName) {
      setAlert("signup-alert", "Please enter your full name.");
      return;
    }
    if (!email) {
      setAlert("signup-alert", "Please enter your email address.");
      return;
    }
    if (password.length < 6) {
      setAlert("signup-alert", "Password must be at least 6 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setAlert("signup-alert", "Passwords do not match.");
      return;
    }

    setButtonLoading("signup-submit", true, "Creating account...", "Create account");
    pendingDisplayName = fullName;
    try {
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(credential.user, { displayName: fullName });
      pendingDisplayName = "";
      renderUserSession(credential.user);
      signupForm.reset();
    } catch (error) {
      pendingDisplayName = "";
      setAlert("signup-alert", getAuthErrorMessage(error));
    } finally {
      setButtonLoading("signup-submit", false, "Creating account...", "Create account");
    }
  });

  // Forgot Password
  forgotForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setAlert("forgot-alert", "");

    const email = document.getElementById("forgot-email").value.trim();
    if (!email) {
      setAlert("forgot-alert", "Please enter your email address.");
      return;
    }

    setButtonLoading("forgot-submit", true, "Sending link...", "Send reset link");
    try {
      await sendPasswordResetEmail(auth, email);
      setAlert(
        "forgot-alert",
        `Password reset email sent to ${email}. Check your inbox or spam folder.`,
        "success"
      );
      forgotForm.reset();
    } catch (error) {
      setAlert("forgot-alert", getAuthErrorMessage(error));
    } finally {
      setButtonLoading("forgot-submit", false, "Sending link...", "Send reset link");
    }
  });

  // Logout
  logoutBtn.addEventListener("click", async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Logout failed:", error);
    }
  });
}

// Initialize app and listen for Firebase auth state changes
function initApp() {
  const authLoadingEl = document.getElementById("auth-loading");
  const publicHomeEl = document.getElementById("public-home");
  const authShellEl = document.getElementById("auth-shell");
  const appContainerEl = document.getElementById("app-container");

  initPublicHomeMenu();
  initPublicPreview();
  initDashboardTabs();
  initMobileMenu();
  initPasswordToggles();
  initAuthForms();
  renderLucideIcons();

  window.addEventListener("hashchange", () => {
    handleRoute();
    const hashName = window.location.hash.replace(/^#/, "").toLowerCase();
    if (currentUser && (hashName === "dashboard" || hashName === "")) {
      loadDashboardData();
    }
  });

  window.addEventListener("recallix:data-updated", () => {
    if (currentUser) {
      loadDashboardData();
    }
  });

  onAuthStateChanged(auth, (user) => {
    authResolved = true;
    currentUser = user;
    authLoadingEl.hidden = true;

    if (user) {
      if (publicHomeEl) publicHomeEl.hidden = true;
      authShellEl.hidden = true;
      appContainerEl.hidden = false;
      renderUserSession(user);
    } else {
      appContainerEl.hidden = true;
      document.getElementById("welcome-heading").textContent = "Welcome back";
      document.getElementById("sidebar-user-name").textContent = "";
      document.getElementById("sidebar-user-email").textContent = "";
      closeSidebar();
    }

    handleRoute();
    window.dispatchEvent(
      new CustomEvent("recallix:auth-change", {
        detail: { uid: user ? user.uid : null }
      })
    );
  });
}

document.addEventListener("DOMContentLoaded", initApp);
window.addEventListener("load", renderLucideIcons);
