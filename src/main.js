import * as THREE from 'three';
import { U } from './core/shared.js';
import { Pipeline } from './core/pipeline.js';
import { fs, drawn } from './core/gpu.js';
import { loadTextures, loadArray } from './core/assets.js';
import { Heightfield } from './world/heightfield.js';
import { buildVegMap } from './world/vegmap.js';
import { loadMassif } from './world/massif.js';
import { createTerrain, LAYERS } from './world/terrain.js';
import { Sky } from './world/sky.js';
import { OceanSim } from './world/oceansim.js';
import { createOcean, Ripples } from './world/ocean.js';
import { Environment } from './env/environment.js';
import { createVegetation } from './veg/vegetation.js';
import { createGrass } from './veg/grass.js';
import { createBuilt } from './world/built.js';
import { createParticles } from './life/particles.js';
import { createFireflies } from './life/fireflies.js';
import { createFish } from './life/fish.js';
import { createCoral } from './world/coral.js';
import { createFauna } from './life/fauna.js';
import { createPlayer } from './player/player.js';
import { initModels, streamHd, timeLine, floraMB } from './core/models.js';
import { createUI, bootProgress, followDownload } from './ui/ui.js';
import { createAudio } from './audio/audio.js';
import { sorry } from './core/sorry.js';
import { DAWN, dawn } from './film/dawn.js';

const params = new URLSearchParams(location.search);

async function boot() {
  if (window.__soft) return; // index.html plays a film instead (public/film/soft.js)
  const canvas = document.getElementById('c');
  // the first minute of the day is on film, and the island's files leave the line to its first seconds
  const film = dawn();
  if (film) await film.head;
  const pipe = new Pipeline(canvas);
  const renderer = pipe.renderer;
  initModels(renderer);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.15, 40000);
  const t0 = performance.now();
  // a clone without the asset bundle says how to get it, instead of failing somewhere in the middle of the boot
  // the Accept header keeps the Vite dev server from answering a missing file with index.html
  const probe = import.meta.env.DEV && await fetch('./assets/models/massif_h.json', { method: 'HEAD', headers: { Accept: 'application/json' } });
  if (probe && (!probe.ok || !(probe.headers.get('content-type') || '').includes('json'))) {
    await bootProgress(0, 'Assets missing: run npm run assets, then reload');
    return;
  }
  await bootProgress(0.06, 'Raising the reef');
  let arrived = followDownload(0.06, 0.3, 'Raising the reef', '/assets/tex/', 30);

  const [tex, layC, layN] = await Promise.all([
    loadTextures(renderer),
    // the ground is seen from a walker's eye: 2K layers on desktop, 1K where memory is tight
    loadArray(LAYERS, 'c', matchMedia('(pointer: coarse)').matches ? 1024 : 2048),
    loadArray(LAYERS, 'n', matchMedia('(pointer: coarse)').matches ? 1024 : 2048),
  ]);
  const tTex = performance.now();
  arrived();
  timeLine();
  await bootProgress(0.3, 'Shaping the island');
  const hf = new Heightfield(renderer);
  hf.generate(await loadMassif());
  U.tHeight.value = hf.tHeight;
  U.tCoast.value = hf.tCoast;
  U.tHorizon.value = hf.rtHorizon.texture;
  U.tWeather.value = hf.tWeather;
  const tGen = performance.now();
  const veg = buildVegMap(hf);
  U.tVegMap.value = veg.tex;
  const tVeg = performance.now();

  await bootProgress(0.42, 'Filling the lagoon');
  const sky = new Sky(renderer);
  scene.add(sky.mesh);
  const terrain = createTerrain(hf, veg.tex, layC, layN);
  scene.add(terrain.mesh);
  const oceanSim = new OceanSim(renderer);
  const ripples = new Ripples(renderer);
  const ocean = createOcean(renderer, oceanSim, ripples);
  scene.add(ocean.mesh);
  console.log(`[ha] tex ${(tTex - t0) | 0}ms gen ${(tGen - tTex) | 0}ms veg ${(tVeg - tGen) | 0}ms`);
  await bootProgress(0.55, 'Growing forty thousand plants');
  arrived = followDownload(0.55, 0.75, 'Growing forty thousand plants', '/assets/flora/', floraMB());
  const mobile = matchMedia('(pointer: coarse)').matches;
  const density = params.has('veg') ? +params.get('veg') : 1;
  const plants = density > 0 ? await createVegetation(renderer, hf, veg, tex, { mobile, density, gallery: params.has('gallery') ? { x: +params.get('gallery').split(',')[0], z: +params.get('gallery').split(',')[1] } : null }) : { group: new THREE.Group(), update() {} };
  scene.add(plants.group);
  const grass = createGrass(layC);
  if (density > 0) scene.add(grass.group);
  arrived();
  await bootProgress(0.75, 'Building the village');
  arrived = followDownload(0.75, 0.94, 'Building the village', '/assets/models/', 54);
  const tB = performance.now();
  const built = await createBuilt(renderer, hf, tex);
  scene.add(built.group, built.fx);
  console.log(`[ha] built ${(performance.now() - tB) | 0}ms`);
  const tF = performance.now();
  const particles = createParticles();
  const fireflies = createFireflies(hf);
  scene.add(fireflies.mesh);
  scene.add(particles.mesh);
  const [fish, fauna, coral] = await Promise.all([createFish(hf), createFauna(hf, particles), createCoral(hf)]);
  scene.add(fish.group, fauna.group, coral.group);
  console.log(`[ha] life ${(performance.now() - tF) | 0}ms, ${fish.sites.length} fish schools`);

  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -80; sc.right = 80; sc.top = 80; sc.bottom = -80; sc.near = 1; sc.far = 900;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  const env = new Environment();
  if (params.has('h')) { env.setHours(parseFloat(params.get('h'))); env.auto = params.has('run'); }
  if (params.has('w')) { env.setWeather(params.get('w'), true); env.autoWeather = false; }
  env.update(0);

  pipe.onResize = (W, H) => sky.setSize(W, H);
  const resize = () => {
    pipe.resize();
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  if (params.has('scale')) { pipe.scale = +params.get('scale'); pipe.lockScale = true; }
  resize();

  // ---------------------------------------------------------------- the player
  const cam = params.get('cam')?.split(',').map(Number) || [168, 6, 700];
  const look = params.get('look')?.split(',').map(Number) || [0, 60, 0];
  camera.position.set(cam[0], cam[1], cam[2]);
  camera.lookAt(look[0], look[1], look[2]);
  camera.updateMatrixWorld();
  const player = await createPlayer({ camera, canvas, hf, ripples, particles, built, coral });
  scene.add(player.boatMesh);
  const audio = film?.audio || createAudio({ env, player, camera, hf, fauna });
  // a print is drawn at its own size for a few frames, whatever scale the screen is held at: the clouds gather
  // their detail over several frames, and the last of them is the picture
  let print = null;
  const takePhoto = (edge) => new Promise((give) => { print = { edge, give, left: 10 }; });
  // billpwchan.art only: that a photograph was taken or a view was sent on, and nothing about who or what
  const said = (step) => { if (/\.billpwchan\.art$/.test(location.hostname) && !navigator.webdriver) navigator.sendBeacon?.(`/visit?e=at&step=${step}`); };
  const ui = createUI({ env, player, camera, audio, takePhoto, said, onEnter: () => { if (!film?.ridden) performance.mark('in'); performance.mark('live'); audio.start(); player.tour.speed = 1; } });
  if (params.has('noui')) document.getElementById('ui').style.display = 'none';
  // straight in for links that place the camera, and for tests; otherwise the tour drifts behind the title
  if (params.has('cam') || params.has('auto')) { ui.enter(); }
  else {
    // the title plays over first light; entering, the day begins
    if (!params.has('h')) env.setHours(5.85);
    player.setMode('tour'); player.tour.speed = 0.55;
  }
  // every material compiled while the title is still up: a coral, a boat or a fish level met for the first time later
  // would otherwise stall the frame that shows it. Compiled against the opaque target, so the variants (linear output,
  // no tone mapping) are the ones the frames use.
  arrived();
  await bootProgress(0.95, 'Mixing the colours');
  performance.mark('down');
  const tC = performance.now();
  renderer.setRenderTarget(pipe.rtOpaque);
  await renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  // and every texture they sample goes up to the GPU now: a map first met mid-flight is decoded, uploaded and
  // mipmapped inside the frame that draws it (50-80 ms for a 2K image). The shader uniforms hold the patched
  // materials' own textures.
  const maps = new Set();
  const take = (v) => { if (v?.isTexture && !v.isRenderTargetTexture && v.version > 0) maps.add(v); };
  scene.traverse((o) => {
    for (const m of o.material ? [o.material].flat() : []) {
      for (const v of Object.values(m)) take(v);
      for (const u of Object.values(renderer.properties.get(m).uniforms || m.uniforms || {})) take(u?.value);
    }
  });
  for (const t of maps) renderer.initTexture(t);
  console.log(`[ha] shaders ${(performance.now() - tC) | 0}ms, ${renderer.info.programs.length} programs, ${maps.size} maps`);
  performance.mark('built');
  bootProgress(1, 'Ready');
  // the island as it is t seconds into the film: its light, its waves, its clouds and the way along the path
  const join = (t) => {
    time = oceanSim.time = t;
    env.setHours(DAWN.hours + t * env.timeScale);
    env.cloudOff.set(U.uWind.value.x, U.uWind.value.y).multiplyScalar(t * 9 * (0.6 + env.cur.wind));
    player.tour.join(t, DAWN.speed);
  };
  // the film fills a wide window by losing its top and bottom: the lens starts from there, and opens in a few seconds
  let lens = 0;
  const zoom = () => { camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(55 / 2)) * (1 + (Math.min(1, 16 / 9 / camera.aspect) - 1) * lens))); camera.updateProjectionMatrix(); };
  let under = film?.on ? 0 : -1; // seconds the island has been drawn behind the film
  if (under < 0) setTimeout(() => { if (!performance.getEntriesByName('ready').length) performance.mark('ready'); film?.leave(); ui.ready(); }, 300);
  else { film.over = true; audio.meet({ env, player, camera, hf, fauna }); lens = 1; zoom(); }

  let last = performance.now();
  let time = 0;
  const cpu = { frame: 0, render: 0 };
  function step(now) {
    const c0 = performance.now();
    const dtMs = Math.max(0, Math.min(now - last, 100)); // the first frame may have begun before the island was finished
    last = now;
    const dt = dtMs / 1000;
    if (under >= 0) { // in step with the film, until the light, the clouds and the frame rate have settled; then it comes through
      join(Math.max(0, film.now(dt) - dt));
      under += dt;
      if (under > 1.6) { under = -1; film.leave(); ui.ready(); }
    } else if (lens > 0) { lens = Math.max(0, lens - dt / 5); zoom(); }
    time += dt;
    if (rolling) pipe.govern(dtMs);
    U.uTime.value = time;
    env.update(dt);

    player.update(dt);
    ui.update(dt);
    audio.update(dt);
    // near plane rides with altitude: depth precision where it is needed, from the beach to the clouds
    const alt = camera.position.y - Math.max(hf.heightAt(camera.position.x, camera.position.z), 0);
    const near = Math.min(Math.max(Math.abs(alt) * 0.012, 0.1), 25);
    if (Math.abs(near - camera.near) > camera.near * 0.1) { camera.near = near; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
    U.uCamUnder.value = camera.position.y < 0 ? 1 : 0;

    // shadow box follows the camera, snapped to shadow texels
    const L = U.uSunDir.value;
    const step = 160 / 2048;
    const tx = Math.round(camera.position.x / step) * step, tz = Math.round(camera.position.z / step) * step;
    sun.target.position.set(tx, 0, tz);
    sun.position.set(tx + L.x * 400, L.y * 400, tz + L.z * 400);
    sun.color.setRGB(U.uSunCol.value.x, U.uSunCol.value.y, U.uSunCol.value.z, THREE.LinearSRGBColorSpace);
    sun.target.updateMatrixWorld();
    sky.setLight(env.cloudDir, env.cloudCol, env.cloudAmb);
    sky.domeMat.uniforms.uMoonPhase.value = env.moonPhase;
    sky.domeMat.uniforms.uRainbow.value = env.rainbow;
    sky.domeMat.uniforms.uCirrus.value = env.cur.cirrus;

    plants.update(camera, sun.target.position);
    grass.update(camera, hf, veg);
    built.update(camera, dt, env);
    fauna.update(camera, dt);
    fish.update(camera);
    coral.update(camera);
    streamHd(scene, camera, time);
    particles.update(dt, camera);
    fireflies.update();
    terrain.update(camera);
    ocean.update(camera, pipe);
    const c1 = performance.now();
    if (print && !print.was) {
      const long = Math.max(innerWidth, innerHeight);
      print.was = { dpr: pipe.dpr, scale: pipe.scale, lock: pipe.lockScale };
      pipe.lockScale = true;
      pipe.dpr = Math.max(pipe.dpr, Math.min(3, print.edge / long));
      pipe.scale = 1;
      pipe.resize();
    }
    pipe.render(scene, camera, { sky, ocean, oceanSim, ripples, hf }, {
      dt, shaftK: 0.6 * (1 - env.night), under: camera.position.y < 0, exposure: env.exposure, nightK: env.night,
      forceSky: time < 0.5, forceHorizon: time < 0.5, sun,
    });
    if (print && --print.left === 0) {
      const c = document.createElement('canvas');
      c.width = canvas.width; c.height = canvas.height;
      c.getContext('2d').drawImage(canvas, 0, 0);
      print.give(c);
    } else if (print && print.left < 0) {
      pipe.dpr = print.was.dpr; pipe.scale = print.was.scale; pipe.lockScale = print.was.lock;
      pipe.resize();
      print = null;
    }
    const c2 = performance.now();
    cpu.frame += (c2 - c0 - cpu.frame) * 0.05;
    cpu.render += (c2 - c1 - cpu.render) * 0.05;
  }
  // What a slow card is short of, by measurement on a slowed-down one: of a frame's 24 ms at the lowest sharpness the land's
  // mesh took 9 and the sea's 7, while grass, shadows and clouds took nothing worth having. So the two meshes go first.
  const leaner = [() => { terrain.thrift(); ocean.thrift(); }, () => { ocean.uniforms.uDbg.value = 1; /* the sea mirrors the sky, no longer the shore */ }];
  const lighten = () => { leaner.shift()?.(); return leaner.length > 0; };
  for (let i = +params.get('lean') || 0; i > 0; i--) lighten();
  pipe.rescue.lighten = leaner.length ? lighten : null;
  // A few frames timed on the card itself, before anybody sees one: a machine far too slow starts at the sharpness it can
  // hold, instead of stuttering its way down to it
  let rolling = false;
  if (!pipe.lockScale) {
    const time = async (n) => { let best = 1e9; for (let i = 0; i < n; i++) { const a = performance.now(); step(a); await drawn(renderer); best = Math.min(best, performance.now() - a); } return best; };
    await time(1); // builds what is left to build
    const whole = window.__ms = await time(3);
    if (whole > 16) {
      const low = pipe.minScale;
      pipe.setScale(low);
      let least = await time(3);
      const fill = Math.max(0.5, (whole - least) / (1 - low * low));
      while (least > 18 && pipe.rescue.save()) least = await time(3);
      const still = Math.max(0, least - fill * low * low);
      pipe.setScale(Math.sqrt(Math.max(13 - still, still * 0.3) / fill));
      window.__ms = least;
    }
  }
  rolling = true;
  const frame = (now) => { requestAnimationFrame(frame); step(now); };
  requestAnimationFrame(frame);
  // a card already short of time at a lower render scale keeps the light plants: the full ones cost it frames
  setTimeout(() => plants.enrich?.(() => pipe.scale > 0.6 || pipe.lockScale)?.catch((e) => console.warn('[ha] full plants', e)), 2500);
  window.__ha = { join, cpu, THREE, fs, pipe, env, camera, hf, terrain, ocean, oceanSim, sky, veg, plants, grass, built, fauna, fish, coral, particles, player, ui, audio, scene, U };
}

boot().catch((e) => {
  const msg = sorry(e);
  bootProgress(0, msg);
  document.querySelector('.intro-load')?.classList.add('failed');
});
