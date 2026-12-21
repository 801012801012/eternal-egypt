/* THE ETERNAL EGYPT — presentation engine */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const slides = $$('.chapter');
const stage = $('#stage');
const fx = $('#fx');
const hud = $('#hud');
const TOTAL = slides.length;           // intro + 17 + finale
const FIRST = 1, LAST = TOTAL - 2;     // first/last chapter index
let idx = 0, lang = 'ar', soundOn = true, autoplay = false, busy = false;
let autoTimer = null, introPlayed = false, finaleRan = false;

/* ---------- audio (synthesised, no external files) ---------- */
const Audio2 = (() => {
  let ctx = null, master = null, windGain = null, droneGain = null, started = false;
  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
    // wind: looping filtered noise
    const buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.6;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 620; bp.Q.value = 0.7;
    windGain = ctx.createGain(); windGain.gain.value = 0.0;
    src.connect(bp).connect(windGain).connect(master); src.start();
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.12;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.05;
    lfo.connect(lfoG).connect(windGain.gain); lfo.start();
    // low drone
    const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = 55;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 82.4;
    droneGain = ctx.createGain(); droneGain.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400;
    o1.connect(lp); o2.connect(lp); lp.connect(droneGain).connect(master); o1.start(); o2.start();
  }
  const now = () => ctx.currentTime;
  function env(node, a, peak, d) {
    const t = now(); node.gain.cancelScheduledValues(t);
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    node.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  return {
    start() {
      init(); if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      started = true;
      if (soundOn) { windGain.gain.linearRampToValueAtTime(0.16, now() + 2.5); droneGain.gain.linearRampToValueAtTime(0.1, now() + 4); }
    },
    mute(on) {
      if (!ctx) return;
      master.gain.linearRampToValueAtTime(on ? 0.55 : 0, now() + 0.25);
    },
    whoosh(power = 1) {
      if (!ctx || !soundOn) return;
      const src = ctx.createBufferSource();
      const buf = ctx.createBuffer(1, ctx.sampleRate * 0.9, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      src.buffer = buf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
      bp.frequency.setValueAtTime(300, now());
      bp.frequency.exponentialRampToValueAtTime(3200 * power, now() + 0.35);
      bp.frequency.exponentialRampToValueAtTime(220, now() + 0.85);
      const g = ctx.createGain(); env(g, 0.05, 0.22 * power, 0.75);
      src.connect(bp).connect(g).connect(master); src.start();
    },
    thud(vol = 0.5) {
      if (!ctx || !soundOn) return;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(140, now());
      o.frequency.exponentialRampToValueAtTime(38, now() + 0.4);
      const g = ctx.createGain(); env(g, 0.005, vol, 0.45);
      o.connect(g).connect(master); o.start(); o.stop(now() + 0.6);
    },
    chime(base = 880) {
      if (!ctx || !soundOn) return;
      [1, 1.5, 2.02, 3].forEach((m, i) => {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = base * m;
        const g = ctx.createGain(); env(g, 0.01, 0.1 / (i + 1), 1.6 + i * 0.3);
        o.connect(g).connect(master); o.start(); o.stop(now() + 2.4);
      });
    },
    chord(freqs, dur = 4, vol = 0.12) {
      if (!ctx || !soundOn) return;
      freqs.forEach(f => {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200;
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, now());
        g.gain.exponentialRampToValueAtTime(vol, now() + dur * 0.35);
        g.gain.exponentialRampToValueAtTime(0.0001, now() + dur);
        o.connect(lp).connect(g).connect(master); o.start(); o.stop(now() + dur + 0.2);
      });
    },
    stopMusic() { if (ctx) { windGain.gain.linearRampToValueAtTime(0.02, now() + 0.12); droneGain.gain.linearRampToValueAtTime(0.01, now() + 0.12); } },
    resumeAmbience() { if (ctx && soundOn) { windGain.gain.linearRampToValueAtTime(0.14, now() + 2); droneGain.gain.linearRampToValueAtTime(0.09, now() + 2); } }
  };
})();

/* ---------- transition effects ---------- */
function el(cls, parent = fx) { const d = document.createElement('div'); d.className = cls; parent.appendChild(d); return d; }
const sleep = ms => new Promise(r => setTimeout(r, reduce ? 40 : ms));

function sandBurst(amount = 260) {
  const c = $('#fxSand'); if (!c) return;
  const ctx = c.getContext('2d');
  const W = c.width = c.clientWidth, H = c.height = c.clientHeight;
  const parts = Array.from({ length: amount }, () => ({
    x: Math.random() * W, y: H * (0.6 + Math.random() * 0.6),
    vx: (Math.random() - 0.5) * 3, vy: -2 - Math.random() * 7,
    r: 1 + Math.random() * 2.6, a: 0.3 + Math.random() * 0.7, life: 1
  }));
  c.style.opacity = '1';
  let raf, t0 = performance.now();
  (function frame(t) {
    ctx.clearRect(0, 0, W, H);
    parts.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.vy += 0.08; p.vx *= 0.995; p.life -= 0.006;
      ctx.globalAlpha = Math.max(0, p.life) * p.a;
      ctx.fillStyle = p.life > 0.5 ? '#e3c268' : '#c9a97c';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
    });
    ctx.globalAlpha = 1;
    if (t - t0 < 1500) raf = requestAnimationFrame(frame); else { c.style.opacity = '0'; ctx.clearRect(0, 0, W, H); }
  })(t0);
}

function fxLayer(cls, inMs, outMs, extra) {
  const d = el('layer ' + cls);
  if (extra) extra(d);
  requestAnimationFrame(() => { d.style.transition = `opacity ${inMs}ms ease`; d.style.opacity = '1'; });
  return { out: () => new Promise(res => { d.style.transition = `opacity ${outMs}ms ease`; d.style.opacity = '0'; setTimeout(() => { d.remove(); res(); }, outMs + 60); }) };
}

async function playTransition(type) {
  if (reduce) return;
  fx.classList.remove('shake'); void fx.offsetWidth; fx.classList.add('shake');
  Audio2.whoosh(type === 'zoom' ? 1.4 : 1);
  switch (type) {
    case 'doors': {
      const l = el('door l'), r = el('door r');
      l.style.transition = r.style.transition = 'transform .5s cubic-bezier(.6,.02,.3,1)';
      requestAnimationFrame(() => { l.style.transform = 'translateX(0)'; r.style.transform = 'translateX(0)'; });
      l.style.transform = 'translateX(-101%)'; r.style.transform = 'translateX(101%)';
      await sleep(520);
      Audio2.thud(0.5);
      return async () => {
        l.style.transition = r.style.transition = 'transform .8s cubic-bezier(.22,.61,.24,1)';
        l.style.transform = 'translateX(-101%)'; r.style.transform = 'translateX(101%)';
        await sleep(820); l.remove(); r.remove();
      };
    }
    case 'columns': {
      const bars = [];
      for (let i = 0; i < 6; i++) {
        const b = el('col');
        b.style.left = (i * 16.6) + '%';
        b.style.transition = `transform .45s cubic-bezier(.5,.05,.3,1) ${i * 45}ms`;
        b.style.transform = 'translateY(-110%)';
        bars.push(b);
        requestAnimationFrame(() => { b.style.transform = 'translateY(0)'; });
      }
      await sleep(560); Audio2.thud(0.35);
      return async () => {
        bars.forEach((b, i) => { b.style.transition = `transform .7s cubic-bezier(.22,.61,.24,1) ${i * 35}ms`; b.style.transform = 'translateY(110%)'; });
        await sleep(780); bars.forEach(b => b.remove());
      };
    }
    case 'sand': { sandBurst(); const L = fxLayer('fx-dust', 420, 700); await sleep(400); return L.out; }
    case 'dust': { sandBurst(120); const L = fxLayer('fx-dust', 500, 800); await sleep(460); return L.out; }
    case 'smoke': { const L = fxLayer('fx-glow', 520, 900); await sleep(480); return L.out; }
    case 'light': { const L = fxLayer('fx-flash', 260, 700); Audio2.chime(1046); await sleep(300); return L.out; }
    case 'glow': { const L = fxLayer('fx-glow', 600, 900); Audio2.chime(659); await sleep(520); return L.out; }
    case 'river': {
      const w = el('layer wipe');
      w.style.transform = 'translateX(-120%)';
      w.style.transition = 'transform .55s cubic-bezier(.5,.05,.3,1)';
      requestAnimationFrame(() => { w.style.transform = 'translateX(0%)'; });
      await sleep(540);
      return async () => {
        w.style.transition = 'transform .8s cubic-bezier(.22,.61,.24,1)';
        w.style.transform = 'translateX(120%)';
        await sleep(820); w.remove();
      };
    }
    case 'zoom': {
      const L = fxLayer('fx-flash', 220, 520);
      stage.classList.remove('zoom-punch'); void stage.offsetWidth; stage.classList.add('zoom-punch');
      await sleep(260);
      return L.out;
    }
    case 'rotate': {
      const L = el('layer'); L.style.background = 'linear-gradient(90deg,rgba(7,6,10,.98),rgba(125,17,40,.85),rgba(7,6,10,.98))';
      L.style.transition = 'opacity .4s ease'; requestAnimationFrame(() => L.style.opacity = '1');
      await sleep(420);
      return async () => { L.style.transition = 'opacity .7s ease'; L.style.opacity = '0'; await sleep(740); L.remove(); };
    }
    default: { const L = fxLayer('fx-dust', 400, 700); await sleep(380); return L.out; }
  }
}

/* ---------- navigation ---------- */
const counter = $('#counter'), chapterName = $('#chapterName'), segs = $$('#progress i');
const prevBtn = $('#prevBtn'), nextBtn = $('#nextBtn');

function setCounter() {
  if (idx === 0) { counter.innerHTML = 'المقدمة'; chapterName.textContent = 'THE ETERNAL EGYPT'; }
  else if (idx === TOTAL - 1) { counter.innerHTML = 'الختام'; chapterName.textContent = 'THE GRAND FINALE'; }
  else { counter.innerHTML = `<b>${idx}</b> / ${LAST}`; chapterName.textContent = slides[idx].dataset.name || ''; }
  segs.forEach((s, i) => { s.classList.toggle('done', i < idx); s.classList.toggle('now', i === idx); });
  const sc = document.getElementById('skipIntro'); if (sc) sc.classList.toggle('hide', idx !== 0);
  prevBtn.disabled = idx === 0;
  nextBtn.disabled = idx === TOTAL - 1;
}

function revealChapter(node) {
  const r = node.querySelector('.reveal');
  if (!r) return;
  r.classList.remove('done'); void r.offsetWidth; r.classList.add('done');
}

async function goTo(target, opts = {}) {
  target = Math.max(0, Math.min(TOTAL - 1, target));
  if (busy || target === idx) return;
  busy = true;
  clearTimeout(autoTimer);
  const from = slides[idx], to = slides[target];
  const type = opts.type || (target >= FIRST && target <= LAST ? to.dataset.trans : (target === TOTAL - 1 ? 'glow' : 'sand'));
  const restore = await playTransition(type);

  from.classList.remove('active'); from.classList.add('leaving');
  setTimeout(() => from.classList.remove('leaving'), 1200);
  to.classList.add('active');
  idx = target;
  revealChapter(to);
  setCounter();
  if (idx === 0 && !introPlayed) startIntro();
  if (idx === TOTAL - 1) runFinale();
  else if (finaleRan) resetFinale();
  await (restore ? restore() : Promise.resolve());
  busy = false;
  if (autoplay) scheduleAuto();
}

function scheduleAuto() {
  clearTimeout(autoTimer);
  const dur = idx === TOTAL - 1 ? 99999 : (idx === 0 ? 9000 : 13000);
  segs.forEach(s => s.style.setProperty('--seg-dur', dur + 'ms'));
  autoTimer = setTimeout(() => { if (idx < TOTAL - 1) goTo(idx + 1); else setAutoplay(false); }, dur);
}

function setAutoplay(on) {
  autoplay = on;
  const b = $('#autoBtn'); b.setAttribute('aria-pressed', String(on));
  b.querySelector('span').textContent = on ? 'تشغيل تلقائي' : 'يدوي';
  if (on) scheduleAuto(); else { clearTimeout(autoTimer); $$('#progress i').forEach(s => s.style.setProperty('--seg-dur', '99999ms')); }
}

/* ---------- intro ---------- */
function startIntro() {
  const intro = $('#intro');
  intro.classList.add('play');
  introPlayed = true;
  Audio2.start();
  if (soundOn) Audio2.whoosh(0.7);
  drawIntroSand();
  setTimeout(() => Audio2.chime(523.25), 4700);
  setTimeout(() => { if (idx === 0 && autoplay) goTo(1); }, 9000);
}

function drawIntroSand() {
  const c = $('#sandCanvas'); if (!c) return;
  const ctx = c.getContext('2d');
  const W = c.width = c.clientWidth, H = c.height = c.clientHeight;
  const n = window.innerWidth < 700 ? 90 : 190;
  const parts = Array.from({ length: n }, () => ({
    x: Math.random() * W, y: Math.random() * H, r: 0.6 + Math.random() * 2.2,
    vx: 0.2 + Math.random() * 0.9, vy: -0.1 + Math.random() * 0.5, a: 0.1 + Math.random() * 0.5
  }));
  (function loop() {
    ctx.clearRect(0, 0, W, H);
    parts.forEach(p => {
      p.x += p.vx; p.y += p.vy;
      if (p.x > W + 5) p.x = -5; if (p.y < -5) p.y = H + 5; if (p.y > H + 5) p.y = -5;
      ctx.globalAlpha = p.a; ctx.fillStyle = '#e3c268';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
    });
    ctx.globalAlpha = 1;
    requestAnimationFrame(loop);
  })();
}

/* ---------- finale ---------- */
function buildSlabs() {
  const wrap = $('#slabs'); if (wrap.dataset.built) return;
  wrap.dataset.built = '1';
  const imgs = $$('.chapter[data-img]').map(s => s.dataset.img);
  const n = 17;
  for (let i = 0; i < n; i++) {
    const d = document.createElement('div');
    d.className = 'slab';
    d.style.backgroundImage = `url(${imgs[i % imgs.length]})`;
    const cols = 6, cell = i % cols, row = Math.floor(i / cols);
    d.style.left = (4 + cell * 15.5) + '%';
    d.style.top = (-14 + row * 16) + '%';
    d.style.setProperty('--d', (i * 0.13) + 's');
    d.style.setProperty('--fall', (1.25 + Math.random() * 0.5) + 's');
    wrap.appendChild(d);
  }
}

function runFinale() {
  if (finaleRan) return;
  finaleRan = true;
  const f = $('#finale');
  buildSlabs();
  Audio2.stopMusic();
  f.classList.add('run');
  setTimeout(() => Audio2.thud(0.7), 120);
  setTimeout(() => Audio2.thud(0.55), 520);
  setTimeout(() => Audio2.thud(0.6), 900);
  setTimeout(() => Audio2.thud(0.45), 1300);
  setTimeout(() => { f.classList.add('band-in'); Audio2.chime(784); }, 3400);
  setTimeout(() => { f.classList.add('band-snap'); Audio2.whoosh(1.3); Audio2.thud(0.4); }, 4600);
  setTimeout(() => { f.classList.add('open'); Audio2.chord([130.8, 196, 261.6], 7, 0.1); }, 4900);
  setTimeout(() => { f.classList.add('done'); Audio2.chime(1046); }, 7400);
  setTimeout(() => { f.classList.add('pullback'); Audio2.chord([65.4, 98, 130.8, 196, 261.6, 392], 8, 0.13); }, 12200);
  if (autoplay) setAutoplay(false);
}

function resetFinale() {
  const f = $('#finale');
  f.classList.remove('run', 'band-in', 'band-snap', 'open', 'done', 'pullback');
  finaleRan = false;
  Audio2.resumeAmbience();
}

/* ---------- controls ---------- */
function toggleSound() {
  soundOn = !soundOn;
  Audio2.start();
  Audio2.mute(soundOn);
  const b = $('#soundBtn'); b.setAttribute('aria-pressed', String(soundOn));
  b.querySelector('span').textContent = soundOn ? 'الصوت' : 'صامت';
  if (soundOn && !reduce) Audio2.chime(880);
}

function toggleLang() {
  lang = lang === 'ar' ? 'en' : 'ar';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.body.dataset.lang = lang;
  const b = $('#langBtn'); b.querySelector('span').textContent = lang === 'ar' ? 'English' : 'العربية';
}

function toggleFullscreen() {
  if (!document.fullscreenElement) (document.documentElement.requestFullscreen || (() => {})).call(document.documentElement).catch(() => {});
  else document.exitFullscreen();
}

function openMap() { $('#map').classList.add('open'); }
function closeMap() { $('#map').classList.remove('open'); }

function buildMap() {
  const grid = $('#mapGrid');
  slides.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'map-item' + (i === idx ? ' current' : '');
    const label = i === 0 ? 'المقدمة — Intro' : i === TOTAL - 1 ? 'الختام — الرول الملكي' : s.dataset.name;
    b.innerHTML = `<span class="n">${i === 0 ? '◆' : i === TOTAL - 1 ? '★' : i}</span><span class="t">${label}</span>`;
    b.addEventListener('click', () => { closeMap(); goTo(i); });
    grid.appendChild(b);
  });
}

$('#startBtn').addEventListener('click', () => goTo(1));
$('#skipIntro').addEventListener('click', () => goTo(1));
$('#nextBtn').addEventListener('click', () => goTo(idx + 1));
$('#prevBtn').addEventListener('click', () => goTo(idx - 1));
$('#soundBtn').addEventListener('click', toggleSound);
$('#langBtn').addEventListener('click', toggleLang);
$('#autoBtn').addEventListener('click', () => setAutoplay(!autoplay));
$('#fullBtn').addEventListener('click', toggleFullscreen);
$('#mapBtn').addEventListener('click', openMap);
$('#mapClose').addEventListener('click', closeMap);
$('#replayBtn').addEventListener('click', async () => {
  if (busy) return;
  const t = slides[idx].dataset.trans || 'sand';
  const restore = await playTransition(t);
  revealChapter(slides[idx]);
  await (restore ? restore() : 0);
});
$('#restartBtn').addEventListener('click', () => { resetFinale(); goTo(0, { type: 'sand' }); });

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeMap(); return; }
  if (['ArrowLeft', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(e.key)) { e.preventDefault(); if (!busy) goTo(idx + 1); }
  else if (['ArrowRight', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); if (!busy) goTo(idx - 1); }
  else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  else if (e.key === 's' || e.key === 'S') toggleSound();
  else if (e.key === 'l' || e.key === 'L') toggleLang();
  else if (e.key === 'g' || e.key === 'G') openMap();
  else if (e.key === 'r' || e.key === 'R') $('#replayBtn').click();
  else if (e.key === 'Home') goTo(0);
  else if (e.key === 'End') goTo(TOTAL - 1);
});

/* touch */
let tx = 0, ty = 0, tt = 0;
document.addEventListener('touchstart', e => { const t = e.changedTouches[0]; tx = t.clientX; ty = t.clientY; tt = Date.now(); }, { passive: true });
document.addEventListener('touchend', e => {
  const t = e.changedTouches[0], dx = t.clientX - tx, dy = t.clientY - ty;
  if (Date.now() - tt > 800) return;
  if (Math.abs(dx) < 55 && Math.abs(dy) < 55) { if (!introPlayed) startIntro(); return; }
  if (Math.abs(dx) > Math.abs(dy)) { if (dx > 60) goTo(idx + 1); else if (dx < -60) goTo(idx - 1); }
}, { passive: true });

document.addEventListener('wheel', (() => {
  let last = 0;
  return e => {
    if (busy) return;
    const t = Date.now(); if (t - last < 900) return; last = t;
    if (e.deltaY > 40) goTo(idx + 1); else if (e.deltaY < -40) goTo(idx - 1);
  };
})(), { passive: true });

/* first gesture unlocks audio */
const unlock = () => { Audio2.start(); document.removeEventListener('pointerdown', unlock); };
document.addEventListener('pointerdown', unlock);

/* ---------- boot ---------- */
slides[0].classList.add('active');
buildMap();
setCounter();
if (!reduce) setTimeout(() => startIntro(), 350);
window.addEventListener('resize', () => { const c = $('#fxSand'); if (c) { c.width = c.clientWidth; c.height = c.clientHeight; } });
})();
