(() => {
  const STORAGE_WATCHED = "air_crash_watched_v1";
  const STORAGE_THEME = "air_crash_theme_v1";
  const OPENTUBEX_PACKAGE = "org.opentubex.app";
  const IS_ANDROID = /Android/i.test(navigator.userAgent);

  let episodes = [];
  let seasonsMap = new Map();
  let watchedSet = new Set();
  let currentFilter = "unwatched";
  let searchQuery = "";
  const openSeasons = new Set();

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

  function hideToast() {
    clearTimeout(toastTimer);
    els.toast.classList.remove("visible");
  }

  function showToast(message, action = null) {
    els.toast.textContent = "";
    const textSpan = document.createElement("span");
    textSpan.textContent = message;
    els.toast.appendChild(textSpan);

    if (action && typeof action.onClick === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toast-action";
      btn.textContent = action.label;
      btn.addEventListener("click", () => {
        hideToast();
        action.onClick();
      });
      els.toast.appendChild(btn);
    }

    els.toast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, action ? 4200 : 2600);
  }

  function safeGetStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeSetStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore storage errors (private mode / quota exceeded)
    }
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
      const raw = safeGetStorage(STORAGE_WATCHED);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed) : new Set();
    } catch {
      return new Set();
    }
  }

  function saveWatched() {
    safeSetStorage(STORAGE_WATCHED, JSON.stringify([...watchedSet]));
  }

  function applyTheme(theme) {
    const isLight = theme === "light";
    document.documentElement.setAttribute("data-theme", isLight ? "light" : "dark");
    els.themeToggle.querySelector(".theme-icon").textContent = isLight ? "🌙" : "☀️";
    els.metaThemeColor.setAttribute("content", isLight ? "#f1f5f9" : "#0b1120");
    safeSetStorage(STORAGE_THEME, isLight ? "light" : "dark");
  }

  function initTheme() {
    const saved = safeGetStorage(STORAGE_THEME) || "dark";
    applyTheme(saved);
  }

  function groupEpisodesBySeason(list) {
    const grouped = new Map();
    for (const ep of list) {
      if (!grouped.has(ep.saison)) grouped.set(ep.saison, []);
      grouped.get(ep.saison).push(ep);
    }
    return grouped;
  }

  function selectInitialOpenSeason() {
    openSeasons.clear();
    for (const [seasonNum, seasonEps] of seasonsMap.entries()) {
      const hasUnwatched = seasonEps.some((ep) => !watchedSet.has(getEpisodeId(ep)));
      if (hasUnwatched) {
        openSeasons.add(seasonNum);
        return;
      }
    }
    const firstSeason = seasonsMap.keys().next().value;
    if (firstSeason !== undefined) {
      openSeasons.add(firstSeason);
    }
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
      `${id} ${ep.titre_fr} ${ep.titre_en} ${ep.vol} ${ep.appareil} ${ep.date}`
    );
    return haystack.includes(q);
  }

  function buildOpenTubeXUrl(vfQuery, ytHref) {
    if (IS_ANDROID) {
      return (
        `intent://www.youtube.com/results?search_query=${encodeURIComponent(vfQuery)}` +
        `#Intent;scheme=https;action=android.intent.action.VIEW;` +
        `package=${OPENTUBEX_PACKAGE};` +
        `S.browser_fallback_url=${encodeURIComponent(ytHref)};end`
      );
    }
    return `opentubex://${ytHref}`;
  }

  function buildWatchLinks(ep) {
    const title = cleanTitleForSearch(ep.titre_fr);
    const vol = cleanFieldForSearch(ep.vol);
    const appareil = cleanFieldForSearch(ep.appareil);
    const parts = ["Air Crash", title];
    if (vol && !normalizeText(title).includes(normalizeText(vol))) {
      parts.push(vol);
    }
    if (appareil) {
      parts.push(appareil);
    }
    const vfQuery = `${parts.filter(Boolean).join(" ")} VF`;
    const ytHref = `https://www.youtube.com/results?search_query=${encodeURIComponent(vfQuery)}`;

    const items = [
      {
        label: "Dailymotion (VF)",
        className: "watch-link watch-link--dm",
        href: `https://www.dailymotion.com/search/${encodeURIComponent(vfQuery)}`,
        external: true
      },
      {
        label: "YouTube (VF)",
        className: "watch-link watch-link--yt",
        href: ytHref,
        external: true
      },
      {
        label: "OpenTubeX",
        className: "watch-link watch-link--otx",
        href: buildOpenTubeXUrl(vfQuery, ytHref),
        title: "Ouvrir la recherche YouTube directement dans OpenTubeX",
        external: false
      }
    ];

    const wrap = document.createElement("div");
    wrap.className = "ep-links";
    for (const item of items) {
      const a = document.createElement("a");
      a.className = item.className;
      a.href = item.href;
      if (item.title) a.title = item.title;
      if (item.external) {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
      a.textContent = item.label;
      wrap.appendChild(a);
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
      const markedWatched = cb.checked;
      if (markedWatched) {
        watchedSet.add(id);
      } else {
        watchedSet.delete(id);
      }
      saveWatched();
      updateGlobalProgress();
      renderSeasons();

      if (currentFilter === "unwatched" && markedWatched) {
        showToast(`${id} marqué comme vu`, {
          label: "Annuler",
          onClick: () => {
            watchedSet.delete(id);
            openSeasons.add(ep.saison);
            saveWatched();
            updateGlobalProgress();
            renderSeasons();
          }
        });
      }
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

  function getEmptyMessage() {
    if (searchQuery) {
      return "Aucun épisode ne correspond à votre recherche.";
    }
    if (currentFilter === "unwatched") {
      return "Tous les épisodes ont été vus !";
    }
    if (currentFilter === "watched") {
      return "Aucun épisode marqué comme vu pour le moment.";
    }
    return "Aucun épisode à afficher.";
  }

  function renderSeasons() {
    const frag = document.createDocumentFragment();
    let visibleSeasons = 0;

    for (const [seasonNum, seasonEps] of seasonsMap.entries()) {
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

      const triggerBtn = document.createElement("button");
      triggerBtn.type = "button";
      triggerBtn.className = "season-header-btn";
      triggerBtn.setAttribute("aria-expanded", String(isOpen));

      const chevron = document.createElement("span");
      chevron.className = "season-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevron.textContent = "▶";

      const title = document.createElement("h2");
      title.className = "season-title";
      title.textContent = `Saison ${seasonNum}`;

      const badge = document.createElement("span");
      badge.className = `season-badge${allSeasonWatched ? " complete" : ""}`;
      badge.textContent = `${watchedInSeason} / ${seasonEps.length} vus`;

      triggerBtn.append(chevron, title, badge);
      triggerBtn.addEventListener("click", () => {
        if (openSeasons.has(seasonNum)) {
          openSeasons.delete(seasonNum);
        } else {
          openSeasons.add(seasonNum);
        }
        renderSeasons();
      });

      const toggleAllBtn = document.createElement("button");
      toggleAllBtn.type = "button";
      toggleAllBtn.className = "season-toggle-all";
      toggleAllBtn.textContent = allSeasonWatched ? "Tout décocher" : "Tout cocher";
      toggleAllBtn.addEventListener("click", () => {
        const previousState = seasonEps.map((ep) => {
          const id = getEpisodeId(ep);
          return [id, watchedSet.has(id)];
        });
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

        if (!allSeasonWatched && currentFilter === "unwatched") {
          showToast(`Saison ${seasonNum} marquée comme vue`, {
            label: "Annuler",
            onClick: () => {
              for (const [id, wasWatched] of previousState) {
                if (wasWatched) watchedSet.add(id);
                else watchedSet.delete(id);
              }
              openSeasons.add(seasonNum);
              saveWatched();
              updateGlobalProgress();
              renderSeasons();
            }
          });
        }
      });

      header.append(triggerBtn, toggleAllBtn);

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
      empty.textContent = getEmptyMessage();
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
    setTimeout(() => URL.revokeObjectURL(url), 1000);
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
        if (list.length > 0 && imported.length === 0) {
          showToast("Erreur : aucun identifiant d'épisode valide trouvé.");
          return;
        }
        watchedSet = new Set(imported);
        saveWatched();
        selectInitialOpenSeason();
        updateGlobalProgress();
        renderSeasons();
        showToast(`Import réussi : ${watchedSet.size} épisodes vus.`);
      } catch {
        showToast("Erreur : fichier JSON invalide.");
      } finally {
        els.importFile.value = "";
      }
    };
    reader.onerror = () => {
      els.importFile.value = "";
      showToast("Erreur : impossible de lire le fichier.");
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
        els.filterBtns.forEach((b) => {
          const isActive = b === btn;
          b.classList.toggle("active", isActive);
          b.setAttribute("aria-pressed", String(isActive));
        });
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
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });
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
      seasonsMap = groupEpisodesBySeason(episodes);
      selectInitialOpenSeason();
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
