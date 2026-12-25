// The photograph: the interface steps aside, moving and looking stay as they are, and the shutter prints what the eye
// sees at its own size. The print carries the place, the hour and the address of the island.
const SITE = 'https://halcyon.billpwchan.art';
const EDGE = 2560; // a print's long side on a computer; a phone prints the size of its screen

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const two = (n) => String(n).padStart(2, '0');

export function createPhoto({ root, camera, env, touch, take, place, close, said }) {
  const bar = h(`<div class="pbar">
      <button class="glass" type="button" data-p="back">Back${touch ? '' : ' <kbd>H</kbd>'}</button>
      <button class="shutter" type="button" data-p="shoot" aria-label="Take the photograph"><i></i></button>
      <button class="glass" type="button" data-p="link">Copy this view</button>
    </div>`);
  const print = h(`<div class="print"><img alt="Your photograph"><div class="print-acts">
      <button class="glass keepit" type="button" data-p="save"></button>
      <button class="glass" type="button" data-p="again">Another</button></div></div>`);
  root.append(bar, print);
  const img = print.querySelector('img'), save = print.querySelector('[data-p=save]'), linkBtn = bar.querySelector('[data-p=link]');
  if (touch) linkBtn.textContent = 'Send this view';
  let busy = false, file = null, sheet = false, where = '';

  // whoever opens it stands here, at this hour, and the day goes on from there
  const url = () => {
    const p = camera.position, e = camera.matrixWorld.elements, n = (v, d = 1) => +v.toFixed(d);
    return `${SITE}/?cam=${n(p.x)},${n(p.y)},${n(p.z)}&look=${n(p.x - e[8] * 50)},${n(p.y - e[9] * 50)},${n(p.z - e[10] * 50)}&h=${n(env.hours, 2)}&w=${env.weather}&run`;
  };

  async function link() {
    said('shared');
    try {
      if (touch && navigator.share) { await navigator.share({ title: 'Halcyon', url: url() }); return; }
      await navigator.clipboard.writeText(url());
      const old = linkBtn.textContent;
      linkBtn.textContent = 'Link copied';
      setTimeout(() => { linkBtn.textContent = old; }, 2200);
    } catch { /* the sheet was dismissed, or the clipboard refused */ }
  }

  async function shoot() {
    if (busy) return;
    busy = true;
    root.classList.add('holding');
    const c = await take(touch ? 0 : EDGE);
    root.classList.remove('holding', 'flash');
    void root.offsetWidth;
    root.classList.add('flash');
    said('photo');
    await sign(c);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.93)), d = new Date();
    file = new File([blob], `halcyon-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.jpg`, { type: 'image/jpeg' });
    sheet = touch && !!navigator.canShare?.({ files: [file] });
    save.textContent = sheet ? 'Share' : 'Save';
    URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(blob);
    print.classList.add('open');
    busy = false;
  }

  async function keep() {
    if (sheet) {
      try { await navigator.share({ files: [file], text: `${where}, Halcyon · ${url()}` }); } catch { /* dismissed */ }
      return;
    }
    const a = document.createElement('a');
    a.href = img.src;
    a.download = file.name;
    a.click();
  }

  async function sign(c) {
    const g = c.getContext('2d'), W = c.width, H = c.height, k = Math.min(W, H) / 1080, m = Math.round(40 * k), y = H - m;
    await Promise.all(['400 40px "Instrument Serif"', 'italic 400 40px "Instrument Serif"', '400 15px "Geist Mono"'].map((f) => document.fonts.load(f))).catch(() => {});
    const { name, time } = place();
    where = `${name}, ${time}`;
    const shade = g.createLinearGradient(0, H - 170 * k, 0, H);
    shade.addColorStop(0, 'rgba(3, 14, 20, 0)');
    shade.addColorStop(1, 'rgba(3, 14, 20, 0.42)');
    g.fillStyle = shade;
    g.fillRect(0, H - 170 * k, W, 170 * k);
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#f4efe6';
    let x = m;
    for (const [t, i] of [['Hal', ''], ['c', 'italic '], ['yon', '']]) { g.font = `${i}400 ${44 * k}px "Instrument Serif", serif`; g.fillText(t, x, y); x += g.measureText(t).width; }
    g.font = `400 ${13.5 * k}px "Geist Mono", monospace`;
    if ('letterSpacing' in g) g.letterSpacing = `${2.6 * k}px`;
    g.fillStyle = 'rgba(244, 239, 230, 0.82)';
    g.fillText(`${name} · ${time}`.toUpperCase(), x + 20 * k, y);
    if ('letterSpacing' in g) g.letterSpacing = `${1.2 * k}px`;
    g.textAlign = 'right';
    g.fillText('halcyon.billpwchan.art', W - m, y);
  }

  for (const el of [bar, print]) el.addEventListener('click', (e) => {
    const p = e.target.closest('[data-p]')?.dataset.p;
    if (p === 'back') close();
    else if (p === 'shoot') shoot();
    else if (p === 'link') link();
    else if (p === 'save') keep();
    else if (p === 'again') print.classList.remove('open');
  });

  // the bar goes too when the pointer rests, and comes back with it
  let rest = 0;
  const wake = () => { if (!root.classList.contains('photo')) return; root.classList.remove('resting'); clearTimeout(rest); rest = setTimeout(() => root.classList.add('resting'), 3200); };
  for (const n of ['pointermove', 'pointerdown', 'focusin']) addEventListener(n, wake, { passive: true });
  return { shoot, wake, get showing() { return print.classList.contains('open'); }, putAway: () => print.classList.remove('open') };
}
