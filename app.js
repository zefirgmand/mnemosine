/**
 * Objetivo de este archivo: Controlar toda la lógica interactiva de la interfaz web
 * de Mnemosine (navegación, renderizado KaTeX, Arena de Práctica con 4 modos de respuesta,
 * cronómetro con pausa por foco, detección de hipercorrección, Mapa Sonar SVG interactivo,
 * Entrada Rápida y Bandeja opcional de sugerencias desde barcos).
 */

const AppState = {
  runtimeMode: "desktop", // 'desktop' | 'offline'
  syncStatus: null,
  view: "hoy",
  energy: "normal", // 'normal' | 'cansado'
  typeFilter: "all", // 'all' | 'formula' | 'teoria'
  subjectFilter: "",
  temaFilter: "",
  dashboard: null,
  atoms: [],
  suggestions: [],
  mapMode: "grafo",
  onlyLeeches: false,
  selectedNodeId: null,
  formType: "formula",
  formImagePath: "",
  formOcclusions: [],
  selectedSuggestionIds: new Set(),
  // Estado de sesión activa en la Arena
  session: {
    active: false,
    type: "5min",
    recommendedWakeful: false,
    queue: [],
    index: 0,
    mode: "bloques", // 'bloques' | 'papel' | 'teclado' | 'voz'
    userPinnedMode: null,
    lastGradeMeta: null,
    confidence: "dudo",
    revealed: false,
    graded: false,
    clozeIndex: 0,
    selectedChip: null,
    activeChallenge: null,
    selectedChoiceIdx: null,
    assemblyPicked: [],
    typedAnswer: "",
    voiceTranscript: "",
    voiceRec: null,
    voiceRecording: false,
    voiceRestartTimer: null,
    stats: { total: 0, correct: 0, hypercorrections: 0, totalMs: 0 },
    // Cronómetro con pausa automática al perder el foco
    elapsedMs: 0,
    lastTick: null,
    timerId: null,
    paused: false,
  },
  wakefulTimerId: null,
};

const SYMBOL_GROUPS = [
  {
    label: "Operadores",
    items: [
      ["Σ", "Sumatorio"],
      ["∫", "Integral"],
      ["∂", "Derivada parcial"],
      ["√", "Raíz cuadrada"],
      ["·", "Multiplicación (punto medio)"],
      ["×", "Multiplicación (por)"],
      ["÷", "División"],
      ["±", "Más-menos"],
      ["∓", "Menos-más"],
      ["−", "Signo menos"],
      ["+", "Signo más"],
      ["/", "Barra de fracción"],
      ["(", "Paréntesis izquierdo"],
      [")", "Paréntesis derecho"],
    ],
  },
  {
    label: "Naval / Griegas",
    items: [
      ["∇", "Volumen de carena (nabla)"],
      ["Δ", "Desplazamiento / Incremento (Delta)"],
      ["δ", "Variación pequeña (delta)"],
      ["γ", "Peso específico (gamma)"],
      ["⊗", "Cuaderna maestra"],
      ["θ", "Ángulo de escora / asiento (theta)"],
      ["φ", "Ángulo / fase (phi)"],
      ["°", "Grados"],
      ["ρ", "Densidad (rho)"],
      ["μ", "Viscosidad dinámica (mu)"],
      ["ν", "Viscosidad cinemática (nu)"],
      ["λ", "Factor de fricción / lambda"],
      ["ε", "Rugosidad relativa / deformación (épsilon)"],
      ["η", "Rendimiento (eta)"],
      ["π", "Pi"],
      ["α", "Alfa"],
      ["β", "Beta"],
      ["σ", "Tensión normal / sigma"],
      ["τ", "Tensión cortante / tau"],
      ["ω", "Velocidad angular (omega)"],
      ["Ω", "Ohmio (Omega)"],
      ["q̇", "Generación interna de calor (q punto)"],
      ["∞", "Infinito"],
    ],
  },
  {
    label: "Relaciones",
    items: [
      ["→", "Flecha / tiende a"],
      ["⇒", "Implica"],
      ["≈", "Aproximadamente igual"],
      ["∝", "Proporcional a"],
      ["≥", "Mayor o igual"],
      ["≤", "Menor o igual"],
      ["≠", "Distinto de"],
      ["≪", "Mucho menor que"],
      ["≫", "Mucho mayor que"],
    ],
  },
  {
    label: "Índices",
    items: [
      ["¹", "Superíndice 1"],
      ["²", "Al cuadrado"],
      ["³", "Al cubo"],
      ["⁴", "A la cuarta"],
      ["⁻¹", "Inverso (^-1)"],
      ["₀", "Subíndice 0 (virtual / inicial)"],
      ["₁", "Subíndice 1 (real / nuevo)"],
      ["₂", "Subíndice 2"],
    ],
  },
];

/* ==================== UTILIDADES API Y KATEX ==================== */
async function detectRuntimeMode() {
  const host = window.location.hostname;
  // Si se abre desde HTTPS externo (GitHub Pages) o archivo local, entra directo en modo offline/PWA
  if (
    window.location.protocol === "file:" ||
    (host && host !== "127.0.0.1" && host !== "localhost" && !/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(host))
  ) {
    AppState.runtimeMode = "offline";
    return "offline";
  }
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 1200);
    const res = await fetch("/api/ping", { signal: ctrl.signal, cache: "no-store" });
    clearTimeout(tid);
    if (res.ok) {
      AppState.runtimeMode = "desktop";
      return "desktop";
    }
  } catch (_) {
    // PC apagado o sin servidor local
  }
  AppState.runtimeMode = "offline";
  return "offline";
}

async function api(path, options = {}) {
  if (AppState.runtimeMode === "offline" && window.MnemosineOfflineStore) {
    return window.MnemosineOfflineStore.handleLocalApi(path, options);
  }
  try {
    const res = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Error HTTP ${res.status}`);
    }
    return data;
  } catch (err) {
    // Si el servidor local dejó de responder (p. ej. PC apagado), conmutar suavemente a offline
    if (
      window.MnemosineOfflineStore &&
      !path.startsWith("/api/sync/") &&
      (err instanceof TypeError || /Failed to fetch|NetworkError/i.test(String(err.message || "")))
    ) {
      AppState.runtimeMode = "offline";
      return window.MnemosineOfflineStore.handleLocalApi(path, options);
    }
    throw err;
  }
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 3000);
}

function fallbackFormatLatex(tex) {
  return String(tex || "")
    .replace(/\\d?frac\{([^}]+)\}\{([^}]+)\}/g, "($1) / ($2)")
    .replace(/\\cdot/g, "·")
    .replace(/\\times/g, "×")
    .replace(/\\div/g, "÷")
    .replace(/\\pm/g, "±")
    .replace(/\\mp/g, "∓")
    .replace(/\\nabla/g, "∇")
    .replace(/\\Delta/g, "Δ")
    .replace(/\\delta/g, "δ")
    .replace(/\\gamma/g, "γ")
    .replace(/\\otimes/g, "⊗")
    .replace(/\\theta/g, "θ")
    .replace(/\\varphi|\\phi/g, "φ")
    .replace(/\\alpha/g, "α")
    .replace(/\\beta/g, "β")
    .replace(/\\rho/g, "ρ")
    .replace(/\\mu/g, "μ")
    .replace(/\\nu/g, "ν")
    .replace(/\\lambda/g, "λ")
    .replace(/\\varepsilon|\\epsilon/g, "ε")
    .replace(/\\eta/g, "η")
    .replace(/\\pi/g, "π")
    .replace(/\\sigma/g, "σ")
    .replace(/\\tau/g, "τ")
    .replace(/\\omega/g, "ω")
    .replace(/\\Omega/g, "Ω")
    .replace(/\\sum/g, "Σ")
    .replace(/\\int/g, "∫")
    .replace(/\\partial/g, "∂")
    .replace(/\\sqrt/g, "√")
    .replace(/\\infty/g, "∞")
    .replace(/\\rightarrow|\\to/g, "→")
    .replace(/\\Rightarrow/g, "⇒")
    .replace(/\\approx/g, "≈")
    .replace(/\\propto/g, "∝")
    .replace(/\\geq|\\ge/g, "≥")
    .replace(/\\leq|\\le/g, "≤")
    .replace(/\\neq|\\ne/g, "≠")
    .replace(/\\ll/g, "≪")
    .replace(/\\gg/g, "≫")
    .replace(/[{}]/g, "");
}

function renderMath(el, tex, displayMode = false) {
  if (!el) return;
  const text = String(tex || "").trim();
  if (!text) {
    el.textContent = "—";
    return;
  }
  if (window.katex && typeof window.katex.render === "function") {
    try {
      window.katex.render(text, el, { throwOnError: false, displayMode });
      return;
    } catch (_) {
      // Fallback limpio abajo
    }
  }
  el.textContent = fallbackFormatLatex(text);
}

function looksLikeLatex(text, type) {
  if (type === "formula") return true;
  return /\\(frac|dfrac|cdot|nabla|Delta|gamma|otimes|sum|int)|[_^]/.test(text || "");
}

function renderLiveFormulaPreview(el, rawText, atomType) {
  if (!el) return;
  const val = String(rawText || "").trim();
  if (!val) {
    el.textContent = "—";
    return;
  }
  if (atomType === "formula" && window.MnemosineEvaluator?.unicodeToLatexPreview) {
    const tex = window.MnemosineEvaluator.unicodeToLatexPreview(val);
    renderMath(el, tex);
    return;
  }
  if (looksLikeLatex(val, atomType)) {
    renderMath(el, val);
  } else {
    el.textContent = val;
  }
}

function mountSymbolPalette(palEl, inpEl, onInsert) {
  if (!palEl || !inpEl) return;
  palEl.innerHTML = "";
  SYMBOL_GROUPS.forEach((group) => {
    const row = document.createElement("div");
    row.className = "symbol-group-row";

    const lbl = document.createElement("span");
    lbl.className = "symbol-group-label";
    lbl.textContent = group.label;
    row.appendChild(lbl);

    const btns = document.createElement("div");
    btns.className = "symbol-group-btns";

    group.items.forEach(([sym, desc]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sym-btn";
      b.textContent = sym;
      b.title = desc;
      b.setAttribute("aria-label", desc);
      b.addEventListener("click", () => {
        const start = inpEl.selectionStart ?? inpEl.value.length;
        const end = inpEl.selectionEnd ?? inpEl.value.length;
        inpEl.value = inpEl.value.slice(0, start) + sym + inpEl.value.slice(end);
        inpEl.focus();
        inpEl.setSelectionRange(start + sym.length, start + sym.length);
        if (typeof onInsert === "function") onInsert(inpEl.value);
      });
      btns.appendChild(b);
    });

    row.appendChild(btns);
    palEl.appendChild(row);
  });
}

function formatTime(ms) {
  const sec = Math.floor(ms / 1000);
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function naturalTopicRank(tema) {
  const s = String(tema || "").trim();
  const low = s.toLowerCase();
  if (!s || low === "general") return [2, 9999, low];
  const m = s.match(/(\d+)/);
  if (m) return [0, Number(m[1]), low];
  return [1, 0, low];
}

function compareTopics(a, b) {
  const ka = naturalTopicRank(a);
  const kb = naturalTopicRank(b);
  if (ka[0] !== kb[0]) return ka[0] - kb[0];
  if (ka[1] !== kb[1]) return ka[1] - kb[1];
  return ka[2].localeCompare(kb[2], "es");
}

/* ==================== NAVEGACIÓN Y CARGA INICIAL ==================== */
function switchView(viewName) {
  AppState.view = viewName;
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
  const target = document.getElementById(`view-${viewName}`);
  const navBtn = document.querySelector(`.nav-item[data-view="${viewName}"]`);
  if (target) target.classList.add("active");
  if (navBtn) navBtn.classList.add("active");

  document.body.classList.toggle("focus-mode", viewName === "arena" && AppState.session.active);

  if (viewName === "hoy") refreshDashboard();
  if (viewName === "biblioteca") refreshAtoms().then(renderBibliotecaView);
  if (viewName === "sonar") refreshDashboard().then(() => renderSonarView());
  if (viewName === "entrada") {
    refreshSuggestions();
    populateSubjectDatalist();
  }
}

async function refreshDashboard() {
  try {
    const data = await api("/api/dashboard");
    AppState.dashboard = data;
    renderDashboard(data);
    if (AppState.view === "sonar") renderSonarView();
  } catch (err) {
    showToast(err.message);
  }
}

async function refreshAtoms() {
  const data = await api("/api/atoms");
  AppState.atoms = data.atoms || [];
  const badge = document.getElementById("nav-atoms-badge");
  if (badge) badge.textContent = String(AppState.atoms.length);
  populateBibSubjectFilter();
  return AppState.atoms;
}

async function refreshSuggestions() {
  try {
    const data = await api("/api/suggestions");
    AppState.suggestions = data.sugerencias || [];
    renderSuggestions();
    updateInboxBadges(AppState.suggestions.length);
  } catch (_) {
    // Silencioso si barcos no está accesible
  }
}

function updateInboxBadges(count) {
  const hoyCount = document.getElementById("hoy-inbox-count");
  const navBadge = document.getElementById("nav-sug-badge");
  if (hoyCount) hoyCount.textContent = String(count);
  if (navBadge) {
    navBadge.textContent = String(count);
    navBadge.classList.toggle("hidden", count === 0);
  }
}

/* ==================== VISTA 1: HOY ==================== */
function buildSparklineSVG(pct) {
  const base = Math.max(20, pct || 50);
  const pts = [
    Math.max(10, base - 16),
    Math.max(10, base - 9),
    Math.max(10, base - 12),
    Math.max(10, base - 4),
    Math.max(10, base - 2),
    base,
  ];
  const coords = pts.map((v, i) => `${i * 15},${30 - (v / 100) * 26}`).join(" ");
  return `
    <svg width="78" height="32" viewBox="0 0 78 32" aria-hidden="true">
      <polyline fill="none" stroke="#22D3EE" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${coords}" />
      <circle cx="75" cy="${30 - (base / 100) * 26}" r="2.6" fill="#22D3EE" />
    </svg>`;
}

function renderDashboard(d) {
  document.getElementById("kpi-retention").textContent = d.total_atoms ? `${d.global_retention_pct}%` : "—";
  document.getElementById("kpi-due").textContent = String(d.total_due);
  document.getElementById("kpi-days").textContent = String(d.active_days_count);
  document.getElementById("kpi-atoms").textContent = String(d.total_atoms);
  updateInboxBadges(d.suggestions_count || 0);

  const sub = document.getElementById("hoy-subtitle");
  sub.textContent = d.barcos_disponible
    ? `Motor FSRS activo · sincronizado en solo-lectura con barcos (${d.sessions_completed} sesiones)`
    : `Motor FSRS activo · modo autónomo local (${d.sessions_completed} sesiones)`;

  populateSessionScopeFilters(d.subjects || []);
  renderRecommendation(d.recommendation);

  const list = document.getElementById("subjects-list");
  if (!d.subjects || d.subjects.length === 0) {
    list.innerHTML = `<div class="glass-card" style="padding:20px;color:var(--text-soft)">Aún no hay asignaturas. Crea tu primer átomo en <strong>Entrada</strong>.</div>`;
    return;
  }

  list.innerHTML = d.subjects
    .map((s) => {
      const pct = s.atoms_total > 0 ? s.retention_pct : 0;
      const barColor =
        s.atoms_total === 0 ? "indigo" : pct >= 85 ? "aqua" : pct >= 70 ? "cyan" : "coral";
      const daysTxt =
        s.dias_restantes !== null && s.dias_restantes !== undefined
          ? (s.dias_restantes >= 0 ? `Examen en ${s.dias_restantes} d` : "Examen pasado")
          : "Sin fecha en Agenda";
      const barcosAct = s.ultima_actividad_barcos
        ? `· Diario: ${s.ultima_actividad_barcos}`
        : "";
      const temarioTxt =
        s.temario_progress !== null && s.temario_progress !== undefined
          ? `· Temario (Botellitas): ${Number(s.temario_progress).toFixed(1)}%`
          : "";

      return `
        <div class="glass-card subject-row">
          <div>
            <div class="subject-title">${escapeHtml(s.asignatura)}</div>
            <div class="subject-meta">
              <span class="mono">${escapeHtml(daysTxt)}</span>
              <span>· ${s.atoms_total} átomos (${s.atoms_due} pend.)</span>
              <span class="mono">${escapeHtml(temarioTxt)}</span>
              <span>${escapeHtml(barcosAct)}</span>
            </div>
          </div>
          <div>
            <div class="bar-track">
              <div class="bar-fill ${barColor}" style="width: ${Math.max(4, pct)}%"></div>
            </div>
          </div>
          <div class="sparkline-box" title="Retención estimada hoy por FSRS sobre los átomos cargados en esta asignatura (no es el porcentaje de temario total)">
            ${buildSparklineSVG(pct)}
            <div class="ret-label-wrap">
              <span class="mono ${barColor}" style="font-weight:600">${s.atoms_total ? pct + "%" : "—"}</span>
              <span class="ret-caption">${s.atoms_total ? "Retención est." : "Sin átomos"}</span>
            </div>
          </div>
          <div>
            <button class="pill-btn ${s.atoms_total ? "" : "hidden"}" data-train-subject="${escapeHtml(s.asignatura)}">Entrenar</button>
          </div>
          ${
            s.temas && s.temas.length > 0
              ? `<div class="tema-chips-row">
                  ${s.temas
                    .map(
                      (t) =>
                        `<button class="pill-btn subtle" data-train-subj="${escapeHtml(s.asignatura)}" data-train-tema="${escapeHtml(t.tema)}" title="Entrenar solo este tema">▸ ${escapeHtml(t.tema)} <span class="mono">(${t.atoms_total})</span></button>`
                    )
                    .join("")}
                </div>`
              : ""
          }
        </div>
      `;
    })
    .join("");

  list.querySelectorAll("[data-train-subject]").forEach((btn) => {
    btn.addEventListener("click", () => startSession("5min", btn.dataset.trainSubject, null, null));
  });
  list.querySelectorAll("[data-train-tema]").forEach((btn) => {
    btn.addEventListener("click", () =>
      startSession("5min", btn.dataset.trainSubj, null, btn.dataset.trainTema)
    );
  });
}

/* ==================== VISTA 2: ARENA DE PRÁCTICA ==================== */
function stopChallengeTimer() {
  if (AppState.session.timerId) {
    clearInterval(AppState.session.timerId);
    AppState.session.timerId = null;
  }
}

function startChallengeTimer() {
  stopChallengeTimer();
  AppState.session.elapsedMs = 0;
  AppState.session.lastTick = Date.now();
  AppState.session.paused = false;
  document.getElementById("arena-timer").textContent = "00:00";

  AppState.session.timerId = setInterval(() => {
    if (AppState.session.paused || !AppState.session.active || AppState.session.revealed) return;
    const now = Date.now();
    const delta = Math.min(2000, now - (AppState.session.lastTick || now));
    AppState.session.lastTick = now;
    // Tope de 120s para no distorsionar métricas si se queda abierto
    AppState.session.elapsedMs = Math.min(120000, AppState.session.elapsedMs + delta);
    document.getElementById("arena-timer").textContent = formatTime(AppState.session.elapsedMs);
  }, 400);
}

// Pausar cronómetro automáticamente al perder el foco de la pestaña
document.addEventListener("visibilitychange", () => {
  if (!AppState.session.active) return;
  if (document.hidden) {
    AppState.session.paused = true;
  } else {
    AppState.session.paused = false;
    AppState.session.lastTick = Date.now();
  }
});

function populateSessionScopeFilters(subjects) {
  const activeSubjects = (subjects || []).filter((s) => s.atoms_total > 0);
  const subjNames = activeSubjects.map((s) => s.asignatura);

  if (AppState.subjectFilter && !subjNames.includes(AppState.subjectFilter)) {
    AppState.subjectFilter = "";
    AppState.temaFilter = "";
  }

  ["hoy-subject-filter", "arena-subject-filter"].forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML =
      `<option value="">Todas las asignaturas</option>` +
      subjNames.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("");
    sel.value = AppState.subjectFilter;
  });

  const temaSet = new Set();
  activeSubjects.forEach((s) => {
    if (!AppState.subjectFilter || s.asignatura === AppState.subjectFilter) {
      (s.temas || []).forEach((t) => temaSet.add(t.tema));
    }
  });
  const temaList = Array.from(temaSet).sort(compareTopics);
  if (AppState.temaFilter && !temaList.includes(AppState.temaFilter)) {
    AppState.temaFilter = "";
  }

  ["hoy-tema-filter", "arena-tema-filter"].forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML =
      `<option value="">Todos los temas</option>` +
      temaList.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
    sel.value = AppState.temaFilter;
  });
}

function renderRecommendation(rec) {
  const containers = [
    document.getElementById("hoy-recommendation"),
    document.getElementById("arena-recommendation"),
  ].filter(Boolean);

  containers.forEach((box) => {
    if (!rec) {
      box.classList.add("hidden");
      box.innerHTML = "";
      return;
    }
    box.classList.remove("hidden");
    box.innerHTML = `
      <div class="rec-info">
        <span class="rec-badge">★ Recomendación para hoy</span>
        <div class="rec-title">${escapeHtml(rec.asignatura)} · <strong>${escapeHtml(rec.tema)}</strong></div>
        <div class="rec-meta">${escapeHtml(rec.motivo)} · <span class="mono">${escapeHtml(rec.tipo_label)}</span></div>
      </div>
      <button type="button" class="btn primary glow rec-go-btn">▶ Seguir recomendación</button>
    `;
    box.querySelector(".rec-go-btn")?.addEventListener("click", () => {
      AppState.subjectFilter = rec.asignatura;
      AppState.temaFilter = rec.tema;
      AppState.typeFilter = rec.tipo || "all";
      document.querySelectorAll("[data-type-filter]").forEach((x) =>
        x.classList.toggle("active", x.dataset.typeFilter === AppState.typeFilter)
      );
      populateSessionScopeFilters(AppState.dashboard?.subjects || []);
      startSession(rec.session_type || "5min", rec.asignatura, null, rec.tema, AppState.typeFilter);
    });
  });
}

async function startSession(sessionType = "5min", asignatura = undefined, atomId = null, tema = undefined, tipoOverride = undefined) {
  const effSubj = asignatura === undefined ? (AppState.subjectFilter || null) : asignatura;
  const effTema = tema === undefined ? (AppState.temaFilter || null) : tema;
  const effTipo = tipoOverride === undefined ? AppState.typeFilter : tipoOverride;
  try {
    const data = await api("/api/session/start", {
      method: "POST",
      body: JSON.stringify({
        session_type: sessionType,
        asignatura: effSubj,
        atom_id: atomId,
        tema: effTema,
        tipo: effTipo,
      }),
    });
    if (!data.items || data.items.length === 0) {
      const filterMsg =
        effTipo === "formula"
          ? "No hay fórmulas disponibles para esta selección."
          : effTipo === "teoria"
          ? "No hay conceptos teóricos disponibles para esta selección."
          : "No hay átomos disponibles para esta selección. Añade uno en Entrada.";
      showToast(filterMsg);
      if (effTipo === "all" && !effSubj && !effTema) switchView("entrada");
      return;
    }

    AppState.session.active = true;
    AppState.session.type = sessionType;
    AppState.session.recommendedWakeful = Boolean(data.recommended_wakeful_rest);
    AppState.session.queue = data.items;
    AppState.session.index = 0;
    AppState.session.userPinnedMode = null;
    AppState.session.lastGradeMeta = null;
    AppState.session.stats = { total: 0, correct: 0, hypercorrections: 0, totalMs: 0 };

    switchView("arena");
    document.getElementById("arena-empty").classList.add("hidden");
    document.getElementById("arena-complete").classList.add("hidden");
    document.getElementById("arena-stage").classList.remove("hidden");
    document.getElementById("btn-close-session").classList.remove("hidden");
    renderCurrentChallenge();
  } catch (err) {
    showToast(err.message);
  }
}

function closeSession() {
  stopVoiceRecognition();
  stopChallengeTimer();
  clearInterval(AppState.wakefulTimerId);
  AppState.session.active = false;
  AppState.session.queue = [];
  AppState.session.index = 0;
  document.body.classList.remove("focus-mode");
  document.getElementById("btn-close-session").classList.add("hidden");
  document.getElementById("arena-stage").classList.add("hidden");
  document.getElementById("arena-complete").classList.add("hidden");
  document.getElementById("arena-empty").classList.remove("hidden");
  document.getElementById("arena-progress").style.width = "0%";
  document.getElementById("arena-context-tag").textContent = "Listo para entrenar";
  document.getElementById("arena-timer").textContent = "00:00";
  switchView("hoy");
  showToast("Sesión cerrada.");
}

function getCurrentAtom() {
  return AppState.session.queue[AppState.session.index] || null;
}

function phaseLabel(phase) {
  const map = {
    1: "Fase 1 · Anclaje",
    2: "Fase 2 · Cloze rotativo",
    3: "Fase 3 · Reconstrucción",
    4: "Fase 4 · Discriminación",
  };
  return map[phase] || "Fase 1 · Anclaje";
}

function chooseBestModeForAtom(atom, pinnedMode) {
  const hasInteractiveBlocks = Boolean((atom.bloques && atom.bloques.length > 0) || atom.imagen_path);
  if (pinnedMode) {
    if (pinnedMode === "bloques" && !hasInteractiveBlocks) return "teclado";
    if (pinnedMode === "montar" && (!window.MnemosineChallenges || !window.MnemosineChallenges.buildAssemblyChallenge(atom))) {
      return "teclado";
    }
    return pinnedMode;
  }
  if (window.MnemosineChallenges && typeof window.MnemosineChallenges.pickAdaptiveMode === "function") {
    return window.MnemosineChallenges.pickAdaptiveMode(atom, AppState.atoms);
  }
  const phase = atom.memory?.phase || 1;
  if (atom.tipo === "formula" && hasInteractiveBlocks && phase <= 2) {
    return "bloques";
  }
  return "teclado";
}

function renderCurrentChallenge() {
  stopVoiceRecognition();
  const atom = getCurrentAtom();
  if (!atom) {
    finishSession();
    return;
  }

  const s = AppState.session;
  s.revealed = false;
  s.graded = false;
  s.lastGradeMeta = null;
  s.selectedChip = null;
  s.activeChallenge = null;
  s.selectedChoiceIdx = null;
  s.assemblyPicked = [];
  s.typedAnswer = "";
  s.voiceTranscript = "";
  s.confidence = "dudo";
  s.mode = chooseBestModeForAtom(atom, s.userPinnedMode);
  document.getElementById("arena-quick-edit")?.classList.add("hidden");

  // Rotar hueco en modo Bloques (anti-overfitting)
  const blocks = atom.bloques || [];
  const meaningfulIndices = blocks
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => !["\\cdot", "/", "+", "-", "="].includes(b));
  if (meaningfulIndices.length > 0) {
    const pick = meaningfulIndices[Math.floor(Math.random() * meaningfulIndices.length)];
    s.clozeIndex = pick.i;
  } else {
    s.clozeIndex = 0;
  }

  const pct = Math.round((s.index / s.queue.length) * 100);
  document.getElementById("arena-progress").style.width = `${pct}%`;
  const phase = atom.memory?.phase || 1;
  document.getElementById("arena-context-tag").textContent =
    `${atom.asignatura} · ${phaseLabel(phase)} (${s.index + 1}/${s.queue.length})`;
  document.getElementById("challenge-type-badge").textContent =
    atom.tipo.charAt(0).toUpperCase() + atom.tipo.slice(1);
  document.getElementById("challenge-title").textContent = atom.titulo;

  const promptEl = document.getElementById("challenge-prompt");
  promptEl.textContent =
    atom.pregunta_base ||
    (atom.tipo === "formula"
      ? `Recupera y verifica la expresión de ${atom.titulo}`
      : `Explica con tus palabras y términos clave: ${atom.titulo}`);

  // Reset UI pista y feedback
  const hintBox = document.getElementById("hint-box");
  hintBox.classList.add("hidden");
  const hintParts = [];
  if (atom.intuicion_breve) hintParts.push(`<strong>Intuición:</strong> ${escapeHtml(atom.intuicion_breve)}`);
  if (atom.unidades) hintParts.push(`<strong>Unidades:</strong> <span class="mono">${escapeHtml(atom.unidades)}</span>`);
  if (atom.mnemotecnia) hintParts.push(`<strong>Regla:</strong> ${escapeHtml(atom.mnemotecnia)}`);
  hintBox.innerHTML = hintParts.join("<br>") || "Sin pista adicional registrada.";

  document.getElementById("feedback-panel").classList.add("hidden");
  document.getElementById("arena-actions-pre").classList.remove("hidden");
  document.getElementById("rating-row").classList.remove("hidden");
  document.getElementById("post-grade-bar").classList.add("hidden");

  syncConfidenceButtons();
  syncModeButtons();
  renderResponseMode(atom);
  startChallengeTimer();
}

function syncConfidenceButtons() {
  document.querySelectorAll(".conf-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.conf === AppState.session.confidence);
  });
}

function syncModeButtons() {
  document.querySelectorAll(".mode-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === AppState.session.mode);
  });
}

function buildOcclusionImageHTML(atom, revealed = false) {
  if (!atom.imagen_path) return "";
  const url = `/data/images/${encodeURIComponent(atom.imagen_path)}`;
  const occs = atom.oclusiones || [];
  if (!revealed && occs.length === 0) {
    return `<div class="paper-box"><strong>Captura oculta</strong><br>Intenta recordar o escribir la fórmula/esquema antes de pulsar <strong>Confirmar</strong>.</div>`;
  }
  const boxes = occs
    .map((o, i) => {
      const cls = revealed ? "occ-rect revealed-rect" : "occ-rect";
      return `<div class="${cls}" style="left:${o.x * 100}%;top:${o.y * 100}%;width:${o.w * 100}%;height:${o.h * 100}%">${revealed ? "" : `?${i + 1}`}</div>`;
    })
    .join("");
  return `<div class="arena-img-stage"><img src="${url}" alt="${escapeHtml(atom.titulo)}" />${boxes}</div>`;
}

function renderResponseMode(atom) {
  const area = document.getElementById("response-area");
  const mode = AppState.session.mode;
  const promptEl = document.getElementById("challenge-prompt");
  const defaultPrompt =
    atom.pregunta_base ||
    (atom.tipo === "formula"
      ? `Recupera y verifica la expresión de ${atom.titulo}`
      : `Explica con tus palabras y términos clave: ${atom.titulo}`);
  if (promptEl) promptEl.textContent = defaultPrompt;

  AppState.session.activeChallenge = null;
  AppState.session.selectedChoiceIdx = null;
  AppState.session.assemblyPicked = [];

  if (mode === "intruso" && window.MnemosineChallenges) {
    const ch = window.MnemosineChallenges.buildIntruderChallenge(atom, AppState.atoms);
    if (!ch) {
      area.innerHTML = `<div class="paper-box">No hay suficientes fórmulas hermanas en este tema para generar un intruso. Prueba <strong>Montar</strong> o <strong>Escribir</strong>.</div>`;
      return;
    }
    AppState.session.activeChallenge = ch;
    if (promptEl) promptEl.textContent = ch.prompt;
    const isConcept = ch.options.some((o) => o.tipo !== "formula");
    area.innerHTML = `<div class="choice-grid ${isConcept ? "single-col" : ""}" id="choice-grid"></div>`;
    const grid = document.getElementById("choice-grid");
    ch.options.forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-card";
      btn.dataset.choiceIdx = String(idx);
      btn.innerHTML = `
        <div class="choice-card-head">
          <span>${escapeHtml(opt.titulo)}</span>
          <span class="mono">#${idx + 1}</span>
        </div>
        <div class="choice-card-body"></div>`;
      const bodyEl = btn.querySelector(".choice-card-body");
      if (looksLikeLatex(opt.content, opt.tipo)) renderMath(bodyEl, opt.content);
      else bodyEl.textContent = opt.content;
      btn.addEventListener("click", () => {
        if (AppState.session.revealed) return;
        AppState.session.selectedChoiceIdx = idx;
        grid.querySelectorAll(".choice-card").forEach((c) => c.classList.remove("selected"));
        btn.classList.add("selected");
      });
      grid.appendChild(btn);
    });
    return;
  }

  if (mode === "herramienta" && window.MnemosineChallenges) {
    const ch = window.MnemosineChallenges.buildToolChoiceChallenge(atom, AppState.atoms);
    if (!ch) {
      area.innerHTML = `<div class="paper-box">Se necesitan al menos 3 átomos en el catálogo para el modo Elegir herramienta.</div>`;
      return;
    }
    AppState.session.activeChallenge = ch;
    if (promptEl) promptEl.textContent = ch.prompt;
    const isConcept = ch.options.some((o) => o.tipo !== "formula");
    area.innerHTML = `<div class="choice-grid ${isConcept ? "single-col" : ""}" id="choice-grid"></div>`;
    const grid = document.getElementById("choice-grid");
    ch.options.forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-card";
      btn.dataset.choiceIdx = String(idx);
      btn.innerHTML = `
        <div class="choice-card-head">
          <span>Opción ${idx + 1}</span>
        </div>
        <div class="choice-card-body"></div>`;
      const bodyEl = btn.querySelector(".choice-card-body");
      if (looksLikeLatex(opt.content, opt.tipo)) renderMath(bodyEl, opt.content);
      else bodyEl.textContent = opt.content;
      btn.addEventListener("click", () => {
        if (AppState.session.revealed) return;
        AppState.session.selectedChoiceIdx = idx;
        grid.querySelectorAll(".choice-card").forEach((c) => c.classList.remove("selected"));
        btn.classList.add("selected");
      });
      grid.appendChild(btn);
    });
    return;
  }

  if (mode === "fisica" && window.MnemosineChallenges) {
    const ch = window.MnemosineChallenges.buildPhysicsChallenge(atom, AppState.atoms);
    if (!ch) {
      area.innerHTML = `<div class="paper-box">Este átomo no tiene todavía unidades, potencias o intuición para reto físico. Prueba <strong>Montar</strong> o <strong>Escribir</strong>.</div>`;
      return;
    }
    AppState.session.activeChallenge = ch;
    if (promptEl) promptEl.textContent = ch.prompt;
    const singleCol = ch.subtype === "intuicion";
    area.innerHTML = `<div class="choice-grid ${singleCol ? "single-col" : ""}" id="choice-grid"></div>`;
    const grid = document.getElementById("choice-grid");
    ch.options.forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-card";
      btn.dataset.choiceIdx = String(idx);
      btn.innerHTML = `<div class="choice-card-body" style="font-size:${singleCol ? "13.5px;text-align:left" : "15px"}">${escapeHtml(opt.label)}</div>`;
      btn.addEventListener("click", () => {
        if (AppState.session.revealed) return;
        AppState.session.selectedChoiceIdx = idx;
        grid.querySelectorAll(".choice-card").forEach((c) => c.classList.remove("selected"));
        btn.classList.add("selected");
      });
      grid.appendChild(btn);
    });
    return;
  }

  if (mode === "montar" && window.MnemosineChallenges) {
    const ch = window.MnemosineChallenges.buildAssemblyChallenge(atom);
    if (!ch) {
      area.innerHTML = `<div class="paper-box">El modo <strong>Montar</strong> aplica a fórmulas con bloques. Usa <strong>Escribir</strong> o <strong>Elegir</strong> para este átomo.</div>`;
      return;
    }
    AppState.session.activeChallenge = ch;
    if (promptEl) promptEl.textContent = `🧱 Monta la fórmula completa de «${atom.titulo}» (cuidado con las piezas trampa):`;
    area.innerHTML = `
      <div class="assembly-tray" id="assembly-tray"></div>
      <div class="assembly-controls">
        <button type="button" class="pill-btn subtle" id="btn-asm-undo">⌫ Quitar última</button>
        <button type="button" class="pill-btn subtle" id="btn-asm-clear">🗑️ Limpiar</button>
      </div>
      <div class="chips-row" id="asm-pool"></div>`;

    const tray = document.getElementById("assembly-tray");
    const poolEl = document.getElementById("asm-pool");

    function redrawAssembly() {
      tray.innerHTML = "";
      if (ch.lhs) {
        const lhsSpan = document.createElement("span");
        lhsSpan.style.color = "var(--cyan)";
        renderMath(lhsSpan, ch.lhs);
        tray.appendChild(lhsSpan);
      }
      if (AppState.session.assemblyPicked.length === 0) {
        const ph = document.createElement("span");
        ph.className = "muted-label";
        ph.textContent = "Toca las piezas en orden…";
        tray.appendChild(ph);
      } else {
        AppState.session.assemblyPicked.forEach((item, pos) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "assembly-piece";
          renderMath(b, item.tex);
          b.addEventListener("click", () => {
            if (AppState.session.revealed) return;
            AppState.session.assemblyPicked.splice(pos, 1);
            redrawAssembly();
          });
          tray.appendChild(b);
        });
      }

      const usedKeys = new Set(AppState.session.assemblyPicked.map((x) => x.key));
      poolEl.innerHTML = "";
      ch.pool.forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "token-chip";
        if (usedKeys.has(item.key)) {
          btn.disabled = true;
          btn.style.opacity = "0.28";
        }
        renderMath(btn, item.tex);
        btn.addEventListener("click", () => {
          if (AppState.session.revealed || usedKeys.has(item.key)) return;
          AppState.session.assemblyPicked.push(item);
          redrawAssembly();
        });
        poolEl.appendChild(btn);
      });
    }

    document.getElementById("btn-asm-undo").addEventListener("click", () => {
      if (AppState.session.revealed) return;
      AppState.session.assemblyPicked.pop();
      redrawAssembly();
    });
    document.getElementById("btn-asm-clear").addEventListener("click", () => {
      if (AppState.session.revealed) return;
      AppState.session.assemblyPicked = [];
      redrawAssembly();
    });
    redrawAssembly();
    return;
  }

  if (mode === "bloques") {
    if (atom.imagen_path && (!atom.bloques || atom.bloques.length === 0)) {
      area.innerHTML = buildOcclusionImageHTML(atom, false);
      return;
    }
    const blocks = atom.bloques && atom.bloques.length > 0 ? atom.bloques : null;
    if (!blocks) {
      area.innerHTML = `
        <div class="paper-box">
          Este átomo no tiene bloques configurados todavía.<br>
          <strong>Formula la respuesta mentalmente</strong> o cambia a <em>Teclado / Voz / Papel</em> y pulsa <strong>Confirmar</strong>.
        </div>`;
      return;
    }

    const lhs = atom.simbolo ? `${atom.simbolo} =` : "";
    const targetBlock = blocks[AppState.session.clozeIndex];
    const poolSet = new Set([targetBlock, ...(atom.distractores || []), ...blocks.filter((b) => b !== targetBlock && !["\\cdot", "/"].includes(b))]);
    const chips = Array.from(poolSet).slice(0, 6).sort(() => Math.random() - 0.5);

    area.innerHTML = `
      <div class="formula-display" id="cloze-formula"></div>
      <div class="chips-row" id="chips-row"></div>
    `;

    const formulaBox = document.getElementById("cloze-formula");
    if (lhs) {
      const lhsSpan = document.createElement("span");
      renderMath(lhsSpan, lhs);
      formulaBox.appendChild(lhsSpan);
    }

    blocks.forEach((blk, idx) => {
      if (idx === AppState.session.clozeIndex) {
        const slot = document.createElement("span");
        slot.className = "cloze-slot";
        slot.id = "active-cloze-slot";
        slot.textContent = "?";
        slot.title = "Pulsa una ficha de abajo para rellenar este hueco";
        slot.addEventListener("click", () => {
          AppState.session.selectedChip = null;
          slot.textContent = "?";
          slot.classList.remove("filled");
          document.querySelectorAll(".token-chip").forEach((c) => c.classList.remove("selected"));
        });
        formulaBox.appendChild(slot);
      } else {
        const sp = document.createElement("span");
        renderMath(sp, blk);
        formulaBox.appendChild(sp);
      }
    });

    const chipsRow = document.getElementById("chips-row");
    chips.forEach((ch) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "token-chip";
      renderMath(btn, ch);
      btn.addEventListener("click", () => {
        if (AppState.session.revealed) return;
        AppState.session.selectedChip = ch;
        chipsRow.querySelectorAll(".token-chip").forEach((c) => c.classList.remove("selected"));
        btn.classList.add("selected");
        const slot = document.getElementById("active-cloze-slot");
        if (slot) {
          slot.classList.add("filled");
          renderMath(slot, ch);
        }
      });
      chipsRow.appendChild(btn);
    });
    return;
  }

  if (mode === "papel") {
    area.innerHTML = `
      <div class="paper-box">
        <strong>Modo Papel y Lápiz</strong><br>
        Escribe la fórmula o definición completa en tu cuaderno sin mirar.<br>
        Al pulsar <strong>Confirmar</strong> se abrirá la solución junto al <em>checklist</em> de trampas.
      </div>`;
    return;
  }

  if (mode === "teclado") {
    const isFormula = atom.tipo === "formula";
    if (isFormula) {
      area.innerHTML = `
        <div class="keyboard-wrap">
          <div class="symbol-palette" id="sym-palette"></div>
          <input type="text" class="text-input mono" id="kb-input" placeholder="Escribe la fórmula (Enter para comprobar)..." autocomplete="off" />
          <div class="live-preview-box">
            <span class="muted-label">Vista rápida</span>
            <div class="live-preview-render" id="kb-preview">—</div>
          </div>
        </div>`;
    } else {
      area.innerHTML = `
        <div class="keyboard-wrap">
          <textarea class="text-input answer-textarea" id="kb-input" rows="4" placeholder="Escribe tu respuesta con tus palabras (Ctrl + Enter para comprobar)..."></textarea>
          <details class="symbol-details">
            <summary>+ Insertar símbolos técnicos (Σ, ∇, Δ, γ, ⊗, θ, ∂, →…)</summary>
            <div class="symbol-palette" id="sym-palette"></div>
          </details>
        </div>`;
    }

    const pal = document.getElementById("sym-palette");
    const inp = document.getElementById("kb-input");
    const prev = document.getElementById("kb-preview");

    if (AppState.session.typedAnswer) {
      inp.value = AppState.session.typedAnswer;
      if (prev) renderLiveFormulaPreview(prev, inp.value, atom.tipo);
    }

    mountSymbolPalette(pal, inp, (newVal) => {
      AppState.session.typedAnswer = newVal;
      if (prev) renderLiveFormulaPreview(prev, newVal, atom.tipo);
    });

    inp.addEventListener("input", () => {
      AppState.session.typedAnswer = inp.value;
      if (prev) renderLiveFormulaPreview(prev, inp.value, atom.tipo);
    });
    setTimeout(() => inp.focus(), 50);
    return;
  }

  if (mode === "voz") {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const hasExisting = Boolean((AppState.session.voiceTranscript || "").trim());
    area.innerHTML = `
      <div class="voice-box">
        <strong>Modo Voz (Production Effect)</strong><br>
        Dicta con calma y haz pausas sin miedo: la grabación sigue abierta hasta que pulses <strong>Detener</strong>.<br>
        <div style="margin-top:12px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <button type="button" class="btn secondary" id="btn-voice-rec" ${SpeechRec ? "" : "disabled"}>${
            SpeechRec
              ? (hasExisting ? "➕ Seguir dictando" : "🎙️ Dictar respuesta")
              : "🎙️ Micrófono no disponible"
          }</button>
          <button type="button" class="pill-btn subtle" id="btn-voice-clear">🗑️ Borrar</button>
          <button type="button" class="pill-btn subtle" id="btn-voice-read">🔊 Leer pregunta</button>
        </div>
        <div class="voice-status" id="voice-status">${
          SpeechRec
            ? "Pulsa Dictar para grabar de forma continua (o corrige/escribe directamente abajo)."
            : "Tu navegador no soporta dictado; puedes escribir abajo o usar la pestaña Escribir."
        }</div>
        <textarea class="text-input answer-textarea" id="voice-textarea" rows="4" placeholder="Tu dictado aparecerá aquí en tiempo real. Puedes pausar, pulsar «Seguir dictando» para añadir más, o editar cualquier palabra a mano (Ctrl + Enter para comprobar)..."></textarea>
      </div>`;

    const recBtn = document.getElementById("btn-voice-rec");
    const clearBtn = document.getElementById("btn-voice-clear");
    const readBtn = document.getElementById("btn-voice-read");
    const statusEl = document.getElementById("voice-status");
    const taEl = document.getElementById("voice-textarea");

    if (taEl) {
      taEl.value = AppState.session.voiceTranscript || "";
      taEl.addEventListener("input", () => {
        AppState.session.voiceTranscript = taEl.value;
        if (!AppState.session.voiceRecording && recBtn && SpeechRec) {
          recBtn.textContent = taEl.value.trim() ? "➕ Seguir dictando" : "🎙️ Dictar respuesta";
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        stopVoiceRecognition();
        AppState.session.voiceTranscript = "";
        if (taEl) taEl.value = "";
        if (recBtn && SpeechRec) {
          recBtn.classList.remove("recording-active");
          recBtn.textContent = "🎙️ Dictar respuesta";
        }
        if (statusEl) {
          statusEl.classList.remove("recording");
          statusEl.textContent = "Dictado borrado. Pulsa Dictar para empezar de nuevo.";
        }
      });
    }

    if (readBtn && window.speechSynthesis) {
      readBtn.addEventListener("click", () => {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(document.getElementById("challenge-prompt").textContent);
        u.lang = "es-ES";
        window.speechSynthesis.speak(u);
      });
    }

    if (SpeechRec && recBtn) {
      const launchSegment = () => {
        if (!AppState.session.voiceRecording) return;
        const baseText = (taEl ? taEl.value : AppState.session.voiceTranscript || "").trim();
        const rec = new SpeechRec();
        rec.lang = "es-ES";
        rec.continuous = true;
        rec.interimResults = true;
        AppState.session.voiceRec = rec;

        let fatalErr = false;

        rec.onresult = (ev) => {
          let finalSeg = "";
          let interimSeg = "";
          for (let i = 0; i < ev.results.length; i++) {
            const chunk = (ev.results[i][0]?.transcript || "").trim();
            if (!chunk) continue;
            if (ev.results[i].isFinal) {
              finalSeg += (finalSeg ? " " : "") + chunk;
            } else {
              interimSeg += (interimSeg ? " " : "") + chunk;
            }
          }
          const combined = [baseText, finalSeg, interimSeg].filter(Boolean).join(" ").replace(/\s+/g, " ");
          AppState.session.voiceTranscript = combined;
          if (taEl) taEl.value = combined;
        };

        rec.onerror = (ev) => {
          const errCode = ev?.error || "";
          // 'no-speech' en pausa larga es normal: dejamos que onend reinicie suavemente
          if (errCode === "no-speech") return;
          fatalErr = true;
          stopVoiceRecognition();
          if (recBtn) {
            recBtn.classList.remove("recording-active");
            recBtn.textContent = (AppState.session.voiceTranscript || "").trim() ? "➕ Seguir dictando" : "🎙️ Dictar respuesta";
          }
          if (statusEl) {
            statusEl.classList.remove("recording");
            statusEl.textContent = "No se pudo acceder al micrófono. Puedes escribir abajo o cambiar a Escribir.";
          }
          if (errCode !== "aborted") {
            showToast("Error de micrófono; puedes escribir tu respuesta directamente.");
          }
        };

        rec.onend = () => {
          if (AppState.session.voiceRec === rec) {
            AppState.session.voiceRec = null;
          }
          // Si el usuario NO pulsó Detener y el navegador cortó tras pausa, reanudar automáticamente acumulando
          if (AppState.session.voiceRecording && !fatalErr && !AppState.session.revealed && AppState.session.mode === "voz") {
            clearTimeout(AppState.session.voiceRestartTimer);
            AppState.session.voiceRestartTimer = setTimeout(() => {
              if (AppState.session.voiceRecording && !AppState.session.revealed) {
                launchSegment();
              }
            }, 180);
          } else {
            if (recBtn) {
              recBtn.classList.remove("recording-active");
              recBtn.textContent = (AppState.session.voiceTranscript || "").trim() ? "➕ Seguir dictando" : "🎙️ Dictar respuesta";
            }
            if (statusEl && !fatalErr) {
              statusEl.classList.remove("recording");
              statusEl.textContent = (AppState.session.voiceTranscript || "").trim()
                ? "Grabación en pausa. Pulsa «Seguir dictando» para añadir más o «Confirmar»."
                : "Pulsa Dictar para grabar de forma continua.";
            }
          }
        };

        try {
          rec.start();
        } catch (_) {
          stopVoiceRecognition();
        }
      };

      recBtn.addEventListener("click", () => {
        if (AppState.session.revealed) return;
        if (AppState.session.voiceRecording) {
          stopVoiceRecognition();
          recBtn.classList.remove("recording-active");
          recBtn.textContent = (AppState.session.voiceTranscript || "").trim() ? "➕ Seguir dictando" : "🎙️ Dictar respuesta";
          if (statusEl) {
            statusEl.classList.remove("recording");
            statusEl.textContent = "Grabación detenida. Puedes seguir dictando, editar el texto o pulsar Confirmar.";
          }
        } else {
          AppState.session.voiceRecording = true;
          recBtn.classList.add("recording-active");
          recBtn.textContent = "⏹️ Detener dictado";
          if (statusEl) {
            statusEl.classList.add("recording");
            statusEl.textContent = "● Grabando en continuo… haz las pausas que necesites; pulsa Detener al terminar.";
          }
          launchSegment();
        }
      });
    }
  }
}

function stopVoiceRecognition() {
  AppState.session.voiceRecording = false;
  clearTimeout(AppState.session.voiceRestartTimer);
  AppState.session.voiceRestartTimer = null;
  if (AppState.session.voiceRec) {
    try {
      AppState.session.voiceRec.onend = null;
      AppState.session.voiceRec.stop();
    } catch (_) {}
    AppState.session.voiceRec = null;
  }
}

/* ==================== EVALUADOR LOCAL (0 TOKENS · web/evaluator.js) ==================== */
const EvalEngine = window.MnemosineEvaluator;

function isDuplicateText(a, b) {
  return EvalEngine ? EvalEngine.isDuplicateText(a, b) : false;
}

function renderSolutionContent(solBox, atom) {
  solBox.innerHTML = "";
  solBox.classList.remove("text-mode");

  if (atom.imagen_path) {
    solBox.innerHTML = buildOcclusionImageHTML(atom, true);
    if (atom.contenido_principal) {
      const sub = document.createElement("div");
      sub.style.marginTop = "12px";
      if (looksLikeLatex(atom.contenido_principal, atom.tipo) && !atom.contenido_principal.includes("\n")) {
        renderMath(sub, atom.contenido_principal, true);
      } else {
        sub.className = "solution-box text-mode";
        sub.style.padding = "8px 0 0";
        renderFormattedLines(sub, atom.contenido_principal);
      }
      solBox.appendChild(sub);
    }
    return;
  }

  const text = String(atom.contenido_principal || "").trim();
  const isSingleFormula = atom.tipo === "formula" && !text.includes("\n");
  if (isSingleFormula || (looksLikeLatex(text, atom.tipo) && !text.includes("\n") && text.length < 130)) {
    renderMath(solBox, text, true);
  } else {
    solBox.classList.add("text-mode");
    renderFormattedLines(solBox, text);
  }
}

function renderFormattedLines(container, text) {
  const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    container.textContent = "—";
    return;
  }
  lines.forEach((line) => {
    const div = document.createElement("div");
    div.className = "solution-line";
    // Resaltar cabecera tipo "Centroide → ..." o "Baricentro:" en negrita cian/hielo
    const mHead = line.match(/^([•\-]\s*)?([^:→]{2,42})(\s*(?:→|:))(.*)$/);
    if (mHead) {
      const bullet = mHead[1] ? "• " : "";
      div.innerHTML = `${bullet}<strong style="color:var(--cyan)">${escapeHtml(mHead[2].trim())}</strong>${escapeHtml(mHead[3])}${escapeHtml(mHead[4])}`;
    } else {
      div.textContent = line;
    }
    container.appendChild(div);
  });
}

function revealSolution() {
  const atom = getCurrentAtom();
  if (!atom || AppState.session.revealed) return;
  stopVoiceRecognition();
  AppState.session.revealed = true;
  stopChallengeTimer();

  document.getElementById("arena-actions-pre").classList.add("hidden");
  const panel = document.getElementById("feedback-panel");
  panel.classList.remove("hidden");

  document.querySelectorAll(".grade-btn").forEach((b) => b.classList.remove("suggested"));

  const banner = document.getElementById("feedback-banner");
  const evalBox = document.getElementById("eval-breakdown");
  evalBox.classList.add("hidden");
  evalBox.innerHTML = "";

  const mode = AppState.session.mode;
  const hasTraps = (atom.trampas || []).length > 0;
  let suggestedGrade = null;

  if (mode === "intruso" && AppState.session.activeChallenge) {
    const ch = AppState.session.activeChallenge;
    const picked = AppState.session.selectedChoiceIdx;
    document.querySelectorAll("#choice-grid .choice-card").forEach((card, i) => {
      if (i === ch.intruderIndex) card.classList.add("correct");
      else if (i === picked && picked !== ch.intruderIndex) card.classList.add("wrong");
    });
    if (picked === ch.intruderIndex) {
      banner.className = "feedback-banner ok";
      banner.textContent = `✓ ¡Intruso cazado! ${ch.explanation}`;
      suggestedGrade = 3;
    } else if (picked !== null) {
      banner.className = "feedback-banner warn";
      banner.textContent = `✕ El intruso era la #${ch.intruderIndex + 1}. ${ch.explanation}`;
      suggestedGrade = 1;
    } else {
      banner.className = "feedback-banner info";
      banner.textContent = `El intruso era la #${ch.intruderIndex + 1}. ${ch.explanation}`;
      suggestedGrade = 1;
    }
  } else if ((mode === "herramienta" || mode === "fisica") && AppState.session.activeChallenge) {
    const ch = AppState.session.activeChallenge;
    const picked = AppState.session.selectedChoiceIdx;
    document.querySelectorAll("#choice-grid .choice-card").forEach((card, i) => {
      if (i === ch.correctIndex) card.classList.add("correct");
      else if (i === picked && picked !== ch.correctIndex) card.classList.add("wrong");
    });
    const extra = ch.explanation ? ` ${ch.explanation}` : "";
    if (picked === ch.correctIndex) {
      banner.className = "feedback-banner ok";
      banner.textContent = `✓ ¡Elección exacta!${extra}`;
      suggestedGrade = 3;
    } else if (picked !== null) {
      banner.className = "feedback-banner warn";
      banner.textContent = `✕ Esa no correspondía.${extra || " Revisa la solución oficial abajo."}`;
      suggestedGrade = 1;
    } else {
      banner.className = "feedback-banner info";
      banner.textContent = `Solución revelada.${extra}`;
      suggestedGrade = 1;
    }
  } else if (mode === "montar" && AppState.session.activeChallenge) {
    const ch = AppState.session.activeChallenge;
    const pickedTokens = AppState.session.assemblyPicked.map((x) => x.tex);
    if (pickedTokens.length === 0) {
      banner.className = "feedback-banner info";
      banner.textContent = "Sin piezas montadas. Revisa la solución oficial y califica con honestidad.";
      suggestedGrade = 1;
    } else {
      const exactSeq =
        pickedTokens.length === ch.solutionTokens.length &&
        pickedTokens.every((t, i) => t === ch.solutionTokens[i]);
      const assembledExpr = `${ch.lhs ? ch.lhs + " " : ""}${pickedTokens.join(" ")}`;
      const ev = exactSeq ? { exact: true, pct: 100 } : EvalEngine.evaluateAnswer(assembledExpr, atom);
      if (exactSeq || ev.exact) {
        banner.className = "feedback-banner ok";
        banner.textContent = "✓ ¡Fórmula montada correctamente! (85 % de peso FSRS).";
        suggestedGrade = 3;
      } else if (ev.pct >= 55) {
        banner.className = "feedback-banner info";
        banner.textContent = `◐ Casi completa (${ev.pct}%). Revisa el orden o las piezas trampa.`;
        suggestedGrade = 2;
      } else {
        banner.className = "feedback-banner warn";
        banner.textContent = "✕ La expresión montada no coincide. Compara con la solución oficial.";
        suggestedGrade = 1;
      }
    }
  } else if (mode === "bloques" && atom.bloques && atom.bloques.length > 0) {
    const expected = atom.bloques[AppState.session.clozeIndex];
    const objectiveMatch = AppState.session.selectedChip === expected;
    if (objectiveMatch) {
      banner.className = "feedback-banner ok";
      banner.textContent = "✓ Bloque exacto. Confirma abajo cuánto esfuerzo te costó recuperarlo.";
      suggestedGrade = 3;
    } else if (AppState.session.selectedChip) {
      banner.className = "feedback-banner warn";
      banner.textContent = "✕ Ese bloque no coincide con el hueco. Compara con la solución oficial.";
      suggestedGrade = 1;
    } else {
      banner.className = "feedback-banner info";
      banner.textContent = "Solución revelada. Evalúa con honestidad si la recordabas o pulsa «Otra vez».";
      suggestedGrade = 1;
    }
  } else if (mode === "voz" || mode === "teclado") {
    const userText = (mode === "voz" ? AppState.session.voiceTranscript : AppState.session.typedAnswer || "").trim();
    const modeLabel = mode === "voz" ? "Tu dictado" : "Tu respuesta escrita";

    if (!userText) {
      banner.className = "feedback-banner info";
      banner.textContent = "Sin respuesta registrada. Lee la solución oficial y califica tu recuperación real.";
      suggestedGrade = 1;
    } else {
      const ev = EvalEngine.evaluateAnswer(userText, atom);
      suggestedGrade = ev.suggestedGrade;
      const nuanceTxt = ev.nuances && ev.nuances.length > 0 ? ` (${ev.nuances.join("; ")})` : "";
      const warnList = ev.warnings || [];

      if (ev.kind === "formula") {
        if (ev.exact) {
          banner.className = "feedback-banner ok";
          banner.textContent = nuanceTxt
            ? `✓ Fórmula equivalente${nuanceTxt}. Confirma tu nota FSRS abajo.`
            : "✓ Fórmula equivalente a la solución oficial. Confirma tu nota FSRS abajo.";
        } else if (ev.pct >= 50) {
          banner.className = "feedback-banner info";
          banner.textContent = `◐ Coincidencia parcial (${ev.pct}% de símbolos clave). Revisa signos, constantes o exponentes abajo.`;
        } else {
          banner.className = "feedback-banner warn";
          banner.textContent = `✕ Desviación importante (${ev.pct}% de símbolos clave). Compara con la solución oficial.`;
        }
        evalBox.classList.remove("hidden");
        evalBox.innerHTML = `
          <div class="eval-user-answer"><strong>${modeLabel}</strong>${escapeHtml(userText)}</div>
          ${!ev.exact ? `
            <div class="eval-groups">
              ${ev.matched.length ? `<div class="eval-chip-row"><span class="muted-label">✓ Coincide:</span>${ev.matched.map((x) => `<span class="eval-chip hit mono">${escapeHtml(x)}</span>`).join("")}</div>` : ""}
              ${ev.missing.length ? `<div class="eval-chip-row"><span class="muted-label">✕ Faltó o difiere:</span>${ev.missing.map((x) => `<span class="eval-chip miss mono">${escapeHtml(x)}</span>`).join("")}</div>` : ""}
            </div>
          ` : ""}
          ${nuanceTxt ? `<div class="eval-disclaimer">Matiz detectado: ${escapeHtml(ev.nuances.join("; "))}.</div>` : ""}
        `;
      } else if (ev.kind === "multi-formula" || ev.kind === "hybrid") {
        const isHybrid = ev.kind === "hybrid";
        if (warnList.length > 0) {
          banner.className = "feedback-banner warn";
          banner.textContent = `⚠️ ${warnList[0]}`;
        } else if (ev.exact) {
          banner.className = "feedback-banner ok";
          banner.textContent = isHybrid
            ? `✓ Ecuaciones e ideas clave correctas (${ev.pct}%)${nuanceTxt}. Confirma tu nota FSRS abajo.`
            : `✓ Todas las ecuaciones coinciden (${ev.exactCount}/${ev.totalCount} · 100%)${nuanceTxt}. Confirma tu nota FSRS abajo.`;
        } else if (ev.pct >= 50) {
          banner.className = "feedback-banner info";
          banner.textContent = `◐ Coincidencia parcial (${ev.exactCount}/${ev.totalCount} ecuaciones exactas · ${ev.pct}%). Revisa signos, constantes o exponentes abajo.`;
        } else {
          banner.className = "feedback-banner warn";
          banner.textContent = `✕ Desviación importante (${ev.exactCount}/${ev.totalCount} ecuaciones exactas · ${ev.pct}%). Compara con la solución oficial.`;
        }
        evalBox.classList.remove("hidden");
        evalBox.innerHTML = `
          <div class="eval-user-answer"><strong>${modeLabel}</strong>${escapeHtml(userText)}</div>
          <div class="eval-groups">
            ${ev.matched.length ? `<div class="eval-chip-row"><span class="muted-label">✓ Coincide:</span>${ev.matched.slice(0, 10).map((x) => `<span class="eval-chip hit mono">${escapeHtml(x)}</span>`).join("")}</div>` : ""}
            ${ev.missing.length ? `<div class="eval-chip-row"><span class="muted-label">✕ Faltó o difiere:</span>${ev.missing.slice(0, 10).map((x) => `<span class="eval-chip miss mono">${escapeHtml(x)}</span>`).join("")}</div>` : ""}
          </div>
          <div class="eval-disclaimer">Evaluación algebraica local (0 tokens). Verifica también condiciones de validez y signos antes de pulsar tu nota FSRS.</div>
        `;
      } else {
        const countTxt = ev.totalIdeas ? `${ev.coveredCount}/${ev.totalIdeas} ideas clave · ${ev.pct}%` : `${ev.pct}%`;
        if (warnList.length > 0) {
          banner.className = "feedback-banner warn";
          banner.textContent = `⚠️ ${warnList[0]}`;
        } else if (ev.pct >= 75) {
          banner.className = "feedback-banner ok";
          banner.textContent = `✓ Ideas clave cubiertas (${countTxt}). Confirma tu nota FSRS abajo.`;
        } else if (ev.pct >= 40) {
          banner.className = "feedback-banner info";
          banner.textContent = `◐ Cobertura parcial (${countTxt}). Mira abajo qué idea faltó desarrollar.`;
        } else {
          banner.className = "feedback-banner warn";
          banner.textContent = `✕ Ideas clave pendientes (${countTxt}). Revisa la solución oficial abajo.`;
        }
        evalBox.classList.remove("hidden");
        evalBox.innerHTML = `
          <div class="eval-user-answer"><strong>${modeLabel}</strong>${escapeHtml(userText)}</div>
          ${warnList.length > 1 ? `<div class="eval-warn-list">${warnList.map((w) => `<div>⚠️ ${escapeHtml(w)}</div>`).join("")}</div>` : ""}
          <div class="eval-groups">
            ${ev.matched.length ? `<div class="eval-chip-row"><span class="muted-label">✓ Ideas cubiertas:</span>${ev.matched.map((x) => `<span class="eval-chip hit">${escapeHtml(x)}</span>`).join("")}</div>` : ""}
            ${ev.missing.length ? `
              <div class="eval-missing-ideas">
                <span class="muted-label">✕ Pendiente de explicar:</span>
                <ul>${ev.missing.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>
              </div>
            ` : ""}
          </div>
          <div class="eval-disclaimer">Rúbrica local por ideas clave y sinónimos (0 tokens). Tú tienes siempre la última palabra al elegir la nota FSRS (o pulsa «✎ Editar» arriba si quieres ajustar esta rúbrica).</div>
        `;
      }
    }
  } else {
    banner.className = "feedback-banner info";
    banner.textContent = hasTraps
      ? "Compara tu respuesta en papel con la solución oficial y marca las casillas de autoverificación."
      : "Compara tu respuesta en papel con la solución oficial y califica tu recuperación real.";
  }

  if (suggestedGrade) {
    const sugBtn = document.querySelector(`.grade-btn[data-grade="${suggestedGrade}"]`);
    if (sugBtn) sugBtn.classList.add("suggested");
  }

  const solSource = document.getElementById("solution-source");
  if (solSource) solSource.textContent = atom.fuente || "";

  const solBox = document.getElementById("solution-box");
  renderSolutionContent(solBox, atom);

  // Notas de cuidado en examen (casillas solo en Modo Papel; informativo limpio en el resto de modos)
  const trapsBox = document.getElementById("traps-checklist");
  const traps = atom.trampas || [];
  if (traps.length > 0) {
    trapsBox.classList.remove("hidden");
    if (mode === "papel") {
      trapsBox.innerHTML =
        `<strong style="color:var(--coral);font-size:11.5px;text-transform:uppercase;letter-spacing:0.06em">Autoverificación en papel (cuidado en examen)</strong>` +
        traps
          .map((t) => `<label class="trap-item"><input type="checkbox" /> <span>${escapeHtml(t)}</span></label>`)
          .join("");
    } else {
      trapsBox.innerHTML =
        `<strong style="color:var(--sonar-blue);font-size:11.5px;text-transform:uppercase;letter-spacing:0.06em">⚠️ Cuidado en examen (recordatorio)</strong>` +
        traps
          .map((t) => `<div class="trap-note-item">• ${escapeHtml(t)}</div>`)
          .join("");
    }
  } else {
    trapsBox.classList.add("hidden");
  }

  // Notas explicativas (sin duplicar Intuición cuando repite la solución oficial)
  const notes = [];
  if (atom.intuicion_breve && !isDuplicateText(atom.contenido_principal, atom.intuicion_breve)) {
    notes.push(["Intuición", atom.intuicion_breve]);
  }
  if (atom.unidades) notes.push(["Unidades", atom.unidades]);
  if (atom.condiciones_validez) notes.push(["Validez", atom.condiciones_validez]);
  if (atom.casos_limite) notes.push(["Caso límite", atom.casos_limite]);
  if (atom.mnemotecnia && !isDuplicateText(atom.contenido_principal, atom.mnemotecnia)) {
    notes.push(["Mnemotecnia", atom.mnemotecnia]);
  }

  document.getElementById("meta-notes").innerHTML = notes
    .map(([k, v]) => `<div class="meta-note-card"><strong>${escapeHtml(k)}</strong>${escapeHtml(v)}</div>`)
    .join("");
}

async function submitGrade(grade) {
  const atom = getCurrentAtom();
  if (!atom || AppState.session.graded) return;
  AppState.session.graded = true;

  try {
    const res = await api("/api/review", {
      method: "POST",
      body: JSON.stringify({
        atom_id: atom.id,
        grade,
        confidence: AppState.session.confidence,
        response_ms: AppState.session.elapsedMs,
        tired: AppState.energy === "cansado",
        mode: AppState.session.mode,
      }),
    });

    const st = AppState.session.stats;
    st.total += 1;
    st.totalMs += AppState.session.elapsedMs;
    if (grade >= 3) st.correct += 1;

    const banner = document.getElementById("feedback-banner");
    const messages = [];

    let requeuedAt = null;
    if (res.hypercorrection) {
      st.hypercorrections += 1;
      banner.className = "feedback-banner warn";
      messages.push("⚠️ Hipercorrección detectada (fallo con alta confianza): volverá a salir en 3 retos para fijar la corrección.");
    }
    if (res.requeue_in_session) {
      const insertAt = Math.min(AppState.session.queue.length, AppState.session.index + (res.requeue_offset || 3));
      AppState.session.queue.splice(insertAt, 0, res.atom);
      requeuedAt = insertAt;
      if (!res.hypercorrection) {
        messages.push("Reprogramado en esta misma sesión para sellar el recuerdo.");
      }
    }
    if (res.fire_credited && res.fire_credited.length > 0) {
      messages.push(`FIRe: crédito implícito aplicado a ${res.fire_credited.join(", ")}.`);
    }
    if (res.is_leech) {
      messages.push("Sanguijuela detectada: conviene dividir este átomo o añadir una regla mnemotécnica en Mapa/Entrada.");
    }

    if (messages.length > 0) {
      banner.textContent = messages.join(" ");
    }

    AppState.session.lastGradeMeta = {
      grade,
      hypercorrection: Boolean(res.hypercorrection),
      requeuedAt,
      elapsedMs: AppState.session.elapsedMs,
    };
    AppState.session.queue[AppState.session.index] = res.atom;

    document.getElementById("rating-row").classList.add("hidden");
    document.getElementById("post-grade-bar").classList.remove("hidden");
    const intTxt = res.interval_days < 1 ? `${Math.round(res.interval_days * 24)} h` : `${res.interval_days} días`;
    document.getElementById("next-interval-info").textContent = `Próximo repaso: ${intTxt} · ${res.reason}`;
  } catch (err) {
    AppState.session.graded = false;
    showToast(err.message);
  }
}

async function undoLastGrade() {
  if (!AppState.session.graded || !AppState.session.lastGradeMeta) return;
  try {
    const res = await api("/api/review/undo", { method: "POST", body: "{}" });
    const meta = AppState.session.lastGradeMeta;
    const st = AppState.session.stats;
    st.total = Math.max(0, st.total - 1);
    st.totalMs = Math.max(0, st.totalMs - (meta.elapsedMs || 0));
    if (meta.grade >= 3) st.correct = Math.max(0, st.correct - 1);
    if (meta.hypercorrection) st.hypercorrections = Math.max(0, st.hypercorrections - 1);
    if (meta.requeuedAt !== null && meta.requeuedAt < AppState.session.queue.length) {
      AppState.session.queue.splice(meta.requeuedAt, 1);
    }
    if (res.atom) {
      AppState.session.queue[AppState.session.index] = res.atom;
    }
    AppState.session.graded = false;
    AppState.session.lastGradeMeta = null;
    document.getElementById("post-grade-bar").classList.add("hidden");
    document.getElementById("rating-row").classList.remove("hidden");
    showToast("Calificación FSRS revertida. Elige la nota correcta.");
  } catch (err) {
    showToast(err.message);
  }
}

function toggleArenaQuickEdit(forceOpen = null) {
  const box = document.getElementById("arena-quick-edit");
  const atom = getCurrentAtom();
  if (!box || !atom) return;
  const shouldOpen = forceOpen !== null ? forceOpen : box.classList.contains("hidden");
  if (!shouldOpen) {
    box.classList.add("hidden");
    AppState.session.paused = false;
    AppState.session.lastTick = Date.now();
    return;
  }
  AppState.session.paused = true;
  document.getElementById("qe-pregunta").value =
    atom.pregunta_base ||
    (atom.tipo === "formula"
      ? `Recupera y verifica la expresión de ${atom.titulo}`
      : `Explica con tus palabras y términos clave: ${atom.titulo}`);
  document.getElementById("qe-contenido").value = atom.contenido_principal || "";
  document.getElementById("qe-ideas").value = (atom.ideas_clave || []).join("\n");
  document.getElementById("qe-trampas").value = (atom.trampas || []).join("\n");
  box.classList.remove("hidden");
}

async function saveArenaQuickEdit() {
  const atom = getCurrentAtom();
  if (!atom) return;
  try {
    const res = await api(`/api/atoms/${encodeURIComponent(atom.id)}`, {
      method: "PUT",
      body: JSON.stringify({
        ...atom,
        pregunta_base: document.getElementById("qe-pregunta").value.trim(),
        contenido_principal: document.getElementById("qe-contenido").value.trim(),
        ideas_clave: document.getElementById("qe-ideas").value.trim(),
        trampas: document.getElementById("qe-trampas").value.trim(),
      }),
    });
    const updatedAtom = { ...atom, ...res.atom, memory: res.atom.memory || atom.memory };
    AppState.session.queue[AppState.session.index] = updatedAtom;
    document.getElementById("challenge-prompt").textContent =
      updatedAtom.pregunta_base || updatedAtom.titulo;
    toggleArenaQuickEdit(false);
    if (AppState.session.revealed && !AppState.session.graded) {
      AppState.session.revealed = false;
      revealSolution();
    } else if (!AppState.session.revealed) {
      renderResponseMode(updatedAtom);
    }
    showToast("Tarjeta actualizada en caliente.");
  } catch (err) {
    showToast(err.message);
  }
}

function nextChallenge() {
  AppState.session.index += 1;
  if (AppState.session.index >= AppState.session.queue.length) {
    finishSession();
  } else {
    renderCurrentChallenge();
  }
}

async function finishSession() {
  stopVoiceRecognition();
  stopChallengeTimer();
  AppState.session.active = false;
  document.body.classList.remove("focus-mode");
  document.getElementById("btn-close-session").classList.add("hidden");
  document.getElementById("arena-progress").style.width = "100%";
  document.getElementById("arena-stage").classList.add("hidden");
  document.getElementById("arena-complete").classList.remove("hidden");

  const st = AppState.session.stats;
  const pct = st.total ? Math.round((st.correct / st.total) * 100) : 0;
  const avgSec = st.total ? Math.round(st.totalMs / st.total / 1000) : 0;
  document.getElementById("complete-summary").textContent =
    `${st.total} recuperaciones · ${pct}% acierto · ${avgSec} s de media por reto` +
    (st.hypercorrections ? ` · ${st.hypercorrections} hipercorrección(es) reforzada(s)` : "");

  const wf = document.getElementById("wakeful-box");
  wf.classList.toggle("hidden", !AppState.session.recommendedWakeful);
  document.getElementById("wakeful-clock").textContent = "05:00";

  try {
    await api("/api/session/complete", { method: "POST", body: "{}" });
  } catch (_) {}
}

function startWakefulTimer() {
  clearInterval(AppState.wakefulTimerId);
  let remaining = 5 * 60;
  const clock = document.getElementById("wakeful-clock");
  const btn = document.getElementById("btn-start-wakeful");
  btn.textContent = "Pausa en curso (aparta la vista)";
  AppState.wakefulTimerId = setInterval(() => {
    remaining -= 1;
    const m = String(Math.floor(remaining / 60)).padStart(2, "0");
    const s = String(remaining % 60).padStart(2, "0");
    clock.textContent = `${m}:${s}`;
    if (remaining <= 0) {
      clearInterval(AppState.wakefulTimerId);
      btn.textContent = "Descanso completado";
      showToast("Descanso despierto completado.");
    }
  }, 1000);
}

/* ==================== VISTA BIBLIOTECA ==================== */
let bibOnlyLeeches = false;

function populateBibSubjectFilter() {
  const sel = document.getElementById("bib-subject-filter");
  if (!sel) return;
  const current = sel.value;
  const subjects = Array.from(new Set(AppState.atoms.map((a) => a.asignatura))).sort();
  sel.innerHTML = `<option value="">Todas las asignaturas</option>` +
    subjects.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
  sel.value = current;
  populateBibTemaFilter();
}

function populateBibTemaFilter() {
  const sel = document.getElementById("bib-tema-filter");
  if (!sel) return;
  const subj = (document.getElementById("bib-subject-filter")?.value || "").trim();
  const current = sel.value;
  const temas = Array.from(
    new Set(
      AppState.atoms
        .filter((a) => !subj || a.asignatura === subj)
        .map((a) => a.tema || "General")
    )
  ).sort(compareTopics);
  sel.innerHTML = `<option value="">Todos los temas</option>` +
    temas.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
  if (temas.includes(current)) sel.value = current;
}

function renderBibliotecaView() {
  const box = document.getElementById("bib-container");
  if (!box) return;
  const subj = (document.getElementById("bib-subject-filter")?.value || "").trim();
  const temaFilter = (document.getElementById("bib-tema-filter")?.value || "").trim();
  const q = (document.getElementById("bib-search")?.value || "").trim().toLowerCase();

  const list = AppState.atoms.filter((a) => {
    if (subj && a.asignatura !== subj) return false;
    if (temaFilter && (a.tema || "General") !== temaFilter) return false;
    if (bibOnlyLeeches && !a.memory?.is_leech) return false;
    if (q) {
      const hay = `${a.titulo} ${a.simbolo} ${a.tema} ${a.contenido_principal} ${a.asignatura} ${a.intuicion_breve}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (list.length === 0) {
    box.innerHTML = `<p class="muted-label" style="padding:14px">No hay átomos guardados para este filtro. Añade uno desde <strong>Entrada</strong>.</p>`;
    return;
  }

  // Agrupar jerárquicamente por Asignatura -> Tema (orden natural)
  const groups = new Map();
  list.forEach((a) => {
    const t = a.tema || "General";
    const key = `${a.asignatura}|||${t}`;
    if (!groups.has(key)) {
      groups.set(key, { asignatura: a.asignatura, tema: t, atoms: [] });
    }
    groups.get(key).atoms.push(a);
  });

  const sortedGroups = Array.from(groups.values()).sort((g1, g2) => {
    const sCmp = g1.asignatura.localeCompare(g2.asignatura, "es");
    if (sCmp !== 0) return sCmp;
    return compareTopics(g1.tema, g2.tema);
  });

  box.innerHTML = sortedGroups
    .map((g) => {
      const rets = g.atoms.filter((x) => (x.memory?.reps || 0) > 0).map((x) => x.computed?.retention_pct || 0);
      const avgRet = rets.length ? Math.round(rets.reduce((a, b) => a + b, 0) / rets.length) : 0;
      const cardsHtml = g.atoms
        .map((a) => {
          const mem = a.memory || {};
          const col = a.computed?.status_color || "indigo";
          const imgHtml = a.imagen_path
            ? `<img class="bib-thumb" src="/data/images/${encodeURIComponent(a.imagen_path)}" alt="${escapeHtml(a.titulo)}" />`
            : "";
          const hasText = Boolean((a.contenido_principal || "").trim());
          return `
            <div class="bib-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                <span style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:14px">
                  <i class="dot ${col}"></i>${escapeHtml(a.titulo)}
                </span>
                <span class="mono-tag">${escapeHtml(a.tipo)}</span>
              </div>
              <div class="muted-label">
                ${a.es_ejemplo ? '<span class="cyan">ejemplo</span> · ' : ""}
                ${mem.is_leech ? '<span class="coral">sanguijuela</span> · ' : ""}
                ${(a.oclusiones || []).length ? `<span class="cyan">${a.oclusiones.length} oclusión(es)</span> · ` : ""}
                ${escapeHtml(phaseLabel(mem.phase || 1))}
              </div>
              ${imgHtml}
              ${hasText ? `<div class="bib-formula" data-bib-math="${escapeHtml(a.id)}"></div>` : ""}
              ${a.intuicion_breve && !isDuplicateText(a.contenido_principal, a.intuicion_breve) ? `<div class="muted-label" style="line-height:1.4">${escapeHtml(a.intuicion_breve)}</div>` : ""}
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;padding-top:6px;border-top:1px solid rgba(148,163,184,0.1)">
                <span class="muted-label mono">S=${mem.stability || 0}d · Ret ${a.computed?.retention_pct || 0}%</span>
                <div style="display:flex;gap:6px">
                  <button class="pill-btn" data-bib-prac="${escapeHtml(a.id)}">Practicar</button>
                  <button class="pill-btn" data-bib-edit="${escapeHtml(a.id)}">Editar</button>
                  <button class="pill-btn" style="color:var(--coral)" data-bib-del="${escapeHtml(a.id)}">Eliminar</button>
                </div>
              </div>
            </div>
          `;
        })
        .join("");

      return `
        <details class="tema-group" open>
          <summary class="tema-group-header">
            <div>
              <strong>${escapeHtml(g.tema)}</strong>
              <span class="muted-label" style="margin-left:8px">${escapeHtml(g.asignatura)} · <span class="mono">${g.atoms.length} átomo(s)</span>${rets.length ? ` · Retención est. <span class="mono cyan">${avgRet}%</span>` : ""}</span>
            </div>
            <button type="button" class="pill-btn" style="border-color:rgba(34,211,238,0.45);color:var(--cyan)" data-group-train-subj="${escapeHtml(g.asignatura)}" data-group-train-tema="${escapeHtml(g.tema)}">▶ Entrenar tema</button>
          </summary>
          <div class="tema-group-body">
            <div class="bib-grid">${cardsHtml}</div>
          </div>
        </details>
      `;
    })
    .join("");

  // Renderizar KaTeX en cada tarjeta
  list.forEach((a) => {
    const el = box.querySelector(`[data-bib-math="${CSS.escape(a.id)}"]`);
    if (!el) return;
    if (looksLikeLatex(a.contenido_principal, a.tipo) && !String(a.contenido_principal || "").includes("\n")) {
      renderMath(el, a.contenido_principal);
    } else {
      el.textContent = a.contenido_principal;
      el.style.textAlign = "left";
      el.style.fontSize = "13px";
      el.style.whiteSpace = "pre-line";
    }
  });

  box.querySelectorAll("[data-group-train-tema]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      startSession("5min", b.dataset.groupTrainSubj, null, b.dataset.groupTrainTema);
    })
  );
  box.querySelectorAll("[data-bib-prac]").forEach((b) =>
    b.addEventListener("click", () => startSession("single", null, b.dataset.bibPrac))
  );
  box.querySelectorAll("[data-bib-edit]").forEach((b) =>
    b.addEventListener("click", () => {
      const found = AppState.atoms.find((x) => x.id === b.dataset.bibEdit);
      if (found) loadAtomIntoForm(found);
    })
  );
  box.querySelectorAll("[data-bib-del]").forEach((b) =>
    b.addEventListener("click", () => deleteAtom(b.dataset.bibDel))
  );
}

/* ==================== VISTA 4: SÓNAR PENTAGONAL (HÍBRIDO A+B+C) ==================== */
function formatStudyDuration(ms) {
  const totalSec = Math.max(0, Math.round(Number(ms || 0) / 1000));
  if (totalSec === 0) return "0m";
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.round(totalSec / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function renderSonarView() {
  const svg = document.getElementById("sonar-pentagon-svg");
  const listEl = document.getElementById("sonar-breakdown-list");
  if (!svg || !listEl) return;

  const fallbackSubjects = [
    { asignatura: "Hidrostática y Estabilidad", label: "Hidrostática", color: "#22D3EE", study_ms: 0, time_pct: 0, atoms_total: 0, atoms_reviewed: 0, coverage_pct: 0, reps: 0 },
    { asignatura: "Potencia Fluida", label: "Pot. Fluida", color: "#2DD4BF", study_ms: 0, time_pct: 0, atoms_total: 0, atoms_reviewed: 0, coverage_pct: 0, reps: 0 },
    { asignatura: "Calidad", label: "Calidad", color: "#60A5FA", study_ms: 0, time_pct: 0, atoms_total: 0, atoms_reviewed: 0, coverage_pct: 0, reps: 0 },
    { asignatura: "Transmisión del Calor", label: "Transm. Calor", color: "#818CF8", study_ms: 0, time_pct: 0, atoms_total: 0, atoms_reviewed: 0, coverage_pct: 0, reps: 0 },
    { asignatura: "Cálculo de Estructuras", label: "Estructuras", color: "#38BDF8", study_ms: 0, time_pct: 0, atoms_total: 0, atoms_reviewed: 0, coverage_pct: 0, reps: 0 },
  ];

  const sonarData = (AppState.dashboard && AppState.dashboard.sonar) || { total_ms: 0, subjects: fallbackSubjects };
  const subjects = Array.isArray(sonarData.subjects) && sonarData.subjects.length === 5 ? sonarData.subjects : fallbackSubjects;
  const totalMs = Number(sonarData.total_ms || 0);
  const totalReps = subjects.reduce((acc, s) => acc + Number(s.reps || 0), 0);

  const totalBadge = document.getElementById("sonar-total-badge");
  if (totalBadge) totalBadge.textContent = `Total Mnemosine: ${formatStudyDuration(totalMs)}`;
  const repsBadge = document.getElementById("sonar-reps-badge");
  if (repsBadge) repsBadge.textContent = `${totalReps} repaso${totalReps === 1 ? "" : "s"}`;

  // Geometría SVG híbrida: Esfera graduada 360° (C) + Barrido radar móvil (A) + Cristal bioluminiscente facetado (B)
  const CX = 210, CY = 200, R = 110;
  function pt(idx, frac) {
    const angle = (-90 + idx * 72) * (Math.PI / 180);
    return [CX + R * frac * Math.cos(angle), CY + R * frac * Math.sin(angle)];
  }
  function polyPoints(frac) {
    return subjects.map((_, i) => pt(i, frac).map((n) => n.toFixed(1)).join(",")).join(" ");
  }
  function radioFor(s) {
    if (totalMs <= 0) return 0.08;
    return Math.max(0.08, Math.min(1.0, Number(s.time_pct || 0) / 100));
  }
  function dataPoints() {
    return subjects.map((s, i) => pt(i, radioFor(s)).map((n) => n.toFixed(1)).join(",")).join(" ");
  }
  function labelPos(idx, dist) {
    const angle = (-90 + idx * 72) * (Math.PI / 180);
    const x = CX + (R + dist) * Math.cos(angle);
    const y = CY + (R + dist) * Math.sin(angle);
    let anchor = "middle";
    if (Math.cos(angle) > 0.25) anchor = "start";
    if (Math.cos(angle) < -0.25) anchor = "end";
    return { x, y, anchor };
  }

  // Rayitas graduadas de 360° (C)
  let ticks = "";
  for (let deg = 0; deg < 360; deg += 10) {
    const rad = (deg - 90) * (Math.PI / 180);
    const major = deg % 30 === 0;
    const r1 = R + 7;
    const r2 = R + (major ? 16 : 11);
    ticks += `<line x1="${(CX + r1 * Math.cos(rad)).toFixed(1)}" y1="${(CY + r1 * Math.sin(rad)).toFixed(1)}" x2="${(CX + r2 * Math.cos(rad)).toFixed(1)}" y2="${(CY + r2 * Math.sin(rad)).toFixed(1)}" stroke="${major ? "rgba(34,211,238,0.58)" : "rgba(148,163,184,0.26)"}" stroke-width="${major ? 1.2 : 0.8}" />`;
  }

  // Retícula pentagonal concéntrica
  const rings = [0.25, 0.5, 0.75, 1.0]
    .map((f) => `<polygon points="${polyPoints(f)}" fill="${f === 1 ? "rgba(8,21,38,0.62)" : "none"}" stroke="rgba(125,211,252,${f === 1 ? 0.36 : 0.16})" stroke-width="${f === 1 ? 1.3 : 0.85}" ${f < 1 ? 'stroke-dasharray="2 3"' : ""} />`)
    .join("");

  // Ejes radiales coloreados
  const axes = subjects
    .map((s, i) => {
      const [x, y] = pt(i, 1);
      return `<line x1="${CX}" y1="${CY}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${s.color}" stroke-opacity="0.28" stroke-width="1" />`;
    })
    .join("");

  // Sectores facetados de cristal bioluminiscente (B)
  const facets = subjects
    .map((s, i) => {
      const next = (i + 1) % 5;
      const [x1, y1] = pt(i, radioFor(s));
      const [x2, y2] = pt(next, radioFor(subjects[next]));
      return `<polygon points="${CX},${CY} ${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}" fill="${s.color}" fill-opacity="0.30" stroke="${s.color}" stroke-opacity="0.58" stroke-width="1" />`;
    })
    .join("");

  // Vértices luminosos
  const dots = subjects
    .map((s, i) => {
      const [x, y] = pt(i, radioFor(s));
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5.5" fill="${s.color}" fill-opacity="0.28" />
              <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.8" fill="${s.color}" />`;
    })
    .join("");

  // Cápsulas de cristal retroiluminadas en los 5 vértices (B) con % y tiempo
  const labels = subjects
    .map((s, i) => {
      const p = labelPos(i, i === 0 ? 34 : 26);
      const bw = 96;
      const bh = 34;
      let rx = p.anchor === "middle" ? p.x - bw / 2 : p.anchor === "start" ? p.x - 4 : p.x - bw + 4;
      rx = Math.max(4, Math.min(420 - bw - 4, rx));
      let ry = i === 0 ? p.y - 26 : i === 2 || i === 3 ? p.y - 2 : p.y - 18;
      ry = Math.max(4, Math.min(400 - bh - 4, ry));
      const dur = formatStudyDuration(s.study_ms);
      return `
        <g>
          <rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${bw}" height="${bh}" rx="8" fill="rgba(10,23,40,0.92)" stroke="${s.color}" stroke-opacity="0.55" stroke-width="1.1" />
          <text x="${(rx + bw / 2).toFixed(1)}" y="${(ry + 13).toFixed(1)}" text-anchor="middle" fill="#F1F5F9" font-size="11" font-weight="600">${escapeHtml(s.label)}</text>
          <text x="${(rx + bw / 2).toFixed(1)}" y="${(ry + 27).toFixed(1)}" text-anchor="middle" fill="${s.color}" font-size="10.5" font-family="var(--font-mono)">${s.time_pct}% · ${dur}</text>
        </g>`;
    })
    .join("");

  svg.innerHTML = `
    <defs>
      <linearGradient id="sonarSweepGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#22D3EE" stop-opacity="0" />
        <stop offset="100%" stop-color="#22D3EE" stop-opacity="0.24" />
      </linearGradient>
      <filter id="sonarGlow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="3.2" result="b" />
        <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
    </defs>
    <circle cx="${CX}" cy="${CY}" r="${R + 16}" fill="rgba(5,12,22,0.55)" stroke="rgba(56,189,248,0.22)" stroke-width="1" />
    ${ticks}
    ${rings}
    <g class="sonar-sweep-arm">
      <path d="M ${CX} ${CY} L ${CX} ${CY - R} A ${R} ${R} 0 0 1 ${(CX + R * 0.72).toFixed(1)} ${(CY - R * 0.69).toFixed(1)} Z" fill="url(#sonarSweepGrad)" />
      <line x1="${CX}" y1="${CY}" x2="${CX}" y2="${CY - R}" stroke="#22D3EE" stroke-opacity="0.5" stroke-width="1.3" />
    </g>
    ${axes}
    ${facets}
    <polygon points="${dataPoints()}" fill="none" stroke="#67E8F9" stroke-width="2.2" filter="url(#sonarGlow)" />
    <circle cx="${CX}" cy="${CY}" r="4.2" fill="#050C16" stroke="#22D3EE" stroke-width="1.8" />
    <circle cx="${CX}" cy="${CY}" r="1.6" fill="#22D3EE" />
    ${dots}
    ${labels}
  `;

  // Desglose de las 5 asignaturas (% de tiempo en Mnemosine + tiempo + cobertura de átomos)
  listEl.innerHTML = subjects
    .map((s) => {
      const dur = formatStudyDuration(s.study_ms);
      const covText =
        s.atoms_total > 0
          ? `${s.atoms_reviewed}/${s.atoms_total} átomos vistos (${s.coverage_pct}%)`
          : "Sin átomos aún";
      return `
        <div class="sonar-subj-row">
          <div class="sonar-subj-top">
            <div class="sonar-subj-name">
              <span class="sonar-subj-dot" style="background:${s.color};box-shadow:0 0 8px ${s.color}"></span>
              <span>${escapeHtml(s.asignatura)}</span>
            </div>
            <span class="mono" style="color:${s.color};font-weight:600;font-size:13.5px">${s.time_pct}% · ${dur}</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${Math.max(s.time_pct, s.study_ms > 0 ? 3 : 0)}%;background:${s.color}"></div>
          </div>
          <div class="sonar-subj-metrics">
            <span>${escapeHtml(covText)} · ${s.reps} rep.</span>
            ${
              s.atoms_total > 0
                ? `<button type="button" class="pill-btn subtle" data-sonar-train="${escapeHtml(s.asignatura)}" style="padding:3px 10px;font-size:11.5px;min-height:30px">▶ Entrenar</button>`
                : ""
            }
          </div>
        </div>
      `;
    })
    .join("");

  listEl.querySelectorAll("[data-sonar-train]").forEach((btn) => {
    btn.addEventListener("click", () => {
      startSession("5min", btn.dataset.sonarTrain);
    });
  });
}

async function deleteAtom(id) {
  if (!confirm("¿Eliminar este átomo de tu catálogo?")) return;
  try {
    await api(`/api/atoms/${encodeURIComponent(id)}`, { method: "DELETE" });
    await Promise.all([refreshAtoms(), refreshDashboard()]);
    renderBibliotecaView();
    if (AppState.view === "sonar") renderSonarView();
    showToast("Átomo eliminado.");
  } catch (err) {
    showToast(err.message);
  }
}

/* ==================== VISTA 4: ENTRADA RÁPIDA Y BANDEJA ==================== */
function populateSubjectDatalist() {
  const dl = document.getElementById("asignaturas-datalist");
  const set = new Set(AppState.atoms.map((a) => a.asignatura));
  (AppState.dashboard?.subjects || []).forEach((s) => set.add(s.asignatura));
  dl.innerHTML = Array.from(set).map((s) => `<option value="${escapeHtml(s)}"></option>`).join("");

  const tdl = document.getElementById("temas-datalist");
  if (tdl) {
    const tset = new Set(AppState.atoms.map((a) => a.tema || "General"));
    AppState.suggestions.forEach((s) => { if (s.tema) tset.add(s.tema); });
    tdl.innerHTML = Array.from(tset)
      .sort(compareTopics)
      .map((t) => `<option value="${escapeHtml(t)}"></option>`)
      .join("");
  }
}

function setFormImage(imagenPath, occlusions = []) {
  AppState.formImagePath = imagenPath || "";
  AppState.formOcclusions = Array.isArray(occlusions) ? occlusions.map((o) => ({ ...o })) : [];
  const editor = document.getElementById("occlusion-editor");
  const zone = document.getElementById("paste-zone");
  const img = document.getElementById("occlusion-img");
  if (!AppState.formImagePath) {
    editor.classList.add("hidden");
    zone.classList.remove("hidden");
    img.removeAttribute("src");
  } else {
    zone.classList.add("hidden");
    editor.classList.remove("hidden");
    img.src = `/data/images/${encodeURIComponent(AppState.formImagePath)}`;
  }
  renderOcclusionOverlay();
}

function renderOcclusionOverlay() {
  const ov = document.getElementById("occlusion-overlay");
  const cnt = document.getElementById("occ-count");
  if (!ov) return;
  if (cnt) cnt.textContent = String(AppState.formOcclusions.length);
  ov.innerHTML = AppState.formOcclusions
    .map(
      (o, i) =>
        `<div class="occ-rect editor-rect" style="left:${o.x * 100}%;top:${o.y * 100}%;width:${o.w * 100}%;height:${o.h * 100}%">${i + 1}</div>`
    )
    .join("");
}

async function uploadImageBlob(file) {
  if (!file || !file.type.startsWith("image/")) {
    showToast("Solo se admiten imágenes PNG, JPG o WebP.");
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const res = await api("/api/images/upload", {
        method: "POST",
        body: JSON.stringify({ data_url: reader.result }),
      });
      setFormImage(res.imagen_path, []);
      showToast("Captura cargada. Arrastra sobre ella si quieres tapar zonas (oclusión).");
    } catch (err) {
      showToast(err.message);
    }
  };
  reader.readAsDataURL(file);
}

function updateLivePreview() {
  const val = document.getElementById("f-contenido").value.trim();
  const prev = document.getElementById("f-preview");
  renderLiveFormulaPreview(prev, val, AppState.formType);
}

function resetAtomForm() {
  document.getElementById("atom-form").reset();
  document.getElementById("f-id").value = "";
  document.getElementById("f-suggestion-id").value = "";
  document.getElementById("form-heading").textContent = "Nuevo Átomo";
  document.getElementById("btn-save-atom").textContent = "Guardar en Mnemosine";
  document.getElementById("btn-cancel-edit").classList.add("hidden");
  setFormAtomType("formula");
  setFormImage("", []);
  updateLivePreview();
}

function setFormAtomType(t) {
  AppState.formType = t;
  document.querySelectorAll("[data-atom-type]").forEach((b) =>
    b.classList.toggle("active", b.dataset.atomType === t)
  );
  updateLivePreview();
}

function loadAtomIntoForm(atom) {
  switchView("entrada");
  document.getElementById("f-id").value = atom.id;
  document.getElementById("f-suggestion-id").value = "";
  document.getElementById("form-heading").textContent = "Editar Átomo";
  document.getElementById("btn-save-atom").textContent = "Guardar cambios";
  document.getElementById("btn-cancel-edit").classList.remove("hidden");
  setFormAtomType(atom.tipo || "formula");
  document.getElementById("f-asignatura").value = atom.asignatura || "";
  document.getElementById("f-tema").value = atom.tema || "";
  document.getElementById("f-titulo").value = atom.titulo || "";
  document.getElementById("f-simbolo").value = atom.simbolo || "";
  document.getElementById("f-contenido").value = atom.contenido_principal || "";
  document.getElementById("f-intuicion").value = atom.intuicion_breve || "";
  document.getElementById("f-pregunta").value = atom.pregunta_base || "";
  document.getElementById("f-bloques").value = (atom.bloques || []).join(", ");
  document.getElementById("f-distractores").value = (atom.distractores || []).join(", ");
  const ideasEl = document.getElementById("f-ideas");
  if (ideasEl) ideasEl.value = (atom.ideas_clave || []).join("\n");
  document.getElementById("f-trampas").value = (atom.trampas || []).join("\n");
  document.getElementById("f-unidades").value = atom.unidades || "";
  document.getElementById("f-prerrequisitos").value = (atom.prerrequisitos || []).join(", ");
  document.getElementById("f-validez").value = atom.condiciones_validez || "";
  document.getElementById("f-limites").value = atom.casos_limite || "";
  document.getElementById("f-mnemotecnia").value = atom.mnemotecnia || "";
  setFormImage(atom.imagen_path || "", atom.oclusiones || []);
  updateLivePreview();
}

function populateSuggestionFilters() {
  const sSel = document.getElementById("sug-subject-filter");
  const tSel = document.getElementById("sug-tema-filter");
  if (!sSel || !tSel) return;
  const curS = sSel.value;
  const curT = tSel.value;

  const subjs = Array.from(new Set(AppState.suggestions.map((x) => x.asignatura))).sort();
  sSel.innerHTML = `<option value="">Todas las asignaturas</option>` +
    subjs.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
  if (subjs.includes(curS)) sSel.value = curS;

  const activeS = sSel.value;
  const temas = Array.from(
    new Set(
      AppState.suggestions
        .filter((x) => !activeS || x.asignatura === activeS)
        .map((x) => x.tema || "General")
    )
  ).sort(compareTopics);
  tSel.innerHTML = `<option value="">Todos los temas</option>` +
    temas.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
  if (temas.includes(curT)) tSel.value = curT;
}

function getVisibleSuggestions() {
  const sFilter = document.getElementById("sug-subject-filter")?.value || "";
  const tFilter = document.getElementById("sug-tema-filter")?.value || "";
  return AppState.suggestions.filter(
    (s) => (!sFilter || s.asignatura === sFilter) && (!tFilter || (s.tema || "General") === tFilter)
  );
}

function updateSelectedSugCount() {
  const el = document.getElementById("sug-selected-count");
  if (el) el.textContent = String(AppState.selectedSuggestionIds.size);
}

function renderSuggestions() {
  populateSuggestionFilters();
  const list = document.getElementById("suggestions-list");
  const visible = getVisibleSuggestions();
  updateSelectedSugCount();

  if (!visible || visible.length === 0) {
    list.innerHTML = `<p class="muted-label">No hay sugerencias para este filtro en barcos.</p>`;
    return;
  }

  list.innerHTML = visible
    .map((s) => {
      const dotCol = s.fuente === "olvidables.md" ? "coral" : s.fuente.startsWith("Resumen_") ? "aqua" : "indigo";
      const checked = AppState.selectedSuggestionIds.has(s.id) ? "checked" : "";
      return `
        <div class="sug-card">
          <div class="sug-top">
            <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer">
              <input type="checkbox" class="sug-chk" data-sug-chk="${escapeHtml(s.id)}" ${checked} style="margin-top:3px" />
              <span class="sug-title">${escapeHtml(s.titulo)}</span>
            </label>
            <span class="muted-label mono" style="flex-shrink:0"><i class="dot ${dotCol}"></i>${escapeHtml(s.fuente)}</span>
          </div>
          <div class="sug-snippet"><strong>${escapeHtml(s.tema || "General")}</strong> · ${escapeHtml(s.asignatura)}<br>${escapeHtml(s.intuicion_breve || s.contenido_principal)}</div>
          <div class="sug-actions">
            <button type="button" class="pill-btn" style="border-color:rgba(34,211,238,0.55);color:var(--cyan)" data-sug-add="${escapeHtml(s.id)}">+ Añadir ya</button>
            <button type="button" class="pill-btn" data-sug-load="${escapeHtml(s.id)}">Editar antes</button>
            <button type="button" class="pill-btn subtle" data-sug-dismiss="${escapeHtml(s.id)}">Descartar</button>
          </div>
        </div>
      `;
    })
    .join("");

  list.querySelectorAll("[data-sug-chk]").forEach((chk) => {
    chk.addEventListener("change", () => {
      const id = chk.dataset.sugChk;
      if (chk.checked) AppState.selectedSuggestionIds.add(id);
      else AppState.selectedSuggestionIds.delete(id);
      updateSelectedSugCount();
    });
  });

  list.querySelectorAll("[data-sug-add]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const sug = AppState.suggestions.find((x) => x.id === btn.dataset.sugAdd);
      if (!sug) return;
      try {
        await api("/api/atoms", {
          method: "POST",
          body: JSON.stringify({
            tipo: sug.tipo || "concepto",
            asignatura: sug.asignatura || "General",
            tema: sug.tema || "General",
            simbolo: sug.simbolo || "",
            titulo: sug.titulo,
            pregunta_base: sug.pregunta_base || "",
            contenido_principal: sug.contenido_principal || sug.titulo,
            intuicion_breve: sug.intuicion_breve || "",
            ideas_clave: sug.ideas_clave || [],
            bloques: sug.bloques || [],
            distractores: sug.distractores || [],
            unidades: sug.unidades || "",
            trampas: sug.trampas || [],
            mnemotecnia: sug.mnemotecnia || "",
            fuente: `barcos/${sug.fuente}`,
            suggestion_id: sug.id,
          }),
        });
        await Promise.all([refreshAtoms(), refreshDashboard(), refreshSuggestions()]);
        showToast(`«${sug.titulo}» añadido a tu Biblioteca.`);
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  list.querySelectorAll("[data-sug-load]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sug = AppState.suggestions.find((x) => x.id === btn.dataset.sugLoad);
      if (!sug) return;
      resetAtomForm();
      document.getElementById("f-suggestion-id").value = sug.id;
      setFormAtomType(sug.tipo || "concepto");
      document.getElementById("f-asignatura").value = sug.asignatura || "";
      document.getElementById("f-tema").value = sug.tema || "";
      document.getElementById("f-simbolo").value = sug.simbolo || "";
      document.getElementById("f-titulo").value = sug.titulo || "";
      document.getElementById("f-pregunta").value = sug.pregunta_base || "";
      document.getElementById("f-contenido").value = sug.contenido_principal || "";
      document.getElementById("f-intuicion").value = sug.intuicion_breve || "";
      document.getElementById("f-bloques").value = (sug.bloques || []).join(", ");
      document.getElementById("f-distractores").value = (sug.distractores || []).join(", ");
      document.getElementById("f-unidades").value = sug.unidades || "";
      const ideasEl = document.getElementById("f-ideas");
      if (ideasEl) ideasEl.value = (sug.ideas_clave || []).join("\n");
      document.getElementById("f-trampas").value = (sug.trampas || []).join("\n");
      document.getElementById("f-mnemotecnia").value = sug.mnemotecnia || "";
      updateLivePreview();
      showToast("Cargado a la izquierda: ajusta lo que quieras y pulsa «Guardar en Mnemosine».");
    });
  });

  list.querySelectorAll("[data-sug-dismiss]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api("/api/suggestions/dismiss", {
        method: "POST",
        body: JSON.stringify({ suggestion_id: btn.dataset.sugDismiss }),
      });
      await refreshSuggestions();
      showToast("Sugerencia descartada.");
    });
  });
}

/* ==================== EVENTOS GLOBALES Y ATAJOS DE TECLADO ==================== */
function bindEvents() {
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.addEventListener("click", () => switchView(b.dataset.view));
  });

  document.querySelectorAll("[data-energy]").forEach((b) => {
    b.addEventListener("click", () => {
      AppState.energy = b.dataset.energy;
      document.querySelectorAll("[data-energy]").forEach((x) =>
        x.classList.toggle("active", x.dataset.energy === AppState.energy)
      );
      showToast(
        AppState.energy === "cansado"
          ? "Modo Cansado activo: FSRS amortiguará penalizaciones sobre dificultad."
          : "Modo Normal activo."
      );
    });
  });

  document.querySelectorAll("[data-type-filter]").forEach((b) => {
    b.addEventListener("click", () => {
      AppState.typeFilter = b.dataset.typeFilter || "all";
      document.querySelectorAll("[data-type-filter]").forEach((x) =>
        x.classList.toggle("active", x.dataset.typeFilter === AppState.typeFilter)
      );
    });
  });

  ["hoy-subject-filter", "arena-subject-filter"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", (e) => {
      AppState.subjectFilter = e.target.value || "";
      AppState.temaFilter = "";
      populateSessionScopeFilters(AppState.dashboard?.subjects || []);
    });
  });

  ["hoy-tema-filter", "arena-tema-filter"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", (e) => {
      AppState.temaFilter = e.target.value || "";
      populateSessionScopeFilters(AppState.dashboard?.subjects || []);
    });
  });

  document.querySelectorAll("[data-start-session]").forEach((b) => {
    b.addEventListener("click", () => startSession(b.dataset.startSession));
  });

  document.getElementById("btn-open-inbox").addEventListener("click", () => switchView("entrada"));
  document.getElementById("btn-back-hoy").addEventListener("click", () => switchView("hoy"));
  document.getElementById("btn-close-session").addEventListener("click", closeSession);
  document.getElementById("btn-start-wakeful").addEventListener("click", startWakefulTimer);

  // Importador de paquetes JSON con vista previa previa a guardar
  let pendingImportAtoms = [];
  const fileInput = document.getElementById("import-json-file");
  document.getElementById("btn-import-json").addEventListener("click", () => fileInput.click());
  document.getElementById("btn-cancel-import").addEventListener("click", () => {
    pendingImportAtoms = [];
    fileInput.value = "";
    document.getElementById("import-preview-box").classList.add("hidden");
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.atoms) ? parsed.atoms : []);
      if (list.length === 0) {
        showToast("El archivo JSON no contiene átomos válidos.");
        return;
      }
      pendingImportAtoms = list;
      document.getElementById("import-preview-title").textContent =
        `Paquete «${file.name}» · ${list.length} átomo(s) detectados`;
      document.getElementById("import-preview-list").innerHTML = list
        .map((a) => `<div>• <strong>${escapeHtml(a.titulo || "(Sin título)")}</strong> <span class="muted-label">(${escapeHtml(a.asignatura || "General")} · ${escapeHtml(a.tipo || "formula")})</span></div>`)
        .join("");
      document.getElementById("import-preview-box").classList.remove("hidden");
    } catch (_) {
      showToast("Error al leer el archivo JSON. Verifica el formato.");
    }
  });

  document.getElementById("btn-confirm-import").addEventListener("click", async () => {
    if (pendingImportAtoms.length === 0) return;
    try {
      const res = await api("/api/atoms/import", {
        method: "POST",
        body: JSON.stringify({ atoms: pendingImportAtoms }),
      });
      pendingImportAtoms = [];
      fileInput.value = "";
      document.getElementById("import-preview-box").classList.add("hidden");
      await Promise.all([refreshAtoms(), refreshDashboard()]);
      showToast(`Importación completada: ${res.added} nuevos, ${res.updated} actualizados.`);
    } catch (err) {
      showToast(err.message);
    }
  });

  // Arena controls
  document.getElementById("btn-toggle-hint").addEventListener("click", () => {
    document.getElementById("hint-box").classList.toggle("hidden");
  });

  document.querySelectorAll(".mode-btn").forEach((b) => {
    b.addEventListener("click", () => {
      if (AppState.session.revealed) return;
      stopVoiceRecognition();
      const prevMode = AppState.session.mode;
      const nextMode = b.dataset.mode;
      AppState.session.userPinnedMode = nextMode;
      // Si cambia entre Voz y Escribir, conservar el texto ya redactado/dictado
      if (prevMode === "voz" && nextMode === "teclado" && !AppState.session.typedAnswer && AppState.session.voiceTranscript) {
        AppState.session.typedAnswer = AppState.session.voiceTranscript;
      } else if (prevMode === "teclado" && nextMode === "voz" && !AppState.session.voiceTranscript && AppState.session.typedAnswer) {
        AppState.session.voiceTranscript = AppState.session.typedAnswer;
      }
      AppState.session.mode = nextMode;
      syncModeButtons();
      const atom = getCurrentAtom();
      if (atom) renderResponseMode(atom);
    });
  });

  document.querySelectorAll(".conf-btn").forEach((b) => {
    b.addEventListener("click", () => {
      AppState.session.confidence = b.dataset.conf;
      syncConfidenceButtons();
    });
  });

  document.getElementById("btn-check-answer").addEventListener("click", revealSolution);
  document.querySelectorAll(".grade-btn").forEach((b) => {
    b.addEventListener("click", () => submitGrade(Number(b.dataset.grade)));
  });
  document.getElementById("btn-undo-grade")?.addEventListener("click", undoLastGrade);
  document.getElementById("btn-next-challenge").addEventListener("click", nextChallenge);
  document.getElementById("btn-arena-quick-edit")?.addEventListener("click", () => toggleArenaQuickEdit());
  document.getElementById("btn-qe-cancel")?.addEventListener("click", () => toggleArenaQuickEdit(false));
  document.getElementById("btn-qe-save")?.addEventListener("click", saveArenaQuickEdit);
  document.getElementById("btn-qe-full")?.addEventListener("click", () => {
    const atom = getCurrentAtom();
    if (!atom) return;
    toggleArenaQuickEdit(false);
    loadAtomIntoForm(atom);
  });

  // Biblioteca controls
  document.getElementById("bib-subject-filter")?.addEventListener("change", () => {
    populateBibTemaFilter();
    renderBibliotecaView();
  });
  document.getElementById("bib-tema-filter")?.addEventListener("change", renderBibliotecaView);
  document.getElementById("bib-search")?.addEventListener("input", renderBibliotecaView);
  document.getElementById("btn-bib-new")?.addEventListener("click", () => {
    resetAtomForm();
    switchView("entrada");
  });
  document.getElementById("btn-bib-leeches")?.addEventListener("click", (e) => {
    bibOnlyLeeches = !bibOnlyLeeches;
    e.currentTarget.classList.toggle("active", bibOnlyLeeches);
    renderBibliotecaView();
  });
  document.getElementById("btn-clear-examples-bib")?.addEventListener("click", async () => {
    if (!confirm("¿Eliminar los átomos marcados como ejemplo inicial?")) return;
    await api("/api/atoms/clear-examples", { method: "POST", body: "{}" });
    await Promise.all([refreshAtoms(), refreshDashboard()]);
    renderBibliotecaView();
    showToast("Ejemplos iniciales eliminados.");
  });

  // Captura Ctrl+V y editor de oclusión visual
  const imgFileInput = document.getElementById("f-image-file");
  document.getElementById("paste-zone")?.addEventListener("click", () => imgFileInput?.click());
  imgFileInput?.addEventListener("change", () => {
    const f = imgFileInput.files && imgFileInput.files[0];
    if (f) uploadImageBlob(f);
    imgFileInput.value = "";
  });

  document.addEventListener("paste", (e) => {
    if (AppState.view !== "entrada") return;
    const items = e.clipboardData?.items || [];
    for (const it of items) {
      if (it.type && it.type.startsWith("image/")) {
        e.preventDefault();
        const blob = it.getAsFile();
        if (blob) uploadImageBlob(blob);
        break;
      }
    }
  });

  document.getElementById("btn-undo-occ")?.addEventListener("click", () => {
    AppState.formOcclusions.pop();
    renderOcclusionOverlay();
  });
  document.getElementById("btn-clear-img")?.addEventListener("click", () => setFormImage("", []));

  // Dibujar rectángulos de oclusión arrastrando sobre la imagen
  const occStage = document.getElementById("occlusion-stage");
  let dragStart = null;
  let draftRect = null;
  occStage?.addEventListener("mousedown", (e) => {
    if (!AppState.formImagePath) return;
    const rect = occStage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    dragStart = {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
    draftRect = { x: dragStart.x, y: dragStart.y, w: 0, h: 0 };
  });

  window.addEventListener("mousemove", (e) => {
    if (!dragStart || !occStage) return;
    const rect = occStage.getBoundingClientRect();
    const curX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const curY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    draftRect = {
      x: Math.min(dragStart.x, curX),
      y: Math.min(dragStart.y, curY),
      w: Math.abs(curX - dragStart.x),
      h: Math.abs(curY - dragStart.y),
    };
    renderOcclusionOverlay();
    const ov = document.getElementById("occlusion-overlay");
    if (ov && draftRect.w > 0.01 && draftRect.h > 0.01) {
      ov.innerHTML += `<div class="occ-rect editor-rect" style="left:${draftRect.x * 100}%;top:${draftRect.y * 100}%;width:${draftRect.w * 100}%;height:${draftRect.h * 100}%"></div>`;
    }
  });

  window.addEventListener("mouseup", () => {
    if (!dragStart) return;
    if (draftRect && draftRect.w >= 0.03 && draftRect.h >= 0.03) {
      AppState.formOcclusions.push({
        x: Number(draftRect.x.toFixed(4)),
        y: Number(draftRect.y.toFixed(4)),
        w: Number(draftRect.w.toFixed(4)),
        h: Number(draftRect.h.toFixed(4)),
      });
    }
    dragStart = null;
    draftRect = null;
    renderOcclusionOverlay();
  });

  // Filtros y selección múltiple por casillas en Bandeja barcos
  document.getElementById("sug-subject-filter")?.addEventListener("change", () => {
    document.getElementById("sug-select-all").checked = false;
    renderSuggestions();
  });
  document.getElementById("sug-tema-filter")?.addEventListener("change", () => {
    document.getElementById("sug-select-all").checked = false;
    renderSuggestions();
  });
  document.getElementById("sug-select-all")?.addEventListener("change", (e) => {
    const visible = getVisibleSuggestions();
    if (e.target.checked) visible.forEach((s) => AppState.selectedSuggestionIds.add(s.id));
    else visible.forEach((s) => AppState.selectedSuggestionIds.delete(s.id));
    renderSuggestions();
  });
  document.getElementById("btn-batch-add-sug")?.addEventListener("click", async () => {
    const selected = AppState.suggestions.filter((s) => AppState.selectedSuggestionIds.has(s.id));
    if (selected.length === 0) {
      showToast("Marca al menos una casilla en la bandeja.");
      return;
    }
    try {
      const res = await api("/api/atoms/batch-add", {
        method: "POST",
        body: JSON.stringify({
          items: selected.map((s) => ({
            tipo: s.tipo || "concepto",
            asignatura: s.asignatura || "General",
            tema: s.tema || "General",
            simbolo: s.simbolo || "",
            titulo: s.titulo,
            pregunta_base: s.pregunta_base || "",
            contenido_principal: s.contenido_principal || s.titulo,
            intuicion_breve: s.intuicion_breve || "",
            ideas_clave: s.ideas_clave || [],
            bloques: s.bloques || [],
            distractores: s.distractores || [],
            unidades: s.unidades || "",
            trampas: s.trampas || [],
            mnemotecnia: s.mnemotecnia || "",
            fuente: `barcos/${s.fuente}`,
            suggestion_id: s.id,
          })),
        }),
      });
      AppState.selectedSuggestionIds.clear();
      document.getElementById("sug-select-all").checked = false;
      await Promise.all([refreshAtoms(), refreshDashboard(), refreshSuggestions()]);
      showToast(`${res.added} elemento(s) añadidos a tu Biblioteca.`);
    } catch (err) {
      showToast(err.message);
    }
  });

  // Formulario de entrada
  document.querySelectorAll("[data-atom-type]").forEach((b) => {
    b.addEventListener("click", () => setFormAtomType(b.dataset.atomType));
  });
  const fContenidoEl = document.getElementById("f-contenido");
  const fPalEl = document.getElementById("f-sym-palette");
  fContenidoEl.addEventListener("input", updateLivePreview);
  if (fPalEl && fContenidoEl) {
    mountSymbolPalette(fPalEl, fContenidoEl, () => updateLivePreview());
  }
  document.getElementById("btn-cancel-edit").addEventListener("click", resetAtomForm);

  document.getElementById("atom-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const editId = document.getElementById("f-id").value.trim();
    const contenidoVal = document.getElementById("f-contenido").value.trim();
    if (!contenidoVal && !AppState.formImagePath) {
      showToast("Escribe una fórmula/definición o pega una captura con Ctrl+V.");
      return;
    }
    const payload = {
      tipo: AppState.formType,
      asignatura: document.getElementById("f-asignatura").value.trim(),
      tema: document.getElementById("f-tema").value.trim() || "General",
      titulo: document.getElementById("f-titulo").value.trim(),
      simbolo: document.getElementById("f-simbolo").value.trim(),
      contenido_principal: contenidoVal,
      imagen_path: AppState.formImagePath,
      oclusiones: AppState.formOcclusions,
      intuicion_breve: document.getElementById("f-intuicion").value.trim(),
      pregunta_base: document.getElementById("f-pregunta").value.trim(),
      ideas_clave: document.getElementById("f-ideas")?.value.trim() || "",
      bloques: document.getElementById("f-bloques").value.trim(),
      distractores: document.getElementById("f-distractores").value.trim(),
      trampas: document.getElementById("f-trampas").value.trim(),
      unidades: document.getElementById("f-unidades").value.trim(),
      prerrequisitos: document.getElementById("f-prerrequisitos").value.trim(),
      condiciones_validez: document.getElementById("f-validez").value.trim(),
      casos_limite: document.getElementById("f-limites").value.trim(),
      mnemotecnia: document.getElementById("f-mnemotecnia").value.trim(),
      suggestion_id: document.getElementById("f-suggestion-id").value.trim() || undefined,
    };

    try {
      if (editId) {
        await api(`/api/atoms/${encodeURIComponent(editId)}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        showToast("Átomo actualizado.");
      } else {
        await api("/api/atoms", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        showToast("Átomo guardado en Mnemosine.");
      }
      resetAtomForm();
      await Promise.all([refreshAtoms(), refreshDashboard(), refreshSuggestions()]);
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById("btn-reset-suggestions").addEventListener("click", async () => {
    await api("/api/suggestions/reset", { method: "POST", body: "{}" });
    await refreshSuggestions();
    showToast("Sugerencias restauradas.");
  });

  // Atajos de teclado en Arena (solo si no se está escribiendo en un input)
  document.addEventListener("keydown", (e) => {
    if (AppState.view !== "arena" || !AppState.session.active) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "textarea") {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !AppState.session.revealed) {
        e.preventDefault();
        revealSolution();
      }
      return;
    }
    if (tag === "input") {
      if (e.target.id === "kb-input" && e.key === "Enter" && !AppState.session.revealed) {
        e.preventDefault();
        revealSolution();
      }
      return;
    }

    if (!AppState.session.revealed) {
      if (e.key === "1") { AppState.session.confidence = "seguro"; syncConfidenceButtons(); }
      if (e.key === "2") { AppState.session.confidence = "dudo"; syncConfidenceButtons(); }
      if (e.key === "3") { AppState.session.confidence = "en_blanco"; syncConfidenceButtons(); }
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        revealSolution();
      }
    } else if (!AppState.session.graded) {
      if (["1", "2", "3", "4"].includes(e.key)) {
        submitGrade(Number(e.key));
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      nextChallenge();
    }
  });
}

/* ==================== SINCRONIZACIÓN PC <-> IPHONE Y SERVICE WORKER ==================== */
function formatSyncTime(isoStr) {
  if (!isoStr) return "Nunca";
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return d.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch (_) {
    return isoStr;
  }
}

function updateSyncBadges(status) {
  AppState.syncStatus = status || null;
  const st = (status && status.last_status) || "unconfigured";
  const configured = Boolean(status && status.configured);
  const dotClass =
    st === "syncing"
      ? "sync-dot syncing"
      : st === "ok"
      ? "sync-dot ok"
      : st === "error"
      ? "sync-dot error"
      : st === "offline"
      ? "sync-dot offline"
      : "sync-dot";

  const shortText = !configured
    ? "Sin sync"
    : st === "syncing"
    ? "Sincronizando…"
    : st === "ok"
    ? "Al día"
    : st === "offline"
    ? "Offline"
    : st === "error"
    ? "Error sync"
    : "Listo";

  ["sync-dot-sidebar", "sync-dot-header", "sync-dot-modal"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.className = dotClass;
  });
  const lblSide = document.getElementById("sync-label-sidebar");
  const lblHead = document.getElementById("sync-label-header");
  if (lblSide) lblSide.textContent = configured ? `Sync · ${shortText}` : "Sincronizar";
  if (lblHead) lblHead.textContent = shortText;

  const statusTextEl = document.getElementById("sync-status-text");
  const lastTimeEl = document.getElementById("sync-last-time");
  const errEl = document.getElementById("sync-error-msg");
  const modeEl = document.getElementById("sync-modal-mode");
  if (modeEl) {
    modeEl.textContent =
      AppState.runtimeMode === "desktop"
        ? "Modo PC (Windows · sincroniza al arrancar y tras cada repaso)"
        : "Modo iPhone / Offline (funciona sin PC · sincroniza al conectar)";
  }
  if (statusTextEl) {
    statusTextEl.textContent = !configured
      ? "Sin configurar (opcional)"
      : st === "syncing"
      ? "Sincronizando con tu Gist privado…"
      : st === "ok"
      ? "Sincronizado con la nube"
      : st === "offline"
      ? "Sin conexión (cambios guardados en este dispositivo)"
      : st === "error"
      ? "Error al sincronizar"
      : "Configurado";
  }
  if (lastTimeEl) {
    lastTimeEl.textContent = status && status.last_sync_at ? formatSyncTime(status.last_sync_at) : "—";
  }
  if (errEl) {
    const errMsg = status && status.last_error ? status.last_error : "";
    errEl.textContent = errMsg;
    errEl.classList.toggle("hidden", !errMsg);
  }

  const pwaWrap = document.getElementById("sync-pwa-url-wrap");
  if (pwaWrap) pwaWrap.classList.toggle("hidden", AppState.runtimeMode !== "desktop");

  const copyBtn = document.getElementById("btn-copy-iphone-link");
  if (copyBtn) {
    const hasLink = Boolean(AppState.runtimeMode === "desktop" && status && status.iphone_setup_url);
    copyBtn.classList.toggle("hidden", !hasLink);
    copyBtn.dataset.url = hasLink ? status.iphone_setup_url : "";
  }
}

async function fetchSyncStatus() {
  if (AppState.runtimeMode === "desktop") {
    try {
      const st = await api("/api/sync/status");
      updateSyncBadges(st);
      return st;
    } catch (_) {
      return null;
    }
  } else if (window.MnemosineCloudSync) {
    const st = window.MnemosineCloudSync.getStatus();
    updateSyncBadges(st);
    return st;
  }
  return null;
}

async function openSyncModal() {
  const modal = document.getElementById("sync-modal");
  if (!modal) return;
  const st = await fetchSyncStatus();
  const gistInput = document.getElementById("sync-gist-input");
  const pwaInput = document.getElementById("sync-pwa-url-input");
  const tokenInput = document.getElementById("sync-token-input");
  if (gistInput && st) gistInput.value = st.gist_id || "";
  if (pwaInput && st) pwaInput.value = st.pwa_url || "";
  if (tokenInput) {
    tokenInput.value = "";
    tokenInput.placeholder =
      st && st.token_masked ? `Token guardado (${st.token_masked}) · deja vacío para mantener` : "ghp_... o github_pat_...";
  }
  modal.classList.remove("hidden");
}

function closeSyncModal() {
  const modal = document.getElementById("sync-modal");
  if (modal) modal.classList.add("hidden");
}

async function runManualSync(silent = false) {
  updateSyncBadges(Object.assign({}, AppState.syncStatus || {}, { configured: true, last_status: "syncing" }));
  try {
    if (AppState.runtimeMode === "desktop") {
      const data = await api("/api/sync/now", { method: "POST", body: "{}" });
      if (data.status) updateSyncBadges(data.status);
      if (data.result && data.result.ok) {
        await Promise.all([refreshDashboard(), refreshAtoms()]);
        if (!silent) showToast(`Sincronizado (${data.result.atoms_total} átomos).`);
      } else if (!silent && data.result && data.result.error) {
        showToast(data.result.error);
      }
    } else if (window.MnemosineCloudSync) {
      const res = await window.MnemosineCloudSync.syncNow();
      updateSyncBadges(window.MnemosineCloudSync.getStatus());
      if (res && res.ok) {
        await Promise.all([refreshDashboard(), refreshAtoms()]);
        if (!silent) showToast(`Sincronizado (${res.atoms_total} átomos).`);
      } else if (!silent && res && res.error) {
        showToast(res.error);
      }
    }
  } catch (err) {
    if (!silent) showToast(err.message || "Error al sincronizar.");
    await fetchSyncStatus();
  }
}

function bindSyncEvents() {
  document.getElementById("btn-sync-sidebar")?.addEventListener("click", openSyncModal);
  document.getElementById("btn-sync-header")?.addEventListener("click", openSyncModal);
  document.getElementById("btn-close-sync-modal")?.addEventListener("click", closeSyncModal);
  document.getElementById("sync-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "sync-modal") closeSyncModal();
  });

  document.getElementById("btn-sync-now")?.addEventListener("click", () => runManualSync(false));

  document.getElementById("sync-config-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const tokenVal = document.getElementById("sync-token-input").value.trim();
    const gistVal = document.getElementById("sync-gist-input").value.trim();
    const pwaVal = document.getElementById("sync-pwa-url-input")?.value.trim() || "";
    const btn = document.getElementById("btn-save-sync-cfg");
    if (btn) btn.disabled = true;
    try {
      if (AppState.runtimeMode === "desktop") {
        // Si dejó el token vacío pero ya había uno guardado, solo pedir el token si nunca se configuró
        const data = await api("/api/sync/config", {
          method: "POST",
          body: JSON.stringify({ token: tokenVal, gist_id: gistVal, pwa_url: pwaVal }),
        });
        if (data.status) updateSyncBadges(data.status);
        document.getElementById("sync-gist-input").value = (data.status && data.status.gist_id) || gistVal;
        document.getElementById("sync-token-input").value = "";
        await Promise.all([refreshDashboard(), refreshAtoms()]);
        showToast("Sincronización configurada y actualizada.");
      } else if (window.MnemosineCloudSync) {
        const res = await window.MnemosineCloudSync.configure(tokenVal, gistVal);
        updateSyncBadges(window.MnemosineCloudSync.getStatus());
        if (res && res.ok) {
          document.getElementById("sync-gist-input").value = window.MnemosineCloudSync.getStatus().gist_id || gistVal;
          document.getElementById("sync-token-input").value = "";
          await Promise.all([refreshDashboard(), refreshAtoms()]);
          showToast(`Conectado y sincronizado (${res.atoms_total} átomos).`);
        } else {
          showToast((res && res.error) || "Revisa el token y el Gist ID.");
        }
      }
    } catch (err) {
      showToast(err.message || "Error guardando la configuración.");
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById("btn-copy-iphone-link")?.addEventListener("click", async (e) => {
    const url = e.currentTarget.dataset.url || "";
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showToast("Enlace rápido copiado. Ábrelo en Safari en tu iPhone.");
    } catch (_) {
      window.prompt("Copia este enlace y ábrelo en Safari en tu iPhone:", url);
    }
  });

  document.getElementById("btn-backup-export")?.addEventListener("click", () => {
    if (AppState.runtimeMode === "desktop") {
      window.location.href = "/api/backup/full";
    } else if (window.MnemosineOfflineStore) {
      const backup = window.MnemosineOfflineStore.exportFullBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "mnemosine_backup_completo.json";
      a.click();
      URL.revokeObjectURL(url);
    }
  });

  const restoreInput = document.getElementById("backup-restore-file");
  document.getElementById("btn-backup-import")?.addEventListener("click", () => restoreInput?.click());
  restoreInput?.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (AppState.runtimeMode === "desktop") {
        const res = await api("/api/backup/restore", { method: "POST", body: JSON.stringify(parsed) });
        showToast(`Copia fusionada (${res.total} átomos).`);
      } else if (window.MnemosineOfflineStore) {
        const res = window.MnemosineOfflineStore.importFullBackup(parsed);
        showToast(`Copia fusionada (${res.total} átomos).`);
      }
      await Promise.all([refreshDashboard(), refreshAtoms()]);
    } catch (err) {
      showToast(err.message || "Error al restaurar la copia.");
    } finally {
      restoreInput.value = "";
    }
  });
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    const isSecure =
      window.location.protocol === "https:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    if (isSecure) {
      navigator.serviceWorker.register("./sw.js").catch(() => {
        // Silencioso si el navegador restringe SW en este origen
      });
    }
  }
}

window.refreshAfterCloudSync = async function () {
  await Promise.all([refreshDashboard(), refreshAtoms()]);
  populateSubjectDatalist();
};

/* ==================== ARRANQUE ==================== */
window.addEventListener("DOMContentLoaded", async () => {
  registerServiceWorker();
  const gotMagicConfig = window.MnemosineCloudSync ? window.MnemosineCloudSync.checkMagicHash() : false;
  await detectRuntimeMode();
  bindEvents();
  bindSyncEvents();

  if (AppState.runtimeMode === "offline" && window.MnemosineCloudSync) {
    window.MnemosineCloudSync.initAutoListeners((st) => updateSyncBadges(st));
    const sub = document.getElementById("hoy-subtitle");
    if (sub) sub.textContent = "Motor FSRS offline · sincronizado con tu PC";
    // Ocultar Bandeja barcos en modo offline (solo PC)
    document.getElementById("btn-open-inbox")?.classList.add("hidden");
  }

  await Promise.all([refreshDashboard(), refreshAtoms(), refreshSuggestions()]);
  populateSubjectDatalist();
  await fetchSyncStatus();

  if (AppState.runtimeMode === "offline" && window.MnemosineCloudSync && window.MnemosineCloudSync.isConfigured()) {
    // Al abrir en iPhone, sincroniza automáticamente para arrancar desde el último avance
    await runManualSync(!gotMagicConfig);
    if (gotMagicConfig) showToast("iPhone conectado automáticamente con tu PC.");
  } else if (AppState.runtimeMode === "desktop") {
    // Si el servidor PC lanzó sync al arrancar en segundo plano, refrescar suavemente tras 2.5 s
    setTimeout(async () => {
      const st = await fetchSyncStatus();
      if (st && st.configured && st.last_status === "ok") {
        await Promise.all([refreshDashboard(), refreshAtoms()]);
      }
    }, 2500);
  }
});
