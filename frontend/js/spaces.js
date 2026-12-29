/* ==========================================================================
   Recallix Study Spaces Module
   ========================================================================== */

import { getAuthHeaders } from "./app.js";
import { showToast } from "./ui.js";

let spacesList = [];
let isSpacesLoading = false;
let editingSpaceId = null;
let pendingDeleteSpace = null;

function refreshSpacesIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function setSpacesStatus(type, message, retryHandler = null) {
  const statusEl = document.getElementById("spaces-status");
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

function renderSpaces() {
  const emptyEl = document.getElementById("spaces-empty");
  const gridEl = document.getElementById("spaces-grid");
  if (!emptyEl || !gridEl) return;

  gridEl.replaceChildren();
  if (spacesList.length === 0) {
    emptyEl.hidden = isSpacesLoading;
    return;
  }

  emptyEl.hidden = true;
  spacesList.forEach((space) => {
    const cardEl = document.createElement("article");
    cardEl.className = "card space-card";

    if (editingSpaceId === space.id) {
      const renameForm = document.createElement("form");
      renameForm.className = "space-rename-form";

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.maxLength = 80;
      nameInput.required = true;
      nameInput.className = "form-input";
      nameInput.value = space.name || "";
      nameInput.setAttribute("aria-label", "Space name");

      const descInput = document.createElement("input");
      descInput.type = "text";
      descInput.maxLength = 240;
      descInput.className = "form-input";
      descInput.placeholder = "Description (optional)";
      descInput.value = space.description || "";
      descInput.setAttribute("aria-label", "Space description");

      const saveBtn = document.createElement("button");
      saveBtn.type = "submit";
      saveBtn.className = "btn-primary btn-sm";
      saveBtn.textContent = "Save";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn-secondary btn-sm";
      cancelBtn.textContent = "Cancel";
      cancelBtn.addEventListener("click", () => {
        editingSpaceId = null;
        renderSpaces();
      });

      renameForm.addEventListener("submit", (event) => {
        event.preventDefault();
        saveRenamedSpace(space.id, nameInput.value, descInput.value, saveBtn);
      });

      renameForm.appendChild(nameInput);
      renameForm.appendChild(descInput);
      renameForm.appendChild(saveBtn);
      renameForm.appendChild(cancelBtn);
      cardEl.appendChild(renameForm);
      gridEl.appendChild(cardEl);
      return;
    }

    const topEl = document.createElement("div");
    topEl.className = "space-card__top";

    const titleEl = document.createElement("h2");
    titleEl.className = "space-card__title";
    titleEl.textContent = space.name || "Study Space";

    topEl.appendChild(titleEl);
    cardEl.appendChild(topEl);

    if (space.description) {
      const descEl = document.createElement("p");
      descEl.className = "space-card__desc";
      descEl.textContent = space.description;
      cardEl.appendChild(descEl);
    }

    const statsEl = document.createElement("div");
    statsEl.className = "space-card__stats";

    const docBadge = document.createElement("span");
    docBadge.className = "badge";
    const docCount = Number(space.document_count || 0);
    docBadge.textContent = `${docCount} document${docCount === 1 ? "" : "s"}`;

    const deckBadge = document.createElement("span");
    deckBadge.className = "badge badge--neutral";
    const deckCount = Number(space.deck_count || 0);
    deckBadge.textContent = `${deckCount} deck${deckCount === 1 ? "" : "s"}`;

    statsEl.appendChild(docBadge);
    statsEl.appendChild(deckBadge);
    cardEl.appendChild(statsEl);

    const actionsEl = document.createElement("div");
    actionsEl.className = "space-card__actions";

    const viewDocsBtn = document.createElement("button");
    viewDocsBtn.type = "button";
    viewDocsBtn.className = "btn-secondary btn-sm";
    viewDocsBtn.textContent = "View Documents";
    viewDocsBtn.addEventListener("click", () => {
      window.dispatchEvent(
        new CustomEvent("recallix:filter-documents-space", {
          detail: { spaceId: String(space.id) }
        })
      );
      window.location.hash = "#documents";
    });

    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "btn-secondary btn-sm";
    renameBtn.textContent = "Rename";
    renameBtn.addEventListener("click", () => {
      editingSpaceId = space.id;
      renderSpaces();
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn-secondary btn-sm btn-danger-outline";
    deleteBtn.textContent = "Delete";
    deleteBtn.setAttribute("aria-label", `Delete ${space.name || "space"}`);
    deleteBtn.addEventListener("click", () => openDeleteSpaceDialog(space));

    actionsEl.appendChild(viewDocsBtn);
    actionsEl.appendChild(renameBtn);
    actionsEl.appendChild(deleteBtn);
    cardEl.appendChild(actionsEl);
    gridEl.appendChild(cardEl);
  });

  refreshSpacesIcons();
}

async function loadSpaces() {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"] || isSpacesLoading) return;

  isSpacesLoading = true;
  setSpacesStatus("loading", "Loading study spaces...");

  try {
    const response = await fetch("/api/spaces", { headers });
    if (!response.ok) {
      const hint =
        response.status === 404 || response.status === 405
          ? "Study Spaces API is not loaded yet. Please restart the FastAPI server."
          : `Failed to load study spaces (HTTP ${response.status}).`;
      throw new Error(hint);
    }
    const data = await response.json();
    spacesList = Array.isArray(data.spaces) ? data.spaces : [];
    setSpacesStatus("", "");
    renderSpaces();
  } catch (error) {
    const errMsg = error.message || "Unable to load study spaces.";
    setSpacesStatus("error", errMsg, loadSpaces);
  } finally {
    isSpacesLoading = false;
  }
}

async function createSpace(event) {
  event.preventDefault();
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"]) return;

  const nameInput = document.getElementById("space-name-input");
  const descInput = document.getElementById("space-desc-input");
  const submitBtn = document.getElementById("space-create-btn");
  const name = nameInput.value.trim();
  const description = descInput.value.trim();

  if (!name) {
    showToast("Please enter a Study Space name.", "error");
    return;
  }

  submitBtn.disabled = true;
  setSpacesStatus("", "");

  try {
    const response = await fetch("/api/spaces", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers
      },
      body: JSON.stringify({ name, description })
    });

    if (!response.ok) {
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (response.status === 405) {
        throw new Error(
          "Study Spaces API is not loaded in the running server (HTTP 405). Restart FastAPI (uvicorn app.main:app --reload)."
        );
      }
      throw new Error(
        data && typeof data.detail === "string"
          ? data.detail
          : `Failed to create study space (HTTP ${response.status}).`
      );
    }

    const created = await response.json();
    spacesList = [created, ...spacesList];
    nameInput.value = "";
    descInput.value = "";
    renderSpaces();
    showToast("Study space created", "success");
    window.dispatchEvent(new CustomEvent("recallix:spaces-updated"));
  } catch (error) {
    const errMsg = error.message || "Unable to create study space.";
    setSpacesStatus("error", errMsg);
    showToast(errMsg, "error");
  } finally {
    submitBtn.disabled = false;
  }
}

async function saveRenamedSpace(spaceId, rawName, rawDesc, saveBtn) {
  const headers = getAuthHeaders();
  const name = rawName.trim();
  if (!name) {
    showToast("Space name cannot be empty.", "error");
    return;
  }

  saveBtn.disabled = true;
  saveBtn.textContent = "Saving...";

  try {
    const response = await fetch(`/api/spaces/${encodeURIComponent(spaceId)}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...headers
      },
      body: JSON.stringify({ name, description: rawDesc.trim() })
    });

    if (!response.ok) {
      throw new Error(`Failed to update study space (HTTP ${response.status}).`);
    }

    const updated = await response.json();
    spacesList = spacesList.map((s) => (s.id === spaceId ? updated : s));
    editingSpaceId = null;
    renderSpaces();
    showToast("Study space updated", "success");
    window.dispatchEvent(new CustomEvent("recallix:spaces-updated"));
  } catch (error) {
    const errMsg = error.message || "Unable to update study space.";
    setSpacesStatus("error", errMsg);
    showToast(errMsg, "error");
    saveBtn.disabled = false;
    saveBtn.textContent = "Save";
  }
}

function openDeleteSpaceDialog(space) {
  const dialogEl = document.getElementById("delete-space-dialog");
  const messageEl = document.getElementById("delete-space-message");
  const confirmBtn = document.getElementById("delete-space-confirm");
  if (!dialogEl || !messageEl || !confirmBtn) return;

  pendingDeleteSpace = space;
  messageEl.textContent = `Delete "${space.name}"? Documents and decks inside will remain intact as Unassigned.`;
  confirmBtn.disabled = false;
  confirmBtn.textContent = "Delete";
  if (typeof dialogEl.showModal === "function") {
    dialogEl.showModal();
  }
}

async function confirmDeleteSpace() {
  if (!pendingDeleteSpace) return;
  const dialogEl = document.getElementById("delete-space-dialog");
  const confirmBtn = document.getElementById("delete-space-confirm");
  const spaceId = pendingDeleteSpace.id;

  confirmBtn.disabled = true;
  confirmBtn.textContent = "Deleting...";

  try {
    const response = await fetch(`/api/spaces/${encodeURIComponent(spaceId)}`, {
      method: "DELETE",
      headers: getAuthHeaders()
    });
    if (!response.ok) {
      throw new Error(`Failed to delete study space (HTTP ${response.status}).`);
    }

    spacesList = spacesList.filter((s) => s.id !== spaceId);
    if (editingSpaceId === spaceId) editingSpaceId = null;
    renderSpaces();
    if (dialogEl && dialogEl.open) dialogEl.close();
    pendingDeleteSpace = null;
    showToast("Study space deleted", "success");
    window.dispatchEvent(new CustomEvent("recallix:spaces-updated"));
    window.dispatchEvent(new CustomEvent("recallix:data-updated"));
  } catch (error) {
    const errMsg = error.message || "Unable to delete study space.";
    setSpacesStatus("error", errMsg);
    showToast(errMsg, "error");
    confirmBtn.disabled = false;
    confirmBtn.textContent = "Delete";
  }
}

function isSpacesRouteActive() {
  return window.location.hash.replace(/^#/, "").toLowerCase() === "spaces";
}

function initSpacesModule() {
  document.getElementById("space-create-form").addEventListener("submit", createSpace);

  const deleteDialog = document.getElementById("delete-space-dialog");
  document.getElementById("delete-space-cancel").addEventListener("click", () => {
    pendingDeleteSpace = null;
    if (deleteDialog.open) deleteDialog.close();
  });
  document.getElementById("delete-space-confirm").addEventListener("click", confirmDeleteSpace);

  window.addEventListener("hashchange", () => {
    if (isSpacesRouteActive()) loadSpaces();
  });

  window.addEventListener("recallix:auth-change", (event) => {
    if (event.detail && event.detail.uid) {
      if (isSpacesRouteActive()) loadSpaces();
    } else {
      spacesList = [];
      editingSpaceId = null;
      setSpacesStatus("", "");
      renderSpaces();
    }
  });

  window.addEventListener("recallix:data-updated", () => {
    if (getAuthHeaders()["X-User-Id"] && isSpacesRouteActive()) {
      loadSpaces();
    }
  });

  if (getAuthHeaders()["X-User-Id"] && isSpacesRouteActive()) {
    loadSpaces();
  }
}

document.addEventListener("DOMContentLoaded", initSpacesModule);
