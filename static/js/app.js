/* -----------------------------------------------------------------
   app.js
   Plain JavaScript, no framework. Talks to the Flask API endpoints
   defined in app.py. Uses localStorage for favorites/history/theme
   since this runs as a real local app in your own browser.
------------------------------------------------------------------ */

const state = {
  category: "",
  query: "",
  panel: null, // "history" | "favorites" | null
  currentEntry: null,
};

const els = {
  body: document.body,
  themeToggle: document.getElementById("themeToggle"),
  searchInput: document.getElementById("searchInput"),
  instantResults: document.getElementById("instantResults"),
  tableBody: document.getElementById("tableBody"),
  tableTitle: document.getElementById("tableTitle"),
  resultCount: document.getElementById("resultCount"),
  statTotal: document.getElementById("statTotal"),
  statCategories: document.getElementById("statCategories"),
  statFavorites: document.getElementById("statFavorites"),
  detailPanel: document.getElementById("detailPanel"),
  detailContent: document.getElementById("detailContent"),
  overlay: document.getElementById("overlay"),
  closeDetail: document.getElementById("closeDetail"),
  favBtn: document.getElementById("favBtn"),
  sidebar: document.getElementById("sidebar"),
};

const CATEGORY_COLORS = {
  Network: "#0078D4",
  Disk: "#CA5010",
  "Windows Update": "#8764B8",
  BSOD: "#D13438",
  Security: "#107C10",
};

/* ---------------- storage helpers (localStorage) ---------------- */
function getList(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
}
function setList(key, list) {
  localStorage.setItem(key, JSON.stringify(list));
}
function pushHistory(id) {
  const list = getList("winerr_history").filter((x) => x !== id);
  list.unshift(id);
  setList("winerr_history", list.slice(0, 10));
}
function toggleFavorite(id) {
  const list = getList("winerr_favorites");
  const idx = list.indexOf(id);
  if (idx >= 0) list.splice(idx, 1);
  else list.unshift(id);
  setList("winerr_favorites", list);
  els.statFavorites.textContent = getList("winerr_favorites").length;
  return list.includes(id);
}

/* ---------------- theme ---------------- */
function initTheme() {
  const saved = localStorage.getItem("winerr_theme") || "light";
  els.body.setAttribute("data-theme", saved);
  els.themeToggle.textContent = saved === "dark" ? "☀️" : "🌙";
}
els.themeToggle.addEventListener("click", () => {
  const current = els.body.getAttribute("data-theme");
  const next = current === "dark" ? "light" : "dark";
  els.body.setAttribute("data-theme", next);
  els.themeToggle.textContent = next === "dark" ? "☀️" : "🌙";
  localStorage.setItem("winerr_theme", next);
});

/* ---------------- sidebar dots + nav ---------------- */
function paintDots() {
  document.querySelectorAll("[data-dot]").forEach((el) => {
    el.style.background = CATEGORY_COLORS[el.dataset.dot] || "#999";
  });
}

document.querySelectorAll(".nav-item[data-category]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-item[data-category]").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".nav-item[data-panel]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.category = btn.dataset.category;
    state.panel = null;
    els.tableTitle.textContent = state.category || "All Errors";
    loadTable();
  });
});

document.querySelectorAll(".nav-item[data-panel]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.panel = btn.dataset.panel;
    renderSidePanel();
  });
});

function renderSidePanel() {
  const ids = state.panel === "history" ? getList("winerr_history") : getList("winerr_favorites");
  els.tableTitle.textContent = state.panel === "history" ? "Recently Viewed" : "Favorites";
  els.resultCount.textContent = `${ids.length} item(s)`;
  els.tableBody.innerHTML = "";
  if (ids.length === 0) {
    els.tableBody.innerHTML = `<tr><td colspan="4" class="muted" style="padding:20px 18px;">Nothing here yet.</td></tr>`;
    return;
  }
  ids.forEach((id) => {
    fetch(`/api/errors/${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((e) => appendRow(e));
  });
}

/* ---------------- stats ---------------- */
function loadStats() {
  fetch("/api/stats")
    .then((r) => r.json())
    .then((d) => {
      els.statTotal.textContent = d.total;
      els.statCategories.textContent = d.categories;
    });
  els.statFavorites.textContent = getList("winerr_favorites").length;
}

/* ---------------- table ---------------- */
function appendRow(e) {
  const tr = document.createElement("tr");
  tr.className = "fade-in";
  tr.innerHTML = `
    <td class="cell-id">${e.id}</td>
    <td>${e.title}</td>
    <td><span class="badge" style="background:${e.color}22;color:${e.color}">${e.category}</span></td>
    <td class="row-arrow">›</td>
  `;
  tr.addEventListener("click", () => openDetail(e.id));
  els.tableBody.appendChild(tr);
}

function loadTable() {
  const params = new URLSearchParams();
  if (state.category) params.set("category", state.category);
  if (state.query) params.set("q", state.query);

  fetch(`/api/errors?${params.toString()}`)
    .then((r) => r.json())
    .then((d) => {
      els.resultCount.textContent = `${d.count} result(s)`;
      els.tableBody.innerHTML = "";
      if (d.results.length === 0) {
        els.tableBody.innerHTML = `<tr><td colspan="4" class="muted" style="padding:20px 18px;">No matching errors. Try a different Event ID or code.</td></tr>`;
        return;
      }
      d.results.forEach(appendRow);
    });
}

/* ---------------- instant search ---------------- */
let debounceTimer;
els.searchInput.addEventListener("input", (e) => {
  state.query = e.target.value;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    loadTable();
    if (state.query.trim()) {
      fetch(`/api/errors?q=${encodeURIComponent(state.query)}`)
        .then((r) => r.json())
        .then((d) => renderInstant(d.results));
    } else {
      els.instantResults.classList.add("hidden");
    }
  }, 180);
});

function renderInstant(results) {
  if (results.length === 0) {
    els.instantResults.classList.add("hidden");
    return;
  }
  els.instantResults.innerHTML = results
    .slice(0, 6)
    .map(
      (e) => `
      <div class="instant-row" data-id="${e.id}">
        <div class="instant-id">${e.id}</div>
        <div class="instant-title">${e.title}</div>
      </div>`
    )
    .join("");
  els.instantResults.classList.remove("hidden");
  els.instantResults.querySelectorAll(".instant-row").forEach((row) => {
    row.addEventListener("click", () => {
      openDetail(row.dataset.id);
      els.instantResults.classList.add("hidden");
    });
  });
}
document.addEventListener("click", (e) => {
  if (!els.instantResults.contains(e.target) && e.target !== els.searchInput) {
    els.instantResults.classList.add("hidden");
  }
});

/* ---------------- detail panel ---------------- */
function openDetail(id) {
  fetch(`/api/errors/${encodeURIComponent(id)}`)
    .then((r) => r.json())
    .then((entry) => {
      if (entry.error) return;
      state.currentEntry = entry;
      pushHistory(entry.id);
      loadStats();
      renderDetail(entry);
      els.overlay.classList.remove("hidden");
      requestAnimationFrame(() => {
        els.overlay.classList.add("visible");
        els.detailPanel.classList.add("open");
      });
    });
}

function closeDetail() {
  els.detailPanel.classList.remove("open");
  els.overlay.classList.remove("visible");
  setTimeout(() => els.overlay.classList.add("hidden"), 250);
}
els.closeDetail.addEventListener("click", closeDetail);
els.overlay.addEventListener("click", closeDetail);

function renderDetail(entry) {
  const favs = getList("winerr_favorites");
  const isFav = favs.includes(entry.id);
  els.favBtn.textContent = isFav ? "★" : "☆";
  els.favBtn.style.color = isFav ? entry.color : "";
  els.favBtn.onclick = () => {
    const nowFav = toggleFavorite(entry.id);
    els.favBtn.textContent = nowFav ? "★" : "☆";
    els.favBtn.style.color = nowFav ? entry.color : "";
  };

  const causesHtml = entry.causes.map((c) => `<li>${c}</li>`).join("");
  const stepsHtml = entry.steps
    .map(
      (s, i) => `
      <li class="fade-in" data-step="${i}">
        <input type="checkbox" data-step-check="${i}">
        <span>${s}</span>
      </li>`
    )
    .join("");
  const commandsHtml = entry.commands
    .map(
      (c) => `
      <div class="command-row">
        <span>${c}</span>
        <button class="copy-btn" data-copy="${encodeURIComponent(c)}">Copy</button>
      </div>`
    )
    .join("");
  const similarHtml = entry.similar
    .map((s) => `<div class="similar-chip" data-id="${s.id}">${s.id}</div>`)
    .join("");

  els.detailContent.innerHTML = `
    <div class="detail-eyebrow" style="color:${entry.color}">${entry.category.toUpperCase()} · ${entry.id}</div>
    <h2 class="detail-title">${entry.title}</h2>
    <p class="detail-text">${entry.explanation}</p>

    <div class="section-label">Likely Causes</div>
    <ul class="cause-list">${causesHtml}</ul>

    <div class="section-label">
      <span>Troubleshooting Checklist</span>
      <button class="copy-btn" id="copyAllSteps">Copy all steps</button>
    </div>
    <div class="progress-track"><div class="progress-fill" id="progressFill"></div></div>
    <ul class="checklist" id="checklist">${stepsHtml}</ul>

    <div class="assistant-box">
      <div class="assistant-title">🤖 Smart Troubleshooting Assistant</div>
      <div id="assistantHint">Check off a step or two above, then check back here for next-action guidance.</div>
      <div class="assistant-disclaimer">Rule-based logic, not AI — a lookup table of common Service Desk escalation patterns.</div>
    </div>

    ${entry.commands.length ? `<div class="section-label">Command Suggestions</div>${commandsHtml}` : ""}

    ${entry.similar.length ? `<div class="section-label" style="margin-top:16px;">Related Errors</div><div class="similar-chips">${similarHtml}</div>` : ""}

    <div class="section-label" style="margin-top:6px;">Export Report</div>
    <div class="export-row">
      <a class="export-btn" href="/api/export/${encodeURIComponent(entry.id)}?format=txt" download>Export TXT</a>
      <a class="export-btn primary" href="/api/export/${encodeURIComponent(entry.id)}?format=pdf" download>Export PDF</a>
    </div>

    <a class="ms-link" href="https://learn.microsoft.com/en-us/search/?terms=${encodeURIComponent(entry.ms_search_term)}" target="_blank" rel="noreferrer">
      Search on Microsoft Learn ↗
    </a>
  `;

  // checklist behavior
  const checklist = document.getElementById("checklist");
  const progressFill = document.getElementById("progressFill");
  const total = entry.steps.length;
  function updateProgress() {
    const checked = checklist.querySelectorAll("input:checked").length;
    progressFill.style.width = `${total ? (checked / total) * 100 : 0}%`;
    updateAssistant(checked, total);
  }
  checklist.querySelectorAll("input[type=checkbox]").forEach((cb) => {
    cb.addEventListener("change", () => {
      cb.closest("li").classList.toggle("checked", cb.checked);
      updateProgress();
    });
  });

  function updateAssistant(checked, total) {
    const hintEl = document.getElementById("assistantHint");
    if (checked === 0) {
      hintEl.textContent = "Check off a step or two above, then check back here for next-action guidance.";
    } else if (checked < total) {
      hintEl.textContent = `${checked}/${total} steps tried. If the issue is still happening, keep going down the list in order — it's ranked from most to least likely fix.`;
    } else {
      fetch(`/api/assistant/${encodeURIComponent(entry.category)}`)
        .then((r) => r.json())
        .then((d) => {
          hintEl.textContent = d.hint || "All steps tried. If the issue persists, escalate to the next support tier.";
        });
    }
  }

  // copy buttons
  document.getElementById("copyAllSteps").addEventListener("click", (e) => {
    const text = entry.steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
    copyToClipboard(text, e.target);
  });
  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", () => copyToClipboard(decodeURIComponent(btn.dataset.copy), btn));
  });

  // related error chips
  document.querySelectorAll(".similar-chip").forEach((chip) => {
    chip.addEventListener("click", () => openDetail(chip.dataset.id));
  });
}

function copyToClipboard(text, btn) {
  navigator.clipboard.writeText(text).then(() => {
    const original = btn.textContent;
    btn.textContent = "Copied ✓";
    setTimeout(() => (btn.textContent = original), 1300);
  });
}

/* ---------------- init ---------------- */
initTheme();
paintDots();
loadStats();
loadTable();
