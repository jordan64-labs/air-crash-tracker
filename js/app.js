(() => {
  const STORAGE_WATCHED = "air_crash_watched_v1";
  const STORAGE_THEME = "air_crash_theme_v1";

  let episodes = [];
  let watchedSet = new Set();
  let currentFilter = "all";
  let searchQuery = "";
  const openSeasons = new Set([1]);

  const els = {
    themeToggle: document.getElementById("theme-toggle"),
    metaThemeColor: document.getElementById("meta-theme-color"),
    globalCounter: document.getElementById("global-counter"),
    globalPercent: document.getElementById("global-percent"),
    globalProgressTrack: document.getElementById("global-progress-track"),
    globalProgressFill: document.getElementById("global-progress-fill"),
    searchInput: document.getElementById("search-input"),
    clearSearch: document.getElementById("clear-search"),
    filterBtns: document.querySelectorAll(".filter-btn"),
    exportBtn: document.getElementById("export-btn"),
    importBtn: document.getElementById("import-btn"),
    importFile: document.getElementById("import-file"),
    seasonsContainer: document.getElementById("seasons-container"),
    toast: document.getElementById("toast")
  };

  let toastTimer = null;

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove("visible");
    }, 2600);
  }

  function normalizeText(value) {
    return (value || "")
      .toString()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function getEpisodeId(ep) {
    const s = String(ep.saison).padStart(2, "0");
    const n = String(ep.numero).padStart(2, "0");
    return `S${s}E${n}`;
  }

  function cleanTitleForSearch(titreFr) {
    return (titreFr || "")
      .split(" / ")[0]
      .replace(/\s*\((FR|QC)\)\s*/gi, " ")
      .replace(/\//g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function cleanFieldForSearch(value) {
    return (value || "")
      .replace(/\s*\(en\)\s*/gi, " ")
      .replace(/\//g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function loadWatched() {
    try {
      const raw = localStorage.getItem(STORAGE_WATCHED);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed) : new Set();
    } catch {
      return new Set();
    }
  }

  function saveWatched() {
    localStorage.setItem(STORAGE_WATCHED, JSON.stringify([...watchedSet]));
  }

  function applyTheme(theme) {
    const isLight = theme === "light";
    document.documentElement.setAttribute("data-theme", isLight ? "light" : "dark");
    els.themeToggle.querySelector(".theme-icon").textContent = isLight ? "🌙" : "☀️";
    els.metaThemeColor.setAttribute("content", isLight ? "#f1f5f9" : "#0b1120");
    localStorage.setItem(STORAGE_THEME, isLight ? "light" : "dark");
  }

  function initTheme() {
    const saved = localStorage.getItem(STORAGE_THEME) || "dark";
    applyTheme(saved);
  }

  function updateGlobalProgress() {
    const total = episodes.length;
    const watchedCount = episodes.reduce(
      (acc, ep) => acc + (watchedSet.has(getEpisodeId(ep)) ? 1 : 0),
      0
    );
    const pct = total > 0 ? Math.round((watchedCount / total) * 100) : 0;

    els.globalCounter.textContent = `${watchedCount} / ${total} vus`;
    els.globalPercent.textContent = `${pct} %`;
    els.globalProgressFill.style.width = `${pct}%`;
    els.globalProgressTrack.setAttribute("aria-valuenow", String(pct));
  }

  function matchesFilters(ep) {
    const id = getEpisodeId(ep);
    const isWatched = watchedSet.has(id);

    if (currentFilter === "watched" && !isWatched) return false;
    if (currentFilter === "unwatched" && isWatched) return false;

    if (!searchQuery) return true;
    const q = normalizeText(searchQuery);
    const haystack = normalizeText(
      `${id} ${ep.titre_fr} ${ep.titre_en} ${ep.vol} ${ep.appareil}`
    );
    return haystack.includes(q);
  }

  async function openInAppChooser(query, fallbackUrl) {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text: query });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") {
          return;
        }
      }
    }

    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(query);
        showToast("Recherche copiée dans le presse-papiers.");
      } catch {
        // Ignore clipboard errors and fall back to opening web search
      }
    }
    window.open(fallbackUrl, "_blank", "noopener,noreferrer");
  }

  function buildWatchLinks(ep) {
    const title = cleanTitleForSearch(ep.titre_fr);
    const vol = cleanFieldForSearch(ep.vol);
    const appareil = cleanFieldForSearch(ep.appareil);
    const queryBase = ["Air Crash", title, vol, appareil].filter(Boolean).join(" ");
    const vfQuery = `${queryBase} VF`;
    const rmcQuery = queryBase;
    const ytHref = `https://www.youtube.com/results?search_query=${encodeURIComponent(vfQuery)}`;

    const items = [
      {
        label: "Dailymotion (VF)",
        className: "watch-link watch-link--dm",
        href: `https://www.dailymotion.com/search/${encodeURIComponent(vfQuery)}`
      },
      {
        label: "YouTube (VF)",
        className: "watch-link watch-link--yt",
        href: ytHref
      },
      {
        label: "WizeStream",
        className: "watch-link watch-link--ws",
        title: "Ouvrir la recherche dans WizeStream ou une autre application",
        onClick: () => openInAppChooser(vfQuery, ytHref)
      },
      {
        label: "RMC+",
        className: "watch-link watch-link--rmc",
        href: `https://www.rmcbfmplay.com/recherche?q=${encodeURIComponent(rmcQuery)}`
      }
    ];

    const wrap = document.createElement("div");
    wrap.className = "ep-links";
    for (const item of items) {
      if (item.onClick) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = item.className;
        if (item.title) btn.title = item.title;
        btn.textContent = item.label;
        btn.addEventListener("click", item.onClick);
        wrap.appendChild(btn);
      } else {
        const a = document.createElement("a");
        a.className = item.className;
        a.href = item.href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = item.label;
        wrap.appendChild(a);
      }
    }
    return wrap;
  }

  function createEpisodeElement(ep) {
    const id = getEpisodeId(ep);
    const isWatched = watchedSet.has(id);

    const row = document.createElement("article");
    row.className = `episode-item${isWatched ? " watched" : ""}`;
    row.dataset.id = id;

    const cbWrap = document.createElement("label");
    cbWrap.className = "ep-checkbox-wrap";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "ep-checkbox";
    cb.checked = isWatched;
    cb.setAttribute("aria-label", `Marquer ${id} ${ep.titre_fr} comme vu`);
    cb.addEventListener("change", () => {
      if (cb.checked) {
        watchedSet.add(id);
      } else {
        watchedSet.delete(id);
      }
      saveWatched();
      updateGlobalProgress();
      renderSeasons();
    });
    cbWrap.appendChild(cb);

    const content = document.createElement("div");
    content.className = "ep-content";

    const top = document.createElement("div");
    top.className = "ep-top";

    const code = document.createElement("span");
    code.className = "ep-code";
    code.textContent = id;

    const titleFr = document.createElement("span");
    titleFr.className = "ep-title-fr";
    titleFr.textContent = ep.titre_fr;

    top.append(code, titleFr);
    content.appendChild(top);

    if (ep.titre_en) {
      const titleEn = document.createElement("div");
      titleEn.className = "ep-title-en";
      titleEn.textContent = ep.titre_en;
      content.appendChild(titleEn);
    }

    const meta = document.createElement("div");
    meta.className = "ep-meta";
    const metaParts = [ep.vol, ep.appareil, ep.date].filter(Boolean);
    meta.textContent = metaParts.join(" • ");
    content.appendChild(meta);

    content.appendChild(buildWatchLinks(ep));

    row.append(cbWrap, content);
    return row;
  }

  function renderSeasons() {
    const grouped = new Map();
    for (const ep of episodes) {
      if (!grouped.has(ep.saison)) grouped.set(ep.saison, []);
      grouped.get(ep.saison).push(ep);
    }

    const frag = document.createDocumentFragment();
    let visibleSeasons = 0;

    for (const [seasonNum, seasonEps] of grouped.entries()) {
      const filteredEps = seasonEps.filter(matchesFilters);
      if (filteredEps.length === 0) continue;
      visibleSeasons++;

      const watchedInSeason = seasonEps.filter((ep) =>
        watchedSet.has(getEpisodeId(ep))
      ).length;
      const allSeasonWatched = watchedInSeason === seasonEps.length;
      const isOpen = Boolean(searchQuery) || openSeasons.has(seasonNum);

      const card = document.createElement("section");
      card.className = `season-card${isOpen ? " open" : ""}`;

      const header = document.createElement("div");
      header.className = "season-header";
      header.setAttribute("role", "button");
      header.setAttribute("tabindex", "0");
      header.setAttribute("aria-expanded", String(isOpen));

      const left = document.createElement("div");
      left.className = "season-header-left";

      const chevron = document.createElement("span");
      chevron.className = "season-chevron";
      chevron.textContent = "▶";

      const title = document.createElement("h2");
      title.className = "season-title";
      title.textContent = `Saison ${seasonNum}`;

      const badge = document.createElement("span");
      badge.className = `season-badge${allSeasonWatched ? " complete" : ""}`;
      badge.textContent = `${watchedInSeason} / ${seasonEps.length} vus`;

      left.append(chevron, title, badge);

      const toggleAllBtn = document.createElement("button");
      toggleAllBtn.type = "button";
      toggleAllBtn.className = "season-toggle-all";
      toggleAllBtn.textContent = allSeasonWatched ? "Tout décocher" : "Tout cocher";
      toggleAllBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        for (const ep of seasonEps) {
          const id = getEpisodeId(ep);
          if (allSeasonWatched) {
            watchedSet.delete(id);
          } else {
            watchedSet.add(id);
          }
        }
        saveWatched();
        updateGlobalProgress();
        renderSeasons();
      });

      const toggleAccordion = () => {
        if (openSeasons.has(seasonNum)) {
          openSeasons.delete(seasonNum);
        } else {
          openSeasons.add(seasonNum);
        }
        renderSeasons();
      };

      header.addEventListener("click", toggleAccordion);
      header.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleAccordion();
        }
      });

      header.append(left, toggleAllBtn);

      const body = document.createElement("div");
      body.className = "season-body";
      for (const ep of filteredEps) {
        body.appendChild(createEpisodeElement(ep));
      }

      card.append(header, body);
      frag.appendChild(card);
    }

    els.seasonsContainer.innerHTML = "";
    if (visibleSeasons === 0) {
      const empty = document.createElement("p");
      empty.className = "status-message";
      empty.textContent = "Aucun épisode ne correspond à votre recherche ou filtre.";
      els.seasonsContainer.appendChild(empty);
    } else {
      els.seasonsContainer.appendChild(frag);
    }
  }

  function exportProgress() {
    const payload = {
      app: "air-crash-tracker",
      version: 1,
      exportedAt: new Date().toISOString(),
      watched: [...watchedSet].sort()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `air-crash-tracker-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Exporté (${watchedSet.size} épisodes vus).`);
  }

  function importProgress(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const list = Array.isArray(parsed) ? parsed : parsed?.watched;
        if (!Array.isArray(list)) {
          throw new Error("Format JSON invalide");
        }
        const validIds = new Set(episodes.map(getEpisodeId));
        const imported = list.filter((id) => typeof id === "string" && validIds.has(id));
        watchedSet = new Set(imported);
        saveWatched();
        updateGlobalProgress();
        renderSeasons();
        showToast(`Import réussi : ${watchedSet.size} épisodes vus.`);
      } catch {
        showToast("Erreur : fichier JSON invalide.");
      } finally {
        els.importFile.value = "";
      }
    };
    reader.readAsText(file, "UTF-8");
  }

  function bindEvents() {
    els.themeToggle.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme");
      applyTheme(current === "light" ? "dark" : "light");
    });

    els.searchInput.addEventListener("input", () => {
      searchQuery = els.searchInput.value;
      els.clearSearch.classList.toggle("hidden", !searchQuery);
      renderSeasons();
    });

    els.clearSearch.addEventListener("click", () => {
      searchQuery = "";
      els.searchInput.value = "";
      els.clearSearch.classList.add("hidden");
      els.searchInput.focus();
      renderSeasons();
    });

    els.filterBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        currentFilter = btn.dataset.filter;
        els.filterBtns.forEach((b) => b.classList.toggle("active", b === btn));
        renderSeasons();
      });
    });

    els.exportBtn.addEventListener("click", exportProgress);
    els.importBtn.addEventListener("click", () => els.importFile.click());
    els.importFile.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (file) importProgress(file);
    });
  }

  async function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    try {
      await navigator.serviceWorker.register("./sw.js");
    } catch (err) {
      console.warn("Service Worker registration failed:", err);
    }
  }

  async function init() {
    initTheme();
    watchedSet = loadWatched();
    bindEvents();
    registerServiceWorker();

    try {
      const res = await fetch("./data/episodes.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      episodes = await res.json();
      updateGlobalProgress();
      renderSeasons();
    } catch (err) {
      els.seasonsContainer.innerHTML =
        '<p class="status-message">Impossible de charger data/episodes.json.</p>';
      console.error(err);
    }
  }

  init();
})();
