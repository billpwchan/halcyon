// Shoots the first minute of the day (src/film/dawn.js) from a running copy of the site. The page's clock is taken over, so
// every frame is exactly 1/30 s after the last however long it took to draw. Beside the film it writes dawn.json: twice a
// second where the camera was, how far from the break, how high the ground and how dark, for the sound under the film.
//   npm run build && npx vite preview --port 5280        then: node scripts/film.mjs http://127.0.0.1:5280/ <work dir>
// Needs Google Chrome, and ffmpeg with libx264 and libsvtav1. The files are named by what is in them.
import { chromium } from 'playwright-core';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createWriteStream, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [url, work, only] = process.argv.slice(2), root = fileURLToPath(new URL('..', import.meta.url)), FPS = 30;
const SEC = +/sec: (\d+)/.exec(readFileSync(join(root, 'src/film/dawn.js'), 'utf8'))[1];
mkdirSync(work, { recursive: true });

if (only !== 'cut') {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--disable-frame-rate-limit', '--disable-gpu-vsync', '--mute-audio'] });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 })).newPage();
  await page.addInitScript(() => {
    const raf = requestAnimationFrame.bind(window), real = performance.now.bind(performance);
    let queue = [], virt = null;
    window.__manual = false;
    window.requestAnimationFrame = (cb) => (window.__manual ? queue.push(cb) : raf(cb));
    performance.now = () => (virt === null ? real() : virt);
    window.__step = (ms) => { if (virt === null) virt = real(); virt += ms; const q = queue; queue = []; for (const cb of q) cb(virt); };
  });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  let file = createWriteStream(join(work, 'dawn.h264'));
  await page.exposeFunction('__write', (b64) => { file.write(Buffer.from(b64, 'base64')); });
  await page.goto(`${url}?shoot`); // any word in the address leaves the film out
  await page.waitForFunction(() => window.__ha && performance.getEntriesByName('ready')[0], null, { timeout: 120000 });
  await page.waitForTimeout(6000); // the full plants
  const t0 = Date.now();
  const rows = await page.evaluate(async ({ FPS, SEC }) => {
    const { pipe, player, join, camera, hf, env } = window.__ha, canvas = document.getElementById('c'), dt = 1000 / FPS;
    pipe.lockScale = true; pipe.scale = 1; pipe.applyScale();
    document.getElementById('ui').style.display = document.getElementById('intro').style.display = 'none';
    env.autoWeather = false; player.setMode('tour'); player.tour.init = false;
    window.__manual = true;
    await new Promise((r) => setTimeout(r, 300));
    const rows = [], coast = {}; let err = null, bytes = [], size = 0;
    const flush = async () => {
      const all = new Uint8Array(size); let o = 0; for (const b of bytes) { all.set(b, o); o += b.length; }
      bytes = []; size = 0;
      let s = ''; for (let i = 0; i < all.length; i += 32768) s += String.fromCharCode(...all.subarray(i, i + 32768));
      await window.__write(btoa(s));
    };
    const enc = new VideoEncoder({ output: (c) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); bytes.push(b); size += b.length; }, error: (e) => { err = e; } });
    enc.configure({ codec: 'avc1.640033', width: canvas.width, height: canvas.height, bitrate: 60e6, framerate: FPS, avc: { format: 'annexb' }, latencyMode: 'quality' });
    for (let i = -45; i < SEC * FPS; i++) { // the clouds gather and the light settles before the first frame
      join(Math.max(0, (i - 1) / FPS)); window.__step(dt);
      if (i < 0) continue;
      const c = camera.position;
      if (i % (FPS / 2) === 0) { hf.coastAt(c.x, c.z, coast); rows.push([c.x, c.y, c.z, hf.heightAt(c.x, c.z), coast.d, coast.lag, env.night].map((x) => +x.toFixed(2))); }
      const f = new VideoFrame(canvas, { timestamp: (i * 1e6) / FPS });
      enc.encode(f, { keyFrame: i % 60 === 0 }); f.close();
      while (enc.encodeQueueSize > 3) await new Promise((r) => setTimeout(r, 1));
      if (size > 6e6) await flush();
      if (err) throw err;
    }
    await enc.flush(); enc.close(); await flush();
    return rows;
  }, { FPS, SEC });
  await new Promise((r) => file.end(r));
  writeFileSync(join(work, 'rows.json'), JSON.stringify(rows));
  await browser.close();
  console.log(`shot ${SEC} s in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

const run = (args) => new Promise((ok, no) => { spawn('nice', ['-n', '12', 'ffmpeg', '-v', 'error', '-y', ...args], { stdio: 'inherit' }).on('exit', (c) => (c ? no(new Error(args.at(-1))) : ok())); });
const input = ['-framerate', String(FPS), '-i', join(work, 'dawn.h264')], tags = ['-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', '-an'];
await Promise.all([
  run([...input, '-vf', 'scale=1280:-2:flags=lanczos', '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-maxrate', '3500k', '-bufsize', '7M', '-g', '60', '-profile:v', 'high', ...tags, join(work, 'plain.mp4')]),
  run([...input, '-c:v', 'libsvtav1', '-preset', '5', '-crf', '42', '-maxrate', '4M', '-g', '120', '-svtav1-params', 'tune=0:film-grain=0', ...tags, join(work, 'av1.mp4')]),
  run([...input, '-frames:v', '1', join(work, 'first.png')]),
]);
const v = createHash('sha256').update(readFileSync(join(work, 'av1.mp4'))).update(readFileSync(join(work, 'plain.mp4'))).digest('hex').slice(0, 8), out = join(root, 'public/film');
copyFileSync(join(work, 'plain.mp4'), join(out, `dawn.${v}.mp4`)); copyFileSync(join(work, 'av1.mp4'), join(out, `dawn.${v}.av1.mp4`));
writeFileSync(join(root, 'src/film/dawn.json'), JSON.stringify({ v, rows: JSON.parse(readFileSync(join(work, 'rows.json'))) }));
// the picture under the title until the film runs is its first frame
execFileSync('cwebp', ['-quiet', '-q', '78', '-resize', '1920', '0', join(work, 'first.png'), '-o', join(root, 'public/still-wide.webp')]);
execFileSync('cwebp', ['-quiet', '-q', '80', '-crop', '656', '0', '608', '1080', join(work, 'first.png'), '-o', join(root, 'public/still-tall.webp')]);
for (const f of readdirSync(out)) if (f.includes(v) && !f.startsWith('._')) console.log(f, `${(statSync(join(out, f)).size / 1e6).toFixed(1)} MB`);
