/* Interface: idioma, revelações, contadores, cursor, menu, formulário */
(function () {
  const dict = window.AGRO_I18N;
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  document.body.classList.add("is-loading");

  /* ---------- Idioma ---------- */
  const params = new URLSearchParams(location.search);
  let lang = params.get("lang") || localStorage.getItem("agropac-lang") ||
    ((navigator.language || "pt").toLowerCase().startsWith("pt") ? "pt" : "en");
  if (!dict[lang]) lang = "pt";

  function buildMarquee() {
    const words = dict[lang].marquee;
    const track = $("#marquee");
    let html = "";
    for (let r = 0; r < 4; r++) words.forEach((w, i) => { html += `<span class="${i % 2 ? "fill" : ""}">${w}</span><span class="fill">•</span>`; });
    track.innerHTML = html;
  }

  function applyLang(next, animate) {
    lang = next;
    const t = dict[lang];
    const swap = () => {
      $$("[data-i18n]").forEach(el => { const v = t[el.dataset.i18n]; if (v != null) el.textContent = v; });
      $$("[data-i18n-html]").forEach(el => { const v = t[el.dataset.i18nHtml]; if (v != null) el.innerHTML = v; });
      document.title = t._title;
      document.documentElement.lang = lang === "pt" ? "pt-BR" : "en";
      buildMarquee();
      $$("[data-wa]").forEach(a => a.href = "https://wa.me/5566996813531?text=" + encodeURIComponent(t["c.waMsg"]));
      $$(".lang button").forEach(b => b.classList.toggle("is-active", b.dataset.lang === lang));
    };
    localStorage.setItem("agropac-lang", lang);
    if (!animate) return swap();
    const main = $("main");
    main.classList.add("i18n-swap", "i18n-fade");
    setTimeout(() => { swap(); main.classList.remove("i18n-fade"); }, 250);
  }
  $$(".lang button").forEach(b => b.addEventListener("click", () => b.dataset.lang !== lang && applyLang(b.dataset.lang, true)));
  applyLang(lang, false);
  window.agroLang = () => lang;

  /* ---------- Loader ---------- */
  window.agroLoaded = function () {
    $("#loaderBar").style.width = "100%";
    setTimeout(() => {
      $("#loader").classList.add("is-done");
      document.body.classList.remove("is-loading");
      $$(".hero .reveal, .hero .reveal-up").forEach(el => el.classList.add("is-in"));
    }, 450);
  };
  window.agroProgress = p => { $("#loaderBar").style.width = Math.round(p * 90) + "%"; };
  setTimeout(() => { if (!$("#loader").classList.contains("is-done")) window.agroLoaded(); }, 7000);

  /* ---------- Revelação no scroll ---------- */
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      e.target.classList.add("is-in");
      $$("[data-count]", e.target).forEach(countUp);
      io.unobserve(e.target);
    });
  }, { threshold: .18 });
  $$(".reveal").forEach(el => { if (!el.closest(".hero")) io.observe(el); });

  function countUp(el) {
    if (el.dataset.done) return; el.dataset.done = 1;
    const end = +el.dataset.count, suf = el.dataset.suffix || "", t0 = performance.now(), dur = 1600;
    (function tick(now) {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4);
      el.textContent = Math.round(end * e) + suf;
      if (k < 1) requestAnimationFrame(tick);
    })(t0);
  }

  /* ---------- Nav ---------- */
  const nav = $("#nav");
  const onScroll = () => nav.classList.toggle("is-scrolled", scrollY > 40);
  addEventListener("scroll", onScroll, { passive: true }); onScroll();
  $("#burger").addEventListener("click", () => nav.classList.toggle("is-open"));
  $$("#navLinks a").forEach(a => a.addEventListener("click", () => nav.classList.remove("is-open")));

  /* ---------- HUD da jornada ---------- */
  const hud = $("#hud"), fill = $("#hudFill"), steps = $$(".step"), hudItems = $$(".hud__steps li");
  function updateHud() {
    const first = steps[0].getBoundingClientRect(), last = steps[steps.length - 1].getBoundingClientRect();
    const mid = innerHeight / 2;
    const visible = first.top < mid && last.bottom > mid;
    hud.classList.toggle("is-visible", visible);
    const total = last.bottom - first.top;
    fill.style.height = Math.min(100, Math.max(0, (mid - first.top) / total * 100)) + "%";
    let active = -1;
    steps.forEach((s, i) => { const r = s.getBoundingClientRect(); if (r.top < mid && r.bottom > mid) active = i; });
    hudItems.forEach((li, i) => li.classList.toggle("is-active", i === active));
  }
  addEventListener("scroll", updateHud, { passive: true }); updateHud();

  /* ---------- Cursor + botões magnéticos + tilt ---------- */
  const cursor = $("#cursor");
  if (matchMedia("(hover:hover)").matches) {
    let cx = 0, cy = 0, tx = 0, ty = 0;
    addEventListener("mousemove", e => { tx = e.clientX; ty = e.clientY; cursor.classList.add("is-on"); });
    (function loop() { cx += (tx - cx) * .2; cy += (ty - cy) * .2; cursor.style.transform = `translate(${cx}px,${cy}px)`; requestAnimationFrame(loop); })();
    $$("a, button, .tile, input, textarea").forEach(el => {
      el.addEventListener("mouseenter", () => cursor.classList.add("is-hover"));
      el.addEventListener("mouseleave", () => cursor.classList.remove("is-hover"));
    });
    $$(".magnetic").forEach(el => {
      el.addEventListener("mousemove", e => {
        const r = el.getBoundingClientRect();
        el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .25}px,${(e.clientY - r.top - r.height / 2) * .35}px)`;
      });
      el.addEventListener("mouseleave", () => el.style.transform = "");
    });
    $$(".tilt").forEach(el => {
      el.addEventListener("mousemove", e => {
        const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
        el.style.transform = `rotateY(${x * 14}deg) rotateX(${-y * 14}deg) translateZ(10px)`;
      });
      el.addEventListener("mouseleave", () => el.style.transform = "");
    });
  }

  /* ---------- Formulário (abre e-mail) ---------- */
  $("#contactForm").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.target, t = dict[lang], note = $("#formNote");
    let ok = true;
    ["nome", "email", "mensagem"].forEach(n => {
      const el = f.elements[n], bad = !el.value.trim() || (n === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(el.value));
      el.classList.toggle("is-invalid", bad); if (bad) ok = false;
    });
    if (!ok) { note.textContent = t["f.err"]; return; }
    const v = n => f.elements[n].value.trim();
    const subject = (lang === "pt" ? "Contato pelo site — " : "Website contact — ") + v("nome");
    const body = `${t["f.name"]}: ${v("nome")}\n${t["f.company"]}: ${v("empresa")}\n${t["f.email"]}: ${v("email")}\n${t["f.phone"]}: ${v("telefone")}\n\n${v("mensagem")}`;
    note.textContent = t["f.ok"];
    location.href = `mailto:agropacagronegocios@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  });

  $("#year").textContent = new Date().getFullYear();
})();
