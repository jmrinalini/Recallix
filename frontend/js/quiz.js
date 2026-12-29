/* ==========================================================================
   Recallix Interactive AI Quiz Module
   ========================================================================== */

import { getAuthHeaders } from "./app.js";
import { showToast } from "./ui.js";

const QUIZ_DECK_KEY = "recallix_flashcard_deck_v1";
const QUIZ_MAX_CARDS = 10;
const OPTION_LETTERS = ["A", "B", "C", "D"];

const POSITIVE_MESSAGES = [
  "Excellent! Correct answer.",
  "Spot on! Great active recall.",
  "Well done! You nailed this concept."
];

const ENCOURAGING_MESSAGES = [
  "Good effort — reviewing the explanation locks it in!",
  "Almost there! Let's check the key concept below.",
  "Keep going — every mistake strengthens long-term recall."
];

let quizDeckState = null;
let quizDeckSignature = "";
let availableQuizDecks = [];
let quizQuestions = [];
let quizIndex = 0;
let isQuizLoading = false;
let quizStage = "empty"; // "empty" | "intro" | "active" | "results"
let isReviewOpen = false;
let scoreSavedForAttempt = false;

// Customization settings
const quizConfig = {
  difficulty: "all", // "all" | "Easy" | "Medium" | "Hard"
  count: 5,
  timed: false,
  paceSeconds: 45
};

// Active timer tracking
let activeAttemptTimed = false;
let activeTotalSeconds = 0;
let activeRemainingSeconds = 0;
let attemptStartTimestamp = 0;
let attemptEndTimestamp = 0;
let attemptDurationSeconds = 0;
let quizTimerIntervalId = null;
let lowTimeToastShown = false;

function refreshQuizIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function formatClockTime(totalSeconds) {
  const clamped = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function stopQuizTimer() {
  if (quizTimerIntervalId !== null) {
    window.clearInterval(quizTimerIntervalId);
    quizTimerIntervalId = null;
  }
}

// Read the flashcard deck saved by flashcards.js in localStorage (preserving topic & difficulty)
function readSavedDeckForQuiz() {
  try {
    const raw = localStorage.getItem(QUIZ_DECK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.cards) || parsed.cards.length === 0) {
      return null;
    }
    return {
      deckId: parsed.deckId ?? null,
      filename: typeof parsed.filename === "string" && parsed.filename ? parsed.filename : "Study Deck",
      cards: parsed.cards.map((card, idx) => ({
        id: card.id ?? idx,
        question: String(card.question ?? ""),
        answer: String(card.answer ?? ""),
        topic: String(card.topic ?? "General"),
        difficulty: String(card.difficulty ?? "Medium")
      }))
    };
  } catch {
    return null;
  }
}

function buildDeckSignature(deck) {
  if (!deck) return "";
  return `${deck.deckId ?? "local"}:${deck.filename}:${deck.cards.length}:${deck.cards[0]?.question || ""}`;
}

// Shuffle 4 options using Fisher-Yates while tracking which option is correct
function shuffleQuizOptions(options, answerIndex) {
  const tagged = options.map((optionText, idx) => ({
    text: String(optionText ?? ""),
    isCorrect: idx === Number(answerIndex)
  }));

  for (let i = tagged.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [tagged[i], tagged[j]] = [tagged[j], tagged[i]];
  }

  return {
    options: tagged.map((item) => item.text),
    correctIndex: tagged.findIndex((item) => item.isCorrect)
  };
}

// Match a generated MCQ back to its closest source flashcard for topic, difficulty & fallback explanation
function matchSourceCard(rawQuestion, sourceCards, fallbackIdx) {
  if (!Array.isArray(sourceCards) || sourceCards.length === 0) {
    return { topic: "General", difficulty: "Medium", answer: "" };
  }
  const direct = sourceCards[fallbackIdx];
  const qWords = String(rawQuestion.question || "")
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 3);
  const correctOpt = String((rawQuestion.options || [])[rawQuestion.answer_index] || "").toLowerCase();

  let bestCard = direct || sourceCards[0];
  let bestScore = -1;

  sourceCards.forEach((card, idx) => {
    const hay = `${card.question} ${card.answer}`.toLowerCase();
    let score = idx === fallbackIdx ? 2 : 0;
    qWords.forEach((word) => {
      if (hay.includes(word)) score += 1;
    });
    if (correctOpt && hay.includes(correctOpt)) {
      score += 4;
    }
    if (score > bestScore) {
      bestScore = score;
      bestCard = card;
    }
  });

  return bestCard;
}

function getFilteredDeckCards() {
  if (!quizDeckState || !Array.isArray(quizDeckState.cards)) return [];
  if (quizConfig.difficulty === "all") {
    return quizDeckState.cards;
  }
  const target = quizConfig.difficulty.toLowerCase();
  return quizDeckState.cards.filter(
    (card) => String(card.difficulty || "").toLowerCase() === target
  );
}

// Show loading or error status safely with textContent
function setQuizStatus(type, message) {
  const statusEl = document.getElementById("quiz-status");
  if (!statusEl) return;

  if (!message) {
    statusEl.hidden = true;
    statusEl.replaceChildren();
    statusEl.className = "upload-status";
    return;
  }

  statusEl.className = `upload-status upload-status--${type}`;
  statusEl.replaceChildren();

  if (type === "loading") {
    const spinnerEl = document.createElement("span");
    spinnerEl.className = "spinner upload-status__spinner";
    spinnerEl.setAttribute("aria-hidden", "true");
    statusEl.appendChild(spinnerEl);
  }

  const textEl = document.createElement("span");
  textEl.textContent = message;
  statusEl.appendChild(textEl);
  statusEl.hidden = false;
}

// Toggle visibility between empty, intro, active question, and results stages
function showQuizStage(stage) {
  quizStage = stage;
  document.getElementById("quiz-empty").hidden = stage !== "empty";
  document.getElementById("quiz-intro").hidden = stage !== "intro";
  document.getElementById("quiz-active").hidden = stage !== "active";
  document.getElementById("quiz-results").hidden = stage !== "results";
}

function getDifficultyBadgeClass(difficulty) {
  const norm = String(difficulty || "").toLowerCase();
  if (norm === "easy") return "badge badge--easy";
  if (norm === "hard") return "badge badge--hard";
  return "badge badge--neutral";
}

// Render deck selector dropdown if saved decks are available from SQLite
function renderQuizDeckPicker() {
  const wrapEl = document.getElementById("quiz-deck-picker-wrap");
  const selectEl = document.getElementById("quiz-deck-select");
  if (!wrapEl || !selectEl) return;

  if (availableQuizDecks.length <= 1) {
    wrapEl.hidden = true;
    return;
  }

  wrapEl.hidden = false;
  selectEl.replaceChildren();

  availableQuizDecks.forEach((deck) => {
    const opt = document.createElement("option");
    opt.value = String(deck.deck_id);
    const label = deck.title || deck.filename || "Study Deck";
    opt.textContent = `${label} (${Number(deck.card_count || 0)} cards)`;
    if (quizDeckState && Number(quizDeckState.deckId) === Number(deck.deck_id)) {
      opt.selected = true;
    }
    selectEl.appendChild(opt);
  });
}

async function loadDeckForQuizById(deckId) {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"] || isQuizLoading) return;

  setQuizStatus("loading", "Loading selected deck...");
  try {
    const response = await fetch(`/api/decks/${encodeURIComponent(deckId)}`, { headers });
    if (!response.ok) {
      throw new Error(`Unable to load deck (HTTP ${response.status}).`);
    }
    const data = await response.json();
    const cards = (data.cards || []).map((c, idx) => ({
      id: c.id ?? idx,
      question: String(c.question ?? ""),
      answer: String(c.answer ?? ""),
      topic: String(c.topic ?? "General"),
      difficulty: String(c.difficulty ?? "Medium")
    }));
    if (cards.length > 0) {
      quizDeckState = {
        deckId: data.deck_id ?? deckId,
        filename: String(data.filename || data.title || "Study Deck"),
        cards
      };
      quizDeckSignature = buildDeckSignature(quizDeckState);
    }
    setQuizStatus("", "");
    renderQuizIntro();
  } catch (error) {
    setQuizStatus("error", error.message || "Failed to load selected deck.");
  }
}

async function refreshAvailableQuizDecks() {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"]) {
    availableQuizDecks = [];
    renderQuizDeckPicker();
    return;
  }

  try {
    const response = await fetch("/api/decks", { headers });
    if (!response.ok) return;
    const data = await response.json();
    availableQuizDecks = Array.isArray(data.decks) ? data.decks : [];
    renderQuizDeckPicker();

    // If localStorage has no active deck yet but SQLite has saved decks, load the newest deck
    if (!quizDeckState && availableQuizDecks.length > 0 && quizStage === "empty") {
      await loadDeckForQuizById(availableQuizDecks[0].deck_id);
    }
  } catch {
    // Keep working from localStorage deck if deck list fails
  }
}

function renderQuizIntro() {
  if (!quizDeckState || !Array.isArray(quizDeckState.cards) || quizDeckState.cards.length === 0) {
    showQuizStage("empty");
    return;
  }

  const allCards = quizDeckState.cards;
  const diffCounts = {
    all: allCards.length,
    Easy: allCards.filter((c) => String(c.difficulty || "").toLowerCase() === "easy").length,
    Medium: allCards.filter((c) => String(c.difficulty || "").toLowerCase() === "medium").length,
    Hard: allCards.filter((c) => String(c.difficulty || "").toLowerCase() === "hard").length
  };

  if (quizConfig.difficulty !== "all" && !diffCounts[quizConfig.difficulty]) {
    quizConfig.difficulty = "all";
  }

  // Update difficulty buttons with live card counts
  document.querySelectorAll("[data-quiz-difficulty]").forEach((btn) => {
    const diffKey = btn.dataset.quizDifficulty;
    const count = diffCounts[diffKey] ?? 0;
    const labelName = diffKey === "all" ? "All" : diffKey;
    btn.textContent = `${labelName} (${count})`;
    btn.disabled = isQuizLoading || count === 0;
    btn.classList.toggle("is-active", quizConfig.difficulty === diffKey);
  });

  const filteredCards = getFilteredDeckCards();
  const maxAvailable = Math.min(QUIZ_MAX_CARDS, filteredCards.length);
  const countOptions = [3, 5, 8, 10];

  if (quizConfig.count > maxAvailable && maxAvailable > 0) {
    const fitting = countOptions.filter((n) => n <= maxAvailable);
    quizConfig.count = fitting.length > 0 ? fitting[fitting.length - 1] : maxAvailable;
  }

  const effectiveCount = Math.max(1, Math.min(quizConfig.count, maxAvailable));

  document.querySelectorAll("[data-quiz-count]").forEach((btn) => {
    const val = Number(btn.dataset.quizCount);
    const isSmallest = val === 3 && maxAvailable < 3;
    btn.textContent = isSmallest ? `All (${maxAvailable})` : String(val);
    btn.disabled = isQuizLoading || (!isSmallest && val > maxAvailable);
    btn.classList.toggle(
      "is-active",
      isSmallest ? effectiveCount === maxAvailable : effectiveCount === val
    );
  });

  document.querySelectorAll("[data-quiz-timed]").forEach((btn) => {
    const isTimedBtn = btn.dataset.quizTimed === "timed";
    btn.disabled = isQuizLoading;
    btn.classList.toggle("is-active", quizConfig.timed === isTimedBtn);
  });

  const paceField = document.getElementById("quiz-pace-field");
  if (paceField) {
    paceField.hidden = !quizConfig.timed;
  }

  document.querySelectorAll("[data-quiz-pace]").forEach((btn) => {
    const secs = Number(btn.dataset.quizPace);
    btn.disabled = isQuizLoading;
    btn.classList.toggle("is-active", quizConfig.paceSeconds === secs);
  });

  document.getElementById("quiz-deck-title").textContent = quizDeckState.filename;
  document.getElementById("quiz-deck-info").textContent =
    `Customize your quiz below using actual flashcards from "${quizDeckState.filename}".`;
  document.getElementById("quiz-card-limit-badge").textContent =
    `${allCards.length} deck card${allCards.length === 1 ? "" : "s"}`;

  const diffText = quizConfig.difficulty === "all" ? "All difficulties" : `${quizConfig.difficulty} difficulty`;
  const timeText = quizConfig.timed
    ? `Timed (${formatClockTime(effectiveCount * quizConfig.paceSeconds)})`
    : "Untimed";
  document.getElementById("quiz-config-summary").textContent =
    `${effectiveCount} question${effectiveCount === 1 ? "" : "s"} · ${diffText} · ${timeText}`;

  const startBtn = document.getElementById("quiz-start-btn");
  const startLabel = document.getElementById("quiz-start-label");
  startBtn.disabled = isQuizLoading || maxAvailable === 0;
  startLabel.textContent = isQuizLoading ? "Generating Quiz..." : "Start Quiz";

  renderQuizDeckPicker();
  showQuizStage("intro");
}

function getLiveQuizCounts() {
  const total = quizQuestions.length;
  let answered = 0;
  let correct = 0;
  let wrong = 0;

  quizQuestions.forEach((q) => {
    if (q.answered) {
      answered += 1;
      if (q.isCorrect) correct += 1;
      else wrong += 1;
    }
  });

  const remaining = Math.max(0, total - answered);
  return { total, answered, correct, wrong, remaining };
}

function renderTimerUI() {
  const pillEl = document.getElementById("quiz-timer-pill");
  const displayEl = document.getElementById("quiz-timer-display");
  const warningEl = document.getElementById("quiz-timer-warning");
  if (!pillEl || !displayEl || !warningEl) return;

  if (!activeAttemptTimed) {
    pillEl.hidden = true;
    warningEl.hidden = true;
    warningEl.textContent = "";
    return;
  }

  pillEl.hidden = false;
  displayEl.textContent = formatClockTime(activeRemainingSeconds);

  const warnThreshold = Math.min(30, Math.max(15, Math.floor(activeTotalSeconds * 0.25)));
  const isCritical = activeRemainingSeconds <= 10;
  const isWarning = !isCritical && activeRemainingSeconds <= warnThreshold;

  pillEl.classList.toggle("is-warning", isWarning);
  pillEl.classList.toggle("is-critical", isCritical);

  if (isCritical) {
    warningEl.hidden = false;
    warningEl.className = "qz-timer-warning is-critical";
    warningEl.textContent = "Final seconds remaining!";
  } else if (isWarning) {
    warningEl.hidden = false;
    warningEl.className = "qz-timer-warning";
    warningEl.textContent = "Time is running low!";
    if (!lowTimeToastShown) {
      lowTimeToastShown = true;
      showToast("Less than 30 seconds remaining!", "info");
    }
  } else {
    warningEl.hidden = true;
    warningEl.textContent = "";
  }
}

function startQuizTimer(totalSeconds) {
  stopQuizTimer();
  activeTotalSeconds = totalSeconds;
  activeRemainingSeconds = totalSeconds;
  attemptStartTimestamp = Date.now();
  attemptEndTimestamp = attemptStartTimestamp + totalSeconds * 1000;
  lowTimeToastShown = false;
  renderTimerUI();

  quizTimerIntervalId = window.setInterval(() => {
    const secsLeft = Math.max(0, Math.ceil((attemptEndTimestamp - Date.now()) / 1000));
    activeRemainingSeconds = secsLeft;
    renderTimerUI();

    if (secsLeft <= 0) {
      stopQuizTimer();
      const finishDialog = document.getElementById("finish-quiz-dialog");
      if (finishDialog && finishDialog.open) {
        finishDialog.close();
      }
      showToast("Time's up! Quiz submitted automatically.", "info");
      completeQuiz(true);
    }
  }, 250);
}

function renderQuestionNavigator() {
  const navEl = document.getElementById("quiz-navigator");
  if (!navEl) return;
  navEl.replaceChildren();

  quizQuestions.forEach((q, idx) => {
    const dotBtn = document.createElement("button");
    dotBtn.type = "button";
    dotBtn.className = "qz-dot-btn";
    if (idx === quizIndex) dotBtn.classList.add("is-current");
    if (q.answered) {
      dotBtn.classList.add(q.isCorrect ? "is-correct" : "is-wrong");
    }
    dotBtn.textContent = String(idx + 1);

    let statusLabel = "unanswered";
    if (q.answered) {
      statusLabel = q.isCorrect ? "answered correctly" : "answered incorrectly";
    }
    dotBtn.setAttribute("aria-label", `Go to question ${idx + 1} (${statusLabel})`);
    if (idx === quizIndex) {
      dotBtn.setAttribute("aria-current", "step");
    }
    dotBtn.addEventListener("click", () => goToQuestion(idx));
    navEl.appendChild(dotBtn);
  });
}

function goToQuestion(targetIndex) {
  if (targetIndex < 0 || targetIndex >= quizQuestions.length) return;
  quizIndex = targetIndex;
  const cardEl = document.getElementById("quiz-question-card");
  if (cardEl) {
    cardEl.classList.remove("is-entering");
    void cardEl.offsetWidth;
    cardEl.classList.add("is-entering");
  }
  renderQuizQuestion();
}

function renderQuizQuestion() {
  const total = quizQuestions.length;
  if (total === 0) return;
  if (quizIndex >= total) quizIndex = total - 1;
  if (quizIndex < 0) quizIndex = 0;

  const item = quizQuestions[quizIndex];
  const counts = getLiveQuizCounts();
  const progressPercent = Math.round((counts.answered / total) * 100);

  document.getElementById("quiz-counter").textContent = `Question ${quizIndex + 1} of ${total}`;
  document.getElementById("quiz-question-overline").textContent = `Question ${quizIndex + 1}`;

  const topicBadge = document.getElementById("quiz-q-topic");
  if (item.topic) {
    topicBadge.hidden = false;
    topicBadge.textContent = item.topic;
  } else {
    topicBadge.hidden = true;
  }

  const diffBadge = document.getElementById("quiz-q-difficulty");
  if (item.difficulty) {
    diffBadge.hidden = false;
    diffBadge.textContent = item.difficulty;
    diffBadge.className = getDifficultyBadgeClass(item.difficulty);
  } else {
    diffBadge.hidden = true;
  }

  document.getElementById("quiz-live-score").textContent = `Score: ${counts.correct} / ${total}`;
  document.getElementById("quiz-progress-fill").style.width = `${progressPercent}%`;

  document.getElementById("quiz-stat-correct").textContent = `✓ ${counts.correct} Correct`;
  document.getElementById("quiz-stat-wrong").textContent = `✕ ${counts.wrong} Incorrect`;
  document.getElementById("quiz-stat-remaining").textContent = `${counts.remaining} Unanswered`;

  document.getElementById("quiz-answered-lock").hidden = !item.answered;
  document.getElementById("quiz-question").textContent = item.question;

  // Build large clickable option cards with textContent (never innerHTML)
  const optionsEl = document.getElementById("quiz-options");
  optionsEl.replaceChildren();

  item.options.forEach((optionText, idx) => {
    const buttonEl = document.createElement("button");
    buttonEl.type = "button";
    buttonEl.className = "quiz-option qz-option-card";
    buttonEl.dataset.optionIndex = String(idx);
    buttonEl.disabled = item.answered;

    const mainEl = document.createElement("div");
    mainEl.className = "qz-option-card__main";

    const letterEl = document.createElement("span");
    letterEl.className = "quiz-option__letter qz-option-card__letter";
    letterEl.textContent = OPTION_LETTERS[idx] || String(idx + 1);

    const textEl = document.createElement("span");
    textEl.className = "qz-option-card__text";
    textEl.textContent = optionText;

    mainEl.appendChild(letterEl);
    mainEl.appendChild(textEl);
    buttonEl.appendChild(mainEl);

    if (item.answered) {
      if (idx === item.correctIndex) {
        buttonEl.classList.add("is-correct");
        const tagEl = document.createElement("span");
        tagEl.className = "qz-option-card__tag";
        tagEl.textContent = idx === item.selectedIndex ? "✓ Your answer" : "✓ Correct answer";
        buttonEl.appendChild(tagEl);
      } else if (idx === item.selectedIndex) {
        buttonEl.classList.add("is-wrong");
        const tagEl = document.createElement("span");
        tagEl.className = "qz-option-card__tag";
        tagEl.textContent = "✕ Your answer";
        buttonEl.appendChild(tagEl);
      } else {
        buttonEl.classList.add("is-dimmed");
      }
    } else {
      buttonEl.addEventListener("click", () => handleQuizAnswer(idx));
    }

    optionsEl.appendChild(buttonEl);
  });

  // Render answer feedback & explanation panel if answered
  const feedbackEl = document.getElementById("quiz-feedback");
  const titleEl = document.getElementById("quiz-feedback-title");
  const correctLineEl = document.getElementById("quiz-feedback-correct-line");
  const explanationEl = document.getElementById("quiz-feedback-explanation");

  if (!item.answered) {
    feedbackEl.hidden = true;
    feedbackEl.className = "quiz-feedback qz-feedback-box";
    titleEl.textContent = "";
    correctLineEl.hidden = true;
    correctLineEl.textContent = "";
    explanationEl.textContent = "";
  } else {
    feedbackEl.hidden = false;
    if (item.isCorrect) {
      feedbackEl.className = "quiz-feedback qz-feedback-box quiz-feedback--correct";
      titleEl.textContent = item.feedbackTitle || POSITIVE_MESSAGES[0];
      correctLineEl.hidden = true;
      correctLineEl.textContent = "";
    } else {
      feedbackEl.className = "quiz-feedback qz-feedback-box quiz-feedback--wrong";
      titleEl.textContent = item.feedbackTitle || ENCOURAGING_MESSAGES[0];
      correctLineEl.hidden = false;
      correctLineEl.textContent = `Correct answer: ${item.options[item.correctIndex] || ""}`;
    }
    explanationEl.textContent = `Explanation: ${item.explanation}`;
  }

  // Navigation & Continue controls
  document.getElementById("quiz-prev-btn").disabled = quizIndex === 0;
  document.getElementById("quiz-step-next-btn").disabled = quizIndex === total - 1;
  document.getElementById("quiz-shuffle-btn").disabled = counts.remaining < 2;

  const continueBtn = document.getElementById("quiz-next-btn");
  const continueLabel = document.getElementById("quiz-next-label");
  continueBtn.disabled = !item.answered;
  continueLabel.textContent = counts.remaining === 0 ? "View Results" : "Continue";

  renderQuestionNavigator();
  renderTimerUI();
  showQuizStage("active");
}

function handleQuizAnswer(selectedIndex) {
  const item = quizQuestions[quizIndex];
  if (!item || item.answered || quizStage !== "active") return;

  item.answered = true;
  item.selectedIndex = selectedIndex;
  item.isCorrect = selectedIndex === item.correctIndex;
  item.feedbackTitle = item.isCorrect
    ? POSITIVE_MESSAGES[quizIndex % POSITIVE_MESSAGES.length]
    : ENCOURAGING_MESSAGES[quizIndex % ENCOURAGING_MESSAGES.length];

  renderQuizQuestion();
}

function findNextContinueIndex() {
  const total = quizQuestions.length;
  for (let offset = 1; offset < total; offset += 1) {
    const candidate = (quizIndex + offset) % total;
    if (!quizQuestions[candidate].answered) {
      return candidate;
    }
  }
  return -1;
}

function shuffleQuizQuestions() {
  const unansweredIndices = [];
  const unansweredItems = [];

  quizQuestions.forEach((q, idx) => {
    if (!q.answered) {
      unansweredIndices.push(idx);
      unansweredItems.push(q);
    }
  });

  if (unansweredItems.length < 2) return;

  for (let i = unansweredItems.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [unansweredItems[i], unansweredItems[j]] = [unansweredItems[j], unansweredItems[i]];
  }

  unansweredIndices.forEach((slotIdx, i) => {
    quizQuestions[slotIdx] = unansweredItems[i];
  });

  if (quizQuestions[quizIndex] && quizQuestions[quizIndex].answered) {
    quizIndex = unansweredIndices[0];
  }

  goToQuestion(quizIndex);
  showToast("Remaining questions shuffled", "info");
}

function requestFinishQuiz() {
  if (quizStage !== "active" || quizQuestions.length === 0) return;
  const counts = getLiveQuizCounts();

  if (counts.remaining === 0) {
    completeQuiz(false);
    return;
  }

  const dialogEl = document.getElementById("finish-quiz-dialog");
  const msgEl = document.getElementById("finish-quiz-message");
  if (!dialogEl || !msgEl) {
    completeQuiz(false);
    return;
  }

  msgEl.textContent =
    `You still have ${counts.remaining} unanswered question${counts.remaining === 1 ? "" : "s"}. ` +
    "Unanswered questions will be marked incorrect. Finish and grade your quiz now?";

  if (typeof dialogEl.showModal === "function") {
    dialogEl.showModal();
  } else {
    completeQuiz(false);
  }
}

// Render saved recent quiz attempts safely using textContent
function renderQuizHistory(scores) {
  const cardEl = document.getElementById("quiz-history-card");
  const listEl = document.getElementById("quiz-history-list");
  if (!cardEl || !listEl) return;

  if (!Array.isArray(scores) || scores.length === 0) {
    cardEl.hidden = true;
    listEl.replaceChildren();
    return;
  }

  listEl.replaceChildren();
  scores.slice(0, 5).forEach((entry) => {
    const liEl = document.createElement("li");
    liEl.className = "item-row";

    const mainEl = document.createElement("div");
    mainEl.className = "item-row__main";

    const textEl = document.createElement("div");
    textEl.className = "item-row__text";

    const titleEl = document.createElement("div");
    titleEl.className = "item-row__title";
    titleEl.textContent = entry.deck_title || "Study Deck Quiz";

    const subEl = document.createElement("div");
    subEl.className = "item-row__sub";
    const wrongCount = Number(entry.wrong_answers || 0);
    subEl.textContent = `${entry.correct_answers}/${entry.total_questions} correct · ${wrongCount} wrong`;

    textEl.appendChild(titleEl);
    textEl.appendChild(subEl);
    mainEl.appendChild(textEl);

    const badgeEl = document.createElement("span");
    badgeEl.className = "badge";
    badgeEl.textContent = `${Math.round(Number(entry.score_percent || 0))}%`;

    liEl.appendChild(mainEl);
    liEl.appendChild(badgeEl);
    listEl.appendChild(liEl);
  });

  cardEl.hidden = false;
}

async function loadQuizHistory() {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"]) {
    renderQuizHistory([]);
    return;
  }

  try {
    const response = await fetch("/api/quiz/scores", { headers });
    if (!response.ok) return;
    const data = await response.json();
    renderQuizHistory(data.scores || []);
  } catch (error) {
    console.warn("Unable to load quiz scores:", error);
  }
}

async function saveQuizScore(total, correct, wrong, percentage, wrongItems) {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"] || scoreSavedForAttempt) return;
  scoreSavedForAttempt = true;

  try {
    const response = await fetch("/api/quiz/scores", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers
      },
      body: JSON.stringify({
        deck_id: quizDeckState ? quizDeckState.deckId : null,
        total_questions: total,
        correct_answers: correct,
        wrong_answers: wrong,
        score_percent: percentage,
        wrong_questions: wrongItems.map((item) => ({
          question: item.question,
          selected_answer: item.selectedAnswer,
          correct_answer: item.correctAnswer
        }))
      })
    });
    if (response.ok) {
      await loadQuizHistory();
      window.dispatchEvent(new CustomEvent("recallix:data-updated"));
    }
  } catch (error) {
    console.warn("Unable to save quiz score:", error);
  }
}

function renderTopicBreakdown() {
  const sectionEl = document.getElementById("quiz-topics-section");
  const listEl = document.getElementById("quiz-topics-list");
  if (!sectionEl || !listEl) return;

  const topicMap = new Map();
  quizQuestions.forEach((q) => {
    const topicName = String(q.topic || "").trim();
    if (!topicName) return;
    if (!topicMap.has(topicName)) {
      topicMap.set(topicName, { topic: topicName, total: 0, correct: 0 });
    }
    const entry = topicMap.get(topicName);
    entry.total += 1;
    if (q.answered && q.isCorrect) {
      entry.correct += 1;
    }
  });

  if (topicMap.size === 0) {
    sectionEl.hidden = true;
    listEl.replaceChildren();
    return;
  }

  sectionEl.hidden = false;
  listEl.replaceChildren();

  Array.from(topicMap.values()).forEach((item) => {
    const pct = Math.round((item.correct / item.total) * 100);
    const rowEl = document.createElement("div");
    rowEl.className = "topic-row";

    const topEl = document.createElement("div");
    topEl.className = "topic-row__top";

    const nameEl = document.createElement("span");
    nameEl.className = "topic-row__name";
    nameEl.textContent = item.topic;

    const metaEl = document.createElement("span");
    metaEl.className = "topic-row__meta";
    metaEl.textContent = `${item.correct}/${item.total} correct · ${pct}%`;

    topEl.appendChild(nameEl);
    topEl.appendChild(metaEl);

    const trackEl = document.createElement("div");
    trackEl.className = "progress-track progress-track--full";
    const fillEl = document.createElement("div");
    fillEl.className = "progress-fill";
    fillEl.style.width = `${pct}%`;
    trackEl.appendChild(fillEl);

    rowEl.appendChild(topEl);
    rowEl.appendChild(trackEl);
    listEl.appendChild(rowEl);
  });
}

function renderFullAnswerReview() {
  const sectionEl = document.getElementById("quiz-review-section");
  const listEl = document.getElementById("quiz-review-list");
  const btnLabelEl = document.getElementById("quiz-review-btn-label");
  if (!sectionEl || !listEl || !btnLabelEl) return;

  sectionEl.hidden = !isReviewOpen;
  btnLabelEl.textContent = isReviewOpen ? "Hide Review" : "Review Answers";
  listEl.replaceChildren();

  if (!isReviewOpen) return;

  quizQuestions.forEach((q, idx) => {
    const itemEl = document.createElement("article");
    itemEl.className = "quiz-wrong-item";

    const topRow = document.createElement("div");
    topRow.className = "qz-review-item__top";

    const qNumEl = document.createElement("span");
    qNumEl.className = "fc-side-pill";
    qNumEl.textContent = `Question ${idx + 1}${q.topic ? ` · ${q.topic}` : ""}`;

    const statusBadge = document.createElement("span");
    if (!q.answered) {
      statusBadge.className = "badge badge--amber";
      statusBadge.textContent = "Unanswered";
    } else if (q.isCorrect) {
      statusBadge.className = "badge badge--easy";
      statusBadge.textContent = "✓ Correct";
    } else {
      statusBadge.className = "qz-metric-chip qz-metric-chip--wrong";
      statusBadge.textContent = "✕ Incorrect";
    }

    topRow.appendChild(qNumEl);
    topRow.appendChild(statusBadge);

    const questionEl = document.createElement("div");
    questionEl.className = "quiz-wrong-item__question";
    questionEl.textContent = q.question;

    const yoursRow = document.createElement("div");
    yoursRow.className = "quiz-wrong-item__row";
    yoursRow.appendChild(document.createTextNode("Your answer: "));
    const yoursVal = document.createElement("span");
    yoursVal.className = q.answered && q.isCorrect ? "quiz-wrong-item__correct" : "quiz-wrong-item__yours";
    yoursVal.textContent = q.answered ? (q.options[q.selectedIndex] || "") : "Not answered";
    yoursRow.appendChild(yoursVal);

    const correctRow = document.createElement("div");
    correctRow.className = "quiz-wrong-item__row";
    correctRow.appendChild(document.createTextNode("Correct answer: "));
    const correctVal = document.createElement("span");
    correctVal.className = "quiz-wrong-item__correct";
    correctVal.textContent = q.options[q.correctIndex] || "";
    correctRow.appendChild(correctVal);

    const expEl = document.createElement("p");
    expEl.className = "qz-review-item__explanation";
    expEl.textContent = `Explanation: ${q.explanation}`;

    itemEl.appendChild(topRow);
    itemEl.appendChild(questionEl);
    itemEl.appendChild(yoursRow);
    if (!q.answered || !q.isCorrect) {
      itemEl.appendChild(correctRow);
    }
    itemEl.appendChild(expEl);
    listEl.appendChild(itemEl);
  });
}

function completeQuiz(expiredByTimer = false) {
  stopQuizTimer();

  if (activeAttemptTimed && attemptStartTimestamp > 0) {
    const rawElapsed = Math.round((Date.now() - attemptStartTimestamp) / 1000);
    attemptDurationSeconds = expiredByTimer
      ? activeTotalSeconds
      : Math.max(1, Math.min(activeTotalSeconds, rawElapsed));
  } else {
    attemptDurationSeconds = 0;
  }

  const total = quizQuestions.length;
  const counts = getLiveQuizCounts();
  const correctCount = counts.correct;
  const wrongCount = Math.max(0, total - correctCount);
  const attemptedCount = counts.answered;
  const percentage = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  const wrongItems = quizQuestions
    .filter((q) => !q.answered || !q.isCorrect)
    .map((q) => ({
      question: q.question,
      selectedAnswer: q.answered ? (q.options[q.selectedIndex] || "") : "Not answered",
      correctAnswer: q.options[q.correctIndex] || "",
      explanation: q.explanation
    }));

  // Hero message & subtle celebration
  const emblemEl = document.getElementById("quiz-results-emblem");
  const badgeEl = document.getElementById("quiz-results-badge");
  const headingEl = document.getElementById("quiz-results-heading");
  const msgEl = document.getElementById("quiz-results-message");

  if (percentage === 100 && total > 0) {
    emblemEl.textContent = "🏆";
    badgeEl.textContent = "Perfect Score";
    headingEl.textContent = "Outstanding mastery!";
    msgEl.textContent = `You answered all ${total} questions accurately. Your recall on this material is rock-solid!`;
  } else if (percentage >= 80) {
    emblemEl.textContent = "🌟";
    badgeEl.textContent = "Strong Recall";
    headingEl.textContent = "Great performance!";
    msgEl.textContent = `You scored ${percentage}% across ${total} questions. Review the missed item below to hit 100%!`;
  } else if (percentage >= 50) {
    emblemEl.textContent = "👏";
    badgeEl.textContent = expiredByTimer ? "Time Expired" : "Quiz Complete";
    headingEl.textContent = "Solid progress!";
    msgEl.textContent = `You got ${correctCount} of ${total} right. Retry the missed questions below to lock in the concepts.`;
  } else {
    emblemEl.textContent = "💪";
    badgeEl.textContent = expiredByTimer ? "Time Expired" : "Keep Practising";
    headingEl.textContent = "Every attempt builds recall!";
    msgEl.textContent = "Read through the explanations below, then retry the missed questions to turn them into strengths.";
  }

  document.getElementById("quiz-final-score").textContent = `${correctCount} / ${total}`;
  document.getElementById("quiz-final-percent").textContent = `${percentage}%`;
  document.getElementById("quiz-res-correct").textContent = String(correctCount);
  document.getElementById("quiz-res-wrong").textContent = String(wrongCount);
  document.getElementById("quiz-res-attempted").textContent = `${attemptedCount} / ${total}`;

  const timeCardEl = document.getElementById("quiz-res-time-card");
  if (activeAttemptTimed) {
    timeCardEl.hidden = false;
    document.getElementById("quiz-res-time").textContent = formatClockTime(attemptDurationSeconds);
  } else {
    timeCardEl.hidden = true;
  }

  const retryWrongBtn = document.getElementById("quiz-retry-wrong-btn");
  const retryWrongLabel = document.getElementById("quiz-retry-wrong-label");
  if (wrongCount > 0) {
    retryWrongBtn.hidden = false;
    retryWrongLabel.textContent = `Retry Incorrect (${wrongCount})`;
  } else {
    retryWrongBtn.hidden = true;
  }

  isReviewOpen = false;
  renderTopicBreakdown();
  renderFullAnswerReview();

  const wrongListEl = document.getElementById("quiz-wrong-list");
  const wrongCaptionEl = document.getElementById("quiz-wrong-caption");
  wrongListEl.replaceChildren();

  if (wrongCount === 0) {
    wrongCaptionEl.textContent = "You answered every question correctly.";
    const perfectEl = document.createElement("div");
    perfectEl.className = "quiz-perfect-note";
    perfectEl.textContent = "Perfect score! No incorrect questions to review.";
    wrongListEl.appendChild(perfectEl);
  } else {
    wrongCaptionEl.textContent =
      `${wrongCount} question${wrongCount === 1 ? "" : "s"} saved to your Revision list`;

    wrongItems.forEach((wrongItem) => {
      const itemEl = document.createElement("article");
      itemEl.className = "quiz-wrong-item";

      const questionEl = document.createElement("div");
      questionEl.className = "quiz-wrong-item__question";
      questionEl.textContent = wrongItem.question;

      const yoursRow = document.createElement("div");
      yoursRow.className = "quiz-wrong-item__row";
      yoursRow.appendChild(document.createTextNode("Your answer: "));
      const yoursVal = document.createElement("span");
      yoursVal.className = "quiz-wrong-item__yours";
      yoursVal.textContent = wrongItem.selectedAnswer;
      yoursRow.appendChild(yoursVal);

      const correctRow = document.createElement("div");
      correctRow.className = "quiz-wrong-item__row";
      correctRow.appendChild(document.createTextNode("Correct answer: "));
      const correctVal = document.createElement("span");
      correctVal.className = "quiz-wrong-item__correct";
      correctVal.textContent = wrongItem.correctAnswer;
      correctRow.appendChild(correctVal);

      const expEl = document.createElement("p");
      expEl.className = "qz-review-item__explanation";
      expEl.textContent = `Explanation: ${wrongItem.explanation}`;

      itemEl.appendChild(questionEl);
      itemEl.appendChild(yoursRow);
      itemEl.appendChild(correctRow);
      itemEl.appendChild(expEl);
      wrongListEl.appendChild(itemEl);
    });
  }

  showQuizStage("results");
  refreshQuizIcons();
  saveQuizScore(total, correctCount, wrongCount, percentage, wrongItems);
}

// Start a focused retry session using only the missed/unanswered questions from the last quiz
function retryIncorrectQuestions() {
  const missed = quizQuestions.filter((q) => !q.answered || !q.isCorrect);
  if (missed.length === 0) return;

  stopQuizTimer();
  quizQuestions = missed.map((q) => {
    const reshuffled = shuffleQuizOptions(q.rawOptions, q.rawAnswerIndex);
    return {
      question: q.question,
      rawOptions: [...q.rawOptions],
      rawAnswerIndex: q.rawAnswerIndex,
      options: reshuffled.options,
      correctIndex: reshuffled.correctIndex,
      explanation: q.explanation,
      topic: q.topic,
      difficulty: q.difficulty,
      answered: false,
      selectedIndex: null,
      isCorrect: false,
      feedbackTitle: ""
    };
  });

  quizIndex = 0;
  isReviewOpen = false;
  scoreSavedForAttempt = false;
  activeAttemptTimed = quizConfig.timed;

  if (activeAttemptTimed) {
    startQuizTimer(quizQuestions.length * quizConfig.paceSeconds);
  } else {
    renderTimerUI();
  }

  renderQuizQuestion();
  refreshQuizIcons();
  showToast(`Retrying ${quizQuestions.length} missed question${quizQuestions.length === 1 ? "" : "s"}`, "info");
}

// Request AI-generated quiz questions from FastAPI backend
async function startQuiz() {
  if (!quizDeckState) {
    quizDeckState = readSavedDeckForQuiz();
  }
  if (!quizDeckState || !Array.isArray(quizDeckState.cards) || quizDeckState.cards.length === 0) {
    showQuizStage("empty");
    return;
  }
  if (isQuizLoading) return;

  stopQuizTimer();
  const filteredPool = getFilteredDeckCards();
  const sourcePool = filteredPool.length > 0 ? filteredPool : quizDeckState.cards;
  const targetCount = Math.max(1, Math.min(quizConfig.count, QUIZ_MAX_CARDS, sourcePool.length));

  // Sample up to targetCount actual cards from the selected pool
  const shuffledSource = [...sourcePool];
  for (let i = shuffledSource.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffledSource[i], shuffledSource[j]] = [shuffledSource[j], shuffledSource[i]];
  }
  const selectedSourceCards = shuffledSource.slice(0, targetCount);

  isQuizLoading = true;
  setQuizStatus("loading", "Generating AI quiz questions from your flashcards...");
  if (quizStage !== "intro") {
    showQuizStage("intro");
  }
  renderQuizIntro();

  try {
    const cardsPayload = selectedSourceCards.map((card) => ({
      question: card.question,
      answer: card.answer
    }));

    const response = await fetch("/api/quiz/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cards: cardsPayload })
    });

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
          : `Failed to generate quiz (HTTP ${response.status}).`;
      throw new Error(detail);
    }

    if (!data || !Array.isArray(data.questions) || data.questions.length === 0) {
      throw new Error("No quiz questions were returned for this deck.");
    }

    quizQuestions = data.questions
      .filter((q) => q && Array.isArray(q.options) && q.options.length > 0)
      .slice(0, targetCount)
      .map((q, idx) => {
        const rawOptions = q.options.map((opt) => String(opt ?? ""));
        const rawAnswerIndex = Number(q.answer_index);
        const shuffled = shuffleQuizOptions(rawOptions, rawAnswerIndex);
        const matchedCard = matchSourceCard(q, selectedSourceCards, idx);
        const aiExplanation = typeof q.explanation === "string" ? q.explanation.trim() : "";
        const fallbackExplanation = matchedCard && matchedCard.answer
          ? matchedCard.answer
          : `The correct option is "${shuffled.options[shuffled.correctIndex] || ""}".`;

        return {
          question: String(q.question ?? ""),
          rawOptions,
          rawAnswerIndex,
          options: shuffled.options,
          correctIndex: shuffled.correctIndex,
          explanation: aiExplanation || fallbackExplanation,
          topic: matchedCard ? matchedCard.topic : "General",
          difficulty: matchedCard ? matchedCard.difficulty : "Medium",
          answered: false,
          selectedIndex: null,
          isCorrect: false,
          feedbackTitle: ""
        };
      })
      .filter((q) => q.correctIndex >= 0);

    if (quizQuestions.length === 0) {
      throw new Error("Quiz questions were invalid. Please try again.");
    }

    quizIndex = 0;
    isReviewOpen = false;
    scoreSavedForAttempt = false;
    activeAttemptTimed = quizConfig.timed;
    setQuizStatus("", "");

    if (activeAttemptTimed) {
      startQuizTimer(quizQuestions.length * quizConfig.paceSeconds);
    } else {
      renderTimerUI();
    }

    renderQuizQuestion();
    refreshQuizIcons();
  } catch (error) {
    const errMsg = error.message || "Unable to connect to the server.";
    setQuizStatus("error", errMsg);
    showToast(errMsg, "error");
    renderQuizIntro();
  } finally {
    isQuizLoading = false;
    if (quizStage === "intro") {
      renderQuizIntro();
    }
  }
}

// Sync Quiz view with latest deck from localStorage when opening #quiz
function syncQuizDeckView() {
  const latestDeck = readSavedDeckForQuiz();
  const latestSig = buildDeckSignature(latestDeck);

  if (!latestDeck && !quizDeckState) {
    quizDeckSignature = "";
    setQuizStatus("", "");
    showQuizStage("empty");
    return;
  }

  if (latestDeck && (latestSig !== quizDeckSignature || quizStage === "empty")) {
    // Do not interrupt an in-progress active quiz unless the deck was empty
    if (quizStage === "active") return;
    stopQuizTimer();
    quizDeckState = latestDeck;
    quizDeckSignature = latestSig;
    setQuizStatus("", "");
    renderQuizIntro();
  }
}

function initQuizEvents() {
  // Customization controls
  document.querySelectorAll("[data-quiz-difficulty]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      quizConfig.difficulty = btn.dataset.quizDifficulty;
      renderQuizIntro();
    });
  });

  document.querySelectorAll("[data-quiz-count]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      quizConfig.count = Number(btn.dataset.quizCount);
      renderQuizIntro();
    });
  });

  document.querySelectorAll("[data-quiz-timed]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      quizConfig.timed = btn.dataset.quizTimed === "timed";
      renderQuizIntro();
    });
  });

  document.querySelectorAll("[data-quiz-pace]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      quizConfig.paceSeconds = Number(btn.dataset.quizPace);
      renderQuizIntro();
    });
  });

  const deckSelectEl = document.getElementById("quiz-deck-select");
  if (deckSelectEl) {
    deckSelectEl.addEventListener("change", () => {
      if (deckSelectEl.value) {
        loadDeckForQuizById(deckSelectEl.value);
      }
    });
  }

  document.getElementById("quiz-start-btn").addEventListener("click", startQuiz);

  document.getElementById("quiz-prev-btn").addEventListener("click", () => {
    if (quizIndex > 0) {
      goToQuestion(quizIndex - 1);
    }
  });

  document.getElementById("quiz-step-next-btn").addEventListener("click", () => {
    if (quizIndex < quizQuestions.length - 1) {
      goToQuestion(quizIndex + 1);
    }
  });

  document.getElementById("quiz-next-btn").addEventListener("click", () => {
    const current = quizQuestions[quizIndex];
    if (!current || !current.answered) return;
    const nextUnanswered = findNextContinueIndex();
    if (nextUnanswered !== -1) {
      goToQuestion(nextUnanswered);
    } else {
      completeQuiz(false);
    }
  });

  document.getElementById("quiz-shuffle-btn").addEventListener("click", shuffleQuizQuestions);
  document.getElementById("quiz-finish-btn").addEventListener("click", requestFinishQuiz);

  const finishDialog = document.getElementById("finish-quiz-dialog");
  document.getElementById("finish-quiz-cancel").addEventListener("click", () => {
    if (finishDialog && finishDialog.open) finishDialog.close();
  });
  document.getElementById("finish-quiz-confirm").addEventListener("click", () => {
    if (finishDialog && finishDialog.open) finishDialog.close();
    completeQuiz(false);
  });

  document.getElementById("quiz-review-btn").addEventListener("click", () => {
    isReviewOpen = !isReviewOpen;
    renderFullAnswerReview();
  });
  document.getElementById("quiz-retry-wrong-btn").addEventListener("click", retryIncorrectQuestions);
  document.getElementById("quiz-retry-btn").addEventListener("click", () => {
    stopQuizTimer();
    setQuizStatus("", "");
    renderQuizIntro();
  });

  // Keyboard navigation while Quiz view is active
  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const quizView = document.getElementById("view-quiz");
    if (!quizView || !quizView.classList.contains("is-active")) return;
    if (quizStage !== "active" || quizQuestions.length === 0) return;
    if (document.querySelector("dialog[open]")) return;

    const target = event.target;
    const tag = target && target.tagName ? target.tagName.toUpperCase() : "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (target && target.isContentEditable)) {
      return;
    }

    const current = quizQuestions[quizIndex];
    const keyUpper = String(event.key || "").toUpperCase();
    const letterIdx = OPTION_LETTERS.indexOf(keyUpper);
    const numIdx = ["1", "2", "3", "4"].indexOf(event.key);

    if (!current.answered && (letterIdx !== -1 || numIdx !== -1)) {
      const idx = letterIdx !== -1 ? letterIdx : numIdx;
      if (idx < current.options.length) {
        event.preventDefault();
        handleQuizAnswer(idx);
      }
    } else if (event.key === "ArrowLeft" && quizIndex > 0) {
      event.preventDefault();
      goToQuestion(quizIndex - 1);
    } else if (event.key === "ArrowRight" && quizIndex < quizQuestions.length - 1) {
      event.preventDefault();
      goToQuestion(quizIndex + 1);
    } else if (event.key === "Enter" && current.answered) {
      const interactive = target && target.closest ? target.closest("button, a") : null;
      if (interactive) return;
      event.preventDefault();
      document.getElementById("quiz-next-btn").click();
    }
  });

  window.addEventListener("hashchange", () => {
    if (window.location.hash.replace(/^#/, "").toLowerCase() === "quiz") {
      syncQuizDeckView();
      refreshAvailableQuizDecks();
      loadQuizHistory();
    }
  });
}

function initQuizModule() {
  initQuizEvents();
  syncQuizDeckView();
  refreshQuizIcons();

  window.addEventListener("recallix:auth-change", (event) => {
    if (event.detail && event.detail.uid) {
      syncQuizDeckView();
      refreshAvailableQuizDecks();
      loadQuizHistory();
    } else {
      stopQuizTimer();
      quizDeckState = null;
      quizDeckSignature = "";
      availableQuizDecks = [];
      quizQuestions = [];
      renderQuizHistory([]);
      showQuizStage("empty");
    }
  });

  window.addEventListener("recallix:data-updated", () => {
    if (getAuthHeaders()["X-User-Id"]) {
      refreshAvailableQuizDecks();
      if (quizStage === "empty" || quizStage === "intro") {
        syncQuizDeckView();
      }
    }
  });

  if (getAuthHeaders()["X-User-Id"]) {
    refreshAvailableQuizDecks();
    loadQuizHistory();
  }
}

document.addEventListener("DOMContentLoaded", initQuizModule);
