// The first minute of the day, on film. It starts with the page, while the island's 56 MB are on their way, and whoever
// enters is in it at once. The island follows from one number of seconds (join in main.js), so when it is ready it is
// drawn at the second the film has reached and comes through it in the same place, down to the waves.
// The film and dawn.json, what is under the camera all the way for the sound, are shot by scripts/film.mjs.
import { createAudio } from '../audio/audio.js';
import { early } from '../ui/ui.js';
import TRACK from './dawn.json';

export const DAWN = { hours: 5.6, speed: 1.15, sec: 75 };
// films go by the straight line: the edge in front of the site is for pages and pictures
const BASE = /\.billpwchan\.art$/.test(location.hostname) ? 'https://halcyon-jp.billpwchan.art/film/' : './film/';

export function dawn() {
  const intro = document.getElementById('intro'), net = navigator.connection || {};
  const placed = [...new URLSearchParams(location.search).keys()].some((k) => k !== 'ref' && !k.startsWith('utm_'));
  if (!TRACK.v || !intro || placed || net.saveData || /2g/.test(net.effectiveType || '')) return null;

  const v = document.createElement('video');
  for (const k of ['muted', 'playsInline', 'disablePictureInPicture']) v[k] = true;
  for (const k of ['muted', 'playsinline', 'webkit-playsinline', 'x5-playsinline']) v.setAttribute(k, '');
  v.preload = 'auto';
  // the smaller file where it plays; every browser plays the plain one
  const files = [...(v.canPlayType('video/mp4; codecs="av01.0.08M.08"') === 'probably' ? ['.av1'] : []), ''].map((way) => `${BASE}dawn.${TRACK.v}${way}.mp4`);
  intro.querySelector('.intro-still').append(v);

  const film = { on: false, ridden: false, over: false }; // playing; somebody is in it; the island keeps its time from here on
  let clock = 0, gone = false, raf = 0, last = 0;
  film.head = new Promise((go) => { v.addEventListener('playing', go, { once: true }); setTimeout(go, 2500); v.addEventListener('error', () => { if (!files.length) go(); }); });

  // the sound of the place, before there is a place: what the shot had under it
  const at = { x: 0, y: 0, z: 0 }, row = () => TRACK.rows[Math.min(TRACK.rows.length - 1, Math.floor(clock * 2))];
  film.audio = createAudio({ env: { get night() { return row()[6]; } }, player: { mode: 'tour', yaw: 0 }, camera: { position: at }, fauna: null,
    hf: { heightAt: () => row()[3], coastAt: (x, z, out) => { [, , , , out.d, out.lag] = row(); return out; } } });

  // seconds into the film. The video says it in steps of its own; between them the clock runs by itself
  film.now = (dt) => {
    clock += dt;
    const off = v.currentTime - clock;
    clock += Math.abs(off) > 0.25 ? off : off * 0.1;
    return clock;
  };
  const tick = (t) => {
    if (gone || film.over) return;
    film.now(Math.min(0.1, (t - last) / 1000)); last = t;
    [at.x, at.y, at.z] = row();
    film.audio.update(1 / 60);
    // a line too slow for a minute of film sees it again, through the picture beneath
    if (v.currentTime > DAWN.sec - 1 && !v.classList.contains('dip')) {
      v.classList.add('dip');
      setTimeout(() => { if (gone) return; v.currentTime = clock = 0; v.play().catch(() => {}); v.classList.remove('dip'); }, 1000);
    }
    raf = requestAnimationFrame(tick);
  };
  v.addEventListener('playing', () => {
    if (film.on || gone) return;
    film.on = true;
    performance.mark('ready');
    intro.classList.add('film');
    v.classList.add('on');
    if (early.asked) early.ride();
    raf = requestAnimationFrame((t) => { last = t; tick(t); });
  });
  const load = () => { const f = files.shift(); if (!f) { film.leave(); v.remove(); return; } v.src = f; v.play().catch(() => {}); };
  v.addEventListener('error', () => { if (!gone && !film.on) load(); });
  document.addEventListener('visibilitychange', () => { if (!gone && !document.hidden && v.paused) v.play().catch(() => {}); });
  load();

  // pressed: the title goes, the film is the day, and a line at the foot says how far the island is
  early.ride = () => {
    if (!film.on || gone) return false;
    if (film.ridden) return true;
    film.ridden = true;
    performance.mark('in');
    film.audio.start();
    intro.classList.add('leaving');
    const foot = document.createElement('div');
    foot.className = 'dawn-foot';
    foot.innerHTML = '<p>The island is yours in a moment</p>';
    foot.append(document.querySelector('.intro-load'));
    intro.after(foot);
    requestAnimationFrame(() => requestAnimationFrame(() => foot.classList.add('on')));
    // a hand that already wants to move is told so
    let told = 0;
    film.wants = (e) => {
      if (e.type === 'keydown' && !/^(Arrow\w+|Key[WASD]|Space)$/.test(e.code)) return;
      foot.classList.add('told'); clearTimeout(told); told = setTimeout(() => foot.classList.remove('told'), 2600);
    };
    film.foot = foot;
    for (const k of ['pointerdown', 'keydown']) addEventListener(k, film.wants);
    return true;
  };

  // the island is there, or isn't coming by way of the film: from here on it speaks for itself
  film.leave = () => {
    if (gone) return;
    gone = true;
    cancelAnimationFrame(raf);
    film.foot?.classList.remove('on');
    if (film.wants) for (const k of ['pointerdown', 'keydown']) removeEventListener(k, film.wants);
    setTimeout(() => { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); film.foot?.remove(); }, 2600);
  };
  return film;
}
