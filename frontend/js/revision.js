/* ==========================================================================
   Recallix Revision View Module
   ========================================================================== */

import { getAuthHeaders } from "./app.js";
import { showToast } from "./ui.js";

let revisionState = { cards: [], wrong_questions: [] };
let revisionTopicFilter = "";
let isRevisionLoading = false;
let revisionSessionInitialCount = 0;

function refreshRevisionIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

// Show loading or error status using textContent only
function setRevisionStatus(type, message, allowRetry = false) {
  const statusEl = document.getElementById("revision-status");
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
    retryBtn.className = "btn-secondary";
    retryBtn.textContent = "Retry";
    retryBtn.addEventListener("click", loadRevision);
    statusEl.appendChild(retryBtn);
  }

  statusEl.hidden = false;
}

// Schedule a revision card via SM-2 spaced repetition endpoint
async function reviewCardSR(cardId, quality, buttonEl) {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"]) return;

  if (buttonEl) buttonEl.disabled = true;
  setRevisionStatus("", "");

  try {
    const response = await fetch(`/api/decks/cards/${encodeURIComponent(cardId)}/review`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers
      },
      body: JSON.stringify({ quality })
    });

    if (!response.ok) {
      throw new Error(`Failed to save review (HTTP ${response.status}).`);
    }

    const result = await response.json();
    const days = Number(result.interval_days || 0);
    const nextLabel = days <= 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`;

    if (quality === "again") {
      const idx = revisionState.cards.findIndex((c) => Number(c.id) === Number(cardId));
      if (idx >= 0) {
        const [requeued] = revisionState.cards.splice(idx, 1);
        revisionState.cards.push(requeued);
      }
      showToast("Scheduled again for this session", "info");
    } else {
      revisionState.cards = revisionState.cards.filter((c) => Number(c.id) !== Number(cardId));
      const xp = Number(result.gamification?.xp_awarded || 0);
      const xpNote = xp > 0 ? ` (+${xp} XP)` : "";
      showToast(`Next review ${nextLabel}${xpNote}`, "success");
    }

    renderRevision();
    window.dispatchEvent(new CustomEvent("recallix:data-updated"));
  } catch (error) {
    const errMsg = error.message || "Unable to save spaced-repetition review.";
    setRevisionStatus("error", errMsg);
    showToast(errMsg, "error");
  } finally {
    if (buttonEl) buttonEl.disabled = false;
  }
}

async function markCardAsKnown(cardId, buttonEl) {
  return reviewCardSR(cardId, "good", buttonEl);
}

function renderCardsToRevise(cards) {
  const listEl = document.getElementById("revision-cards-list");
  const countEl = document.getElementById("revision-cards-count");
  listEl.replaceChildren();

  countEl.textContent = `${cards.length} card${cards.length === 1 ? "" : "s"}`;

  if (cards.length === 0) {
    const emptyEl = document.createElement("div");
    emptyEl.className = "panel-empty";
    emptyEl.textContent = revisionTopicFilter
      ? `No cards marked for revision in "${revisionTopicFilter}".`
      : "No flashcards currently marked for revision.";
    listEl.appendChild(emptyEl);
    return;
  }

  cards.forEach((card) => {
    const cardEl = document.createElement("article");
    cardEl.className = "revision-card";

    const metaEl = document.createElement("div");
    metaEl.className = "revision-card__meta";

    const topicBadge = document.createElement("span");
    topicBadge.className = "badge";
    topicBadge.textContent = card.topic || "General";

    const diffBadge = document.createElement("span");
    diffBadge.className = "badge badge--neutral";
    diffBadge.textContent = card.difficulty || "Medium";

    const deckBadge = document.createElement("span");
    deckBadge.className = "badge badge--neutral";
    deckBadge.textContent = card.deck || "Study Deck";

    const dueBadge = document.createElement("span");
    dueBadge.className = "badge badge--amber";
    const interval = Number(card.sr_interval_days || 0);
    dueBadge.textContent = interval > 0 ? `Due · ${interval}d interval` : "Due today";

    metaEl.appendChild(topicBadge);
    metaEl.appendChild(diffBadge);
    metaEl.appendChild(deckBadge);
    metaEl.appendChild(dueBadge);

    const questionEl = document.createElement("p");
    questionEl.className = "revision-card__question";
    questionEl.textContent = card.question || "";

    const answerEl = document.createElement("p");
    answerEl.className = "revision-card__answer";
    answerEl.textContent = card.answer || "";
    answerEl.hidden = true;

    const actionsEl = document.createElement("div");
    actionsEl.className = "revision-card__actions";

    const revealBtn = document.createElement("button");
    revealBtn.type = "button";
    revealBtn.className = "btn-secondary";
    revealBtn.textContent = "Reveal answer";
    revealBtn.addEventListener("click", () => {
      answerEl.hidden = !answerEl.hidden;
      revealBtn.textContent = answerEl.hidden ? "Reveal answer" : "Hide answer";
    });

    const srGroup = document.createElement("div");
    srGroup.className = "sr-btn-group";
    const srOptions = [
      { quality: "again", label: "Again", sub: "Today", cls: "sr-btn--again" },
      { quality: "hard", label: "Hard", sub: "1d+", cls: "sr-btn--hard" },
      { quality: "good", label: "Good", sub: interval > 0 ? `${Math.round(interval * 2.5)}d` : "1d", cls: "sr-btn--good" },
      { quality: "easy", label: "Easy", sub: interval > 0 ? `${Math.round(interval * 3.2)}d` : "4d", cls: "sr-btn--easy" }
    ];
    srOptions.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `sr-btn ${opt.cls}`;
      btn.innerHTML = `<span>${opt.label}</span><small>${opt.sub}</small>`;
      btn.addEventListener("click", () => reviewCardSR(card.id, opt.quality, btn));
      srGroup.appendChild(btn);
    });

    actionsEl.appendChild(revealBtn);
    actionsEl.appendChild(srGroup);

    cardEl.appendChild(metaEl);
    cardEl.appendChild(questionEl);
    cardEl.appendChild(answerEl);
    cardEl.appendChild(actionsEl);
    listEl.appendChild(cardEl);
  });
}

function renderMissedQuestions(wrongQuestions) {
  const listEl = document.getElementById("revision-wrong-list");
  const countEl = document.getElementById("revision-wrong-count");
  listEl.replaceChildren();

  countEl.textContent = `${wrongQuestions.length} question${wrongQuestions.length === 1 ? "" : "s"}`;

  if (wrongQuestions.length === 0) {
    const emptyEl = document.createElement("div");
    emptyEl.className = "panel-empty";
    emptyEl.textContent = "No missed quiz questions to review.";
    listEl.appendChild(emptyEl);
    return;
  }

  wrongQuestions.forEach((item) => {
    const rowEl = document.createElement("article");
    rowEl.className = "quiz-wrong-item";

    const questionEl = document.createElement("div");
    questionEl.className = "quiz-wrong-item__question";
    questionEl.textContent = item.question || "";

    const yoursRow = document.createElement("div");
    yoursRow.className = "quiz-wrong-item__row";
    yoursRow.appendChild(document.createTextNode("Your answer: "));
    const yoursVal = document.createElement("span");
    yoursVal.className = "quiz-wrong-item__yours";
    yoursVal.textContent = item.your_answer || "";
    yoursRow.appendChild(yoursVal);

    const correctRow = document.createElement("div");
    correctRow.className = "quiz-wrong-item__row";
    correctRow.appendChild(document.createTextNode("Correct answer: "));
    const correctVal = document.createElement("span");
    correctVal.className = "quiz-wrong-item__correct";
    correctVal.textContent = item.correct_answer || "";
    correctRow.appendChild(correctVal);

    rowEl.appendChild(questionEl);
    rowEl.appendChild(yoursRow);
    rowEl.appendChild(correctRow);
    listEl.appendChild(rowEl);
  });
}

function renderRevision() {
  const emptyEl = document.getElementById("revision-empty");
  const workspaceEl = document.getElementById("revision-workspace");
  const filterBarEl = document.getElementById("revision-topic-filter-bar");
  const filterLabelEl = document.getElementById("revision-topic-filter-label");
  const cards = Array.isArray(revisionState.cards) ? revisionState.cards : [];
  const wrong = Array.isArray(revisionState.wrong_questions) ? revisionState.wrong_questions : [];

  const filteredCards = revisionTopicFilter
    ? cards.filter(
        (c) => String(c.topic || "").toLowerCase() === revisionTopicFilter.toLowerCase()
      )
    : cards;

  if (filterBarEl && filterLabelEl) {
    if (revisionTopicFilter) {
      filterBarEl.hidden = false;
      filterLabelEl.textContent = `Filtered by topic: ${revisionTopicFilter}`;
    } else {
      filterBarEl.hidden = true;
      filterLabelEl.textContent = "";
    }
  }

  if (cards.length === 0 && wrong.length === 0) {
    if (filterBarEl) filterBarEl.hidden = true;
    emptyEl.hidden = false;
    workspaceEl.hidden = true;
    return;
  }

  emptyEl.hidden = true;
  workspaceEl.hidden = false;

  const remaining = cards.length;
  if (revisionSessionInitialCount < remaining) {
    revisionSessionInitialCount = remaining;
  }
  const cleared = Math.max(0, revisionSessionInitialCount - remaining);
  const totalForBar = revisionSessionInitialCount > 0 ? revisionSessionInitialCount : remaining;
  const pct = totalForBar > 0 ? Math.round((cleared / totalForBar) * 100) : 100;
  const revFillEl = document.getElementById("revision-progress-fill");
  const revPctEl = document.getElementById("revision-progress-pct");
  const revCaptionEl = document.getElementById("revision-progress-caption");
  if (revFillEl) revFillEl.style.width = `${pct}%`;
  if (revPctEl) revPctEl.textContent = `${pct}%`;
  if (revCaptionEl) {
    revCaptionEl.textContent = `${cleared} cleared · ${remaining} card${remaining === 1 ? "" : "s"} remaining`;
  }

  renderCardsToRevise(filteredCards);
  renderMissedQuestions(wrong);
  refreshRevisionIcons();
}

async function loadRevision() {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"] || isRevisionLoading) return;

  isRevisionLoading = true;
  setRevisionStatus("loading", "Loading revision items...");

  try {
    const response = await fetch("/api/revision", { headers });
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
          : `Failed to load revision items (HTTP ${response.status}).`;
      throw new Error(detail);
    }

    revisionState = {
      cards: Array.isArray(data?.cards) ? data.cards : [],
      wrong_questions: Array.isArray(data?.wrong_questions) ? data.wrong_questions : []
    };
    setRevisionStatus("", "");
    renderRevision();
  } catch (error) {
    const errMsg = error.message || "Unable to load revision items.";
    setRevisionStatus("error", errMsg, true);
    showToast(errMsg, "error");
  } finally {
    isRevisionLoading = false;
  }
}

function isRevisionRouteActive() {
  return window.location.hash.replace(/^#/, "").toLowerCase() === "revision";
}

function initRevisionModule() {
  const clearFilterBtn = document.getElementById("revision-topic-clear-btn");
  if (clearFilterBtn) {
    clearFilterBtn.addEventListener("click", () => {
      revisionTopicFilter = "";
      renderRevision();
    });
  }

  window.addEventListener("recallix:revise-topic", (event) => {
    revisionTopicFilter = event.detail && event.detail.topic ? String(event.detail.topic) : "";
    if (isRevisionRouteActive()) {
      renderRevision();
    }
  });

  window.addEventListener("hashchange", () => {
    if (isRevisionRouteActive()) {
      loadRevision();
    }
  });

  window.addEventListener("recallix:auth-change", (event) => {
    if (event.detail && event.detail.uid) {
      if (isRevisionRouteActive()) loadRevision();
    } else {
      revisionState = { cards: [], wrong_questions: [] };
      setRevisionStatus("", "");
      document.getElementById("revision-workspace").hidden = true;
      document.getElementById("revision-empty").hidden = true;
    }
  });

  if (getAuthHeaders()["X-User-Id"] && isRevisionRouteActive()) {
    loadRevision();
  }
}

document.addEventListener("DOMContentLoaded", initRevisionModule);
