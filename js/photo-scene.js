/* AGROPAC — câmera fotográfica guiada pelo scroll
   Cada seção define um "enquadramento" sobre uma foto real (foco x/y + zoom).
   Entre seções da mesma foto a câmera desliza; entre fotos diferentes há transição com mergulho. */
(function () {
  const stage = document.getElementById("stage");
  const small = Math.max(innerWidth, innerHeight) * Math.min(devicePixelRatio, 2) <= 1100;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const AR = 1672 / 941;

  // fotos + posição do sol (em % da imagem) para o brilho
  const PHOTOS = {
    soja:      { src: "campo-soja",         sun: [28, 38.5] },
    aerea:     { src: "aerea-por-do-sol",   sun: [15.4, 24.7] },
    silos:     { src: "silos-graos",        sun: [6.5, 46] },
    caminhao:  { src: "logistica-caminhao", sun: [14, 45] },
  };
  // enquadramentos: [foto, focoX%, focoY%, zoom]
  const SHOTS = {
    hero:            ["soja", 40, 55, 1.06],
    about:           ["aerea", 62, 38, 1.08],
    journey:         ["aerea", 30, 62, 1.28],
    plantio:         ["soja", 22, 74, 1.5],
    desenvolvimento: ["aerea", 22, 82, 1.7],
    colheita:        ["silos", 74, 40, 1.3],
    qualidade:       ["silos", 82, 46, 1.75],
    logistica:       ["caminhao", 76, 58, 1.22],
    resultados:      ["aerea", 55, 34, 1.04],
    why:             ["caminhao", 42, 40, 1.12],
    contact:         ["soja", 30, 42, 1.1],
  };

  /* ---------- camadas ---------- */
  const layers = {};
  const loads = Object.entries(PHOTOS).map(([key, p]) => {
    const el = document.createElement("div");
    el.className = "shot";
    const img = new Image();
    img.alt = "";
    img.decoding = "async";
    img.src = `assets/img/${p.src}${small ? "-960" : ""}.webp`;
    const flare = document.createElement("i");
    flare.className = "flare";
    flare.style.left = p.sun[0] + "%"; flare.style.top = p.sun[1] + "%";
    el.append(img, flare);
    stage.appendChild(el);
    layers[key] = { el, op: 0 };
    return img.decode ? img.decode().catch(() => {}) : Promise.resolve();
  });

  /* ---------- âncoras das seções ---------- */
  // cada seção "segura" seu enquadramento enquanto ocupa a tela; a transição acontece na divisa
  let anchors = [];
  function computeAnchors() {
    const vh = innerHeight;
    anchors = [...document.querySelectorAll("[data-scene]")]
      .map(el => {
        const r = el.getBoundingClientRect(), top = r.top + scrollY;
        const y0 = top - vh * 0.3, y1 = Math.max(y0, top + r.height - vh * 0.7);
        return { y0, y1, s: SHOTS[el.dataset.scene] };
      })
      .filter(a => a.s).sort((a, b) => a.y0 - b.y0);
    anchors[0].y0 = -1e9;
    anchors[anchors.length - 1].y1 = 1e9;
  }

  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;
  const drift = (S, u) => ({ x: S[1] + 3 * (u - .5), y: S[2], s: S[3] * (1 + 0.06 * u) });

  function targets(y) {
    const out = {};
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i], b = anchors[i + 1];
      const span = Math.max(1, Math.min(a.y1, 4e8) - Math.max(a.y0, -4e8));
      if (y <= a.y1) {                                  // dentro da seção: câmera desliza devagar
        const u = a.y0 < -1e8 ? Math.min(1, Math.max(0, y / Math.max(1, a.y1))) : Math.min(1, Math.max(0, (y - a.y0) / span));
        const d = drift(a.s, a.y1 > 1e8 ? 0.5 : u);
        out[a.s[0]] = { o: 1, ...d }; return out;
      }
      if (b && y < b.y0) {                              // passagem para a próxima seção
        const t = ss(a.y1, b.y0, y), A = drift(a.s, 1), B = drift(b.s, 0);
        if (a.s[0] === b.s[0]) {
          out[a.s[0]] = { o: 1, x: lerp(A.x, B.x, t), y: lerp(A.y, B.y, t), s: lerp(A.s, B.s, t) };
        } else {
          out[a.s[0]] = { o: 1 - t, x: A.x, y: A.y, s: A.s * (1 + 0.3 * t) };        // mergulha na que sai
          out[b.s[0]] = { o: t, x: B.x, y: B.y, s: B.s * (1 + 0.15 * (1 - t)) };     // a nova assenta
        }
        return out;
      }
    }
    const L = anchors[anchors.length - 1].s; out[L[0]] = { o: 1, x: L[1], y: L[2], s: L[3] }; return out;
  }
  /* ---------- render ---------- */
  const cur = {};
  Object.keys(PHOTOS).forEach(k => (cur[k] = { o: 0, x: 50, y: 50, s: 1.1 }));
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener("pointermove", e => { mouse.x = e.clientX / innerWidth - .5; mouse.y = e.clientY / innerHeight - .5; }, { passive: true });

  let W0 = 0, H0 = 0;
  function size() {
    const vw = innerWidth, vh = innerHeight;
    W0 = Math.max(vw, vh * AR) * 1.02; H0 = W0 / AR;
    Object.values(layers).forEach(l => { l.el.style.width = W0 + "px"; l.el.style.height = H0 + "px"; });
  }

  let first = true, last = performance.now();
  function frame(now) {
    const dt = Math.min(0.5, (now - last) / 1000); last = now;
    const tg = targets(scrollY);
    const k = first || reduce ? 1 : 1 - Math.pow(0.002, dt);
    mouse.sx += (mouse.x - mouse.sx) * 0.06; mouse.sy += (mouse.y - mouse.sy) * 0.06;
    const breathe = reduce ? 1 : 1 + 0.015 * Math.sin(now / 4000);
    const vw = innerWidth, vh = innerHeight;

    for (const key in layers) {
      const c = cur[key], t = tg[key] || { o: 0, x: c.x, y: c.y, s: c.s };
      c.o += (t.o - c.o) * k; c.x += (t.x - c.x) * k; c.y += (t.y - c.y) * k; c.s += (t.s - c.s) * k;
      const L = layers[key];
      if (c.o < 0.002) { if (L.vis !== false) { L.el.style.visibility = "hidden"; L.vis = false; } continue; }
      if (L.vis !== true) { L.el.style.visibility = "visible"; L.vis = true; }
      const s = Math.max(1, c.s * breathe * 1.03);
      const W = W0 * s, H = H0 * s;
      // leva o ponto de foco para o centro, sem nunca mostrar borda
      let left = vw / 2 - (c.x / 100 - mouse.sx * 0.03) * W;
      let top = vh / 2 - (c.y / 100 - mouse.sy * 0.03) * H;
      left = Math.min(0, Math.max(vw - W, left));
      top = Math.min(0, Math.max(vh - H, top));
      L.el.style.opacity = c.o.toFixed(3);
      L.el.style.transform = `translate3d(${left.toFixed(1)}px,${top.toFixed(1)}px,0) scale(${s.toFixed(4)})`;
    }
    first = false;
    requestAnimationFrame(frame);
  }

  /* ---------- partículas douradas sobre as fotos ---------- */
  const cv = document.getElementById("motes"), cx = cv.getContext("2d");
  const motes = Array.from({ length: small ? 45 : 90 }, () => ({
    x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 2.2, v: 0.01 + Math.random() * 0.03, p: Math.random() * 6.28,
  }));
  function sizeCv() { const d = Math.min(devicePixelRatio, 2); cv.width = innerWidth * d; cv.height = innerHeight * d; cx.setTransform(d, 0, 0, d, 0, 0); }
  function motesFrame(now) {
    cx.clearRect(0, 0, innerWidth, innerHeight);
    cx.globalCompositeOperation = "lighter";
    const t = now / 1000;
    motes.forEach(m => {
      m.y -= m.v / 60; if (m.y < -0.05) { m.y = 1.05; m.x = Math.random(); }
      const x = (m.x + Math.sin(t * 0.4 + m.p) * 0.01 - mouse.sx * 0.02 * m.r) * innerWidth, y = m.y * innerHeight;
      const a = 0.35 + 0.35 * Math.sin(t * 1.5 + m.p);
      const g = cx.createRadialGradient(x, y, 0, x, y, m.r * 4);
      g.addColorStop(0, `rgba(255,224,140,${a})`); g.addColorStop(1, "rgba(255,200,90,0)");
      cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, m.r * 4, 0, 6.283); cx.fill();
    });
    requestAnimationFrame(motesFrame);
  }

  /* ---------- início ---------- */
  size(); sizeCv(); computeAnchors();
  let rt;
  addEventListener("resize", () => { size(); sizeCv(); clearTimeout(rt); rt = setTimeout(computeAnchors, 150); });
  addEventListener("load", computeAnchors);
  document.fonts && document.fonts.ready.then(computeAnchors);

  let done = 0;
  loads.forEach(p => p.then(() => window.agroProgress && window.agroProgress(++done / loads.length)));
  Promise.all(loads).then(() => {
    requestAnimationFrame(frame);
    if (!reduce) requestAnimationFrame(motesFrame);
    requestAnimationFrame(() => window.agroLoaded && window.agroLoaded());
  });
})();
