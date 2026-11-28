/* ══════════════════════════════════════════════════════════════════════════
   Ink Landscape — a bamboo gorge with a waterfall, in Three.js

   Shared by the site hero and the standalone page, so the two can never
   drift apart. Pass interactive:true for orbit + zoom (the standalone
   page); the hero leaves it off so the wheel keeps scrolling the document.
   ══════════════════════════════════════════════════════════════════════════ */
import * as THREE from 'three';
import { OrbitControls } from './three/OrbitControls.js';

export function mountInkLandscape({ canvas, interactive = false, panX = 0, turnX = 0, liftY = 0, backZ = 0, moonX = 0.70, moonY = 0.86, moonS = 1 }) {
// moonX / moonY: the moon's place in the frame, as fractions of its half-width
// and half-height (+ right / up); moonS scales its size. Rendered wallpapers move it; the hero keeps the default.
// backZ stands the eye further back down the valley, widening the frame.
// liftY raises the eye a little and tips the gaze up by more, opening sky
// above the ridgeline for the moon and the birds to sit apart in.
// turnX turns only the gaze, from where the eye already stands: the falls
// slides further aside and the cliff beyond it comes to stand behind the
// text. Moving the eye that far instead parks it inside the right bank.
// panX swings the aim sideways without moving the eye, so the falls lands off
// to one side of the frame — room for a column of text that would otherwise
// sit right on top of it.
/* Measure the box the canvas is meant to fill, not the canvas itself, and clamp
   it. If the canvas ever ends up in flow, its own measurement feeds back into
   the layout and the two ratchet each other up without limit. */
const box = canvas.parentElement || canvas;
const sizeOf = () => {
  const r = box.getBoundingClientRect();
  return {
    w: Math.min(Math.max(1, Math.round(r.width)), 4096),
    h: Math.min(Math.max(1, Math.round(r.height)), 4096),
  };
};
let { w: VW, h: VH } = sizeOf();

/* ══════════════════════════════════════════════════════════════
   Palette
   ══════════════════════════════════════════════════════════════ */
const PAPER = new THREE.Color('#f1efe9');   // the page colour the hero has to meet

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Phones and small machines get the same scene with a lighter hand: fewer noise
// octaves, a smaller shadow map, native-ish pixel density.
const lowPower = matchMedia('(max-width: 720px)').matches
              || (navigator.hardwareConcurrency || 8) <= 4;

/* ── renderer ─────────────────────────────────────────────────
   Linear lighting, filmic tone mapping, sRGB out. Every custom shader ends in
   the tonemapping + colorspace chunks so it goes through the same curve as the
   sky; before this the shaders wrote linear values straight to the screen and
   the whole scene sat darker than its own fog colour. */
const renderer = new THREE.WebGLRenderer({ antialias: true, canvas });
renderer.setPixelRatio(Math.min(devicePixelRatio, lowPower ? 1.25 : 1.5));
renderer.setSize(VW, VH, false);   // false: never write inline CSS size onto the canvas
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.6;   // three's ACES divides by 0.6: this is neutral
renderer.setClearColor(PAPER, 1);
// The sun never moves and the only thing that does — bamboo swaying — is too
// slight to show in a shadow, so the shadow map is drawn exactly once.
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

/* The sky is brighter than paper white on purpose: the film curve pulls it
   back down, and it has to land on the page's own colour for the hero to melt
   into the page. Fog uses the same value so distance dissolves into the sky
   rather than into a band slightly darker than it. */
const SKY_GAIN = 3.4;
const SKY = PAPER.clone().multiplyScalar(SKY_GAIN);

const scene  = new THREE.Scene();
scene.fog    = new THREE.FogExp2(SKY, 0.0025);

/* ── one light for everything ─────────────────────────────────
   A soft, high sun from the right, and a strong overcast sky: a misty gorge is
   lit mostly by the sky, with the sun only raking the rock enough to show it. */
const SUN_DIR = new THREE.Vector3(0.55, 0.62, 0.35).normalize();
const LIGHTING = {
  sunDir:    { value: SUN_DIR },
  sunColor:  { value: new THREE.Color(1.00, 0.93, 0.82).multiplyScalar(2.1) },
  skyAmb:    { value: new THREE.Color(0.74, 0.81, 0.86) },
  groundAmb: { value: new THREE.Color(0.30, 0.31, 0.28) },
  mistTime:  { value: 0 },
  mistCol:   { value: SKY.clone().multiplyScalar(0.80) },
};
const LIGHT_GLSL = /* glsl */`
  uniform vec3 sunDir, sunColor, skyAmb, groundAmb;
  // Lambert from the sun, hemisphere ambient from sky and ground. AO darkens
  // only the ambient: occlusion is about sky you cannot see, not the sun.
  vec3 shadeLit(vec3 albedo, vec3 N, float shadow, float ao) {
    float ndl = max(dot(N, sunDir), 0.0);
    vec3 amb  = mix(groundAmb, skyAmb, N.y * 0.5 + 0.5);
    return albedo * (sunColor * ndl * shadow + amb * ao);
  }`;

/* Procedural 3D value noise. Solid noise needs no UV layout and no triplanar
   blending — it is defined everywhere in space, so a cliff face and a ledge
   top read from the same rock. OCTAVES is a compile-time define so phones can
   run fewer. */
const NOISE_GLSL = /* glsl */`
  #ifndef OCTAVES
  #define OCTAVES 5
  #endif
  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise3(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
                   mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
                   mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm3(vec3 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < OCTAVES; i++) {
      s += a * noise3(p);
      p = p * 2.03 + vec3(1.7, 9.2, 3.1);
      a *= 0.5;
    }
    return s;
  }
  // Bump a normal by a scalar height field using screen-space derivatives —
  // relief with no extra geometry and no tangent frame.
  vec3 perturbNormal(vec3 pos, vec3 N, float h, float strength) {
    vec3 dpdx = dFdx(pos), dpdy = dFdy(pos);
    float dhdx = dFdx(h), dhdy = dFdy(h);
    vec3 r1 = cross(dpdy, N), r2 = cross(N, dpdx);
    float det = dot(dpdx, r1);
    vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
    return normalize(abs(det) * N - strength * grad);
  }`;

/* Valley mist. Dense at the water and thinning with height, so it lies in the
   gorge instead of hanging evenly over everything the way distance fog does.
   The exponential height falloff is integrated exactly along the view ray,
   then a slow noise field breaks it into drifting banks. Needs NOISE_GLSL. */
const MIST_GLSL = /* glsl */`
  uniform float mistTime;
  uniform vec3  mistCol;
  vec3 applyMist(vec3 col, vec3 wp) {
    vec3  d  = wp - cameraPosition;
    float t  = length(d);
    float ry = d.y / max(t, 1e-4);
    ry = abs(ry) < 1e-3 ? 1e-3 : ry;
    const float A = 0.0050;    // density at the waterline
    const float B = 0.30;      // thins by e every ~3.3 units of height
    float f = (A / B) * exp(-B * cameraPosition.y) * (1.0 - exp(-t * ry * B)) / ry;
    vec2  q = wp.xz * 0.035 - vec2(mistTime * 0.020, mistTime * 0.008);   // drifts downwind (+x)
    float bank = noise3(vec3(q, mistTime * 0.015)) * 0.65
               + noise3(vec3(q * 2.3, 1.7 + mistTime * 0.02)) * 0.35;
    // contrast the field so there are clear lanes between banks — an even
    // veil reads as haze, not as mist moving through a gorge
    f *= 0.12 + 1.8 * smoothstep(0.28, 0.74, bank);
    return mix(col, mistCol, 1.0 - exp(-f));
  }`;

// Materials that receive the sun's shadow need three's light uniforms merged in;
// the shared lighting uniforms are then attached by reference.
const litUniforms = extra => {
  const u = THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog, extra]);
  return Object.assign(u, LIGHTING);
};
const SHADOW_PARS_FRAG = /* glsl */`
  #include <packing>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>`;
const DEFINES = { OCTAVES: lowPower ? 3 : 5 };

const camera = new THREE.PerspectiveCamera(40, VW / VH, 0.1, 700);
/* Cap the horizontal field of view. On a very wide, short band (an ultrawide
   monitor) a fixed 40° vertical view swept the frame out sideways until the
   bank right beside the eye filled the edge as a dark slab. Past the hero's
   designed shape the view narrows vertically instead of widening. */
const MAX_TAN_H = 1.6;    // about 58° either side
const fitFov = () => {
  const a = camera.aspect;
  camera.fov = Math.min(40, THREE.MathUtils.radToDeg(2 * Math.atan(MAX_TAN_H / a)));
  camera.updateProjectionMatrix();
};
fitFov();
camera.position.set(0, 5.2, 34);

/* ── noise: value fbm + ridged multifractal ─────────────────── */
const hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123; return n - Math.floor(n); };
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}
// `soft` rounds the crease each octave folds along (a smooth |n|), which is
// what turns a knife-edge ridge into a rounded shoulder
function ridged(x, y, oct = 5, soft = 0) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    let n = vnoise(x * f, y * f) * 2 - 1;
    n = 1 - Math.sqrt(n * n + soft); n *= n;
    sum += n * amp; norm += amp;
    amp *= 0.5; f *= 2.03;
  }
  return sum / norm;
}
const sstep = (e0, e1, x) => { const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t); };

/* the river meanders — terrain is carved around this centreline */
const riverX = z => Math.sin(z * 0.015) * 4.5 + Math.sin(z * 0.0055) * 3.0;

/* The valley floor sits one step higher upstream, so the stream has to fall
   to reach the viewer. Terrain and water both ride this same curve. */
/* A short z-span makes the bed a cliff rather than a ramp; the falling sheet
   itself is a dedicated mesh hung in front of it. */
const FALL_TOP = -56, FALL_BOT = -50, FALL_H = 24;
const bedAt = z => FALL_H * (1 - sstep(FALL_TOP, FALL_BOT, z));

const LIP_CX = riverX(FALL_TOP - 0.5);

/* Below the pool the reach swings in an S on its way to the eye instead of
   running straight out of frame. Zero at the falls, so the lip and the
   curtain's measured width are untouched. Mirrored in the water shader. */
const bend = z => sstep(-40, -18, z) * Math.sin((z + 40) * 0.105) * 6.5;
const channelX = z => riverX(z) + bend(z);
/* A broad, still pool opens just below the plunge before the river narrows
   and leaves: water that gathers in front of the eye rather than running
   straight out of frame. Zero up at the lip. Mirrored in the water shader. */
const pond = z => 7 * Math.exp(-(((z + 37) / 10) ** 2)) * sstep(FALL_BOT, FALL_BOT + 5, z);

let BACK = null, SIGHT = null;
function terrainHeight(x, z) {
  // A fall excavates a basin wider than itself, and that basin sits under the
  // lip — not on the meander line, which has already wandered off by the time
  // the water lands. Without this the channel pinched in from one side and the
  // pool came out narrower than the curtain feeding it.
  // Monotone on each side of the foot. A symmetric bump here widened the
  // channel and then closed it again while the centreline was still sliding
  // back to the meander, which folded the bank into a hook.
  // Monotone on each side of the foot, and slow to let go: the basin has to
  // ease into the ordinary channel over most of the reach, or the bank closes
  // in on the eye like a funnel. A symmetric bump also folded it into a hook,
  // widening and re-closing while the centreline was still sliding back.
  const ds = z - FALL_BOT;                          // >0 is downstream
  const basin = ds < 0 ? sstep(-12, 0, ds) : 1 - sstep(0, 90, ds);
  const cx = riverX(z) + (LIP_CX - riverX(z)) * basin + bend(z);
  const d = Math.abs(x - cx);
  // the channel pinches in toward the lip, so the falls is a narrower, taller
  // column; the pool below keeps its full width
  const pinch = 1 - 0.36 * (1 - sstep(FALL_TOP - 1, FALL_BOT + 3, z));
  const inner = (8 + 6 * basin) * pinch + pond(z);
  const valley = sstep(inner, inner + 18, d);       // 0 in the water, 1 in the hills
  // near banks still need real relief, or the stream spreads out into a lake
  const far    = 0.85 + 1.45 * sstep(10, -190, z); // ranges grow with distance
  // the distant ranges round off into ink-wash shoulders; the gorge keeps its edges
  const distant = sstep(-60, -170, z);
  // …and so do the ranges on the homepage's right (the east): rounded summits
  // under the moon, not points
  let east = 0;
  if (SIGHT) {
    const lat = (x - SIGHT.ex) * -SIGHT.dz + (z - SIGHT.ez) * SIGHT.dx;
    const fwd = (x - SIGHT.ex) *  SIGHT.dx + (z - SIGHT.ez) * SIGHT.dz;
    east = sstep(16, 55, lat) * sstep(55, 95, fwd);
  }
  const round = Math.max(distant, east);
  let h = ridged(x * 0.0115, z * 0.0115, east > 0.5 ? 3 : 5, 0.09 * distant + 0.07 * east);
  h = Math.pow(h, 1.45 - 0.35 * round) * 30 * valley * far;
  h += ridged(x * 0.055, z * 0.055, 3) * 1.1 * valley; // bank roughness
  // A deterministic shoulder as well as the noise. Relying on noise alone
  // leaves dips that fall under the waterline far from the channel, so the
  // wet width becomes ragged and unmeasurable — and the curtain cannot be
  // matched to a width that is not well defined.
  h += valley * 3.2 * far;
  // On the homepage the eye stands back on the bank, and the ground right
  // beside it rose into frame on wide screens as a dark, flat-lit slab.
  // Let the land settle low around where the eye stands.
  if (turnX > 0) {
    const d = Math.hypot(x - (LIP_CX + panX + 2.5), z - (34 + backZ));
    h *= 0.2 + 0.8 * sstep(16, 48, d);
  }
  // 青龙宜高: seen from the homepage, the ranges to the right of the line of
  // sight stand a little taller than those on the falls side
  h *= 1 + 1.05 * east;
  // 白虎不抬头: the far-left ranges, beyond the falls, are eased down
  if (SIGHT) {
    const latW = (x - SIGHT.ex) * -SIGHT.dz + (z - SIGHT.ez) * SIGHT.dx;
    const fwdW = (x - SIGHT.ex) *  SIGHT.dx + (z - SIGHT.ez) * SIGHT.dz;
    h *= 1 - 0.28 * sstep(-48, -85, latW) * sstep(20, 50, fwdW);
  }   // (rounding takes height off; this puts it back and more)
  // the backing peak (see BACK below): raised past its height and then eased
  // off under a ceiling, so it comes out as a broad rounded dome — a metal or
  // earth mountain — rather than a pointed fire one
  if (BACK) {
    const w = Math.exp(-((x - BACK.x) ** 2 + (z - BACK.z) ** 2) / (BACK.s * BACK.s));
    h += BACK.a * w;
    const H = bedAt(z) + h, c0 = BACK.cap - 7;
    if (w > 0.02 && H > c0) {
      const eased = c0 + 7 * (1 - Math.exp(-(H - c0) / 7));
      return H + (eased - H) * Math.min(1, w * 3);
    }
  }
  return bedAt(z) + h;
}

/* 靠山. On the homepage the portrait sits at the centre of the frame, and the
   ridge behind it happened to dip there, between two summits. Find where the
   line of sight meets the skyline and raise a broad, rounded summit at that
   spot, a little taller than its neighbours, so one whole mountain stands
   directly behind the name. Nothing else in the valley moves. */
if (turnX > 0) {
  const ex = LIP_CX + panX + 2.5, ey = 7.5 + liftY * 0.35, ez = 34 + backZ;
  let dx = turnX - 2.5, dz = (FALL_BOT - 4) - ez;
  const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
  SIGHT = { ex, ez, dx, dz };
  let best = -1, at = 0, hAt = 0;
  for (let d = 50; d <= 240; d += 2) {
    const h = terrainHeight(ex + dx * d, ez + dz * d);
    const ang = Math.atan2(h - ey, d);
    if (ang > best) { best = ang; at = d; hAt = h; }
  }
  const want = Math.tan(THREE.MathUtils.degToRad(22.5)) * at + ey;
  // (nudged a few metres left: the ridge it rises from leans right, and the
  //  summit came up just right of the portrait)
  if (want > hAt) BACK = { x: ex + dx * at + dz * 7, z: ez + dz * at - dx * 7, a: (want - hAt) * 1.5 + 4,
                           s: Math.max(20, at * 0.22), cap: want + 1.5 };
}

/* ══════════════════════════════════════════════════════════════
   TERRAIN — displaced geometry, lit rock and ground
   ══════════════════════════════════════════════════════════════ */
const TW = 420, TD = 460, SEG = 300;
const CELL_X = TW / SEG, CELL_Y = TD / SEG;
const tGeo = new THREE.PlaneGeometry(TW, TD, SEG, SEG);
{
  const p = tGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    // plane lies in XY and is displaced along +Z; after the -90° X rotation
    // world z is -y, so the field must be sampled there and nowhere else —
    // any offset here and the carved channel drifts off the actual river
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, terrainHeight(x, -y));
  }
  tGeo.computeVertexNormals();
}

/* Ambient occlusion, baked once from the height grid: for each vertex, how
   much sky the surrounding terrain hides (horizon angle in eight directions).
   The gorge floor and the foot of every cliff darken; ridges stay open. This
   is what grounds things — without it nothing touches anything. Reads from the
   grid rather than re-sampling the noise, so it costs a few milliseconds. */
const terrainAO = (() => {
  const p = tGeo.attributes.position, W1 = SEG + 1;
  const H = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) H[i] = p.getZ(i);
  const ao = new Float32Array(p.count);
  const DIRS = 8, RADII = [1.5, 3.5, 7, 13, 24];
  const dirs = [];
  for (let k = 0; k < DIRS; k++) {
    const a = (k / DIRS) * Math.PI * 2;
    dirs.push([Math.cos(a), Math.sin(a)]);
  }
  for (let iy = 0; iy <= SEG; iy++) {
    for (let ix = 0; ix <= SEG; ix++) {
      const i = iy * W1 + ix, h0 = H[i];
      let occ = 0;
      for (const [dx, dy] of dirs) {
        let best = 0;
        for (const r of RADII) {
          const sx = Math.round(ix + (dx * r) / CELL_X);
          const sy = Math.round(iy + (dy * r) / CELL_Y);
          if (sx < 0 || sy < 0 || sx > SEG || sy > SEG) break;
          const tan = (H[sy * W1 + sx] - h0) / r;
          if (tan > best) best = tan;
        }
        occ += best / Math.sqrt(1 + best * best);   // sine of the horizon angle
      }
      ao[i] = 1 - occ / DIRS;
    }
  }
  return ao;
})();
tGeo.setAttribute('aAO', new THREE.BufferAttribute(terrainAO, 1));

/* The terrain's shading is baked once. Rock, moss, strata, the sun, its
   shadow and the ambient occlusion are all independent of where the eye
   stands, yet the procedural shader recomputed them — some thirty noise
   lookups and a 36-tap soft shadow — for every pixel of every frame, and that
   one material was three quarters of the frame. So it is drawn a single time
   into a texture laid over the height field (the land is a height field: one
   texel per patch of ground), and each frame only reads it back, adding the
   things that do depend on the eye: near-field grain, ink line, mist, fog.
   RGB holds the lit colour (square-rooted, so 8 bits carry the darks);
   alpha holds the sun's shadow, which the water reads too. */
const BAKE_N = lowPower ? 1024 : 2048;
const bakeRT = new THREE.WebGLRenderTarget(BAKE_N, BAKE_N, {
  depthBuffer: false, generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
});
// the land is nearly always seen at a grazing angle
bakeRT.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const BAKE_UV_GLSL = /* glsl */`
  vec2 bakeUV(vec3 wp) { return vec2(wp.x / ${TW.toFixed(1)} + 0.5, 0.5 - wp.z / ${TD.toFixed(1)}); }`;

const rockMat = new THREE.ShaderMaterial({
  fog: true, lights: true, defines: DEFINES,
  uniforms: litUniforms({
    fallTop: { value: FALL_TOP },
    fallBot: { value: FALL_BOT },
    fallH:   { value: FALL_H },
    uBake:   { value: 0 },      // 1 only while the terrain is being baked
  }),
  vertexShader: /* glsl */`
    #include <common>
    #include <shadowmap_pars_vertex>
    #include <fog_pars_vertex>
    attribute float aAO;
    uniform float uBake;
    varying float vAO;
    varying vec3  vWorld, vWN;
    void main() {
      vAO = aAO;
      #include <beginnormal_vertex>
      #include <defaultnormal_vertex>
      #include <begin_vertex>
      #include <project_vertex>
      #include <worldpos_vertex>
      #include <shadowmap_vertex>
      #include <fog_vertex>
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vWN    = normalize(mat3(modelMatrix) * normal);
      // baking: lay the mesh out flat in its own UV square
      if (uBake > 0.5) gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
    }`,
  fragmentShader: /* glsl */`
    #include <common>
    #include <fog_pars_fragment>
    ${SHADOW_PARS_FRAG}
    ${LIGHT_GLSL}
    ${NOISE_GLSL}
    ${MIST_GLSL}
    uniform float fallTop, fallBot, fallH, uBake;
    varying float vAO;
    varying vec3  vWorld, vWN;

    void main() {
      vec3  p     = vWorld;
      vec3  Ng    = normalize(vWN);
      float steep = 1.0 - clamp(Ng.y, 0.0, 1.0);          // 0 flat, 1 sheer
      float range = length(cameraPosition - p);
      // micro-relief fades with distance: past this it only aliases, and the
      // fog is carrying the far ranges anyway
      float detail = uBake > 0.5 ? 1.0 : 1.0 - smoothstep(70.0, 230.0, range);

      // height above the local waterline — the bed steps up above the falls
      float bed   = fallH * (1.0 - smoothstep(fallTop, fallBot, p.z));
      float above = p.y - (bed + 0.28);

      // ROCK. Thick bedding planes, strongly warped so no two read as parallel
      // rules, broken into ledges of uneven height; sparse vertical joints; a
      // fine grain over everything. Evenly spaced layers read as masonry.
      float n1      = fbm3(p * 0.21);
      float warp    = fbm3(p * 0.045);
      float stratum = p.y * 0.17 + warp * 3.4 + fbm3(p * vec3(0.02, 0.0, 0.02)) * 2.0;
      // broad, rounded ledges: weathered and settled rather than freshly split
      float bandW   = 0.32 + 0.34 * noise3(p * 0.07);            // ledge edges vary
      float ledge   = smoothstep(0.0, bandW, abs(fract(stratum) - 0.5) * 2.0);
      // Bedding only shows on near-vertical faces. On a moderate slope the same
      // horizontal planes cut shallowly and spread into contour-map bands.
      ledge = mix(0.6, ledge, smoothstep(0.42, 0.78, steep));
      // A height-field bake has one texel per patch of ground, so a cliff face
      // gets only a few texels up its whole height: anything fine on a steep
      // face would smear into vertical streaks. Bedding, joints and mottling
      // are therefore left out of the bake and drawn per frame (terrainMat).
      if (uBake > 0.5) { ledge = 0.6; n1 = mix(n1, 0.5, smoothstep(0.26, 0.60, steep)); }
      // joints stretched along y so they run down the face, not round it
      float joint   = 1.0 - abs(noise3(p * vec3(0.22, 0.035, 0.22)) * 2.0 - 1.0);
      // few, faint joints: the face should read as one sound mass, not fractured
      float crack   = smoothstep(0.975, 0.998, joint) * smoothstep(0.45, 0.75, noise3(p * 0.05));
      if (uBake > 0.5) crack = 0.0;
      // finer than a baked texel can hold: left out of the bake and laid over
      // it per frame, near the eye only
      float grain   = (uBake < 0.5 && detail > 0.0) ? fbm3(p * 1.35) : 0.5;
      // a low, rounded swell under it all gives the face weight and body
      float mass    = fbm3(p * 0.09);
      float rockH   = ledge * 0.42 + grain * 0.22 + mass * 0.75;

      // Rock relief only where there is rock. On gentle ground the same field
      // drew contour-like squiggles; there it gets an isotropic grain instead.
      float rockMask = smoothstep(0.26, 0.60, steep);
      float bumpH    = mix(grain, rockH, rockMask);
      vec3  N = perturbNormal(p, Ng, bumpH, mix(0.12, 1.0, rockMask) * detail);

      // albedo, in linear light
      // Warm grey stone (earth) with paler, near-white patches (metal); a
      // little ochre seeps along the bedding. No cold blue-black.
      vec3 rockCol = mix(vec3(0.100, 0.095, 0.087), vec3(0.208, 0.200, 0.184), n1);
      rockCol = mix(rockCol, rockCol * vec3(1.10, 1.02, 0.86), smoothstep(0.45, 0.80, warp) * 0.6);
      rockCol *= (0.93 + 0.12 * ledge) * (1.0 - 0.10 * crack);
      vec3 mossCol = vec3(0.055, 0.075, 0.046) * (0.78 + 0.44 * n1);
      vec3 soilCol = vec3(0.135, 0.135, 0.118) * (0.84 + 0.32 * grain);

      // moss likes low, damp, gentle ground — and the tops of ledges
      float damp = 1.0 - smoothstep(0.0, 16.0, above);
      float moss = (1.0 - smoothstep(0.12, 0.55, steep)) * (0.42 + 0.58 * damp);
      moss = max(moss, rockMask * smoothstep(0.62, 0.95, N.y) * 0.65);
      vec3 albedo = mix(soilCol, mossCol, clamp(moss, 0.0, 1.0));
      albedo = mix(albedo, rockCol, rockMask);
      // stone darkens where the water keeps it wet
      albedo *= mix(0.52, 1.0, smoothstep(0.0, 1.8, above));

      // 浓墨 on the heights: rock darkens toward the peaks, the way a painter
      // loads the brush for the summit and lets the foot of the mountain go pale
      albedo *= 1.0 - 0.36 * smoothstep(8.0, 34.0, above) * mix(0.55, 1.0, rockMask);

      float sh  = getShadowMask();
      vec3  col = shadeLit(albedo, N, sh, vAO);
      if (uBake > 0.5) {
        gl_FragColor = vec4(sqrt(clamp(col, 0.0, 1.0)), sh);
        return;
      }
      // (Past the bake this material only draws the boulders. They sit low in
      // the pool where the valley mist is densest, and at full strength it
      // bleached them to the colour of the spray; they take less than half.)
      gl_FragColor = vec4(mix(col, applyMist(col, vWorld), 0.40), 1.0);
      #include <fog_fragment>
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

const terrainMat = new THREE.ShaderMaterial({
  fog: true, defines: { OCTAVES: lowPower ? 2 : 3 },
  uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    fallTop: { value: FALL_TOP },
    fallBot: { value: FALL_BOT },
    fallH:   { value: FALL_H },
  }]), { tBake: { value: bakeRT.texture }, mistTime: LIGHTING.mistTime, mistCol: LIGHTING.mistCol }),
  vertexShader: /* glsl */`
    #include <common>
    #include <fog_pars_vertex>
    varying vec2 vUv;
    varying vec3 vWorld, vWN;
    void main() {
      vUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld  = wp.xyz;
      vWN     = normalize(mat3(modelMatrix) * normal);
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: /* glsl */`
    #include <common>
    #include <fog_pars_fragment>
    ${NOISE_GLSL}
    ${MIST_GLSL}
    uniform sampler2D tBake;
    uniform float fallTop, fallBot, fallH;
    varying vec2 vUv;
    varying vec3 vWorld, vWN;
    void main() {
      vec4 baked = texture2D(tBake, vUv);
      vec3 col   = baked.rgb * baked.rgb;

      vec3  toEye = cameraPosition - vWorld;
      float range = length(toEye);
      vec3  Ng    = normalize(vWN);
      float steep = 1.0 - clamp(Ng.y, 0.0, 1.0);

      // the grain the bake cannot hold, near the eye only
      float near = 1.0 - smoothstep(45.0, 150.0, range);
      if (near > 0.0) col *= 1.0 + (fbm3(vWorld * 1.35) - 0.5) * 0.42 * near;

      // 皴: bedding on the rock faces — the dark crease under each ledge, and
      // the stone's mottling. Only steep pixels pay for it.
      float rockMask = smoothstep(0.26, 0.60, steep);
      if (rockMask > 0.0 && range < 320.0) {
        float warp    = fbm3(vWorld * 0.045);
        float stratum = vWorld.y * 0.17 + warp * 4.6 + fbm3(vWorld * vec3(0.02, 0.0, 0.02)) * 2.3
                      + noise3(vWorld * 0.13) * 0.9;
        float bandW   = 0.32 + 0.34 * noise3(vWorld * 0.07);
        float ledge   = smoothstep(0.0, bandW, abs(fract(stratum) - 0.5) * 2.0);
        float face    = smoothstep(0.62, 0.90, steep) * (1.0 - smoothstep(140.0, 260.0, range));
        // Broken strokes, not rules: each crease fades in and out along its
        // length and no two carry the same weight, or the face reads as a
        // contour map.
        float brk = smoothstep(0.34, 0.66, noise3(vWorld * vec3(0.11, 0.30, 0.11) + floor(stratum) * 7.3));
        float wgt = 0.55 + 0.9 * fract(sin(floor(stratum) * 12.9898) * 43758.5453);
        col *= 1.0 - 0.22 * (1.0 - ledge) * face * brk * wgt;
        col *= mix(1.0, 0.84 + 0.36 * fbm3(vWorld * 0.21), rockMask);

        // 刘墉's rocks: stacked blocks, each lit on top and sunk in heavy ink
        // underneath; the faces carry dry vertical strokes
        float under = smoothstep(0.55, 0.95, fract(stratum)) * face;
        col *= 1.0 - 0.38 * under * (0.6 + 0.4 * brk);
        vec2  sd = normalize(vec2(-Ng.z, Ng.x) + 1e-4);
        float hx = dot(vWorld.xz, sd);
        float streak = smoothstep(0.62, 0.82, noise3(vec3(hx * 1.7, vWorld.y * 0.09, 4.1)))
                     * smoothstep(0.35, 0.65, noise3(vec3(hx * 0.3, vWorld.y * 0.25, 9.3)));
        col *= 1.0 - 0.30 * streak * face;
      }

      // colour, laid over the ink like a wash on paper: ochre (赭石) on the
      // rock faces, a muted mineral green (石绿) on the tops of things
      {
        float lumC = dot(col, vec3(0.30, 0.59, 0.11));
        float topF = (1.0 - smoothstep(0.18, 0.50, steep)) * smoothstep(3.0, 9.0, vWorld.y - fallH * (1.0 - smoothstep(fallTop, fallBot, vWorld.z)));
        float wash = 1.0 - smoothstep(160.0, 300.0, range);
        col = mix(col, lumC * vec3(1.30, 1.10, 0.66), 0.85 * rockMask * wash);
        float midG = smoothstep(60.0, 120.0, range);   // green only from the middle ground back
        col = mix(col, lumC * vec3(0.72, 1.12, 0.84), 0.60 * topF * wash * midG);
        col = mix(col, lumC * vec3(1.22, 1.06, 0.74), 0.55 * topF * (1.0 - midG));
      }

      // 披麻皴: long, loose hemp-fibre strokes running down the fall line of
      // the slopes, the texture stroke of southern landscape painting. Laid
      // across the slope (along the downhill direction), broken along their
      // length, near and middle ground only.
      float slope = smoothstep(0.05, 0.28, steep) * (1.0 - smoothstep(0.80, 0.95, steep));
      float hemp  = slope * (1.0 - smoothstep(260.0, 380.0, range));
      if (hemp > 0.0) {
        vec2  down = normalize(Ng.xz + 1e-4);
        vec2  side = vec2(-down.y, down.x);
        float sc = 0.32 * clamp(90.0 / range, 0.30, 1.0);   // wider apart in the world as they recede
        float u  = dot(vWorld.xz, side) * sc + fbm3(vWorld * 0.06) * 2.2;
        float v  = dot(vWorld.xz, down) * 0.16 + vWorld.y * 0.10;
        float id = floor(u);
        float sw = fract(sin(id * 91.7) * 43758.5453);           // this stroke's weight
        // dry brush: the stroke is broken into fibres across its width
        float fib  = 0.55 + 0.45 * noise3(vec3(u * 9.0, v * 1.5, id));
        float line = (1.0 - smoothstep(0.10, 0.30, abs(fract(u) - 0.5))) * fib;
        float run  = smoothstep(0.55, 0.75, noise3(vec3(id * 3.1, v, 1.7))) * step(0.35, sw);
        col *= 1.0 - (0.22 + 0.26 * sw) * line * run * hemp;
      }

      // 点苔: moss dots, the painter's dark accents along ridges and rock tops.
      // One chance per cell of ground; only on the uplands, never in the
      // valley floor or on sheer faces.
      float bedD   = fallH * (1.0 - smoothstep(fallTop, fallBot, vWorld.z));
      float aboveD = vWorld.y - (bedD + 0.28);
      float upland = smoothstep(7.0, 15.0, aboveD) * (1.0 - smoothstep(0.55, 0.80, steep))
                   * smoothstep(45.0, 70.0, range) * (1.0 - smoothstep(260.0, 360.0, range));
      if (upland > 0.0) {
        // Clusters of three to five dabs of very different size, set where a
        // slow field says "here" — groups along the crests, bare between them.
        float cluster = smoothstep(0.52, 0.68, noise3(vWorld * vec3(0.045, 0.02, 0.045)));
        float dotm = 0.0;
        for (int k = 0; k < 2; k++) {
          float cs = k == 0 ? 2.6 : 1.3;
          vec2  c  = floor(vWorld.xz / cs) + float(k) * 17.0;
          float h1 = fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453);
          float h2 = fract(sin(dot(c, vec2(269.5, 183.3))) * 43758.5453);
          float h3 = fract(sin(dot(c, vec2(419.2, 371.9))) * 43758.5453);
          vec2  pc = (floor(vWorld.xz / cs) + 0.15 + 0.7 * vec2(h1, h2)) * cs;
          float rd = (k == 0 ? 0.30 + 0.30 * h3 : 0.12 + 0.12 * h3) * (range / 80.0);
          vec2  q  = vWorld.xz - pc;
          q = mat2(0.8, -0.6, 0.6, 0.8) * q; q.y *= 1.5 + h1;   // pressed, each at its own tilt
          float edge = rd * (0.75 + 0.25 * noise3(vec3(q * 6.0, h3 * 9.0)));
          dotm = max(dotm, (1.0 - smoothstep(edge * 0.6, edge, length(q))) * step(h3, k == 0 ? 0.55 : 0.70));
        }
        col = mix(col, vec3(0.03, 0.035, 0.032), dotm * cluster * upland * 0.9);
      }

      // 勾: an ink line where a rock face turns away from the eye, so ridges
      // and the shoulders of cliffs are drawn, not just shaded
      float nv  = abs(dot(Ng, toEye / max(range, 1e-4)));
      float rim = (1.0 - smoothstep(0.02, 0.40, nv)) * smoothstep(0.30, 0.65, steep);
      col *= 1.0 - 0.55 * rim;
      // and on the near hills, whose slopes are gentle, the same line drawn
      // along their brow as a broken dry stroke: the darkest ink in the
      // picture sits on the near ground, the way a painting is anchored
      float nearB = 1.0 - smoothstep(45.0, 120.0, range);
      if (nearB > 0.0) {
        float brow = 1.0 - smoothstep(0.04, 0.22, nv);
        float dry  = smoothstep(0.35, 0.65, noise3(vWorld * vec3(0.35, 0.8, 0.35)));
        col *= 1.0 - 0.50 * brow * dry * nearB;
      }
      // 墨分五色: the near ground carries the heaviest ink with a warm ochre
      // wash in it, the farthest ranges the palest — five values, not one grey
      float nearInk = 1.0 - smoothstep(55.0, 150.0, range);
      col *= mix(1.0, 0.80, nearInk);
      col = mix(col, col * vec3(1.10, 1.0, 0.80), nearInk * 0.55);
      col = mix(col, mistCol, smoothstep(220.0, 340.0, range) * 0.18);

      // 墨分五色: near grass is washed toward ochre-grey rather than green
      // (a light colour wash over ink, as on paper), and the far ranges take a
      // pale warm tint before the mist takes them.
      float lum = dot(col, vec3(0.30, 0.59, 0.11));
      float flatG = 1.0 - smoothstep(0.15, 0.45, steep);
      // stronger toward the bottom of the frame, where the foreground was a flat
      // green-grey band under the text
      float nearG = 1.0 - smoothstep(40.0, 110.0, range);
      col = mix(col, vec3(lum) * vec3(1.08, 1.0, 0.84), (0.10 + 0.25 * nearG) * flatG);
      col = mix(col, col * vec3(1.06, 1.0, 0.88), smoothstep(150.0, 260.0, range) * 0.5);

      col = mix(col, mistCol, (1.0 - smoothstep(30.0, 70.0, range)) * 0.06);

      // Aerial perspective, for depth rather than a flat ink look: near ground
      // warm, saturated and contrasty; each step back cooler, greyer, paler.
      {
        float l   = dot(col, vec3(0.30, 0.59, 0.11));
        float nr  = 1.0 - smoothstep(30.0, 140.0, range);
        float fr  = smoothstep(90.0, 300.0, range);
        col = mix(vec3(l), col, 1.0 + 0.15 * nr - 0.55 * fr);          // saturation
        col = l + (col - l) * 1.0;                                     // keep hue
        col *= mix(vec3(1.0), vec3(1.08, 1.00, 0.84), nr);             // warm near: earth
        col *= mix(vec3(1.0), vec3(0.90, 0.97, 1.08), fr);             // cool far
        col = mix(col, (col - 0.5 * l) * 1.0 + 0.5 * l, 0.0);
        col *= 1.0 - 0.12 * nr;                                        // a deeper near value
      }

      // 云脚: far ranges lose their feet in mist — dark heights standing on
      // white, each range lifted clear of the one in front of it
      float bed   = fallH * (1.0 - smoothstep(fallTop, fallBot, vWorld.z));
      float above = vWorld.y - (bed + 0.28);
      // (not the falls' own cliff: white water needs dark rock to read against)
      float foot  = (1.0 - smoothstep(1.0, 17.0, above)) * smoothstep(118.0, 240.0, range);
      col = mix(col, mistCol, foot * 0.80);

      gl_FragColor = vec4(applyMist(col, vWorld), 1.0);
      #include <fog_fragment>
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

const terrain = new THREE.Mesh(tGeo, terrainMat);
terrain.rotation.x = -Math.PI / 2;
terrain.castShadow = true;
scene.add(terrain);

/* Boulders at the water-mouth, homepage only. Where the reach leaves the
   frame it is "locked" by stone, so the river turns away behind rock instead
   of running straight out of the corner. Real meshes in the terrain's own
   material: carved from the height field they came out as faceted cones. */
/* A finely divided sphere with shared vertices. IcosahedronGeometry comes
   unindexed — every face owns its corners — so its normals stay per face and
   the stone shades as flat facets however finely it is divided. */
function boulderSphere() {
  const src = new THREE.IcosahedronGeometry(1, 18).attributes.position;
  const pos = [], idx = [], seen = new Map();
  for (let i = 0; i < src.count; i++) {
    const x = src.getX(i), y = src.getY(i), z = src.getZ(i);
    const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let j = seen.get(key);
    if (j === undefined) { j = pos.length / 3; seen.set(key, j); pos.push(x, y, z); }
    idx.push(j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

if (turnX > 0) {
  // (x, z, radius, height, yaw)
  for (const [bx, bz, br, bh, yaw] of [[7.6, -16, 4.0, 3.6, 0.6], [-2.3, -22, 3.0, 2.6, 2.1], [11.0, -12, 2.1, 1.5, 4.0]]) {
    const g = boulderSphere();
    const p = g.attributes.position, ao = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // weathered lumps over three scales, a rounded-off crown, and a base
      // that spreads into the bed
      const k = 1 + 0.22 * (vnoise(x * 1.9 + bx, z * 1.9 + y) - 0.5)
                  + 0.10 * (vnoise(y * 3.7 + bz, x * 3.7) - 0.5)
                  + 0.045 * (vnoise(x * 7.3 + y * 3.1, z * 7.3 - bx) - 0.5);
      x *= k; z *= k * 0.82; y *= k;
      if (y > 0) y *= 1 - 0.28 * y;
      else y *= 0.35;
      p.setXYZ(i, x, y, z);
      ao[i] = 0.50 + 0.50 * sstep(-0.1, 0.7, y);
    }
    g.setAttribute('aAO', new THREE.BufferAttribute(ao, 1));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, rockMat);
    const ground = Math.max(bedAt(bz) + 0.28, terrainHeight(bx, bz));
    m.position.set(bx, ground - bh * 0.18, bz);
    m.scale.set(br, bh, br);
    m.rotation.y = yaw;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
}

/* ── the sun, as far as three is concerned ─────────────────────
   Only here to drive the shadow map; the shaders do their own lighting from
   SUN_DIR. Its orthographic shadow camera is framed on the gorge — the far
   ranges are in fog and don't need shadow resolution spent on them. */
const sun = new THREE.DirectionalLight(0xffffff, 1);
sun.target.position.set(LIP_CX, 0, FALL_BOT - 10);
sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 220);
sun.castShadow = true;
sun.shadow.mapSize.set(lowPower ? 1024 : 2048, lowPower ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -125, right: 125, top: 125, bottom: -125, near: 10, far: 480 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.5;
sun.shadow.radius = 3;
scene.add(sun, sun.target);

/* ── sky ───────────────────────────────────────────────────────
   A dome that follows the eye, so the sky goes through the same film curve as
   everything under it. The horizon is exactly the fog colour; overhead it cools
   and deepens slightly, and brightens toward the sun. */
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(640, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { horizon: { value: SKY }, sunDir: { value: SUN_DIR } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 horizon, sunDir;
      varying vec3 vDir;
      float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
      float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
      // peaked ridgeline: folded noise, two octaves
      float ridge1(float x) {
        float a = 1.0 - abs(n1(x) * 2.0 - 1.0), b = 1.0 - abs(n1(x * 2.3 + 7.0) * 2.0 - 1.0);
        return a * a * 0.72 + b * 0.28;
      }
      void main() {
        vec3 d = normalize(vDir);
        vec3 zenith = horizon * vec3(0.86, 0.91, 0.97);
        vec3 col = mix(horizon, zenith, smoothstep(0.02, 0.65, d.y));
        col *= 1.0 + 0.10 * pow(max(dot(d, sunDir), 0.0), 6.0);
        // 远山: three ranges beyond the modelled land, each a flat pale wash,
        // darkest along its ridge and dissolving downward into mist — the
        // far distance of a hand scroll, for the price of a few noise taps.
        float az = atan(d.x, -d.z);
        for (int k = 0; k < 3; k++) {
          float fk = float(k);
          float h  = 0.085 + 0.060 * fk
                   + (0.070 + 0.035 * fk) * ridge1(az * (3.1 + 1.9 * fk) + 11.0 * fk)
                   + 0.012 * ridge1(az * 23.0 + 5.0 * fk);
          float under = 1.0 - smoothstep(h - 0.0035, h, d.y);
          float wash  = smoothstep(h - 0.16 - 0.03 * fk, h, d.y);   // fades toward its foot
          col = mix(col, col * vec3(0.80, 0.815, 0.83), under * wash * (0.50 + 0.10 * fk));
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
);
sky.renderOrder = -1;
scene.add(sky);

/* ══════════════════════════════════════════════════════════════
   WATER — rippling plane, sky-pale at grazing angles
   ══════════════════════════════════════════════════════════════ */
const water = new THREE.Mesh(
  // dense along its length so the lip of the falls stays a crisp edge
  // (only the long swell is geometry, so it needs few columns across)
  new THREE.PlaneGeometry(300, 460, 48, 460),
  new THREE.ShaderMaterial({
    fog: true, transparent: true,
    uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime:   { value: 0 },
      // a gorge pool is dark: nearly all of its brightness is reflected sky
      water:   { value: new THREE.Color(0.018, 0.032, 0.040) },  // deep ink-blue
      paper:   { value: SKY },
      fallTop: { value: FALL_TOP },
      fallBot: { value: FALL_BOT },
      fallH:   { value: FALL_H },
      fallCx:  { value: 0 },          // set once the channel has been measured
      fallHalfW: { value: 10 },       // likewise
      wallCol: { value: new THREE.Color(0.19, 0.20, 0.19) },  // lit gorge rock, roughly
    }]), LIGHTING, { tBake: { value: bakeRT.texture } }),
    vertexShader: /* glsl */`
      #include <common>
      #include <fog_pars_vertex>
      uniform float uTime;
      uniform float fallTop, fallBot, fallH;
      varying vec3  vWorld;
      varying float vFall;     // 0 on flat water, 1 in the throat of the falls
      void main() {
        vec3 pos = position;

        // after the mesh rotation world z is -y, so the bed is sampled there
        float wz = -pos.y;
        float s  = smoothstep(fallTop, fallBot, wz);
        pos.z += fallH * (1.0 - s);
        vFall  = 1.0 - abs(s * 2.0 - 1.0);

        // only the long, slow swell is real geometry — the fine grain of the
        // surface is drawn per pixel, where it can never be under-sampled
        pos.z += sin(pos.x * 0.16 + uTime * 0.45) * 0.055
               + sin(pos.y * 0.11 - uTime * 0.33) * 0.045;

        vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
        vWorld = worldPosition.xyz;
        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      ${LIGHT_GLSL}
      ${NOISE_GLSL}
      ${MIST_GLSL}
      ${BAKE_UV_GLSL}
      uniform sampler2D tBake;
      uniform vec3 water, paper, wallCol;
      uniform float uTime, fallBot, fallCx, fallHalfW, fallH;
      varying vec3  vWorld;
      varying float vFall;

      // Structure runs ALONG the current: strong variation across the stream,
      // only a slow waver down it. That yields lengthwise threads rather than
      // ranks marching at the viewer, which always read as horizontal bands.
      float ripple(vec2 p, float t) {
        float r = 0.0;
        r += sin(p.x * 0.62 + p.y * 0.06 - t * 0.85) * 1.00;
        r += sin(p.x * 1.13 - p.y * 0.04 + t * 0.66) * 0.54;
        r += sin(p.x * 0.31 + p.y * 0.09 - t * 0.52) * 0.42;
        r += sin(p.x * 2.05 + p.y * 0.12 - t * 1.15) * 0.24;
        r += sin(p.x * 3.60 - p.y * 0.08 + t * 1.55) * 0.11;
        return r;
      }

      // One stroke per period of v, half-width w. Antialiased by its own
      // screen gradient, and faded out entirely once a pixel spans more than
      // the stroke itself — otherwise a grazing surface turns solid white.
      float stroke(float v, float w) {
        float g  = abs(fract(v) - 0.5);
        float aa = clamp(fwidth(v) * 0.5, 0.0004, 0.30);
        // edges MUST stay ordered — handing smoothstep e0 > e1 turns the line
        // into a full-period ramp, which floods the surface instead of drawing on it
        float m  = 1.0 - smoothstep(max(w - aa, 0.0), w + aa, g);
        return m * (1.0 - smoothstep(w * 1.5, w * 5.0, aa));
      }

      void main() {
        // The cliff face belongs to the falls mesh and to bare rock — drop the
        // river's own near-vertical sheet, which would otherwise paint a pale
        // wall over both.
        // Cut the whole ramp, not just its middle: a tilted strip left at the
        // lip or the foot catches the light and reads as a hard white bar.
        if (vFall > 0.015) discard;

        vec2 p = vWorld.xz;
        float t = uTime;

        // The surface is shaded by its own slope rather than drawn as contour
        // lines: contours of a downstream-ranked field are by definition
        // horizontal bands, and no amount of tuning makes stripes look like water.
        float r  = ripple(p, t);
        float dx = ripple(p + vec2(0.85, 0.0), t) - r;
        float dz = ripple(p + vec2(0.0, 0.85), t) - r;
        vec3  n  = normalize(vec3(-dx, 5.0, -dz));

        // Fresnel (Schlick) in world space, against the rippled normal. The old
        // version took .y of a view-space vector, which is not the angle to the
        // water at all — it only looked plausible from one camera height.
        vec3  V    = normalize(cameraPosition - vWorld);
        float cosT = clamp(dot(n, V), 0.0, 1.0);
        float F    = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);

        // body colour is lit, and takes the cliff's shadow
        // the sun's shadow, from the terrain bake (its alpha) — the water lies
        // on the bed, so the ground's shadow is the water's too
        float sunSh = texture2D(tBake, bakeUV(vWorld)).a;
        vec3 body = shadeLit(water, vec3(0.0, 1.0, 0.0), sunSh, 1.0);

        // What the reflection actually sees. In a gorge a low reflected ray hits
        // the walls, not the sky — reflecting open sky everywhere turned the whole
        // river white. So: follow the reflected ray to the plane of the falls; if
        // it lands on the curtain, the pool mirrors the falls; otherwise it sees
        // wall until it rises high enough to clear the rim, then sky.
        vec3  R   = reflect(-V, n);
        float env = smoothstep(0.16, 0.55, R.y);
        // the sky it mirrors is the mist-dimmed sky of a gorge: a still, dark
        // pool, not a sheet of light
        // paper is the HDR sky (several times white), so even a fraction of
        // it mirrored at grazing angles was blowing the pool out to white
        vec3  refl = mix(wallCol * 0.58, paper * 0.07, env);
        if (R.z < -0.01) {
          float tHit = (-52.0 - vWorld.z) / R.z;          // the curtain's mid-depth
          vec3  hit  = vWorld + R * tHit;
          float onFalls = step(0.0, tHit)
                        * (1.0 - smoothstep(fallHalfW * 0.55, fallHalfW * 1.05, abs(hit.x - fallCx)))
                        * step(0.0, hit.y) * (1.0 - smoothstep(fallH * 0.92, fallH, hit.y));
          // The falls mirrored in the pool: kept to a dim, rippled sheen. At
          // full strength it lay across the water as one pale slab and read
          // as a sandbank, not as a reflection.
          refl = mix(refl, paper * 0.085, onFalls * (0.45 + 0.35 * sin(p.x * 1.6 + r * 1.2)));
        }
        vec3 col  = mix(body, refl, F * 0.70);
        vec3 foamCol    = paper * 0.34;            // white water, a shade under the sky
        vec3 shallowCol = mix(body, vec3(0.11, 0.115, 0.11), 0.55);  // thin water over the bed

        // a sun glint on facets that tip toward it
        vec3  Hh   = normalize(sunDir + V);
        col += sunColor * vec3(1.0, 0.90, 0.66) * pow(max(dot(n, Hh), 0.0), 120.0) * 0.45 * sunSh;

        // Foam leaves the plunge and is carried downstream — a wake, not a halo,
        // so it must be one-sided about the basin and drawn out along the flow.
        float ds = p.y - fallBot;                       // >0 is downstream
        float wake = smoothstep(-3.0, 1.5, ds) * (1.0 - smoothstep(2.0, 22.0, ds));
        // torn into streamers by the same lengthwise field as the rest of the river
        wake *= 0.55 + 0.45 * (0.5 + 0.5 * sin(p.x * 1.6 + r * 1.2));
        col = mix(col, foamCol, wake * 0.16);

        // The churn where the column actually strikes. Without it the pool
        // simply begins along a straight line in z and the seam is obvious.
        vec2 q = vec2((p.x - fallCx) / 11.0, (p.y - fallBot - 3.0) / 8.0);
        float churn = exp(-dot(q, q) * 1.5);
        churn *= 0.52 + 0.48 * (0.5 + 0.5 * sin(p.x * 2.3 + p.y * 1.9 + t * 2.4))
                      * (0.5 + 0.5 * sin(p.x * 5.1 - p.y * 3.3 - t * 3.1));
        col = mix(col, foamCol, clamp(churn, 0.0, 1.0) * 0.55);

        // Shallows. The same channel the terrain is carved from, so the water
        // pales exactly where it runs thin over the bank instead of meeting it
        // as a flat cut. This is what stops the reach reading as a slab.
        float rx  = sin(p.y * 0.015) * 4.5 + sin(p.y * 0.0055) * 3.0;
        float bas = ds < 0.0 ? smoothstep(-12.0, 0.0, ds)
                             : 1.0 - smoothstep(0.0, 90.0, ds);
        float cxr = mix(rx, fallCx, bas)
                  + smoothstep(-40.0, -18.0, p.y) * sin((p.y + 40.0) * 0.105) * 6.5;
        float dw  = abs(p.x - cxr);
        float pnd = 7.0 * exp(-pow((p.y + 37.0) / 10.0, 2.0)) * smoothstep(fallBot, fallBot + 5.0, p.y);
        float hw  = 8.0 + 6.0 * bas + pnd + 3.5;  // where the wet edge falls
        float shallow = smoothstep(hw - 8.0, hw, dw);
        col = mix(col, shallowCol, shallow * 0.36);

        // and a thread of light where the current parts around the margin
        col = mix(col, foamCol,
                  smoothstep(0.55, 0.95, shallow) * (1.0 - smoothstep(0.95, 1.0, shallow))
                  * (0.45 + 0.55 * (0.5 + 0.5 * sin(p.y * 0.7 + r * 2.0))) * 0.30);

        // the pool's upstream edge fades over its last metre rather than
        // stopping on a straight line under the falls
        // the valley mist is sampled a little above the surface: lying on the
        // water at full strength it bleached the whole pool white
        gl_FragColor = vec4(mix(col, applyMist(col, vWorld + vec3(0.0, 2.6, 0.0)), 0.15),
                            0.94 * (1.0 - smoothstep(0.002, 0.015, vFall)));
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
);
water.rotation.x = -Math.PI / 2;
water.position.y = 0.28;
scene.add(water);

/* ══════════════════════════════════════════════════════════════
   THE FALLS — vertical curtains over the cliff face
   A long exposure is what makes a waterfall look like silk: the strands
   stay perfectly vertical and smooth, so nearly all the variation lives
   across the sheet, almost none along it.
   ══════════════════════════════════════════════════════════════ */
/* Measure how wide the river actually is where it goes over, rather than
   guessing: a curtain narrower than its own channel leaves the upstream water
   spilling into thin air on both sides. */
function channelHalfWidth(z, dir) {
  const cx = riverX(z), level = bedAt(z) + 0.28;
  let last = 0.25;
  for (let d = 0.25; d < 45; d += 0.25) {
    if (terrainHeight(cx + dir * d, z) <= level) last = d;   // still wet
    else if (d > last + 3) break;                            // truly out of the channel
  }
  return last;
}
/* The bank height wanders, so the wet width does too. One ray at one z
   under-measures it and leaves the upper river spilling past the curtain;
   take the widest the channel gets as it approaches the edge. */
let lipL = 0, lipR = 0;
for (let z = FALL_TOP - 7; z <= FALL_TOP + 0.5; z += 0.5) {
  lipL = Math.max(lipL, channelHalfWidth(z, -1));
  lipR = Math.max(lipR, channelHalfWidth(z,  1));
}
const FALL_W = (lipL + lipR) * 1.04;
const FALL_CX = riverX(FALL_TOP - 0.5) + (lipR - lipL) / 2;
const fallMid = (FALL_TOP + FALL_BOT) / 2;

/* Water leaving a lip is a projectile: it carries the river's horizontal speed
   over the edge and only then falls, so the curtain is a parabola bulging
   downstream — not a plane. A flat billboard collapses to a line the moment
   you look at it from the side, which is exactly what a real fall does not do.
   Built as layered curved sheets so it keeps its body from any angle. */
const LIP_Z  = FALL_TOP + 0.3;
const POOL_Z = FALL_BOT + 0.6;
const THROW  = POOL_Z - LIP_Z;
const T_MIN = -0.34, T_MAX = 1.15;          // runs past lip and pool for continuity
const U_LIP  = (T_MAX - 0) / (T_MAX - T_MIN);
const U_POOL = (T_MAX - 1) / (T_MAX - T_MIN);
const POOL_Y = 0.28;

/* Closed shell, not stacked sheets. A waterfall has a cross-section — a wide
   flattened ellipse — and parallel planes betray themselves as separate layers
   the moment you view them edge-on. Sweeping that section along the parabola
   gives one body of water from every angle, and the loop naturally reads denser
   at the curtain's edges, where the surface turns away from the eye. */
function fallsGeometry(nu, nv) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) {
    const t  = T_MIN + (T_MAX - T_MIN) * j / nv;
    // Upstream of the lip the water is still running level — only past the
    // edge does gravity get hold of it. Carrying the parabola back through
    // t < 0 would sink the river before it ever reached the drop. Both ends
    // sit at the actual water surface, which is 0.28 above each bed level.
    const y  = t <= 0 ? FALL_H + 0.28
                      : FALL_H + 0.28 - (FALL_H) * t * t;
    const zc = LIP_Z + THROW * t;                    // throw goes as t
    const w  = FALL_W * (1 + 0.16 * Math.max(t, 0));
    // flat as a river approaching the edge, swelling as it aerates on the way down
    const th = t <= 0 ? 0.42 : 0.42 + 2.3 * t;
    for (let i = 0; i <= nu; i++) {
      const a  = (i / nu) * Math.PI * 2;
      const lx = Math.cos(a) * w * 0.5;
      let   pz = zc + Math.sin(a) * th;

      // The back of the sheet would otherwise sink into the cliff partway down
      // and be clipped by it, leaving a layer that stops in mid-air. Real water
      // hugs the rock instead: slide any buried vertex downstream until it
      // clears, so the back face lies against the face of the cliff.
      let pushed = false;
      for (let k = 0; k < 60 && terrainHeight(FALL_CX + lx, pz) > y - 0.1; k++) {
        pz += 0.2; pushed = true;
      }
      // and then stand a little proud of it: lying exactly on the rock, the two
      // surfaces fought over depth and the loser showed through in blotches
      if (pushed) pz += 0.45;

      pos.push(lx, y, pz);
      uv.push((Math.cos(a) + 1) * 0.5, (T_MAX - t) / (T_MAX - T_MIN));
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const falls = new THREE.Mesh(
  fallsGeometry(52, 64),
  new THREE.ShaderMaterial({
    fog: true, transparent: true, depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime:      { value: 0 },
      paper:      { value: SKY },
      uPool:      { value: U_POOL },
      uLip:       { value: U_LIP },
      uPhase:     { value: 0 },
      uDim:       { value: 1 },
      sunDir:     LIGHTING.sunDir,
      mistTime:   LIGHTING.mistTime,   // shared, so one clock drives every surface
      mistCol:    LIGHTING.mistCol,
      fogColor:   { value: scene.fog.color },
      fogDensity: { value: scene.fog.density },
    },
    vertexShader: /* glsl */`
      #include <common>
      #include <fog_pars_vertex>
      uniform vec3 sunDir;
      varying vec2 vUv;
      varying vec3 vN, vV, vMistPos, vSunV;
      void main() {
        vUv = uv;
        vSunV = (viewMatrix * vec4(sunDir, 0.0)).xyz;
        vMistPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vN = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vV = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      ${NOISE_GLSL}
      ${MIST_GLSL}
      uniform float uTime, uPool, uLip, uPhase, uDim;
      uniform vec3  paper;
      varying vec2  vUv;
      varying vec3  vN, vV, vMistPos, vSunV;

      void main() {
        float x = vUv.x + uPhase * 0.013;
        float t = uTime;

        // 0 at the pool surface, 1 at the lip; runs past both so the sheet
        // joins the upper river and the basin instead of ending at a seam
        float y = (vUv.y - uPool) / (uLip - uPool);

        // THE FALL, from its physics rather than from painted ribbons.
        //
        // Free fall: water leaves the lip slowly and accelerates, so distance
        // goes as time squared and a parcel's fall time is sqrt(drop). Every
        // pattern below lives in (across, fall-time) coordinates and rides
        // down at a constant rate in fall time — so on screen it speeds up
        // and stretches into streaks as it descends, as falling water does.
        float drop = clamp(1.0 - y, 0.0, 1.3);     // 0 at the lip, 1 at the pool
        float age  = sqrt(drop);
        // the lower sheet leans a little with the valley's wind
        float xs = x + 0.012 * drop * sin(age * 4.0 - t * 0.9);
        float ph = uPhase * 3.7;
        float clump  = noise3(vec3(xs *  13.0, age *  2.4 - t * 0.85, ph));        // curtains
        float strand = noise3(vec3(xs *  64.0, age *  6.5 - t * 2.30, ph + 3.1));  // ropes of water
        float fine   = noise3(vec3(xs * 170.0, age * 13.0 - t * 3.60, ph + 7.7));  // threads
        float flow   = clump * 0.50 + strand * 0.34 + fine * 0.16;

        // Continuity: the same water passes every level, so as it speeds up the
        // sheet must thin (thickness x speed is constant). Here that only makes
        // the curtain a little more sheer toward the foot: it stays one whole
        // veil. Torn into ropes with rock showing between, it looked ragged.
        float speed   = sqrt(0.07 + drop);           // 0.07: what it carries over the lip
        float thick   = 0.2646 / speed;              // 1 at the lip
        float breakup = smoothstep(0.04, 0.85, drop);
        float thr     = mix(-0.30, 0.02, breakup);
        float cover   = smoothstep(thr, thr + 0.22, flow);

        // Aeration: over the lip the water is still glass — smooth, dark,
        // mirroring the sky. Turbulence grows with the fall and whitens it.
        float white = smoothstep(0.015, 0.30, drop);
        float m = cover * mix(0.86, 0.80 + 0.20 * strand, white) * mix(1.0, 0.88, breakup);

        // SILVER: the few threads that catch the light, only in white water
        float silver = smoothstep(0.80, 0.96, fine) * white * cover * 0.8
                     * (1.0 - smoothstep(0.92, 1.12, y));      // not on the flat upstream run

        // Upstream the sheet dissolves into the river's own surface, so the two
        // hand over rather than butting together at a visible seam.
        m *= (1.0 - smoothstep(1.03, 1.42, y));
        // Nothing of the sheet survives below the surface: its sub-surface part
        // was laying a flat ghost rectangle across the pool.
        if (y < -0.12) discard;
        // strands dissolve on the way in, but only over the last stretch — a
        // longer fade left the curtain see-through at its foot
        m *= smoothstep(-0.02, 0.12, y);

        // The loop turns tangent to the eye at the curtain's edges, piling many
        // fragments into one pixel; feather them wide or they stack into a flap.
        // And ragged, not ruled: the margin of a fall wanders as it drops.
        float xe = x + (noise3(vec3(age * 3.0 - t * 1.1, x * 5.0, ph + 11.0)) - 0.5) * 0.09 * drop;
        m *= smoothstep(0.005, 0.070, xe) * (1.0 - smoothstep(0.930, 0.995, xe));

        // Where it lands: a soft band of foam gathered at the waterline itself,
        // widest where the sheet is heaviest. The pool carries the rest.
        // The plunge: dense spray over the foot, so the base of the fall is
        // white water rather than a veil with rock showing through. Kept low and
        // billowing — a wide even band read as a white wall.
        float band = exp(-pow((y - 0.03) / 0.13, 2.0));
        float boil = noise3(vec3(x * 16.0, y * 7.0 - t * 0.9, t * 0.35)) * 0.6
                   + noise3(vec3(x * 41.0, y * 15.0 - t * 1.6, t * 0.5)) * 0.4;
        float foam = band * smoothstep(0.28, 0.72, boil + 0.25 * band)
                   * smoothstep(0.02, 0.14, x) * (1.0 - smoothstep(0.86, 0.98, x));

        // Where the shell turns edge-on, front and back pile into the same
        // pixels and stack into a hard bright rib. Fade by facing ratio.
        float facing = abs(dot(normalize(vN), normalize(vV)));

        float a = (clamp(m * 1.35, 0.0, 1.0) * 0.99 + foam * 0.75 + silver * 0.34)
                * uDim * smoothstep(0.05, 0.40, facing);
        if (a < 0.004) discard;
        // Only the face toward the eye: the shell's two layers are drawn row by
        // row in one call, so where both cover a pixel each row stacked them
        // in a different order and the curtain came out finely banded.
        if (dot(normalize(vN), normalize(vV)) < 0.0) discard;

        // White water is brighter than the overcast sky behind it; working in
        // multiples of the sky keeps it the brightest thing in the valley once
        // the film curve has rolled the highlights off.
        // Strands live in the upper midtones so the film curve keeps their
        // texture; only the spray is pushed into full white. When the whole
        // sheet sat above ACES's shoulder, everything below the lip clipped
        // to one flat white block.
        // 刘墉's falls: a curtain of broad rounded sheets, each a white crest
        // between grey troughs, combed through with fine falling lines — the
        // paper left white, the troughs washed in
        float lobeP = xs * 7.5 + noise3(vec3(xs * 3.0, age * 0.8, ph + 2.0)) * 1.4;
        float lobe  = 0.5 + 0.5 * cos(lobeP * 6.2831853);
        float crest = pow(lobe, 1.25);
        // fine lines run only down the fall: no term along it, or it bands
        float comb  = 0.84 + 0.10 * sin(x * 233.0 + sin(x * 41.0) * 2.0) + 0.06 * sin(x * 97.0);
        float body  = clamp(crest * comb, 0.0, 1.0);
        vec3 col = mix(paper * 0.30, paper * 0.96, smoothstep(0.12, 0.90, body));
        silver = 0.0;
        // the sheet is a rounded body of water: lit from the sun's side
        vec3  Nf  = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        col *= 0.72 + 0.28 * clamp(dot(Nf, normalize(vSunV)) * 0.5 + 0.5, 0.0, 1.0);
        // glass over the lip: dark where you look into it, sky where it turns away
        vec3 glass = mix(paper * 0.13, paper * 0.46, pow(1.0 - facing, 2.0)) * vec3(0.92, 1.0, 0.97);
        col = mix(glass, col, white);
        col = mix(col, paper * 1.0, clamp(foam, 0.0, 1.0));
        // 水要有情: the lower curtain sinks into a soft grey mist rather than
        // running bright white all the way down — less glare, a gentler fall
        col *= mix(0.80, 1.0, smoothstep(0.0, 0.55, y));
        gl_FragColor = vec4(applyMist(col, vMistPos), clamp(a, 0.0, 1.0));
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
);
// centred on the wet channel, which is not the meander line when the banks differ
falls.position.set(FALL_CX, 0, 0);
falls.renderOrder = 2;
/* The ink pass reads depth, and the curtain writes none (its two layers
   would fight row by row). A twin that draws only depth, with the same
   shader and so the same holes, lets the pass see the water instead of the
   cliff behind it — otherwise the rock's edges are inked across the fall. */
{
  const m = falls.material;
  const twin = new THREE.Mesh(falls.geometry, new THREE.ShaderMaterial({
    vertexShader: m.vertexShader, fragmentShader: m.fragmentShader, uniforms: m.uniforms,
    fog: true, side: THREE.DoubleSide, colorWrite: false, depthWrite: true, transparent: true,
  }));
  twin.position.copy(falls.position);
  twin.renderOrder = 2.5;   // after the curtain has drawn, before the spray
  scene.add(twin);
  falls.userData.twin = twin;
}   // transparents sort by object centre; the river's is much nearer
water.material.uniforms.fallCx.value    = FALL_CX;   // now that the channel is measured
water.material.uniforms.fallHalfW.value = FALL_W / 2;
scene.add(falls);

const fallLayers = [falls];   // (the depth twin shares the curtain's uniforms)

/* ══════════════════════════════════════════════════════════════
   BAMBOO — instanced segments, node rings, leaves
   ══════════════════════════════════════════════════════════════ */
function leafGeometry() {
  const S = 4, pos = [], uv = [], idx = [];
  for (let i = 0; i <= S; i++) {
    const t = i / S;
    const w = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.5 * (1 - t * 0.30);
    const bend = -Math.pow(t, 2.6) * 0.10;   // a bamboo blade is nearly flat and stiff
    pos.push(-w, t, bend, w, t, bend);
    uv.push(0, t, 1, t);
  }
  for (let i = 0; i < S; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* The grove is laid out once and never touched again — the wind lives in the
   vertex shader, so no matrices are rebuilt on the CPU per frame. */
const inkMats = [];
/* `light` is the albedo, `dark` what it drifts toward at the tip. Lighting is
   the same sun and sky as the rock, in world space — the old version lit each
   blade from a fixed direction in view space, so the light swung with the eye. */
const inkMat = (dark, light, translucency = 0, culm = 0, flutter = 0) => {
  const m = new THREE.ShaderMaterial({
    fog: true, lights: true, side: THREE.DoubleSide,
    uniforms: litUniforms({
      uTime: { value: 0 },
      dark:  { value: new THREE.Color(dark) },
      light: { value: new THREE.Color(light) },
      translucency: { value: translucency },
      flutter: { value: reduceMotion ? 0 : flutter },   // leaves only
      culm:  { value: culm },   // 1 on culm segments: age tint and node powder
      aged:  { value: new THREE.Color('#6b6a3e') },
      powder:{ value: new THREE.Color('#9aa39a') },
    }),
    vertexShader: /* glsl */`
      #include <common>
      #include <shadowmap_pars_vertex>
      #include <fog_pars_vertex>
      uniform float uTime, flutter;
      attribute vec3 aSwayVec;   // full displacement at peak sway
      attribute vec2 aSwayT;     // (speed, phase)
      attribute vec3 aStalk;     // (base y, height, age) of the culm this part belongs to
      varying vec2 vUv;
      varying vec3 vWN, vMistPos;
      varying float vAge, vHf;
      void main() {
        vUv = uv;
        vec3 objN = normalize(mat3(instanceMatrix) * normal);
        vWN = normalize(mat3(modelMatrix) * objN);

        vec4 worldPosition = modelMatrix * instanceMatrix * vec4(position, 1.0);
        // one continuous quadratic bend per culm, sampled at this vertex's
        // height, so every segment, node, twig and leaf agrees where they meet
        float hf = clamp((worldPosition.y - aStalk.x) / aStalk.y, 0.0, 1.3);
        // THE WIND. It blows one way, down the lean of the grove (+x), and it
        // never drops: a steady push, with gusts that cross the valley as waves.
        // aSwayT.y is the culm's place along the wind, so a gust reaches the
        // upwind culms first and runs through the grove; two wave trains of
        // different length keep it from ever repeating exactly, and a small
        // shiver of the culm's own (aSwayT.x) keeps neighbours from moving as one.
        // Mostly positive: bamboo is pushed over and springs back, it does not
        // swing evenly about upright.
        float gust = 0.45 + 0.40 * sin(uTime * 0.90 + aSwayT.y)
                          + 0.22 * sin(uTime * 0.37 + aSwayT.y * 0.6 + 1.3)
                          + 0.10 * sin(uTime * aSwayT.x * 2.3 + aSwayT.y * 5.0);
        worldPosition.xyz += aSwayVec * (hf * hf) * gust;
        // each blade trembles on its own, most at the tip, and harder in a gust
        if (flutter > 0.0) {
          float len = length(instanceMatrix[1].xyz);
          float ph  = dot(instanceMatrix[3].xyz, vec3(1.7, 2.3, 1.1));
          worldPosition.y += flutter * len * 0.05 * uv.y * uv.y * (0.45 + max(gust, 0.0))
                           * (sin(uTime * 2.6 + ph) + 0.5 * sin(uTime * 4.3 + ph * 1.7));
        }
        vec3 transformedNormal = normalMatrix * objN;
        vMistPos = worldPosition.xyz;
        vAge = aStalk.z;
        vHf  = hf;

        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <shadowmap_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      ${SHADOW_PARS_FRAG}
      ${LIGHT_GLSL}
      ${NOISE_GLSL}
      ${MIST_GLSL}
      uniform vec3  dark, light, aged, powder;
      uniform float translucency, culm;
      varying vec2 vUv;
      varying vec3 vWN, vMistPos;
      varying float vAge, vHf;
      void main() {
        vec3 N = normalize(vWN);
        N = gl_FrontFacing ? N : -N;
        vec3  albedo = mix(light, dark, vUv.y * 0.35 * (1.0 - culm));   // tips darken
        // older culms fade from green toward straw; every part of the plant shares it
        albedo = mix(albedo, aged, vAge * 0.32);
        if (culm > 0.5) {
          albedo *= 0.92 + 0.16 * vHf;   // the sheath-stained foot is darker
          // the waxy white bloom just below each node, patchy around the culm
          float band = smoothstep(0.80, 0.88, vUv.y) * (1.0 - smoothstep(0.93, 0.985, vUv.y));
          band *= 0.55 + 0.45 * noise3(vec3(vUv.x * 18.0, vUv.y * 6.0, vAge * 40.0));
          albedo = mix(albedo, powder, band * (0.28 - 0.15 * vAge));
        }
        float sh     = getShadowMask();
        vec3  col    = shadeLit(albedo, N, sh, 1.0);
        // a blade is thin enough for the sun to come through from behind
        col += albedo * sunColor * max(dot(-N, sunDir), 0.0) * translucency * sh;
        gl_FragColor = vec4(applyMist(col, vMistPos), 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  inkMats.push(m);
  return m;
};

const stalkGeo  = new THREE.CylinderGeometry(0.92, 1.0, 1, 9, 1, true);
stalkGeo.translate(0, 0.5, 0);
const branchGeo = stalkGeo.clone();
const ringGeo   = new THREE.CylinderGeometry(1.16, 1.16, 1, 9, 1);
const leafGeo   = leafGeometry();

/* build the grove — clusters hugging both banks, biggest nearest the eye */
const stalks = [];
let rs = 20240616;
const rnd = () => { rs = (rs * 1664525 + 1013904223) >>> 0; return rs / 4294967296; };

/* Nothing may stand in the corridor the camera looks down. Panning the aim
   sideways used to walk the sight line straight into the right-bank grove; the
   grove yields instead, so the framing is free to move. */
const sightX = FALL_CX + panX;
const blocksView = (x, z) => z < 36 && z > -24 && Math.abs(x - sightX) < 7.5;
/* On the homepage, keep the column behind the portrait and name clear of
   culms at any distance: thin poles rising straight past the head read as
   spikes, and the cliff behind the text should stand as one unbroken mass. */
/* On the homepage the groves on the falls side (the west, 白虎) massed along
   the skyline into a comb taller and denser than anything on the east. Thin
   the far ones there by half, by a position hash so no rnd() draws change. */
const thinWestRidge = (x, z) => {
  if (turnX <= 0 || z > -40 || x > channelX(z) - 10) return false;
  const v = Math.sin(x * 39.3468 + z * 11.1351) * 24634.6345;
  return v - Math.floor(v) < 0.5;
};
const behindName = (x, z) => {
  if (turnX <= 0) return false;
  const ex = FALL_CX + panX + 2.5, ez = 34 + backZ;
  const a = Math.atan2(x - ex, ez - z), aim = Math.atan2(turnX - 2.5, ez - (FALL_BOT - 4));
  return z < ez - 10 && Math.abs(a - aim) < 0.17;
};

const bendAt = (st, f) => st.lean * st.h * (f * f + st.bow * f * f * f * f);

function addStalk(x, z, h, r) {
  if (blocksView(x, z) || behindName(x, z) || thinWestRidge(x, z)) return;
  const ground = terrainHeight(x, z);
  // bamboo grows on the bank, never in the stream — clear of both the local
  // waterline (which steps up above the falls) and the channel itself
  if (ground < bedAt(z) + 1.1) return;
  // nor at the water's edge: anywhere within a few metres of open water
  // (the pool below the falls widens past the river's own channel)
  for (const rr of [3, 6]) {
    for (let k = 0; k < 8; k++) {
      const ox = Math.cos(k * Math.PI / 4) * rr, oz = Math.sin(k * Math.PI / 4) * rr;
      if (terrainHeight(x + ox, z + oz) < bedAt(z + oz) + 0.9) return;
    }
  }
  if (Math.abs(x - channelX(z)) < 9.5) return;
  // room around every culm, so a clump reads as separate stems, not a wall.
  // The gap grows with distance from the eye: what matters is the spacing on
  // screen, and far stems that are metres apart still land on one another.
  const gap = 2.6 * Math.max(1, (34 - z) / 40);
  for (const o of stalks) if ((o.x - x) ** 2 + (o.z - z) ** 2 < gap * gap) return;
  stalks.push({
    x, z,
    base: ground - 0.4,
    h, r,
    segs: 6 + Math.floor(rnd() * 5),
    // One wind for the whole grove: every culm leans the same way by nearly
    // the same amount. Leaning each its own way read as scribble, not bamboo.
    // (Same number of rnd() draws as before, so the layout is unchanged.)
    lean: (0.075 + rnd() * 0.0 + rnd() * 0.035),
    // how far the slender top bows over under the weight of its own leaves:
    // a straight culm reads as a pole, the bow is what says bamboo
    bow:  0.85 + rnd() * 0.35,
    dir:  (rnd() - 0.5) * 0.5,          // downwind is +x, give or take
    ph:   rnd() * Math.PI * 2,
    sp:   0.50 + rnd() * 0.60,
    amp:  0.028 + rnd() * 0.050,
  });
  // On the homepage no tip may lean in above the portrait: that is the one
  // thing the clear column behind the name is there to prevent.
  if (turnX > 0) {
    const ex = FALL_CX + panX + 2.5, ez = 34 + backZ;
    const off = Math.atan2(x - ex, ez - z) - Math.atan2(turnX - 2.5, ez - (FALL_BOT - 4));
    // the grove leans to the right; those just left of the name stand
    // nearly upright instead, so nothing bows in over the portrait
    const st = stalks[stalks.length - 1];
    if (z < ez - 10 && off < 0 && off > -0.42) {
      st.lean *= 0.2; st.amp *= 0.35;    // and they give less to the wind
    }
    // A wider clear margin beside the portrait, more of it on the upwind
    // (left) side: nothing taller than the head stands next to it. Skipped
    // at draw time, so no rnd() draw moves.
    if (z < ez - 10 && off > -0.40 && off < 0.22) st.skip = true;
    // 白虎不抬头: the near culms on the falls side are kept low, so the left
    // of the frame never stands taller than the right.
    if (z > -75 && x < channelX(z) - 8) st.h *= 0.70;
  }
  // where this culm stands along the wind: the phase its gusts arrive at
  stalks[stalks.length - 1].ph = -(x * 0.085 + z * 0.030);
}

/* Groves along both banks, receding into the mist. Nothing is placed close
   enough to crowd the lens — the eye should land on the water first. */
for (let c = 0; c < 52; c++) {
  const z    = 6 - Math.pow(rnd(), 0.55) * 150;
  const side = rnd() < 0.5 ? -1 : 1;
  // Far off, depth collapses on screen: clumps strung out along z stack into
  // one dense band. So distant clumps sit wider apart and thinner instead.
  const far  = sstep(-20, -140, z);
  const cx   = channelX(z) + side * (11 + rnd() * 20) * (1 + 0.5 * far);
  const n    = Math.max(1, 3 + Math.floor(rnd() * 4) - Math.round(2 * far));
  for (let i = 0; i < n; i++) {
    const x  = cx + (rnd() - 0.5) * 13 * (1 + 1.5 * far);
    const zz = z + (rnd() - 0.5) * 15;
    addStalk(x, zz, 10 + rnd() * 11, 0.16 + rnd() * 0.10);
  }
}

/* A light screen on each bank, set back far enough to stay scenery */
for (const side of [-1, 1]) {
  for (let i = 0; i < 6; i++) {
    const z = -6 - rnd() * 22;
    addStalk(channelX(z) + side * (13 + rnd() * 9), z, 13 + rnd() * 9, 0.18 + rnd() * 0.09);
  }
}

/* With the gaze turned (the homepage hero), the near right bank is bare grass
   and the frame sits heavy on the falls side. A few tall culms close in on
   that edge balance it, leaning into frame. Kept to a handful on purpose. */
if (turnX > 0) {
  for (const [dx, dz, h] of [[24, -4, 20], [21, -11, 18], [27, -8, 15], [22, 0, 13], [26.5, -14, 17],
                                     // a small clump under the moon (月下竹影)
                                     [44, 6, 11], [50, -1, 13], [56, -6, 10], [53, 7, 9]]) {
    addStalk(sightX + dx, dz, h, 0.16);
  }
}

/* No gorge-wall culms. Standing that close they read as dark slabs across the
   frame rather than as bamboo, and they were the one thing fighting the fall
   for the eye. The receding groves carry the setting on their own. */

/* Pre-roll the foliage so it doesn't shimmer between frames.
   Bamboo carries nothing on the lower culm, then throws thin side branches
   that each end in a small drooping spray — that silhouette is the whole plant. */
/* Homepage: three fewer culms on the falls-side ridge. Wood feeds fire, and
   the foliage grew heavier when the crowns were filled out, so the count
   comes down to keep the grove at "enough". They are skipped at draw time
   rather than removed, so no rnd() draw moves and nothing else shifts. */
if (turnX > 0) {
  stalks
    .filter(st => st.z < -40 && st.x < channelX(st.z) - 10)
    .map(st => { const v = Math.sin(st.x * 91.7 + st.z * 37.3) * 15731.7; return [v - Math.floor(v), st]; })
    .sort((a, b) => a[0] - b[0])
    .slice(0, 3)
    .forEach(([, st]) => { st.skip = true; });
  // 白虎不抬头: on the falls side, no culm may reach the top of the frame.
  // Seen from where the homepage eye settles, any whose tip comes within a
  // tenth of the frame's height of the top edge is left out.
  {
    const cam = new THREE.PerspectiveCamera(40, 1.95, 0.1, 700);
    cam.position.set(FALL_CX + panX + 2.5, 7.5 + liftY * 0.35, 34 + backZ);
    cam.lookAt(FALL_CX + panX + turnX, 19 + liftY, FALL_BOT - 4);
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const tip = new THREE.Vector3();
    for (const st of stalks) {
      tip.set(st.x + Math.cos(st.dir) * bendAt(st, 1), st.base + st.h, st.z).project(cam);
      if (tip.z < 1 && tip.x < -0.25 && tip.y > 0.78) st.skip = true;
      // and the falls side carries half the wood of the dragon side
      const hv = Math.sin(st.x * 53.1 + st.z * 17.7) * 9137.3;
      if (tip.z < 1 && tip.x < -0.35 && hv - Math.floor(hv) < 0.5) st.skip = true;
    }
  }
  // 孤木不成林: on the right of the frame a culm with no companion nearby is
  // left out, so what stands there stands in clumps
  const right = stalks.filter(st => !st.skip && st.x > sightX + 15 && st.z > -40);
  for (const st of right) {
    if (!right.some(o => o !== st && Math.hypot(o.x - st.x, o.z - st.z) < 8)) st.skip = true;
  }
  // and the same on the left half of the frame, judged as the eye sees it:
  // a culm with no other within a tenth of the frame's width stands alone
  {
    const cam = new THREE.PerspectiveCamera(40, 1.95, 0.1, 700);
    cam.position.set(FALL_CX + panX + 2.5, 7.5 + liftY * 0.35, 34 + backZ);
    cam.lookAt(FALL_CX + panX + turnX, 19 + liftY, FALL_BOT - 4);
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const seen = stalks.filter(st => !st.skip).map(st => {
      const v = new THREE.Vector3(st.x, st.base + st.h * 0.7, st.z).project(cam);
      return { st, x: v.x, y: v.y, ok: v.z < 1 && Math.abs(v.x) < 1.05 };
    }).filter(o => o.ok);
    for (const a of seen) {
      if (a.x < 0 && !seen.some(b => b !== a && Math.abs(b.x - a.x) < 0.10 && Math.abs(b.y - a.y) < 0.45)) a.st.skip = true;
    }
  }
}

const branchPlan = [], leafPlan = [];
for (let s = 0; s < stalks.length; s++) {
  const st = stalks[s];
  // detail follows the eye: near culms get full sprays, far ones a bare hint
  const near = Math.pow(sstep(-110, 22, st.z), 1.15);

  for (let seg = 0; seg < st.segs; seg++) {
    const f = (seg + 1) / st.segs;
    // far crowns start lower and use fewer, larger blades: same visual mass,
    // a fraction of the geometry
    if (f < 0.45 - (1 - near) * 0.14) continue;

    // fewer branches, denser sprays — scattered twigs read as a dead tree,
    // clumped ones read as a bamboo crown
    // and more of them toward the top, so the crown gathers into a head
    const top = seg === st.segs - 1;
    // the top node also sends up a couple of short twigs, so the culm ends in
    // a tuft of leaves instead of a bare pole poking out of its crown
    const nb = 1 + Math.floor(rnd() * 1.2 + near * 2 + (f - 0.45) * 4.2) + (top ? 2 : 0);
    for (let b = 0; b < nb; b++) {
      const crown = top && b >= nb - 2;
      const bi = branchPlan.length;
      // short twigs: the leaves, not bare wood, should carry the silhouette
      const bLen = st.h * (0.028 + rnd() * 0.040);
      branchPlan.push({
        // never above the culm's own tip: the top node sat at exactly 1.0 and
        // the jitter pushed its sprays into thin air
        s, f: Math.min(f + (rnd() - 0.5) * 0.08, 0.97),
        yaw:   rnd() * Math.PI * 2,
        len:   bLen,
        droop: crown ? -(0.6 + rnd() * 0.8)      // crown twigs angle up
                     : 0.02 + rnd() * 0.20,     // branches held out, only a slight bow
        // thick enough to stay on screen — at 0.09 of the culm a twig was
        // sub-pixel, so the leaves along it seemed to hover unattached
        rad:   Math.max(st.r * 0.16, 0.03),
        ph:    rnd() * Math.PI * 2,
      });

      // Bamboo leaves come in fans of three to six at the ends of short twigs
      // (the painter's 个 and 介), not singly down the branch like a pine.
      // Two or three fans per branch, out along its outer half.
      const nFans = 2 + Math.floor(rnd() * (1.6 + near));
      for (let k = 0; k < nFans; k++) {
        const at  = Math.min(0.35 + (k + rnd() * 0.5) / nFans * 0.65, 1.0);
        const nl  = 3 + Math.floor(rnd() * (1.5 + near * 2.5));
        const fanSide = rnd() < 0.5 ? -1 : 1;
        const lean0   = fanSide * (0.12 + rnd() * 0.14);
        for (let l = 0; l < nl; l++) {
          // leaf size set by the culm, not by the now much shorter twig
          const len = st.h * 0.13 * (0.48 + rnd() * 0.30) * (1.0 + (1 - near) * 0.5);
          // blades open like fingers from one point, the middle ones longest
          const u = nl > 1 ? l / (nl - 1) - 0.5 : 0;
          leafPlan.push({
            b: bi,
            along:  at,
            spread: lean0 + u * (0.95 + rnd() * 0.25),
            droop:  -0.22 + rnd() * 0.08 + Math.abs(u) * 0.35,  // outer fingers bow lower
            len:    len * (1.0 - Math.abs(u) * 0.45),
            wid:    len * (0.15 + rnd() * 0.04),   // lanceolate, about 6:1
            ph:     rnd() * Math.PI * 2,
          });
        }
      }
    }
  }
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
const P = new THREE.Vector3(), S3 = new THREE.Vector3();
const ORIGIN = new THREE.Vector3(), DIR = new THREE.Vector3(), TIP = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const segD = [], ringD = [], branchD = [], leafD = [];
/* Sway is a single smooth bend per culm, evaluated per vertex from its height
   in the shader. Each part carries the culm's full-height amplitude and its
   (base, height); before, every segment was rigidly shifted by the amount at
   its own foot, so neighbouring segments moved by different amounts and the
   culm came apart at every node in the wind. */
const push = (arr, mat, sx, sy, sz, speed, phase, st) =>
  st.skip || arr.push({ m: mat.clone(), s: [sx, sy, sz], t: [speed, phase], k: [st.base, st.h, culmAge(st)] });
/* 0 for a green first-year shoot, 1 for an old yellowed culm. Hashed from the
   position so it costs no draws from rnd() and the grove's layout is unchanged. */
function culmAge(st) {
  const v = Math.sin(st.x * 12.9898 + st.z * 78.233) * 43758.5453;
  return Math.pow(v - Math.floor(v), 1.6);
}

/* culms and their node rings, at rest */
for (const st of stalks) {
  const segH = st.h / st.segs;
  const dx = Math.cos(st.dir), dz = Math.sin(st.dir);
  const showRings = sstep(-110, 22, st.z) > 0.42;   // node rings only up close

  for (let s = 0; s < st.segs; s++) {
    const f0 = s / st.segs, f1 = (s + 1) / st.segs;
    // the culm curves: displacement grows with the square of the height
    const bend0 = bendAt(st, f0);
    const bend1 = bendAt(st, f1);
    const y0 = st.base + f0 * st.h;
    const tilt = Math.atan2(bend1 - bend0, segH);
    // tapering harder toward the tip, which is slender and whippy
    const rad = st.r * (1 - f0 * 0.34 - f0 * f0 * f0 * 0.30);

    P.set(st.x + dx * bend0, y0, st.z + dz * bend0);
    E.set(tilt * Math.sin(st.dir), 0, -tilt * Math.cos(st.dir));
    Q.setFromEuler(E);

    const amp = reduceMotion ? 0 : st.amp * st.h * 0.85;   // displacement at the tip, in a full gust
    S3.set(rad, segH * 1.02, rad);
    push(segD, M.compose(P, Q, S3), dx * amp, 0, dz * amp, st.sp, st.ph, st);

    if (s > 0 && showRings) {
      S3.set(rad, st.r * 0.30, rad);
      push(ringD, M.compose(P, Q, S3), dx * amp, 0, dz * amp, st.sp, st.ph, st);
    }
  }
}

/* side branches, each remembering its tip so a spray can hang off it */
for (const br of branchPlan) {
  const st = stalks[br.s];
  const bend = bendAt(st, br.f);

  ORIGIN.set(
    st.x + Math.cos(st.dir) * bend,
    st.base + br.f * st.h,
    st.z + Math.sin(st.dir) * bend
  );
  DIR.set(Math.cos(br.yaw), -br.droop, Math.sin(br.yaw)).normalize();
  br._org = ORIGIN.clone();
  br._dir = DIR.clone();

  const amp = reduceMotion ? 0 : st.amp * st.h * 0.85;     // the culm's, not this node's
  br._sway = [Math.cos(st.dir) * amp, 0, Math.sin(st.dir) * amp];
  br._t    = [st.sp, st.ph];

  Q.setFromUnitVectors(UP, DIR);
  S3.set(br.rad, br.len, br.rad);
  push(branchD, M.compose(ORIGIN, Q, S3), ...br._sway, st.sp, st.ph, st);
}

/* Every leaf is built in its own branch's frame: it continues along the twig,
   fans to one side of it, and hangs. Orienting leaves in world space instead
   is what made the sprays look scattered. */
const LDIR = new THREE.Vector3(), SIDE = new THREE.Vector3();
const XA = new THREE.Vector3(), YA = new THREE.Vector3(), ZA = new THREE.Vector3();

for (const lf of leafPlan) {
  const br = branchPlan[lf.b];
  TIP.copy(br._dir).multiplyScalar(br.len * lf.along).add(br._org);

  SIDE.crossVectors(UP, br._dir);
  if (SIDE.lengthSq() < 1e-6) SIDE.set(1, 0, 0);
  SIDE.normalize();

  LDIR.copy(br._dir).multiplyScalar(Math.cos(lf.spread))
      .addScaledVector(SIDE, Math.sin(lf.spread))
      .addScaledVector(UP, -lf.droop)
      .normalize();

  // blade runs along +Y; its curl (toward -Z) must fall downward
  YA.copy(LDIR);
  ZA.copy(UP).addScaledVector(YA, -UP.dot(YA));
  if (ZA.lengthSq() < 1e-6) ZA.set(0, 0, 1);
  ZA.normalize();
  XA.crossVectors(YA, ZA).normalize();

  S3.set(lf.wid, lf.len, lf.len);
  M.makeBasis(XA, YA, ZA).scale(S3).setPosition(TIP);
  push(leafD, M, ...br._sway, br._t[0], br._t[1], stalks[br.s]);
}

function buildMesh(geo, mat, data) {
  const n = data.length;
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  const sway = new Float32Array(n * 3);
  const time = new Float32Array(n * 2);
  const stalk = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    mesh.setMatrixAt(i, data[i].m);
    sway.set(data[i].s, i * 3);
    time.set(data[i].t, i * 2);
    stalk.set(data[i].k, i * 3);
  }
  geo.setAttribute('aSwayVec', new THREE.InstancedBufferAttribute(sway, 3));
  geo.setAttribute('aSwayT',   new THREE.InstancedBufferAttribute(time, 2));
  geo.setAttribute('aStalk',   new THREE.InstancedBufferAttribute(stalk, 3));
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

buildMesh(stalkGeo,  inkMat('#141d18', '#30422e', 0, 1), segD);
buildMesh(ringGeo,   inkMat('#161f14', '#2b3824'), ringD);
buildMesh(branchGeo, inkMat('#18231a', '#33452f'), branchD);
// 墨竹: the leaves are the darkest ink in the picture
buildMesh(leafGeo,   inkMat('#0e1510', '#27362a', 0.40, 0, 1), leafD);
console.log(`bamboo:  culms · ${branchD.length} branches · ${leafD.length} leaves`);

/* Contact occlusion for the grove: the ground's ambient darkens around each
   culm's foot, so bamboo stands in the earth instead of on top of it. Folded
   into the terrain's baked AO — no extra cost at runtime. */
{
  const W1 = SEG + 1, R = 2.6;
  for (const st of stalks) {
    const cx = (st.x + TW / 2) / CELL_X, cy = (TD / 2 + st.z) / CELL_Y;
    const rx = Math.ceil(R / CELL_X), ry = Math.ceil(R / CELL_Y);
    for (let iy = Math.floor(cy) - ry; iy <= Math.ceil(cy) + ry; iy++) {
      for (let ix = Math.floor(cx) - rx; ix <= Math.ceil(cx) + rx; ix++) {
        if (ix < 0 || iy < 0 || ix > SEG || iy > SEG) continue;
        const d = Math.hypot((ix - cx) * CELL_X, (iy - cy) * CELL_Y);
        if (d > R) continue;
        terrainAO[iy * W1 + ix] *= 1 - 0.32 * (1 - d / R) ** 2;
      }
    }
  }
  tGeo.attributes.aAO.needsUpdate = true;
}

/* ══════════════════════════════════════════════════════════════
   MIST — the white that separates one range from the next
   ══════════════════════════════════════════════════════════════ */
function mistTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  rg.addColorStop(0,   'rgba(255,255,255,0.92)');
  rg.addColorStop(0.42,'rgba(255,255,255,0.44)');
  rg.addColorStop(1,   'rgba(255,255,255,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}
const mistTex = mistTexture();
const mists = [];
/* Keep the haze off the near field. A sprite this size sitting between the eye
   and the valley spans the whole frame and lays a pale slab over everything —
   it was reading as a river far wider than the fall it feeds. */
for (let i = 0; i < 26; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: mistTex, transparent: true, depthWrite: false,
    opacity: (0.10 + rnd() * 0.20) * 0.7, color: SKY,
  }));
  const z = -26 - rnd() * 165;
  sp.position.set((rnd() - 0.5) * 200, 1.4 + rnd() * 16, z);
  const s = 26 + rnd() * 56;
  sp.scale.set(s, s * (0.20 + rnd() * 0.16), 1);
  sp.userData = { sp: 0.10 + rnd() * 0.26, ph: rnd() * Math.PI * 2, y: sp.position.y };
  mists.push(sp); scene.add(sp);
}

/* Spray thrown up where the stream lands, plus an additive bloom over the
   sheet itself — the falls should read as the one lit thing in the valley. */
for (let i = 0; i < 12; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: mistTex, transparent: true, depthWrite: false,
    opacity: (0.16 + rnd() * 0.20) * 0.55, color: SKY,   // thin: the pool should show dark through it
  }));
  sp.position.set(
    FALL_CX + (rnd() - 0.5) * 18,
    0.4 + rnd() * 5.5,
    FALL_BOT + 1 + rnd() * 9
  );
  const s = 9 + rnd() * 13;
  sp.scale.set(s, s * (0.40 + rnd() * 0.28), 1);
  sp.userData = { sp: 0, ph: rnd() * Math.PI * 2, y: sp.position.y };
  mists.push(sp); scene.add(sp);
}
/* a low veil at the foot only — glow across the cliff itself would bleach the
   rock that the water needs to read against */
for (let i = 0; i < 4; i++) {
  const gl = new THREE.Sprite(new THREE.SpriteMaterial({
    map: mistTex, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0.07 + rnd() * 0.07,
    color: new THREE.Color('#dbeaf2'),
  }));
  gl.position.set(
    riverX(FALL_BOT) + (rnd() - 0.5) * 14,
    0.8 + rnd() * 2.6,
    FALL_BOT + 1 + rnd() * 5
  );
  const s = 12 + rnd() * 12;
  gl.scale.set(s, s * 0.55, 1);
  gl.userData = { sp: 0, ph: rnd() * Math.PI * 2, y: gl.position.y };
  mists.push(gl); scene.add(gl);
}

/* A pale moon (metal) in the open sky above the falls — the ranges on the
   right rise to the top of the frame, so that is the sky there is.
   Placed in the frame of the opening view, then left fixed in the world, so
   it sits behind the ranges and they can cover its lower edge. */
const moon = (() => {
  // On a sky this pale a bright disc alone all but vanishes. The painter's
  // answer is to wash the sky AROUND the moon a shade darker (烘云托月) so the
  // untouched disc reads by contrast: a soft grey halo, then the white moon.
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const halo = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  halo.addColorStop(0.00, 'rgba(84,88,94,1.0)');
  halo.addColorStop(0.30, 'rgba(84,88,94,0.82)');
  halo.addColorStop(0.62, 'rgba(84,88,94,0.34)');
  halo.addColorStop(1.00, 'rgba(84,88,94,0)');
  g.fillStyle = halo; g.fillRect(0, 0, 256, 256);
  const disc = g.createRadialGradient(128, 128, 0, 128, 128, 34);
  disc.addColorStop(0.00, 'rgba(255,255,255,1)');
  disc.addColorStop(0.88, 'rgba(255,255,255,1)');
  disc.addColorStop(1.00, 'rgba(255,255,255,0)');
  g.fillStyle = disc; g.beginPath(); g.arc(128, 128, 34, 0, Math.PI * 2); g.fill();
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, fog: false,
    color: SKY.clone().multiply(new THREE.Color(1.06, 1.0, 0.88)).multiplyScalar(1.5),
  }));
  sp.renderOrder = -0.5;
  scene.add(sp);
  return sp;
})();
function placeMoon(eye, target) {
  const f = target.clone().sub(eye).normalize();
  const right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, f);
  const D = 470;
  // a fixed fraction of the frame, so the moon stays upper right in open sky
  // at any aspect — narrow phones and wide monitors alike
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), th = tv * camera.aspect;
  moon.position.copy(eye).addScaledVector(f, D)
    .addScaledVector(right, D * th * moonX).addScaledVector(up, D * tv * moonY);
  moon.scale.setScalar(D * 0.26 * moonS);
}

/* Birds — a skein of wild geese (雁阵) going home up the gorge, and a few
   stragglers. Each is one brush stroke: a tapered ribbon bent at the shoulders,
   and the bend is the wingbeat, done in the vertex shader. They flap, then
   glide a while. One instanced mesh, one draw call. Exempt from fog: a bird in
   an ink painting stays a clean dark mark however far off it is. */
const BIRD_N = 13, SKEIN = 9;
const birdFlock = (() => {
  const SEG_B = 6, pos = [], span = [], idx = [];
  for (let k = 0; k <= SEG_B * 2; k++) {
    const sN = k / SEG_B - 1;                       // -1 wingtip … 0 body … 1 wingtip
    pos.push(0, 0, 0, 0, 0, 0);
    span.push(sN, 1, sN, -1);
    if (k < SEG_B * 2) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSpan', new THREE.Float32BufferAttribute(span, 2));
  g.setIndex(idx);
  g.instanceCount = BIRD_N;
  const at = new Float32Array(BIRD_N * 4), ph = new Float32Array(BIRD_N * 2);
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4).setUsage(THREE.DynamicDrawUsage));  // xyz, opacity
  g.setAttribute('aPh', new THREE.InstancedBufferAttribute(ph, 2));                                 // phase, size
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */`
      uniform float uTime;
      attribute vec2 aSpan;
      attribute vec4 aAt;
      attribute vec2 aPh;
      varying float vA;
      void main() {
        float s = aSpan.x, a = abs(s);
        // beat a few times, then hold the wings out and glide
        float beat  = smoothstep(-0.25, 0.35, sin(uTime * 0.31 + aPh.x * 3.0));
        float theta = mix(0.16, 0.10 + 0.62 * sin(uTime * (5.2 + aPh.x * 0.25) + aPh.x * 6.28), beat);
        // the outer wing lags the inner: the stroke bends, it does not hinge
        float lift = a * sin(theta) + a * a * 0.30 * sin(theta - 0.9) - 0.10 * a * a;
        float th   = 0.016 + 0.085 * pow(1.0 - a, 1.4);          // loaded at the body, dry at the tips
        vec3 p = vec3(s * cos(theta * 0.7), lift + aSpan.y * th, 0.0) * aPh.y;
        // always broadside to the eye, like a mark on the paper
        vec4 mv = viewMatrix * vec4(aAt.xyz, 1.0);
        mv.xy += p.xy;
        gl_Position = projectionMatrix * mv;
        vA = aAt.w * (0.55 + 0.45 * (1.0 - a));
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        gl_FragColor = vec4(vec3(0.02, 0.025, 0.03), min(1.0, vA * 1.25));
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  return { mesh, at, ph };
})();
const birds = [];
for (let i = 0; i < BIRD_N; i++) {
  const lone = i >= SKEIN;
  birds.push({
    // place in the V behind the leader: alternate sides, each a little back and out
    dx: lone ? (rnd() - 0.5) * 60 : (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 3.3,
    dz: lone ? rnd() * 90        : Math.ceil(i / 2) * 3.0,
    dy: lone ? (rnd() - 0.5) * 12 : -Math.ceil(i / 2) * 0.35 + (rnd() - 0.5) * 0.5,
    sp: lone ? 0.9 + rnd() * 0.6 : 1.25,
    ph: rnd(), op: lone ? 0.70 + rnd() * 0.2 : 0.95,
    z: -50 - rnd() * 60,
  });
  birdFlock.ph[i * 2] = birds[i].ph;
  birdFlock.ph[i * 2 + 1] = (lone ? 1.8 + rnd() * 0.8 : 1.9 - Math.ceil(i / 2) * 0.05) * 1.3;
}
let skeinZ = -62;

/* ══════════════════════════════════════════════════════════════
   SPRAY — mist boiling up out of the plunge
   A few hundred soft billows, each born on the line where the sheet meets
   the pool. They rise, fan outward, drift downstream toward the eye and
   swell as they thin out. Every particle's whole life is a function of its
   seed and the clock, evaluated in the vertex shader — nothing is updated
   on the CPU. Seeds come from their own generator so the rest of the
   scene's layout is untouched.
   ══════════════════════════════════════════════════════════════ */
const SPRAY_N = lowPower ? 260 : 640;
const spray = (() => {
  let ss = 90210;
  const r = () => { ss = (ss * 1664525 + 1013904223) >>> 0; return ss / 4294967296; };
  const seed = new Float32Array(SPRAY_N * 4);
  for (let i = 0; i < SPRAY_N; i++) {
    // across the curtain (-1..1, weighted to the heavy middle), phase, rate, size
    const a = r() + r() - 1;          // triangular: favours the middle, reaches the edges
    seed.set([a, r(), 0.055 + r() * 0.07, 1.1 + r() * 2.2], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPRAY_N * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));

  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime:    { value: 0 },
      uBase:    { value: new THREE.Vector3(FALL_CX, POOL_Y, POOL_Z) },
      uHalfW:   { value: FALL_W / 2 },
      uViewH:   { value: 1 },
      uCol:     { value: SKY.clone().multiplyScalar(0.92) },
      uOpacity: { value: 0.13 },
    }]),
    vertexShader: /* glsl */`
      #include <common>
      #include <fog_pars_vertex>
      uniform float uTime, uHalfW, uViewH;
      uniform vec3  uBase;
      attribute vec4 aSeed;   // (across, phase, rate, size)
      varying float vAlpha;
      void main() {
        float life = fract(uTime * aSeed.z + aSeed.y);          // 0 → 1, then reborn
        // White on white shows nothing: the spray only reads where it spills
        // past the curtain — over the cliff foot either side and out across
        // the pool — so it has to fan wider and travel further than the sheet.
        float lift = 4.0 + 9.0 * fract(aSeed.y * 7.13);
        float run  = 3.0 + 8.0 * fract(aSeed.y * 3.71);
        // a third of them are rollers: they stay low and run out across the
        // pool, the way mist spills off a plunge along the water
        if (fract(aSeed.y * 11.3) < 0.34) {
          lift = 0.6 + 1.6 * fract(aSeed.y * 5.9);
          run  = 9.0 + 11.0 * fract(aSeed.y * 2.3);
        }
        vec3 p = uBase;
        p.x += aSeed.x * uHalfW * (0.85 + 0.80 * life);          // fans out as it climbs
        p.x += sin(uTime * 0.6 + aSeed.y * 40.0) * 0.8 * life;    // and wanders
        p.y += 0.15 + pow(life, 0.62) * lift;                      // fast off the water, then slows
        p.z += 0.4 + life * run;                                   // carried downstream
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        // A point sprite is tested at its centre's depth, so the pool just in
        // front of a billow clipped its lower half flat along the waterline.
        // Pull the depth (only the depth) a few units toward the eye: the
        // pool no longer cuts it, while a cliff between eye and falls still does.
        vec4 nearer = projectionMatrix * (mvPosition + vec4(0.0, 0.0, min(6.0, -mvPosition.z * 0.5), 0.0));
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        // world-sized billows: grow as they rise, scaled to pixels by distance
        float size = aSeed.w * (0.7 + 2.3 * life);
        gl_PointSize = size * projectionMatrix[1][1] * uViewH * 0.5 / max(-mvPosition.z, 0.1);
        vAlpha = smoothstep(0.0, 0.10, life) * (1.0 - smoothstep(0.50, 1.0, life));
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      uniform vec3  uCol;
      uniform float uOpacity;
      varying float vAlpha;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float soft = 1.0 - smoothstep(0.15, 1.0, r);
        float a = soft * soft * vAlpha * uOpacity;
        if (a < 0.003) discard;
        // lit from above, shadowed beneath — a flat disc reads as a sticker,
        // a shaded one as a billow with volume
        vec3 c = uCol * mix(1.04, 0.80, gl_PointCoord.y);
        gl_FragColor = vec4(c, a);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  pts.frustumCulled = false;
  pts.renderOrder = 3;           // over the falls, whose foot it is hiding
  scene.add(pts);
  return pts;
})();
const setSprayViewport = () => {
  spray.material.uniforms.uViewH.value = VH * renderer.getPixelRatio();
};
setSprayViewport();

/* ── input ──────────────────────────────────────────────────────
   Drag to look around, scroll to close in on the falls. The scripted
   drift keeps running until the first touch, then hands over for good.
   The hero omits all of this: a canvas that swallowed the wheel would
   stop the page scrolling. */
let controls = null, userDriving = false;
if (interactive) {
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;
  controls.rotateSpeed = 0.45;
  controls.zoomSpeed = 0.85;
  controls.panSpeed = 0.6;
  controls.minDistance = 3;
  controls.maxDistance = 190;
  controls.maxPolarAngle = Math.PI * 0.495;   // never duck below the waterline
  controls.target.set(FALL_CX, FALL_H * 0.40, FALL_BOT - 2);
  controls.addEventListener('start', () => { userDriving = true; });
}

const ptr = { x: 0, y: 0 }, aim = { x: 0, y: 0 };
const onPointer = e => {
  const r = canvas.getBoundingClientRect();
  // Clamped: the listener is on the window, so once the page scrolls the
  // pointer can sit far below the hero, and an unclamped aim drove the eye
  // down through the water and under the terrain.
  const cl = v => Math.min(1, Math.max(-1, v));
  aim.x = cl(((e.clientX - r.left) / r.width) * 2 - 1);
  aim.y = cl(((e.clientY - r.top) / r.height) * 2 - 1);
};
addEventListener('pointermove', onPointer);

// Track the canvas box rather than the window: in the hero it is a band whose
// height can change without the window ever resizing.
const ro = new ResizeObserver(() => {
  const s = sizeOf();
  if (s.w === VW && s.h === VH) return;      // no-op resizes would loop
  VW = s.w; VH = s.h;
  camera.aspect = VW / VH;
  fitFov();
  placeMoon(MOON_EYE, look);
  renderer.setSize(VW, VH, false);
  setSprayViewport();
});
ro.observe(box);

// Don't burn a GPU on a scene that has scrolled out of sight.
let onScreen = true, running = true;
const io = 'IntersectionObserver' in window
  ? new IntersectionObserver(es => { onScreen = es[0].isIntersecting; }, { threshold: 0 })
  : null;
if (io) io.observe(canvas);

/* 亭: a small open pavilion on a knoll on the right (青龙) side, the one
   human-scale mark in the landscape, the way a painter sets a tiny hut or
   pavilion among the hills to give them their size. Drawn in flat ink, it
   fades into the mist like the hills around it. Homepage only. */
if (SIGHT) {
  // near-black: the fog colour is the HDR sky, several times white, so even
  // a little of it lifts a mid grey into a pale ghost
  const inkDark  = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.006, 0.006, 0.006), fog: true });
  const inkMid   = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.022, 0.021, 0.020), fog: true });
  // the stones and the base take the hill's own warm grey, not ink
  const inkStone = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.075, 0.066, 0.052), fog: true });
  const pav = new THREE.Group();
  // a stone plinth that runs down into the hill, so it stands on the
  // ground at any slope instead of hovering at the corners
  // a thin stone base only a hand above the ground; the posts carry on
  // down into the hill below it, so on a slope nothing hangs in the air
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.55, 0.22, 6), inkStone);
  plinth.position.y = 0.05; pav.add(plinth);
  // six slim columns and a thin lattice rail between them
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 3.4, 6), inkMid);
    post.position.set(Math.cos(a) * 1.22, 0.35, Math.sin(a) * 1.22); pav.add(post);
    if (k !== 1) {   // the side facing the path stays open
      const b = (k + 1) / 6 * Math.PI * 2;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.06, 0.06), inkMid);
      rail.position.set((Math.cos(a) + Math.cos(b)) * 0.61, 0.62, (Math.sin(a) + Math.sin(b)) * 0.61);
      rail.rotation.y = -(a + b) / 2 + Math.PI / 2; pav.add(rail);
    }
  }
  // the roof: six-sided, concave, its corners swept up into points
  const roofG = new THREE.ConeGeometry(2.75, 1.45, 6, 5, true);
  const rp = roofG.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
    const t = 0.5 - y / 1.45;                       // 0 at the apex, 1 at the eaves
    const rr = Math.hypot(x, z) || 1e-6;
    const ang = Math.atan2(z, x);
    const corner = Math.pow(Math.abs(Math.cos(ang * 3)), 6);   // 1 at the six corners
    const lift = 0.42 * t * t * t * (0.35 + corner);           // curved sweep, highest at corners
    const sag  = -0.20 * Math.sin(t * Math.PI);                // concave slope
    rp.setXYZ(i, x * (1 + 0.10 * corner * t), y + lift + sag, z * (1 + 0.10 * corner * t));
  }
  roofG.computeVertexNormals();
  const roof = new THREE.Mesh(roofG, inkDark);
  roof.position.y = 2.65; pav.add(roof);
  // a round pearl finial, not a spike (no point aimed at the sky or the moon)
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), inkDark);
  top.position.y = 3.45; pav.add(top);
  // on a knoll right of the line of sight, middle distance: search a small
  // patch for its highest gentle spot so it sits on a crest, not a slope
  let best = null;
  for (let fwd = 62; fwd <= 80; fwd += 2) {
    for (let lat = 24; lat <= 40; lat += 2) {
      const x = SIGHT.ex + SIGHT.dx * fwd - SIGHT.dz * lat;
      const z = SIGHT.ez + SIGHT.dz * fwd + SIGHT.dx * lat;
      const h = terrainHeight(x, z);
      const g = Math.abs(terrainHeight(x + 1, z) - terrainHeight(x - 1, z))
              + Math.abs(terrainHeight(x, z + 1) - terrainHeight(x, z - 1));
      const score = h - g * 2.5;
      if (!best || score > best.score) best = { x, z, h, score };
    }
  }
  let low = best.h;
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2, rr = 1.55 * 1.25;
    low = Math.min(low, terrainHeight(best.x + Math.cos(a) * rr, best.z + Math.sin(a) * rr));
  }
  pav.position.set(best.x, low + 0.05, best.z);
  // drawn after the mist sprites, so the haze that drifts past the knoll
  // does not wash the one human-made thing in the picture into a ghost
  pav.traverse(o => { if (o.isMesh) o.renderOrder = 5; });
  pav.scale.setScalar(1.6);
  // a few dark stones at its foot, so it sits among rocks on the knoll
  for (const [dx, dz, rs] of []) {
    const st = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), inkStone);
    const x = best.x + dx * 1.6, z = best.z + dz * 1.6;
    st.position.set(x, terrainHeight(x, z) - rs * 0.35, z);
    st.scale.set(rs * 1.5, rs, rs * 1.2);
    st.rotation.set(0.3 * dx, dz, 0.2);
    scene.add(st);
  }
  pav.rotation.y = 0.35;
  scene.add(pav);
}

/* ── loop ───────────────────────────────────────────────────── */
const EYE_Y = 7.5 + liftY * 0.35;
const look = new THREE.Vector3(FALL_CX + panX + turnX, 19 + liftY, FALL_BOT - 4);
const MOON_EYE = new THREE.Vector3(FALL_CX + panX + 2.5, EYE_Y, 34 + backZ);
placeMoon(MOON_EYE, look);
const clock = new THREE.Clock();

/* Bake the terrain (see rockMat). One ordinary frame first, which draws the
   sun's shadow map; then the terrain alone, in its procedural material, laid
   flat into the bake texture. From here on the shadow map is only read by the
   bamboo and the boulders. */
function bakeTerrain() {
  camera.position.set(FALL_CX + panX + 2.5, EYE_Y, 34 + backZ);
  camera.lookAt(look);
  renderer.render(scene, camera);
  const hidden = [];
  for (const o of scene.children) {
    if (o !== terrain && !o.isLight && o.visible) { o.visible = false; hidden.push(o); }
  }
  terrain.material = rockMat;
  terrain.receiveShadow = true;
  terrain.frustumCulled = false;
  rockMat.uniforms.uBake.value = 1;
  renderer.setRenderTarget(bakeRT);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  rockMat.uniforms.uBake.value = 0;
  terrain.material = terrainMat;
  terrain.receiveShadow = false;
  terrain.frustumCulled = true;
  for (const o of hidden) o.visible = true;
}
bakeTerrain();

/* 勾勒: the ink line. The scene is drawn into an offscreen buffer, and a last
   pass reads its depth: wherever the ground steps away behind an edge — a
   ridge against the sky, a cliff against the valley, the pavilion, a stone —
   that edge is drawn in ink, broken and varying in weight like a brush line,
   heavy close by and faint in the distance. Tone mapping and the output
   colour space move to this pass. */
const inkRT = new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType, samples: 4,
  depthTexture: new THREE.DepthTexture(1, 1),
});
const postScene = new THREE.Scene();
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postMat = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false,
  uniforms: {
    tColor: { value: inkRT.texture }, tDepth: { value: inkRT.depthTexture },
    texel: { value: new THREE.Vector2(1, 1) }, px: { value: 1 },
    cNear: { value: camera.near }, cFar: { value: camera.far },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */`
    #include <packing>
    uniform sampler2D tColor, tDepth;
    uniform vec2  texel;
    uniform float px, cNear, cFar;
    varying vec2 vUv;
    float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vn(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
    }
    float depthAt(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      return d >= 0.99999 ? 1e5 : -perspectiveDepthToViewZ(d, cNear, cFar);
    }
    void main() {
      vec3  col = texture2D(tColor, vUv).rgb;
      float dc  = depthAt(vUv);
      float line = 0.0;
      if (dc < 1e4) {
        // Not a contour but ink soaking in at the edge of a wash: the edge is
        // sampled at a near and a far radius and the two are blended, so the
        // tone falls off softly inward instead of stopping on a hard line.
        vec2  sp = vUv / texel;
        float w  = px * (1.2 + 1.2 * vn(sp * 0.03)) * mix(1.6, 0.8, smoothstep(40.0, 220.0, dc));
        float eNear = 0.0, eFar = 0.0;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.7853982 + 0.39;
          vec2  o = vec2(cos(a), sin(a)) * texel;
          eNear = max(eNear, (depthAt(vUv + o * w) - dc) / dc);
          eFar  = max(eFar,  (depthAt(vUv + o * w * 3.0) - dc) / dc);
        }
        float soak = 0.55 * smoothstep(0.08, 0.50, eNear) + 0.45 * smoothstep(0.10, 0.60, eFar);
        float dry  = 0.55 + 0.45 * smoothstep(0.25, 0.60, vn(sp * vec2(0.06, 0.04) + 3.7));
        // only the near and middle ground: the far ranges are left to the mist
        float fade = 1.0 - smoothstep(60.0, 170.0, dc);
        line = soak * dry * fade;
      }
      // 水渍: a wash darkens a little where it meets a lighter one, as ink does
      // when it dries at the edge of a brushed area
      float l0 = dot(col, vec3(0.3, 0.59, 0.11));
      float l1 = dot(texture2D(tColor, vUv + vec2(texel.x * 2.0 * px, 0.0)).rgb, vec3(0.3, 0.59, 0.11));
      float l2 = dot(texture2D(tColor, vUv + vec2(0.0, texel.y * 2.0 * px)).rgb, vec3(0.3, 0.59, 0.11));
      float g  = (abs(l1 - l0) + abs(l2 - l0)) / max(l0, 0.05);
      col *= 1.0 - 0.05 * smoothstep(0.04, 0.25, g);
      col *= 1.0 - 0.22 * line * (1.0 - smoothstep(1.4, 2.4, l0));
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));
const _db = new THREE.Vector2();
function renderInk() {
  renderer.getDrawingBufferSize(_db);
  if (inkRT.width !== _db.x || inkRT.height !== _db.y) {
    inkRT.setSize(_db.x, _db.y);
    postMat.uniforms.texel.value.set(1 / _db.x, 1 / _db.y);
  }
  postMat.uniforms.px.value = renderer.getPixelRatio();
  renderer.setRenderTarget(inkRT);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
}

let scrollK = 0;
/* A guard for machines this turns out to be too much for: if frames keep
   arriving late, give up pixel density a step at a time; if a later stretch
   runs clean, take a step back. A background tab is throttled to a slow, even
   beat that looks just like a struggling GPU, so the way back up matters — but
   only twice, so it settles instead of hunting. Stalls are ignored. */
const BASE_RATIO = renderer.getPixelRatio();
let lastNow = 0, slow = 0, counted = 0, stepsUp = 0;
function setRatio(r) {
  renderer.setPixelRatio(r);
  renderer.setSize(VW, VH, false);
  setSprayViewport();
}
function watchPace(now) {
  const dt = now - lastNow; lastNow = now;
  if (dt <= 0 || dt > 120) return;
  counted++; if (dt > 24) slow++;
  if (counted < 90) return;
  const ratio = renderer.getPixelRatio();
  if (slow > 45 && ratio > 0.8) setRatio(Math.max(0.75, ratio - 0.25));
  else if (slow < 3 && ratio < BASE_RATIO && stepsUp < 2) { stepsUp++; setRatio(Math.min(BASE_RATIO, ratio + 0.25)); }
  counted = slow = 0;
}
function frame(now = 0) {
  if (!running) return;
  requestAnimationFrame(frame);
  if (!onScreen) { lastNow = 0; return; }
  watchPace(now);

  const t = clock.getElapsedTime();
  ptr.x += (aim.x - ptr.x) * 0.035;
  ptr.y += (aim.y - ptr.y) * 0.035;

  if (userDriving) {
    controls.update();
  } else {
    // stood well back, so the whole fall and the cliff it comes over are in frame
    // Low and looking up: it puts the sky above the gorge in frame, which is
    // the only ground the birds have to read against.
    // The view opens by settling: the eye starts a little high and far back
    // and eases down into the composed frame, like a scroll being unrolled.
    const k = reduceMotion ? 1 : Math.min(t / 4.5, 1);
    const open = 1 - k * k * (3 - 2 * k);
    // And as the page scrolls on, the eye rises: near ground slides away
    // faster than the far ranges, which is all parallax is.
    scrollK += (Math.min(Math.max(scrollY / Math.max(VH, 1), 0), 1) - scrollK) * 0.12;
    camera.position.x = FALL_CX + panX + 2.5 + ptr.x * 4.0 + Math.sin(t * 0.10) * 1.3;
    camera.position.y = EYE_Y - ptr.y * 2.2 + Math.sin(t * 0.14) * 0.35
                      + open * 3.0 + (interactive ? 0 : scrollK * 5.0);
    camera.position.z = 34 + backZ + Math.cos(t * 0.08) * 1.2 + open * 14.0;
    camera.lookAt(look);
  }

  sky.position.copy(camera.position);
  water.material.uniforms.uTime.value = t;
  for (const f of fallLayers) f.material.uniforms.uTime.value = t;
  for (const m of inkMats) m.uniforms.uTime.value = t;
  if (!reduceMotion) LIGHTING.mistTime.value = t;
  // spray holds a single still frame for reduced motion rather than vanishing
  spray.material.uniforms.uTime.value = reduceMotion ? 3.7 : t;

  for (const m of mists) {
    m.position.x += m.userData.sp * 0.016;
    if (m.position.x > 118) m.position.x = -118;
    m.position.y = m.userData.y + Math.sin(t * 0.22 + m.userData.ph) * 0.7;
  }
  // Homeward: the skein flies up the gorge, away from the eye and drawing in
  // toward the valley axis, rather than crossing the frame and leaving it.
  // Each bird fades in near the falls and out again deep in the valley.
  {
    const run01 = z => (-48 - z) / 127;
    const fade  = r => Math.min(1, Math.max(0, (r + 0.02) * 6)) * (1 - Math.max(0, r - 0.85) * 6);
    if (!reduceMotion) skeinZ -= 0.050;
    if (skeinZ < -175) skeinZ = -48;
    const axisX = FALL_CX + turnX * 0.5;
    for (let i = 0; i < BIRD_N; i++) {
      const b = birds[i], lone = i >= SKEIN;
      let x, y, z;
      if (lone) {
        if (!reduceMotion) b.z -= b.sp * 0.040;
        if (b.z < -175) b.z = -48 - Math.random() * 6;
        z = b.z; x = axisX + b.dx * (1 - 0.5 * run01(z)); y = 47 + b.dy;
      } else {
        z = skeinZ + b.dz; x = axisX - 6 + b.dx; y = 46 + b.dy;
      }
      y += Math.sin(t * 0.55 + b.ph * 6.28) * (lone ? 1.3 : 0.5);
      birdFlock.at.set([x, y, z, b.op * fade(run01(z))], i * 4);
    }
    birdFlock.mesh.geometry.attributes.aAt.needsUpdate = true;
    birdFlock.mesh.material.uniforms.uTime.value = reduceMotion ? 1.3 : t;
  }

  renderInk();
}
frame();

return {
  dispose() {
    running = false;
    if (io) io.disconnect();
    removeEventListener('pointermove', onPointer);
    ro.disconnect();
    renderer.dispose();
  },
};
}
