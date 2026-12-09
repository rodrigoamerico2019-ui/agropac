/* AGROPAC — plano-sequência fotográfico guiado pelo scroll
   Cada seção tem um enquadramento inicial e final sobre uma foto real; a câmera nunca para.
   Na divisa entre seções as fotos se fundem enquanto as duas seguem em movimento,
   com um brilho de sol que costura a passagem. */
(function () {
  const stage = document.getElementById("stage");
  const small = Math.max(innerWidth, innerHeight) * Math.min(devicePixelRatio, 2) <= 1100;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const AR = 1672 / 941;

  // fotos + posição do sol (em % da imagem)
  const PHOTOS = {
    soja:          { src: "campo-soja",         sun: [28, 38.5] },
    aerea:         { src: "aerea-por-do-sol",   sun: [15.4, 24.7], video: "aerea-drone" },
    colheitadeira: { src: "colheitadeira",      sun: [33.8, 17.5], video: "colheitadeira" },
    silos:         { src: "silos-graos",        sun: [6.5, 46] },
    caminhao:      { src: "logistica-caminhao", sun: [14, 45], video: "logistica-caminhao" },
  };
  // [foto, x0, y0, zoom0, x1, y1, zoom1] — enquadramento ao entrar e ao sair da seção
  const SHOTS = {
    hero:            ["soja",          48, 52, 1.04,  40, 56, 1.14],
    about:           ["aerea",         70, 40, 1.06,  58, 46, 1.16],
    journey:         ["aerea",         50, 56, 1.18,  36, 66, 1.34],
    plantio:         ["soja",          32, 66, 1.32,  20, 76, 1.55],
    desenvolvimento: ["aerea",         30, 76, 1.48,  16, 86, 1.72],
    colheita:        ["colheitadeira", 50, 46, 1.06,  62, 62, 1.28],
    qualidade:       ["silos",         70, 40, 1.24,  80, 48, 1.6],
    logistica:       ["caminhao",      64, 56, 1.1,   78, 60, 1.3],
    resultados:      ["aerea",         40, 30, 1.02,  60, 38, 1.12],
    why:             ["caminhao",      36, 44, 1.06,  46, 40, 1.16],
    contact:         ["colheitadeira", 42, 34, 1.04,  34, 22, 1.16],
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
    // vídeo em loop por cima da foto (a foto serve de capa enquanto o vídeo carrega)
    let video = null;
    if (p.video && !reduce) {
      video = document.createElement("video");
      video.muted = true; video.loop = true; video.playsInline = true;
      video.setAttribute("muted", ""); video.setAttribute("playsinline", "");
      video.preload = "metadata";
      video.poster = img.src;
      video.src = `assets/video/${p.video}${small ? "-540" : ""}.mp4`;
      video.addEventListener("playing", () => el.classList.add("has-video"), { once: true });
    }
    const flare = document.createElement("i");
    flare.className = "flare";
    flare.style.left = p.sun[0] + "%"; flare.style.top = p.sun[1] + "%";
    el.append(img);
    if (video) el.append(video);
    el.append(flare);
    stage.appendChild(el);
    layers[key] = { el, video };
    return img.decode ? img.decode().catch(() => {}) : Promise.resolve();
  });
  const glow = document.createElement("div");
  glow.className = "glow";
  stage.appendChild(glow);

  /* ---------- linha do tempo ---------- */
  // cada seção ocupa o trecho de scroll em que ela cruza o meio da tela
  let secs = [], T = 300;
  function computeAnchors() {
    const vh = innerHeight;
    T = vh * 0.45;                                   // meia-duração da fusão entre seções
    secs = [...document.querySelectorAll("[data-scene]")]
      .map(el => {
        const r = el.getBoundingClientRect(), top = r.top + scrollY;
        return { a: top - vh * 0.5, b: top + r.height - vh * 0.5, s: SHOTS[el.dataset.scene] };
      })
      .filter(x => x.s).sort((p, q) => p.a - q.a);
    for (let i = 0; i < secs.length - 1; i++) secs[i].b = secs[i + 1].a;   // trechos contíguos
  }

  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;
  // posição da câmera na seção (u pode passar de 0..1: a câmera continua andando durante a fusão)
  function cam(sec, y) {
    const S = sec.s, u = (y - sec.a) / Math.max(1, sec.b - sec.a);
    const e = u < 0 || u > 1 ? u : u * u * (3 - 2 * u) * 0.35 + u * 0.65;   // leve aceleração no meio
    return { x: lerp(S[1], S[4], e), y: lerp(S[2], S[5], e), s: lerp(S[3], S[6], e) };
  }

  function targets(y) {
    const out = {};
    let i = secs.findIndex(s => y < s.b);
    if (i < 0) i = secs.length - 1;
    const sec = secs[i];
    // fusão com a seção anterior ou com a próxima?
    let A, B, t;
    if (i < secs.length - 1 && y > sec.b - T) { A = sec; B = secs[i + 1]; t = ss(sec.b - T, sec.b + T, y); }
    else if (i > 0 && y < sec.a + T) { A = secs[i - 1]; B = sec; t = ss(sec.a - T, sec.a + T, y); }
    if (!A) { out[sec.s[0]] = { o: 1, ...cam(sec, y) }; return { out, flash: 0 }; }
    const ca = cam(A, y), cb = cam(B, y);
    if (A.s[0] === B.s[0]) {
      out[A.s[0]] = { o: 1, x: lerp(ca.x, cb.x, t), y: lerp(ca.y, cb.y, t), s: lerp(ca.s, cb.s, t) };
      return { out, flash: 0 };
    }
    out[A.s[0]] = { o: 1 - t, ...ca };
    out[B.s[0]] = { o: t, ...cb };
    return { out, flash: Math.sin(Math.PI * t) };
  }

  /* ---------- render ---------- */
  const cur = {};
  Object.keys(PHOTOS).forEach(k => (cur[k] = { o: 0, x: 50, y: 50, s: 1.1 }));
  let flash = 0;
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
    const k = first || reduce ? 1 : 1 - Math.pow(0.03, dt);      // inércia suave da câmera
    mouse.sx += (mouse.x - mouse.sx) * 0.04; mouse.sy += (mouse.y - mouse.sy) * 0.04;
    const breathe = reduce ? 1 : 1 + 0.012 * Math.sin(now / 4500);
    const vw = innerWidth, vh = innerHeight;
    flash += (tg.flash - flash) * k;
    glow.style.opacity = (flash * 0.55).toFixed(3);

    for (const key in layers) {
      const c = cur[key], t = tg.out[key];
      if (t) { c.o += (t.o - c.o) * k; c.x += (t.x - c.x) * k; c.y += (t.y - c.y) * k; c.s += (t.s - c.s) * k; }
      else c.o += (0 - c.o) * k;
      const L = layers[key];
      if (c.o < 0.002) {
        if (L.vis !== false) { L.el.style.visibility = "hidden"; L.vis = false; if (L.video) L.video.pause(); }
        continue;
      }
      if (L.vis !== true) {
        L.el.style.visibility = "visible"; L.vis = true;
        if (L.video) { L.video.preload = "auto"; const pr = L.video.play(); pr && pr.catch(() => {}); }
      }
      const s = Math.max(1, c.s * breathe * 1.03);
      const W = W0 * s, H = H0 * s;
      // leva o ponto de foco para o centro, sem nunca mostrar borda
      let left = vw / 2 - (c.x / 100 - mouse.sx * 0.025) * W;
      let top = vh / 2 - (c.y / 100 - mouse.sy * 0.025) * H;
      left = Math.min(0, Math.max(vw - W, left));
      top = Math.min(0, Math.max(vh - H, top));
      L.el.style.opacity = c.o.toFixed(3);
      L.el.style.transform = `translate3d(${left.toFixed(1)}px,${top.toFixed(1)}px,0) scale(${s.toFixed(4)})`;
    }
    first = false;
    requestAnimationFrame(frame);
  }

  /* ---------- rolagem suave com inércia (desktop) ---------- */
  if (window.Lenis && !reduce && matchMedia("(hover:hover) and (pointer:fine)").matches) {
    const lenis = new Lenis({ lerp: 0.075, wheelMultiplier: 0.9, anchors: { offset: 0 } });
    (function raf(t) { lenis.raf(t); requestAnimationFrame(raf); })(performance.now());
    window.agroLenis = lenis;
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
