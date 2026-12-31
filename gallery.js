// Walk-through gallery. All content comes from artworks.json; the building sizes itself to fit.
import * as THREE from 'three';

const $ = (s) => document.querySelector(s);
const W = 11, H = 4.6;                       // room width and height, metres
const WALL = 0.5;                            // thickness of the walls between rooms
const DOOR_W = 2.6, DOOR_H = 3.1;
const EYE = 1.6, HANG = 1.7;                 // eye height; height of painting centres
const MAX_W = 2.1, MAX_H = 1.9;              // largest a painting is shown
const MARGIN = 0.6;                          // how close visitors get to walls
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(pointer: coarse)').matches;

const data = await (await fetch('artworks.json')).json();
// Frames are built once, so every picture's proportions must be known up front.
await Promise.all(data.rooms.flatMap((r) => r.works).filter((w) => !w.aspect && (w.image || w.poster)).map((w) => new Promise((done) => {
  const i = new Image();
  i.onload = () => { w.aspect = i.width / i.height; done(); };
  i.onerror = done;
  i.src = w.image || w.poster;
})));
$('#site-title').textContent = document.title = data.title;
$('#site-intro').textContent = data.intro;
if (data.instagram) { $('#instagram').href = data.instagram; $('#instagram').hidden = false; }
await Promise.allSettled([document.fonts.load('60px Marcellus'), document.fonts.load('30px "Alegreya Sans"')]);

const works = [];
data.rooms.forEach((room, r) => room.works.forEach((w) => works.push(Object.assign(w, { room: r, index: works.length }))));
const details = (w) => [w.year, w.medium, w.size].filter(Boolean).join(', ');
const isPlaceholder = (w) => !w.image && !w.video && !w.instagram;

buildList();

/* ---------- renderer ---------- */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('#scene'), antialias: true });
} catch (e) {
  $('#enter').hidden = true;
  $('#controls-hint').textContent = 'This browser cannot show the 3D rooms. Every work is in the list.';
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(0.7);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#1c231f');
scene.add(new THREE.HemisphereLight('#ffffff', '#b3a08a', 2.5));
const sun = new THREE.DirectionalLight('#fff4e2', 0.9);
sun.position.set(2, 6, 4);
scene.add(sun);

// The rig stands on the floor. On screens it carries the yaw; in VR the headset moves inside it.
const rig = new THREE.Group();
const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 120);
camera.position.y = EYE;
rig.add(camera);
scene.add(rig);

/* ---------- drawn textures ---------- */
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const wallShade = canvasTexture(4, 256, (g, w, h) => {
  const s = g.createLinearGradient(0, 0, 0, h);
  [[0, '#bdbdbd'], [0.12, '#e8e8e8'], [0.35, '#ffffff'], [0.8, '#dcdcdc'], [1, '#9c9c9c']].forEach(([p, c]) => s.addColorStop(p, c));
  g.fillStyle = s; g.fillRect(0, 0, w, h);
});
wallShade.repeat.set(1, 1 / H);              // wall geometry uses metres as UVs

const pool = canvasTexture(256, 256, (g, w, h) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const s = g.createRadialGradient(w / 2, h * 0.44, 0, w / 2, h * 0.5, w / 2);
  [[0, '#6f6759'], [0.45, '#453f36'], [0.8, '#15130f'], [1, '#000000']].forEach(([p, c]) => s.addColorStop(p, c));
  g.fillStyle = s; g.fillRect(0, 0, w, h);
});

const shadow = canvasTexture(128, 128, (g, w) => {
  const s = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  s.addColorStop(0, 'rgba(20,14,8,.65)'); s.addColorStop(0.5, 'rgba(20,14,8,.35)'); s.addColorStop(1, 'rgba(20,14,8,0)');
  g.fillStyle = s; g.fillRect(0, 0, w, w);
});

const oak = canvasTexture(1024, 1024, (g, size) => {
  // Herringbone that repeats every 12 plank widths, drawn twice per side so the grain varies.
  const N = 24, L = 6, u = size / N;
  const plank = (x, y, w, h) => {
    const tone = 66 + rand() * 9, hue = 29 + rand() * 5;
    for (const dx of [-N, 0]) for (const dy of [-N, 0]) {
      const X = (x + dx) * u, Y = (y + dy) * u;
      g.fillStyle = `hsl(${hue} 34% ${tone}%)`; g.fillRect(X, Y, w * u, h * u);
      g.strokeStyle = 'rgba(70,42,20,.38)'; g.lineWidth = 1.5; g.strokeRect(X, Y, w * u, h * u);
    }
    g.fillStyle = 'rgba(95,60,30,.09)';
    for (let i = 0; i < 6; i++) {
      const o = rand() * 0.85;
      for (const dx of [-N, 0]) for (const dy of [-N, 0]) {
        if (w > h) g.fillRect((x + dx) * u, (y + dy + o) * u, w * u, 2);
        else g.fillRect((x + dx + o) * u, (y + dy) * u, 2, h * u);
      }
    }
  };
  const m = (v) => ((v % N) + N) % N;
  for (let i = 0; i < N; i++) for (const k of [0, 2 * L]) {
    plank(m(i + k), i, L, 1);
    plank(m(i + k), m(i - 2 * L + 1), 1, L);
  }
});
oak.wrapS = oak.wrapT = THREE.RepeatWrapping;
oak.rotation = Math.PI / 4;

function wrap(g, text, width) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = (lines.at(-1) + ' ' + word).trim();
    if (g.measureText(next).width > width && lines.at(-1)) lines.push(word); else lines[lines.length - 1] = next;
  }
  return lines;
}
const labelTexture = (w) => canvasTexture(512, 288, (g, cw, ch) => {
  g.fillStyle = '#f6f5f0'; g.fillRect(0, 0, cw, ch);
  g.fillStyle = '#1b2420'; g.font = '78px Marcellus'; g.textBaseline = 'top';
  let y = 24;
  for (const l of wrap(g, w.title, cw - 72).slice(0, 2)) { g.fillText(l, 36, y); y += 82; }
  g.fillStyle = '#4c5850'; g.font = '50px "Alegreya Sans"'; y += 6;
  const text = details(w) || (isPlaceholder(w) ? (w.type === 'reel' ? 'Placeholder for a reel' : 'Placeholder for a painting') : w.video ? 'Select to play' : '');
  for (const l of wrap(g, text, cw - 72).slice(0, 2)) { g.fillText(l, 36, y); y += 50; }
});
const lettering = (text) => canvasTexture(1024, 160, (g, w, h) => {
  g.fillStyle = '#f3f1ea'; g.font = '92px Marcellus'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2, w - 40);
});
const blankCanvas = (aspect) => canvasTexture(Math.round(512 * Math.min(1, aspect)), Math.round(512 * Math.min(1, 1 / aspect)), (g, w, h) => {
  g.fillStyle = '#d9d6cc'; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(90,80,60,.07)';
  for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 2, h);
  for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 2);
  g.fillStyle = '#6d6a60'; g.font = '30px "Alegreya Sans"'; g.textAlign = 'center';
  g.fillText('Your painting', w / 2, h / 2 - 6); g.fillText('goes here', w / 2, h / 2 + 30);
});
const reelScreen = (w) => canvasTexture(432, 768, (g, cw, ch) => {
  g.fillStyle = '#10151b'; g.fillRect(0, 0, cw, ch);
  g.strokeStyle = g.fillStyle = '#e9edf2'; g.lineWidth = 5;
  g.beginPath(); g.arc(cw / 2, ch / 2 - 40, 62, 0, 7); g.stroke();
  g.beginPath(); g.moveTo(cw / 2 - 18, ch / 2 - 72); g.lineTo(cw / 2 + 36, ch / 2 - 40); g.lineTo(cw / 2 - 18, ch / 2 - 8); g.fill();
  g.font = '34px "Alegreya Sans"'; g.textAlign = 'center';
  const t = isPlaceholder(w) ? 'Your reel plays here' : w.video ? 'Select to play' : 'Watch on Instagram';
  g.fillText(t, cw / 2, ch / 2 + 90);
});

const unlit = canvasTexture(4, 4, (g) => { g.fillStyle = '#3a3833'; g.fillRect(0, 0, 4, 4); });  // shown until a picture arrives

/* ---------- building ---------- */
const lam = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
const mats = {
  trim: lam('#e6e4dc'), ceiling: lam('#f2f1ec', { emissive: '#77756f' }), frame: lam('#2b2420'), rail: lam('#23282a'),
  mount: lam('#f4f2eb'), seat: lam('#6b4a33'), leg: lam('#2a2c2c'),
  sky: new THREE.MeshBasicMaterial({ color: '#fbfdff' }),
  pool: new THREE.MeshBasicMaterial({ map: pool, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
  shadow: new THREE.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false }),
};
const unitBox = new THREE.BoxGeometry(1, 1, 1), unitPlane = new THREE.PlaneGeometry(1, 1);

const building = new THREE.Group();          // everything the polished floor reflects
scene.add(building);
const itemOf = new Map();                   // picture mesh -> hanging
const blockers = [], hangings = [], rooms = [], walkable = [];

const roomAt = (zz) => { const i = rooms.findIndex((r) => zz >= r.end - WALL / 2); return i < 0 ? rooms.length - 1 : i; };

function box(mat, w, h, d, x, y, z, parent = building) {
  const m = new THREE.Mesh(unitBox, mat);
  m.scale.set(w, h, d); m.position.set(x, y, z); parent.add(m);
  return m;
}
function plane(mat, w, h, parent, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(unitPlane, mat);
  m.scale.set(w, h, 1); m.position.set(x, y, z); parent.add(m);
  return m;
}
// A wall is a group whose local +z faces into the room, origin at floor level in the centre.
function wall(mat, width, x, z, turn, door) {
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = turn;
  const s = new THREE.Shape([[-width / 2, 0], [width / 2, 0], [width / 2, H], [-width / 2, H]].map((p) => new THREE.Vector2(...p)));
  if (door) s.holes.push(new THREE.Path([[-DOOR_W / 2, 0], [-DOOR_W / 2, DOOR_H], [DOOR_W / 2, DOOR_H], [DOOR_W / 2, 0]].map((p) => new THREE.Vector2(...p))));
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s), mat);
  g.add(m); blockers.push(m);
  const spans = door ? [[-(width + DOOR_W) / 4, (width - DOOR_W) / 2], [(width + DOOR_W) / 4, (width - DOOR_W) / 2]] : [[0, width]];
  for (const [cx, w] of spans) box(mats.trim, w, 0.18, 0.04, cx, 0.09, 0.02, g);
  box(mats.trim, width, 0.14, 0.12, 0, H - 0.07, 0.06, g);
  building.add(g);
  return g;
}

let z = 0;
data.rooms.forEach((room, r) => {
  const last = r === data.rooms.length - 1;
  const list = [...room.works];
  const far = list.splice(0, last ? 1 : 2);
  const left = list.splice(0, Math.ceil(list.length / 2)), right = list;
  const D = Math.max(9, Math.max(left.length, right.length) * 3.4 + 2.4);
  const near = z, end = z - D, mid = z - D / 2;
  const mat = lam(room.wall, { map: wallShade });

  const front = wall(mat, W, 0, near, Math.PI, r > 0);
  const back = wall(mat, W, 0, end, 0, !last);
  const lw = wall(mat, D, -W / 2, mid, Math.PI / 2), rw = wall(mat, D, W / 2, mid, -Math.PI / 2);

  if (last) far.forEach((w) => hang(w, back, 0));
  else far.forEach((w, i) => hang(w, back, (i ? 1 : -1) * (W + DOOR_W) / 4));
  const spread = (arr, g, dir) => arr.forEach((w, i) => hang(w, g, dir * ((i + 0.5) / arr.length - 0.5) * (D - 1.6)));
  spread(left, lw, 1);                       // near end to far end
  spread(right, rw, -1);

  const sign = (text, g) => plane(new THREE.MeshBasicMaterial({ map: lettering(text), transparent: true, depthWrite: false }), 5.4, 0.84, g, 0, (DOOR_H + H) / 2 - 0.04, 0.02).renderOrder = 2;
  if (!last) sign(data.rooms[r + 1].name, back);
  if (r > 0) sign(data.rooms[r - 1].name, front); else sign(data.title, front);

  // Ceiling, skylight and lighting rails
  const c = plane(mats.ceiling, W, D, building, 0, H, mid); c.rotation.x = Math.PI / 2;
  const s = plane(mats.sky, 4, D - 3, building, 0, H - 0.01, mid); s.rotation.x = Math.PI / 2;
  for (const x of [-2, -0.67, 0.67, 2]) box(mats.trim, 0.07, 0.12, D - 3, x, H - 0.06, mid);
  const bars = Math.round((D - 3) / 1.6);
  for (let i = 0; i <= bars; i++) box(mats.trim, 4.07, 0.12, 0.07, 0, H - 0.06, near - 1.5 - ((D - 3) * i) / bars);
  for (const x of [-3.4, 3.4]) box(mats.rail, 0.05, 0.05, D - 1.2, x, H - 0.25, mid);

  // Bench
  box(mats.seat, 0.6, 0.09, 2.1, 0, 0.44, mid);
  for (const dz of [-0.8, 0.8]) box(mats.leg, 0.5, 0.4, 0.06, 0, 0.2, mid + dz);
  const sh = plane(mats.shadow, 1.3, 2.9, scene, 0, 0.006, mid); sh.rotation.x = -Math.PI / 2; sh.renderOrder = 2;

  rooms.push({ near, end, mid });
  walkable.push([-W / 2 + MARGIN, W / 2 - MARGIN, end + MARGIN, near - MARGIN]);
  if (!last) {
    const dz = end - WALL / 2;
    for (const x of [-1, 1]) box(mats.trim, 0.12, DOOR_H, WALL + 0.08, x * (DOOR_W / 2 - 0.04), DOOR_H / 2, dz);
    box(mats.trim, DOOR_W + 0.04, 0.12, WALL + 0.08, 0, DOOR_H - 0.04, dz);
    walkable.push([-DOOR_W / 2 + 0.35, DOOR_W / 2 - 0.35, end - WALL - MARGIN - 0.1, end + MARGIN + 0.1]);
  }
  z = end - WALL;
});
const length = -z - WALL;

function hang(work, wallGroup, x) {
  const reel = work.type === 'reel';
  const g = new THREE.Group();
  g.position.set(x, HANG, 0);
  wallGroup.add(g);
  const light = plane(mats.pool, 3.7, 4.2, g, 0, 0.1, 0.012); light.renderOrder = 2;
  const frame = box(reel ? mats.rail : mats.frame, 1, 1, 0.07, 0, 0, 0.035, g);
  const mount = reel ? null : plane(mats.mount, 1, 1, g, 0, 0, 0.0715);
  const surface = new THREE.MeshBasicMaterial({ toneMapped: false });
  const picture = plane(surface, 1, 1, g, 0, 0, 0.074);
  const label = plane(new THREE.MeshBasicMaterial({ map: labelTexture(work) }), 0.4, 0.225, g, 0, 0, 0.02);
  label.userData.label = true;
  const item = { work, picture, label, surface, wallGroup, x };
  itemOf.set(picture, item);
  item.fit = (aspect) => {
    let h = Math.min(MAX_H, MAX_W / aspect), w = h * aspect;
    picture.scale.set(w, h, 1);
    const m = reel ? 0 : 0.09, f = reel ? 0.03 : 0.045;
    mount?.scale.set(w + 2 * m, h + 2 * m, 1);
    frame.scale.set(w + 2 * (m + f), h + 2 * (m + f), 0.07);
    label.position.set(w / 2 + m + f + 0.32, -h / 2 + 0.1, 0.02);
    item.stand = Math.max(1.9, h * 1.25, w * 1.15);
  };
  item.blank = work.image || work.poster ? unlit : reel ? reelScreen(work) : blankCanvas(work.aspect || 1);
  surface.map = item.blank;
  item.fit(work.aspect || (reel ? 9 / 16 : 1));
  hangings[work.index] = item;
}

// Lamps on the rails, one per work
const lamps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.065, 0.2, 12), mats.rail, hangings.length);
scene.updateMatrixWorld(true);
// The tour zigzags down each room and finishes at the far wall, beside the next doorway.
hangings.forEach((h) => { h.point = h.picture.getWorldPosition(new THREE.Vector3()); });
hangings.sort((a, b) => a.work.room - b.work.room || Math.round((b.point.z - a.point.z) * 2) || a.point.x - b.point.x);
hangings.forEach((h, i) => {
  h.work.index = i;
  h.normal = new THREE.Vector3(0, 0, 1).transformDirection(h.wallGroup.matrixWorld);
  const from = h.point.clone().addScaledVector(h.normal, 2.05); from.y = H - 0.36;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), h.point.clone().sub(from).normalize());
  lamps.setMatrixAt(i, new THREE.Matrix4().compose(from, q, new THREE.Vector3(1, 1, 1)));
});
scene.add(lamps);

// Headsets need few draw calls: bake each room's fixed parts into one mesh per material.
{
  const fixed = new Set([...Object.values(mats), ...blockers.map((m) => m.material)]);
  const buckets = new Map();
  building.traverse((o) => {
    if (!o.isMesh || !fixed.has(o.material)) return;
    const key = roomAt(o.getWorldPosition(new THREE.Vector3()).z) + '|' + o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(o);
  });
  const walls = new Set(blockers);
  blockers.length = 0;
  for (const parts of buckets.values()) {
    const out = { position: [], normal: [], uv: [] }, index = [];
    for (const o of parts) {
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld), base = out.position.length / 3;
      for (const k in out) for (const v of g.attributes[k].array) out[k].push(v);
      for (const v of g.index.array) index.push(v + base);
      o.removeFromParent();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(out.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
    g.setIndex(index);
    const m = new THREE.Mesh(g, parts[0].material);
    if (m.material === mats.pool) m.renderOrder = 2;
    building.add(m);
    if (walls.has(parts[0])) blockers.push(m);
  }
}

// Polished floor: a mirrored copy of the building shows through, more strongly at shallow angles.
const mirror = building.clone();
mirror.scale.y = -1;
const mirrored = new Map(), dropped = [];
mirror.traverse((o) => {
  if (o.renderOrder === 2) o.renderOrder = 0;
  if (o.userData.label) dropped.push(o); else if (o.isMesh) mirrored.set(o.material, o);
});
dropped.forEach((o) => o.removeFromParent());
hangings.forEach((h) => { h.reflection = mirrored.get(h.surface); });
scene.add(mirror);
oak.repeat.set(W / 2.4, W / 2.4);
const floorGeo = new THREE.PlaneGeometry(W, length);
floorGeo.attributes.uv.array.forEach((v, i, a) => { if (i % 2) a[i] = v * (length / W); });
const floorMat = lam('#cfc4b4', { map: oak, transparent: true });
floorMat.onBeforeCompile = (s) => {
  s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>',
    `float graze = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
     diffuseColor.a = mix(0.95, 0.66, graze);
     #include <opaque_fragment>`);
};
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.rotation.x = -Math.PI / 2; floor.position.z = -length / 2; floor.renderOrder = 1;
scene.add(floor);

const marker = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.25, 40), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.85, depthWrite: false }));
marker.rotation.x = -Math.PI / 2; marker.position.y = 0.012; marker.renderOrder = 3; marker.visible = false;
scene.add(marker);

/* ---------- picture loading: only rooms near the visitor stay in memory ---------- */
const loader = new THREE.TextureLoader();
function manageTextures(roomIndex) {
  for (const h of hangings) {
    // Beyond the next room only what faces the doorways can be seen.
    const gap = Math.abs(h.work.room - roomIndex);
    h.picture.visible = gap <= 1 || Math.abs(h.normal.z) > 0.5;
    h.reflection.visible = h.picture.visible && gap <= 1;
    h.label.visible = gap <= 1;
    const src = h.work.image || h.work.poster;
    if (!src || h.playing) continue;
    const close = Math.abs(h.work.room - roomIndex) <= 1;
    if (close && !h.wanted) {
      h.wanted = true;
      loader.load(src, (t) => {
        if (!h.wanted) return t.dispose();
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        h.loaded = t;
        if (!h.playing) { h.surface.map = t; h.surface.needsUpdate = true; }
      }, undefined, () => console.warn('Could not load', src));
    } else if (!close && h.wanted) {
      h.wanted = false;
      h.surface.map = h.blank;
      h.loaded?.dispose(); h.loaded = null;
    }
  }
}

/* ---------- moving ---------- */
let yaw = 0, pitch = 0, glide = null, current = -1, started = false;
const inVR = () => renderer.xr.isPresenting;
const allowed = (x, zz) => walkable.some(([a, b, c, d]) => x >= a && x <= b && zz >= c && zz <= d);
const head = new THREE.Vector3(), tmp = new THREE.Vector3();
const headPos = () => camera.getWorldPosition(head);
const headYaw = () => { camera.getWorldDirection(tmp); return Math.atan2(-tmp.x, -tmp.z); };

function turnAroundHead(angle) {
  headPos();
  rig.position.sub(head).applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle).add(head);
  rig.position.y = 0; rig.rotation.y += angle; yaw = rig.rotation.y;
  rig.updateMatrixWorld(true);
}
function placeHead(x, zz, faceYaw) {
  if (faceYaw !== undefined) turnAroundHead(faceYaw - headYaw());
  headPos();
  rig.position.x += x - head.x; rig.position.z += zz - head.z;
  rig.updateMatrixWorld(true);
}

const fade = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshBasicMaterial({ color: '#000', side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
fade.renderOrder = 99; fade.visible = false; camera.add(fade);
let jump = null;

function goTo(x, zz, faceYaw, facePitch = 0) {
  if (inVR()) { jump = { x, z: zz, faceYaw, t: 0, moved: false }; return; }
  if (calm) {
    rig.position.set(x, 0, zz);
    if (faceYaw !== undefined) { yaw = faceYaw; pitch = facePitch; }
    return;
  }
  // Walk through the doorways between here and there rather than through walls.
  const pts = [new THREE.Vector3(rig.position.x, 0, rig.position.z)];
  const a = roomAt(rig.position.z), b = roomAt(zz), step = Math.sign(b - a);
  for (let r = a; r !== b; r += step) {
    const d = rooms[step > 0 ? r : r - 1].end;
    const inOut = [d + 0.7, d - WALL - 0.7];
    if (step < 0) inOut.reverse();
    inOut.forEach((v) => pts.push(new THREE.Vector3(0, 0, v)));
  }
  pts.push(new THREE.Vector3(x, 0, zz));
  const lens = pts.slice(1).map((p, i) => p.distanceTo(pts[i]));
  const total = lens.reduce((s, v) => s + v, 0);
  let turn = 0;
  if (faceYaw !== undefined) turn = Math.atan2(Math.sin(faceYaw - yaw), Math.cos(faceYaw - yaw));
  glide = { pts, lens, total, t: 0, time: THREE.MathUtils.clamp(total / 4.5, 0.7, 4), yaw0: yaw, turn, pitch0: pitch, pitch1: faceYaw === undefined ? pitch : facePitch };
}

function visit(i) {
  current = (i + hangings.length) % hangings.length;
  const h = hangings[current];
  const fit = inVR() ? 1 : Math.max(1, 0.95 / camera.aspect);
  const d = Math.min(h.stand * fit, W / 2 + 1);
  const p = h.point.clone().addScaledVector(h.normal, d);
  goTo(p.x, p.z, Math.atan2(h.normal.x, h.normal.z), 0);
  caption(h.work);
}
function caption(w) {
  const el = $('#caption');
  el.textContent = w ? w.title : data.rooms[roomAt(rig.position.z)].name;
  const sub = document.createElement('span');
  sub.textContent = w ? details(w) || `${data.rooms[w.room].name}, ${w.index + 1} of ${works.length}` : 'Select a painting or a spot on the floor';
  el.append(sub);
}

/* ---------- choosing things ---------- */
const ray = new THREE.Raycaster();
const pictures = hangings.map((h) => h.picture);
const targets = [...pictures, floor, ...blockers];
function pick() {
  const hit = ray.intersectObjects(targets, false)[0];
  if (!hit) return null;
  if (itemOf.has(hit.object)) return { item: itemOf.get(hit.object), hit };
  if (hit.object === floor && allowed(hit.point.x, hit.point.z)) return { floor: hit.point, hit };
  return { hit };
}
function act(p) {
  if (!p) return;
  if (p.item) {
    const again = current === p.item.work.index;
    if (p.item.work.video && (again || inVR())) toggleVideo(p.item);
    if (again && !inVR()) { if (!p.item.work.video) openViewer(p.item.work); } else visit(p.item.work.index);
  } else if (p.floor) { current = -1; goTo(p.floor.x, p.floor.z); caption(null); }
}

function toggleVideo(h) {
  if (!h.video) {
    h.video = Object.assign(document.createElement('video'), { src: h.work.video, loop: true, playsInline: true });
    h.videoMap = new THREE.VideoTexture(h.video);
    h.videoMap.colorSpace = THREE.SRGBColorSpace;
  }
  if (!h.video.paused) { h.video.pause(); return; }
  hangings.forEach((o) => o.video?.pause());
  h.video.play().then(() => {
    h.playing = true; h.surface.map = h.videoMap; h.surface.needsUpdate = true;
  }).catch((e) => console.warn('Video could not play', e));
}

/* ---------- mouse, touch, keyboard ---------- */
const canvas = renderer.domElement, pointer = new THREE.Vector2();
let drag = null;
const aim = (e) => { pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); ray.setFromCamera(pointer, camera); };
canvas.addEventListener('pointerdown', (e) => { if (!started) return; drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!started) return;
  if (drag && drag.id === e.pointerId) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
    if (drag.moved > 6) {
      if (glide) { glide.turn = 0; glide.yaw0 = yaw; glide.pitch0 = glide.pitch1 = pitch; glide.free = true; }
      yaw += dx * 0.0035; pitch = THREE.MathUtils.clamp(pitch + dy * 0.0035, -1.2, 1.2);
      marker.visible = false;
    }
  } else if (e.pointerType === 'mouse') {
    aim(e); const p = pick();
    canvas.style.cursor = p?.item || p?.floor ? 'pointer' : 'grab';
    marker.visible = !!p?.floor;
    if (p?.floor) marker.position.set(p.floor.x, 0.012, p.floor.z);
  }
});
canvas.addEventListener('pointerup', (e) => { if (drag && drag.moved <= 6) { aim(e); act(pick()); } drag = null; });
canvas.addEventListener('pointercancel', () => { drag = null; });

const keys = new Set();
addEventListener('keydown', (e) => {
  if (!started || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'n') visit(current + 1);
  if (e.key === 'p') visit(current < 0 ? hangings.length - 1 : current - 1);
  if (e.key.startsWith('Arrow')) e.preventDefault();
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function walk(forward, side, facing, dt, speed) {
  const dx = (-Math.sin(facing) * forward + Math.cos(facing) * side) * speed * dt;
  const dz = (-Math.cos(facing) * forward - Math.sin(facing) * side) * speed * dt;
  headPos();
  // If a headset wearer has physically stepped past a wall, still let them walk back.
  const out = !allowed(head.x, head.z);
  if (out || allowed(head.x + dx, head.z)) { rig.position.x += dx; head.x += dx; }
  if (out || allowed(head.x, head.z + dz)) rig.position.z += dz;
}

/* ---------- VR controllers and hands ---------- */
const hands = [0, 1].map((i) => {
  const c = renderer.xr.getController(i);
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.004, 1, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.5), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.6 }));
  const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.09, 4, 10).rotateX(Math.PI / 2), lam('#30383a'));
  const h = { c, line, grip, source: null, fire: false, turned: false };
  c.addEventListener('connected', (e) => {
    h.source = e.data;
    line.visible = e.data.targetRayMode === 'tracked-pointer';
    grip.visible = line.visible && !e.data.hand;
  });
  c.addEventListener('disconnected', () => { h.source = null; });
  c.addEventListener('selectstart', () => { h.fire = true; });
  c.add(line, grip); rig.add(c);
  return h;
});

function updateHands(dt) {
  marker.visible = false;
  for (const h of hands) {
    if (!h.source) continue;
    ray.ray.origin.setFromMatrixPosition(h.c.matrixWorld);
    ray.ray.direction.set(0, 0, -1).transformDirection(h.c.matrixWorld);
    const p = pick();
    h.line.scale.z = p ? Math.min(p.hit.distance, 12) : 5;
    h.line.material.color.set(p?.item || p?.floor ? '#f4c65d' : '#ffffff');
    if (p?.floor) { marker.visible = true; marker.position.set(p.floor.x, 0.012, p.floor.z); }
    if (h.fire) { h.fire = false; if (!jump) act(p); }
    const ax = h.source.gamepad?.axes;
    if (!ax || ax.length < 2) continue;
    const x = ax.length > 3 ? ax[2] : ax[0], y = ax.length > 3 ? ax[3] : ax[1];
    if (h.source.handedness === 'left') {
      if (Math.hypot(x, y) > 0.2) walk(-y, x, headYaw(), dt, 1.6);
    } else if (Math.abs(x) > 0.6) {
      if (!h.turned) { turnAroundHead(-Math.sign(x) * Math.PI / 6); h.turned = true; }
    } else if (Math.abs(x) < 0.3) h.turned = false;
  }
}

async function enterVR() {
  let session;
  try {
    session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking'] });
    await renderer.xr.setSession(session);
  } catch (e) {
    console.warn(e);
    session?.end();
    for (const b of document.querySelectorAll('.vr')) b.textContent = 'VR did not start. Try again';
    return;
  }
  start(); glide = null; pitch = 0; camera.rotation.set(0, 0, 0);
  session.addEventListener('end', () => {
    // Keep the visitor where they were standing in the headset.
    const x = THREE.MathUtils.clamp(lastHead.x, -W / 2 + MARGIN, W / 2 - MARGIN);
    rig.position.set(x, 0, lastHead.z); yaw = lastHead.yaw; pitch = 0;
    camera.position.set(0, EYE, 0); camera.rotation.set(0, 0, 0); camera.scale.set(1, 1, 1);
    camera.fov = 62; jump = null; fade.visible = marker.visible = false; resize();
  });
}
const lastHead = { x: 0, z: 0, yaw: 0 };
navigator.xr?.isSessionSupported('immersive-vr').then((ok) => {
  if (ok) document.querySelectorAll('.vr').forEach((b) => { b.hidden = false; b.onclick = enterVR; });
}).catch(() => {});

/* ---------- page interface ---------- */
function start() {
  if (started) return;
  started = true;
  $('#intro').hidden = true; $('#bar').hidden = $('#corner').hidden = false;
  caption(null);
}
function buildList() {
  const body = $('#list-body');
  data.rooms.forEach((room) => {
    const h = document.createElement('h3'); h.textContent = room.name;
    const ul = document.createElement('ul');
    room.works.forEach((w) => {
      const li = document.createElement('li'), b = document.createElement('button');
      let pic;
      if (w.image || w.poster) pic = Object.assign(new Image(), { loading: 'lazy', src: (w.image || w.poster).replace('art/', 'art/thumb/'), alt: '' });
      else { pic = document.createElement('span'); pic.className = 'blank'; pic.textContent = isPlaceholder(w) ? 'Placeholder' : 'Reel'; }
      const t = document.createElement('span'); t.textContent = [w.title, details(w)].filter(Boolean).join(', ');
      b.append(pic, t); b.onclick = () => openViewer(w); b.disabled = isPlaceholder(w);
      li.append(b); ul.append(li);
    });
    body.append(h, ul);
  });
  document.querySelectorAll('.open-list').forEach((b) => { b.onclick = () => $('#list').showModal(); });
  document.querySelectorAll('dialog').forEach((d) => {
    d.querySelector('.close').onclick = () => d.close();
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  });
  $('#viewer').addEventListener('close', () => $('#viewer-body').replaceChildren());
}
function openViewer(w) {
  if (isPlaceholder(w)) return;
  $('#viewer-title').textContent = w.title;
  let el;
  const id = w.instagram?.match(/instagram\.com\/(?:[\w.]+\/)?(?:reels?|p)\/([\w-]+)/)?.[1];
  if (w.video) el = Object.assign(document.createElement('video'), { src: w.video, controls: true, playsInline: true });
  else if (id) el = Object.assign(document.createElement('iframe'), { src: `https://www.instagram.com/reel/${id}/embed/`, title: w.title, allowFullscreen: true });
  else el = Object.assign(new Image(), { src: w.image, alt: w.title });
  const p = document.createElement('p'); p.textContent = [details(w), w.note].filter(Boolean).join('. ');
  $('#viewer-body').replaceChildren(el, p);
  $('#viewer').showModal();
}
$('#enter').onclick = () => { start(); goTo(0, rooms[0].near - 2.6, 0); };
$('#prev').onclick = () => visit(current < 0 ? hangings.length - 1 : current - 1);
$('#next').onclick = () => visit(current + 1);
$('#controls-hint').textContent = touch
  ? 'Drag to look around. Tap the floor to walk, or tap a painting to stand in front of it.'
  : 'Drag to look around. Click the floor or a painting to walk there, or use the W A S D and arrow keys.';

function resize() {
  if (inVR()) return;
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 74 : 62;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

/* ---------- frame loop ---------- */
rig.position.set(0, 0, rooms[0].near - 1);
let before = 0, lastRoom = -1;
renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - before) / 1000, 0.1); before = now;
  if (inVR()) {
    updateHands(dt);
    if (jump) {
      jump.t += dt;
      if (jump.t >= 0.14 && !jump.moved) { placeHead(jump.x, jump.z, jump.faceYaw); jump.moved = true; }
      fade.visible = true;
      fade.material.opacity = jump.moved ? Math.max(0, 1 - (jump.t - 0.14) / 0.2) : Math.min(1, jump.t / 0.12);
      if (jump.moved && fade.material.opacity === 0) { jump = null; fade.visible = false; }
    }
    headPos(); Object.assign(lastHead, { x: head.x, z: head.z, yaw: headYaw() });
  } else {
    const k = (...c) => c.some((v) => keys.has(v));
    const f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), s = k('KeyD') - k('KeyA'), t = k('ArrowLeft') - k('ArrowRight');
    if (f || s || t) {
      glide = null; yaw += t * dt * 1.8;
      if (f || s) { if (current >= 0) current = -1; walk(f, s, yaw, dt, k('ShiftLeft') ? 5 : 2.8); caption(null); }
    }
    if (glide) {
      glide.t = Math.min(1, glide.t + dt / glide.time);
      const e = glide.t * glide.t * (3 - 2 * glide.t);
      let d = e * glide.total, i = 0;
      while (i < glide.lens.length - 1 && d > glide.lens[i]) d -= glide.lens[i++];
      rig.position.lerpVectors(glide.pts[i], glide.pts[i + 1], glide.lens[i] ? Math.min(1, d / glide.lens[i]) : 1);
      if (!glide.free) { yaw = glide.yaw0 + glide.turn * e; pitch = THREE.MathUtils.lerp(glide.pitch0, glide.pitch1, e); }
      if (glide.t === 1) glide = null;
    }
    rig.rotation.y = yaw; camera.rotation.x = pitch;
    headPos();
  }
  const r = roomAt(head.z);
  if (r !== lastRoom) { lastRoom = r; manageTextures(r); if (current < 0 && started) caption(null); }
  for (const h of hangings) if (h.video && !h.video.paused) {
    const away = h.point.distanceTo(head);
    h.video.volume = THREE.MathUtils.clamp(1.3 - away / 8, 0, 1);
    if (away > 11) h.video.pause();
  }
  renderer.render(scene, camera);
});
$('#enter').disabled = false;
$('#enter').textContent = 'Enter the gallery';

// Small read-out used by automated checks
window.galleryState = () => ({ room: lastRoom, x: head.x, z: head.z, yaw: inVR() ? headYaw() : yaw, current, vr: inVR(), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, points: hangings.map((h) => h.point.toArray()) });
window.galleryState.go = goTo;
