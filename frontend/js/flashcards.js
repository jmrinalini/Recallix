/* ==========================================================================
   Recallix Upload, Deck Library, CSV Export & Flashcards Module
   ========================================================================== */

import { getAuthHeaders } from "./app.js";
import { showToast } from "./ui.js";

const STORAGE_KEY = "recallix_flashcard_deck_v1";
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MIN_PASTE_CHARS = 50;
const ALLOWED_EXTENSIONS = [".pdf", ".pptx", ".docx", ".txt"];

let selectedFile = null;
let isProcessing = false;
let isLibraryLoading = false;
let savedDecksList = [];
let deckState = null; // { deckId, filename, cards: [{ id, question, answer, topic, difficulty }], ratings: {} }
let studyQueue = []; // Ordered unique card ID strings currently in the active study queue
let isRestartPass = false; // True when actively re-drilling a full or Still Learning queue
let isQueueAnimating = false;
let currentIndex = 0;
let isAnswerVisible = false;
let isCompletionOpen = false;
let visitedCardIds = new Set();
let pendingDeleteDeck = null;

function refreshIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileTypeLabel(filename) {
  const lower = String(filename || "").toLowerCase();
  const match = ALLOWED_EXTENSIONS.find((ext) => lower.endsWith(ext));
  return match ? match.slice(1).toUpperCase() : "";
}

function validateUploadFile(file) {
  if (!file || !getFileTypeLabel(file.name)) {
    return "Please choose a PDF, PPTX, DOCX or TXT file.";
  }
  if (file.size === 0) {
    return "The selected file is empty.";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "File is too large. Maximum allowed size is 10 MB.";
  }
  return "";
}

function getPastedText() {
  const pasteEl = document.getElementById("upload-paste-input");
  return pasteEl ? pasteEl.value.trim() : "";
}

// Show loading or error status safely using textContent
function setStatusBanner(elementId, type, message, retryHandler = null) {
  const statusEl = document.getElementById(elementId);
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

  if (retryHandler) {
    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "btn-secondary btn-sm";
    retryBtn.textContent = "Retry";
    retryBtn.addEventListener("click", retryHandler);
    statusEl.appendChild(retryBtn);
  }

  statusEl.hidden = false;
}

// Update file display, paste counter, and Generate button state
function updateUploadUI() {
  const fileInfoEl = document.getElementById("upload-file-info");
  const fileNameEl = document.getElementById("upload-file-name");
  const fileTypeEl = document.getElementById("upload-file-type");
  const fileSizeEl = document.getElementById("upload-file-size");
  const pasteInputEl = document.getElementById("upload-paste-input");
  const pasteCountEl = document.getElementById("upload-paste-count");
  const generateBtn = document.getElementById("generate-btn");
  const generateLabel = document.getElementById("generate-btn-label");
  const browseBtn = document.getElementById("upload-browse-btn");
  const clearBtn = document.getElementById("upload-clear-btn");

  if (selectedFile) {
    fileNameEl.textContent = selectedFile.name;
    fileTypeEl.textContent = getFileTypeLabel(selectedFile.name);
    fileSizeEl.textContent = formatBytes(selectedFile.size);
    fileInfoEl.hidden = false;
  } else {
    fileNameEl.textContent = "";
    fileTypeEl.textContent = "";
    fileSizeEl.textContent = "";
    fileInfoEl.hidden = true;
  }

  const pastedLen = pasteInputEl ? pasteInputEl.value.trim().length : 0;
  if (pasteCountEl) {
    const ready = pastedLen >= MIN_PASTE_CHARS;
    pasteCountEl.textContent = ready
      ? `${pastedLen} characters · Ready`
      : `${pastedLen} / ${MIN_PASTE_CHARS} min characters`;
    pasteCountEl.classList.toggle("paste-counter--ready", ready);
  }

  const hasValidInput = Boolean(selectedFile) || pastedLen >= MIN_PASTE_CHARS;
  generateBtn.disabled = !hasValidInput || isProcessing;
  browseBtn.disabled = isProcessing;
  clearBtn.disabled = isProcessing;
  if (pasteInputEl) pasteInputEl.disabled = isProcessing;
  generateLabel.textContent = isProcessing ? "Generating..." : "Generate Flashcards";
}

function handleSelectedFile(file) {
  if (isProcessing || !file) return;

  const errorMessage = validateUploadFile(file);
  if (errorMessage) {
    selectedFile = null;
    setStatusBanner("upload-status", "error", errorMessage);
    showToast(errorMessage, "error");
    updateUploadUI();
    return;
  }

  selectedFile = file;
  const pasteEl = document.getElementById("upload-paste-input");
  if (pasteEl && pasteEl.value) pasteEl.value = "";
  setStatusBanner("upload-status", "", "");
  updateUploadUI();
  showToast(`Selected: ${file.name}`, "info");
}

function clearSelectedFile() {
  if (isProcessing) return;
  selectedFile = null;
  document.getElementById("upload-file-input").value = "";
  setStatusBanner("upload-status", "", "");
  updateUploadUI();
}

// Persist and restore active deck + ratings in localStorage cache
function saveDeckToStorage() {
  if (!deckState) {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(deckState));
  } catch (error) {
    console.warn("Unable to save flashcards to localStorage:", error);
  }
}

function sanitizeDeckRatings(cards, rawRatings) {
  const clean = {};
  if (!rawRatings || typeof rawRatings !== "object") return clean;
  const validIds = new Set(cards.map((c) => String(c.id)));
  Object.entries(rawRatings).forEach(([key, val]) => {
    const normKey = String(key);
    if (validIds.has(normKey) && (val === "known" || val === "revision")) {
      clean[normKey] = val;
    }
  });
  return clean;
}

function loadDeckFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.cards) || parsed.cards.length === 0) {
      return null;
    }
    const cards = parsed.cards.map((card, idx) => ({
      id: card.id ?? idx,
      question: String(card.question ?? ""),
      answer: String(card.answer ?? ""),
      topic: String(card.topic ?? "General"),
      difficulty: String(card.difficulty ?? "Medium")
    }));
    return {
      deckId: parsed.deckId ?? null,
      filename: typeof parsed.filename === "string" ? parsed.filename : "Study Deck",
      cards,
      ratings: sanitizeDeckRatings(cards, parsed.ratings)
    };
  } catch {
    return null;
  }
}

function hydrateDeckFromApi(apiDeck) {
  const ratings = {};
  const cards = (apiDeck.cards || []).map((card, index) => {
    const cardId = card.id ?? index;
    if (card.rating === "known" || card.rating === "revision") {
      ratings[String(cardId)] = card.rating;
    }
    return {
      id: cardId,
      question: String(card.question ?? ""),
      answer: String(card.answer ?? ""),
      topic: String(card.topic ?? "General"),
      difficulty: String(card.difficulty ?? "Medium")
    };
  });

  return {
    deckId: apiDeck.deck_id ?? null,
    filename: String(apiDeck.filename || apiDeck.title || "Study Deck"),
    cards,
    ratings: sanitizeDeckRatings(cards, ratings)
  };
}

// Escape CSV cells and neutralize spreadsheet formula prefixes (=, +, -, @)
function escapeCsvCell(value) {
  let cell = String(value ?? "");
  if (/^[=+\-@]/.test(cell)) {
    cell = `'${cell}`;
  }
  return `"${cell.replace(/"/g, '""')}"`;
}

// Export currently loaded deck cards to a CSV download
function exportDeckToCsv() {
  if (!deckState || !Array.isArray(deckState.cards) || deckState.cards.length === 0) {
    return;
  }

  const header = ["question", "answer", "topic", "difficulty"].join(",");
  const rows = deckState.cards.map((card) =>
    [card.question, card.answer, card.topic, card.difficulty].map(escapeCsvCell).join(",")
  );
  const csvContent = [header, ...rows].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const baseName = (deckState.filename || "flashcards").replace(/\.[^.]+$/, "");

  const linkEl = document.createElement("a");
  linkEl.href = url;
  linkEl.download = `${baseName}-flashcards.csv`;
  document.body.appendChild(linkEl);
  linkEl.click();
  linkEl.remove();
  URL.revokeObjectURL(url);

  showToast("Deck exported to CSV", "success");
}

// Render Deck Library with title search, sorting, open, and delete actions
function renderDeckLibrary() {
  const libraryEl = document.getElementById("deck-library");
  const listEl = document.getElementById("deck-library-list");
  const countEl = document.getElementById("deck-library-count");
  const searchInput = document.getElementById("deck-search-input");
  const sortSelect = document.getElementById("deck-sort-select");
  if (!libraryEl || !listEl) return;

  if (!isLibraryLoading && savedDecksList.length === 0) {
    const statusEl = document.getElementById("deck-library-status");
    const hasStatus = statusEl && !statusEl.hidden;
    libraryEl.hidden = !hasStatus;
    listEl.replaceChildren();
    countEl.textContent = "0 decks";
    return;
  }

  libraryEl.hidden = false;
  const query = (searchInput ? searchInput.value : "").trim().toLowerCase();
  const sortBy = sortSelect ? sortSelect.value : "newest";

  let filtered = savedDecksList.filter((item) => {
    const label = String(item.title || item.filename || "").toLowerCase();
    return label.includes(query);
  });

  filtered = [...filtered].sort((a, b) => {
    if (sortBy === "most-cards") {
      return Number(b.card_count || 0) - Number(a.card_count || 0) || Number(b.deck_id) - Number(a.deck_id);
    }
    return Number(b.deck_id) - Number(a.deck_id);
  });

  countEl.textContent = `${savedDecksList.length} deck${savedDecksList.length === 1 ? "" : "s"}`;
  listEl.replaceChildren();

  if (filtered.length === 0) {
    const emptyLi = document.createElement("li");
    emptyLi.className = "panel-empty";
    emptyLi.textContent = isLibraryLoading ? "Loading decks..." : "No decks match your search.";
    listEl.appendChild(emptyLi);
    return;
  }

  filtered.forEach((item) => {
    const isActive = deckState && Number(deckState.deckId) === Number(item.deck_id);

    const li = document.createElement("li");
    li.className = `item-row deck-library-row${isActive ? " is-active" : ""}`;

    const main = document.createElement("div");
    main.className = "item-row__main";

    const iconWrap = document.createElement("span");
    iconWrap.className = "item-row__icon";
    const iconEl = document.createElement("i");
    iconEl.setAttribute("data-lucide", "layers");
    iconWrap.appendChild(iconEl);

    const textWrap = document.createElement("div");
    textWrap.className = "item-row__text";

    const titleEl = document.createElement("div");
    titleEl.className = "item-row__title";
    titleEl.textContent = item.title || item.filename || "Study Deck";

    const subEl = document.createElement("div");
    subEl.className = "item-row__sub";
    const cardsCount = Number(item.card_count || 0);
    const knownCount = Number(item.known_count || 0);
    subEl.textContent = `${cardsCount} card${cardsCount === 1 ? "" : "s"} · ${knownCount} known`;

    textWrap.appendChild(titleEl);
    textWrap.appendChild(subEl);
    main.appendChild(iconWrap);
    main.appendChild(textWrap);

    const actions = document.createElement("div");
    actions.className = "deck-library-row__actions";

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "btn-secondary btn-sm";
    openBtn.textContent = isActive ? "Opened" : "Open";
    openBtn.disabled = Boolean(isActive);
    openBtn.addEventListener("click", () => loadSavedDeckById(item.deck_id));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn-secondary btn-sm btn-danger-outline";
    deleteBtn.textContent = "Delete";
    deleteBtn.setAttribute("aria-label", `Delete ${item.title || item.filename || "deck"}`);
    deleteBtn.addEventListener("click", () => openDeleteDeckDialog(item));

    actions.appendChild(openBtn);
    actions.appendChild(deleteBtn);

    li.appendChild(main);
    li.appendChild(actions);
    listEl.appendChild(li);
  });

  refreshIcons();
}

function openDeleteDeckDialog(deckItem) {
  const dialogEl = document.getElementById("delete-deck-dialog");
  const messageEl = document.getElementById("delete-deck-message");
  const confirmBtn = document.getElementById("delete-deck-confirm");
  if (!dialogEl || !messageEl || !confirmBtn) return;

  pendingDeleteDeck = deckItem;
  const label = deckItem.title || deckItem.filename || "this deck";
  messageEl.textContent = `Delete "${label}" and all of its flashcards? This cannot be undone.`;
  confirmBtn.disabled = false;
  confirmBtn.textContent = "Delete";

  if (typeof dialogEl.showModal === "function") {
    dialogEl.showModal();
  }
}

async function confirmDeleteDeck() {
  if (!pendingDeleteDeck) return;
  const dialogEl = document.getElementById("delete-deck-dialog");
  const confirmBtn = document.getElementById("delete-deck-confirm");
  const targetId = pendingDeleteDeck.deck_id;

  confirmBtn.disabled = true;
  confirmBtn.textContent = "Deleting...";
  setStatusBanner("deck-library-status", "", "");

  try {
    const response = await fetch(`/api/decks/${encodeURIComponent(targetId)}`, {
      method: "DELETE",
      headers: getAuthHeaders()
    });

    if (!response.ok) {
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      const detail =
        data && typeof data.detail === "string"
          ? data.detail
          : `Failed to delete deck (HTTP ${response.status}).`;
      throw new Error(detail);
    }

    savedDecksList = savedDecksList.filter((d) => Number(d.deck_id) !== Number(targetId));

    if (deckState && Number(deckState.deckId) === Number(targetId)) {
      deckState = null;
      studyQueue = [];
      isRestartPass = false;
      isQueueAnimating = false;
      currentIndex = 0;
      isAnswerVisible = false;
      isCompletionOpen = false;
      visitedCardIds.clear();
      saveDeckToStorage();
      if (savedDecksList.length > 0) {
        await loadSavedDeckById(savedDecksList[0].deck_id);
      } else {
        renderFlashcards();
      }
    }

    renderDeckLibrary();
    if (dialogEl && dialogEl.open) dialogEl.close();
    pendingDeleteDeck = null;
    showToast("Deck deleted", "success");
    window.dispatchEvent(
      new CustomEvent("recallix:data-updated", { detail: { source: "deck-library" } })
    );
  } catch (error) {
    const errMsg = error.message || "Unable to delete deck.";
    setStatusBanner("deck-library-status", "error", errMsg);
    showToast(errMsg, "error");
    confirmBtn.disabled = false;
    confirmBtn.textContent = "Delete";
  }
}

// Fetch a specific saved deck and its ratings from SQLite
async function loadSavedDeckById(deckId) {
  setStatusBanner("deck-library-status", "loading", "Loading deck...");
  try {
    const response = await fetch(`/api/decks/${encodeURIComponent(deckId)}`, {
      headers: getAuthHeaders()
    });
    if (!response.ok) {
      throw new Error(`Failed to load deck (HTTP ${response.status}).`);
    }
    const data = await response.json();
    deckState = hydrateDeckFromApi(data);
    initStudyQueue("auto");
    clearRatingFeedback();
    resetFlipInstant();
    saveDeckToStorage();
    setStatusBanner("deck-library-status", "", "");
    renderDeckLibrary();
    renderFlashcards();
  } catch (error) {
    const errMsg = error.message || "Unable to load deck.";
    setStatusBanner("deck-library-status", "error", errMsg);
    showToast(errMsg, "error");
  }
}

// Sync saved decks list from SQLite for the active user
async function syncDecksFromBackend(preferredDeckId = null) {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"]) return;

  isLibraryLoading = true;
  setStatusBanner("deck-library-status", "loading", "Loading deck library...");
  renderDeckLibrary();

  try {
    const response = await fetch("/api/decks", { headers });
    if (!response.ok) {
      throw new Error(`Failed to load decks (HTTP ${response.status}).`);
    }
    const data = await response.json();
    savedDecksList = Array.isArray(data.decks) ? data.decks : [];
    isLibraryLoading = false;
    setStatusBanner("deck-library-status", "", "");

    if (savedDecksList.length === 0) {
      deckState = null;
      saveDeckToStorage();
      renderDeckLibrary();
      renderFlashcards();
      return;
    }

    const targetId =
      preferredDeckId ??
      (deckState && savedDecksList.some((d) => Number(d.deck_id) === Number(deckState.deckId))
        ? deckState.deckId
        : savedDecksList[0].deck_id);

    renderDeckLibrary();
    await loadSavedDeckById(targetId);
  } catch (error) {
    isLibraryLoading = false;
    const errMsg = error.message || "Unable to load saved decks.";
    setStatusBanner("deck-library-status", "error", errMsg, () => syncDecksFromBackend(preferredDeckId));
    renderDeckLibrary();
  }
}

// Populate the Study Space dropdown on the Upload view
async function loadUploadSpaces() {
  const selectEl = document.getElementById("upload-space-select");
  if (!selectEl) return;
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"]) {
    selectEl.replaceChildren();
    const defaultOpt = document.createElement("option");
    defaultOpt.value = "";
    defaultOpt.textContent = "Unassigned";
    selectEl.appendChild(defaultOpt);
    return;
  }

  const prevValue = selectEl.value;
  try {
    const response = await fetch("/api/spaces", { headers });
    if (!response.ok) return;
    const data = await response.json();
    const spaces = Array.isArray(data.spaces) ? data.spaces : [];

    selectEl.replaceChildren();
    const unassignedOpt = document.createElement("option");
    unassignedOpt.value = "";
    unassignedOpt.textContent = "Unassigned";
    selectEl.appendChild(unassignedOpt);

    spaces.forEach((space) => {
      const opt = document.createElement("option");
      opt.value = String(space.id);
      opt.textContent = space.name || "Study Space";
      if (prevValue && String(space.id) === prevValue) {
        opt.selected = true;
      }
      selectEl.appendChild(opt);
    });
  } catch {
    // Keep default Unassigned option if spaces fail to load
  }
}

// Send selected file or pasted text (wrapped as pasted-notes.txt) to backend
async function generateFlashcards() {
  const pastedText = getPastedText();
  if (isProcessing || (!selectedFile && pastedText.length < MIN_PASTE_CHARS)) {
    return;
  }

  const fileToSend =
    selectedFile || new File([pastedText], "pasted-notes.txt", { type: "text/plain" });

  isProcessing = true;
  setStatusBanner("upload-status", "loading", "Uploading document and generating flashcards...");
  updateUploadUI();

  try {
    const formData = new FormData();
    formData.append("file", fileToSend);
    const spaceSelectEl = document.getElementById("upload-space-select");
    if (spaceSelectEl && spaceSelectEl.value) {
      formData.append("space_id", spaceSelectEl.value);
    }

    const response = await fetch("/api/documents/generate", {
      method: "POST",
      headers: getAuthHeaders(),
      body: formData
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
          : `Failed to generate flashcards (HTTP ${response.status}).`;
      throw new Error(detail);
    }

    if (!data || !Array.isArray(data.cards) || data.cards.length === 0) {
      throw new Error("No flashcards were returned for this document.");
    }

    deckState = hydrateDeckFromApi({
      deck_id: data.deck_id ?? null,
      filename: typeof data.filename === "string" && data.filename ? data.filename : fileToSend.name,
      cards: data.cards
    });

    initStudyQueue("auto");
    clearRatingFeedback();
    resetFlipInstant();
    saveDeckToStorage();
    renderFlashcards();
    await syncDecksFromBackend(deckState.deckId);
    window.dispatchEvent(new CustomEvent("recallix:data-updated"));

    // Clear upload inputs and navigate to Flashcards view
    selectedFile = null;
    document.getElementById("upload-file-input").value = "";
    const pasteEl = document.getElementById("upload-paste-input");
    if (pasteEl) pasteEl.value = "";
    setStatusBanner("upload-status", "", "");
    showToast(`Deck created (${deckState.cards.length} cards)`, "success");
    window.location.hash = "#flashcards";
  } catch (error) {
    const errMsg = error.message || "Unable to connect to the server.";
    setStatusBanner("upload-status", "error", errMsg);
    showToast(errMsg, "error");
  } finally {
    isProcessing = false;
    updateUploadUI();
  }
}

// Build a Map of unique card ID -> card object from deckState.cards
function getDeckCardMap() {
  const map = new Map();
  if (!deckState || !Array.isArray(deckState.cards)) return map;
  deckState.cards.forEach((card) => {
    const key = String(card.id);
    if (!map.has(key)) {
      map.set(key, card);
    }
  });
  return map;
}

// Initialize or reset the ordered Study Queue without duplicating cards
function initStudyQueue(mode = "auto") {
  isQueueAnimating = false;
  isCompletionOpen = false;
  isAnswerVisible = false;
  currentIndex = 0;

  const cardMap = getDeckCardMap();
  const allIds = Array.from(cardMap.keys());
  if (allIds.length === 0) {
    studyQueue = [];
    isRestartPass = false;
    visitedCardIds.clear();
    return;
  }

  if (mode === "revision") {
    const revIds = allIds.filter((id) => deckState.ratings[id] === "revision");
    studyQueue = revIds.length > 0 ? revIds : allIds;
    isRestartPass = true;
  } else if (mode === "full") {
    studyQueue = [...allIds];
    isRestartPass = true;
  } else {
    // "auto": resume with unmastered cards; if all are already mastered, load full deck for browsing
    const unmastered = allIds.filter((id) => deckState.ratings[id] !== "known");
    if (unmastered.length > 0) {
      studyQueue = unmastered;
      isRestartPass = false;
    } else {
      studyQueue = [...allIds];
      isRestartPass = false;
    }
  }

  visitedCardIds = new Set(studyQueue.length > 0 ? [studyQueue[0]] : []);
}

// Ensure studyQueue stays strictly deduplicated and aligned with deckState.cards
function ensureValidStudyQueue() {
  const cardMap = getDeckCardMap();
  if (cardMap.size === 0) {
    studyQueue = [];
    return cardMap;
  }
  const seen = new Set();
  const cleaned = [];
  studyQueue.forEach((id) => {
    const key = String(id);
    if (cardMap.has(key) && !seen.has(key)) {
      seen.add(key);
      cleaned.push(key);
    }
  });
  studyQueue = cleaned;
  if (studyQueue.length === 0 && !isCompletionOpen) {
    initStudyQueue("auto");
  }
  return cardMap;
}

// Compute distinct card rating counts and remaining queue count strictly for the active deck
function getDeckProgressStats() {
  if (!deckState || !Array.isArray(deckState.cards) || deckState.cards.length === 0) {
    return {
      total: 0,
      knownCount: 0,
      revisionCount: 0,
      ratedCount: 0,
      ratedPercent: 0,
      masteredPercent: 0,
      remainingCount: 0,
      studiedCount: 0
    };
  }

  const seenIds = new Set();
  let knownCount = 0;
  let revisionCount = 0;

  deckState.cards.forEach((c) => {
    const key = String(c.id);
    if (seenIds.has(key)) return;
    seenIds.add(key);
    const r = deckState.ratings[key] ?? deckState.ratings[c.id];
    if (r === "known") knownCount += 1;
    else if (r === "revision") revisionCount += 1;
  });

  const total = seenIds.size;
  const ratedCount = knownCount + revisionCount;
  const ratedPercent = total > 0 ? Math.round((ratedCount / total) * 100) : 0;
  const masteredPercent = total > 0 ? Math.round((knownCount / total) * 100) : 0;
  const unmasteredTotal = Math.max(0, total - knownCount);
  const remainingCount = isCompletionOpen
    ? 0
    : isRestartPass
      ? studyQueue.length
      : unmasteredTotal > 0
        ? studyQueue.length
        : 0;

  let visitedInDeck = 0;
  visitedCardIds.forEach((id) => {
    if (seenIds.has(String(id))) visitedInDeck += 1;
  });
  const studiedCount = Math.min(total, Math.max(visitedInDeck, ratedCount));

  return {
    total,
    knownCount,
    revisionCount,
    ratedCount,
    ratedPercent,
    masteredPercent,
    remainingCount,
    studiedCount
  };
}

function getEncouragementMessage(total, knownCount, revisionCount, remainingCount) {
  if (total === 0) {
    return "Tap the card or press Space to test your recall.";
  }
  if (remainingCount === 0 && knownCount === total) {
    return "100% mastered — outstanding recall across every card!";
  }
  if (remainingCount === 1) {
    return "Final card in the queue — finish strong!";
  }
  if (knownCount === 0 && revisionCount === 0) {
    return "Reveal the answer, then choose Got it or Still Learning.";
  }
  const masteredPct = Math.round((knownCount / total) * 100);
  if (masteredPct >= 70) {
    return `Almost mastered — only ${remainingCount} card${remainingCount === 1 ? "" : "s"} left in queue!`;
  }
  if (revisionCount > 0) {
    return "Still Learning cards wait at the back of the stack for another pass.";
  }
  return "Great momentum — keep clearing the stack!";
}

// Render up to 3 upcoming queue cards physically stacked behind the active card
function renderQueueStack(cardMap) {
  const stackEl = document.getElementById("fc-queue-stack");
  const containerEl = document.getElementById("fc-stack-container");
  const queuePillEl = document.getElementById("fc-queue-pill");
  const upcomingHintEl = document.getElementById("fc-upcoming-hint");
  if (!stackEl || !containerEl) return;

  stackEl.classList.remove("is-promoting");
  stackEl.replaceChildren();

  const upcomingIds = studyQueue.slice(currentIndex + 1, currentIndex + 4);
  containerEl.classList.toggle("is-single", upcomingIds.length === 0);

  upcomingIds.forEach((id, idx) => {
    const upcomingCard = cardMap.get(String(id));
    if (!upcomingCard) return;

    const depth = idx + 1; // 1, 2, or 3
    const layerEl = document.createElement("div");
    layerEl.className = `fc-stack-card fc-stack-card--${depth}`;

    const topEl = document.createElement("div");
    topEl.className = "fc-stack-card__top";

    const sideEl = document.createElement("span");
    sideEl.className = "fc-side-pill";
    sideEl.textContent = "Upcoming";

    const topicEl = document.createElement("span");
    topicEl.className = "badge badge--neutral";
    topicEl.textContent = upcomingCard.topic;

    topEl.appendChild(sideEl);
    topEl.appendChild(topicEl);

    const bodyEl = document.createElement("div");
    bodyEl.className = "fc-stack-card__body";

    const previewEl = document.createElement("p");
    previewEl.className = "fc-stack-card__preview";
    previewEl.textContent = upcomingCard.question;
    bodyEl.appendChild(previewEl);

    layerEl.appendChild(topEl);
    layerEl.appendChild(bodyEl);
    stackEl.appendChild(layerEl);
  });

  if (queuePillEl) {
    const queueLeft = Math.max(0, studyQueue.length - currentIndex);
    queuePillEl.textContent =
      queueLeft === 1
        ? "1 card left in active stack"
        : `${queueLeft} cards in active stack`;
  }

  if (upcomingHintEl) {
    const nextCard = upcomingIds.length > 0 ? cardMap.get(String(upcomingIds[0])) : null;
    upcomingHintEl.textContent = nextCard
      ? `Up next: ${nextCard.topic}`
      : "Last card in current stack";
  }
}

function setRatingFeedback(message, tone = "") {
  const feedbackEl = document.getElementById("fc-rating-feedback");
  if (!feedbackEl) return;
  feedbackEl.textContent = message;
  feedbackEl.className = `fc-rating-feedback${tone ? ` is-${tone}` : ""}`;
}

function clearRatingFeedback() {
  setRatingFeedback("", "");
}

// Reset 3D card to front instantaneously when changing cards so the next card's answer never flashes
function resetFlipInstant() {
  isAnswerVisible = false;
  const flipCardEl = document.getElementById("fc-flip-card");
  if (!flipCardEl) return;
  flipCardEl.classList.add("is-instant");
  flipCardEl.classList.remove("is-flipped");
  flipCardEl.setAttribute("aria-pressed", "false");
  void flipCardEl.offsetWidth;
  flipCardEl.classList.remove("is-instant");
}

function animateCardStage(animClass) {
  const sceneEl = document.getElementById("fc-flip-scene");
  if (!sceneEl) return;
  sceneEl.classList.remove(
    "is-sliding-next",
    "is-sliding-prev",
    "is-shuffling",
    "is-exiting-got-it",
    "is-exiting-still-learning",
    "is-promoted"
  );
  void sceneEl.offsetWidth;
  if (animClass) {
    sceneEl.classList.add(animClass);
  }
}

function toggleCardFlip() {
  if (!deckState || deckState.cards.length === 0 || isCompletionOpen || isQueueAnimating) return;
  isAnswerVisible = !isAnswerVisible;
  renderFlashcards();
}

function updateRatingPill(elementId, activeRating) {
  const pillEl = document.getElementById(elementId);
  if (!pillEl) return;
  if (activeRating === "known") {
    pillEl.hidden = false;
    pillEl.className = "fc-rating-pill fc-rating-pill--known";
    pillEl.textContent = "✓ Got it";
  } else if (activeRating === "revision") {
    pillEl.hidden = false;
    pillEl.className = "fc-rating-pill fc-rating-pill--revision";
    pillEl.textContent = "↻ Still Learning";
  } else {
    pillEl.hidden = true;
    pillEl.className = "fc-rating-pill";
    pillEl.textContent = "";
  }
}

function getDifficultyBadgeClass(difficulty) {
  const norm = String(difficulty || "").toLowerCase();
  if (norm === "easy") return "badge badge--easy";
  if (norm === "hard") return "badge badge--hard";
  return "badge badge--neutral";
}

function renderCompletionSummary(stats) {
  const completionEl = document.getElementById("fc-completion-card");
  const stageEl = document.getElementById("fc-study-stage");
  if (!completionEl || !stageEl) return;

  if (!isCompletionOpen) {
    completionEl.hidden = true;
    stageEl.hidden = false;
    return;
  }

  stageEl.hidden = true;
  completionEl.hidden = false;

  const { total, knownCount, revisionCount, masteredPercent, studiedCount } = stats;

  document.getElementById("fc-complete-total").textContent = `${studiedCount} / ${total}`;
  document.getElementById("fc-complete-known").textContent = String(knownCount);
  document.getElementById("fc-complete-revision").textContent = String(revisionCount);
  document.getElementById("fc-complete-percent").textContent = `${masteredPercent}%`;

  const completeRevBtn = document.getElementById("fc-complete-revision-btn");
  const completeRevLabel = document.getElementById("fc-complete-revision-label");
  const completeRestartBtn = document.getElementById("fc-complete-restart-btn");
  if (completeRevBtn && completeRevLabel) {
    completeRevBtn.hidden = revisionCount === 0;
    completeRevLabel.textContent = `Review Still Learning (${revisionCount})`;
    if (completeRestartBtn) {
      completeRestartBtn.className = revisionCount > 0 ? "btn-secondary" : "btn-primary";
    }
  }

  const headingEl = document.getElementById("fc-complete-heading");
  const messageEl = document.getElementById("fc-complete-message");

  if (knownCount === total && total > 0) {
    headingEl.textContent = "Queue mastered!";
    messageEl.textContent = `Incredible work — all ${total} cards in this deck are mastered. Ready to test yourself with a quiz?`;
  } else if (revisionCount > 0) {
    headingEl.textContent = "Study pass complete!";
    messageEl.textContent = `You mastered ${knownCount} of ${total} cards, with ${revisionCount} marked Still Learning. Review those ${revisionCount} card${revisionCount === 1 ? "" : "s"} again now to finish mastering the deck!`;
  } else {
    const unrated = Math.max(0, total - (knownCount + revisionCount));
    headingEl.textContent = "End of queue reached!";
    messageEl.textContent = `You viewed ${studiedCount} of ${total} cards (${knownCount} mastered, ${unrated} unrated).`;
  }
}

function openCompletionSummary() {
  if (!deckState || deckState.cards.length === 0) return;
  isCompletionOpen = true;
  renderFlashcards();
  refreshIcons();
}

function restartDeck() {
  if (!deckState || deckState.cards.length === 0 || isQueueAnimating) return;
  initStudyQueue("full");
  clearRatingFeedback();
  resetFlipInstant();
  renderFlashcards();
  animateCardStage("is-shuffling");
  showToast("Restarted full study queue", "info");
}

function reviewStillLearningCards() {
  if (!deckState || deckState.cards.length === 0 || isQueueAnimating) return;
  const revExists = deckState.cards.some(
    (c) => (deckState.ratings[String(c.id)] ?? deckState.ratings[c.id]) === "revision"
  );
  if (!revExists) {
    showToast("No Still Learning cards left to review!", "info");
    return;
  }
  initStudyQueue("revision");
  clearRatingFeedback();
  resetFlipInstant();
  renderFlashcards();
  animateCardStage("is-shuffling");
  showToast(`Reviewing ${studyQueue.length} Still Learning card${studyQueue.length === 1 ? "" : "s"}`, "info");
}

function navigateToCard(nextIndex, animClass) {
  if (!deckState || studyQueue.length === 0 || isQueueAnimating) return;
  if (nextIndex < 0 || nextIndex >= studyQueue.length) return;
  isCompletionOpen = false;
  currentIndex = nextIndex;
  clearRatingFeedback();
  resetFlipInstant();
  renderFlashcards();
  animateCardStage(animClass);
}

// Render Flashcards view (empty state, stacked study queue + active 3D card, or completion summary)
function renderFlashcards() {
  const emptyEl = document.getElementById("flashcards-empty");
  const workspaceEl = document.getElementById("flashcards-workspace");
  const subtitleEl = document.getElementById("deck-subtitle");
  const exportBtn = document.getElementById("export-csv-btn");

  const hasCards = Boolean(deckState && deckState.cards.length > 0);
  if (exportBtn) exportBtn.disabled = !hasCards;

  if (!hasCards) {
    emptyEl.hidden = false;
    workspaceEl.hidden = true;
    subtitleEl.textContent = "Review your generated flashcard deck.";
    return;
  }

  emptyEl.hidden = true;
  workspaceEl.hidden = false;
  subtitleEl.textContent = `Studying: ${deckState.filename}`;

  const cardMap = ensureValidStudyQueue();
  const stats = getDeckProgressStats();
  const { total, knownCount, revisionCount, masteredPercent, remainingCount } = stats;

  // Section A: Deck Overview (all server/AI text inserted via textContent)
  document.getElementById("fc-deck-title").textContent = deckState.filename;
  document.getElementById("fc-total-count").textContent = String(total);
  document.getElementById("deck-known-count").textContent = String(knownCount);
  document.getElementById("deck-revision-count").textContent = String(revisionCount);
  document.getElementById("fc-rated-percent").textContent = String(remainingCount);
  document.getElementById("fc-encouragement").textContent = getEncouragementMessage(
    total,
    knownCount,
    revisionCount,
    remainingCount
  );

  const queueLen = studyQueue.length;
  if (currentIndex >= queueLen) currentIndex = Math.max(0, queueLen - 1);
  if (currentIndex < 0) currentIndex = 0;

  document.getElementById("card-counter").textContent =
    queueLen > 0 ? `Queue ${currentIndex + 1} of ${queueLen}` : `0 remaining of ${total}`;
  document.getElementById("fc-progress-caption").textContent =
    `${knownCount} of ${total} mastered (${masteredPercent}%) · ${remainingCount} remaining`;
  document.getElementById("flashcard-progress-fill").style.width = `${masteredPercent}%`;

  // Section C: Study Controls Footer
  document.getElementById("fc-footer-progress").textContent =
    `${remainingCount} remaining · ${knownCount} mastered · ${revisionCount} still learning`;

  const reviewLearningBtn = document.getElementById("fc-review-learning-btn");
  const reviewLearningLabel = document.getElementById("fc-review-learning-label");
  if (reviewLearningBtn && reviewLearningLabel) {
    reviewLearningBtn.hidden = isCompletionOpen || revisionCount === 0;
    reviewLearningLabel.textContent = `Review Still Learning (${revisionCount})`;
  }

  const viewSummaryBtn = document.getElementById("fc-view-summary-btn");
  if (viewSummaryBtn) {
    viewSummaryBtn.hidden = isCompletionOpen || (knownCount + revisionCount < total && remainingCount > 0);
  }

  if (isCompletionOpen || queueLen === 0) {
    isCompletionOpen = true;
    renderCompletionSummary(getDeckProgressStats());
    return;
  }

  renderCompletionSummary(stats);

  // Section B: Active Card + Background Stacked Queue
  const activeCardId = studyQueue[currentIndex];
  const card = cardMap.get(String(activeCardId)) || deckState.cards[0];
  const cardKey = String(card.id);
  visitedCardIds.add(cardKey);

  renderQueueStack(cardMap);

  document.getElementById("card-topic").textContent = card.topic;
  document.getElementById("fc-back-topic").textContent = card.topic;

  const diffEl = document.getElementById("card-difficulty");
  diffEl.textContent = card.difficulty;
  diffEl.className = getDifficultyBadgeClass(card.difficulty);

  document.getElementById("card-question").textContent = card.question;
  document.getElementById("card-answer").textContent = card.answer;
  document.getElementById("fc-front-index").textContent = `${currentIndex + 1} / ${queueLen}`;

  const flipCardEl = document.getElementById("fc-flip-card");
  const frontBoxEl = document.getElementById("card-question-box");
  const answerBoxEl = document.getElementById("card-answer-box");
  const revealLabelEl = document.getElementById("reveal-answer-label");

  flipCardEl.classList.toggle("is-flipped", isAnswerVisible);
  flipCardEl.setAttribute("aria-pressed", String(isAnswerVisible));
  frontBoxEl.setAttribute("aria-hidden", String(isAnswerVisible));
  answerBoxEl.setAttribute("aria-hidden", String(!isAnswerVisible));
  revealLabelEl.textContent = isAnswerVisible ? "Show Question" : "Reveal Answer";

  const activeRating = deckState.ratings[cardKey] ?? deckState.ratings[card.id] ?? null;
  flipCardEl.classList.toggle("is-rated-known", activeRating === "known");
  flipCardEl.classList.toggle("is-rated-revision", activeRating === "revision");
  updateRatingPill("fc-front-rating-pill", activeRating);
  updateRatingPill("fc-back-rating-pill", activeRating);

  document.getElementById("mark-known-btn").classList.toggle("is-selected", activeRating === "known");
  document.getElementById("mark-revision-btn").classList.toggle("is-selected", activeRating === "revision");

  document.getElementById("prev-card-btn").disabled = currentIndex === 0;
  document.getElementById("shuffle-cards-btn").disabled = queueLen < 2;

  const nextLabelEl = document.getElementById("next-card-label");
  if (nextLabelEl) {
    nextLabelEl.textContent = currentIndex === queueLen - 1 ? "Finish Queue" : "Next";
  }
  document.getElementById("next-card-btn").disabled = false;
}

// Persist card rating and advance the stacked study queue ("Got it" vs "Still Learning")
async function setCardRating(rating) {
  if (!deckState || studyQueue.length === 0 || isCompletionOpen || isQueueAnimating) return;

  const cardMap = getDeckCardMap();
  const activeId = String(studyQueue[currentIndex]);
  const card = cardMap.get(activeId);
  if (!card) return;

  const cardKey = String(card.id);
  delete deckState.ratings[card.id];
  deckState.ratings[cardKey] = rating;

  // Keep Deck Library's known_count badge synchronized immediately
  const immediateStats = getDeckProgressStats();
  if (deckState.deckId !== null) {
    const libEntry = savedDecksList.find((d) => Number(d.deck_id) === Number(deckState.deckId));
    if (libEntry) {
      libEntry.known_count = immediateStats.knownCount;
      renderDeckLibrary();
    }
  }

  saveDeckToStorage();

  // Persist rating to SQLite in parallel without creating duplicate card records
  const persistPromise =
    deckState.deckId !== null && card.id !== undefined
      ? fetch(`/api/decks/cards/${encodeURIComponent(card.id)}/rating`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...getAuthHeaders()
          },
          body: JSON.stringify({ rating })
        })
          .then(() => {
            window.dispatchEvent(new CustomEvent("recallix:data-updated", { detail: { source: "deck-library" } }));
          })
          .catch((error) => {
            console.warn("Unable to save card rating:", error);
            showToast("Unable to save card rating.", "error");
          })
      : Promise.resolve();

  const prefersReducedMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const exitDelayMs = prefersReducedMotion ? 0 : 250;

  isQueueAnimating = true;
  const sceneEl = document.getElementById("fc-flip-scene");
  const stackEl = document.getElementById("fc-queue-stack");
  const hasUpcomingBehind = currentIndex < studyQueue.length - 1;

  if (rating === "known") {
    setRatingFeedback("✓ Got it — mastered and removed from queue!", "known");
    showToast("Got it! Card mastered", "success");
    if (sceneEl && exitDelayMs > 0) {
      sceneEl.classList.remove("is-sliding-next", "is-sliding-prev", "is-shuffling", "is-promoted");
      sceneEl.classList.add("is-exiting-got-it");
    }
  } else {
    setRatingFeedback("↻ Still Learning — moved to the end of the queue.", "revision");
    showToast("Still Learning — sent to back of queue", "info");
    if (sceneEl && exitDelayMs > 0) {
      sceneEl.classList.remove("is-sliding-next", "is-sliding-prev", "is-shuffling", "is-promoted");
      sceneEl.classList.add("is-exiting-still-learning");
    }
  }

  if (stackEl && hasUpcomingBehind && exitDelayMs > 0) {
    stackEl.classList.add("is-promoting");
  }

  await new Promise((resolve) => window.setTimeout(resolve, exitDelayMs));

  if (sceneEl) {
    sceneEl.classList.remove("is-exiting-got-it", "is-exiting-still-learning");
  }
  if (stackEl) {
    stackEl.classList.remove("is-promoting");
  }

  if (!deckState) {
    isQueueAnimating = false;
    await persistPromise;
    return;
  }

  if (rating === "known") {
    // Remove card permanently from the active queue
    studyQueue = studyQueue.filter((id) => String(id) !== cardKey);
    resetFlipInstant();
    isQueueAnimating = false;

    if (studyQueue.length === 0) {
      isRestartPass = false;
      openCompletionSummary();
    } else {
      if (currentIndex >= studyQueue.length) {
        currentIndex = 0;
      }
      renderFlashcards();
      animateCardStage("is-promoted");
    }
  } else {
    // Move Still Learning card to the end of the queue without creating duplicates
    const wasOnlyCard = studyQueue.length === 1;
    const wasLastInQueue = currentIndex === studyQueue.length - 1;
    studyQueue = [...studyQueue.filter((id) => String(id) !== cardKey), cardKey];
    resetFlipInstant();
    isQueueAnimating = false;

    if (wasOnlyCard) {
      openCompletionSummary();
    } else {
      if (wasLastInQueue) {
        currentIndex = 0;
      }
      renderFlashcards();
      animateCardStage("is-promoted");
    }
  }

  await persistPromise;
}

function shuffleDeck() {
  if (!deckState || studyQueue.length < 2 || isQueueAnimating) return;
  const shuffled = [...studyQueue];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  studyQueue = shuffled;
  isCompletionOpen = false;
  currentIndex = 0;
  visitedCardIds.add(String(studyQueue[0]));
  clearRatingFeedback();
  resetFlipInstant();
  renderFlashcards();
  animateCardStage("is-shuffling");
  showToast("Study queue shuffled", "info");
}

function initUploadEvents() {
  const dropzone = document.getElementById("upload-dropzone");
  const fileInput = document.getElementById("upload-file-input");
  const browseBtn = document.getElementById("upload-browse-btn");
  const clearBtn = document.getElementById("upload-clear-btn");
  const pasteInput = document.getElementById("upload-paste-input");
  const generateBtn = document.getElementById("generate-btn");

  browseBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    fileInput.click();
  });

  dropzone.addEventListener("click", () => {
    if (!isProcessing) fileInput.click();
  });

  dropzone.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && !isProcessing) {
      event.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener("change", () => {
    if (fileInput.files && fileInput.files[0]) {
      handleSelectedFile(fileInput.files[0]);
    }
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      if (!isProcessing) dropzone.classList.add("is-dragover");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.remove("is-dragover");
    });
  });

  dropzone.addEventListener("drop", (event) => {
    const files = event.dataTransfer && event.dataTransfer.files;
    if (files && files[0]) {
      handleSelectedFile(files[0]);
    }
  });

  pasteInput.addEventListener("input", () => {
    if (selectedFile && pasteInput.value.trim().length > 0) {
      selectedFile = null;
      fileInput.value = "";
    }
    setStatusBanner("upload-status", "", "");
    updateUploadUI();
  });

  clearBtn.addEventListener("click", clearSelectedFile);
  generateBtn.addEventListener("click", generateFlashcards);
}

function initFlashcardEvents() {
  document.getElementById("deck-search-input").addEventListener("input", renderDeckLibrary);
  document.getElementById("deck-sort-select").addEventListener("change", renderDeckLibrary);
  document.getElementById("export-csv-btn").addEventListener("click", exportDeckToCsv);

  const deleteDialog = document.getElementById("delete-deck-dialog");
  document.getElementById("delete-deck-cancel").addEventListener("click", () => {
    pendingDeleteDeck = null;
    if (deleteDialog.open) deleteDialog.close();
  });
  document.getElementById("delete-deck-confirm").addEventListener("click", confirmDeleteDeck);

  const flipCardEl = document.getElementById("fc-flip-card");
  flipCardEl.addEventListener("click", () => {
    const selection = window.getSelection ? window.getSelection().toString() : "";
    if (selection && selection.length > 0) return;
    toggleCardFlip();
  });

  flipCardEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      toggleCardFlip();
    }
  });

  document.getElementById("reveal-answer-btn").addEventListener("click", (event) => {
    event.stopPropagation();
    toggleCardFlip();
  });

  document.getElementById("prev-card-btn").addEventListener("click", () => {
    if (currentIndex > 0) {
      navigateToCard(currentIndex - 1, "is-sliding-prev");
    }
  });

  document.getElementById("next-card-btn").addEventListener("click", () => {
    if (!deckState || studyQueue.length === 0 || isQueueAnimating) return;
    if (currentIndex < studyQueue.length - 1) {
      navigateToCard(currentIndex + 1, "is-sliding-next");
    } else {
      openCompletionSummary();
    }
  });

  document.getElementById("shuffle-cards-btn").addEventListener("click", shuffleDeck);
  document.getElementById("mark-known-btn").addEventListener("click", () => setCardRating("known"));
  document.getElementById("mark-revision-btn").addEventListener("click", () => setCardRating("revision"));
  document.getElementById("restart-deck-btn").addEventListener("click", restartDeck);
  document.getElementById("fc-complete-restart-btn").addEventListener("click", restartDeck);
  document.getElementById("fc-complete-revision-btn").addEventListener("click", reviewStillLearningCards);
  document.getElementById("fc-review-learning-btn").addEventListener("click", reviewStillLearningCards);
  document.getElementById("fc-complete-back-btn").addEventListener("click", () => {
    if (studyQueue.length === 0) {
      initStudyQueue("auto");
    } else {
      isCompletionOpen = false;
    }
    resetFlipInstant();
    renderFlashcards();
  });
  document.getElementById("fc-view-summary-btn").addEventListener("click", openCompletionSummary);

  // Keyboard shortcuts while Flashcards view is active (ignored inside form inputs & open modals)
  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const flashcardsView = document.getElementById("view-flashcards");
    if (!flashcardsView || !flashcardsView.classList.contains("is-active")) return;
    if (!deckState || deckState.cards.length === 0) return;
    if (document.querySelector("dialog[open]")) return;

    const target = event.target;
    const tag = target && target.tagName ? target.tagName.toUpperCase() : "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (target && target.isContentEditable)) {
      return;
    }

    if (event.code === "Space") {
      // Allow native Space activation on focused buttons/links other than the card stage
      const interactiveEl = target && target.closest ? target.closest("button, a") : null;
      if (interactiveEl) return;
      event.preventDefault();
      toggleCardFlip();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (isQueueAnimating) return;
      if (isCompletionOpen) {
        if (studyQueue.length === 0) {
          initStudyQueue("auto");
        } else {
          isCompletionOpen = false;
        }
        renderFlashcards();
      } else if (currentIndex > 0) {
        navigateToCard(currentIndex - 1, "is-sliding-prev");
      }
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (isCompletionOpen || isQueueAnimating) return;
      if (currentIndex < studyQueue.length - 1) {
        navigateToCard(currentIndex + 1, "is-sliding-next");
      } else {
        openCompletionSummary();
      }
    } else if (event.key === "k" || event.key === "K") {
      setCardRating("known");
    } else if (event.key === "r" || event.key === "R") {
      setCardRating("revision");
    } else if (event.key === "s" || event.key === "S") {
      shuffleDeck();
    } else if (event.key === "Home") {
      event.preventDefault();
      restartDeck();
    }
  });
}

function initFlashcardsModule() {
  deckState = loadDeckFromStorage();
  if (deckState) {
    initStudyQueue("auto");
  }
  initUploadEvents();
  initFlashcardEvents();
  updateUploadUI();
  renderDeckLibrary();
  renderFlashcards();
  refreshIcons();

  window.addEventListener("recallix:auth-change", (event) => {
    if (event.detail && event.detail.uid) {
      syncDecksFromBackend();
      loadUploadSpaces();
    } else {
      savedDecksList = [];
      deckState = null;
      studyQueue = [];
      isRestartPass = false;
      isQueueAnimating = false;
      currentIndex = 0;
      isAnswerVisible = false;
      isCompletionOpen = false;
      visitedCardIds.clear();
      clearRatingFeedback();
      saveDeckToStorage();
      loadUploadSpaces();
      renderDeckLibrary();
      renderFlashcards();
    }
  });

  window.addEventListener("recallix:spaces-updated", () => {
    loadUploadSpaces();
  });

  window.addEventListener("recallix:open-deck", (event) => {
    if (event.detail && event.detail.deckId) {
      loadSavedDeckById(event.detail.deckId);
    }
  });

  window.addEventListener("recallix:request-delete-deck", (event) => {
    if (event.detail && event.detail.deck_id !== undefined) {
      openDeleteDeckDialog(event.detail);
    }
  });

  window.addEventListener("recallix:data-updated", (event) => {
    if (event.detail && event.detail.source === "deck-library") return;
    if (getAuthHeaders()["X-User-Id"]) {
      // Refresh library counts when decks/documents/ratings change elsewhere
      fetch("/api/decks", { headers: getAuthHeaders() })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.decks)) {
            savedDecksList = data.decks;
            if (deckState && !savedDecksList.some((d) => Number(d.deck_id) === Number(deckState.deckId))) {
              deckState = null;
              isCompletionOpen = false;
              visitedCardIds.clear();
              saveDeckToStorage();
              if (savedDecksList.length > 0) {
                loadSavedDeckById(savedDecksList[0].deck_id);
                return;
              }
              renderFlashcards();
            } else if (deckState && deckState.deckId !== null) {
              // Sync individual card ratings if updated from the Revision view
              fetch(`/api/decks/${encodeURIComponent(deckState.deckId)}`, { headers: getAuthHeaders() })
                .then((r) => (r.ok ? r.json() : null))
                .then((deckData) => {
                  if (deckData && deckState && Number(deckData.deck_id) === Number(deckState.deckId)) {
                    const fresh = hydrateDeckFromApi(deckData);
                    deckState.ratings = fresh.ratings;
                    if (!isRestartPass) {
                      const remaining = studyQueue.filter((id) => deckState.ratings[String(id)] !== "known");
                      studyQueue = remaining.length > 0 ? remaining : fresh.cards.map((c) => String(c.id));
                    }
                    saveDeckToStorage();
                    renderFlashcards();
                  }
                })
                .catch(() => {});
            }
            renderDeckLibrary();
          }
        })
        .catch(() => {});
    }
  });

  if (getAuthHeaders()["X-User-Id"]) {
    syncDecksFromBackend();
    loadUploadSpaces();
  }
}

document.addEventListener("DOMContentLoaded", initFlashcardsModule);
