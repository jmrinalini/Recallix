/* ==========================================================================
   Recallix Document Library Module
   ========================================================================== */

import { getAuthHeaders } from "./app.js";
import { showToast } from "./ui.js";

let documentsList = [];
let docSpacesList = [];
let isDocumentsLoading = false;
let pendingDeleteDoc = null;

function refreshDocumentsIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function formatFileSize(bytes) {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function getDocTypeLabel(filename) {
  const parts = String(filename || "").split(".");
  return parts.length > 1 ? parts.pop().toUpperCase() : "FILE";
}

function setDocumentsStatus(type, message, retryHandler = null) {
  const statusEl = document.getElementById("documents-status");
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

function renderSpaceFilterOptions() {
  const filterEl = document.getElementById("doc-space-filter");
  if (!filterEl) return;
  const currentVal = filterEl.value || "all";

  filterEl.replaceChildren();
  [
    { value: "all", label: "All Spaces" },
    { value: "unassigned", label: "Unassigned" }
  ].forEach((opt) => {
    const el = document.createElement("option");
    el.value = opt.value;
    el.textContent = opt.label;
    filterEl.appendChild(el);
  });

  docSpacesList.forEach((space) => {
    const el = document.createElement("option");
    el.value = String(space.id);
    el.textContent = space.name || "Study Space";
    filterEl.appendChild(el);
  });

  if (Array.from(filterEl.options).some((o) => o.value === currentVal)) {
    filterEl.value = currentVal;
  } else {
    filterEl.value = "all";
  }
}

function renderDocuments() {
  const listEl = document.getElementById("documents-list");
  const emptyEl = document.getElementById("documents-empty");
  const searchEl = document.getElementById("doc-search-input");
  const filterEl = document.getElementById("doc-space-filter");
  if (!listEl || !emptyEl) return;

  const query = (searchEl ? searchEl.value : "").trim().toLowerCase();
  const spaceFilter = filterEl ? filterEl.value : "all";

  const filtered = documentsList.filter((doc) => {
    const matchesSearch = String(doc.filename || "").toLowerCase().includes(query);
    if (!matchesSearch) return false;
    if (spaceFilter === "unassigned") return doc.space_id === null || doc.space_id === undefined;
    if (spaceFilter !== "all") return String(doc.space_id) === spaceFilter;
    return true;
  });

  listEl.replaceChildren();

  if (documentsList.length === 0) {
    emptyEl.hidden = isDocumentsLoading;
    return;
  }

  emptyEl.hidden = true;
  if (filtered.length === 0) {
    const emptyLi = document.createElement("li");
    emptyLi.className = "panel-empty";
    emptyLi.textContent = "No documents match this filter.";
    listEl.appendChild(emptyLi);
    return;
  }

  filtered.forEach((doc) => {
    const li = document.createElement("li");
    li.className = "item-row doc-row";

    const main = document.createElement("div");
    main.className = "item-row__main";

    const iconWrap = document.createElement("span");
    iconWrap.className = "item-row__icon";
    const iconEl = document.createElement("i");
    iconEl.setAttribute("data-lucide", "file-text");
    iconWrap.appendChild(iconEl);

    const textWrap = document.createElement("div");
    textWrap.className = "item-row__text";

    const titleEl = document.createElement("div");
    titleEl.className = "item-row__title";
    titleEl.textContent = doc.filename || "Document";

    const subEl = document.createElement("div");
    subEl.className = "item-row__sub";
    const typeLabel = getDocTypeLabel(doc.filename);
    const pages = Number(doc.page_count || 0);
    const pageText = pages > 0 ? `${pages} page${pages === 1 ? "" : "s"} · ` : "";
    const cardCount = Number(doc.card_count || 0);
    subEl.textContent = `${typeLabel} · ${pageText}${formatFileSize(doc.file_size_bytes)} · ${cardCount} cards`;

    textWrap.appendChild(titleEl);
    textWrap.appendChild(subEl);
    main.appendChild(iconWrap);
    main.appendChild(textWrap);

    const actions = document.createElement("div");
    actions.className = "doc-row__actions";

    const spaceSelect = document.createElement("select");
    spaceSelect.className = "form-input doc-row__space-select";
    spaceSelect.setAttribute("aria-label", `Assign Study Space for ${doc.filename || "document"}`);

    const unassignedOpt = document.createElement("option");
    unassignedOpt.value = "";
    unassignedOpt.textContent = "Unassigned";
    spaceSelect.appendChild(unassignedOpt);

    docSpacesList.forEach((space) => {
      const opt = document.createElement("option");
      opt.value = String(space.id);
      opt.textContent = space.name || "Study Space";
      if (doc.space_id !== null && Number(doc.space_id) === Number(space.id)) {
        opt.selected = true;
      }
      spaceSelect.appendChild(opt);
    });

    spaceSelect.addEventListener("change", () => {
      const nextSpaceId = spaceSelect.value ? Number(spaceSelect.value) : null;
      moveDocumentToSpace(doc.id, nextSpaceId, spaceSelect);
    });

    actions.appendChild(spaceSelect);

    if (doc.deck_id) {
      const openDeckBtn = document.createElement("button");
      openDeckBtn.type = "button";
      openDeckBtn.className = "btn-secondary btn-sm";
      openDeckBtn.textContent = "Open Deck";
      openDeckBtn.addEventListener("click", () => {
        window.dispatchEvent(
          new CustomEvent("recallix:open-deck", { detail: { deckId: doc.deck_id } })
        );
        window.location.hash = "#flashcards";
      });
      actions.appendChild(openDeckBtn);
    }

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn-secondary btn-sm btn-danger-outline";
    deleteBtn.textContent = "Delete";
    deleteBtn.setAttribute("aria-label", `Delete ${doc.filename || "document"}`);
    deleteBtn.addEventListener("click", () => openDeleteDocumentDialog(doc));
    actions.appendChild(deleteBtn);

    li.appendChild(main);
    li.appendChild(actions);
    listEl.appendChild(li);
  });

  refreshDocumentsIcons();
}

async function moveDocumentToSpace(docId, spaceId, selectEl) {
  const headers = getAuthHeaders();
  selectEl.disabled = true;

  try {
    const response = await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...headers
      },
      body: JSON.stringify({ space_id: spaceId })
    });

    if (!response.ok) {
      throw new Error(`Failed to update document space (HTTP ${response.status}).`);
    }

    const updated = await response.json();
    documentsList = documentsList.map((d) => (d.id === docId ? updated : d));
    renderDocuments();
    showToast("Document space updated", "success");
    window.dispatchEvent(new CustomEvent("recallix:data-updated"));
  } catch (error) {
    const errMsg = error.message || "Unable to move document.";
    setDocumentsStatus("error", errMsg);
    showToast(errMsg, "error");
    await loadDocuments();
  } finally {
    selectEl.disabled = false;
  }
}

function openDeleteDocumentDialog(doc) {
  const dialogEl = document.getElementById("delete-doc-dialog");
  const msgEl = document.getElementById("delete-doc-message");
  const confirmBtn = document.getElementById("delete-doc-confirm");
  if (!dialogEl || !msgEl || !confirmBtn) return;

  pendingDeleteDoc = doc;
  msgEl.textContent = `Delete "${doc.filename}" and its generated flashcard deck? Quiz history will be preserved.`;
  confirmBtn.disabled = false;
  confirmBtn.textContent = "Delete";
  if (typeof dialogEl.showModal === "function") {
    dialogEl.showModal();
  }
}

async function confirmDeleteDocument() {
  if (!pendingDeleteDoc) return;
  const dialogEl = document.getElementById("delete-doc-dialog");
  const confirmBtn = document.getElementById("delete-doc-confirm");
  const docId = pendingDeleteDoc.id;

  confirmBtn.disabled = true;
  confirmBtn.textContent = "Deleting...";

  try {
    const response = await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
      method: "DELETE",
      headers: getAuthHeaders()
    });
    if (!response.ok) {
      throw new Error(`Failed to delete document (HTTP ${response.status}).`);
    }

    documentsList = documentsList.filter((d) => d.id !== docId);
    renderDocuments();
    if (dialogEl && dialogEl.open) dialogEl.close();
    pendingDeleteDoc = null;
    showToast("Document deleted", "success");
    window.dispatchEvent(new CustomEvent("recallix:data-updated"));
  } catch (error) {
    const errMsg = error.message || "Unable to delete document.";
    setDocumentsStatus("error", errMsg);
    showToast(errMsg, "error");
    confirmBtn.disabled = false;
    confirmBtn.textContent = "Delete";
  }
}

async function loadDocuments() {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"] || isDocumentsLoading) return;

  isDocumentsLoading = true;
  setDocumentsStatus("loading", "Loading document library...");

  try {
    const [docsRes, spacesRes] = await Promise.all([
      fetch("/api/documents", { headers }),
      fetch("/api/spaces", { headers })
    ]);
    if (!docsRes.ok) {
      throw new Error(`Failed to load documents (HTTP ${docsRes.status}).`);
    }
    const docsData = await docsRes.json();
    documentsList = Array.isArray(docsData.documents) ? docsData.documents : [];

    if (spacesRes.ok) {
      const spacesData = await spacesRes.json();
      docSpacesList = Array.isArray(spacesData.spaces) ? spacesData.spaces : [];
      renderSpaceFilterOptions();
    }

    setDocumentsStatus("", "");
    renderDocuments();
  } catch (error) {
    const errMsg = error.message || "Unable to load documents.";
    setDocumentsStatus("error", errMsg, loadDocuments);
  } finally {
    isDocumentsLoading = false;
  }
}

function isDocumentsRouteActive() {
  return window.location.hash.replace(/^#/, "").toLowerCase() === "documents";
}

function initDocumentsModule() {
  document.getElementById("doc-search-input").addEventListener("input", renderDocuments);
  document.getElementById("doc-space-filter").addEventListener("change", renderDocuments);

  const deleteDialog = document.getElementById("delete-doc-dialog");
  document.getElementById("delete-doc-cancel").addEventListener("click", () => {
    pendingDeleteDoc = null;
    if (deleteDialog.open) deleteDialog.close();
  });
  document.getElementById("delete-doc-confirm").addEventListener("click", confirmDeleteDocument);

  window.addEventListener("recallix:filter-documents-space", (event) => {
    const filterEl = document.getElementById("doc-space-filter");
    if (filterEl && event.detail && event.detail.spaceId) {
      const targetVal = String(event.detail.spaceId);
      if (!Array.from(filterEl.options).some((o) => o.value === targetVal)) {
        const opt = document.createElement("option");
        opt.value = targetVal;
        opt.textContent = "Selected Space";
        filterEl.appendChild(opt);
      }
      filterEl.value = targetVal;
      renderDocuments();
    }
  });

  window.addEventListener("hashchange", () => {
    if (isDocumentsRouteActive()) loadDocuments();
  });

  window.addEventListener("recallix:auth-change", (event) => {
    if (event.detail && event.detail.uid) {
      if (isDocumentsRouteActive()) loadDocuments();
    } else {
      documentsList = [];
      docSpacesList = [];
      setDocumentsStatus("", "");
      renderSpaceFilterOptions();
      renderDocuments();
    }
  });

  window.addEventListener("recallix:spaces-updated", () => {
    if (getAuthHeaders()["X-User-Id"] && isDocumentsRouteActive()) {
      loadDocuments();
    }
  });

  window.addEventListener("recallix:data-updated", () => {
    if (getAuthHeaders()["X-User-Id"] && isDocumentsRouteActive()) {
      loadDocuments();
    }
  });

  if (getAuthHeaders()["X-User-Id"] && isDocumentsRouteActive()) {
    loadDocuments();
  }
}

document.addEventListener("DOMContentLoaded", initDocumentsModule);
