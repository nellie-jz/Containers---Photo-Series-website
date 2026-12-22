// A 3D model of one Containers plate, built to its real size.
//
// 1 unit is 1 mm. The plate is 10 x 21 inches and 24 mm deep (the white frame 23):
//   top    10 x 6 in   two 12 mm clear plexiglass blocks with the print between them,
//                      held by four stacks of 3 mm magnets (two in each block,
//                      against the print)
//   bottom 10 x 15 in  white frame with the second print recessed in it
//   back               two brushed aluminum braces joining the two parts
import * as THREE from "./three.min.js";
const { RoomEnvironment, RoundedBoxGeometry } = THREE;

const IN = 25.4;
const W = 10 * IN;
const PLEXI_H = 6 * IN;
const FRAME_H = 15 * IN;
const H = PLEXI_H + FRAME_H;
const DEPTH = 24;           // the acrylic
const FRAME_DEPTH = 23;     // the white frame: flush at the back, 1 mm shy at the front
const FRAME_FRONT = -DEPTH / 2 + FRAME_DEPTH;
const GLASS = 1.2;          // the glass over the lower print
const EDGE_ROUND = 1.4;     // flame polishing rounds the acrylic's edges
const FACE = 22.4;          // width of the white frame's face
const MAGNET_R = 3.25;
const MAGNET_Z = [-4.6, -1.55, 1.55, 4.6]; // two in each block, mirrored about the print
const MAGNET_INSET = 15.7;  // magnet center to the plexiglass edge
const PLEXI_Y = H / 2 - PLEXI_H / 2;
const FRAME_Y = -H / 2 + FRAME_H / 2;

// Estimated from the photos rather than measured:
const PRINT_RECESS = 4;     // how far the lower print sits behind the frame's face
const PAPER = 0.5;          // the photo paper between the acrylic blocks, a touch thicker than real so it shows
const WOOD = 16.5;          // width of the raw wood at the back
const RING_TILT = 0.136;    // radians the hanging rings stand off the frame: about 2.6 mm at the tip
const SIGNATURE = { w: 47.9, x: -30, fromBottom: 2 }; // on the back of the top print, as seen from behind
const BRACE = { w: 38, thick: 3, x: 86, fromTop: 42, fromBottom: 3 };

function canvasTexture(w, h, draw, color = true) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d", { willReadFrequently: true }), w, h);
  const texture = new THREE.CanvasTexture(canvas);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// Long parallel strokes: the brushing on aluminum, or wood grain.
function streaks(base, spread, count) {
  return (ctx, w, h) => {
    ctx.fillStyle = `rgb(${base.join(",")})`;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < count; i++) {
      const shift = (Math.random() - 0.5) * spread;
      ctx.fillStyle = `rgba(${base.map((c) => Math.round(c + shift)).join(",")},0.5)`;
      ctx.fillRect(Math.random() * w, 0, 0.5 + Math.random() * 1.5, h);
    }
  };
}

function rectPath(w, h, Type = THREE.Shape) {
  const p = new Type();
  p.moveTo(-w / 2, -h / 2);
  p.lineTo(w / 2, -h / 2);
  p.lineTo(w / 2, h / 2);
  p.lineTo(-w / 2, h / 2);
  p.closePath();
  return p;
}

function ringShape(w, h, border) {
  const shape = rectPath(w, h);
  shape.holes.push(rectPath(w - border * 2, h - border * 2, THREE.Path));
  return shape;
}

// The shine on the plexiglass: crisp diagonal reflections of a window and strip
// lights. They sweep across as the plate turns and get stronger edge-on, like
// real gloss, but stay see-through so the photo is always readable.
function glossMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv; varying vec3 vN; varying vec3 vPos;
      void main() {
        vUv = uv;
        vN = normalize(normalMatrix * normal);
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vPos = p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying vec3 vN; varying vec3 vPos;
      float band(float x, float from, float to, float soft) {
        return smoothstep(from - soft, from + soft, x) * (1.0 - smoothstep(to - soft, to + soft, x));
      }
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(-vPos);
        vec3 r = reflect(-v, n);
        float s = vUv.x - 0.36 * vUv.y + 1.15 * atan(r.x, r.z) + 0.2;
        float x = fract(s / 1.7) * 1.7;
        float light = 0.30 * band(x, 0.10, 0.44, 0.004)
                    + 0.42 * band(x, 0.49, 0.535, 0.004)
                    + 0.16 * band(x, 1.05, 1.32, 0.006);
        light *= 0.55 + 0.45 * vUv.y;                      // brighter toward the top
        float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        light = light * (1.0 + 1.2 * fresnel) + 0.22 * fresnel;
        gl_FragColor = vec4(vec3(1.0), clamp(light, 0.0, 0.7));
      }`,
  });
}

// Flame-polished acrylic is never perfectly flat: the surface ripples a little and
// holds tiny bubbles. Both work in mm, x across the edge and y along it.
const FLAME_POLISH = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float ripple(vec2 mm) {
    return noise(mm * vec2(0.22, 0.07)) + 0.45 * noise(mm * vec2(0.5, 0.21) + 7.0) - 0.72;
  }
  // x: bright rim and glint, y: the darker inside
  vec2 bubbles(vec2 mm, float amount) {
    vec2 result = vec2(0.0);
    for (int layer = 0; layer < 2; layer++) {
      float cell = layer == 0 ? 2.3 : 3.7;
      vec2 p = mm / cell + float(layer) * 19.0;
      vec2 id = floor(p);
      if (hash(id + 3.1) > amount) continue;
      float radius = mix(0.14, layer == 0 ? 0.30 : 0.48, hash(id + 5.7));
      vec2 center = 0.25 + 0.5 * vec2(hash(id + 1.3), hash(id + 8.9));
      vec2 d = (fract(p) - center) * cell;
      float dist = length(d);
      float soft = max(fwidth(mm.x) + fwidth(mm.y), 0.05) * 0.6;
      float inside = 1.0 - smoothstep(radius - soft, radius + soft, dist);
      float glint = 1.0 - smoothstep(0.0, radius * 0.6 + soft, length(d - radius * vec2(-0.35, 0.4)));
      result = max(result, vec2(inside * max(smoothstep(radius * 0.45, radius, dist) * 0.7, glint), inside));
    }
    return result;
  }`;

// The flame-polished edges: clear, softly rounded acrylic with a melted-looking
// core and highlights that wander along the edge as the plate turns.
function polishedEdgeMaterial(width, seed) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv; varying vec2 vMm; varying vec3 vN; varying vec3 vPos;
      void main() {
        vUv = uv;
        vMm = position.xy;
        vN = normalize(normalMatrix * normal);
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vPos = p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying vec2 vMm; varying vec3 vN; varying vec3 vPos;
      ${FLAME_POLISH}
      float band(float x, float from, float to, float soft) {
        return smoothstep(from - soft, from + soft, x) * (1.0 - smoothstep(to - soft, to + soft, x));
      }
      void main() {
        vec3 r = reflect(normalize(vPos), normalize(vN));
        vec2 spot = vMm + ${seed.toFixed(1)}; // so no two edges match
        float wave = ripple(spot);
        float across = vUv.x + 0.13 * wave;
        float slide = 0.9 * atan(r.x, r.z);
        float a = fract(vUv.y * 1.25 + 0.10 * across + 0.10 * wave + slide);
        float b = fract(vUv.y * 0.8 - 0.16 * across - 0.14 * wave - slide * 0.6 + 0.35);
        vec3 color = mix(vec3(0.70, 0.74, 0.78), vec3(0.89, 0.91, 0.93), smoothstep(0.05, 0.95, across));
        color = mix(color, vec3(0.48, 0.52, 0.57), 0.6 * band(across, 0.16, 0.32, 0.09));
        color = mix(color, vec3(0.55, 0.59, 0.64), 0.45 * band(b, 0.55, 0.80, 0.09));
        float shine = 0.9 * band(a, 0.12, 0.34, 0.035) + 0.7 * band(a, 0.385, 0.415, 0.018)
                    + 0.5 * band(b, 0.10, 0.22, 0.04);
        float rim = 1.0 - band(vUv.x, 0.09, 0.91, 0.08);   // light gathered in the rounded corners
        float light = clamp(max(shine, 0.85 * rim), 0.0, 1.0);
        color = mix(color, vec3(1.0), light);
        vec2 bubble = bubbles(spot, 0.30);
        color = mix(color, vec3(0.50, 0.54, 0.59), 0.55 * bubble.y);
        color = mix(color, vec3(1.0), bubble.x);
        float side = ${(width / 2).toFixed(2)} - abs(vMm.x);
        gl_FragColor = vec4(color, mix(0.72, 0.94, max(light, bubble.y)) * smoothstep(0.0, 0.8, side));
      }`,
  });
}

// The photo mirrored in one wall (left, right or top) of the front acrylic block, seen from inside.
// The wall shows the strip of print next to it, stretched and softened, fading
// toward the front face. `strength` is 0 when the wall should show no reflection.
const MIRROR_REACH = 40; // mm of photo squeezed into the 12 mm wall
function mirrorWall(nx, ny, photo) {
  const material = new THREE.ShaderMaterial({
    uniforms: { photo, strength: { value: 0 } },
    vertexShader: `
      varying vec2 vPhoto; varying float vDepth; varying float vAlong; varying float vTurn; varying vec2 vMm;
      void main() {
        vMm = vec2(position.z, ${nx ? "position.y" : "position.x"});
        vAlong = ${nx ? "uv.y" : "uv.x"};
        vec3 n = normalize(normalMatrix * normal);
        vTurn = atan(n.x, n.z);
        vDepth = clamp(position.z / ${(DEPTH / 2).toFixed(1)}, 0.0, 1.0);
        vec2 outward = vec2(${nx.toFixed(1)}, ${ny.toFixed(1)});
        vec2 mm = position.xy - vec2(0.0, ${PLEXI_Y.toFixed(3)}) - outward * vDepth * ${MIRROR_REACH.toFixed(1)};
        vPhoto = mm / vec2(${W.toFixed(1)}, ${PLEXI_H.toFixed(1)}) + 0.5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D photo; uniform float strength;
      varying vec2 vPhoto; varying float vDepth; varying float vAlong; varying float vTurn;
      varying vec2 vMm;
      ${FLAME_POLISH}
      float band(float x, float from, float to, float soft) {
        return smoothstep(from - soft, from + soft, x) * (1.0 - smoothstep(to - soft, to + soft, x));
      }
      void main() {
        float wave = ripple(vMm);
        vec3 color = texture2D(photo, clamp(vPhoto + 0.035 * wave, 0.004, 0.996), 2.0).rgb;
        vec3 mirrored = mix(vec3(0.34), color, mix(1.0, 0.78, vDepth));
        // polish: soft highlights that slide along the wall, and a bright rounded corner
        float a = fract(vAlong * 1.1 + 0.12 * vDepth + 0.10 * wave + vTurn * 0.9);
        float shine = 0.25 * band(a, 0.15, 0.36, 0.035) + 0.34 * band(a, 0.41, 0.445, 0.018);
        shine = max(shine, 0.75 * smoothstep(0.84, 0.98, vDepth + 0.05 * wave));
        mirrored = mix(mirrored, vec3(1.0), shine);
        vec2 bubble = bubbles(vMm, 0.30);
        mirrored = mix(mirrored, mirrored * 0.75, bubble.y);
        mirrored = mix(mirrored, vec3(1.0), 0.8 * bubble.x);
        gl_FragColor = vec4(mix(vec3(0.95), mirrored, strength), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  // each wall faces the middle of the block
  const geometry = nx
    ? new THREE.PlaneGeometry(DEPTH / 2 - 0.3, PLEXI_H - 1).rotateY(-nx * Math.PI / 2)
    : new THREE.PlaneGeometry(W - 1, DEPTH / 2 - 0.3).rotateX(ny * Math.PI / 2);
  geometry.translate(nx * (W / 2 - 0.35), PLEXI_Y + ny * (PLEXI_H / 2 - 0.35), DEPTH / 4 + 0.08);
  return new THREE.Mesh(geometry, material);
}

// The hanging ring: a triangle with rounded corners, its base at the strap.
function triangleRing(w, h, r) {
  const corners = [[-w / 2, 0], [0, h], [w / 2, 0]].map(([x, y]) => new THREE.Vector2(x, y));
  const path = new THREE.Path();
  corners.forEach((corner, i) => {
    const toward = (other, by) => corner.clone().add(other.clone().sub(corner).setLength(by));
    const size = i === 1 ? r * 1.7 : r; // the tip is rounder than the base
    const start = toward(corners[(i + 2) % 3], size);
    const end = toward(corners[(i + 1) % 3], size);
    if (i === 0) path.moveTo(start.x, start.y);
    else path.lineTo(start.x, start.y);
    path.quadraticCurveTo(corner.x, corner.y, end.x, end.y);
  });
  path.closePath();
  const points = path.getSpacedPoints(90).slice(0, -1).map((p) => new THREE.Vector3(p.x, p.y, 0));
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 160, 0.95, 12, true);
}

// Cuts one of the two prints out of a picture of the whole plate. The area is
// given in mm from the plate's top left corner.
function cutPrint(image, x, y, w, h, retouch) {
  const scale = image.naturalWidth / W;
  return canvasTexture(Math.round(w * scale), Math.round(h * scale), (ctx, cw, ch) => {
    ctx.drawImage(image, x * scale, y * scale, w * scale, h * scale, 0, 0, cw, ch);
    retouch?.(ctx, scale);
  });
}

const cutMainPrint = (image) => cutPrint(image, FACE + 0.3, PLEXI_H + FACE + 0.3, W - FACE * 2 - 0.6, FRAME_H - FACE * 2 - 0.6);

// The picture shows the magnets, which the model has as real objects. Each one is
// filled in from the photo around it, so it isn't seen twice when the plate turns.
const cutTopPrint = (image) => cutPrint(image, 0, 0, W, PLEXI_H, (ctx, scale) => {
  const r = 4.5 * scale;
  const size = Math.ceil(r * 2 + 6);
  for (const mx of [MAGNET_INSET, W - MAGNET_INSET]) for (const my of [MAGNET_INSET, PLEXI_H - MAGNET_INSET]) {
    const [left, top] = [Math.round(mx * scale - size / 2), Math.round(my * scale - size / 2)];
    const area = ctx.getImageData(left, top, size, size);
    const { data } = area;
    const rim = Array.from({ length: 48 }, (_, i) => {
      const angle = (i / 48) * Math.PI * 2;
      const x = Math.round(size / 2 + Math.cos(angle) * (r + 1));
      const y = Math.round(size / 2 + Math.sin(angle) * (r + 1));
      const at = (y * size + x) * 4;
      return { x, y, color: [data[at], data[at + 1], data[at + 2]] };
    });
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (Math.hypot(x - size / 2, y - size / 2) > r) continue;
      const sum = [0, 0, 0];
      let total = 0;
      for (const point of rim) {
        const weight = 1 / ((x - point.x) ** 2 + (y - point.y) ** 2 + 0.5);
        total += weight;
        point.color.forEach((c, i) => { sum[i] += c * weight; });
      }
      sum.forEach((c, i) => { data[(y * size + x) * 4 + i] = c / total; });
    }
    ctx.putImageData(area, left, top);
  }
});

const MAX_PIXELS = 2.6e6; // of the picture on screens denser than 2

export function createPlate(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  // what shows through the plexiglass is drawn separately; keep it sharp on ordinary screens
  renderer.transmissionResolutionScale = window.devicePixelRatio >= 2 ? 1 : 2;
  renderer.toneMapping = THREE.NoToneMapping; // keep the photos' own colors

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.42;
  const key = new THREE.DirectionalLight(0xffffff, 1.05);
  key.position.set(-420, 420, 800);
  const back = new THREE.DirectionalLight(0xffffff, 0.75);
  back.position.set(300, 400, -700);
  const fill = new THREE.DirectionalLight(0xffffff, 0.8);
  fill.position.set(900, 150, 250);
  const fillLeft = new THREE.DirectionalLight(0xffffff, 0.25);
  fillLeft.position.set(-900, 100, 0);
  scene.add(key, back, fill, fillLeft);

  const camera = new THREE.PerspectiveCamera(22, 1, 100, 6000);
  const plate = new THREE.Group();
  scene.add(plate);

  const add = (geometry, material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    plate.add(mesh);
    return mesh;
  };

  // --- materials ---
  const white = new THREE.MeshStandardMaterial({ color: 0xecebe8, roughness: 0.6 });
  const paper = new THREE.MeshStandardMaterial({ color: 0xe9e9e7, roughness: 0.9 });
  const nickel = new THREE.MeshStandardMaterial({ color: 0xa3a19c, roughness: 0.42, metalness: 0.9, envMapIntensity: 0.75 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x26282a, roughness: 0.6 });
  const sink = new THREE.MeshStandardMaterial({ color: 0x55575a, roughness: 0.5, metalness: 0.6 });
  const wood = new THREE.MeshStandardMaterial({
    map: canvasTexture(256, 256, streaks([222, 204, 180], 11, 420)), roughness: 0.8,
  });
  wood.map.wrapS = wood.map.wrapT = THREE.RepeatWrapping;
  wood.map.repeat.set(0.01, 0.01);
  const aluminum = new THREE.MeshStandardMaterial({
    map: canvasTexture(256, 64, streaks([168, 170, 173], 40, 900)), roughness: 0.55, metalness: 0.75, envMapIntensity: 0.62,
  });
  const plexi = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0, metalness: 0, specularIntensity: 0.05, transmission: 1, ior: 1.49, thickness: 2,
    attenuationColor: new THREE.Color(0xdfe9ea), attenuationDistance: 160,
  });
  // three.js softens whatever is seen through clear materials, which blurs the photo.
  // Look straight through the flat faces, and keep the softness for the rounded edges
  // and for the strip where the top edge shows.
  plexi.onBeforeCompile = (shader) => {
    const softened = "textureBicubic( transmissionSamplerMap, fragCoord.xy, lod )";
    const sharp = "textureLod( transmissionSamplerMap, fragCoord.xy, 0.0 )";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vClear;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvClear = vec2( abs( normal.z ), position.y );");
    shader.fragmentShader = shader.fragmentShader.replace("#include <transmission_pars_fragment>",
      "varying vec2 vClear;\n" + THREE.ShaderChunk.transmission_pars_fragment.replace(softened,
        `mix( ${softened}, ${sharp}, smoothstep( 0.97, 0.999, vClear.x ) * smoothstep( 1.0, 6.0, ${(PLEXI_H / 2).toFixed(1)} - vClear.y ) )`));
  };
  // The prints keep their own colors (emissive); only the reflection on top
  // of them comes from the lighting.
  const printMaterial = (gloss) => new THREE.MeshPhysicalMaterial({
    color: 0x000000, emissive: 0xffffff, roughness: 1, specularIntensity: 0,
    clearcoat: gloss, clearcoatRoughness: 0.04,
  });
  const topPrint = printMaterial(0);
  const mainPrint = printMaterial(0.7);

  // --- plexiglass, print and magnets ---
  const slab = new RoundedBoxGeometry(W, PLEXI_H, DEPTH / 2 - 0.15, 5, EDGE_ROUND);
  add(slab, plexi, 0, PLEXI_Y, DEPTH / 4 + 0.08);
  add(slab, plexi, 0, PLEXI_Y, -DEPTH / 4 - 0.08);
  const sheet = new THREE.PlaneGeometry(W - 2, PLEXI_H - 1);
  add(sheet, topPrint, 0, PLEXI_Y, PAPER / 2);
  const topBack = paper.clone();
  add(sheet, topBack, 0, PLEXI_Y, -PAPER / 2).rotation.y = Math.PI;

  const gloss = glossMaterial();
  const pane = new THREE.PlaneGeometry(W - EDGE_ROUND * 2, PLEXI_H - EDGE_ROUND * 2);
  add(pane, gloss, 0, PLEXI_Y, DEPTH / 2 + 0.06);
  add(pane, gloss, 0, PLEXI_Y, -DEPTH / 2 - 0.06).rotation.y = Math.PI;

    const edgeWidth = DEPTH / 2 - EDGE_ROUND;
  for (const z of [DEPTH / 4 + 0.08, -DEPTH / 4 - 0.08]) {
    const edge = polishedEdgeMaterial(edgeWidth, z > 0 ? 0 : 53);
    for (const s of [-1, 1]) {
      add(new THREE.PlaneGeometry(edgeWidth, PLEXI_H - EDGE_ROUND * 1.4), edge, s * (W / 2 + 0.04), PLEXI_Y, z).rotation.y = s * Math.PI / 2;
    }
    const top = add(new THREE.PlaneGeometry(edgeWidth, W - EDGE_ROUND * 1.4), edge, 0, H / 2 + 0.04, z);
    top.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
  }

  // Keep the photo from showing through the blocks' own cut edges: a pale layer
  // sits under the edge finish. The magnets are drawn on top, at the same depth
  // and height as the real ones, so the stack lines up from every side.
  const clearEdge = new THREE.MeshBasicMaterial({ color: 0xf1f2f4, transparent: true, opacity: 0.92 });
  const magnetSide = new THREE.MeshBasicMaterial({
    map: canvasTexture(4, 64, (ctx, w, h) => {
      const round = ctx.createLinearGradient(0, 0, 0, h);
      [[0, "#77797c"], [0.28, "#e4e5e6"], [0.55, "#a4a6a9"], [1, "#66686b"]].forEach(([at, color]) => round.addColorStop(at, color));
      ctx.fillStyle = round;
      ctx.fillRect(0, 0, w, h);
    }),
    transparent: true, opacity: 0.6, depthWrite: false,
  });
  const paperEdge = new THREE.MeshBasicMaterial({ color: 0xfaf8f3 });
  const seamShade = new THREE.MeshBasicMaterial({ color: 0x5f666d, transparent: true, opacity: 0.5, depthWrite: false });
  const clearWidth = DEPTH / 2 - 0.9; // reaches the seam, stops short of the rounded outer corner
  for (const s of [-1, 1]) {
    const onEdge = (w, h, material, y, z, lift, order) => {
      const mesh = add(new THREE.PlaneGeometry(w, h), material, s * (W / 2 + lift), y, z);
      mesh.rotation.y = s * Math.PI / 2;
      mesh.renderOrder = order;
    };
    for (const block of [-1, 1]) {
      onEdge(clearWidth, PLEXI_H - EDGE_ROUND * 0.6, clearEdge, PLEXI_Y, block * (clearWidth / 2 + 0.1), 0.02, -2);
    }
    // the paper's white edge, in the shaded groove between the blocks
    onEdge(PAPER + 0.7, PLEXI_H - EDGE_ROUND, seamShade, PLEXI_Y, 0, 0.05, 1);
    onEdge(PAPER, PLEXI_H - EDGE_ROUND, paperEdge, PLEXI_Y, 0, 0.08, 2);
    for (const sy of [-1, 1]) for (const z of MAGNET_Z) {
      onEdge(2.8, MAGNET_R * 2, magnetSide, PLEXI_Y + sy * (PLEXI_H / 2 - MAGNET_INSET), z, 0.07, 1);
    }
  }

  // The photo reflected inside the front block, only while looking at the front:
  // in the side edge farther from the viewer, and in the top edge.
  const photo = { value: null };
  const mirrors = [[-1, 0], [1, 0], [0, 1]].map(([nx, ny]) => ({ nx, wall: mirrorWall(nx, ny, photo) }));
  mirrors.forEach(({ wall }) => plate.add(wall));
  const updateMirrors = (angle) => {
    const { smoothstep } = THREE.MathUtils;
    for (const { nx, wall } of mirrors) {
      const facing = smoothstep(Math.cos(angle), 0, 0.12);
      const strength = nx ? facing * smoothstep(nx * Math.sin(angle), 0.02, 0.2) : facing;
      wall.visible = strength > 0;
      wall.material.uniforms.strength.value = strength;
    }
  };
  updateMirrors(0);

  const disc = new THREE.CylinderGeometry(MAGNET_R, MAGNET_R, 2.9, 40);
  disc.rotateX(Math.PI / 2);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const z of MAGNET_Z) {
    add(disc, nickel, sx * (W / 2 - MAGNET_INSET), PLEXI_Y + sy * (PLEXI_H / 2 - MAGNET_INSET), z);
  }

  // --- white frame ---
  const bevel = 0.5;
  const lip = new THREE.ExtrudeGeometry(ringShape(W - bevel * 2, FRAME_H - bevel * 2, FACE - bevel), {
    depth: PRINT_RECESS, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2,
  });
  add(lip, white, 0, FRAME_Y, FRAME_FRONT - PRINT_RECESS - bevel);
  const bodyDepth = FRAME_DEPTH - bevel; // runs up behind the lip so no seam shows on the sides
  add(new THREE.ExtrudeGeometry(ringShape(W, FRAME_H, WOOD), { depth: bodyDepth, bevelEnabled: false }),
    white, 0, FRAME_Y, -DEPTH / 2);
  // Raw wood at the back: four mitered pieces, each with the grain along its length.
  const woodPiece = (length) => {
    const l = length / 2;
    const shape = new THREE.Shape([[0, -l], [0, l], [-WOOD, l - WOOD], [-WOOD, -l + WOOD]].map(([x, y]) => new THREE.Vector2(x, y)));
    return new THREE.ShapeGeometry(shape);
  };
  const woodBack = new THREE.Group();
  const [woodW, woodH] = [W - 0.6, FRAME_H - 0.6];
  for (const [length, x, y, turn] of [
    [woodH, woodW / 2, 0, 0], [woodH, -woodW / 2, 0, Math.PI],
    [woodW, 0, woodH / 2, Math.PI / 2], [woodW, 0, -woodH / 2, -Math.PI / 2],
  ]) {
    const piece = new THREE.Mesh(woodPiece(length), wood);
    piece.position.set(x, y, 0);
    piece.rotation.z = turn;
    woodBack.add(piece);
  }
  woodBack.position.set(0, FRAME_Y, -DEPTH / 2 - 0.1);
  woodBack.rotation.y = Math.PI;
  plate.add(woodBack);

  // the joints between those pieces
  const woodJoint = new THREE.MeshBasicMaterial({ color: 0x6b5136, transparent: true, opacity: 0.6 });
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    add(new THREE.PlaneGeometry(0.35, WOOD * Math.SQRT2 - 0.6), woodJoint,
      sx * (W / 2 - WOOD / 2), FRAME_Y + sy * (FRAME_H / 2 - WOOD / 2), -DEPTH / 2 - 0.13).rotation.set(0, Math.PI, sx * sy * Math.PI / 4);
  }

  // mitered corners
  const miter = new THREE.MeshBasicMaterial({ color: 0x8c8a86, transparent: true, opacity: 0.4 });
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    add(new THREE.PlaneGeometry(0.25, FACE * Math.SQRT2 - 1), miter,
      sx * (W / 2 - FACE / 2), FRAME_Y + sy * (FRAME_H / 2 - FACE / 2), FRAME_FRONT + 0.03).rotation.z = -sx * sy * Math.PI / 4;
  }

  const opening = [W - FACE * 2 + 2, FRAME_H - FACE * 2 + 2];
  add(new THREE.PlaneGeometry(...opening), mainPrint, 0, FRAME_Y, FRAME_FRONT - PRINT_RECESS + 0.1);
  add(new THREE.PlaneGeometry(W - WOOD * 2 + 1, FRAME_H - WOOD * 2 + 1), paper, 0, FRAME_Y, -1).rotation.y = Math.PI;

  // The glass lies on the print. Its face is flat and clear, so its thickness is
  // what shows: a pale band around the print, with a fine line at the surface.
  // (The print's own material already carries the glass's reflections.)
  const glassSide = new THREE.MeshBasicMaterial({ color: 0x8fa79f });
  const glassLine = new THREE.MeshBasicMaterial({ color: 0xe3eeea });
  // just inside the opening, which the frame's rounded lip narrows by its bevel
  const [glassW, glassH] = [W - FACE * 2 - bevel * 2 - 0.1, FRAME_H - FACE * 2 - bevel * 2 - 0.1];
  const printZ = FRAME_FRONT - PRINT_RECESS + 0.1;
  for (const s of [-1, 1]) for (const [depth, z, material, inset] of [
    [GLASS, printZ + GLASS / 2, glassSide, 0],
    [0.22, printZ + GLASS - 0.11, glassLine, 0.03],
  ]) {
    add(new THREE.PlaneGeometry(depth, glassH), material, s * (glassW / 2 - inset), FRAME_Y, z).rotation.y = -s * Math.PI / 2;
    add(new THREE.PlaneGeometry(glassW, depth), material, 0, FRAME_Y + s * (glassH / 2 - inset), z).rotation.x = s * Math.PI / 2;
  }

  // the frame's edge casts a faint shadow onto the recessed print
  const shade = canvasTexture(256, 384, (ctx, w, h) => {
    for (const [x, y, gx, gy, a] of [[0, 0, 0, 14, 0.19], [0, 0, 10, 0, 0.13], [w, 0, w - 8, 0, 0.075], [0, h, 0, h - 5, 0.045]]) {
      const g = ctx.createLinearGradient(x, y, gx, gy);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  });
  add(new THREE.PlaneGeometry(W - FACE * 2, FRAME_H - FACE * 2),
    new THREE.MeshBasicMaterial({ map: shade, transparent: true }), 0, FRAME_Y, FRAME_FRONT - PRINT_RECESS + 0.3);

  // --- back: braces, screws, bumpers, hanging rings ---
  const backZ = -DEPTH / 2;
  const braceH = H - BRACE.fromTop - BRACE.fromBottom;
  // Countersunk: the head sits flush, inside a beveled hole.
  const sinkRim = new THREE.RingGeometry(3.9, 4.7, 40);
  const screwHead = new THREE.CircleGeometry(3.9, 40);
  const screwHole = new THREE.PlaneGeometry(2.6, 2.6);
  const screw = (x, y, z) => {
    add(sinkRim, sink, x, y, z - 0.04).rotation.y = Math.PI;
    add(screwHead, nickel, x, y, z - 0.05).rotation.y = Math.PI;
    add(screwHole, dark, x, y, z - 0.07).rotation.set(0, Math.PI, 0.5);
  };
  const rubber = new THREE.MeshPhysicalMaterial({ color: 0xe8ebee, transparent: true, opacity: 0.45, roughness: 0.15, clearcoat: 1 });
  const ring = triangleRing(17, 19, 3.6);
  for (const s of [-1, 1]) {
    add(new RoundedBoxGeometry(BRACE.w, braceH, BRACE.thick, 2, 0.4), aluminum, s * BRACE.x, -H / 2 + BRACE.fromBottom + braceH / 2, backZ - BRACE.thick / 2 - 0.15);
    const faceZ = backZ - BRACE.thick - 0.15;
    screw(s * BRACE.x, H / 2 - PLEXI_H - 7, faceZ);
    screw(s * BRACE.x, -H / 2 + 11, faceZ);
    const bumper = add(new THREE.SphereGeometry(5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), rubber, s * BRACE.x, -H / 2 + 25, faceZ - 0.1);
    bumper.rotation.x = -Math.PI / 2;
    bumper.scale.y = 0.5;

    const rx = s * (W / 2 - WOOD / 2);
    const ry = H / 2 - PLEXI_H - 46;
    add(new RoundedBoxGeometry(9.4, 33, 1, 2, 0.4), nickel, rx, ry, backZ - 0.7);
    screw(rx, ry + 2, backZ - 1.2);
    screw(rx, ry - 11, backZ - 1.2);
    const hinge = add(new THREE.CylinderGeometry(1.7, 1.7, 9.4, 20), nickel, rx, ry + 16, backZ - 1.9);
    hinge.rotation.z = Math.PI / 2;
    add(ring, nickel, rx, ry + 16, backZ - 1.9).rotation.x = -RING_TILT;
  }

  // --- view ---
  let needsRender = true;
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    // a phone's full resolution, as far as its memory allows; 2 is plenty on larger screens
    const density = window.devicePixelRatio || 1;
    const affordable = Math.sqrt(MAX_PIXELS / (w * h));
    renderer.setPixelRatio(Math.max(Math.min(density, 2), Math.min(density, 3, affordable)));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // fit the plate with room for its shadow, at every angle
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.position.z = Math.max((H * 0.56) / half, (W * 0.6) / (half * camera.aspect)) + W / 2;
    camera.updateProjectionMatrix();
    needsRender = true;
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  // Takes a loaded picture of the whole plate, seen straight on.
  function setPhoto(image) {
    const maps = [cutTopPrint(image), cutMainPrint(image)];
    [topPrint, mainPrint].forEach((material, i) => {
      maps[i].anisotropy = renderer.capabilities.getMaxAnisotropy();
      material.emissiveMap?.dispose();
      material.emissiveMap = maps[i];
      material.needsUpdate = true;
    });
    photo.value = maps[0];
    needsRender = true;
  }

  // Draws the signature onto the paper behind the top print. It is part of the
  // paper's own texture so that it shows through the acrylic.
  async function setSignature(url) {
    const image = await new THREE.ImageLoader().loadAsync(url);
    const scale = 5; // pixels per mm
    const [w, h] = [(W - 2) * scale, (PLEXI_H - 1) * scale];
    topBack.map = canvasTexture(w, h, (ctx) => {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      const [sw, sh] = [SIGNATURE.w * scale, (SIGNATURE.w * scale * image.height) / image.width];
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, w / 2 + SIGNATURE.x * scale, h - SIGNATURE.fromBottom * scale - sh, sw, sh);
    });
    topBack.needsUpdate = true;
    needsRender = true;
  }

  return {
    setPhoto,
    setSignature,
    // angle in radians: 0 is the front, Math.PI the back
    setAngle(angle) {
      if (angle !== plate.rotation.y) needsRender = true;
      plate.rotation.y = angle;
      updateMirrors(angle);
    },
    render() {
      if (needsRender) renderer.render(scene, camera);
      needsRender = false;
    },
  };
}
