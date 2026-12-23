import { clamp } from './track.js';

const $ = (id) => document.getElementById(id);
export const fmt = (t) => { if (t == null || !Number.isFinite(t)) return '–'; const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(2).padStart(5, '0')}`; };

export class Hud {
  constructor(track) {
    this.track = track; this.tick = 0;
    this.dial = $('dial').getContext('2d'); this.map = $('map').getContext('2d');
    const xs = [...track.x], zs = [...track.z], x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), k = 320 / Math.max(x1 - x0, z1 - z0);
    this.to = (x, z) => [180 + (x - (x0 + x1) / 2) * k, 180 + (z - (z0 + z1) / 2) * k];
    this.path = new Path2D(); for (let i = 0; i < track.n; i += 3) this.path.lineTo(...this.to(track.x[i], track.z[i])); this.path.closePath();
  }
  show(v) { $('hud').hidden = !v; }
  message(text, secs = 2) { const m = $('msg'); m.textContent = text; m.classList.add('on'); clearTimeout(this.mt); this.mt = setTimeout(() => m.classList.remove('on'), secs * 1000); }
  hint(t) { if (t !== this.ht) $('hint').textContent = this.ht = t; }

  update(race, dt, best) {
    const p = race.player, touch = document.documentElement.classList.contains('touch');
    if (!touch) this.drawDial(p);
    else { $('speed').firstChild.textContent = Math.round(Math.abs(p.speed) * 3.6); $('padPedals').style.setProperty('--e', p.energy.toFixed(3)); }
    this.tick -= dt; if (this.tick > 0) return; this.tick = 0.1;
    const pos = race.standings.indexOf(p) + 1;
    $('pos').textContent = pos; $('roundel').className = pos === 1 ? 'p1' : '';
    $('lap').textContent = `Giro ${clamp(Math.floor(p.progress / this.track.length) + 1, 1, race.laps)} di ${race.laps}`;
    $('tCur').textContent = fmt(race.running && p.finished === null ? race.time - p.lapStart : p.finished ? p.lapTimes.at(-1) : 0);
    $('tLast').textContent = fmt(p.lapTimes.at(-1)); $('tBest').textContent = fmt(Math.min(best ?? Infinity, ...p.lapTimes));
    $('tower').innerHTML = race.standings.map((c, i) => {
      const gap = c === p ? '' : c.finished !== null ? 'arrivo' : ((p.progress - c.progress) / Math.max(25, (c.progress > p.progress ? p : c).speed));
      return `<li class="${c === p ? 'me' : ''}" style="--m:${c.driver.team.main}"><b>${i + 1}</b><i></i><span>${c.driver.name}</span><span>${typeof gap === 'number' ? (race.running ? (gap > 0 ? '+' : '−') + Math.abs(gap).toFixed(1) : '') : gap}</span></li>`;
    }).join('');
    const g = this.map; g.clearRect(0, 0, 360, 360); g.lineJoin = 'round'; const w = touch ? 1.7 : 1; // sul telefono la mappa è piccola: tratto più spesso
    g.strokeStyle = 'rgba(23,48,92,.8)'; g.lineWidth = 15 * w; g.stroke(this.path); g.strokeStyle = '#f7f1e4'; g.lineWidth = 7 * w; g.stroke(this.path);
    for (const c of [...race.cars].sort((a, b) => a.isPlayer - b.isPlayer)) { const [x, y] = this.to(c.x, c.z); g.beginPath(); g.arc(x, y, (c === p ? 12 : 8) * w, 0, 7); g.fillStyle = c.driver.team.main; g.fill(); g.lineWidth = c === p ? 5 : 2.5; g.strokeStyle = c === p ? '#f4c13d' : '#17305c'; g.stroke(); }
  }

  drawDial(p) {
    const g = this.dial, C = 260, A0 = Math.PI * 0.75, SW = Math.PI * 1.5, ang = (k) => A0 + SW * k;
    g.clearRect(0, 0, 520, 520); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.beginPath(); g.arc(C, C, 214, 0, 7); g.fillStyle = '#f7f1e4'; g.fill();
    g.lineWidth = 22; g.lineCap = 'butt';
    g.beginPath(); g.arc(C, C, 238, A0, A0 + SW); g.strokeStyle = 'rgba(23,48,92,.8)'; g.stroke();
    g.beginPath(); g.arc(C, C, 238, A0, ang(p.energy)); g.strokeStyle = p.boosting ? '#fff' : '#f4c13d'; g.stroke();
    g.lineWidth = 14; g.beginPath(); g.arc(C, C, 202, ang(0.88), ang(1)); g.strokeStyle = '#d2372c'; g.stroke();
    g.strokeStyle = g.fillStyle = '#17305c'; g.font = '600 30px "Saira Semi Condensed"';
    for (let i = 0; i <= 28; i++) { const a = ang(i / 28), big = i % 4 === 0, r = big ? 180 : 194; g.lineWidth = big ? 6 : 3; g.beginPath(); g.moveTo(C + Math.cos(a) * r, C + Math.sin(a) * r); g.lineTo(C + Math.cos(a) * 209, C + Math.sin(a) * 209); g.stroke(); if (big) g.fillText(i / 2, C + Math.cos(a) * 153, C + Math.sin(a) * 153); }
    g.font = '66px "Bowlby One"'; g.fillText(Math.round(Math.abs(p.speed) * 3.6), C, C + 112); g.font = '600 26px "Saira Semi Condensed"'; g.fillText('km/h', C, C + 162);
    const a = ang(p.rpm); g.strokeStyle = '#d2372c'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(C - Math.cos(a) * 30, C - Math.sin(a) * 30); g.lineTo(C + Math.cos(a) * 186, C + Math.sin(a) * 186); g.stroke();
    g.beginPath(); g.arc(C, C, 50, 0, 7); g.fillStyle = '#17305c'; g.fill(); g.fillStyle = '#f7f1e4'; g.font = '56px "Bowlby One"';
    g.fillText(p.speed < -0.5 ? 'R' : Math.abs(p.speed) < 0.5 ? 'N' : p.gear, C, C + 4);
  }

  results(race) {
    const lead = race.standings[0];
    $('results').innerHTML = race.standings.map((c, i) => `<li class="${c.isPlayer ? 'me' : ''}" style="--m:${c.driver.team.main}"><b>${i + 1}</b><i></i><span>${c.driver.name}</span><span>${c.finished === null ? 'in gara' : i ? '+' + (c.finished - lead.finished).toFixed(2) : fmt(c.finished)}</span></li>`).join('');
  }
}
