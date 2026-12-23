import * as THREE from 'three';
import '@fontsource/bowlby-one/latin-400.css';
import '@fontsource/saira-semi-condensed/latin-500.css';
import '@fontsource/saira-semi-condensed/latin-600.css';
import '@fontsource/saira-semi-condensed/latin-700.css';
import './style.css';
import { at, buildTrack, clamp, setDifficulty } from './track.js';
import { Race, assistBrake, assistSteer } from './sim.js';
import { buildWorld } from './world.js';
import { makeCar } from './carModel.js';
import { Effects } from './effects.js';
import { Sound } from './audio.js';
import { Input } from './input.js';
import { Hud, fmt } from './hud.js';

const $ = (id) => document.getElementById(id);
const TEAMS = [
  { name: 'Scuderia Tramonto', main: '#d2372c', accent: '#f7f1e4', look: [0.05, 0.9, -0.55, 0.3], drivers: ['Bellandi', 'Okafor'] },
  { name: 'Ponente Corse', main: '#1f6fb5', accent: '#f4c13d', look: [0.11, -0.9, -1.5, 0.45], drivers: ['Lindqvist', 'Moretto'] },
  { name: 'Pineta Racing', main: '#1f6b47', accent: '#f0b8c4', look: [0.03, 1.6, -0.2, 0.18], drivers: ['Tanabe', 'Carvalho'] },
  { name: 'Limonaia', main: '#f1b91f', accent: '#17305c', look: [0.08, 0.5, -1.2, 0.75], drivers: ['Dubreuil', 'Santoro'] },
  { name: 'Vela Bianca', main: '#ece7db', accent: '#e8683a', look: [0.04, -1.5, -1.75, 0.6], drivers: ['Kovacs', 'Ferrando'] },
];
const NUMBERS = [7, 22, 4, 16, 31, 11, 9, 27, 3, 18];
const HELMETS = ['#f4c13d', '#f7f1e4', '#e8683a', '#1c8ba3', '#d2372c'];
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* archivio non disponibile */ } } };

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('scene'), antialias: true, powerPreference: 'high-performance' }); }
catch (e) { $('menu').hidden = false; $('setup').innerHTML = '<h1>Serve WebGL</h1><p>Questo browser non riesce ad avviare la grafica 3D. Attiva l’accelerazione hardware nelle impostazioni o prova con un altro browser.</p>'; throw e; }
await Promise.all([document.fonts.load('40px "Bowlby One"'), document.fonts.load('600 20px "Saira Semi Condensed"')]).catch(() => {});

renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.22;
const root = document.documentElement, touch = () => root.classList.contains('touch');
root.classList.toggle('touch', matchMedia('(pointer:coarse)').matches);
addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') root.classList.add('touch'); }, true);
let ratio = Math.min(devicePixelRatio, touch() ? 1.75 : 2);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.12, 5000);
const track = buildTrack(), world = buildWorld(scene, renderer, track), fx = new Effects(scene), sound = new Sound(), hud = new Hud(track);
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

function resize() { renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; placeMenuView(); }
const STACKED = matchMedia('(max-width:760px) and (orientation:portrait)'), COMPACT = matchMedia('(max-width:760px),(max-height:520px)');
let menuFov = 38;
/** Campo visivo verticale che serve per inquadrare in larghezza ±k metri per ogni metro di distanza. */
const wide = (k) => 2 * Math.atan(k / camera.aspect) * 180 / Math.PI;
/** Nel menu la scena si centra nello spazio lasciato libero dal pannello. */
function placeMenuView() {
  const W = innerWidth, H = innerHeight;
  if (state === 'menu') {
    const r = $('setup').getBoundingClientRect(), stacked = STACKED.matches, top = Math.max(120, r.top + $('menu').scrollTop);
    camera.setViewOffset(W, H, stacked ? 0 : -r.width / 2, stacked ? (H - top - (touch() ? 56 : 0)) / 2 : 0, W, H);
    menuFov = Math.max(38, wide(stacked ? 0.48 : 0.37 * W / Math.max(1, W - r.width)));
  } else if (touch() && H > W) camera.setViewOffset(W, H, 0, H * 0.07, W, H); // in verticale l'auto sta sopra i pulsanti
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}

let state = 'menu', race, models = [], clock = 0, seq = 0, lit = 0, goAt = 0, view = 1, paused = false, camH = 0, lastImpact = 0, lastLap = 0, resultsAt = 0, sheetMode = '';
const NOTES = ['Molta aderenza, motore più dolce, erba che perdona.', 'L’equilibrio di partenza fra aderenza e potenza.', 'Poca aderenza, più potenza. Frenare in curva fa scivolare. Aiuti spenti.'];
// Un record per difficoltà: con auto diverse i tempi non sono confrontabili
let difficulty = 0, best = null;
const bestKey = () => (difficulty === 1 ? 'gpr-best' : `gpr-best-${difficulty}`);
const input = new Input(action);
const form = $('setup'), opts = () => { const d = new FormData(form); return { team: +d.get('team'), difficulty: +d.get('difficulty'), level: +d.get('level'), laps: +d.get('laps'), assist: d.has('assist'), steerAssist: d.has('steerAssist') }; };

$('teams').innerHTML = TEAMS.map((t, i) => `<label style="--m:${t.main};--a:${t.accent}"><input type="radio" name="team" value="${i}" ${i ? '' : 'checked'}><i></i>${t.name}</label>`).join('');
/** Le scelte restano nel browser. Un valore salvato che non esiste più viene ignorato e vale il predefinito. */
const save = () => store.set('gpr-opts', JSON.stringify({ ...opts(), view }));
function restore() {
  let o; try { o = JSON.parse(store.get('gpr-opts')); } catch { /* dati rovinati */ }
  if (!o || typeof o !== 'object') return;
  for (const n of ['team', 'difficulty', 'level', 'laps']) { const r = [...form.elements[n]].find((x) => x.value === String(o[n])); if (r) r.checked = true; }
  for (const n of ['assist', 'steerAssist']) if (typeof o[n] === 'boolean') form.elements[n].checked = o[n];
  if ([0, 1, 2].includes(o.view)) view = o.view;
}
function intro() {
  best = parseFloat(store.get(bestKey())) || null;
  $('record').textContent = best ? `Il tuo giro migliore qui è ${fmt(best)}. Parti ottavo: arriva primo.` : 'Dieci monoposto, un circuito sul mare. Parti ottavo: arriva primo.';
  $('diffNote').textContent = NOTES[difficulty]; describe();
}
/** Sul telefono le opzioni secondarie sono ripiegate: il riassunto dice comunque cosa è scelto. */
function describe() {
  const o = opts(); $('teamName').textContent = TEAMS[o.team].name;
  $('moreNow').textContent = `Avversari ${['tranquilli', 'decisi', 'spietati'][o.level]}, ${o.laps} giri, ${o.assist && o.steerAssist ? 'aiuti accesi' : o.assist || o.steerAssist ? 'un aiuto acceso' : 'aiuti spenti'}`;
}
function chooseDifficulty(d) { difficulty = d; setDifficulty(track, d); intro(); }

function setup() {
  const o = opts(), drivers = [];
  TEAMS.forEach((team, i) => team.drivers.forEach((name, j) => drivers.push({ id: drivers.length, team, name: i === o.team && j === 0 ? 'Tu' : name, pace: 1 - ((drivers.length * 7) % 10) * 0.1 })));
  for (const m of models) { scene.remove(m.root); m.root.traverse((n) => { if (n.isMesh && n.parent === m.chassis) { n.geometry.dispose(); n.material.map?.dispose(); n.material.dispose(); } }); }
  race = new Race(track, drivers, { laps: o.laps, level: o.level, playerIndex: o.team * 2, assist: o.assist }); race.steerAssist = o.steerAssist;
  const order = race.cars.filter((c) => !c.isPlayer).sort((a, b) => b.driver.pace - a.driver.pace); order.splice(7, 0, race.player);
  race.grid(order);
  models = race.cars.map((c, i) => { const m = makeCar(c.driver.team, c.isPlayer ? '#f7f1e4' : HELMETS[(i * 3 + 1) % 5], NUMBERS[c.driver.id]); scene.add(m.root); return m; });
  fx.clear(); world.setLights(0);
}

/** Schiera le auto. Con wait la griglia resta ferma finché il giocatore non dà gas: è così che si apre il sito. */
function begin(wait = false) {
  setup(); state = 'wait'; seq = 0; lit = 0; goAt = 0; lastLap = 0; resultsAt = 0; lastImpact = 0; paused = false; camH = race.player.h;
  input.capture = true; input.steer = 0; input.clear();
  $('menu').hidden = true; closeSheet(); hud.show(true); $('welcome').hidden = !wait; input.waiting = wait; hud.hint(''); placeMenuView();
  document.activeElement?.blur(); if (!wait) go();
}
function go() {
  if (state !== 'wait') return;
  state = 'grid'; input.waiting = false; $('welcome').hidden = true; document.activeElement?.blur();
  hud.hint(touch() ? (innerHeight > innerWidth ? 'Gira il telefono: in orizzontale vedi più pista' : 'Tieni premuto Gas quando si spengono le luci') : 'Accelera con W o freccia su quando si spengono le luci'); sound.start();
}
function toMenu() { state = 'menu'; input.waiting = false; input.capture = false; paused = false; closeSheet(); hud.show(false); $('menu').hidden = false; setup(); placeMenuView(); intro(); }

function openSheet(mode, title, text, a) { sheetMode = mode; $('sheetTitle').textContent = title; $('sheetText').textContent = text; $('btnA').textContent = a; $('results').innerHTML = ''; $('sheet').hidden = false; $('btnA').focus(); }
function closeSheet() { $('sheet').hidden = true; sheetMode = ''; }
function pause(v) { if (state !== 'grid' && state !== 'race') return; paused = v; input.capture = !v; input.clear(); if (v) openSheet('pause', 'Pausa', 'La gara ti aspetta.', 'Riprendi'); else { closeSheet(); document.activeElement?.blur(); } }

form.addEventListener('submit', (e) => { e.preventDefault(); begin(); });
form.addEventListener('change', (e) => { 
  if (e.target.name === 'team') setup();
  if (e.target.name === 'difficulty') { chooseDifficulty(+e.target.value); for (const n of ['assist', 'steerAssist']) form.elements[n].checked = difficulty < 2; }
  describe(); save();
});
const fold = () => { $('more').open = !COMPACT.matches; };
fold(); COMPACT.addEventListener('change', fold);
$('btnA').addEventListener('click', () => (sheetMode === 'pause' ? pause(false) : begin()));
$('btnB').addEventListener('click', toMenu); $('btnOpts').addEventListener('click', toMenu); $('btnGo').addEventListener('click', go);
// I browser concedono l'audio solo dopo un gesto: su iPhone conta quando il dito si alza
for (const n of ['keydown', 'pointerup', 'touchend']) addEventListener(n, () => { if (state !== 'menu' && sound.ctx?.state !== 'running') sound.start(); });
/** Schermo intero, e dove il browser lo consente anche orizzontale. Su iPhone non esiste per le pagine web. */
const fsOn = () => document.fullscreenElement ?? document.webkitFullscreenElement;
const fsAble = !!(document.fullscreenEnabled ?? document.webkitFullscreenEnabled);
async function fullscreen() {
  if (!fsAble) return;
  try {
    if (fsOn()) return void await (document.exitFullscreen ?? document.webkitExitFullscreen).call(document);
    await (root.requestFullscreen ?? root.webkitRequestFullscreen).call(root, { navigationUI: 'hide' });
    if (touch()) await screen.orientation?.lock?.('landscape');
  } catch { /* rifiutato dal browser: si continua nella finestra */ }
}
for (const b of document.querySelectorAll('.fs')) { b.hidden = !fsAble; b.addEventListener('click', fullscreen); }
$('iosTip').hidden = fsAble || !/iPhone|iPod/.test(navigator.userAgent) || !!navigator.standalone;
function action(a) {
  if (a === 'full') return void fullscreen();
  if (state === 'menu') return;
  if (a === 'go') return go();
  if (state === 'wait' && a === 'pause') return toMenu();
  if (a === 'pause') pause(!paused);
  else if (a === 'blur') pause(true);
  else if (paused) return;
  else if (a === 'camera') { view = (view + 1) % 3; save(); }
  else if (a === 'mute') { sound.muted = !sound.muted; hud.message(sound.muted ? 'Audio spento' : 'Audio acceso', 1); }
  else if (a === 'reset' && state === 'race') { const p = race.player, keep = (({ energy, lapTimes, lapStart, finished, lap, started }) => ({ energy, lapTimes, lapStart, finished, lap, started }))(p); Object.assign(p.place(p.progress, at(track, track.line, p.s)), keep); camH = p.h; }
}

function control(car, dt) {
  const inp = car.input; input.apply(inp, dt, car.speed);
  if (race.steerAssist) assistSteer(car, dt);
  if (race.assist) assistBrake(car);
}

function simulate(dt) {
  const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps;
  for (let i = 0; i < steps; i++) race.step(h, control);
}

function sequence(dt) {
  seq += dt;
  const k = clamp(Math.floor((seq - 1.2) / 0.95) + 1, 0, 5);
  if (k > lit) { lit = k; world.setLights(k); sound.beep(440); if (k === 5) goAt = seq + 0.9 + Math.random() * 1.5; }
  if (goAt && seq > goAt) { world.setLights(0); sound.beep(880, 0.5); race.running = true; state = 'race'; hud.message('Via!', 1.4); setTimeout(() => state === 'race' && hud.hint(''), 5000); }
}

function events() {
  const p = race.player;
  if (p.impact > lastImpact + 0.12) sound.thud(p.impact); lastImpact = p.impact;
  if (p.lapTimes.length > lastLap) {
    lastLap = p.lapTimes.length; const t = p.lapTimes.at(-1), rec = !best || t < best;
    if (rec) { best = t; store.set(bestKey(), t); }
    if (p.finished === null) hud.message(p.lap === race.laps - 1 ? 'Ultimo giro' : rec ? `Giro record ${fmt(t)}` : fmt(t), 2.2);
  }
  if (p.finished !== null && state === 'race') {
    state = 'finish'; resultsAt = clock + 3.2; hud.hint('');
    const pos = race.standings.indexOf(p) + 1; hud.message(pos === 1 ? 'Hai vinto!' : `${pos}° al traguardo`, 3);
  }
  if (state === 'finish' && clock > resultsAt) {
    if (!sheetMode) { const pos = race.standings.indexOf(p) + 1; openSheet('end', pos === 1 ? 'Vittoria' : pos <= 3 ? 'Sul podio' : `${pos}° posto`, `Il tuo giro più veloce in gara: ${fmt(Math.min(...p.lapTimes))}`, 'Corri ancora'); hud.show(false); input.capture = false; }
    hud.results(race);
  }
  if (state === 'race') {
    const stuck = p.offTrack && Math.abs(p.speed) < 5; $('rejoin').hidden = !(p.wrongWay || stuck);
    if (p.wrongWay) hud.hint(touch() ? 'Contromano' : 'Contromano: gira l’auto o premi R');
    else if (stuck && !touch()) hud.hint('Premi R per tornare in pista');
    else if (hud.ht?.startsWith('Contromano') || hud.ht?.startsWith('Premi')) hud.hint('');
  }
}

const V = new THREE.Vector3(), L = new THREE.Vector3();
function cameraRig(dt) {
  const p = race.player, sp = clamp(p.speed / 90, 0, 1);
  if (state === 'menu') {
    const a = p.h + 0.75 + (calm ? 0 : Math.sin(clock * 0.16) * 0.55); camera.fov = menuFov;
    camera.position.set(p.x + Math.sin(a) * 9.4, p.y + 1.9, p.z + Math.cos(a) * 9.4); camera.lookAt(p.x, p.y + 0.55, p.z); camera.updateProjectionMatrix(); return;
  }
  if (state === 'finish') {
    const a = p.h + 2.5 + clock * 0.12; V.set(p.x + Math.sin(a) * 10, p.y + 2.6, p.z + Math.cos(a) * 10); camera.position.lerp(V, 1 - Math.exp(-dt * 5)); camera.lookAt(p.x, p.y + 0.7, p.z); camera.fov = 52; camera.updateProjectionMatrix(); return;
  }
  const back = input.k.back ? Math.PI : 0, slope = at(track, track.slope, p.s);
  camH += Math.atan2(Math.sin(p.h - camH), Math.cos(p.h - camH)) * (1 - Math.exp(-dt * 7.5));
  const shake = calm ? 0 : (p.impact * 0.22 + (p.offTrack ? 0.05 : p.onKerb ? 0.02 : 0) * Math.min(1, sp * 4) + sp ** 4 * 0.012), jx = (Math.random() - 0.5) * shake, jy = (Math.random() - 0.5) * shake;
  if (view === 0) {
    // Sul telefono la camera sale e arretra: l'auto copre meno strada e le curve si vedono prima
    const h = camH + back, tall = clamp((1.2 - camera.aspect) / 0.7, 0, 1), far = touch() ? 1 : 0, d = 6.3 + sp * 1.1 + far * 1.2 + tall * 1.6; V.set(Math.sin(h), 0, Math.cos(h));
    camera.position.set(p.x - V.x * d + jx, p.y + 2.25 + far * 0.75 + tall * 0.9 - slope * d * (back ? -1 : 1) + jy, p.z - V.z * d);
    L.set(p.x + V.x * 9, p.y + 0.75 + slope * 9 * (back ? -1 : 1), p.z + V.z * 9); camera.fov = 58 + sp * 17 + (p.boosting ? 4 : 0);
  } else {
    const h = p.h + back; V.set(Math.sin(h), 0, Math.cos(h));
    // In verticale il casco coprirebbe la pista: la camera sta un po' più su e più indietro
    const up = view === 1 ? clamp((1.2 - camera.aspect) / 0.7, 0, 1) : 0, f = view === 1 ? -0.55 - up * 0.75 : 1.9, y = view === 1 ? 1.32 + up * 0.5 : 0.78, fx0 = Math.sin(p.h), fz0 = Math.cos(p.h);
    camera.position.set(p.x + fx0 * f + jx * 0.4, p.y + y + slope * f + jy * 0.4, p.z + fz0 * f);
    L.set(camera.position.x + V.x * 12, camera.position.y - (view === 1 ? 1.1 + up * 0.9 : 0.3) + slope * 12 * (back ? -1 : 1), camera.position.z + V.z * 12); camera.fov = 66 + sp * 14;
  }
  camera.fov = Math.max(camera.fov, Math.min(view === 0 ? 86 : 74, wide(0.44 + sp * 0.08)));
  camera.lookAt(L); camera.updateProjectionMatrix();
}

// Se il frame rate scende, riduce risoluzione e dettagli invece della fluidità
// Gli scatti del caricamento non contano, e un rallentamento deve durare almeno due misure di fila
let slow = 0, frames = 0, bad = 0;
function adapt(dt) {
  if (document.hidden || performance.now() < 4000) return void (slow = frames = bad = 0);
  frames++; slow += dt; if (slow < 2) return;
  bad = frames / slow < 45 ? bad + 1 : 0; slow = frames = 0; if (bad < 2) return; bad = 0;
  if (ratio < 1.2) world.lighten();
  if (ratio > 0.7) { ratio = Math.max(0.7, ratio * 0.82); resize(); }
}

function update(dt) {
  if (!paused) {
    clock += dt; input.poll();
    if (state === 'wait' && input.wantsGo) go();
    if (state === 'grid') sequence(dt);
    simulate(dt); if (state !== 'menu') events();
    race.cars.forEach((c, i) => models[i].update(c, dt, at(track, track.slope, c.s), clock));
    cameraRig(dt); fx.update(race.cars, race.player, dt, renderer.domElement.height); world.update(clock, models[race.cars.indexOf(race.player)].root.position);
    if (state !== 'menu') hud.update(race, dt, best);
  } else input.poll();
  sound.ctx && sound.update(race.player, race.cars, !paused && state !== 'menu');
}

restore(); chooseDifficulty(opts().difficulty); begin(true); resize(); addEventListener('resize', resize);
let last = performance.now();
renderer.setAnimationLoop((now) => { const dt = clamp((now - last) / 1000, 0.0005, 0.1); last = now; adapt(dt); update(dt); renderer.render(scene, camera); });
if (import.meta.env.DEV) window.__gp = { world, get race() { return race; }, get state() { return state; }, input, renderer, camera, scene, track, update, render: () => renderer.render(scene, camera), setView: (v) => { view = v; } };
