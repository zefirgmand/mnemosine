/**
 * Objetivo de este archivo: Generar localmente (0 tokens) retos cognitivos de alta evidencia
 * científica para la Arena de Mnemosine:
 * - 'intruso': 3 fórmulas/conceptos correctos + 1 con errata quirúrgica realista (detección de trampas)
 * - 'herramienta': elegir la fórmula/concepto correcto ante una situación de examen (discriminación intercalada)
 * - 'fisica': proporcionalidad física (casos límite / escalado), unidades y sentido físico
 * - 'montar': reconstrucción completa de la ecuación con piezas mezcladas + distractores trampa
 */

(function (global) {
  "use strict";

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function splitEquation(tex) {
    const s = String(tex || "").trim();
    const eqIdx = s.indexOf("=");
    if (eqIdx > 0 && eqIdx < s.length - 1) {
      return {
        lhs: s.slice(0, eqIdx).trim(),
        rhs: s.slice(eqIdx + 1).trim(),
      };
    }
    return { lhs: "", rhs: s };
  }

  /**
   * Mutador quirúrgico de fórmulas para el modo 'intruso'.
   * Devuelve { mutated, explanation } o null si no pudo mutar de forma limpia.
   */
  function mutateFormula(tex) {
    const original = String(tex || "").trim();
    if (!original) return null;
    const { lhs, rhs } = splitEquation(original);
    const target = rhs || original;
    const prefix = lhs ? `${lhs} = ` : "";

    const rules = [
      // Constantes y divisores clásicos de ingeniería naval
      { re: /\b100\b/, rep: "10", why: "Constante alterada: lleva 100 (por cm), no 10." },
      { re: /\b12\b/, rep: "3", why: "Divisor de inercia alterado: se cambió 12 por 3." },
      { re: /\\frac\{1\}\{3\}/, rep: "\\frac{1}{2}", why: "Factor geométrico alterado: se cambió 1/3 por 1/2." },
      { re: /\\frac\{1\}\{2\}/, rep: "\\frac{1}{3}", why: "Factor geométrico alterado: se cambió 1/2 por 1/3." },
      // Subíndices confundibles clásicos (longitudinal vs transversal)
      { re: /I_\{?L\}?/i, rep: (m) => (m.toLowerCase().includes("l") ? "I_t" : "I_L"), why: "Inercia confundida: se cambió I_L (longitudinal) por I_t (transversal)." },
      { re: /I_\{?t\}?/, rep: "I_L", why: "Inercia confundida: se cambió I_t (transversal) por I_L (longitudinal)." },
      { re: /BM_\{?L\}?/i, rep: "BM_t", why: "Radio metacéntrico confundido: se cambió BM_L por BM_t." },
      { re: /BM_\{?t\}?/, rep: "BM_L", why: "Radio metacéntrico confundido: se cambió BM_t por BM_L." },
      { re: /GM_\{?L\}?/i, rep: "GM_t", why: "Altura metacéntrica confundida: se cambió GM_L por GM_t." },
      { re: /GM_\{?t\}?/, rep: "GM_L", why: "Altura metacéntrica confundida: se cambió GM_t por GM_L." },
      { re: /KM_\{?L\}?/i, rep: "KM_t", why: "Cota del metacentro confundida: se cambió KM_L por KM_t." },
      { re: /KM_\{?t\}?/, rep: "KM_L", why: "Cota del metacentro confundida: se cambió KM_t por KM_L." },
      // Exponentes críticos
      { re: /\^3|\^\{3\}/, rep: "^2", why: "Exponente alterado: se rebajó un cubo (³) a cuadrado (²)." },
      { re: /\^2|\^\{2\}/, rep: "^3", why: "Exponente alterado: se elevó un cuadrado (²) a cubo (³)." },
      // Signos (+ <-> -)
      { re: /\s-\s/, rep: " + ", why: "Signo invertido: se cambió una resta (−) por una suma (+)." },
      { re: /\s\+\s/, rep: " - ", why: "Signo invertido: se cambió una suma (+) por una resta (−)." },
      // Símbolos navales confundibles
      { re: /\\nabla/, rep: "\\Delta", why: "Variable confundida: se cambió el volumen ∇ por el desplazamiento Δ." },
      { re: /\\Delta/, rep: "\\nabla", why: "Variable confundida: se cambió el desplazamiento Δ por el volumen ∇." },
      { re: /\\sin/, rep: "\\cos", why: "Función trigonométrica alterada: se cambió sin por cos." },
      { re: /\\cos/, rep: "\\sin", why: "Función trigonométrica alterada: se cambió cos por sin." },
      { re: /\\tan/, rep: "\\sin", why: "Función trigonométrica alterada: se cambió tan por sin." },
      { re: /\\gamma/, rep: "\\frac{1}{\\gamma}", why: "Peso específico γ invertido en la fracción." },
    ];

    const candidates = [];
    for (const rule of rules) {
      if (rule.re.test(target)) {
        const mutatedRhs = target.replace(rule.re, rule.rep);
        if (mutatedRhs !== target) {
          candidates.push({
            mutated: prefix + mutatedRhs,
            explanation: rule.why,
          });
        }
      }
    }

    // Regla de inversión de fracción principal \frac{A}{B} -> \frac{B}{A}
    const fracMatch = target.match(/^\\d?frac\{([^{}]+)\}\{([^{}]+)\}$/);
    if (fracMatch) {
      const num = fracMatch[1].trim();
      const den = fracMatch[2].trim();
      if (num !== den) {
        candidates.push({
          mutated: `${prefix}\\frac{${den}}{${num}}`,
          explanation: "Fracción invertida: el numerador y el denominador están al revés.",
        });
      }
    }

    if (!candidates.length) {
      // Último recurso limpio: añadir un signo negativo delante del lado derecho
      if (!target.startsWith("-")) {
        return {
          mutated: `${prefix}-${target}`,
          explanation: "Signo negativo erróneo añadido al término derecho.",
        };
      }
      return {
        mutated: `${prefix}${target.replace(/^-/, "")}`,
        explanation: "Falta el signo negativo inicial en la ecuación.",
      };
    }

    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  /**
   * Mutador semántico para conceptos/estructuras (invierte un término clave físico).
   */
  function mutateConcept(text) {
    const orig = String(text || "").trim();
    if (!orig) return null;
    const swaps = [
      [/\bpor encima\b/i, "por debajo", "Posición vertical invertida: «por encima» cambiado por «por debajo»."],
      [/\bpor debajo\b/i, "por encima", "Posición vertical invertida: «por debajo» cambiado por «por encima»."],
      [/\baumenta\b/i, "disminuye", "Tendencia invertida: «aumenta» cambiado por «disminuye»."],
      [/\bdisminuye\b/i, "aumenta", "Tendencia invertida: «disminuye» cambiado por «aumenta»."],
      [/\bpositivo\b/i, "negativo", "Signo invertido: «positivo» cambiado por «negativo»."],
      [/\bnegativo\b/i, "positivo", "Signo invertido: «negativo» cambiado por «positivo»."],
      [/\bmayor\b/i, "menor", "Comparación invertida: «mayor» cambiado por «menor»."],
      [/\bmenor\b/i, "mayor", "Comparación invertida: «menor» cambiado por «mayor»."],
      [/\bsiempre\b/i, "nunca", "Cuantificador invertido: «siempre» cambiado por «nunca»."],
      [/\bno influye\b/i, "sí influye directamente", "Relación invertida: «no influye» cambiado por «sí influye»."],
      [/\bcreciente\b/i, "decreciente", "Tendencia invertida: «creciente» cambiado por «decreciente»."],
      [/\bdecreciente\b/i, "creciente", "Tendencia invertida: «decreciente» cambiado por «creciente»."],
      [/\bhorizontal\b/i, "vertical", "Dirección invertida: «horizontal» cambiado por «vertical»."],
      [/\bvertical\b/i, "horizontal", "Dirección invertida: «vertical» cambiado por «horizontal»."],
    ];
    for (const [re, rep, why] of swaps) {
      if (re.test(orig)) {
        return { mutated: orig.replace(re, rep), explanation: why };
      }
    }
    return null;
  }

  function pickPeerAtoms(atom, allAtoms, count = 3, sameTypePreferred = true) {
    const others = (allAtoms || []).filter((a) => a.id !== atom.id && String(a.contenido_principal || "").trim());
    const sameTopicType = others.filter((a) => a.tema === atom.tema && (!sameTypePreferred || a.tipo === atom.tipo));
    const sameSubjType = others.filter(
      (a) => a.asignatura === atom.asignatura && a.tema !== atom.tema && (!sameTypePreferred || a.tipo === atom.tipo)
    );
    const rest = others.filter((a) => !sameTopicType.includes(a) && !sameSubjType.includes(a));

    const pool = [...shuffle(sameTopicType), ...shuffle(sameSubjType), ...shuffle(rest)];
    const unique = [];
    const seenContent = new Set([String(atom.contenido_principal || "").trim()]);
    for (const p of pool) {
      const c = String(p.contenido_principal || "").trim();
      if (!seenContent.has(c)) {
        seenContent.add(c);
        unique.push(p);
      }
      if (unique.length >= count) break;
    }
    return unique;
  }

  /**
   * MODO 1: 🕵️ ENCUENTRA EL INTRUSO
   * 3 fórmulas/afirmaciones correctas + 1 con errata quirúrgica realista.
   */
  function buildIntruderChallenge(atom, allAtoms) {
    let mut = atom.tipo === "formula" ? mutateFormula(atom.contenido_principal) : mutateConcept(atom.contenido_principal);
    let targetAtom = atom;

    // Si es un concepto sin palabra invertible, usar una fórmula del mismo tema como intruso si existe
    if (!mut) {
      const formulaPeer = (allAtoms || []).find(
        (a) => a.tipo === "formula" && a.tema === atom.tema && String(a.contenido_principal || "").trim()
      );
      if (formulaPeer) {
        targetAtom = formulaPeer;
        mut = mutateFormula(formulaPeer.contenido_principal);
      }
    }
    if (!mut) return null;

    const peers = pickPeerAtoms(targetAtom, allAtoms, 3, true);
    if (peers.length < 2) return null;

    const options = shuffle([
      {
        id: targetAtom.id,
        titulo: targetAtom.titulo,
        content: mut.mutated,
        originalContent: targetAtom.contenido_principal,
        tipo: targetAtom.tipo,
        isIntruder: true,
        explanation: mut.explanation,
      },
      ...peers.map((p) => ({
        id: p.id,
        titulo: p.titulo,
        content: p.contenido_principal,
        originalContent: p.contenido_principal,
        tipo: p.tipo,
        isIntruder: false,
        explanation: "Correcta.",
      })),
    ]);

    return {
      kind: "intruso",
      prompt: "🕵️ Encuentra el intruso: una de estas expresiones tiene una errata de examen. ¿Cuál es?",
      options,
      intruderIndex: options.findIndex((o) => o.isIntruder),
      explanation: mut.explanation,
      originalFormula: targetAtom.contenido_principal,
    };
  }

  /**
   * MODO 2: 🔀 ELIGE LA HERRAMIENTA (Discriminación intercalada)
   * Muestra el objetivo físico / pregunta de examen y 4 fórmulas/soluciones sin título.
   */
  function buildToolChoiceChallenge(atom, allAtoms) {
    const peers = pickPeerAtoms(atom, allAtoms, 3, true);
    if (peers.length < 2) return null;

    const promptText =
      atom.pregunta_base ||
      (atom.tipo === "formula"
        ? `¿Qué fórmula corresponde a «${atom.titulo}»?`
        : `¿Qué afirmación corresponde a «${atom.titulo}»?`);

    const options = shuffle([
      {
        id: atom.id,
        titulo: atom.titulo,
        content: atom.contenido_principal,
        tipo: atom.tipo,
        isCorrect: true,
      },
      ...peers.map((p) => ({
        id: p.id,
        titulo: p.titulo,
        content: p.contenido_principal,
        tipo: p.tipo,
        isCorrect: false,
      })),
    ]);

    return {
      kind: "herramienta",
      prompt: `🔀 ${promptText}`,
      options,
      correctIndex: options.findIndex((o) => o.isCorrect),
    };
  }

  /**
   * MODO 3: ⚖️ UNIDADES Y SENTIDO FÍSICO
   * Genera retos de escalado/proporcionalidad (x2, x4, x8, /2), unidades o condiciones de validez.
   */
  function buildPhysicsChallenge(atom, allAtoms) {
    const challenges = [];

    // Estrategia A: Unidades (si el átomo las tiene)
    const unit = String(atom.unidades || "").trim();
    if (unit && unit !== "-" && unit !== "adimensional") {
      const unitPool = ["t·m / cm", "t / cm", "m⁴", "m³", "m²", "m", "t·m", "t / m³", "kg / m³", "N·m", "rad", "W / (m·K)"];
      const distractors = shuffle(unitPool.filter((u) => u.toLowerCase() !== unit.toLowerCase())).slice(0, 3);
      const opts = shuffle([
        { label: unit, isCorrect: true },
        ...distractors.map((d) => ({ label: d, isCorrect: false })),
      ]);
      challenges.push({
        kind: "fisica",
        subtype: "unidades",
        prompt: `⚖️ Análisis dimensional: ¿en qué unidades se expresa «${atom.titulo}»?`,
        options: opts,
        correctIndex: opts.findIndex((o) => o.isCorrect),
        explanation: `Unidades correctas: ${unit}.`,
      });
    }

    // Estrategia B: Escalado / proporcionalidad en fórmulas (detectar ^3, ^2, o fracción simple)
    if (atom.tipo === "formula") {
      const { lhs, rhs } = splitEquation(atom.contenido_principal);
      const target = rhs || atom.contenido_principal;
      const lhsLabel = lhs || atom.simbolo || "el resultado";

      // Buscar potencia ^3 o ^2 en numerador (o expresión sin denominador que la contenga)
      const fracM = target.match(/^\\d?frac\{([^{}]+)\}\{([^{}]+)\}$/);
      const numPart = fracM ? fracM[1] : target;
      const denPart = fracM ? fracM[2] : "";

      const cubeM = numPart.match(/([A-Za-z](?:_\{?[A-Za-z0-9]+\}?)?)\s*\^\s*\{?3\}?/);
      const sqM = numPart.match(/([A-Za-z](?:_\{?[A-Za-z0-9]+\}?)?)\s*\^\s*\{?2\}?/);

      if (cubeM) {
        const v = cubeM[1];
        const opts = shuffle([
          { label: "Se multiplica ×8", isCorrect: true },
          { label: "Se multiplica ×2", isCorrect: false },
          { label: "Se multiplica ×4", isCorrect: false },
          { label: "Se divide ÷2", isCorrect: false },
        ]);
        challenges.push({
          kind: "fisica",
          subtype: "escala",
          prompt: `⚖️ Sentido físico (${atom.titulo}): si duplicas ${v} manteniendo el resto constante, ¿qué le pasa a ${lhsLabel}?`,
          options: opts,
          correctIndex: opts.findIndex((o) => o.isCorrect),
          explanation: `${v} aparece al cubo (³) en el numerador, así que 2³ = 8 veces mayor.`,
        });
      } else if (sqM) {
        const v = sqM[1];
        const opts = shuffle([
          { label: "Se multiplica ×4", isCorrect: true },
          { label: "Se multiplica ×2", isCorrect: false },
          { label: "Se multiplica ×8", isCorrect: false },
          { label: "No cambia", isCorrect: false },
        ]);
        challenges.push({
          kind: "fisica",
          subtype: "escala",
          prompt: `⚖️ Sentido físico (${atom.titulo}): si duplicas ${v} manteniendo el resto constante, ¿qué le pasa a ${lhsLabel}?`,
          options: opts,
          correctIndex: opts.findIndex((o) => o.isCorrect),
          explanation: `${v} aparece al cuadrado (²) en el numerador, así que 2² = 4 veces mayor.`,
        });
      } else if (denPart) {
        // Variable en el denominador -> inversamente proporcional
        const denVar = denPart.match(/(\\nabla|\\Delta|\\gamma|[A-Za-z](?:_\{?[A-Za-z0-9]+\}?)?)/);
        if (denVar) {
          const v = denVar[1].replace("\\nabla", "∇").replace("\\Delta", "Δ").replace("\\gamma", "γ");
          const opts = shuffle([
            { label: "Se reduce a la mitad (÷2)", isCorrect: true },
            { label: "Se duplica (×2)", isCorrect: false },
            { label: "Se cuadruplica (×4)", isCorrect: false },
            { label: "Permanece constante", isCorrect: false },
          ]);
          challenges.push({
            kind: "fisica",
            subtype: "escala",
            prompt: `⚖️ Sentido físico (${atom.titulo}): si duplicas ${v} manteniendo lo demás constante, ¿cómo cambia ${lhsLabel}?`,
            options: opts,
            correctIndex: opts.findIndex((o) => o.isCorrect),
            explanation: `${v} está en el denominador (proporcionalidad inversa): al duplicarlo, el resultado cae a la mitad.`,
          });
        }
      }
    }

    // Estrategia C: Intuición / Condición de validez frente a 3 de otros átomos
    const clue = String(atom.intuicion_breve || atom.condiciones_validez || "").trim();
    if (clue.length >= 15) {
      const peerClues = shuffle(
        (allAtoms || [])
          .filter((a) => a.id !== atom.id && String(a.intuicion_breve || "").trim().length >= 15)
          .map((a) => String(a.intuicion_breve).trim())
      ).filter((c, idx, arr) => c !== clue && arr.indexOf(c) === idx);

      if (peerClues.length >= 2) {
        const opts = shuffle([
          { label: clue, isCorrect: true },
          ...peerClues.slice(0, 3).map((d) => ({ label: d, isCorrect: false })),
        ]);
        challenges.push({
          kind: "fisica",
          subtype: "intuicion",
          prompt: `⚖️ Significado físico: ¿qué explica mejor «${atom.titulo}»?`,
          options: opts,
          correctIndex: opts.findIndex((o) => o.isCorrect),
          explanation: clue,
        });
      }
    }

    if (!challenges.length) return null;
    return challenges[Math.floor(Math.random() * challenges.length)];
  }

  /**
   * MODO 4: 🧱 MONTAR LA FÓRMULA ENTERA (Reconstrucción completa con distractores trampa)
   */
  function buildAssemblyChallenge(atom) {
    if (atom.tipo !== "formula" || atom.imagen_path) return null;
    const { lhs, rhs } = splitEquation(atom.contenido_principal);
    let tokens = Array.isArray(atom.bloques) && atom.bloques.length >= 2 ? atom.bloques.slice() : [];

    if (tokens.length < 2 && rhs) {
      const fracM = rhs.match(/^\\d?frac\{(.+)\}\{([^{}]+)\}$/);
      if (fracM) {
        const numParts = fracM[1].split(/(\\cdot|·|\+|-)/).map((x) => x.trim()).filter(Boolean);
        const denParts = fracM[2].split(/(\\cdot|·)/).map((x) => x.trim()).filter(Boolean);
        tokens = [...(numParts.length <= 4 ? numParts : [fracM[1].trim()]), "/", ...(denParts.length <= 3 ? denParts : [fracM[2].trim()])];
      } else {
        tokens = rhs.split(/(\\cdot|·|\/|\+|-)/).map((x) => x.trim()).filter(Boolean).slice(0, 9);
      }
    }
    if (tokens.length < 2) return null;

    const baseDistractors =
      Array.isArray(atom.distractores) && atom.distractores.length
        ? atom.distractores.slice()
        : ["\\nabla", "\\Delta", "\\gamma", "I_L", "I_t", "100", "12", "A_f", "+", "-"];
    const tokenSet = new Set(tokens);
    const traps = shuffle(baseDistractors.filter((d) => !tokenSet.has(d))).slice(0, 3);

    const pool = shuffle([
      ...tokens.map((t, idx) => ({ key: `ok_${idx}`, tex: t })),
      ...traps.map((t, idx) => ({ key: `tr_${idx}`, tex: t })),
    ]);

    return {
      kind: "montar",
      lhs: lhs ? `${lhs} =` : "",
      solutionTokens: tokens,
      pool,
    };
  }

  /**
   * Selector adaptativo por fase FSRS (Desirable Difficulties):
   * - Fase 1 (nuevo/leech): alterna anclaje rápido ('intruso', 'herramienta', 'bloques')
   * - Fase 2 (consolidación): alterna 'montar', 'fisica', 'intruso', 'teclado'
   * - Fase 3-4 (dominio): prioriza recuerdo libre real ('teclado', 'montar', 'papel')
   */
  function pickAdaptiveMode(atom, allAtoms) {
    if (atom.imagen_path) return "bloques";
    const mem = atom.memory || {};
    const phase = Number(mem.phase || 1);
    const freeReps = Number(mem.free_recall_reps || 0);
    const isFormula = atom.tipo === "formula";

    const canIntruder = Boolean(buildIntruderChallenge(atom, allAtoms));
    const canTool = Boolean(buildToolChoiceChallenge(atom, allAtoms));
    const canPhysics = Boolean(buildPhysicsChallenge(atom, allAtoms));
    const canMontar = Boolean(buildAssemblyChallenge(atom));
    const hasBlocks = Array.isArray(atom.bloques) && atom.bloques.length >= 2;

    if (!isFormula) {
      // Conceptos y estructuras
      if (phase === 1) {
        const pool = [canTool ? "herramienta" : null, canPhysics ? "fisica" : null, "teclado"].filter(Boolean);
        return pool[Math.floor(Math.random() * pool.length)] || "teclado";
      }
      if (phase === 2 && freeReps < 1) return "teclado";
      const pool = ["teclado", canIntruder ? "intruso" : null, canTool ? "herramienta" : null].filter(Boolean);
      return pool[Math.floor(Math.random() * pool.length)] || "teclado";
    }

    // Fórmulas
    if (phase === 1) {
      const pool = [
        canIntruder ? "intruso" : null,
        canTool ? "herramienta" : null,
        hasBlocks ? "bloques" : null,
        canMontar ? "montar" : null,
      ].filter(Boolean);
      return pool[Math.floor(Math.random() * pool.length)] || "teclado";
    }

    if (phase === 2) {
      // Si aún no tiene recuerdo libre, empujar hacia 'montar' o 'teclado' con mayor peso
      const pool = [
        canMontar ? "montar" : null,
        "teclado",
        canIntruder ? "intruso" : null,
        canPhysics ? "fisica" : null,
      ].filter(Boolean);
      return pool[Math.floor(Math.random() * pool.length)] || "teclado";
    }

    // Fase 3-4: exigir recuerdo libre o reconstrucción completa
    const highPool = ["teclado", canMontar ? "montar" : null, "papel"].filter(Boolean);
    return highPool[Math.floor(Math.random() * highPool.length)] || "teclado";
  }

  global.MnemosineChallenges = {
    mutateFormula,
    mutateConcept,
    buildIntruderChallenge,
    buildToolChoiceChallenge,
    buildPhysicsChallenge,
    buildAssemblyChallenge,
    pickAdaptiveMode,
  };
})(window);
