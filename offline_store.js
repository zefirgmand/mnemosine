/**
 * Objetivo de este archivo: Implementar el almacén local persistente y la API local offline
 * de Mnemosine en el navegador (iPhone PWA / sin PC encendido), incluyendo generación de
 * dashboard, colas adaptativas FSRS/FIRe, edición de átomos, exportación local y fusión
 * inteligente bidireccional compatible 1:1 con core/storage.py y core/cloud_sync.py.
 */

(function (global) {
  "use strict";

  const LS_CATALOG = "mnemosine_catalog_v1";
  const LS_STATE = "mnemosine_state_v1";

  function fsrs() {
    return global.MnemosineFSRS;
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function naturalTopicCompare(a, b) {
    function keyOf(tema) {
      const s = String(tema || "").trim();
      const low = s.toLowerCase();
      if (!s || low === "general") return [2, 9999, low];
      const m = s.match(/(\d+)/);
      if (m) return [0, parseInt(m[1], 10), low];
      return [1, 0, low];
    }
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (ka[0] !== kb[0]) return ka[0] - kb[0];
    if (ka[1] !== kb[1]) return ka[1] - kb[1];
    return ka[2].localeCompare(kb[2], "es");
  }

  function defaultState() {
    return {
      desired_retention: 0.89,
      daily_new_limit: 10,
      active_days: [],
      sessions_completed: 0,
      dismissed_suggestions: [],
      imported_suggestions: [],
      retention_trend: [82, 84, 83, 86, 87, 88],
      deleted_ids: {},
      study_time_ms_by_subject: {},
      exams_cache: [],
      exams_cache_updated_at: null,
      updated_at: fsrs().nowIso(),
    };
  }

  function loadCatalog() {
    try {
      const raw = localStorage.getItem(LS_CATALOG);
      if (!raw) return [];
      const data = JSON.parse(raw);
      if (!Array.isArray(data)) return [];
      return data.map((atom) => {
        if (!atom.memory || typeof atom.memory !== "object") {
          atom.memory = fsrs().defaultMemoryState();
        }
        if (atom.imagen_path === undefined) atom.imagen_path = "";
        if (!Array.isArray(atom.oclusiones)) atom.oclusiones = [];
        if (!Array.isArray(atom.ideas_clave)) atom.ideas_clave = [];
        return atom;
      });
    } catch (_) {
      return [];
    }
  }

  function saveCatalog(atoms) {
    localStorage.setItem(LS_CATALOG, JSON.stringify(atoms || []));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_STATE);
      if (!raw) {
        const st = defaultState();
        saveState(st);
        return st;
      }
      const parsed = JSON.parse(raw);
      return Object.assign(defaultState(), parsed || {});
    } catch (_) {
      return defaultState();
    }
  }

  function saveState(state) {
    const next = Object.assign(defaultState(), state || {});
    next.updated_at = fsrs().nowIso();
    localStorage.setItem(LS_STATE, JSON.stringify(next));
    return next;
  }

  function recordActivity(state, completedSession = false) {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const days = Array.isArray(state.active_days) ? state.active_days.slice() : [];
    if (!days.includes(today)) days.push(today);
    state.active_days = days.slice(-120);
    if (completedSession) {
      state.sessions_completed = Number(state.sessions_completed || 0) + 1;
    }
    return saveState(state);
  }

  function recomputeExamDays(examsCache) {
    if (!Array.isArray(examsCache)) return [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return examsCache.map((ex) => {
      const copy = Object.assign({}, ex);
      if (copy.fecha_iso) {
        const dt = new Date(copy.fecha_iso + "T00:00:00");
        if (!Number.isNaN(dt.getTime())) {
          copy.dias_restantes = Math.round((dt.getTime() - today.getTime()) / 86400000);
        }
      }
      return copy;
    });
  }

  function daysToExamFor(subject, exams) {
    const subjLow = String(subject || "").toLowerCase();
    for (const ex of exams || []) {
      const exLow = String(ex.asignatura || "").toLowerCase();
      if (subjLow === exLow || subjLow.includes(exLow) || exLow.includes(subjLow)) {
        return Number(ex.dias_restantes);
      }
    }
    return null;
  }

  function enrichAtom(atom, exams) {
    const mem = atom.memory || fsrs().defaultMemoryState();
    const r = fsrs().computeRetrievability(mem);
    const dueDt = fsrs().parseIso(mem.due);
    const now = new Date();
    const reps = Number(mem.reps || 0);
    const isDue = !dueDt || dueDt <= now || reps === 0;
    const daysLeft = daysToExamFor(atom.asignatura || "", exams);

    let statusColor = "aqua";
    if (mem.is_leech || (reps > 0 && r < 0.72)) {
      statusColor = "coral";
    } else if (reps === 0 || r < 0.86 || Number(mem.stability || 0) < 5.0 || Number(mem.free_recall_reps || 0) < 1) {
      statusColor = "indigo";
    }

    const enriched = Object.assign({}, atom);
    enriched.computed = {
      retrievability: Math.round(r * 1000) / 1000,
      retention_pct: reps > 0 ? Math.round(r * 100) : 0,
      is_due: isDue,
      days_to_exam: daysLeft,
      status_color: statusColor,
    };
    return enriched;
  }

  function computeRecommendation(enriched) {
    if (!enriched.length) return null;
    const groups = new Map();
    for (const a of enriched) {
      const key = `${a.asignatura || "General"}|||${a.tema || "General"}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(a);
    }

    let bestScore = -1;
    let bestKey = null;
    let bestItems = [];
    let bestMeta = {};

    for (const [key, items] of groups.entries()) {
      const dueItems = items.filter((x) => x.computed.is_due);
      const leeches = items.filter((x) => x.memory && x.memory.is_leech);
      const unseen = items.filter((x) => !x.memory || Number(x.memory.reps || 0) === 0);
      const reviewed = items
        .filter((x) => x.memory && Number(x.memory.reps || 0) > 0)
        .map((x) => x.computed.retention_pct);
      const avgRet = reviewed.length ? reviewed.reduce((s, v) => s + v, 0) / reviewed.length : 0;
      const daysLeft = items[0].computed.days_to_exam;

      let score = 0;
      if (daysLeft !== null && daysLeft !== undefined && daysLeft >= 0) {
        score += Math.max(0, 40 - daysLeft) * 2.5;
      }
      score += dueItems.length * 12.0;
      score += leeches.length * 18.0;
      score += unseen.length * 4.0;
      if (reviewed.length) score += (100.0 - avgRet) * 0.4;

      if (score > bestScore) {
        bestScore = score;
        bestKey = key;
        bestItems = items;
        bestMeta = {
          due_count: dueItems.length,
          leech_count: leeches.length,
          unseen_count: unseen.length,
          days_left: daysLeft,
          avg_ret: reviewed.length ? Math.round(avgRet) : null,
        };
      }
    }

    if (!bestKey) return null;
    const [subj, tema] = bestKey.split("|||");
    const targetPool = bestItems.filter((x) => x.computed.is_due);
    const pool = targetPool.length ? targetPool : bestItems;
    const nForm = pool.filter((x) => x.tipo === "formula").length;
    const nTeo = pool.filter((x) => x.tipo === "concepto" || x.tipo === "estructura").length;

    let recTipo = "all";
    let tipoLabel = "Fórmulas y teoría";
    if (nForm > 0 && (nTeo === 0 || (nForm >= nTeo && bestMeta.days_left !== null && bestMeta.days_left <= 14))) {
      recTipo = "formula";
      tipoLabel = "Solo fórmulas";
    } else if (nTeo > nForm && nTeo > 0) {
      recTipo = "teoria";
      tipoLabel = "Solo teoría";
    }

    const dueC = bestMeta.due_count;
    const daysLeft = bestMeta.days_left;
    let recSession = "5min";
    if (daysLeft !== null && daysLeft !== undefined && daysLeft <= 12 && dueC >= 5) {
      recSession = dueC < 9 ? "examen" : "15min";
    } else if (dueC >= 7) {
      recSession = "15min";
    }

    const parts = [];
    if (daysLeft !== null && daysLeft !== undefined && daysLeft >= 0) {
      parts.push(`Examen en ${daysLeft} d`);
    }
    if (dueC > 0) {
      parts.push(`${dueC} pendiente${dueC !== 1 ? "s" : ""}`);
    } else {
      parts.push("Todo al día (repaso preventivo)");
    }
    if (bestMeta.leech_count > 0) {
      parts.push(`${bestMeta.leech_count} sanguijuela${bestMeta.leech_count !== 1 ? "s" : ""}`);
    } else if (bestMeta.unseen_count > 0) {
      parts.push(`${bestMeta.unseen_count} sin estrenar`);
    }

    return {
      asignatura: subj,
      tema,
      tipo: recTipo,
      tipo_label: tipoLabel,
      session_type: recSession,
      motivo: parts.join(" · "),
    };
  }

  function buildDashboard() {
    const atoms = loadCatalog();
    const state = loadState();
    const exams = recomputeExamDays(state.exams_cache || []);
    const enriched = atoms.map((a) => enrichAtom(a, exams));

    const bySubject = new Map();
    for (const ex of exams) {
      bySubject.set(ex.asignatura, {
        asignatura: ex.asignatura,
        dias_restantes: ex.dias_restantes,
        fecha_examen: ex.fecha_texto || null,
        tipo_examen: ex.tipo_examen || null,
        ultima_actividad_barcos: null,
        atoms_total: 0,
        atoms_due: 0,
        leeches: 0,
        retentions: [],
        _temas: new Map(),
      });
    }

    for (const a of enriched) {
      const subj = a.asignatura || "General";
      if (!bySubject.has(subj)) {
        bySubject.set(subj, {
          asignatura: subj,
          dias_restantes: a.computed.days_to_exam,
          fecha_examen: null,
          tipo_examen: null,
          ultima_actividad_barcos: null,
          atoms_total: 0,
          atoms_due: 0,
          leeches: 0,
          retentions: [],
          _temas: new Map(),
        });
      }
      const entry = bySubject.get(subj);
      entry.atoms_total += 1;
      if (a.computed.is_due) entry.atoms_due += 1;
      if (a.memory && a.memory.is_leech) entry.leeches += 1;
      if (a.memory && Number(a.memory.reps || 0) > 0) entry.retentions.push(a.computed.retention_pct);

      const temaName = a.tema || "General";
      if (!entry._temas.has(temaName)) {
        entry._temas.set(temaName, { tema: temaName, atoms_total: 0, atoms_due: 0, rets: [] });
      }
      const tm = entry._temas.get(temaName);
      tm.atoms_total += 1;
      if (a.computed.is_due) tm.atoms_due += 1;
      if (a.memory && Number(a.memory.reps || 0) > 0) tm.rets.push(a.computed.retention_pct);
    }

    const subjectsList = [];
    for (const entry of bySubject.values()) {
      const rets = entry.retentions;
      entry.retention_pct = rets.length ? Math.round(rets.reduce((s, v) => s + v, 0) / rets.length) : 0;
      delete entry.retentions;
      entry.temario_progress = null;
      const temasOut = Array.from(entry._temas.values()).map((t) => ({
        tema: t.tema,
        atoms_total: t.atoms_total,
        atoms_due: t.atoms_due,
        retention_pct: t.rets.length ? Math.round(t.rets.reduce((s, v) => s + v, 0) / t.rets.length) : 0,
      }));
      temasOut.sort((x, y) => naturalTopicCompare(x.tema, y.tema));
      entry.temas = temasOut;
      delete entry._temas;
      subjectsList.push(entry);
    }

    subjectsList.sort((a, b) => {
      const ha = a.atoms_total > 0 ? 0 : 1;
      const hb = b.atoms_total > 0 ? 0 : 1;
      if (ha !== hb) return ha - hb;
      const da = a.dias_restantes !== null && a.dias_restantes !== undefined ? a.dias_restantes : 999;
      const db = b.dias_restantes !== null && b.dias_restantes !== undefined ? b.dias_restantes : 999;
      return da - db;
    });

    const reviewed = enriched
      .filter((a) => a.memory && Number(a.memory.reps || 0) > 0)
      .map((a) => a.computed.retention_pct);
    const globalRet = reviewed.length ? Math.round(reviewed.reduce((s, v) => s + v, 0) / reviewed.length) : 0;
    const totalDue = enriched.filter((a) => a.computed.is_due).length;
    const totalLeeches = enriched.filter((a) => a.memory && a.memory.is_leech).length;

    return {
      global_retention_pct: globalRet,
      total_atoms: enriched.length,
      total_due: totalDue,
      total_leeches: totalLeeches,
      active_days_count: (state.active_days || []).length,
      sessions_completed: Number(state.sessions_completed || 0),
      desired_retention: Number(state.desired_retention || 0.89),
      suggestions_count: 0,
      barcos_disponible: false,
      offline_mode: true,
      subjects: subjectsList,
      recommendation: computeRecommendation(enriched),
      sonar: buildSonarStats(atoms, state),
    };
  }

  const SONAR_SUBJECTS = [
    ["Hidrostática y Estabilidad", "Hidrostática", "#22D3EE"],
    ["Potencia Fluida", "Pot. Fluida", "#2DD4BF"],
    ["Calidad", "Calidad", "#60A5FA"],
    ["Transmisión del Calor", "Transm. Calor", "#818CF8"],
    ["Cálculo de Estructuras", "Estructuras", "#38BDF8"],
  ];

  function canonicalSonarSubject(raw) {
    const low = String(raw || "").trim().toLowerCase();
    if (low.includes("hidrost") || low.includes("estabilidad")) return "Hidrostática y Estabilidad";
    if (low.includes("potencia") || low.includes("fluida") || low.includes("fluido")) return "Potencia Fluida";
    if (low.includes("calidad")) return "Calidad";
    if (low.includes("calor") || low.includes("transmis")) return "Transmisión del Calor";
    if (low.includes("estructura")) return "Cálculo de Estructuras";
    return null;
  }

  function buildSonarStats(atoms, state) {
    const histMs = {};
    const atomsTotal = {};
    const atomsReviewed = {};
    const repsTotal = {};
    for (const [name] of SONAR_SUBJECTS) {
      histMs[name] = 0;
      atomsTotal[name] = 0;
      atomsReviewed[name] = 0;
      repsTotal[name] = 0;
    }

    for (const a of atoms || []) {
      const canon = canonicalSonarSubject(a.asignatura);
      if (!canon) continue;
      atomsTotal[canon] += 1;
      const mem = a.memory || {};
      const reps = Number(mem.reps || 0);
      repsTotal[canon] += reps;
      if (reps > 0) atomsReviewed[canon] += 1;
      for (const h of mem.history || []) {
        if (h && typeof h === "object") {
          const ms = Math.min(Math.max(0, Number(h.response_ms || 0)), 120000);
          histMs[canon] += ms;
        }
      }
    }

    const stored = (state && state.study_time_ms_by_subject) || {};
    const effective = {};
    let totalMs = 0;
    for (const [name] of SONAR_SUBJECTS) {
      const ms = Math.max(Number(stored[name] || 0), histMs[name]);
      effective[name] = ms;
      totalMs += ms;
    }

    const items = SONAR_SUBJECTS.map(([name, label, color]) => {
      const ms = effective[name];
      const timePct = totalMs > 0 ? Math.round((ms / totalMs) * 100) : 0;
      const atTot = atomsTotal[name];
      const atRev = atomsReviewed[name];
      const covPct = atTot > 0 ? Math.round((atRev / atTot) * 100) : 0;
      return {
        asignatura: name,
        label,
        color,
        study_ms: ms,
        time_pct: timePct,
        atoms_total: atTot,
        atoms_reviewed: atRev,
        coverage_pct: covPct,
        reps: repsTotal[name],
      };
    });

    return { total_ms: totalMs, subjects: items };
  }

  function buildSessionQueue(payload) {
    const atoms = loadCatalog();
    const state = loadState();
    const exams = recomputeExamDays(state.exams_cache || []);
    const enriched = atoms.map((a) => enrichAtom(a, exams));

    const sessionType = String(payload.session_type || "5min");
    const subjectFilter = payload.asignatura || "";
    const temaFilter = payload.tema || "";
    const tipoFilter = String(payload.tipo || "all").trim().toLowerCase();
    const atomId = payload.atom_id || null;

    let selected = [];
    if (atomId) {
      selected = enriched.filter((a) => a.id === atomId);
    } else {
      let allowed = null;
      if (tipoFilter === "formula") allowed = new Set(["formula"]);
      else if (tipoFilter === "teoria" || tipoFilter === "concepto") allowed = new Set(["concepto", "estructura"]);

      const pool = enriched.filter(
        (a) =>
          (!subjectFilter || a.asignatura === subjectFilter) &&
          (!temaFilter || (a.tema || "General") === temaFilter) &&
          (!allowed || allowed.has(a.tipo))
      );

      const limits = { "5min": 5, "15min": 14, examen: 12, recuperar: 8 };
      const limit = limits[sessionType] || 8;

      function priorityScore(a) {
        const mem = a.memory || {};
        const comp = a.computed;
        let score = 0;
        if (comp.is_due) score += 50;
        if (Number(mem.reps || 0) > 0) score += (1.0 - comp.retrievability) * 40;
        else score += 25;
        if (mem.is_leech) score += 18;
        if (comp.days_to_exam !== null && comp.days_to_exam !== undefined && comp.days_to_exam <= 20) {
          score += Math.max(0, (25 - comp.days_to_exam) * 1.4);
        }
        if (sessionType === "recuperar") {
          const st = Number(mem.stability || 0);
          if (st >= 1.0 && st <= 10.0) score += 15;
        }
        return score;
      }

      pool.sort((a, b) => priorityScore(b) - priorityScore(a));
      selected = pool.slice(0, limit);

      const mature = selected.filter((a) => Number((a.memory && a.memory.phase) || 1) >= 2);
      const novice = selected.filter((a) => Number((a.memory && a.memory.phase) || 1) === 1);
      if (mature.length > 2) {
        for (let i = mature.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [mature[i], mature[j]] = [mature[j], mature[i]];
        }
      }
      selected = novice.concat(mature);
    }

    return {
      session_type: sessionType,
      recommended_wakeful_rest: sessionType === "15min" || sessionType === "examen",
      items: selected,
    };
  }

  function toList(val, sep = "\n") {
    if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean);
    if (typeof val === "string") {
      return val
        .replace(/\r/g, "")
        .split(sep)
        .map((x) => x.trim())
        .filter(Boolean);
    }
    return [];
  }

  function normalizeAtomPayload(payload, existing = null) {
    const atomId = existing ? existing.id : payload.id || `atom_${Math.random().toString(16).slice(2, 10)}`;
    let atomType = String(payload.tipo || (existing && existing.tipo) || "formula").trim().toLowerCase();
    if (!["formula", "concepto", "estructura"].includes(atomType)) atomType = "formula";

    const now = fsrs().nowIso();
    return {
      id: atomId,
      asignatura: String(payload.asignatura || (existing && existing.asignatura) || "General").trim() || "General",
      tema: String(payload.tema || (existing && existing.tema) || "General").trim() || "General",
      tipo: atomType,
      titulo: String(payload.titulo !== undefined ? payload.titulo : (existing && existing.titulo) || "").trim(),
      simbolo: String(payload.simbolo !== undefined ? payload.simbolo : (existing && existing.simbolo) || "").trim(),
      contenido_principal: String(
        payload.contenido_principal !== undefined
          ? payload.contenido_principal
          : (existing && existing.contenido_principal) || ""
      ).trim(),
      pregunta_base: String(
        payload.pregunta_base !== undefined ? payload.pregunta_base : (existing && existing.pregunta_base) || ""
      ).trim(),
      intuicion_breve: String(
        payload.intuicion_breve !== undefined ? payload.intuicion_breve : (existing && existing.intuicion_breve) || ""
      ).trim(),
      ideas_clave:
        payload.ideas_clave !== undefined ? toList(payload.ideas_clave, "\n") : (existing && existing.ideas_clave) || [],
      imagen_path: String(
        payload.imagen_path !== undefined ? payload.imagen_path : (existing && existing.imagen_path) || ""
      ).trim(),
      oclusiones: Array.isArray(payload.oclusiones)
        ? payload.oclusiones
        : (existing && existing.oclusiones) || [],
      bloques: payload.bloques !== undefined ? toList(payload.bloques, ",") : (existing && existing.bloques) || [],
      distractores:
        payload.distractores !== undefined ? toList(payload.distractores, ",") : (existing && existing.distractores) || [],
      trampas: payload.trampas !== undefined ? toList(payload.trampas, "\n") : (existing && existing.trampas) || [],
      unidades: String(payload.unidades !== undefined ? payload.unidades : (existing && existing.unidades) || "").trim(),
      casos_limite: String(
        payload.casos_limite !== undefined ? payload.casos_limite : (existing && existing.casos_limite) || ""
      ).trim(),
      condiciones_validez: String(
        payload.condiciones_validez !== undefined
          ? payload.condiciones_validez
          : (existing && existing.condiciones_validez) || ""
      ).trim(),
      pares_confundibles:
        payload.pares_confundibles !== undefined
          ? toList(payload.pares_confundibles, "\n")
          : (existing && existing.pares_confundibles) || [],
      prerrequisitos:
        payload.prerrequisitos !== undefined
          ? toList(payload.prerrequisitos, ",")
          : (existing && existing.prerrequisitos) || [],
      mnemotecnia: String(
        payload.mnemotecnia !== undefined ? payload.mnemotecnia : (existing && existing.mnemotecnia) || ""
      ).trim(),
      fuente: String(payload.fuente !== undefined ? payload.fuente : (existing && existing.fuente) || "").trim(),
      es_ejemplo: Boolean(payload.es_ejemplo !== undefined ? payload.es_ejemplo : existing && existing.es_ejemplo),
      creado_en: (existing && existing.creado_en) || payload.creado_en || now,
      updated_at: now,
      memory: (existing && existing.memory) || payload.memory || fsrs().defaultMemoryState(),
    };
  }

  /**
   * Fusión inteligente bidireccional de catálogos y estados (idéntica a core/cloud_sync.py).
   * Preserva siempre el repaso más reciente y los cambios de contenido más recientes.
   */
  function tsValue(isoStr) {
    if (!isoStr) return 0;
    const d = new Date(isoStr);
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
  }

  function mergeHistory(h1, h2) {
    const map = new Map();
    for (const item of [...(h1 || []), ...(h2 || [])]) {
      if (!item || !item.ts) continue;
      const key = `${item.ts}_${item.grade}_${item.mode || ""}`;
      if (!map.has(key)) map.set(key, item);
    }
    return Array.from(map.values())
      .sort((a, b) => tsValue(a.ts) - tsValue(b.ts))
      .slice(-40);
  }

  function mergeMemory(m1, m2) {
    if (!m1) return deepClone(m2 || fsrs().defaultMemoryState());
    if (!m2) return deepClone(m1);
    const t1 = tsValue(m1.last_review);
    const t2 = tsValue(m2.last_review);
    let winner;
    if (t1 > t2) winner = deepClone(m1);
    else if (t2 > t1) winner = deepClone(m2);
    else winner = Number(m1.reps || 0) >= Number(m2.reps || 0) ? deepClone(m1) : deepClone(m2);
    winner.history = mergeHistory(m1.history, m2.history);
    return winner;
  }

  function mergeSyncData(localCatalog, localState, remoteCatalog, remoteState) {
    const lState = Object.assign(defaultState(), localState || {});
    const rState = Object.assign(defaultState(), remoteState || {});

    // 1. Tombstones (átomos borrados)
    const deletedIds = Object.assign({}, lState.deleted_ids || {});
    for (const [id, ts] of Object.entries(rState.deleted_ids || {})) {
      if (!deletedIds[id] || tsValue(ts) > tsValue(deletedIds[id])) {
        deletedIds[id] = ts;
      }
    }

    // 2. Fusión de catálogo por ID
    const localMap = new Map((localCatalog || []).map((a) => [a.id, a]));
    const remoteMap = new Map((remoteCatalog || []).map((a) => [a.id, a]));
    const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);
    const mergedCatalog = [];

    for (const id of allIds) {
      const la = localMap.get(id);
      const ra = remoteMap.get(id);
      const delTs = tsValue(deletedIds[id]);

      const laTs = la ? Math.max(tsValue(la.updated_at), tsValue(la.creado_en), tsValue(la.memory && la.memory.last_review)) : 0;
      const raTs = ra ? Math.max(tsValue(ra.updated_at), tsValue(ra.creado_en), tsValue(ra.memory && ra.memory.last_review)) : 0;
      const latestAtomTs = Math.max(laTs, raTs);

      if (delTs > 0 && delTs >= latestAtomTs) {
        continue; // Borrado más recientemente
      }

      if (la && !ra) {
        mergedCatalog.push(deepClone(la));
      } else if (ra && !la) {
        mergedCatalog.push(deepClone(ra));
      } else {
        const lEditTs = Math.max(tsValue(la.updated_at), tsValue(la.creado_en));
        const rEditTs = Math.max(tsValue(ra.updated_at), tsValue(ra.creado_en));
        const base = lEditTs >= rEditTs ? deepClone(la) : deepClone(ra);
        base.memory = mergeMemory(la.memory, ra.memory);
        mergedCatalog.push(base);
      }
    }

    // 3. Fusión de estado global
    const lStTs = tsValue(lState.updated_at);
    const rStTs = tsValue(rState.updated_at);
    const mergedState = lStTs >= rStTs ? deepClone(lState) : deepClone(rState);
    mergedState.active_days = Array.from(new Set([...(lState.active_days || []), ...(rState.active_days || [])]))
      .sort()
      .slice(-120);
    mergedState.sessions_completed = Math.max(
      Number(lState.sessions_completed || 0),
      Number(rState.sessions_completed || 0)
    );
    mergedState.dismissed_suggestions = Array.from(
      new Set([...(lState.dismissed_suggestions || []), ...(rState.dismissed_suggestions || [])])
    );
    mergedState.imported_suggestions = Array.from(
      new Set([...(lState.imported_suggestions || []), ...(rState.imported_suggestions || [])])
    );
    mergedState.deleted_ids = deletedIds;

    const studyTime = {};
    for (const src of [lState.study_time_ms_by_subject || {}, rState.study_time_ms_by_subject || {}]) {
      for (const [k, v] of Object.entries(src)) {
        const val = Number(v || 0);
        if (val > (studyTime[k] || 0)) studyTime[k] = val;
      }
    }
    mergedState.study_time_ms_by_subject = studyTime;

    const lExamTs = tsValue(lState.exams_cache_updated_at);
    const rExamTs = tsValue(rState.exams_cache_updated_at);
    if (rExamTs > lExamTs && Array.isArray(rState.exams_cache)) {
      mergedState.exams_cache = deepClone(rState.exams_cache);
      mergedState.exams_cache_updated_at = rState.exams_cache_updated_at;
    } else if (Array.isArray(lState.exams_cache) && lState.exams_cache.length) {
      mergedState.exams_cache = deepClone(lState.exams_cache);
      mergedState.exams_cache_updated_at = lState.exams_cache_updated_at;
    }
    mergedState.updated_at = fsrs().nowIso();

    return { catalog: mergedCatalog, state: mergedState };
  }

  /**
   * Manejador local equivalente a los endpoints REST de server.py cuando no hay backend Python.
   */
  async function handleLocalApi(path, options = {}) {
    const method = String(options.method || "GET").toUpperCase();
    let body = {};
    if (options.body) {
      try {
        body = typeof options.body === "string" ? JSON.parse(options.body) : options.body;
      } catch (_) {
        body = {};
      }
    }

    if (method === "GET" && path === "/api/dashboard") {
      return buildDashboard();
    }

    if (method === "GET" && path === "/api/atoms") {
      const atoms = loadCatalog();
      const state = loadState();
      const exams = recomputeExamDays(state.exams_cache || []);
      return { atoms: atoms.map((a) => enrichAtom(a, exams)) };
    }

    if (method === "GET" && path === "/api/suggestions") {
      return { sugerencias: [], disponible: false };
    }

    if (method === "POST" && path === "/api/session/start") {
      return buildSessionQueue(body);
    }

    if (method === "POST" && path === "/api/session/complete") {
      const st = recordActivity(loadState(), true);
      if (global.MnemosineCloudSync) global.MnemosineCloudSync.schedulePush();
      return { ok: true, sessions_completed: st.sessions_completed };
    }

    if (method === "POST" && path === "/api/review") {
      const atoms = loadCatalog();
      const state = loadState();
      const exams = recomputeExamDays(state.exams_cache || []);
      const idx = atoms.findIndex((a) => a.id === body.atom_id);
      if (idx < 0) throw new Error("Átomo no encontrado.");

      const atom = atoms[idx];
      const prevAtomMem = deepClone(atom.memory || fsrs().defaultMemoryState());
      const prevPrereqsMem = {};
      const daysLeft = daysToExamFor(atom.asignatura || "", exams);

      const res = fsrs().reviewAtom({
        memory: atom.memory || fsrs().defaultMemoryState(),
        grade: Number(body.grade || 3),
        confidence: String(body.confidence || "dudo"),
        responseMs: Number(body.response_ms || 0),
        tired: Boolean(body.tired),
        baseRetention: Number(state.desired_retention || 0.89),
        daysToExam: daysLeft,
        mode: String(body.mode || "bloques"),
      });
      atom.memory = res.memory;

      const fireCredited = [];
      if (Number(body.grade || 3) >= 3 && Array.isArray(atom.prerrequisitos) && atom.prerrequisitos.length) {
        const prereqIds = new Set(atom.prerrequisitos);
        for (const other of atoms) {
          if (prereqIds.has(other.id)) {
            prevPrereqsMem[other.id] = deepClone(other.memory || fsrs().defaultMemoryState());
            other.memory = fsrs().applyImplicitCredit(other.memory || fsrs().defaultMemoryState(), 0.25);
            fireCredited.push(other.simbolo || other.titulo);
          }
        }
      }

      state.last_review_undo = {
        atom_id: body.atom_id,
        prev_memory: prevAtomMem,
        prev_prereqs: prevPrereqsMem,
      };
      const canonSubj = canonicalSonarSubject(atom.asignatura);
      if (canonSubj) {
        state.study_time_ms_by_subject = state.study_time_ms_by_subject || {};
        const addMs = Math.min(Math.max(0, Number(body.response_ms || 0)), 120000);
        state.study_time_ms_by_subject[canonSubj] = Number(state.study_time_ms_by_subject[canonSubj] || 0) + addMs;
      }
      saveCatalog(atoms);
      recordActivity(state, false);
      if (global.MnemosineCloudSync) global.MnemosineCloudSync.schedulePush();

      return {
        atom: enrichAtom(atom, exams),
        hypercorrection: res.hypercorrection,
        requeue_in_session: res.requeue_in_session,
        requeue_offset: res.requeue_offset,
        is_leech: res.is_leech,
        interval_days: res.interval_days,
        reason: res.reason,
        fire_credited: fireCredited,
      };
    }

    if (method === "POST" && path === "/api/review/undo") {
      const state = loadState();
      const undo = state.last_review_undo;
      if (!undo || !undo.atom_id) throw new Error("No hay calificación reciente para deshacer.");
      const atoms = loadCatalog();
      const exams = recomputeExamDays(state.exams_cache || []);
      const idx = atoms.findIndex((a) => a.id === undo.atom_id);
      if (idx < 0) throw new Error("Átomo no encontrado.");
      atoms[idx].memory = undo.prev_memory;
      const prevPre = undo.prev_prereqs || {};
      for (const other of atoms) {
        if (prevPre[other.id]) other.memory = prevPre[other.id];
      }
      state.last_review_undo = null;
      saveCatalog(atoms);
      saveState(state);
      if (global.MnemosineCloudSync) global.MnemosineCloudSync.schedulePush();
      return { ok: true, atom: enrichAtom(atoms[idx], exams) };
    }

    if (method === "POST" && path === "/api/atoms") {
      const atoms = loadCatalog();
      const hasTitle = Boolean(String(body.titulo || "").trim());
      const hasBody = Boolean(String(body.contenido_principal || "").trim() || String(body.imagen_path || "").trim());
      if (!hasTitle || !hasBody) {
        throw new Error("Incluye un título y al menos una fórmula/definición.");
      }
      const atom = normalizeAtomPayload(body);
      atoms.push(atom);
      saveCatalog(atoms);
      if (global.MnemosineCloudSync) global.MnemosineCloudSync.schedulePush();
      return { atom };
    }

    if (method === "PUT" && path.startsWith("/api/atoms/")) {
      const atomId = path.slice("/api/atoms/".length);
      const atoms = loadCatalog();
      const idx = atoms.findIndex((a) => a.id === atomId);
      if (idx < 0) throw new Error("Átomo no encontrado.");
      const updated = normalizeAtomPayload(body, atoms[idx]);
      atoms[idx] = updated;
      saveCatalog(atoms);
      if (global.MnemosineCloudSync) global.MnemosineCloudSync.schedulePush();
      return { atom: updated };
    }

    if (method === "DELETE" && path.startsWith("/api/atoms/")) {
      const atomId = path.slice("/api/atoms/".length);
      const atoms = loadCatalog();
      const next = atoms.filter((a) => a.id !== atomId);
      if (next.length === atoms.length) throw new Error("Átomo no encontrado.");
      const state = loadState();
      state.deleted_ids = state.deleted_ids || {};
      state.deleted_ids[atomId] = fsrs().nowIso();
      saveCatalog(next);
      saveState(state);
      if (global.MnemosineCloudSync) global.MnemosineCloudSync.schedulePush();
      return { ok: true };
    }

    if (method === "POST" && path === "/api/atoms/clear-examples") {
      const atoms = loadCatalog();
      const state = loadState();
      state.deleted_ids = state.deleted_ids || {};
      const now = fsrs().nowIso();
      const kept = [];
      for (const a of atoms) {
        if (a.es_ejemplo) state.deleted_ids[a.id] = now;
        else kept.push(a);
      }
      saveCatalog(kept);
      saveState(state);
      if (global.MnemosineCloudSync) global.MnemosineCloudSync.schedulePush();
      return { ok: true, remaining: kept.length };
    }

    if (method === "POST" && path === "/api/atoms/import") {
      const items = body.atoms;
      if (!Array.isArray(items) || !items.length) {
        throw new Error("El paquete JSON debe contener una lista de átomos.");
      }
      const atoms = loadCatalog();
      const mapIdx = new Map(atoms.map((a, i) => [a.id, i]));
      let added = 0;
      let updated = 0;
      for (const raw of items) {
        if (!raw || typeof raw !== "object") continue;
        if (!String(raw.titulo || "").trim() || !String(raw.contenido_principal || "").trim()) continue;
        const rid = String(raw.id || "").trim();
        if (rid && mapIdx.has(rid)) {
          const idx = mapIdx.get(rid);
          atoms[idx] = normalizeAtomPayload(raw, atoms[idx]);
          updated += 1;
        } else {
          const na = normalizeAtomPayload(raw);
          mapIdx.set(na.id, atoms.length);
          atoms.push(na);
          added += 1;
        }
      }
      saveCatalog(atoms);
      if (global.MnemosineCloudSync) global.MnemosineCloudSync.schedulePush();
      return { ok: true, added, updated, total: atoms.length };
    }

    if (method === "POST" && path === "/api/images/upload") {
      // En modo offline guardamos el data_url directamente (o avisamos si excede tamaño)
      throw new Error("Las capturas nuevas con imagen se añaden desde el PC y se consultan en el catálogo.");
    }

    throw new Error(`Ruta offline no soportada: ${method} ${path}`);
  }

  function exportFullBackup() {
    return {
      mnemosine_backup_v: 1,
      exported_at: fsrs().nowIso(),
      catalog: loadCatalog(),
      state: loadState(),
    };
  }

  function importFullBackup(backupObj) {
    if (!backupObj || !Array.isArray(backupObj.catalog)) {
      throw new Error("Archivo de copia de seguridad no válido.");
    }
    const merged = mergeSyncData(loadCatalog(), loadState(), backupObj.catalog, backupObj.state || {});
    saveCatalog(merged.catalog);
    saveState(merged.state);
    return { total: merged.catalog.length };
  }

  global.MnemosineOfflineStore = {
    loadCatalog,
    saveCatalog,
    loadState,
    saveState,
    mergeSyncData,
    handleLocalApi,
    exportFullBackup,
    importFullBackup,
  };
})(window);
