/**
 * Objetivo de este archivo: Replicar en JavaScript el motor FSRS-5 (modelo DSR),
 * detección de hipercorrección, gestión de sanguijuelas (leeches), crédito implícito (FIRe)
 * y ajuste por fatiga/fecha de examen para permitir práctica 100 % offline en iPhone/PWA.
 */

(function (global) {
  "use strict";

  const W = [
    0.40255, 1.18385, 3.173, 15.69105,
    7.1949, 0.5345, 1.4604, 0.0046,
    1.54575, 0.1192, 1.01925, 1.9395,
    0.11, 0.29605, 2.2698, 0.2315,
    2.9898, 0.51655, 0.6621,
  ];

  const DECAY = -0.5;
  const FACTOR = 19.0 / 81.0;

  const MODE_PROFILES = {
    teclado: { factor: 1.0, max_s: null, free_recall: true, label: "producción libre (100%)" },
    papel: { factor: 1.0, max_s: null, free_recall: true, label: "producción libre (100%)" },
    voz: { factor: 1.0, max_s: null, free_recall: true, label: "producción libre (100%)" },
    montar: { factor: 0.85, max_s: 18.0, free_recall: true, label: "reconstrucción completa (85%)" },
    intruso: { factor: 0.72, max_s: 12.0, free_recall: false, label: "detección de erratas (72%)" },
    herramienta: { factor: 0.72, max_s: 12.0, free_recall: false, label: "discriminación (72%)" },
    fisica: { factor: 0.72, max_s: 12.0, free_recall: false, label: "sentido físico (72%)" },
    bloques: { factor: 0.55, max_s: 6.0, free_recall: false, label: "hueco guiado (55%)" },
  };

  function getModeProfile(mode) {
    return MODE_PROFILES[String(mode || "").trim().toLowerCase()] || MODE_PROFILES.teclado;
  }

  function clamp(value, low, high) {
    return Math.max(low, Math.min(high, value));
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function formatLocalIso(date) {
    const d = date instanceof Date ? date : new Date();
    return (
      d.getFullYear() +
      "-" +
      pad2(d.getMonth() + 1) +
      "-" +
      pad2(d.getDate()) +
      "T" +
      pad2(d.getHours()) +
      ":" +
      pad2(d.getMinutes()) +
      ":" +
      pad2(d.getSeconds())
    );
  }

  function nowIso() {
    return formatLocalIso(new Date());
  }

  function parseIso(ts) {
    if (!ts) return null;
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function roundTo(n, decimals) {
    const p = Math.pow(10, decimals);
    return Math.round(n * p) / p;
  }

  function defaultMemoryState() {
    return {
      difficulty: 5.0,
      stability: 0.0,
      reps: 0,
      lapses: 0,
      consecutive_lapses: 0,
      phase: 1,
      last_review: null,
      due: nowIso(),
      interval_days: 0.0,
      is_leech: false,
      hypercorrections: 0,
      free_recall_reps: 0,
      history: [],
    };
  }

  function computeRetrievability(memory, refTime) {
    const stability = Number((memory && memory.stability) || 0);
    const lastReview = parseIso(memory && memory.last_review);
    if (stability <= 0 || !lastReview) return 0.0;
    const now = refTime instanceof Date ? refTime : new Date();
    const elapsedDays = Math.max(0.0, (now.getTime() - lastReview.getTime()) / 86400000.0);
    const r = Math.pow(1.0 + (FACTOR * elapsedDays) / stability, DECAY);
    return clamp(r, 0.0, 1.0);
  }

  function effectiveDesiredRetention(baseRetention, daysToExam) {
    const target = clamp(Number(baseRetention || 0.89), 0.78, 0.96);
    if (daysToExam === null || daysToExam === undefined || daysToExam < 0) return target;
    if (daysToExam <= 7) return Math.max(target, 0.94);
    if (daysToExam <= 15) return Math.max(target, 0.92);
    if (daysToExam <= 30) return Math.max(target, 0.90);
    return target;
  }

  function nextIntervalDays(stability, desiredRetention, daysToExam) {
    if (stability <= 0) return 0.0;
    const raw = (stability / FACTOR) * (Math.pow(desiredRetention, 1.0 / DECAY) - 1.0);
    let interval = Math.max(0.25, raw);
    if (daysToExam !== null && daysToExam !== undefined && daysToExam >= 1) {
      const cap = Math.max(1.0, daysToExam * 0.65);
      if (interval > cap && daysToExam <= 30) {
        interval = Math.max(0.5, cap);
      }
    }
    return roundTo(interval, 2);
  }

  function computePhase(stability, reps, isLeech, freeRecallReps = 0) {
    if (reps === 0 || isLeech || stability < 1.2) return 1;
    if (stability < 4.5 || freeRecallReps < 1) return 2;
    if (stability < 14.0) return 3;
    return 4;
  }

  function initStability(grade) {
    return Math.max(0.1, W[clamp(grade, 1, 4) - 1]);
  }

  function initDifficulty(grade) {
    const d0 = W[4] - (grade - 3) * W[5];
    return clamp(d0, 1.0, 10.0);
  }

  function nextDifficulty(d, grade, tired) {
    let deltaD = -W[6] * (grade - 3);
    if (tired && grade <= 2 && deltaD > 0) {
      deltaD *= 0.35;
    }
    let dNext = d + (deltaD * (10.0 - d)) / 9.0;
    const d0Good = initDifficulty(3);
    dNext = W[7] * d0Good + (1.0 - W[7]) * dNext;
    return clamp(dNext, 1.0, 10.0);
  }

  function stabilityAfterSuccess(d, s, r, grade) {
    const hardPenalty = grade === 2 ? W[15] : 1.0;
    const easyBonus = grade === 4 ? W[16] : 1.0;
    const growth =
      Math.exp(W[8]) *
      (11.0 - d) *
      Math.pow(s, -W[9]) *
      (Math.exp(W[10] * (1.0 - r)) - 1.0) *
      hardPenalty *
      easyBonus;
    return Math.max(0.1, s * (1.0 + growth));
  }

  function stabilityAfterLapse(d, s, r, tired) {
    let sFail =
      W[11] *
      Math.pow(d, -W[12]) *
      (Math.pow(s + 1.0, W[13]) - 1.0) *
      Math.exp(W[14] * (1.0 - r));
    if (tired) {
      sFail = Math.max(sFail, s * 0.45);
    }
    return clamp(sFail, 0.15, Math.max(0.15, s));
  }

  function reviewAtom({
    memory,
    grade,
    confidence = "dudo",
    responseMs = 0,
    tired = false,
    baseRetention = 0.89,
    daysToExam = null,
    mode = "bloques",
  }) {
    const g = Math.round(clamp(Number(grade || 3), 1, 4));
    const now = new Date();
    let reps = Number((memory && memory.reps) || 0);
    let lapses = Number((memory && memory.lapses) || 0);
    let consecLapses = Number((memory && memory.consecutive_lapses) || 0);
    const oldD = Number((memory && memory.difficulty) || 5.0);
    const oldS = Number((memory && memory.stability) || 0.0);

    const rBefore = reps > 0 ? computeRetrievability(memory, now) : 0.0;
    const profile = getModeProfile(mode);
    const effortFactor = Number(profile.factor);
    const maxSCap = profile.max_s;
    const isFreeRecall = Boolean(profile.free_recall);

    let newD;
    let newS;
    if (reps === 0 || oldS <= 0) {
      newD = initDifficulty(g);
      if (tired && g <= 2) {
        newD = clamp(5.0 + (newD - 5.0) * 0.4, 1.0, 10.0);
      }
      const rawS = initStability(g);
      newS = g >= 2 ? Math.max(0.15, rawS * effortFactor) : rawS;
      if (g >= 2 && maxSCap !== null) {
        newS = Math.min(newS, maxSCap);
      }
    } else {
      newD = nextDifficulty(oldD, g, tired);
      if (g === 1) {
        newS = stabilityAfterLapse(oldD, oldS, rBefore, tired);
      } else {
        const rawS = stabilityAfterSuccess(oldD, oldS, rBefore, g);
        newS = oldS + (rawS - oldS) * effortFactor;
        if (maxSCap !== null && oldS < maxSCap) {
          newS = Math.min(newS, maxSCap);
        }
      }
    }

    let hypercorrection = false;
    if (g === 1) {
      lapses += 1;
      consecLapses += 1;
      if (confidence === "seguro") hypercorrection = true;
    } else {
      consecLapses = 0;
    }

    reps += 1;
    let freeRecallReps = Number((memory && memory.free_recall_reps) || 0);
    if (isFreeRecall && g >= 3) freeRecallReps += 1;

    let isLeech = consecLapses >= 3 || (lapses >= 4 && newS < 3.0);
    if (g >= 3 && consecLapses === 0 && newS >= 4.0) {
      isLeech = false;
    }

    const targetR = effectiveDesiredRetention(baseRetention, daysToExam);
    const interval = g === 1 ? 0.25 : nextIntervalDays(newS, targetR, daysToExam);
    const dueDt = new Date(now.getTime() + interval * 86400000.0);
    const newPhase = computePhase(newS, reps, isLeech, freeRecallReps);

    const history = Array.isArray(memory && memory.history) ? memory.history.slice() : [];
    history.push({
      ts: formatLocalIso(now),
      grade: g,
      confidence,
      response_ms: Math.min(Math.max(0, Math.round(Number(responseMs || 0))), 120000),
      tired: Boolean(tired),
      mode,
      r_before: roundTo(rBefore, 3),
      s_after: roundTo(newS, 2),
      d_after: roundTo(newD, 2),
      hypercorrection,
    });

    const updated = {
      difficulty: roundTo(newD, 2),
      stability: roundTo(newS, 2),
      reps,
      lapses,
      consecutive_lapses: consecLapses,
      phase: newPhase,
      last_review: formatLocalIso(now),
      due: formatLocalIso(dueDt),
      interval_days: interval,
      is_leech: isLeech,
      hypercorrections: Number((memory && memory.hypercorrections) || 0) + (hypercorrection ? 1 : 0),
      free_recall_reps: freeRecallReps,
      history: history.slice(-40),
    };

    const reasonParts = [
      `S = ${updated.stability} d`,
      `D = ${updated.difficulty}/10`,
      profile.label,
    ];
    if (tired && g <= 2) reasonParts.push("fatiga amortiguada");
    if (daysToExam !== null && daysToExam !== undefined && daysToExam <= 15) {
      reasonParts.push(`examen en ${daysToExam} d`);
    }

    return {
      memory: updated,
      hypercorrection,
      requeue_in_session: g === 1,
      requeue_offset: hypercorrection ? 3 : 4,
      is_leech: isLeech,
      interval_days: interval,
      reason: reasonParts.join(" · "),
    };
  }

  function applyImplicitCredit(memory, fraction = 0.25) {
    const s = Number((memory && memory.stability) || 0);
    if (s <= 0) return memory;
    const updated = Object.assign({}, memory);
    const boost = 1.0 + clamp(fraction, 0.05, 0.5) * 0.35;
    updated.stability = roundTo(s * boost, 2);
    const lastRev = parseIso(updated.last_review);
    const now = new Date();
    if (lastRev) {
      const shiftedMs = lastRev.getTime() + (now.getTime() - lastRev.getTime()) * clamp(fraction, 0.1, 0.5);
      updated.last_review = formatLocalIso(new Date(shiftedMs));
    }
    return updated;
  }

  global.MnemosineFSRS = {
    nowIso,
    parseIso,
    defaultMemoryState,
    computeRetrievability,
    effectiveDesiredRetention,
    nextIntervalDays,
    computePhase,
    reviewAtom,
    applyImplicitCredit,
  };
})(window);
