/**
 * Objetivo de este archivo: Motor integral de evaluación local (0 tokens) para Mnemosine.
 * Combina:
 *   1. Parser matemático AST + verificación numérica de equivalencia algebraica (Schwartz–Zippel).
 *   2. Capa semántica de notación naval/ingeniería, fórmulas verbales ↔ simbólicas y español natural.
 *   3. Evaluador conceptual por Rúbrica de Ideas (ideas_clave o viñetas balanceadas), sin corte de 14 palabras.
 *   4. Detector de inversiones semánticas críticas (negaciones omitidas, B sobre G vs. G sobre B, suma vs. resta).
 *   5. Conversor Unicode → LaTeX limpio para la Vista rápida en tiempo real.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MnemosineEvaluator = api;
  }
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  /* ==================== STOPWORDS Y VERBOS DE RELLENO ==================== */
  const ES_STOPWORDS = new Set([
    "de", "la", "el", "en", "y", "a", "los", "las", "del", "se", "por", "un", "una",
    "con", "para", "como", "es", "son", "al", "lo", "su", "sus", "o", "u", "e", "que",
    "si", "no", "mas", "pero", "sin", "sobre", "entre", "donde", "cuando", "este",
    "esta", "esto", "estos", "estas", "ese", "esa", "eso", "hay", "muy", "solo",
    "cada", "cual", "todo", "toda", "todos", "todas", "uno", "unos", "unas", "ser",
    "estan", "puede", "pueden", "puedes", "hace", "hacen", "desde", "hasta", "aqui",
    "asi", "tambien", "aunque", "porque", "ya", "sea", "sean", "cuyo", "cuya", "mismo",
    "misma", "siempre", "nunca", "otra", "otro", "otros", "otras", "fue", "fuese",
    "estuviese", "hecho", "asociar", "indica", "punto", "puntos", "cuerpo", "regla",
    "truco", "ejemplo", "paso", "pasos", "formula", "formulas", "correcta", "uso",
    "clave", "rapida", "rapido", "forma", "tiene", "tienen", "cambia", "cambiar",
    "caso", "casos", "usar", "aplicar", "decir", "explica", "diferencia", "frente",
    "respecto", "lleva", "llevan", "factor", "primera", "segunda", "letra", "letras",
    "mides", "llegas", "empiezan", "empieza", "pregunta", "entra", "entran", "sale",
    "salen", "aparece", "significa", "funciona", "depende", "llama", "llaman",
    "calcular", "calcula", "hallar", "obtener", "valor", "valores", "parte", "tipo",
    "modo", "manera", "tanto", "como", "sigue", "siendo", "estar", "esta", "estan",
    "toda", "todo", "barco", "buque", "agua", "peso", "pesos",
  ]);

  const SHORT_ALLOWED_SYMBOLS = new Set([
    "g", "b", "f", "m", "k", "kb", "kg", "km", "gm", "bm", "bml", "bmt", "gmt", "kmt",
    "gb", "re", "st", "u", "u1", "u2", "g0", "g1", "g2", "gg0", "gg1", "i0", "it", "il",
    "af", "afl", "as", "m⊗", "i⊗", "fs", "mtc", "tpc", "tci", "lpp", "cb", "cf",
    "deq", "rh", "pm", "gz", "t0", "ltq", "dt", "m1", "b1", "q", "1/3", "1/4", "1/12",
  ]);

  // Grupos de alias de notación técnica equivalentes (se activan solo según el contexto oficial)
  const NAVAL_ALIAS_GROUPS = [
    ["af", "afl", "areaflotacion"],
    ["gm", "gmt"],
    ["km", "kmt"],
    ["bm", "bmt"],
    ["kml", "km_l"],
    ["bml", "bm_l"],
    ["tpc", "tci"],
    ["mtc", "mct", "mua"],
    ["lpp", "l", "eslora"],
    ["ltq", "l", "esloratanque"],
    ["kb", "kcarena"],
    ["kg", "kgravedad"],
    ["re", "reynolds"],
    ["st", "strouhal"],
    ["deq", "dh"],
    ["areal", "a", "area"],
    ["pm", "perimetro", "perimetromojado"],
    ["gammal", "gamma"],
    ["kgancho", "ksuspension", "gancho"],
    ["kreal", "kgreal"],
    ["centro", "centroide", "cg"],
  ];

  // Equivalencias entre fórmulas verbales y notación simbólica
  const VERBAL_FORMULA_ALIASES = {
    momento: {
      exactAliases: ["m", "mom", "momentoestatico", "mto"],
      instanceAliases: {
        mk: "momento respecto a quilla (M_K)",
        motimes: "momento respecto a cuaderna maestra (M_⊗)",
      },
    },
    tamanototal: {
      exactAliases: ["tamano", "tamanio", "total", "magnitud", "dimension", "medida"],
      instanceAliases: {
        nabla: "volumen de carena (∇)",
        v: "volumen (V)",
        vol: "volumen",
        volumen: "volumen",
        af: "área de flotación (A_f)",
        afl: "área de flotación (A_fl)",
        as: "área de sección (A_s)",
        a: "área (A)",
        area: "área",
        superficie: "superficie",
      },
    },
  };

  // Sinónimos semánticos e intuitivos de dominio (ingeniería naval, fluidos, calor)
  const CONCEPT_SYNONYM_GROUPS = [
    ["homogeneo", "homogenea", "uniforme", "densidad constante", "densidad uniforme", "misma densidad"],
    ["centroide", "centro geometrico", "geometrico", "geometria", "forma exterior", "solo forma"],
    ["baricentro", "centro de gravedad", "centro de masas", "barys", "pesado", "concentra el peso", "masa real"],
    ["carena", "volumen sumergido", "obra viva", "arquimedes", "empuje"],
    ["flotacion", "lamina de agua", "plano de flotacion", "superficie de flotacion", "linea de agua", "af", "afl"],
    ["cunas", "cuna", "entran y salen", "entra y sale", "emerge y sumerge", "emergida y sumergida"],
    ["integrar", "integra", "integral", "ponderar", "pondera", "ponderas", "varia", "variable", "distinta distancia", "no es constante", "0 a y", "y3"],
    ["constante", "misma distancia", "distancia fija", "igual distancia", "unica distancia", "no varia"],
    ["lastre", "arrastra", "cuesta mover", "denominador", "divide entre volumen"],
    ["estable", "adrizante", "recupera", "vuelve", "positivo"],
    ["inestable", "zozobra", "vuelca", "negativo"],
    ["submarino", "sumergido", "sin flotacion", "no hay cunas"],
    ["virtual", "aparente", "ficticio", "dinamico", "pendulo", "oscila", "al escorar"],
    ["real", "fijo", "solido", "traslado", "en reposo"],
    ["laminar", "lineal", "proporcional a u", "u1", "duplica", "triplica"],
    ["turbulento", "cuadratico", "cuadrado", "u2", "darcy", "cuadruplica", "nueve", "x9", "×9"],
    ["transitorio", "temporal", "tiempo", "transcurre", "mismo sitio"],
    ["convectivo", "posicion", "espacio", "viaje", "viajar", "desplaza", "punto a otro"],
    ["estacionario", "permanente", "no cambia con el tiempo"],
    ["cuasiestacionario", "maniobra lenta", "cierre lento", "mucho menor que 1", "st << 1", "st ≪ 1"],
    ["gancho", "suspension", "colgado", "pluma", "grua", "punto firme", "pivote", "kgancho"],
    ["eslora", "longitud", "proa", "popa", "paralelo al eje"],
    ["manga", "anchura", "ancho", "babor", "estribor", "al cubo", "b3"],
    ["rebanada", "capa nueva", "franja", "inmersion", "hundimiento", "t + dt/2"],
    ["mamparo", "tabique", "subdivision", "divide la manga", "1/4", "cuarta parte"],
    ["quilla", "keel", "fondo", "linea base", "desde abajo"],
    ["metacentro", "prometacentro", "centro de curvatura"],
    ["asiento", "trimado", "cabeceo"],
    ["escora", "balance", "inclinacion transversal", "banda"],
    ["carga", "embarque", "anade peso", "peso nuevo", "delta + p", "δ + p", "Δ + p"],
    ["descarga", "desembarque", "quita peso", "delta - p", "Δ - p"],
    ["crujia", "eje longitudinal", "plano diametral", "no aplica steiner"],
    ["dinamica", "mu", "μ", "con rho", "con densidad"],
    ["cinematica", "nu", "ν", "sin rho", "absorbio la densidad", "mu/rho"],
    ["moody", "factor de friccion", "lambda", "λ"],
    ["continuidad", "caudal entre area", "q/a", "areal", "area real"],
    ["instantanea", "foto", "fotografia"],
    ["generacion", "fuente interna", "qdot", "q̇"],
    ["curvatura", "segunda derivada", "t''"],
  ];

  // Nombres legibles para chips de diagnóstico matemático
  const PRETTY_TOKENS = {
    nabla: "∇",
    delta: "Δ/δ",
    gamma: "γ",
    gammal: "γ_l",
    otimes: "⊗",
    sum: "Σ",
    int: "∫",
    sqrt: "√",
    rho: "ρ",
    mu: "μ",
    nu: "ν",
    lambda: "λ",
    theta: "θ",
    phi: "φ",
    pi: "π",
    alpha: "α",
    beta: "β",
    epsilon: "ε",
    eta: "η",
    sigma: "σ",
    tau: "τ",
    omega: "ω",
    ohm: "Ω",
    qdot: "q̇",
    inf: "∞",
    deg: "°",
    motimes: "M_⊗",
    iotimes: "I_⊗",
    otimesf: "⊗F",
    otimesb: "⊗B",
    af: "A_f",
    afl: "A_fl",
    as: "A_s",
    il: "I_L",
    it: "I_t",
    bml: "BM_L",
    bmt: "BM_t",
    kml: "KM_L",
    kmt: "KM_t",
    gmt: "GM_t",
    lpp: "L_pp",
    ltq: "l_tq",
    cb: "C_B",
    cf: "C_F",
    deq: "D_eq",
    rh: "r_h",
    pm: "P_m",
    t0: "t₀",
    i0: "i₀",
    g0: "G₀",
    g1: "G₁",
    gg0: "GG₀",
    gg1: "GG₁",
    deltagm: "δGM",
    kgancho: "K_gancho",
    kreal: "K_real",
    momento: "Momento",
    tamanototal: "Tamaño total",
    centro: "Centro",
    "+-": "±",
    "-+": "∓",
  };

  const MATH_FUNCTIONS = new Set(["sum", "int", "sqrt", "sin", "cos", "tan", "ln", "log", "exp", "abs"]);

  /* ==================== UTILIDADES BÁSICAS ==================== */
  function stripDiacritics(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function normalizeEvalText(str) {
    return stripDiacritics(String(str || "").toLowerCase())
      .replace(/\\(text|textbf|overline|dfrac|frac|mathbf|mathrm)\{([^}]*)\}/g, " $2 ")
      .replace(/\\[a-z]+/g, " ")
      .replace(/²/g, "2")
      .replace(/³/g, "3")
      .replace(/⁴/g, "4")
      .replace(/₀/g, "0")
      .replace(/₁/g, "1")
      .replace(/₂/g, "2")
      .replace(/_/g, "")
      .replace(/[^a-z0-9α-ωΑ-ΩΔ∇γ⊗ρμνλδθφεηπστωΩΣ/+\-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[a.length][b.length];
  }

  function formatPrettyToken(tok) {
    let s = String(tok || "");
    let prefix = "";
    if (s.startsWith("/")) {
      prefix = "÷ ";
      s = s.slice(1);
    }
    let exp = "";
    const mExp = s.match(/^(.*)\^(-?\d+)$/);
    if (mExp) {
      s = mExp[1];
      const expMap = { "1": "¹", "2": "²", "3": "³", "4": "⁴", "-1": "⁻¹" };
      exp = expMap[mExp[2]] || `^${mExp[2]}`;
    }
    const base = PRETTY_TOKENS[s] || s;
    return `${prefix}${base}${exp}`;
  }

  function isDuplicateText(a, b) {
    const na = normalizeEvalText(a);
    const nb = normalizeEvalText(b);
    if (!na || !nb) return false;
    return na === nb || na.includes(nb) || nb.includes(na);
  }

  /* ==================== CONVERSOR UNICODE → LATEX PARA VISTA RÁPIDA ==================== */
  function unicodeToLatexPreview(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    // Si ya parece LaTeX explícito con \frac o \overline, respetar y solo convertir símbolos Unicode sueltos
    const hasBackslash = /\\[a-zA-Z]+/.test(s);

    const uniMap = [
      ["∇", "\\nabla "],
      ["Δ", "\\Delta "],
      ["δ", "\\delta "],
      ["γ", "\\gamma "],
      ["⊗", "\\otimes "],
      ["θ", "\\theta "],
      ["φ", "\\varphi "],
      ["ρ", "\\rho "],
      ["μ", "\\mu "],
      ["ν", "\\nu "],
      ["λ", "\\lambda "],
      ["ε", "\\varepsilon "],
      ["η", "\\eta "],
      ["π", "\\pi "],
      ["α", "\\alpha "],
      ["β", "\\beta "],
      ["σ", "\\sigma "],
      ["τ", "\\tau "],
      ["ω", "\\omega "],
      ["Ω", "\\Omega "],
      ["Σ", "\\sum "],
      ["∫", "\\int "],
      ["∂", "\\partial "],
      ["∞", "\\infty "],
      ["·", " \\cdot "],
      ["×", " \\times "],
      ["÷", " \\div "],
      ["±", " \\pm "],
      ["∓", " \\mp "],
      ["−", "-"],
      ["→", " \\rightarrow "],
      ["⇒", " \\Rightarrow "],
      ["≈", " \\approx "],
      ["∝", " \\propto "],
      ["≥", " \\ge "],
      ["≤", " \\le "],
      ["≠", " \\ne "],
      ["≪", " \\ll "],
      ["≫", " \\gg "],
      ["q̇", "\\dot{q}"],
      ["°", "^\\circ "],
      ["⁻¹", "^{-1}"],
      ["¹", "^{1}"],
      ["²", "^{2}"],
      ["³", "^{3}"],
      ["⁴", "^{4}"],
      ["₀", "_{0}"],
      ["₁", "_{1}"],
      ["₂", "_{2}"],
    ];

    if (!hasBackslash) {
      // Subíndices navales frecuentes escritos sin '_' (Af -> A_f, Lpp -> L_{pp}, BML -> BM_L, I⊗ -> I_{\otimes})
      s = s
        .replace(/\b([MI])⊗/g, "$1_{\\otimes}")
        .replace(/⊗([FBG])/g, "{\\otimes}$1")
        .replace(/\b(BM|KM|GM)([tTlL])\b/g, "$1_{$2}")
        .replace(/\b([AIC])(fl|f|s|B|F|m|p|L|t)\b/g, "$1_{$2}")
        .replace(/\bL(pp|tq)\b/g, "L_{$1}")
        .replace(/\bl(tq)\b/g, "l_{$1}")
        .replace(/\bD(eq)\b/g, "D_{$1}")
        .replace(/\bP(m)\b/g, "P_{$1}")
        .replace(/\br(h)\b/g, "r_{$1}")
        .replace(/\b(GG|G|B|M|i|t|u)([012])\b/g, "$1_{$2}")
        .replace(/_([A-Za-z0-9]{2,})\b/g, "_{$1}");
    }

    for (const [u, tex] of uniMap) {
      s = s.split(u).join(tex);
    }

    if (!hasBackslash) {
      // Convertir fracciones simples (A)/(B) o A/B en \frac{A}{B} para visualización limpia
      s = s.replace(/\(([^()]+)\)\s*\/\s*\(([^()]+)\)/g, "\\frac{$1}{$2}");
      s = s.replace(/\(([^()]+)\)\s*\/\s*([A-Za-z0-9\\_{}^]+)/g, "\\frac{$1}{$2}");
      s = s.replace(/([A-Za-z0-9\\_{}^]+)\s*\/\s*\(([^()]+)\)/g, "\\frac{$1}{$2}");
      s = s.replace(/(\\[a-zA-Z]+\s*|[A-Za-z0-9_{}^]+)\s*\/\s*(\\[a-zA-Z]+|[A-Za-z0-9_{}^]+)/g, "\\frac{$1}{$2}");
    }
    return s;
  }

  /* ==================== NORMALIZACIÓN DE FÓRMULAS Y ESPAÑOL HABLADO ==================== */
  function translateSpanishMathConnectors(raw) {
    let s = String(raw || "");
    s = s
      .replace(/\bdividid[oa]\s+(?:entre|por)\b/gi, " / ")
      .replace(/\bpartid[oa]\s+(?:por|de|entre)\b/gi, " / ")
      .replace(/\b(?:entre|sobre)\b/gi, " / ")
      .replace(/\bmultiplicad[oa]\s+por\b/gi, " * ")
      .replace(/\bpor\b/gi, " * ")
      .replace(/\bigual\s+a\b/gi, " = ")
      .replace(/\bal\s+cuadrado\b/gi, "^2")
      .replace(/\bal\s+cubo\b/gi, "^3")
      .replace(/\ba\s+la\s+cuarta\b/gi, "^4")
      .replace(/\bsumatori[oa]\s+(?:de\s+)?/gi, " sum ")
      .replace(/\bra[ií]z\s+(?:cuadrada\s+)?de\s+/gi, " sqrt ")
      .replace(/\bmenos\b/gi, " - ")
      .replace(/\bm[aá]s\b/gi, " + ");
    return s;
  }

  function findMatchingBraceJs(str, openIdx) {
    let depth = 0;
    for (let i = openIdx; i < str.length; i++) {
      const ch = str[i];
      if (ch === "{" && (i === 0 || str[i - 1] !== "\\")) depth += 1;
      else if (ch === "}" && (i === 0 || str[i - 1] !== "\\")) {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  function unwrapBalancedLatex(raw) {
    let s = String(raw || "");
    for (let iter = 0; iter < 30; iter++) {
      let changed = false;

      // 1) \frac{A}{B} o \dfrac{A}{B} con llaves anidadas arbitrarias
      const mFrac = /\\d?frac\s*\{/.exec(s);
      if (mFrac) {
        const ob1 = mFrac.index + mFrac[0].length - 1;
        const cb1 = findMatchingBraceJs(s, ob1);
        if (cb1 > ob1) {
          let ob2 = cb1 + 1;
          while (ob2 < s.length && /\s/.test(s[ob2])) ob2++;
          if (s[ob2] === "{") {
            const cb2 = findMatchingBraceJs(s, ob2);
            if (cb2 > ob2) {
              const num = s.slice(ob1 + 1, cb1);
              const den = s.slice(ob2 + 1, cb2);
              s = `${s.slice(0, mFrac.index)}(${num})/(${den})${s.slice(cb2 + 1)}`;
              changed = true;
              continue;
            }
          }
        }
      }

      // 2) \sqrt{A}, \overline{A}, \textcolor{#HEX}{A}
      const mTc = /\\textcolor\s*\{#[0-9A-Fa-f]{3,8}\}\s*\{/.exec(s);
      if (mTc) {
        const ob = mTc.index + mTc[0].length - 1;
        const cb = findMatchingBraceJs(s, ob);
        if (cb > ob) {
          s = `${s.slice(0, mTc.index)}${s.slice(ob + 1, cb)}${s.slice(cb + 1)}`;
          changed = true;
          continue;
        }
      }

      const mOv = /\\(overline|sqrt)\s*\{/.exec(s);
      if (mOv) {
        const cmd = mOv[1];
        const ob = mOv.index + mOv[0].length - 1;
        const cb = findMatchingBraceJs(s, ob);
        if (cb > ob) {
          const inner = s.slice(ob + 1, cb);
          const rep = cmd === "sqrt" ? `sqrt(${inner})` : inner;
          s = `${s.slice(0, mOv.index)}${rep}${s.slice(cb + 1)}`;
          changed = true;
          continue;
        }
      }

      if (!changed) break;
    }
    return s;
  }

  function normalizeFormulaString(raw, opts = {}) {
    let s = String(raw || "").trim();

    s = s.replace(/\\(text|textbf|mathbf|mathrm)\{([^{}]+)\}/g, (_, _cmd, inner) =>
      inner.trim().replace(/\s+/g, "_")
    );

    s = unwrapBalancedLatex(s);

    let prev = null;
    while (prev !== s) {
      prev = s;
      s = s.replace(/\\underbrace\{([^{}]+)\}_\{[^{}]*\}/g, "$1");
      s = s.replace(/\\dot\{([^{}]+)\}/g, "$1dot");
    }

    s = s
      .replace(/\btama[ñn]o\s+total\b/gi, "tamanototal")
      .replace(/\b[aá]rea\s+real\b/gi, "areal")
      .replace(/\b[aá]rea\s+de\s+flotaci[oó]n\b/gi, "af")
      .replace(/\bvolumen\s+de\s+carena\b/gi, "nabla")
      .replace(/\bcuaderna\s+maestra\b/gi, "otimes");

    if (opts.spanishConnectors !== false) {
      s = translateSpanishMathConnectors(s);
    }

    s = s.replace(/(\d),(\d)/g, "$1.$2");

    const opMap = {
      "\\approx": " = ", "≈": " = ", "\\cong": " = ",
      "\\cdot": " * ", "·": " * ", "×": " * ", "\\times": " * ",
      "÷": " / ", "\\div": " / ",
      "−": " - ", "–": " - ", "—": " - ",
      "\\pm": " +- ", "±": " +- ",
      "\\mp": " -+ ", "∓": " -+ ",
      "\\sum": " sum ", "Σ": " sum ",
      "\\int": " int ", "∫": " int ",
      "\\sqrt": " sqrt ", "√": " sqrt ",
      "\\partial": " d ", "∂": " d ",
    };
    for (const [k, v] of Object.entries(opMap)) {
      s = s.split(k).join(v);
    }

    const symMap = {
      "\\nabla": "nabla", "∇": "nabla",
      "\\Delta": "delta", "Δ": "delta",
      "\\delta": "delta", "δ": "delta",
      "\\gamma": "gamma", "γ": "gamma",
      "\\otimes": "otimes", "⊗": "otimes",
      "\\theta": "theta", "θ": "theta",
      "\\varphi": "phi", "\\phi": "phi", "φ": "phi",
      "\\alpha": "alpha", "α": "alpha",
      "\\beta": "beta", "β": "beta",
      "\\rho": "rho", "ρ": "rho",
      "\\mu": "mu", "μ": "mu",
      "\\nu": "nu", "ν": "nu",
      "\\lambda": "lambda", "λ": "lambda",
      "\\varepsilon": "epsilon", "\\epsilon": "epsilon", "ε": "epsilon",
      "\\eta": "eta", "η": "eta",
      "\\pi": "pi", "π": "pi",
      "\\sigma": "sigma", "σ": "sigma",
      "\\tau": "tau", "τ": "tau",
      "\\omega": "omega", "ω": "omega",
      "\\Omega": "ohm", "Ω": "ohm",
      "\\infty": "inf", "∞": "inf",
      "q̇": "qdot",
      "^\\circ": "deg", "°": "deg",
      "⁻¹": "^-1", "¹": "^1", "²": "^2", "³": "^3", "⁴": "^4",
      "₀": "0", "₁": "1", "₂": "2",
    };
    for (const [k, v] of Object.entries(symMap)) {
      s = s.split(k).join(v);
    }

    return stripDiacritics(s)
      .replace(/\\[,;! ]/g, " ")
      .replace(/\\left|\\right/g, "")
      .replace(/[\[\]]/g, (ch) => (ch === "[" ? "(" : ")"))
      .replace(/[{}]/g, "")
      .replace(/_/g, "")
      // Unificar '\otimes F' (con espacio en LaTeX) y '⊗F' (sin espacio) en un mismo identificador otimesf/b/g
      .replace(/\botimes\s+([fbg])\b/gi, "otimes$1")
      .replace(/(^|[^a-zA-Z])(\d+(?:\.\d+)?)([a-zA-Z])/g, "$1$2 * $3")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  /* ==================== PARSER MATEMÁTICO AST + VERIFICACIÓN NUMÉRICA ==================== */
  function lexMath(normExpr) {
    const tokens = [];
    const re = /\s*(\+-|-\+|\d+(?:\.\d+)?|[a-z][a-z0-9]*|[+\-*/^()])/g;
    let idx = 0;
    const s = String(normExpr || "");
    while (idx < s.length) {
      if (/\s/.test(s[idx])) {
        idx += 1;
        continue;
      }
      re.lastIndex = idx;
      const m = re.exec(s);
      if (!m || m.index !== idx) {
        return null;
      }
      const val = m[1];
      if (/^\d/.test(val)) tokens.push({ type: "num", value: Number(val) });
      else if (/^[a-z]/.test(val)) tokens.push({ type: "id", value: val });
      else tokens.push({ type: "op", value: val });
      idx = re.lastIndex;
    }
    return tokens;
  }

  function parseMathAST(normExpr) {
    const tokens = lexMath(normExpr);
    if (!tokens || tokens.length === 0) return null;
    let pos = 0;

    const peek = () => tokens[pos] || null;
    const consume = () => tokens[pos++] || null;

    function canStartImplicitMul(tok) {
      if (!tok) return false;
      return tok.type === "num" || tok.type === "id" || (tok.type === "op" && tok.value === "(");
    }

    function parseExpr() {
      let left = parseTerm();
      if (!left) return null;
      while (peek() && peek().type === "op" && ["+", "-", "+-", "-+"].includes(peek().value)) {
        const op = consume().value;
        const right = parseTerm();
        if (!right) return null;
        left = { kind: "bin", op, left, right };
      }
      return left;
    }

    function parseTerm() {
      let left = parseUnary();
      if (!left) return null;
      while (peek()) {
        const t = peek();
        if (t.type === "op" && (t.value === "*" || t.value === "/")) {
          const op = consume().value;
          const right = parseUnary();
          if (!right) return null;
          left = { kind: "bin", op, left, right };
        } else if (canStartImplicitMul(t)) {
          const right = parseUnary();
          if (!right) return null;
          left = { kind: "bin", op: "*", left, right };
        } else {
          break;
        }
      }
      return left;
    }

    function parseUnary() {
      const t = peek();
      if (t && t.type === "op" && (t.value === "+" || t.value === "-")) {
        const op = consume().value;
        const arg = parseUnary();
        if (!arg) return null;
        return op === "-" ? { kind: "neg", arg } : arg;
      }
      return parsePower();
    }

    function parsePower() {
      let base = parsePrimary();
      if (!base) return null;
      if (peek() && peek().type === "op" && peek().value === "^") {
        consume();
        const exp = parseUnary();
        if (!exp) return null;
        return { kind: "bin", op: "^", left: base, right: exp };
      }
      return base;
    }

    function parsePrimary() {
      const t = peek();
      if (!t) return null;
      if (t.type === "num") {
        consume();
        return { kind: "num", value: t.value };
      }
      if (t.type === "op" && t.value === "(") {
        consume();
        const inner = parseExpr();
        if (!inner) return null;
        if (peek() && peek().type === "op" && peek().value === ")") consume();
        return inner;
      }
      if (t.type === "id") {
        const name = consume().value;
        if (MATH_FUNCTIONS.has(name)) {
          if (peek() && peek().type === "op" && peek().value === "(") {
            consume();
            const arg = parseExpr();
            if (!arg) return null;
            if (peek() && peek().type === "op" && peek().value === ")") consume();
            return { kind: "fn", name, arg };
          }
          if (name === "sum" || name === "int") {
            const arg = parseTerm();
            if (!arg) return null;
            return { kind: "fn", name, arg };
          }
          const arg = parseUnary();
          if (!arg) return null;
          return { kind: "fn", name, arg };
        }
        return { kind: "var", name };
      }
      return null;
    }

    const ast = parseExpr();
    if (!ast || pos < tokens.length) return null;
    return ast;
  }

  function collectAstVars(node, out = new Set()) {
    if (!node) return out;
    if (node.kind === "var") {
      if (node.name !== "pi") out.add(node.name);
    } else if (node.kind === "neg" || node.kind === "fn") {
      collectAstVars(node.arg, out);
    } else if (node.kind === "bin") {
      collectAstVars(node.left, out);
      collectAstVars(node.right, out);
    }
    return out;
  }

  function remapAstVars(node, mapping) {
    if (!node) return null;
    if (node.kind === "var") {
      return { kind: "var", name: mapping[node.name] || node.name };
    }
    if (node.kind === "neg") {
      return { kind: "neg", arg: remapAstVars(node.arg, mapping) };
    }
    if (node.kind === "fn") {
      return { kind: "fn", name: node.name, arg: remapAstVars(node.arg, mapping) };
    }
    if (node.kind === "bin") {
      return {
        kind: "bin",
        op: node.op,
        left: remapAstVars(node.left, mapping),
        right: remapAstVars(node.right, mapping),
      };
    }
    return node;
  }

  function evalAst(node, env) {
    if (!node) return NaN;
    if (node.kind === "num") return node.value;
    if (node.kind === "var") {
      if (node.name === "pi") return Math.PI;
      return env[node.name];
    }
    if (node.kind === "neg") return -evalAst(node.arg, env);
    if (node.kind === "fn") {
      const v = evalAst(node.arg, env);
      if (node.name === "sum") return env.__kSum * v;
      if (node.name === "int") return env.__kInt * v;
      if (node.name === "sqrt") return Math.sqrt(Math.abs(v));
      if (node.name === "sin") return Math.sin(v);
      if (node.name === "cos") return Math.cos(v);
      if (node.name === "tan") return Math.tan(v);
      if (node.name === "ln" || node.name === "log") return Math.log(Math.abs(v) + 1e-9);
      if (node.name === "exp") return Math.exp(Math.min(20, Math.max(-20, v)));
      if (node.name === "abs") return Math.abs(v);
      return NaN;
    }
    if (node.kind === "bin") {
      const l = evalAst(node.left, env);
      const r = evalAst(node.right, env);
      if (node.op === "+") return l + r;
      if (node.op === "-") return l - r;
      if (node.op === "*") return l * r;
      if (node.op === "/") return r === 0 ? NaN : l / r;
      if (node.op === "^") return Math.pow(l, r);
      if (node.op === "+-") return l + env.__kPm * r;
      if (node.op === "-+") return l - env.__kPm * r;
    }
    return NaN;
  }

  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) || 1;
  }

  function areAstsNumericallyEquivalent(astA, astB) {
    if (!astA || !astB) return false;
    const vars = Array.from(new Set([...collectAstVars(astA), ...collectAstVars(astB)])).sort();
    const TRIALS = 5;

    for (let t = 0; t < TRIALS; t++) {
      const env = {
        __kSum: 2.317 + t * 0.713,
        __kInt: 3.191 + t * 0.587,
        __kPm: 1.913 + t * 0.431,
      };
      vars.forEach((v, idx) => {
        const s = hashSeed(`${v}#${t}#${idx}`);
        env[v] = 1.7 + ((s % 12000) / 1000);
      });
      const va = evalAst(astA, env);
      const vb = evalAst(astB, env);
      if (!Number.isFinite(va) || !Number.isFinite(vb)) return false;
      const scale = Math.max(1, Math.abs(va), Math.abs(vb));
      if (Math.abs(va - vb) > 1e-6 * scale) return false;
    }
    return true;
  }

  /* ==================== RESOLUCIÓN CONTEXTUAL DE ALIAS ==================== */
  function buildContextualAliasMap(userVars, officialVars) {
    const mapping = {};
    const nuances = [];
    const oSet = new Set(officialVars);

    for (const uVar of userVars) {
      if (oSet.has(uVar)) continue;

      let resolved = null;
      for (const grp of NAVAL_ALIAS_GROUPS) {
        if (!grp.includes(uVar)) continue;
        const target = grp.find((candidate) => oSet.has(candidate));
        if (target && !userVars.has(target)) {
          resolved = target;
          break;
        }
      }
      if (resolved) {
        mapping[uVar] = resolved;
        continue;
      }

      for (const [verbalVar, spec] of Object.entries(VERBAL_FORMULA_ALIASES)) {
        if (!oSet.has(verbalVar)) continue;
        if (spec.exactAliases.includes(uVar)) {
          mapping[uVar] = verbalVar;
          break;
        }
        if (spec.instanceAliases[uVar]) {
          mapping[uVar] = verbalVar;
          nuances.push(
            `usaste ${spec.instanceAliases[uVar]} como caso particular de ${formatPrettyToken(verbalVar)}`
          );
          break;
        }
      }
    }

    return { mapping, nuances };
  }

  function areLhsEquivalent(uLhs, oLhs) {
    if (!uLhs || !oLhs) return true;
    if (uLhs === oLhs) return true;
    for (const grp of NAVAL_ALIAS_GROUPS) {
      if (grp.includes(uLhs) && grp.includes(oLhs)) return true;
    }
    return false;
  }

  /* ==================== TOKENIZACIÓN DE RESPALDO PARA DIAGNÓSTICO ==================== */
  function tokenizeFormulaMultiset(normExpr, aliasMap = {}) {
    let s = String(normExpr || "").trim();
    s = s.replace(/\(\s*([a-z0-9]+)\s*\)\s*(\^-?\d+)/g, "$1$2");
    s = s.replace(/\(\s*([a-z0-9]+(?:\^-?\d+)?)\s*\)/g, " $1 ");
    s = s.replace(/\/\s*([a-z0-9]+(?:\^-?\d+)?)/g, " /$1 ");
    const raw = s.match(/\/[a-z0-9]+(?:\^-?\d+)?|[a-z][a-z0-9]*(?:\^-?\d+)?|\d+(?:\.\d+)?(?:\^-?\d+)?|\+-|-\+|[+\-/]/g) || [];
    return raw
      .map((tok) => {
        const m = tok.match(/^(\/?)([a-z][a-z0-9]*)(\^-?\d+)?$/);
        if (!m) return tok;
        const mapped = aliasMap[m[2]] || m[2];
        return `${m[1]}${mapped}${m[3] || ""}`;
      })
      .sort();
  }

  function compareTokenMultisets(expectedArr, userArr) {
    const uCounts = new Map();
    userArr.forEach((t) => uCounts.set(t, (uCounts.get(t) || 0) + 1));

    const matched = [];
    const missing = [];
    expectedArr.forEach((t) => {
      const c = uCounts.get(t) || 0;
      if (c > 0) {
        matched.push(t);
        uCounts.set(t, c - 1);
      } else {
        missing.push(t);
      }
    });

    const extra = [];
    uCounts.forEach((c, t) => {
      for (let i = 0; i < c; i++) extra.push(t);
    });

    const denom = Math.max(expectedArr.length, expectedArr.length + extra.length);
    const pct = denom ? Math.round((matched.length / denom) * 100) : 0;
    const exact = expectedArr.length > 0 && missing.length === 0 && extra.length === 0;
    return { exact, pct, matched, missing, extra };
  }

  /* ==================== COMPARACIÓN DE ECUACIÓN INDIVIDUAL ==================== */
  function compareRhsExpressions(uRhsNorm, oRhsNorm) {
    const uAstRaw = parseMathAST(uRhsNorm);
    const oAst = parseMathAST(oRhsNorm);

    let aliasMap = {};
    let nuances = [];

    if (uAstRaw && oAst) {
      const uVars = collectAstVars(uAstRaw);
      const oVars = collectAstVars(oAst);
      const res = buildContextualAliasMap(uVars, oVars);
      aliasMap = res.mapping;
      nuances = res.nuances;

      const uAstMapped = remapAstVars(uAstRaw, aliasMap);
      if (areAstsNumericallyEquivalent(uAstMapped, oAst)) {
        return {
          exact: true,
          pct: 100,
          matched: tokenizeFormulaMultiset(oRhsNorm),
          missing: [],
          extra: [],
          nuances,
        };
      }
    } else {
      const uWords = new Set(uRhsNorm.match(/[a-z][a-z0-9]*/g) || []);
      const oWords = new Set(oRhsNorm.match(/[a-z][a-z0-9]*/g) || []);
      const res = buildContextualAliasMap(uWords, oWords);
      aliasMap = res.mapping;
      nuances = res.nuances;
    }

    const oToks = tokenizeFormulaMultiset(oRhsNorm);
    const uToks = tokenizeFormulaMultiset(uRhsNorm, aliasMap);
    const cmp = compareTokenMultisets(oToks, uToks);
    return { ...cmp, nuances };
  }

  function stripHumanLinePrefix(rawLine) {
    let s = String(rawLine || "").trim();
    s = s.replace(/^(?:[•\-*]|\d+[.)]|[a-zA-Z][.)])\s+/, "").trim();
    const eqPos = s.indexOf("=");
    if (eqPos > 0) {
      const before = s.slice(0, eqPos);
      const sep = Math.max(before.lastIndexOf(":"), before.lastIndexOf("→"));
      if (sep >= 0) {
        s = s.slice(sep + 1).trim();
      }
    }
    return s;
  }

  function compareSingleEquation(userRaw, officialRaw) {
    const cleanUser = stripHumanLinePrefix(userRaw);
    const uNorm = normalizeFormulaString(cleanUser);
    const oNorm = normalizeFormulaString(officialRaw);
    const oParts = oNorm.split("=").map((p) => p.trim()).filter(Boolean);
    const uParts = uNorm.split("=").map((p) => p.trim()).filter(Boolean);

    if (oParts.length === 0 || uParts.length === 0) {
      return { exact: false, pct: 0, matched: [], missing: [], extra: [], nuances: [] };
    }

    const oHasLhs = oParts.length >= 2;
    const oLhs = oHasLhs ? oParts[0].replace(/\s+/g, "") : "";
    const oRhsList = oHasLhs ? oParts.slice(1) : [oParts[0]];

    const uHasLhs = uParts.length >= 2;
    const uLhs = uHasLhs ? uParts[0].replace(/\s+/g, "") : "";
    const uRhsList = uHasLhs ? uParts.slice(1) : [uParts[0]];

    const lhsMismatch = oHasLhs && uHasLhs && !areLhsEquivalent(uLhs, oLhs);

    if (oRhsList.length >= 2 && uRhsList.length >= 2) {
      const usedU = new Set();
      let totalPct = 0;
      let allOk = !lhsMismatch;
      const allMatched = [];
      const allMissing = [];
      const allExtra = [];
      const allNuances = [];

      oRhsList.forEach((oRhs) => {
        let best = null;
        let bestIdx = -1;
        uRhsList.forEach((uRhs, idx) => {
          if (usedU.has(idx)) return;
          const cmp = compareRhsExpressions(uRhs, oRhs);
          if (!best || cmp.pct > best.pct || (cmp.exact && !best.exact)) {
            best = cmp;
            bestIdx = idx;
          }
        });
        if (bestIdx >= 0) usedU.add(bestIdx);
        if (best) {
          totalPct += best.pct;
          if (!best.exact) allOk = false;
          allMatched.push(...best.matched);
          allMissing.push(...best.missing);
          allExtra.push(...best.extra);
          allNuances.push(...(best.nuances || []));
        } else {
          allOk = false;
          allMissing.push(...tokenizeFormulaMultiset(oRhs));
        }
      });

      const pct = Math.round(totalPct / oRhsList.length);
      return {
        exact: allOk,
        pct: lhsMismatch ? Math.max(0, pct - 15) : pct,
        matched: allMatched,
        missing: lhsMismatch ? [`${formatPrettyToken(oLhs)} (lado izq.)`, ...allMissing] : allMissing,
        extra: allExtra,
        nuances: Array.from(new Set(allNuances)),
      };
    }

    let best = null;
    oRhsList.forEach((oRhs) => {
      const cmp = compareRhsExpressions(uRhsList[0], oRhs);
      if (!best || cmp.pct > best.pct || (cmp.exact && !best.exact)) {
        best = cmp;
      }
    });

    if (!best) return { exact: false, pct: 0, matched: [], missing: [], extra: [], nuances: [] };
    if (lhsMismatch) {
      return {
        exact: false,
        pct: Math.max(0, best.pct - 20),
        matched: best.matched,
        missing: [`${formatPrettyToken(oLhs)} (lado izq.)`, ...best.missing],
        extra: best.extra,
        nuances: best.nuances || [],
      };
    }
    return best;
  }

  function evaluateFormulaResponse(userRaw, officialRaw) {
    const cmp = compareSingleEquation(userRaw, officialRaw);
    if (cmp.exact) {
      return {
        kind: "formula",
        exact: true,
        pct: 100,
        matched: [officialRaw],
        missing: [],
        warnings: [],
        nuances: cmp.nuances || [],
        suggestedGrade: cmp.nuances && cmp.nuances.length > 0 ? 3 : 4,
      };
    }
    const prettyMatched = Array.from(new Set(cmp.matched.map(formatPrettyToken)));
    const prettyMissing = [
      ...cmp.missing.map(formatPrettyToken),
      ...cmp.extra.map((e) => `sobra: ${formatPrettyToken(e)}`),
    ];
    const suggestedGrade = cmp.pct >= 85 ? 3 : cmp.pct >= 50 ? 2 : 1;
    return {
      kind: "formula",
      exact: false,
      pct: cmp.pct,
      matched: prettyMatched,
      missing: prettyMissing,
      warnings: [],
      nuances: cmp.nuances || [],
      suggestedGrade,
    };
  }

  /* ==================== EXTRACTOR Y EVALUADOR MULTI-ECUACIÓN ==================== */
  function extractEquationsFromContent(text) {
    const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const eqs = [];
    const proseStopRe = /\b(en|una|uno|para|con|por|que|debe|dar|cuando|solo|siempre|nunca|usar|aplicar|restar|si)\b/i;

    for (const rawLine of lines) {
      if (!rawLine.includes("=")) continue;
      let s = rawLine
        .replace(/^[•\-*]\s*/, "")
        .replace(/\[[^\]]*\]/g, "")
        .trim()
        .replace(/[.;]+$/, "")
        .trim();

      s = s.replace(/\s*\([^()]*[a-záéíóúñ]{4,}[^()]*\)\s*$/i, "").trim();

      const eqPos = s.indexOf("=");
      if (eqPos <= 0) continue;
      const beforeEq = s.slice(0, eqPos);
      const sepMatch = Math.max(beforeEq.lastIndexOf("→"), beforeEq.lastIndexOf(":"));
      if (sepMatch >= 0) {
        s = s.slice(sepMatch + 1).trim();
      }

      const firstEq = s.indexOf("=");
      if (firstEq <= 0) continue;
      const lhsRaw = s.slice(0, firstEq).trim();
      const rhsRaw = s.slice(firstEq + 1).trim();
      if (!lhsRaw || !rhsRaw) continue;
      if (lhsRaw.length > 26 || proseStopRe.test(lhsRaw)) continue;

      eqs.push({
        display: s,
        lhsDisplay: lhsRaw,
        lhsNorm: normalizeFormulaString(lhsRaw, { spanishConnectors: false }).replace(/\s+/g, ""),
      });
    }
    return eqs;
  }

  function evaluateMultiFormulaResponse(userRaw, officialEqs) {
    const userLines = String(userRaw || "")
      .split(/\r?\n|;/)
      .map((l) => stripHumanLinePrefix(l))
      .filter((l) => l.length > 0);

    const parsedUser = userLines.map((line) => {
      const eqPos = line.indexOf("=");
      const lhsNorm = eqPos > 0
        ? normalizeFormulaString(line.slice(0, eqPos), { spanishConnectors: false }).replace(/\s+/g, "")
        : "";
      return { raw: line, lhsNorm };
    });

    const usedUserIdx = new Set();
    const matched = [];
    const missing = [];
    const nuances = [];
    let exactCount = 0;
    let pctSum = 0;

    officialEqs.forEach((oEq) => {
      let chosenIdx = parsedUser.findIndex(
        (u, i) => !usedUserIdx.has(i) && u.lhsNorm && areLhsEquivalent(u.lhsNorm, oEq.lhsNorm)
      );
      let bestCmp = chosenIdx >= 0 ? compareSingleEquation(parsedUser[chosenIdx].raw, oEq.display) : null;

      if (chosenIdx < 0) {
        let bestScore = -1;
        parsedUser.forEach((u, i) => {
          if (usedUserIdx.has(i)) return;
          const cmp = compareSingleEquation(u.raw, oEq.display);
          if (cmp.pct > bestScore || (cmp.exact && (!bestCmp || !bestCmp.exact))) {
            bestScore = cmp.pct;
            chosenIdx = i;
            bestCmp = cmp;
          }
        });
      }

      if (chosenIdx >= 0 && bestCmp && bestCmp.pct > 0) {
        usedUserIdx.add(chosenIdx);
        pctSum += bestCmp.pct;
        if (bestCmp.nuances && bestCmp.nuances.length) nuances.push(...bestCmp.nuances);
        if (bestCmp.exact) {
          exactCount += 1;
          matched.push(oEq.display);
        } else {
          const parts = [];
          if (bestCmp.missing.length) parts.push(`faltó ${bestCmp.missing.map(formatPrettyToken).join(", ")}`);
          if (bestCmp.extra.length) parts.push(`sobra ${bestCmp.extra.map(formatPrettyToken).join(", ")}`);
          missing.push(`${oEq.lhsDisplay}: ${parts.join(" · ") || "difiere"}`);
        }
      } else {
        missing.push(`${oEq.lhsDisplay} (no escrita)`);
      }
    });

    const pct = officialEqs.length ? Math.round(pctSum / officialEqs.length) : 0;
    const allExact = exactCount === officialEqs.length && officialEqs.length > 0;
    const suggestedGrade = allExact ? 4 : pct >= 80 ? 3 : pct >= 50 ? 2 : 1;
    return {
      kind: "multi-formula",
      exact: allExact,
      exactCount,
      totalCount: officialEqs.length,
      pct,
      matched,
      missing,
      warnings: [],
      nuances: Array.from(new Set(nuances)),
      suggestedGrade,
    };
  }

  /* ==================== DETECTOR DE INVERSIONES SEMÁNTICAS CRÍTICAS ==================== */
  function detectSemanticInversions(userRaw, officialRaw) {
    const warnings = [];
    const u = stripDiacritics(String(userRaw || "").toLowerCase());
    const o = stripDiacritics(String(officialRaw || "").toLowerCase());

    // 1. Inversión B sobre G vs. G sobre B (submarino / sumergido)
    if (/b\s+(?:sobre|por\s+encima\s+de|encima\s+de)\s+g/.test(o)) {
      if (/g\s+(?:sobre|por\s+encima\s+de|encima\s+de)\s+b\s*(?:=|\->|es)?\s*estable/.test(u) ||
          (!/inestable/.test(u) && /g\s+(?:sobre|por\s+encima\s+de|encima\s+de)\s+b/.test(u) && !/b\s+(?:sobre|por\s+encima\s+de|encima\s+de)\s+g/.test(u))) {
        warnings.push("Ojo con el orden vertical: en equilibrio estable sumergido es B por encima de G (G sobre B es inestable).");
      }
    }

    // 2. Inversión M sobre G vs. G sobre M (superficie)
    if (/m\s+(?:sobre|por\s+encima\s+de|encima\s+de)\s+g/.test(o)) {
      if (!/inestable/.test(u) && /g\s+(?:sobre|por\s+encima\s+de|encima\s+de)\s+m/.test(u) && !/m\s+(?:sobre|por\s+encima\s+de|encima\s+de)\s+g/.test(u)) {
        warnings.push("Ojo con el orden vertical: para estabilidad positiva M debe estar por encima de G.");
      }
    }

    // 3. Crujía NO influye vs. usuario dice que sí influye
    if (/crujia\s+no\s+(?:influye|afecta)/.test(o)) {
      if (/crujia\s+(?:si\s+)?(?:influye|afecta)/.test(u) && !/(?:no|nunca|tampoco|sin)\s+(?:influye|afecta)/.test(u)) {
        warnings.push("Contradicción detectada: la distancia del tanque a crujía NO influye en las superficies libres.");
      }
    }

    // 4. Steiner siempre resta vs. suma
    if (/steiner[^.\n]*resta/.test(o)) {
      if (/steiner[^.\n]*suma/.test(u) && !/no\s+suma|nunca\s+suma/.test(u)) {
        warnings.push("Contradicción detectada: al pasar al centroide F, Steiner siempre RESTA.");
      }
    }

    // 5. En traslado NO se suma p abajo vs. usuario dice que se suma p en traslado
    if (/no\s+se\s+suma\s+\+?p/.test(o)) {
      if (/traslad[^.\n]*suma\s+\+?p/.test(u) && !/no\s+se\s+suma|nunca\s+sum|sin\s+sumar/.test(u)) {
        warnings.push("Ojo: en un traslado o peso ya a bordo el desplazamiento Δ NO cambia (no se suma p en el denominador).");
      }
    }

    // 6. Laminar lineal vs. cuadrático
    if (/laminar[^.\n]*lineal/.test(o)) {
      if (/laminar[^.\n]*(?:cuadratic|al\s+cuadrado|u2|u\^2)/.test(u) && !/turbulent/.test(u)) {
        warnings.push("Contradicción detectada: en régimen laminar la pérdida es lineal (U¹); cuadrática (U²) es en turbulento.");
      }
    }

    return warnings;
  }

  /* ==================== EVALUADOR CONCEPTUAL POR RÚBRICA DE IDEAS ==================== */
  function extractIdeaTokens(text) {
    // Quitar notas entre corchetes y ecuaciones puras incrustadas tras '→' si ya hay explicación textual
    const cleaned = String(text || "")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/\$+/g, " ")
      .replace(/\\(text|textbf|overline|dfrac|frac|mathbf|mathrm)\{([^}]*)\}/g, " $2 ")
      .replace(/\\[a-z]+/g, " ");

    const rawWords = cleaned.match(/\d+\/\d+|[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_⊗∇ΔδγΣρμνλ²³]+/g) || [];
    const seen = new Set();
    const tokens = [];

    for (const w of rawWords) {
      const norm = normalizeEvalText(w);
      if (!norm || seen.has(norm)) continue;
      const isShort = SHORT_ALLOWED_SYMBOLS.has(norm) || /^\d+\/\d+$/.test(norm);
      if (!isShort && (norm.length < 4 || ES_STOPWORDS.has(norm))) continue;
      seen.add(norm);
      tokens.push(norm);
    }
    return tokens;
  }

  function tokenMatchesUser(tokNorm, userNormFull, userWords) {
    // 1. Coincidencia directa o por prefijo/raíz o Levenshtein
    if (tokNorm.includes("/") && userNormFull.includes(tokNorm)) return true;

    for (const uw of userWords) {
      if (uw === tokNorm) return true;
      if (tokNorm.length >= 5 && uw.length >= 5 && uw.slice(0, 5) === tokNorm.slice(0, 5)) return true;
      const maxDist = tokNorm.length >= 8 ? 2 : tokNorm.length >= 5 ? 1 : 0;
      if (maxDist > 0 && Math.abs(uw.length - tokNorm.length) <= maxDist && levenshtein(uw, tokNorm) <= maxDist) {
        return true;
      }
    }

    // 2. Coincidencia por grupo de sinónimos técnicos / intuitivos
    for (const group of CONCEPT_SYNONYM_GROUPS) {
      const inGroup = group.some(
        (term) =>
          term === tokNorm ||
          (!term.includes(" ") && term.length >= 5 && tokNorm.length >= 5 && term.slice(0, 5) === tokNorm.slice(0, 5))
      );
      if (!inGroup) continue;

      for (const alt of group) {
        if (alt.includes(" ")) {
          if (userNormFull.includes(alt)) return true;
        } else {
          for (const uw of userWords) {
            if (uw === alt || (alt.length >= 5 && uw.length >= 5 && uw.slice(0, 5) === alt.slice(0, 5))) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  function buildRubricIdeasFromAtom(atom) {
    // 1. Si el átomo define ideas_clave explícitas, usarlas directamente (1 idea = 1 criterio coherente con la pregunta)
    if (Array.isArray(atom?.ideas_clave) && atom.ideas_clave.length > 0) {
      return atom.ideas_clave
        .map((rawIdea) => {
          const text = String(rawIdea || "").trim();
          if (!text) return null;
          const colonIdx = text.indexOf(":");
          const label = colonIdx > 0 && colonIdx <= 48 ? text.slice(0, colonIdx).trim() : text.slice(0, 64);
          const body = colonIdx > 0 && colonIdx <= 48 ? text.slice(colonIdx + 1).trim() : text;
          // Usar los conceptos del cuerpo explicativo (y si queda vacío, del texto completo)
          let tokens = extractIdeaTokens(body);
          if (tokens.length === 0) tokens = extractIdeaTokens(text);
          return { fullText: text, label, tokens };
        })
        .filter((x) => x && x.tokens.length > 0);
    }

    // 2. Respaldo inteligente balanceado por viñetas (evalúa TODAS las viñetas ignorando cabeceras de relleno)
    const content = String(atom?.contenido_principal || "").trim();
    const rawLines = content
      .split(/\r?\n/)
      .map((l) => l.replace(/^[•\-*]\s*/, "").trim())
      .filter((l) => l.length >= 8);

    const ideas = [];
    for (const line of rawLines) {
      // Ignorar líneas introductorias meramente retóricas (ej. "Pregunta clave: ¿entra peso nuevo?")
      if (/^pregunta\s+clave/i.test(line) && line.endsWith("?")) continue;

      const mHead = line.match(/^([^:→]{2,48})(?::|→)(.+)$/);
      const label = mHead ? mHead[1].replace(/\([^)]*\)/g, "").trim() : line.slice(0, 52);
      let body = mHead ? mHead[2].trim() : line;

      // Si el cuerpo tiene una explicación verbal después de una fórmula ("..., porque ..."), dar prioridad a la explicación
      const porqueIdx = body.toLowerCase().indexOf("porque ");
      if (porqueIdx >= 0) {
        body = body.slice(porqueIdx + 7);
      }

      let tokens = extractIdeaTokens(body);
      if (tokens.length === 0) tokens = extractIdeaTokens(line);
      if (tokens.length === 0) continue;

      const cleanSummary = line.length > 95 ? `${line.slice(0, 92)}…` : line;
      ideas.push({
        fullText: cleanSummary,
        label: label || cleanSummary,
        tokens: tokens.slice(0, 8),
      });
    }
    return ideas;
  }

  function evaluateConceptResponse(userRaw, atom) {
    const ideas = buildRubricIdeasFromAtom(atom);
    const userNorm = normalizeEvalText(userRaw);
    const userWords = userNorm.split(/\s+/).filter(Boolean);
    const warnings = detectSemanticInversions(userRaw, atom?.contenido_principal || "");

    if (ideas.length === 0) {
      return {
        kind: "rubric",
        pct: userWords.length >= 3 ? 70 : 30,
        matched: [],
        missing: [],
        warnings,
        nuances: [],
        suggestedGrade: warnings.length ? 1 : 3,
      };
    }

    const matchedIdeas = [];
    const missingIdeas = [];
    let scoreSum = 0;

    for (const idea of ideas) {
      let hits = 0;
      for (const tok of idea.tokens) {
        if (tokenMatchesUser(tok, userNorm, userWords)) {
          hits += 1;
        }
      }
      // Umbral adaptativo: en una idea con varios términos basta acertar el núcleo conceptual (~38% o >= 2 conceptos clave)
      const minHits = idea.tokens.length <= 2 ? 1 : Math.min(2, Math.ceil(idea.tokens.length * 0.38));
      const ideaRatio = Math.min(1, hits / Math.max(1, minHits));
      scoreSum += ideaRatio;

      if (hits >= minHits) {
        matchedIdeas.push(idea.label);
      } else {
        missingIdeas.push(idea.fullText);
      }
    }

    let pct = Math.round((scoreSum / ideas.length) * 100);
    if (warnings.length > 0) {
      pct = Math.min(pct, 45);
    }

    const suggestedGrade = warnings.length > 0
      ? 1
      : pct >= 75
        ? 3
        : pct >= 40
          ? 2
          : 1;

    return {
      kind: "rubric",
      exact: warnings.length === 0 && missingIdeas.length === 0,
      coveredCount: matchedIdeas.length,
      totalIdeas: ideas.length,
      pct,
      matched: matchedIdeas,
      missing: missingIdeas,
      warnings,
      nuances: [],
      suggestedGrade,
    };
  }

  /* ==================== PUNTO DE ENTRADA UNIFICADO ==================== */
  function evaluateAnswer(userRaw, atom) {
    const userText = String(userRaw || "").trim();
    const content = String(atom?.contenido_principal || "").trim();

    if (!userText) {
      return {
        kind: "empty",
        exact: false,
        pct: 0,
        matched: [],
        missing: [],
        warnings: [],
        nuances: [],
        suggestedGrade: 1,
      };
    }

    if (atom?.tipo === "formula" && content) {
      return evaluateFormulaResponse(userText, content);
    }

    const officialEqs = content ? extractEquationsFromContent(content) : [];
    const userHasEq = userText.includes("=");

    if (officialEqs.length >= 1 && userHasEq) {
      const multiEv = evaluateMultiFormulaResponse(userText, officialEqs);
      const nonEqUserWords = userText
        .split(/\r?\n|;/)
        .filter((l) => l.trim() && !l.includes("="))
        .join(" ")
        .trim();

      // Si el átomo es puramente una estructura de ecuaciones (sin ideas_clave verbales obligatorias) o solo escribió ecuaciones
      const hasVerbalRubric = Array.isArray(atom?.ideas_clave) && atom.ideas_clave.length > 0;
      if ((atom?.tipo === "estructura" && !hasVerbalRubric) || !nonEqUserWords) {
        return multiEv;
      }

      const concEv = evaluateConceptResponse(userText, atom);
      const hybridPct = concEv.warnings.length > 0
        ? Math.min(45, Math.round(multiEv.pct * 0.5 + concEv.pct * 0.5))
        : Math.round(multiEv.pct * 0.6 + concEv.pct * 0.4);
      return {
        kind: "hybrid",
        exact: concEv.warnings.length === 0 && multiEv.exact && concEv.pct >= 65,
        exactCount: multiEv.exactCount,
        totalCount: multiEv.totalCount,
        pct: hybridPct,
        matched: [...multiEv.matched, ...concEv.matched],
        missing: [...multiEv.missing, ...concEv.missing],
        warnings: concEv.warnings,
        nuances: multiEv.nuances || [],
        suggestedGrade: concEv.warnings.length > 0 ? 1 : (hybridPct >= 80 ? 3 : hybridPct >= 45 ? 2 : 1),
      };
    }

    return evaluateConceptResponse(userText, atom);
  }

  return {
    normalizeEvalText,
    normalizeFormulaString,
    unicodeToLatexPreview,
    parseMathAST,
    areAstsNumericallyEquivalent,
    extractEquationsFromContent,
    evaluateFormulaResponse,
    evaluateMultiFormulaResponse,
    evaluateConceptResponse,
    detectSemanticInversions,
    evaluateAnswer,
    isDuplicateText,
    formatPrettyToken,
  };
});
