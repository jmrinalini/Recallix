/* ==========================================================================
   Recallix UI Polish (Theme Toggle & Toast Notifications)
   ========================================================================== */

const THEME_STORAGE_KEY = "recallix_theme";
const TOAST_DURATION_MS = 3000;

function getSavedTheme() {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "dark" || stored === "light" ? stored : null;
  } catch {
    return null;
  }
}

function saveTheme(theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures (e.g. private browsing restrictions)
  }
}

function getPreferredTheme() {
  const saved = getSavedTheme();
  if (saved) return saved;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);

  const toggleBtn = document.getElementById("theme-toggle");
  const labelEl = document.getElementById("theme-toggle-label");
  if (!toggleBtn || !labelEl) return;

  const isDark = theme === "dark";
  toggleBtn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
  toggleBtn.setAttribute("aria-pressed", String(isDark));
  labelEl.textContent = isDark ? "Light mode" : "Dark mode";

  // Swap sun/moon icon inside the theme toggle button
  const oldIcon = toggleBtn.querySelector("svg, i");
  const nextIcon = document.createElement("i");
  nextIcon.setAttribute("data-lucide", isDark ? "sun" : "moon");
  if (oldIcon) {
    oldIcon.replaceWith(nextIcon);
  } else {
    toggleBtn.prepend(nextIcon);
  }

  if (window.lucide) {
    window.lucide.createIcons();
  }
}

// Show a small auto-dismissing toast notification using textContent
export function showToast(message, type = "info") {
  const containerEl = document.getElementById("toast-container");
  if (!containerEl || !message) return;

  while (containerEl.children.length >= 4) {
    containerEl.firstElementChild.remove();
  }

  const toastEl = document.createElement("div");
  toastEl.className = `toast toast--${type}`;
  toastEl.textContent = String(message);
  containerEl.appendChild(toastEl);

  window.setTimeout(() => {
    toastEl.remove();
  }, TOAST_DURATION_MS);
}

// Lightweight confetti burst for milestone, level-up, and mission-sweep celebrations
export function triggerConfetti() {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  const container = document.createElement("div");
  container.className = "recallix-confetti";
  container.setAttribute("aria-hidden", "true");
  const colors = ["#6d28d9", "#a78bfa", "#0d2137", "#15803d", "#f59e0b"];

  for (let i = 0; i < 28; i += 1) {
    const piece = document.createElement("span");
    piece.className = "recallix-confetti__piece";
    piece.style.left = `${Math.round(Math.random() * 100)}%`;
    piece.style.backgroundColor = colors[i % colors.length];
    piece.style.animationDelay = `${Math.round(Math.random() * 240)}ms`;
    container.appendChild(piece);
  }

  document.body.appendChild(container);
  window.setTimeout(() => {
    container.remove();
  }, 1600);
}

function initUI() {
  applyTheme(getPreferredTheme());

  const toggleBtn = document.getElementById("theme-toggle");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
      const next = current === "dark" ? "light" : "dark";
      saveTheme(next);
      applyTheme(next);
    });
  }

  // Follow system theme changes when the user hasn't chosen manually
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (event) => {
      if (!getSavedTheme()) {
        applyTheme(event.matches ? "dark" : "light");
      }
    });
  }
}

document.addEventListener("DOMContentLoaded", initUI);
