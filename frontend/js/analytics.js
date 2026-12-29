/* ==========================================================================
   Recallix Interactive Analytics View Module
   ========================================================================== */

import { getAuthHeaders } from "./app.js";
import { showToast } from "./ui.js";

const SVG_NS = "http://www.w3.org/2000/svg";
let isAnalyticsLoading = false;
let latestAnalyticsData = null;
let topicFilterMode = "all"; // "all" | "mastered" | "weak" | "unrated"
let topicSearchQuery = "";
let activityViewMode = "both"; // "both" | "heatmap" | "week"
let selectedTrendIdx = null;
let selectedActivityDate = "";

function refreshAnalyticsIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

// Show loading or error status using textContent only
function setAnalyticsStatus(type, message, allowRetry = false) {
  const statusEl = document.getElementById("analytics-status");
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
    retryBtn.className = "btn-secondary";
    retryBtn.textContent = "Retry";
    retryBtn.addEventListener("click", loadAnalytics);
    statusEl.appendChild(retryBtn);
  }

  statusEl.hidden = false;
}

function createStatCard(label, value, meta, iconName) {
  const cardEl = document.createElement("article");
  cardEl.className = "card stat-card";

  const topEl = document.createElement("div");
  topEl.className = "stat-card__top";

  const labelEl = document.createElement("span");
  labelEl.className = "stat-card__label";
  labelEl.textContent = label;

  const iconWrap = document.createElement("span");
  iconWrap.className = "stat-card__icon";
  const iconEl = document.createElement("i");
  iconEl.setAttribute("data-lucide", iconName);
  iconWrap.appendChild(iconEl);

  topEl.appendChild(labelEl);
  topEl.appendChild(iconWrap);

  const valueEl = document.createElement("div");
  valueEl.className = "stat-card__value";
  valueEl.textContent = String(value);

  const metaEl = document.createElement("div");
  metaEl.className = "stat-card__meta";
  metaEl.textContent = meta;

  cardEl.appendChild(topEl);
  cardEl.appendChild(valueEl);
  cardEl.appendChild(metaEl);
  return cardEl;
}

function createPanelEmpty(message, actionHref = "", actionLabel = "") {
  const emptyEl = document.createElement("div");
  emptyEl.className = "panel-empty";

  const textEl = document.createElement("p");
  textEl.textContent = message;
  emptyEl.appendChild(textEl);

  if (actionHref && actionLabel) {
    const linkEl = document.createElement("a");
    linkEl.href = actionHref;
    linkEl.className = "panel-link";
    linkEl.textContent = actionLabel;
    emptyEl.appendChild(linkEl);
  }

  return emptyEl;
}

function openRevisionForTopic(topicName) {
  window.dispatchEvent(
    new CustomEvent("recallix:revise-topic", {
      detail: { topic: topicName || "" }
    })
  );
  window.location.hash = "#revision";
}

function buildTopicMap(topics) {
  const map = new Map();
  if (!Array.isArray(topics)) return map;
  topics.forEach((item) => {
    if (item && item.topic) {
      map.set(item.topic, item);
    }
  });
  return map;
}

// Render interactive SVG Donut Ring for Card Mastery Breakdown (Known / Need Revision / Unrated)
function renderCardBreakdownDonut(cards) {
  const donutWrap = document.getElementById("analytics-donut-wrap");
  const legendWrap = document.getElementById("analytics-donut-legend");
  const totalBadge = document.getElementById("analytics-breakdown-total");
  if (!donutWrap || !legendWrap) return;

  donutWrap.replaceChildren();
  legendWrap.replaceChildren();

  const known = Number(cards?.known || 0);
  const revision = Number(cards?.revision || 0);
  const unrated = Number(cards?.unrated || 0);
  const total = Math.max(0, Number(cards?.total || (known + revision + unrated)));

  if (totalBadge) {
    totalBadge.textContent = `${total} card${total === 1 ? "" : "s"}`;
  }

  if (total === 0) {
    donutWrap.appendChild(createPanelEmpty("No flashcards yet.", "#upload", "Upload Document"));
    return;
  }

  const segments = [
    {
      key: "known",
      label: "Known",
      count: known,
      pct: Math.round((known / total) * 100),
      color: "var(--success)",
      swatchCls: "an-legend-swatch--known",
      onClick: () => {
        topicFilterMode = "mastered";
        renderTopicExplorer();
      }
    },
    {
      key: "revision",
      label: "Need Revision",
      count: revision,
      pct: Math.round((revision / total) * 100),
      color: "var(--amber-accent)",
      swatchCls: "an-legend-swatch--revision",
      onClick: () => openRevisionForTopic("")
    },
    {
      key: "unrated",
      label: "Unrated",
      count: unrated,
      pct: Math.round((unrated / total) * 100),
      color: "var(--border-hover)",
      swatchCls: "an-legend-swatch--unrated",
      onClick: () => {
        topicFilterMode = "unrated";
        renderTopicExplorer();
      }
    }
  ];

  const size = 160;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("class", "an-donut-svg");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Card mastery breakdown: ${known} known, ${revision} need revision, ${unrated} unrated`);

  const bgRing = document.createElementNS(SVG_NS, "circle");
  bgRing.setAttribute("cx", String(cx));
  bgRing.setAttribute("cy", String(cy));
  bgRing.setAttribute("r", String(radius));
  bgRing.setAttribute("fill", "none");
  bgRing.setAttribute("stroke", "var(--bg-subtle)");
  bgRing.setAttribute("stroke-width", "16");
  svg.appendChild(bgRing);

  // Center readout overlay
  const centerEl = document.createElement("div");
  centerEl.className = "an-donut-center";
  const centerVal = document.createElement("div");
  centerVal.className = "an-donut-center__value";
  const centerLbl = document.createElement("div");
  centerLbl.className = "an-donut-center__label";
  centerEl.appendChild(centerVal);
  centerEl.appendChild(centerLbl);

  const defaultCenterVal = `${Math.round((known / total) * 100)}%`;
  const defaultCenterLbl = "Known";
  centerVal.textContent = defaultCenterVal;
  centerLbl.textContent = defaultCenterLbl;

  const segEls = new Map();
  const legEls = new Map();

  function highlightSegment(activeKey) {
    if (!activeKey) {
      centerVal.textContent = defaultCenterVal;
      centerLbl.textContent = defaultCenterLbl;
    } else {
      const seg = segments.find((s) => s.key === activeKey);
      if (seg) {
        centerVal.textContent = `${seg.pct}%`;
        centerLbl.textContent = seg.label;
      }
    }
    segEls.forEach((el, k) => {
      el.classList.toggle("is-active", k === activeKey);
      el.classList.toggle("is-dimmed", Boolean(activeKey) && k !== activeKey);
    });
    legEls.forEach((el, k) => {
      el.classList.toggle("is-active", k === activeKey);
    });
  }

  let cumulativeLength = 0;
  segments.forEach((seg) => {
    if (seg.count > 0) {
      const segLen = (seg.count / total) * circumference;
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", String(cx));
      circle.setAttribute("cy", String(cy));
      circle.setAttribute("r", String(radius));
      circle.setAttribute("fill", "none");
      circle.setAttribute("stroke", seg.color);
      circle.setAttribute("stroke-width", "16");
      circle.setAttribute("stroke-dasharray", `${segLen.toFixed(2)} ${circumference.toFixed(2)}`);
      circle.setAttribute("stroke-dashoffset", String((-cumulativeLength).toFixed(2)));
      circle.setAttribute("transform", `rotate(-90 ${cx} ${cy})`);
      circle.setAttribute("class", "an-donut-segment");
      circle.setAttribute("tabindex", "0");
      circle.setAttribute("aria-label", `${seg.label}: ${seg.count} cards (${seg.pct}%)`);

      circle.addEventListener("mouseenter", () => highlightSegment(seg.key));
      circle.addEventListener("mouseleave", () => highlightSegment(null));
      circle.addEventListener("focus", () => highlightSegment(seg.key));
      circle.addEventListener("blur", () => highlightSegment(null));
      circle.addEventListener("click", seg.onClick);

      svg.appendChild(circle);
      segEls.set(seg.key, circle);
      cumulativeLength += segLen;
    }

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "an-legend-btn";

    const left = document.createElement("span");
    left.className = "an-legend-btn__left";
    const swatch = document.createElement("span");
    swatch.className = `an-legend-swatch ${seg.swatchCls}`;
    const nameSpan = document.createElement("span");
    nameSpan.textContent = seg.label;
    left.appendChild(swatch);
    left.appendChild(nameSpan);

    const valSpan = document.createElement("span");
    valSpan.className = "an-legend-btn__val";
    valSpan.textContent = `${seg.count} (${seg.pct}%)`;

    btn.appendChild(left);
    btn.appendChild(valSpan);
    btn.addEventListener("mouseenter", () => highlightSegment(seg.key));
    btn.addEventListener("mouseleave", () => highlightSegment(null));
    btn.addEventListener("click", seg.onClick);

    legendWrap.appendChild(btn);
    legEls.set(seg.key, btn);
  });

  donutWrap.appendChild(svg);
  donutWrap.appendChild(centerEl);
}

// Render Learning Insights derived strictly from real analytics data
function renderLearningInsights(data, topicMap) {
  const container = document.getElementById("analytics-insights");
  if (!container) return;
  container.replaceChildren();

  const topics = Array.isArray(data.topics) ? data.topics : [];
  const ratedTopics = topics.filter(
    (t) => t.mastery !== null && t.mastery !== undefined
  );
  const weakNames = Array.isArray(data.weak_topics) ? data.weak_topics : [];
  const quiz = data.quiz || { attempts: 0, average: 0, best: 0, recent: [] };
  const recentScores = Array.isArray(quiz.recent) ? quiz.recent : [];

  let strongestTitle = "Not enough data";
  let strongestNote = "Rate flashcards as Known or Need Revision to reveal your strongest topic.";
  if (ratedTopics.length > 0) {
    const sortedBest = [...ratedTopics].sort(
      (a, b) =>
        Number(b.mastery) - Number(a.mastery) ||
        Number(b.known || 0) - Number(a.known || 0)
    );
    const best = sortedBest[0];
    strongestTitle = best.topic;
    strongestNote = `${Math.round(Number(best.mastery))}% mastery · ${Number(best.known || 0)} of ${Number(best.total || 0)} cards known`;
  }

  let weakestTitle = "None flagged";
  let weakestNote = ratedTopics.length > 0
    ? "No topics currently need extra revision."
    : "Rate flashcards while studying to identify topics needing review.";
  if (weakNames.length > 0) {
    const weakObjs = weakNames
      .map((name) => topicMap.get(name))
      .filter(Boolean)
      .sort(
        (a, b) =>
          Number(b.revision || 0) - Number(a.revision || 0) ||
          Number(a.mastery ?? 100) - Number(b.mastery ?? 100)
      );
    const target = weakObjs[0] || { topic: weakNames[0], revision: 0, mastery: null };
    weakestTitle = target.topic;
    const masteryPart =
      target.mastery !== null && target.mastery !== undefined
        ? `${Math.round(Number(target.mastery))}% mastery`
        : "unrated";
    weakestNote = `${Number(target.revision || 0)} card${Number(target.revision || 0) === 1 ? "" : "s"} to revise · ${masteryPart}`;
  } else if (ratedTopics.length > 1) {
    const lowest = [...ratedTopics].sort(
      (a, b) => Number(a.mastery) - Number(b.mastery)
    )[0];
    if (Number(lowest.mastery) < 100) {
      weakestTitle = lowest.topic;
      weakestNote = `${Math.round(Number(lowest.mastery))}% mastery · ${Number(lowest.known || 0)}/${Number(lowest.total || 0)} known`;
    }
  }

  let trendTitle = "No quizzes yet";
  let trendNote = "Complete a quiz to track your score trajectory.";
  if (recentScores.length === 1) {
    const onlyScore = Math.round(Number(recentScores[0] || 0));
    trendTitle = `${onlyScore}% latest score`;
    trendNote = "Take another quiz to compare your performance trend.";
  } else if (recentScores.length >= 2) {
    const prev = Math.round(Number(recentScores[recentScores.length - 2] || 0));
    const latest = Math.round(Number(recentScores[recentScores.length - 1] || 0));
    const diff = latest - prev;
    if (diff > 0) {
      trendTitle = `Up +${diff}% (${latest}%)`;
      trendNote = `Improved from ${prev}% to ${latest}% across recent attempts.`;
    } else if (diff < 0) {
      trendTitle = `Down ${diff}% (${latest}%)`;
      trendNote = `Dropped from ${prev}% to ${latest}% · review missed answers.`;
    } else {
      trendTitle = `Steady at ${latest}%`;
      trendNote = `Consistent ${latest}% across your last ${recentScores.length} quizzes (best ${Math.round(Number(quiz.best || 0))}%).`;
    }
  }

  const totalRevisionCards = Number(data.cards?.revision || 0);
  const unratedCards = Number(data.cards?.unrated || 0);
  let priorityTitle = "All caught up";
  let priorityNote = "Your rated cards are mastered. Upload new material or take a quiz.";
  let priorityAction = null;

  if (totalRevisionCards > 0) {
    const topWeak = weakNames[0] || "";
    priorityTitle = topWeak ? `Revise "${topWeak}"` : `${totalRevisionCards} cards to revise`;
    priorityNote = `${totalRevisionCards} card${totalRevisionCards === 1 ? "" : "s"} marked for revision across your decks.`;
    priorityAction = {
      label: "Open Revision →",
      onClick: () => openRevisionForTopic(topWeak)
    };
  } else if (unratedCards > 0) {
    priorityTitle = `Rate ${unratedCards} unrated card${unratedCards === 1 ? "" : "s"}`;
    priorityNote = "Study unrated flashcards to unlock full topic mastery insights.";
    priorityAction = {
      label: "Study Flashcards →",
      href: "#flashcards"
    };
  }

  const insightItems = [
    {
      cls: "an-insight--strong",
      label: "Strongest Topic",
      value: strongestTitle,
      note: strongestNote
    },
    {
      cls: "an-insight--weak",
      label: "Weakest Topic",
      value: weakestTitle,
      note: weakestNote
    },
    {
      cls: "an-insight--trend",
      label: "Quiz Trend",
      value: trendTitle,
      note: trendNote
    },
    {
      cls: "an-insight--action",
      label: "Revision Priority",
      value: priorityTitle,
      note: priorityNote,
      action: priorityAction
    }
  ];

  insightItems.forEach((item) => {
    const card = document.createElement("article");
    card.className = `an-insight ${item.cls}`;

    const labelEl = document.createElement("span");
    labelEl.className = "an-insight__label";
    labelEl.textContent = item.label;

    const valEl = document.createElement("div");
    valEl.className = "an-insight__value";
    valEl.textContent = item.value;

    const noteEl = document.createElement("p");
    noteEl.className = "an-insight__note";
    noteEl.textContent = item.note;

    card.appendChild(labelEl);
    card.appendChild(valEl);
    card.appendChild(noteEl);

    if (item.action) {
      if (item.action.href) {
        const linkEl = document.createElement("a");
        linkEl.href = item.action.href;
        linkEl.className = "an-insight__link";
        linkEl.textContent = item.action.label;
        card.appendChild(linkEl);
      } else if (item.action.onClick) {
        const btnEl = document.createElement("button");
        btnEl.type = "button";
        btnEl.className = "an-insight__link";
        btnEl.textContent = item.action.label;
        btnEl.addEventListener("click", item.action.onClick);
        card.appendChild(btnEl);
      }
    }

    container.appendChild(card);
  });
}

// Render interactive Topic Mastery Explorer with status filter pills & search
function renderTopicExplorer() {
  const container = document.getElementById("analytics-topics");
  const captionEl = document.getElementById("analytics-topics-caption");
  const filtersEl = document.getElementById("analytics-topic-filters");
  if (!container) return;

  const topics = Array.isArray(latestAnalyticsData?.topics) ? latestAnalyticsData.topics : [];
  const weakSet = new Set(Array.isArray(latestAnalyticsData?.weak_topics) ? latestAnalyticsData.weak_topics : []);
  const masteredSet = new Set(Array.isArray(latestAnalyticsData?.mastered_topics) ? latestAnalyticsData.mastered_topics : []);

  const counts = {
    all: topics.length,
    mastered: topics.filter((t) => masteredSet.has(t.topic) || Number(t.mastery) === 100).length,
    weak: topics.filter((t) => weakSet.has(t.topic) || Number(t.revision || 0) > 0).length,
    unrated: topics.filter((t) => t.mastery === null || t.mastery === undefined).length
  };

  if (filtersEl) {
    const labelMap = {
      all: "All",
      mastered: "Mastered",
      weak: "Needs Revision",
      unrated: "Unrated"
    };
    filtersEl.querySelectorAll("[data-topic-filter]").forEach((btn) => {
      const mode = btn.dataset.topicFilter;
      btn.textContent = `${labelMap[mode] || mode} (${counts[mode] ?? 0})`;
      btn.classList.toggle("is-active", topicFilterMode === mode);
    });
  }

  container.replaceChildren();

  if (topics.length === 0) {
    if (captionEl) captionEl.textContent = "Known cards per topic";
    container.appendChild(
      createPanelEmpty("No topic data yet. Upload a document to generate flashcards.", "#upload", "Upload Document")
    );
    return;
  }

  const ratedCount = topics.length - counts.unrated;
  if (captionEl) {
    captionEl.textContent = `${ratedCount} of ${topics.length} topic${topics.length === 1 ? "" : "s"} rated`;
  }

  const q = topicSearchQuery.trim().toLowerCase();
  const filtered = topics.filter((item) => {
    const name = String(item.topic || "");
    if (q && !name.toLowerCase().includes(q)) return false;
    if (topicFilterMode === "mastered") {
      return masteredSet.has(name) || Number(item.mastery) === 100;
    }
    if (topicFilterMode === "weak") {
      return weakSet.has(name) || Number(item.revision || 0) > 0;
    }
    if (topicFilterMode === "unrated") {
      return item.mastery === null || item.mastery === undefined;
    }
    return true;
  });

  if (filtered.length === 0) {
    container.appendChild(createPanelEmpty("No topics match the current filter."));
    return;
  }

  const sorted = [...filtered].sort((a, b) => {
    const aRated = a.mastery !== null && a.mastery !== undefined;
    const bRated = b.mastery !== null && b.mastery !== undefined;
    if (aRated !== bRated) return aRated ? -1 : 1;
    if (aRated && bRated) {
      return Number(b.mastery) - Number(a.mastery) || Number(b.total) - Number(a.total);
    }
    return String(a.topic || "").localeCompare(String(b.topic || ""));
  });

  sorted.forEach((item) => {
    const rowEl = document.createElement("div");
    rowEl.className = "topic-row an-topic-row";

    const topEl = document.createElement("div");
    topEl.className = "topic-row__top";

    const nameEl = document.createElement("span");
    nameEl.className = "topic-row__name";
    nameEl.textContent = item.topic || "General";
    nameEl.title = item.topic || "General";

    const actionsEl = document.createElement("div");
    actionsEl.className = "an-topic-row__actions";

    const masteryVal = item.mastery === null || item.mastery === undefined
      ? null
      : Math.round(Number(item.mastery));
    const metaEl = document.createElement("span");
    metaEl.className = "topic-row__meta";
    metaEl.textContent =
      masteryVal === null
        ? `${Number(item.known || 0)}/${Number(item.total || 0)} · Unrated`
        : `${Number(item.known || 0)}/${Number(item.total || 0)} · ${masteryVal}%`;
    actionsEl.appendChild(metaEl);

    if (Number(item.revision || 0) > 0) {
      const revLink = document.createElement("button");
      revLink.type = "button";
      revLink.className = "panel-link";
      revLink.textContent = "Revise";
      revLink.addEventListener("click", () => openRevisionForTopic(item.topic));
      actionsEl.appendChild(revLink);
    }

    topEl.appendChild(nameEl);
    topEl.appendChild(actionsEl);

    const trackEl = document.createElement("div");
    trackEl.className = "progress-track progress-track--full";
    const fillEl = document.createElement("div");
    fillEl.className = "progress-fill";
    fillEl.style.width = `${masteryVal === null ? 0 : Math.max(0, Math.min(100, masteryVal))}%`;
    trackEl.appendChild(fillEl);

    rowEl.appendChild(topEl);
    rowEl.appendChild(trackEl);
    container.appendChild(rowEl);
  });
}

// Render Weak Topics with revision count, mastery %, and "Revise Now" button
function renderWeakTopics(weakNames, topicMap) {
  const container = document.getElementById("analytics-weak");
  const countBadge = document.getElementById("analytics-weak-count");
  if (!container) return;
  container.replaceChildren();

  const items = Array.isArray(weakNames) ? weakNames : [];
  if (countBadge) {
    countBadge.hidden = items.length === 0;
    countBadge.textContent = `${items.length} topic${items.length === 1 ? "" : "s"}`;
  }

  if (items.length === 0) {
    container.appendChild(
      createPanelEmpty(
        "No weak topics flagged right now. Cards marked Need Revision will appear here."
      )
    );
    return;
  }

  items.forEach((rawItem) => {
    const topicName = typeof rawItem === "string" ? rawItem : String(rawItem?.topic || "");
    if (!topicName) return;
    const stats = topicMap.get(topicName) || {
      topic: topicName,
      total: 0,
      known: 0,
      revision: 0,
      mastery: null
    };

    const revCount = Number(stats.revision || 0);
    const totalCount = Number(stats.total || 0);
    const masteryPct =
      stats.mastery !== null && stats.mastery !== undefined
        ? Math.max(0, Math.min(100, Math.round(Number(stats.mastery))))
        : null;

    const cardEl = document.createElement("article");
    cardEl.className = "an-topic-item an-topic-item--weak";

    const topEl = document.createElement("div");
    topEl.className = "an-topic-item__top";

    const nameEl = document.createElement("span");
    nameEl.className = "an-topic-item__name";
    nameEl.textContent = topicName;

    const badgeEl = document.createElement("span");
    badgeEl.className = "badge badge--amber";
    badgeEl.textContent = `${revCount} to revise`;

    topEl.appendChild(nameEl);
    topEl.appendChild(badgeEl);

    const trackEl = document.createElement("div");
    trackEl.className = "progress-track progress-track--full";
    const fillEl = document.createElement("div");
    fillEl.className = "progress-fill an-topic-progress-fill--weak";
    fillEl.style.width = `${masteryPct === null ? 0 : masteryPct}%`;
    trackEl.appendChild(fillEl);

    const bottomEl = document.createElement("div");
    bottomEl.className = "an-topic-item__bottom";

    const metaEl = document.createElement("span");
    metaEl.className = "an-topic-item__meta";
    metaEl.textContent =
      masteryPct !== null
        ? `${masteryPct}% mastery · ${Number(stats.known || 0)}/${totalCount} known`
        : `${revCount} of ${totalCount} need revision`;

    const reviseBtn = document.createElement("button");
    reviseBtn.type = "button";
    reviseBtn.className = "btn-secondary btn-sm";
    reviseBtn.textContent = "Revise Now";
    reviseBtn.addEventListener("click", () => openRevisionForTopic(topicName));

    bottomEl.appendChild(metaEl);
    bottomEl.appendChild(reviseBtn);

    cardEl.appendChild(topEl);
    cardEl.appendChild(trackEl);
    cardEl.appendChild(bottomEl);
    container.appendChild(cardEl);
  });
}

// Render Mastered Topics with mastered card count, mastery %, and progress bar
function renderMasteredTopics(masteredNames, topicMap) {
  const container = document.getElementById("analytics-mastered");
  const countBadge = document.getElementById("analytics-mastered-count");
  if (!container) return;
  container.replaceChildren();

  const items = Array.isArray(masteredNames) ? masteredNames : [];
  if (countBadge) {
    countBadge.hidden = items.length === 0;
    countBadge.textContent = `${items.length} mastered`;
  }

  if (items.length === 0) {
    container.appendChild(
      createPanelEmpty(
        "No fully mastered topics yet. Mark all cards in a topic as Known to master it.",
        "#flashcards",
        "Study Flashcards"
      )
    );
    return;
  }

  items.forEach((rawItem) => {
    const topicName = typeof rawItem === "string" ? rawItem : String(rawItem?.topic || "");
    if (!topicName) return;
    const stats = topicMap.get(topicName) || {
      topic: topicName,
      total: 0,
      known: 0,
      mastery: 100
    };

    const knownCount = Number(stats.known || 0);
    const totalCount = Number(stats.total || knownCount);
    const masteryPct =
      stats.mastery !== null && stats.mastery !== undefined
        ? Math.max(0, Math.min(100, Math.round(Number(stats.mastery))))
        : 100;

    const cardEl = document.createElement("article");
    cardEl.className = "an-topic-item an-topic-item--mastered";

    const topEl = document.createElement("div");
    topEl.className = "an-topic-item__top";

    const nameEl = document.createElement("span");
    nameEl.className = "an-topic-item__name";
    nameEl.textContent = topicName;

    const badgeEl = document.createElement("span");
    badgeEl.className = "badge badge--easy";
    badgeEl.textContent = `${masteryPct}%`;

    topEl.appendChild(nameEl);
    topEl.appendChild(badgeEl);

    const trackEl = document.createElement("div");
    trackEl.className = "progress-track progress-track--full";
    const fillEl = document.createElement("div");
    fillEl.className = "progress-fill an-topic-progress-fill--mastered";
    fillEl.style.width = `${masteryPct}%`;
    trackEl.appendChild(fillEl);

    const bottomEl = document.createElement("div");
    bottomEl.className = "an-topic-item__bottom";

    const metaEl = document.createElement("span");
    metaEl.className = "an-topic-item__meta";
    metaEl.textContent = `${knownCount} of ${totalCount} card${totalCount === 1 ? "" : "s"} mastered`;

    bottomEl.appendChild(metaEl);

    cardEl.appendChild(topEl);
    cardEl.appendChild(trackEl);
    cardEl.appendChild(bottomEl);
    container.appendChild(cardEl);
  });
}

// Render interactive inline SVG line + area chart for recent quiz scores
function renderQuizTrendChart(quiz) {
  const container = document.getElementById("analytics-trend");
  const summaryBadge = document.getElementById("analytics-trend-summary");
  const inspectorEl = document.getElementById("analytics-trend-inspector");
  if (!container) return;
  container.replaceChildren();

  const recentScores = Array.isArray(quiz?.recent) ? quiz.recent : [];
  if (summaryBadge) {
    if (recentScores.length > 0) {
      summaryBadge.hidden = false;
      summaryBadge.textContent = `Avg ${Math.round(Number(quiz.average || 0))}% · Best ${Math.round(Number(quiz.best || 0))}%`;
    } else {
      summaryBadge.hidden = true;
    }
  }

  if (recentScores.length === 0) {
    if (inspectorEl) inspectorEl.hidden = true;
    container.appendChild(
      createPanelEmpty("Complete a quiz to see your score trend here.", "#quiz", "Take a Quiz")
    );
    return;
  }

  if (selectedTrendIdx === null || selectedTrendIdx >= recentScores.length) {
    selectedTrendIdx = recentScores.length - 1;
  }

  const width = 360;
  const height = 164;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 22;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("class", "trend-svg");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Recent quiz score trend");

  [0, 50, 100].forEach((pct) => {
    const y = padTop + plotH - (pct / 100) * plotH;
    const line = document.createElementNS(SVG_NS, "line");
    line.setAttribute("x1", String(padLeft));
    line.setAttribute("x2", String(width - padRight));
    line.setAttribute("y1", y.toFixed(1));
    line.setAttribute("y2", y.toFixed(1));
    line.setAttribute("stroke", "var(--border)");
    line.setAttribute("stroke-width", "1");
    if (pct === 50) {
      line.setAttribute("stroke-dasharray", "3 3");
    }
    svg.appendChild(line);

    const yText = document.createElementNS(SVG_NS, "text");
    yText.setAttribute("x", String(padLeft - 6));
    yText.setAttribute("y", String(y + 3));
    yText.setAttribute("text-anchor", "end");
    yText.setAttribute("font-size", "9.5");
    yText.setAttribute("fill", "var(--text-muted)");
    yText.textContent = `${pct}%`;
    svg.appendChild(yText);
  });

  const points = recentScores.map((rawVal, idx) => {
    const pct = Math.max(0, Math.min(100, Number(rawVal) || 0));
    const x =
      recentScores.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (recentScores.length - 1)) * plotW;
    const y = padTop + plotH - (pct / 100) * plotH;
    return { x, y, pct };
  });

  if (points.length >= 2) {
    const baseY = padTop + plotH;
    const areaPoints = [
      `${points[0].x.toFixed(1)},${baseY.toFixed(1)}`,
      ...points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`),
      `${points[points.length - 1].x.toFixed(1)},${baseY.toFixed(1)}`
    ].join(" ");

    const areaPoly = document.createElementNS(SVG_NS, "polygon");
    areaPoly.setAttribute("fill", "var(--violet-soft)");
    areaPoly.setAttribute("opacity", "0.75");
    areaPoly.setAttribute("points", areaPoints);
    svg.appendChild(areaPoly);

    const polyline = document.createElementNS(SVG_NS, "polyline");
    polyline.setAttribute("fill", "none");
    polyline.setAttribute("stroke", "var(--violet)");
    polyline.setAttribute("stroke-width", "2.5");
    polyline.setAttribute("stroke-linecap", "round");
    polyline.setAttribute("stroke-linejoin", "round");
    polyline.setAttribute(
      "points",
      points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
    );
    svg.appendChild(polyline);
  }

  // Vertical crosshair line for selected/hovered point
  const crosshair = document.createElementNS(SVG_NS, "line");
  crosshair.setAttribute("y1", String(padTop));
  crosshair.setAttribute("y2", String(padTop + plotH));
  crosshair.setAttribute("stroke", "var(--violet-border)");
  crosshair.setAttribute("stroke-width", "1.5");
  crosshair.setAttribute("stroke-dasharray", "3 3");
  svg.appendChild(crosshair);

  const circleEls = [];

  function selectTrendPoint(idx) {
    selectedTrendIdx = idx;
    const pt = points[idx];
    if (!pt) return;

    crosshair.setAttribute("x1", pt.x.toFixed(1));
    crosshair.setAttribute("x2", pt.x.toFixed(1));
    circleEls.forEach((cEl, cIdx) => {
      cEl.classList.toggle("is-active", cIdx === idx);
    });

    if (inspectorEl) {
      inspectorEl.hidden = false;
      const pctRound = Math.round(pt.pct);
      let deltaText = "";
      if (idx > 0) {
        const prevPct = Math.round(points[idx - 1].pct);
        const diff = pctRound - prevPct;
        deltaText = diff > 0 ? ` · +${diff}% vs Quiz #${idx}` : diff < 0 ? ` · ${diff}% vs Quiz #${idx}` : ` · Same as Quiz #${idx}`;
      }
      inspectorEl.textContent = `Quiz #${idx + 1}: ${pctRound}% accuracy${deltaText}`;
    }
  }

  points.forEach((p, idx) => {
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", p.x.toFixed(1));
    circle.setAttribute("cy", p.y.toFixed(1));
    circle.setAttribute("r", "4.5");
    circle.setAttribute("fill", "var(--bg-surface)");
    circle.setAttribute("stroke", "var(--violet)");
    circle.setAttribute("stroke-width", "2.5");
    circle.setAttribute("class", "an-trend-point");
    circle.setAttribute("tabindex", "0");
    circle.setAttribute("aria-label", `Quiz ${idx + 1}: ${Math.round(p.pct)}%`);

    circle.addEventListener("mouseenter", () => selectTrendPoint(idx));
    circle.addEventListener("focus", () => selectTrendPoint(idx));
    circle.addEventListener("click", () => selectTrendPoint(idx));

    svg.appendChild(circle);
    circleEls.push(circle);

    const valLabel = document.createElementNS(SVG_NS, "text");
    valLabel.setAttribute("x", p.x.toFixed(1));
    valLabel.setAttribute("y", String(Math.max(12, p.y - 9)));
    valLabel.setAttribute("text-anchor", "middle");
    valLabel.setAttribute("font-size", "10");
    valLabel.setAttribute("font-weight", "600");
    valLabel.setAttribute("fill", "var(--navy)");
    valLabel.textContent = `${Math.round(p.pct)}%`;
    svg.appendChild(valLabel);

    const axisLabel = document.createElementNS(SVG_NS, "text");
    axisLabel.setAttribute("x", p.x.toFixed(1));
    axisLabel.setAttribute("y", String(height - 6));
    axisLabel.setAttribute("text-anchor", "middle");
    axisLabel.setAttribute("font-size", "9.5");
    axisLabel.setAttribute("fill", "var(--text-muted)");
    axisLabel.textContent = `Quiz #${idx + 1}`;
    svg.appendChild(axisLabel);
  });

  container.appendChild(svg);
  selectTrendPoint(selectedTrendIdx);
}

function formatShortDate(dateStr) {
  if (!dateStr) return "";
  const parts = String(dateStr).split("-");
  if (parts.length === 3) {
    return `${parts[1]}/${parts[2]}`;
  }
  return String(dateStr);
}

function formatReadableDate(dateStr) {
  if (!dateStr) return "";
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return String(dateStr);
  return parsed.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function inspectActivityDay(dateStr, count, isToday = false) {
  selectedActivityDate = String(dateStr || "");
  const inspectorEl = document.getElementById("analytics-activity-inspector");
  if (inspectorEl && dateStr) {
    const todayNote = isToday ? " (Today)" : "";
    inspectorEl.textContent = `${formatReadableDate(dateStr)}${todayNote}: ${count} recorded study action${count === 1 ? "" : "s"}`;
  }

  document.querySelectorAll("#analytics-heatmap .an-heat-cell[data-date]").forEach((el) => {
    el.classList.toggle("is-selected", el.dataset.date === selectedActivityDate);
  });
  document.querySelectorAll("#analytics-week .activity-bar-col[data-date]").forEach((el) => {
    el.classList.toggle("is-selected", el.dataset.date === selectedActivityDate);
  });
}

function applyActivityViewMode() {
  const heatmapEl = document.getElementById("analytics-heatmap");
  const weekStripEl = document.getElementById("analytics-week-strip");
  const tabsEl = document.getElementById("analytics-activity-tabs");

  if (heatmapEl) {
    heatmapEl.hidden = activityViewMode === "week";
  }
  if (weekStripEl) {
    weekStripEl.hidden = activityViewMode === "heatmap";
  }
  if (tabsEl) {
    tabsEl.querySelectorAll("[data-activity-mode]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.activityMode === activityViewMode);
    });
  }
}

// Render interactive GitHub-style daily study activity heatmap using actual recorded data only
function renderActivityHeatmap(heatmap, streak) {
  const container = document.getElementById("analytics-heatmap");
  const activeBadge = document.getElementById("analytics-active-days-badge");
  const captionEl = document.getElementById("analytics-heatmap-caption");
  if (!container) return;
  container.replaceChildren();

  const days = Array.isArray(heatmap?.days) ? heatmap.days : [];
  const totalActiveDays = Number(
    heatmap?.total_active_days ?? streak?.total_active_days ?? 0
  );
  const totalActions = Number(heatmap?.total_actions || 0);

  if (activeBadge) {
    activeBadge.textContent = `${totalActiveDays} active day${totalActiveDays === 1 ? "" : "s"}`;
  }
  if (captionEl) {
    captionEl.textContent = `${totalActions} recorded action${totalActions === 1 ? "" : "s"} over the last ${Number(heatmap?.weeks || 12)} weeks`;
  }

  if (days.length === 0) {
    container.appendChild(
      createPanelEmpty("No study activity recorded yet. Complete a card review, upload, or quiz to start your heatmap.")
    );
    return;
  }

  const columns = [];
  let currentCol = new Array(7).fill(null);

  days.forEach((day) => {
    const wd = Number(day.weekday ?? 0);
    if (wd === 0 && currentCol.some((cell) => cell !== null)) {
      columns.push(currentCol);
      currentCol = new Array(7).fill(null);
    }
    currentCol[wd] = day;
  });
  if (currentCol.some((cell) => cell !== null)) {
    columns.push(currentCol);
  }

  const boardEl = document.createElement("div");
  boardEl.className = "an-heatmap-board";

  const weekdayRail = document.createElement("div");
  weekdayRail.className = "an-heatmap-weekdays";
  ["Sun", "", "Tue", "", "Thu", "", "Sat"].forEach((lbl) => {
    const span = document.createElement("span");
    span.textContent = lbl;
    weekdayRail.appendChild(span);
  });

  const colWrap = document.createElement("div");
  colWrap.className = "an-heatmap-columns";

  const monthsRow = document.createElement("div");
  monthsRow.className = "an-heatmap-months";
  monthsRow.style.gridTemplateColumns = `repeat(${columns.length}, minmax(0, 1fr))`;

  const weeksGrid = document.createElement("div");
  weeksGrid.className = "an-heatmap-weeks";
  weeksGrid.style.gridTemplateColumns = `repeat(${columns.length}, minmax(0, 1fr))`;

  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let lastMonth = -1;

  columns.forEach((weekCells) => {
    const firstValid = weekCells.find((c) => c !== null);
    const monthLabelEl = document.createElement("span");
    if (firstValid && firstValid.date) {
      const mIdx = Number(String(firstValid.date).split("-")[1]) - 1;
      if (mIdx >= 0 && mIdx < 12 && mIdx !== lastMonth) {
        monthLabelEl.textContent = monthNames[mIdx];
        lastMonth = mIdx;
      }
    }
    monthsRow.appendChild(monthLabelEl);

    const colEl = document.createElement("div");
    colEl.className = "an-heatmap-col";

    weekCells.forEach((cell) => {
      if (!cell) {
        const spacer = document.createElement("span");
        spacer.setAttribute("aria-hidden", "true");
        colEl.appendChild(spacer);
        return;
      }
      const level = Math.max(0, Math.min(4, Number(cell.level || 0)));
      const count = Number(cell.count || 0);
      const cellEl = document.createElement("button");
      cellEl.type = "button";
      cellEl.className = `an-heat-cell an-heat-cell--${level}${cell.is_today ? " is-today" : ""}`;
      cellEl.dataset.date = cell.date;
      const label = `${cell.date}: ${count} study action${count === 1 ? "" : "s"}`;
      cellEl.title = label;
      cellEl.setAttribute("aria-label", label);
      cellEl.addEventListener("mouseenter", () => inspectActivityDay(cell.date, count, cell.is_today));
      cellEl.addEventListener("click", () => inspectActivityDay(cell.date, count, cell.is_today));
      colEl.appendChild(cellEl);
    });

    weeksGrid.appendChild(colEl);
  });

  colWrap.appendChild(monthsRow);
  colWrap.appendChild(weeksGrid);
  boardEl.appendChild(weekdayRail);
  boardEl.appendChild(colWrap);
  container.appendChild(boardEl);

  const todayEntry = days[days.length - 1];
  if (todayEntry) {
    inspectActivityDay(todayEntry.date, Number(todayEntry.count || 0), Boolean(todayEntry.is_today));
  }
}

function renderWeekActivity(week) {
  const container = document.getElementById("analytics-week");
  if (!container) return;
  container.replaceChildren();

  if (!Array.isArray(week) || week.length === 0) {
    container.appendChild(createPanelEmpty("No activity recorded in the last 7 days."));
    return;
  }

  const maxActivity = Math.max(1, ...week.map((day) => Number(day.activity || 0)));

  week.forEach((day) => {
    const count = Number(day.activity || 0);
    const heightPct = count > 0 ? Math.max(10, Math.round((count / maxActivity) * 100)) : 0;

    const colEl = document.createElement("div");
    colEl.className = "activity-bar-col";
    colEl.dataset.date = day.date || "";
    colEl.setAttribute("tabindex", "0");
    colEl.setAttribute("role", "button");
    colEl.setAttribute("aria-label", `${day.date}: ${count} study actions`);

    const valEl = document.createElement("span");
    valEl.className = "activity-bar-value";
    valEl.textContent = String(count);

    const trackEl = document.createElement("div");
    trackEl.className = "activity-bar-track";
    const fillEl = document.createElement("div");
    fillEl.className = "activity-bar-fill";
    fillEl.style.height = `${heightPct}%`;
    trackEl.appendChild(fillEl);

    const labelEl = document.createElement("span");
    labelEl.className = "activity-bar-label";
    labelEl.textContent = day.label
      ? `${day.label} ${formatShortDate(day.date)}`
      : formatShortDate(day.date);

    colEl.addEventListener("mouseenter", () => inspectActivityDay(day.date, count, Boolean(day.is_today)));
    colEl.addEventListener("click", () => inspectActivityDay(day.date, count, Boolean(day.is_today)));
    colEl.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        inspectActivityDay(day.date, count, Boolean(day.is_today));
      }
    });

    colEl.appendChild(valEl);
    colEl.appendChild(trackEl);
    colEl.appendChild(labelEl);
    container.appendChild(colEl);
  });

  if (selectedActivityDate) {
    document.querySelectorAll("#analytics-week .activity-bar-col[data-date]").forEach((el) => {
      el.classList.toggle("is-selected", el.dataset.date === selectedActivityDate);
    });
  }
}

function renderAnalytics(data) {
  latestAnalyticsData = data || {};
  const emptyEl = document.getElementById("analytics-empty");
  const workspaceEl = document.getElementById("analytics-workspace");
  const statsEl = document.getElementById("analytics-stats");

  const cards = latestAnalyticsData.cards || { total: 0, known: 0, revision: 0, unrated: 0 };
  const quiz = latestAnalyticsData.quiz || { attempts: 0, average: 0, best: 0, recent: [] };
  const streak = latestAnalyticsData.streak || { current: 0, longest: 0, total_active_days: 0, studied_today: false };
  const decksCount = Number(latestAnalyticsData.decks || 0);
  const totalActiveDays = Number(streak.total_active_days || 0);

  if (
    Number(cards.total || 0) === 0 &&
    Number(quiz.attempts || 0) === 0 &&
    decksCount === 0 &&
    totalActiveDays === 0
  ) {
    emptyEl.hidden = false;
    workspaceEl.hidden = true;
    return;
  }

  emptyEl.hidden = true;
  workspaceEl.hidden = false;

  const currentStreak = Number(streak.current || 0);
  const longestStreak = Number(streak.longest || 0);
  document.getElementById("analytics-streak-detail").textContent =
    `${currentStreak} day${currentStreak === 1 ? "" : "s"} current · ${longestStreak} day${longestStreak === 1 ? "" : "s"} longest · ${totalActiveDays} active day${totalActiveDays === 1 ? "" : "s"}`;
  const streakBadgeEl = document.getElementById("analytics-streak-badge");
  streakBadgeEl.textContent = streak.studied_today ? "Studied today" : "Study today to keep streak";
  streakBadgeEl.className = streak.studied_today ? "study-goal-reached" : "badge badge--neutral";

  const totalCards = Number(cards.total || 0);
  const knownCards = Number(cards.known || 0);
  const knownPct = totalCards > 0 ? Math.round((knownCards / totalCards) * 100) : 0;

  statsEl.replaceChildren(
    createStatCard(
      "Total Cards",
      totalCards,
      `${decksCount} deck${decksCount === 1 ? "" : "s"} · ${Number(cards.unrated || 0)} unrated`,
      "layers"
    ),
    createStatCard(
      "Known",
      `${knownPct}%`,
      `${knownCards} known · ${Number(cards.revision || 0)} to revise`,
      "check-circle-2"
    ),
    createStatCard(
      "Quiz Average",
      `${Math.round(Number(quiz.average || 0))}%`,
      `${Number(quiz.attempts || 0)} quiz attempt${Number(quiz.attempts || 0) === 1 ? "" : "s"}`,
      "bar-chart-3"
    ),
    createStatCard(
      "Best Score",
      `${Math.round(Number(quiz.best || 0))}%`,
      Number(quiz.attempts || 0) > 0 ? "Highest quiz result" : "No quizzes yet",
      "award"
    )
  );

  const topics = Array.isArray(latestAnalyticsData.topics) ? latestAnalyticsData.topics : [];
  const topicMap = buildTopicMap(topics);

  renderLearningInsights(latestAnalyticsData, topicMap);
  renderCardBreakdownDonut(cards);
  renderQuizTrendChart(quiz);
  renderTopicExplorer();
  renderWeakTopics(latestAnalyticsData.weak_topics || [], topicMap);
  renderMasteredTopics(latestAnalyticsData.mastered_topics || [], topicMap);
  renderActivityHeatmap(latestAnalyticsData.heatmap || null, streak);
  renderWeekActivity(latestAnalyticsData.week || []);
  applyActivityViewMode();
  refreshAnalyticsIcons();
}

async function loadAnalytics() {
  const headers = getAuthHeaders();
  if (!headers["X-User-Id"] || isAnalyticsLoading) return;

  isAnalyticsLoading = true;
  const refreshBtn = document.getElementById("analytics-refresh-btn");
  if (refreshBtn) refreshBtn.disabled = true;
  setAnalyticsStatus("loading", "Loading analytics...");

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
          : `Failed to load analytics (HTTP ${response.status}).`;
      throw new Error(detail);
    }

    setAnalyticsStatus("", "");
    renderAnalytics(data || {});
  } catch (error) {
    const errMsg = error.message || "Unable to load analytics.";
    setAnalyticsStatus("error", errMsg, true);
    showToast(errMsg, "error");
  } finally {
    isAnalyticsLoading = false;
    if (refreshBtn) refreshBtn.disabled = false;
  }
}

function isAnalyticsRouteActive() {
  return window.location.hash.replace(/^#/, "").toLowerCase() === "analytics";
}

function initAnalyticsEvents() {
  const refreshBtn = document.getElementById("analytics-refresh-btn");
  if (refreshBtn) {
    refreshBtn.addEventListener("click", () => {
      loadAnalytics();
      showToast("Analytics refreshed", "info");
    });
  }

  const topicSearch = document.getElementById("analytics-topic-search");
  if (topicSearch) {
    topicSearch.addEventListener("input", () => {
      topicSearchQuery = topicSearch.value || "";
      renderTopicExplorer();
    });
  }

  document.querySelectorAll("[data-topic-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      topicFilterMode = btn.dataset.topicFilter || "all";
      renderTopicExplorer();
    });
  });

  document.querySelectorAll("[data-activity-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activityViewMode = btn.dataset.activityMode || "both";
      applyActivityViewMode();
    });
  });
}

function initAnalyticsModule() {
  initAnalyticsEvents();

  window.addEventListener("hashchange", () => {
    if (isAnalyticsRouteActive()) {
      loadAnalytics();
    }
  });

  window.addEventListener("recallix:auth-change", (event) => {
    if (event.detail && event.detail.uid) {
      if (isAnalyticsRouteActive()) loadAnalytics();
    } else {
      latestAnalyticsData = null;
      setAnalyticsStatus("", "");
      document.getElementById("analytics-workspace").hidden = true;
      document.getElementById("analytics-empty").hidden = true;
    }
  });

  window.addEventListener("recallix:data-updated", () => {
    if (getAuthHeaders()["X-User-Id"] && isAnalyticsRouteActive()) {
      loadAnalytics();
    }
  });

  if (getAuthHeaders()["X-User-Id"] && isAnalyticsRouteActive()) {
    loadAnalytics();
  }
}

document.addEventListener("DOMContentLoaded", initAnalyticsModule);
