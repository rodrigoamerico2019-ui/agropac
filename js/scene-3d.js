/* AGROPAC — cena 3D: lavoura procedural com câmera guiada pelo scroll */
import * as THREE from "three";

const isMobile = matchMedia("(max-width: 768px), (pointer: coarse)").matches;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const canvas = document.getElementById("scene");
const progress = p => window.agroProgress && window.agroProgress(p);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: "high-performance" });
} catch (e) {
  document.body.classList.add("no-webgl");
  window.agroLoaded && window.agroLoaded();
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(isMobile ? 62 : 52, innerWidth / innerHeight, 0.1, 4000);

/* ---------- utilidades ---------- */
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/* Relevo: corredor de lavoura plano no centro, colinas ao redor */
function H(x, z) {
  const k = ss(26, 120, Math.abs(x));
  const gentle = 0.9 * Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.03) + 0.7 * Math.sin(z * 0.021 + x * 0.01);
  const hills = 16 * Math.sin(x * 0.006 + 0.4) * Math.sin(z * 0.0045 + 1.1) + 7 * Math.sin(x * 0.013 - z * 0.009) + 4;
  return gentle + k * hills;
}
/* Zonas da jornada ao longo do corredor (z decrescente) */
function zone(x, z) {
  const sp = ss(8, 14, z) * (1 - ss(56, 64, z));                 // plantio: solo + brotos
  const gold = (1 - ss(-45, -35, z)) * ss(-195, -185, z);         // lavoura madura
  const harvested = gold * (1 - ss(-11, -9, x)) * (1 - ss(-95, -85, z)); // faixa já colhida
  const late = 1 - ss(-200, -190, z);
  return { sp, gold, harvested, late };
}

/* ---------- uniforms compartilhados ---------- */
const U = {
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(-0.25, 0.06, -1).normalize() },
  uSunCol: { value: new THREE.Color(1.0, 0.78, 0.45) },
  uFog: { value: new THREE.Color(0.99, 0.8, 0.52) },
  uFogD: { value: 0.0032 },
  uTop: { value: new THREE.Color(0.2, 0.3, 0.42) },
  uMid: { value: new THREE.Color(0.95, 0.68, 0.4) },
  uPR: { value: renderer.getPixelRatio() },
};
const SST = `float sst(float a, float b, float x){ float t = clamp((x-a)/(b-a),0.,1.); return t*t*(3.-2.*t); }`;
const COMMON = /* glsl */`
  uniform vec3 uFog; uniform float uFogD; uniform vec3 uSun; uniform vec3 uSunCol;
  float sst(float a, float b, float x){ float t = clamp((x-a)/(b-a),0.,1.); return t*t*(3.-2.*t); }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  vec3 applyFog(vec3 col, vec3 wp){
    vec3 v = wp - cameraPosition; float d = length(v);
    float f = 1.0 - exp(-pow(uFogD*d, 2.0));
    float s = max(dot(v/d, uSun), 0.0);
    vec3 fc = uFog + uSunCol * pow(s, 8.0) * 0.45;
    return mix(col, fc, clamp(f, 0., 1.));
  }`;

/* ---------- Céu ---------- */
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(3000, 48, 24),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: U,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `${COMMON}
      uniform vec3 uTop; uniform vec3 uMid; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float h = d.y;
        vec3 col = mix(uFog, uMid, sst(0.0, 0.18, h));
        col = mix(col, uTop, sst(0.12, 0.75, h));
        float s = max(dot(d, uSun), 0.0);
        col += uSunCol * (pow(s, 8.0) * 0.45 + pow(s, 64.0) * 0.55);
        col += vec3(1.0, 0.95, 0.8) * smoothstep(0.9990, 0.9994, s) * 1.2;
        // nuvens finas em faixas
        float c = sin(d.x*14. + d.z*5.) * sin(d.z*9. - d.x*3.) ;
        col = mix(col, col*1.08 + vec3(0.04,0.02,0.0), sst(0.4, 0.9, c) * sst(0.05, 0.2, h) * (1.-sst(0.3,0.5,h)) * 0.6);
        gl_FragColor = vec4(col, 1.0);
      }`,
  })
);
scene.add(sky);
progress(0.15);

/* ---------- Terreno ---------- */
const tGeo = new THREE.PlaneGeometry(1800, 1800, isMobile ? 180 : 260, isMobile ? 180 : 260);
tGeo.rotateX(-Math.PI / 2);
tGeo.translate(0, 0, -250);
{
  const p = tGeo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, H(p.getX(i), p.getZ(i)));
  tGeo.computeVertexNormals();
}
const terrain = new THREE.Mesh(tGeo, new THREE.ShaderMaterial({
  uniforms: U,
  vertexShader: `varying vec3 vW; varying vec3 vN;
    void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; vN = normal; gl_Position = projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `${COMMON}
    varying vec3 vW; varying vec3 vN;
    void main(){
      vec2 p = vW.xz;
      // --- talhões ao redor (padrão de lavoura) ---
      vec2 g = (p + vec2(17., 9.)) / vec2(110., 85.);
      vec2 cell = floor(g); vec2 lc = fract(g);
      float h1 = hash(cell), h2 = hash(cell + 3.1);
      float ang = h1 < .5 ? 0. : (h1 < .8 ? 1.5708 : .6);
      float coord = dot(p, vec2(cos(ang), sin(ang))) / 1.4;
      float rowAmt = 1. - sst(.25, .9, fwidth(coord));
      float r = mix(.5, .5 + .5*sin(coord*6.2831), rowAmt);
      vec3 a1, a2;
      if (h2 < .42)      { a1 = vec3(.16,.36,.13); a2 = vec3(.33,.55,.2); }
      else if (h2 < .68) { a1 = vec3(.6,.45,.14); a2 = vec3(.86,.68,.27); }
      else if (h2 < .85) { a1 = vec3(.11,.27,.12); a2 = vec3(.2,.38,.16); }
      else               { a1 = vec3(.3,.2,.12);  a2 = vec3(.43,.3,.18); }
      vec3 col = mix(a1, a2, r) * (.92 + .16*h1);
      float edge = min(min(lc.x, 1.-lc.x), min(lc.y, 1.-lc.y));
      col = mix(vec3(.1,.19,.09), col, sst(.004, .012, edge));
      // --- corredor central da jornada ---
      float cor = 1. - sst(23., 25., abs(p.x));
      float z = p.y, x = p.x;
      float sp = sst(8.,14.,z) * (1.-sst(56.,64.,z));
      float gold = (1.-sst(-45.,-35.,z)) * sst(-195.,-185.,z);
      float harv = gold * (1.-sst(-11.,-9.,x)) * (1.-sst(-95.,-85.,z));
      float late = 1. - sst(-200.,-190.,z);
      float fur = .5 + .5*sin(x/.62*6.2831 + 2.);
      float furA = 1. - sst(.25, .9, fwidth(x/.62));
      fur = mix(.5, fur, furA);
      vec3 soil = vec3(.3,.2,.12) * (.75 + .4*fur);
      vec3 crop = mix(vec3(.2,.42,.15), vec3(.78,.6,.24), gold*.92 + late*.12) * (.85 + .3*fur);
      float dens = clamp(1. - sp*.85 - harv*.55, 0., 1.);
      vec3 corCol = mix(soil, crop, dens*.88);
      col = mix(col, corCol, cor);
      // estrada de terra para a logística
      float road = sst(25.4, 26., x) * (1.-sst(28.6, 29.2, x));
      col = mix(col, vec3(.55,.44,.31), road);
      // luz
      float dif = max(dot(normalize(vN), uSun), 0.);
      col *= .55 + .7*dif;
      col = mix(col, col*uSunCol*1.25, .35);
      gl_FragColor = vec4(applyFog(col, vW), 1.);
    }`,
}));
scene.add(terrain);
progress(0.35);

/* ---------- Plantas (instanciadas, com vento) ---------- */
{
  const base = new THREE.BufferGeometry();
  base.setAttribute("position", new THREE.Float32BufferAttribute([
    -.5, 0, 0, .5, 0, 0, -.4, .33, 0, .4, .33, 0, -.25, .66, 0, .25, .66, 0, 0, 1, 0], 3));
  base.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(base.index);
  geo.setAttribute("position", base.attributes.position);

  const N = isMobile ? 45000 : 120000;
  const off = new Float32Array(N * 3), par = new Float32Array(N * 4);
  let n = 0;
  for (let i = 0; i < N; i++) {
    const row = Math.floor(rnd() * 72);
    const x = -22 + row * 0.62 + (rnd() - .5) * .14;
    const z = -330 + rnd() * 475;
    const zn = zone(x, z);
    if (zn.sp > .5 && rnd() < .5) continue;
    if (zn.harvested > .5 && rnd() < .35) continue;
    const hero = ss(60, 80, z) * 0.25;
    const hgt = (0.85 + rnd() * 0.45 + hero) * (1 - zn.sp * .8) * (1 - zn.harvested * .82);
    const wid = (zn.sp > .5 ? 0.17 : 0.11) + rnd() * 0.07;
    const ripe = Math.min(1, zn.gold * (0.82 + rnd() * .18) + zn.late * .15 + rnd() * .06);
    off[n * 3] = x; off[n * 3 + 1] = H(x, z) - 0.03; off[n * 3 + 2] = z;
    par[n * 4] = hgt; par[n * 4 + 1] = wid; par[n * 4 + 2] = rnd() * Math.PI * 2; par[n * 4 + 3] = ripe;
    n++;
  }
  geo.setAttribute("aOffset", new THREE.InstancedBufferAttribute(off.subarray(0, n * 3), 3));
  geo.setAttribute("aParams", new THREE.InstancedBufferAttribute(par.subarray(0, n * 4), 4));
  geo.instanceCount = n;

  const crops = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: U,
    vertexShader: `uniform float uTime; attribute vec3 aOffset; attribute vec4 aParams;
      varying float vT; varying float vRipe; varying vec3 vW;
      void main(){
        float t = position.y, hgt = aParams.x;
        vec3 l = vec3(position.x * aParams.y, t * hgt, 0.);
        l.z += t*t*.22*hgt;
        float c = cos(aParams.z), s = sin(aParams.z);
        l = vec3(c*l.x + s*l.z, l.y, -s*l.x + c*l.z);
        float wave = sin(uTime*1.7 + aOffset.x*.35 + aOffset.z*.22) + .5*sin(uTime*3.1 + aOffset.z*.9 + aOffset.x);
        float gust = .5 + .5*sin(uTime*.6 + aOffset.z*.05 - aOffset.x*.02);
        float k = t*t*hgt*(.5 + gust);
        l.x += wave*.13*k; l.z += wave*.07*k;
        vec3 w = aOffset + l;
        vT = t; vRipe = aParams.w; vW = w;
        gl_Position = projectionMatrix*viewMatrix*vec4(w,1.);
      }`,
    fragmentShader: `${COMMON}
      varying float vT; varying float vRipe; varying vec3 vW;
      void main(){
        vec3 g = mix(vec3(.07,.2,.08), vec3(.45,.68,.24), vT);
        vec3 y = mix(vec3(.36,.26,.08), vec3(.96,.78,.34), vT);
        vec3 col = mix(g, y, vRipe);
        col *= .7 + .45*vT;
        col = mix(col, col*uSunCol*1.35, .35);
        // brilho de contraluz nas pontas
        vec3 v = normalize(vW - cameraPosition);
        col += uSunCol * pow(max(dot(v, uSun), 0.), 6.) * vT * vT * .35;
        gl_FragColor = vec4(applyFog(col, vW), 1.);
      }`,
  }));
  crops.frustumCulled = false;
  scene.add(crops);
}
progress(0.6);

/* ---------- Luzes para objetos sólidos ---------- */
const hemi = new THREE.HemisphereLight(0xffe2b0, 0x2b4a22, 1.4);
const sunLight = new THREE.DirectionalLight(0xffd59a, 2.6);
scene.add(hemi, sunLight);
scene.fog = new THREE.FogExp2(U.uFog.value, U.uFogD.value);
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .6, metalness: .1, ...o });

/* ---------- Silos (logística) ---------- */
{
  const c = document.createElement("canvas"); c.width = 64; c.height = 256;
  const x = c.getContext("2d");
  const gr = x.createLinearGradient(0, 0, 64, 0);
  gr.addColorStop(0, "#9ea39c"); gr.addColorStop(.5, "#eef0ea"); gr.addColorStop(1, "#b5b9b2");
  x.fillStyle = gr; x.fillRect(0, 0, 64, 256);
  x.fillStyle = "rgba(60,64,60,.35)";
  for (let y = 0; y < 256; y += 8) x.fillRect(0, y, 64, 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(6, 1);
  const siloMat = new THREE.MeshStandardMaterial({ map: tex, metalness: .35, roughness: .4 });
  const roofMat = mat(0xc9ccc6, { metalness: .4, roughness: .35 });
  const g = new THREE.Group();
  const baseY = Math.max(H(36, -285), H(58, -285), H(36, -312), H(58, -312));
  const pad = new THREE.Mesh(new THREE.BoxGeometry(28, 1.2, 34), mat(0x8d8a7e));
  pad.position.set(47, baseY - .3, -298); g.add(pad);
  [[41, -291, 4.2, 17], [51.5, -291, 4.2, 17], [41, -304, 4.2, 17], [51.5, -304, 4.2, 17], [58, -297.5, 2.8, 11]].forEach(([sx, sz, r, h]) => {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 40, 1, true), siloMat);
    body.position.set(sx, baseY + h / 2, sz);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(r * 1.04, r * .7, 40), roofMat);
    roof.position.set(sx, baseY + h + r * .35, sz);
    g.add(body, roof);
  });
  const tower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 30, 2.6), mat(0xe3e1d8));
  tower.position.set(46.2, baseY + 15, -297.5);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 4), mat(0x183c2b));
  cap.position.set(46.2, baseY + 31, -297.5);
  g.add(tower, cap);
  [[41, -291], [51.5, -291], [41, -304], [51.5, -304]].forEach(([sx, sz]) => {
    const dx = sx - 46.2, dz = sz + 297.5, len = Math.hypot(dx, dz, 8);
    const belt = new THREE.Mesh(new THREE.BoxGeometry(.6, .6, len), mat(0x9a9d96));
    belt.position.set(46.2 + dx / 2, baseY + 25, -297.5 + dz / 2);
    belt.lookAt(sx, baseY + 21, sz);
    g.add(belt);
  });
  scene.add(g);
}

/* ---------- Caminhão (logística) ---------- */
const truck = new THREE.Group();
{
  const white = mat(0xf2f0ea, { roughness: .35 }), dark = mat(0x1d211e, { roughness: .8 });
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.6, 2.4), white); cab.position.set(0, 1.9, -5.2);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1, .1), mat(0x24313a, { metalness: .6, roughness: .2 })); glass.position.set(0, 2.5, -6.42);
  const trailer = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3, 9), white); trailer.position.set(0, 2.2, 0.8);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.62, .35, 9), mat(0x183c2b)); stripe.position.set(0, 1.4, .8);
  const stripe2 = new THREE.Mesh(new THREE.BoxGeometry(2.63, .15, 9), mat(0xd9aa28, { metalness: .4 })); stripe2.position.set(0, 1.75, .8);
  truck.add(cab, glass, trailer, stripe, stripe2);
  const wg = new THREE.CylinderGeometry(.55, .55, .5, 16); wg.rotateZ(Math.PI / 2);
  [-5.2, -1.5, 3, 4.4].forEach(z => [-1.15, 1.15].forEach(x => { const w = new THREE.Mesh(wg, dark); w.position.set(x, .55, z); truck.add(w); }));
  scene.add(truck);
}

/* ---------- Colheitadeira ---------- */
const harvester = new THREE.Group();
{
  const green = mat(0x2f6b2a, { roughness: .45 }), gold = mat(0xd9aa28, { metalness: .3, roughness: .4 }), dark = mat(0x1b1f1c);
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3, 6), green); body.position.y = 2.6;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 2), mat(0x2b3a40, { metalness: .5, roughness: .15 })); cab.position.set(0, 4.7, -1.8);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.5, .2, 2.3), green); roof.position.set(0, 5.6, -1.8);
  const header = new THREE.Mesh(new THREE.BoxGeometry(9, .8, 1.4), gold); header.position.set(0, 1, -4.2);
  const reel = new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, 8.6, 10), mat(0xe8c44e)); reel.rotation.z = Math.PI / 2; reel.position.set(0, 1.9, -4.4);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(.22, .22, 5.5, 8), green); pipe.rotation.z = Math.PI / 2.3; pipe.position.set(3.6, 4.6, .5);
  const wg = new THREE.CylinderGeometry(1.1, 1.1, .7, 16); wg.rotateZ(Math.PI / 2);
  [[-1.9, -1.3], [1.9, -1.3]].forEach(([x, z]) => { const w = new THREE.Mesh(wg, dark); w.position.set(x, 1.1, z); harvester.add(w); });
  const wg2 = new THREE.CylinderGeometry(.7, .7, .5, 14); wg2.rotateZ(Math.PI / 2);
  [[-1.7, 2.2], [1.7, 2.2]].forEach(([x, z]) => { const w = new THREE.Mesh(wg2, dark); w.position.set(x, .7, z); harvester.add(w); });
  harvester.add(body, cab, roof, header, reel, pipe);
  harvester.userData.reel = reel;
  scene.add(harvester);
}

/* ---------- Poeira da colheita ---------- */
const dustOrigin = { value: new THREE.Vector3() };
{
  const n = 260, pos = new Float32Array(n * 3), sd = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { sd[i * 3] = rnd(); sd[i * 3 + 1] = rnd(); sd[i * 3 + 2] = rnd(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(sd, 3));
  const dust = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { ...U, uOrigin: dustOrigin },
    vertexShader: `${SST} uniform float uTime; uniform float uPR; uniform vec3 uOrigin; attribute vec3 aSeed; varying float vA;
      void main(){
        float life = fract(uTime*.28 + aSeed.x);
        vec3 p = uOrigin + vec3((aSeed.y-.5)*9.*life + 1.5, .8 + life*6.*aSeed.z + life*2., 2.5 + life*14.);
        vec4 mv = viewMatrix*vec4(p,1.);
        gl_PointSize = (30. + 60.*life) * uPR * (12. / -mv.z);
        vA = (1.-life) * sst(0., .1, life) * .35;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `${COMMON} varying float vA;
      void main(){ float d = length(gl_PointCoord-.5); float a = (1.-sst(.1,.5,d))*vA; gl_FragColor = vec4(vec3(.86,.72,.48), a); }`,
  }));
  dust.frustumCulled = false;
  scene.add(dust);
}

/* ---------- Partículas douradas (pólen) ---------- */
{
  const n = isMobile ? 700 : 1600, pos = new Float32Array(n * 3), sd = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos[i * 3] = rnd() * 90; pos[i * 3 + 1] = rnd() * 36; pos[i * 3 + 2] = rnd() * 90; sd[i] = rnd(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(sd, 1));
  const pollen = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
    vertexShader: `${SST} uniform float uTime; uniform float uPR; attribute float aSeed; varying float vA;
      void main(){
        vec3 p = position;
        p.y += uTime * (.25 + aSeed*.5);
        p.x += sin(uTime*.4 + aSeed*30.) * 2.;
        p.z += cos(uTime*.3 + aSeed*20.) * 2.;
        vec3 box = vec3(90., 36., 90.);
        p = mod(p - cameraPosition + box*.5, box) - box*.5 + cameraPosition;
        vec4 mv = viewMatrix*vec4(p,1.);
        float d = -mv.z;
        gl_PointSize = (1.5 + aSeed*3.) * uPR * (40. / max(d, 1.));
        vA = (1. - sst(20., 45., d)) * sst(.5, 3., d) * (.4 + .6*sin(uTime*2. + aSeed*40.)*.5 + .3);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `varying float vA;
      void main(){ float d = length(gl_PointCoord-.5); float a = pow(1.-clamp(d*2.,0.,1.), 2.) * vA; gl_FragColor = vec4(1., .86, .5, a); }`,
  }));
  pollen.frustumCulled = false;
  scene.add(pollen);
}
progress(0.85);

/* ---------- Roteiro de câmera por seção ---------- */
// [x, alturaAcimaDoSolo, z,  lookX, lookAltura, lookZ,  elevaçãoDoSol, calor(0 dia → 1 dourado)]
const SHOTS = {
  hero:            [0, 1.7, 118, 2, 1.6, 20, .045, 1],
  about:           [-10, 5, 96, 6, 0, 40, .07, .9],
  journey:         [0, 13, 82, 0, 0, 0, .1, .75],
  plantio:         [3, 1.5, 42, 6, -.6, 27, .14, .6],
  desenvolvimento: [-4, 1.5, -6, 7, .9, -30, .18, .45],
  colheita:        [8, 8, -76, -8, 1, -118, .2, .4],
  qualidade:       [3, 2.1, -150, -3, 1.1, -172, .16, .5],
  logistica:       [12, 13, -232, 46, 7, -298, .12, .65],
  resultados:      [0, 58, -168, 0, 0, -430, .08, .8],
  why:             [-34, 85, -120, 0, 0, -420, .06, .9],
  contact:         [0, 26, -330, 0, 12, -720, .025, 1],
};
let anchors = [];
function computeAnchors() {
  const max = document.documentElement.scrollHeight - innerHeight;
  anchors = [...document.querySelectorAll("[data-scene]")]
    .map(el => {
      const r = el.getBoundingClientRect();
      const y = r.top + scrollY + Math.min(r.height, innerHeight * 1.2) / 2 - innerHeight / 2;
      return { y: Math.max(0, Math.min(max, y)), s: SHOTS[el.dataset.scene] };
    })
    .filter(a => a.s)
    .sort((a, b) => a.y - b.y);
  anchors[0].y = 0;
}
function shotAt(y) {
  if (y <= anchors[0].y) return anchors[0].s.slice();
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i], b = anchors[i + 1];
    if (y <= b.y) {
      const t = ss(0, 1, (y - a.y) / Math.max(1, b.y - a.y));
      return a.s.map((v, k) => lerp(v, b.s[k], t));
    }
  }
  return anchors[anchors.length - 1].s.slice();
}

const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const tPos = new THREE.Vector3(), tLook = new THREE.Vector3();
const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
addEventListener("pointermove", e => { mouse.x = e.clientX / innerWidth - .5; mouse.y = e.clientY / innerHeight - .5; }, { passive: true });

const topDay = new THREE.Color(0.3, 0.48, 0.66), topWarm = new THREE.Color(0.17, 0.25, 0.37);
const midDay = new THREE.Color(0.86, 0.78, 0.6), midWarm = new THREE.Color(0.96, 0.64, 0.36);
const fogDay = new THREE.Color(0.9, 0.86, 0.7), fogWarm = new THREE.Color(1.0, 0.79, 0.5);
const sunDay = new THREE.Color(1.0, 0.92, 0.75), sunWarm = new THREE.Color(1.0, 0.72, 0.38);

function target(s) {
  tPos.set(s[0], 0, s[2]); tPos.y = H(s[0], s[2]) + s[1];
  tLook.set(s[3], 0, s[5]); tLook.y = H(s[3], s[5]) + s[4];
  // garante que a câmera nunca entre no chão
  tPos.y = Math.max(tPos.y, H(tPos.x, tPos.z) + 1.1);
}
function applyLight(s) {
  const e = s[6], w = s[7];
  U.uSun.value.set(-0.28, e, -1).normalize();
  U.uTop.value.copy(topDay).lerp(topWarm, w);
  U.uMid.value.copy(midDay).lerp(midWarm, w);
  U.uFog.value.copy(fogDay).lerp(fogWarm, w);
  U.uSunCol.value.copy(sunDay).lerp(sunWarm, w);
  sunLight.position.copy(U.uSun.value).multiplyScalar(500).add(camPos);
  sunLight.target.position.copy(camPos);
  sunLight.color.copy(U.uSunCol.value);
  scene.fog.color.copy(U.uFog.value);
  // menos névoa nas tomadas aéreas para revelar o mosaico de lavouras
  const alt = Math.max(0, camPos.y - H(camPos.x, camPos.z));
  U.uFogD.value = 0.0032 / (1 + alt * 0.025);
  scene.fog.density = U.uFogD.value;
}

computeAnchors();
{ const s = shotAt(scrollY); target(s); camPos.copy(tPos); camLook.copy(tLook); applyLight(s); }

let resizeT;
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  clearTimeout(resizeT); resizeT = setTimeout(computeAnchors, 150);
});
document.fonts && document.fonts.ready.then(computeAnchors);
addEventListener("load", computeAnchors);

/* ---------- Loop ---------- */
const clock = new THREE.Clock();
let first = true;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  U.uTime.value = reduceMotion ? 0 : t;

  const s = shotAt(scrollY);
  target(s);
  mouse.sx += (mouse.x - mouse.sx) * 0.05; mouse.sy += (mouse.y - mouse.sy) * 0.05;
  const k = reduceMotion ? 1 : 1 - Math.pow(0.0015, dt);   // amortecimento suave
  camPos.lerp(tPos, k); camLook.lerp(tLook, k);
  const bob = reduceMotion ? 0 : Math.sin(t * 0.6) * 0.06;
  camera.position.set(camPos.x + mouse.sx * 1.2, camPos.y + bob - mouse.sy * 0.5, camPos.z);
  camera.lookAt(camLook.x + mouse.sx * 4, camLook.y - mouse.sy * 2, camLook.z);
  applyLight(s);
  sky.position.copy(camera.position);

  // colheitadeira avançando pela lavoura dourada
  const hz = -95 - ((t * 1.6) % 90);
  harvester.position.set(-8.6, H(-8.6, hz), hz);
  harvester.userData.reel.rotation.x = t * 3;
  dustOrigin.value.copy(harvester.position);

  // caminhão rumo aos silos
  const tz = -110 - ((t * 7) % 185);
  truck.position.set(27.4, H(27.4, tz) + 0.05, tz);
  const ahead = H(27.4, tz - 4);
  truck.rotation.x = Math.atan2(ahead - H(27.4, tz + 4), 8) * 0.8;

  renderer.render(scene, camera);
  if (first) { first = false; progress(1); requestAnimationFrame(() => window.agroLoaded && window.agroLoaded()); }
  requestAnimationFrame(frame);
}
frame();
