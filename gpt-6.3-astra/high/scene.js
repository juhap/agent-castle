(() => {
  "use strict";
  const T = THREE;
  const { sin, cos, PI, abs, sqrt, min, max, pow, hypot, floor } = Math;
  const tau = PI * 2;
  const mix = (a, b, t) => a + (b - a) * t;
  const clamp = (x) => min(1, max(0, x));
  function smooth(a, b, x) {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  }
  let seed = 6294;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const range = (a, b) => mix(a, b, random());
  const pick = (arr) => arr[floor(random() * arr.length)];

  const canvas = document.querySelector("canvas");
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(40, 1, 0.5, 650);
  const sun = new T.DirectionalLight(0xffe5b3, 2.92);
  sun.position.set(39, 39, 22);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 115 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.028;
  sun.shadow.bias = -0.00018;
  const rim = new T.DirectionalLight(0xcde7ff, 0.82);
  rim.position.set(-23, 17, -37);
  scene.add(sun, rim, new T.HemisphereLight(0xbfdfff, 0xc0adcc, 1.54));
  scene.fog = new T.FogExp2(0xc8e6ee, 0.0076);

  // A little extra clarity at close range. At the horizon the haze
  // shades from blue in the valley to cream on the sunlit ridgelines.
  const matte = new T.MeshLambertMaterial({ vertexColors: true });
  matte.shadowSide = T.DoubleSide;
  matte.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <fog_fragment>",
      `
    float d = max(vFogDepth - 47., 0.) * fogDensity;
    vec3 haze = mix(vec3(.36,.69,.83), fogColor, smoothstep(.3,1.7,d));
    gl_FragColor.rgb = mix(gl_FragColor.rgb,haze,1.-exp(-d*d-0.53*d));
  `,
    );
  };

  // Batch the scenery by region, so that a detail such as a battlement
  // can have hundreds of stones without hundreds of draw calls.
  let points = [],
    colors = [];
  const palette = new Map();
  function rgb(c) {
    if (typeof c !== "number") return c;
    if (!palette.has(c)) palette.set(c, new T.Color(c));
    return palette.get(c);
  }
  const tint = (c, s) => rgb(c).clone().multiplyScalar(s);
  const blend = (c, k, s) => rgb(c).clone().lerp(rgb(k), clamp(s));
  function tri(a, b, c, ca, cb = ca, cc = ca) {
    points.push(...a, ...b, ...c);
    for (const col of [ca, cb, cc]) {
      const v = rgb(col);
      colors.push(v.r, v.g, v.b);
    }
  }
  function quad(a, b, c, d, base, top = base) {
    tri(a, b, d, base, base, top);
    tri(b, c, d, base, top, top);
  }
  function batch(cast = true, receive = true, material = matte) {
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new T.Mesh(geo, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    scene.add(mesh);
    points = [];
    colors = [];
    return mesh;
  }
  // Local frame with x along a facade and z pointing outwards.
  function frame(x, z, angle = 0) {
    const u = cos(angle),
      v = sin(angle);
    return (dx, y, dz = 0) => [x + dx * u + dz * v, y, z + dz * u - dx * v];
  }
  function block(f, x, y, z, w, h, d, c, ct = c) {
    const a = f(x - w / 2, y, z + d / 2),
      b = f(x + w / 2, y, z + d / 2);
    const e = f(x - w / 2, y, z - d / 2),
      g = f(x + w / 2, y, z - d / 2);
    const lift = (p) => [p[0], p[1] + h, p[2]];
    const A = lift(a),
      B = lift(b),
      E = lift(e),
      G = lift(g);
    quad(a, b, B, A, c, ct);
    quad(b, g, G, B, c, ct);
    quad(g, e, E, G, c, ct);
    quad(e, a, A, E, c, ct);
    quad(A, B, G, E, ct);
    quad(e, g, b, a, c);
  }
  function radial(x, y, z, r, a) {
    return [x + r * sin(a), y, z + r * cos(a)];
  }
  function drum(x, z, y, h, r, s, c, n = 16, ct = c, angle = 0, caps = true) {
    for (let i = 0; i < n; i++) {
      const a = angle + ((i - 0.5) * tau) / n,
        b = a + tau / n;
      const A = radial(x, y, z, r, a),
        B = radial(x, y, z, r, b);
      const C = radial(x, y + h, z, s, b),
        D = radial(x, y + h, z, s, a);
      if (s === 0) tri(A, B, C, c, c, ct);
      else quad(A, B, C, D, c, ct);
      if (caps && s) tri(D, C, [x, y + h, z], ct);
      if (caps && r > s) tri(B, A, [x, y, z], c);
    }
  }
  const rockShape = new T.IcosahedronGeometry(1, 0).getAttribute("position");
  function lump(x, y, z, w, h, d, c, angle = random() * tau) {
    const f = frame(x, z, angle);
    const v = (i) => f(w * rockShape.getX(i), y + h * rockShape.getY(i), d * rockShape.getZ(i));
    for (let i = 0; i < rockShape.count; i += 3) {
      const col = (j) => tint(c, 0.83 + rockShape.getY(j) * 0.34);
      tri(v(i), v(i + 1), v(i + 2), col(i), col(i + 1), col(i + 2));
    }
  }

  const limestone = 0xf5dfb9,
    chalk = 0xffefcf,
    ashlar = 0xc4a789,
    shadow = 0x89756a;
  const slate = 0x30537a,
    edge = 0x192f4c,
    skyTile = 0x48729a,
    gilt = 0xffb73c;
  const carmine = 0xcf1531,
    midnight = 0x202335;
  function arch(f, x, y, z, w, h, color) {
    const r = w / 2,
      spring = y + h - r;
    quad(f(x - r, y, z), f(x + r, y, z), f(x + r, spring, z), f(x - r, spring, z), color);
    const arc = (i) => f(x + r * cos((i * PI) / 10), spring + r * sin((i * PI) / 10), z);
    for (let i = 0; i < 10; i++) tri(f(x, spring, z), arc(i), arc(i + 1), color);
  }
  function lancet(f, x, y, z, w, h, fancy = false) {
    arch(f, x, y - 0.03, z + 0.016, w * 1.35, h + 0.12, ashlar);
    arch(f, x, y, z + 0.03, w, h, midnight);
    arch(f, x, y + 0.015, z + 0.04, w * 0.71, h * 0.86, 0x40516a);
    block(f, x, y - 0.09, z + 0.045, w * 1.65, 0.105, 0.18, chalk);
    if (fancy) {
      for (const s of [-1, 1]) {
        block(f, x + s * w * 0.64, y, z + 0.05, 0.085, h - w * 0.45, 0.13, limestone);
        block(f, x + s * w * 0.64, y + h - w * 0.49, z + 0.06, 0.16, 0.09, 0.16, chalk);
      }
      block(f, x, y, z + 0.05, 0.047, h * 0.96, 0.05, ashlar);
      block(f, x, y + h * 0.63, z + 0.05, w, 0.052, 0.045, ashlar);
    }
  }
  function banner(f, x, top, z, w, h) {
    block(f, x, top, z, w + 0.23, 0.07, 0.07, gilt);
    for (const [color, d, s] of [
      [gilt, 0, 1],
      [carmine, 0.012, 0.88],
    ]) {
      const hw = (w * s) / 2,
        y = top - h * s * 0.78;
      quad(f(x - hw, y, z + d), f(x + hw, y, z + d), f(x + hw, top, z + d), f(x - hw, top, z + d), color);
      tri(f(x - hw, y, z + d), f(x, top - h * s, z + d), f(x + hw, y, z + d), color);
    }
    const cy = top - h * 0.38;
    const star = (i) =>
      f(
        x + w * (i % 2 ? 0.13 : 0.36) * sin((i * PI) / 8),
        cy + w * (i % 2 ? 0.13 : 0.36) * cos((i * PI) / 8),
        z + 0.025,
      );
    for (let i = 0; i < 16; i++) tri(f(x, cy, z + 0.025), star(i + 1), star(i), gilt);
  }
  function spire(x, z, y, r, h, n, main) {
    drum(x, z, y - 0.08, 0.16, r * 0.98, r, edge, n);
    // Overlapping slate courses follow a flared profile.
    const radius = (t) => r * (0.022 + 0.75 * (1 - t) + 0.228 * pow(1 - t, 7));
    const rows = Math.ceil(h * 2.7);
    for (let j = 0; j < rows; j++) {
      const t = j / rows,
        u = (j + 1) / rows;
      const c = blend(slate, skyTile, 0.08 + t * 0.6);
      drum(x, z, y + t * h, h / rows, radius(t) + 0.035, radius(u), tint(c, 0.73), n, c, 0, false);
      drum(x, z, y + t * h - 0.036, 0.038, radius(t) - 0.05, radius(t) + 0.035, edge, n, slate, 0, false);
    }
    drum(x, z, y + h * 0.84, 0.072, radius(0.84) + 0.036, radius(0.84), gilt, n);
    drum(x, z, y + h - 0.05, 0.3, 0.11, 0.027, gilt, 8);
    lump(x, y + h + 0.18, z, 0.13, 0.14, 0.13, gilt);
    if (!main) drum(x, z, y + h + 0.24, 0.32, 0.045, 0, gilt, 6);
  }
  function merlon(f, x, y, z, w, d) {
    block(f, x, y, z, w, 0.52, d, limestone);
    block(f, x, y + 0.52, z, w + 0.07, 0.105, d + 0.07, chalk);
  }
  // Round towers have a battered base, string courses and corbels under the parapet.
  function tower(x, z, r, h, roof, main = false, offset = 0) {
    const n = r > 2 ? 24 : r > 1.3 ? 16 : 12;
    const face = r * cos(PI / n);
    const ring = (y, dy, a, b, c, ct = c) => drum(x, z, y, dy, a, b, c, n, ct, offset);
    ring(-0.58, 1.52, r + 0.31, r + 0.09, shadow, ashlar);
    ring(0.94, 0.16, r + 0.1, r + 0.1, chalk);
    ring(1.09, h - 1.1, r, r, tint(limestone, 0.73), limestone);
    ring(h - 1.05, 0.14, r + 0.035, r + 0.085, ashlar, chalk);
    ring(h - 0.9, 0.53, r, r, ashlar, shadow);
    ring(h - 0.47, 0.25, r + 0.155, r + 0.19, limestone);
    ring(h - 0.22, 0.14, r + 0.23, r + 0.23, chalk);
    ring(h - 0.08, 0.08, r + 0.2, r + 0.2, ashlar);
    for (let i = 0; i < n; i++) {
      const f = frame(x, z, offset + (tau * i) / n);
      block(f, 0, h - 0.91, face, 0.19, 0.49, 0.33, ashlar, limestone);
      for (let j = 0; j < h * 0.53; j++) {
        const y = 1.28 + floor(range(0, (h - 2.5) * 4)) * 0.25;
        const w = range(0.16, 0.36),
          xx = range(-0.16, 0.16);
        quad(
          f(xx - w / 2, y, face + 0.007),
          f(xx + w / 2, y, face + 0.007),
          f(xx + w / 2, y + 0.155, face + 0.007),
          f(xx - w / 2, y + 0.155, face + 0.007),
          pick([0xe5cba7, 0xbfa68e, 0xd1b795, 0xfce6be]),
        );
      }
      if (i % 2 === 0 && h > 5) {
        const royal = h > 10;
        lancet(f, 0, h - (royal ? 3.05 : 2.56), face, royal ? 0.43 : 0.245, royal ? 1.38 : 1.04, royal);
      }
      if (i % 4 === 0 && h > 7) lancet(f, 0, h - 5.65, face, 0.24, 1.09);
      if (!roof && i % 2 === 0) merlon(f, 0, h, face - 0.014, ((tau * (r + 0.18)) / n) * 1.1, 0.42);
    }
    if (h > 7) ring(h - 3.57, 0.14, r + 0.07, r + 0.065, chalk);
    if (roof) spire(x, z, h + 0.03, r + 0.4, roof, n, main);
    else ring(h - 0.05, 0.065, r - 0.23, r - 0.23, shadow);
  }

  function wall(p, q, h) {
    const [x, z] = p,
      dx = q[0] - x,
      dz = q[1] - z;
    const length = hypot(dx, dz),
      f = frame(x, z, Math.atan2(-dz, dx));
    const beam = (y, dy, d, c, ct = c) => block(f, length / 2, y, 0, length, dy, d, c, ct);
    beam(-0.55, 1.4, 1.35, shadow, ashlar);
    beam(0.81, 0.17, 1.38, limestone);
    beam(0.97, h - 1.01, 1.11, 0xd4b994, limestone);
    beam(h - 0.54, 0.32, 1.16, ashlar);
    beam(h - 0.24, 0.2, 1.31, chalk);
    beam(h - 0.04, 0.04, 1.29, ashlar);
    const count = Math.round(length / 1.17);
    for (let i = 0; i < count; i++) {
      const u = ((i + 0.5) * length) / count;
      merlon(f, u, h, 0.3, 0.63, 0.61);
      block(f, u, h - 0.75, 0.56, 0.235, 0.52, 0.15, limestone);
      if (i % 3 === 1) {
        block(f, u, 0.94, 0.55, 0.44, h - 1.45, 0.42, ashlar, limestone);
        block(f, u, h - 0.58, 0.59, 0.56, 0.17, 0.42, chalk);
      } else block(f, u, h - 1.83, 0.56, 0.105, 0.64, 0.045, midnight);
    }
    for (let i = 0; i < length * 5; i++) {
      const u = range(0.28, length - 0.28),
        y = 1.03 + floor(range(0, 7)) * 0.235;
      const w = range(0.1, 0.27);
      quad(
        f(u - w, y, 0.562),
        f(u + w, y, 0.562),
        f(u + w, y + 0.17, 0.562),
        f(u - w, y + 0.17, 0.562),
        pick([0xe2c69f, 0xbfa68a, 0xd9bd9e, 0xffebc7]),
      );
    }
  }
  function gate() {
    const f = frame(0, 7.36);
    block(f, 0, -0.4, -0.52, 4.6, 4.77, 1.04, ashlar, limestone);
    block(f, 0, 3.98, -0.38, 4.6, 0.36, 1.21, limestone);
    block(f, 0, 4.32, -0.4, 4.6, 0.17, 1.39, chalk);
    for (let i = -1; i <= 1; i++) merlon(f, i * 0.94, 4.49, -0.05, 0.54, 0.56);
    arch(f, 0, 0, 0.03, 2.52, 3.46, shadow);
    arch(f, 0, 0, 0.055, 2.25, 3.29, midnight);
    arch(f, 0, 0, 0.074, 2.03, 3.08, 0x592f24);
    for (let i = -6; i <= 6; i++) {
      const u = i * 0.15;
      block(f, u, 0, 0.089, 0.133, 2 + sqrt(1 - u * u), 0.03, pick([0x86412a, 0x743420, 0x8d4932]));
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < 7; i++)
        block(f, s * 1.32, i * 0.306, 0.095, 0.35, 0.294, 0.25, i % 2 ? limestone : chalk);
      for (let i = 0; i < 3; i++) block(f, s * 0.6, 0.36 + i * 0.86, 0.13, 0.75, 0.115, 0.06, midnight);
      block(f, s * 0.057, 0, 0.113, 0.075, 2.98, 0.06, midnight);
      lump(s * 0.2, 1.38, 7.55, 0.09, 0.1, 0.07, gilt);
    }
    const stone = (r, a, d) => f(r * cos(a), 2.14 + r * sin(a), d);
    for (let i = 0; i < 13; i++) {
      const a = (PI * i) / 13 + 0.006,
        b = (PI * (i + 1)) / 13 - 0.006,
        r = i === 6 ? 1.66 : 1.5;
      quad(
        stone(1.145, a, 0.23),
        stone(r, a, 0.23),
        stone(r, b, 0.23),
        stone(1.145, b, 0.23),
        i % 2 ? limestone : chalk,
      );
      quad(stone(r, a, 0), stone(r, b, 0), stone(r, b, 0.23), stone(r, a, 0.23), limestone);
      quad(stone(1.145, b, 0), stone(1.145, a, 0), stone(1.145, a, 0.23), stone(1.145, b, 0.23), shadow);
    }
    for (const s of [-1, 1]) {
      tower(s * 2.42, 6.99, 1.06, 5.84, 2.96);
      banner(frame(s * 2.42, 6.99), 0, 3.09, 1.085, 0.84, 2.01);
    }
  }
  function hall(x, z, w, d, h, roof) {
    const f = frame(x, z);
    block(f, 0, -0.3, 0, w, h + 0.3, d, ashlar, limestone);
    for (const y of [h - 3.1, h - 0.76, h - 0.25]) {
      block(f, 0, y, 0, w + 0.26, 0.16, d + 0.26, chalk);
    }
    block(f, 0, h - 0.08, 0, w + 0.52, 0.16, d + 0.52, edge);
    for (let i = 0; i < 4; i++) {
      const facade = frame(x, z, (i * PI) / 2);
      const length = i % 2 ? d : w,
        face = (i % 2 ? w : d) / 2;
      const bays = Math.round(length / 1.53);
      for (let j = 0; j < bays; j++) {
        const u = length * ((j + 0.5) / bays - 0.5);
        if (j === floor(bays / 2) && bays % 2 && h > 7) banner(facade, u, h - 0.93, face + 0.19, 1.08, 3.54);
        else {
          lancet(facade, u, h - 2.61, face, 0.56, 1.46, true);
          if (h > 7) lancet(facade, u, h - 5.22, face, 0.35, 1.29);
        }
      }
      for (let j = 0; j <= 2 * bays; j++) {
        const u = length * (j / (2 * bays) - 0.5);
        block(facade, u, h - 0.68, face, 0.24, 0.46, 0.32, ashlar, limestone);
        if (j % 2 === 0) block(facade, u, 0, face, 0.21, h - 3.08, 0.32, limestone);
      }
    }
    // Hipped roof with a gilded ridge
    const rows = Math.ceil(roof * 3),
      inset = min(w, d) * 0.5 + 0.32;
    for (let i = 0; i < rows; i++) {
      const y = h + (i * roof) / rows;
      const a = w / 2 + 0.39 - (inset * i) / rows,
        b = d / 2 + 0.39 - (inset * i) / rows;
      const e = inset / rows + 0.055;
      const pt = (s, t, high) => f(s * (a - e * high), y + (high * roof) / rows, t * (b - e * high));
      for (const s of [-1, 1]) {
        quad(pt(-s, s, 0), pt(s, s, 0), pt(s, s, 1), pt(-s, s, 1), slate, skyTile);
        quad(pt(s, s, 0), pt(s, -s, 0), pt(s, -s, 1), pt(s, s, 1), slate, skyTile);
      }
      block(f, 0, y - 0.045, 0, a * 2, 0.048, b * 2, edge);
    }
    block(f, 0, h + roof - 0.05, 0, w + 0.96 - 2 * inset, 0.13, d + 0.96 - 2 * inset, gilt);
  }
  function castle() {
    const corners = [
      [-6.72, 5.9],
      [6.72, 5.9],
      [8.65, -1.23],
      [5.35, -7.42],
      [-5.58, -7.5],
      [-8.91, -0.9],
    ];
    for (let i = 1; i <= 6; i++) {
      wall(corners[i % 6], corners[(i + 1) % 6], 3.64);
    }
    gate();
    // Pennants on the back curtain and on the two side walls.
    for (const i of [1, 3, 5]) {
      const [x, z] = corners[i],
        [u, v] = corners[(i + 1) % 6];
      const f = frame((x + u) / 2, (z + v) / 2, Math.atan2(z - v, u - x));
      if (i === 3) for (const offset of [-2.4, 2.4]) banner(f, offset, 3.33, 0.81, 1.14, 2.19);
      else banner(f, 0, 3.33, 0.81, 1.06, 2.19);
    }
    tower(...corners[0], 1.68, 5.46, 0);
    tower(...corners[1], 1.61, 5.5, 0);
    tower(...corners[2], 1.5, 7.44, 3.9);
    tower(...corners[3], 1.64, 5.58, 0);
    tower(...corners[4], 1.57, 6.59, 3.41);
    tower(...corners[5], 1.41, 6.44, 3.28);
    hall(-0.45, -0.58, 7.62, 5.64, 9.98, 3.61);
    hall(-5.09, 0.08, 2.78, 6.8, 5.2, 2.1);
    hall(4.62, -0.69, 2.86, 6.5, 5.73, 2.13);
    hall(0.32, -4.47, 6.5, 2.83, 6.77, 2.32);
    tower(-3.88, 1.94, 1.17, 10.6, 3.56);
    tower(3.08, 1.93, 1.03, 8.94, 3.31);
    tower(2.84, -2.61, 1.67, 12.25, 4.87);
    tower(-1.83, -2.75, 2.14, 14.55, 5.84, true);
    banner(frame(-1.83, -2.75, PI), 0, 10.79, 2.23, 1.3, 2.53);
    drum(-1.83, -2.75, 20.45, 3.06, 0.051, 0.035, 0x563325, 8);
    lump(-1.83, 23.54, -2.75, 0.13, 0.16, 0.13, gilt);
    batch();
  }
  castle();

  // The two faces of the pennant share one subdivided cloth surface.
  function makeFlag() {
    const cloth = document.createElement("canvas");
    cloth.width = 768;
    cloth.height = 320;
    const g = cloth.getContext("2d");
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(768, 0);
    g.lineTo(572, 160);
    g.lineTo(768, 320);
    g.lineTo(0, 320);
    g.closePath();
    g.fillStyle = "#ed1033";
    g.fill();
    g.clip();
    g.strokeStyle = "#ffcb48";
    g.lineWidth = 20;
    g.stroke();
    g.fillStyle = "#fff0a5";
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const r = i % 2 ? 47 : i % 4 ? 90 : 121;
      g.lineTo(259 + r * cos((i * PI) / 8), 160 + r * sin((i * PI) / 8));
    }
    g.fill();
    g.fillStyle = "#ea4021";
    g.beginPath();
    g.arc(259, 160, 29, 0, tau);
    g.fill();
    const map = new T.CanvasTexture(cloth);
    map.colorSpace = T.SRGBColorSpace;
    const geo = new T.PlaneGeometry(1, 1, 44, 12);
    const flag = new T.Mesh(
      geo,
      new T.MeshLambertMaterial({
        map,
        side: T.DoubleSide,
        alphaTest: 0.5,
        emissive: 0x500509,
      }),
    );
    flag.position.set(-1.83, 23.31, -2.75);
    flag.rotation.y = -0.12;
    flag.frustumCulled = false;
    scene.add(flag);
    const { position, uv } = geo.attributes;
    return (time) => {
      const phase = tau * time;
      for (let i = 0; i < position.count; i++) {
        const u = uv.getX(i),
          v = 1 - uv.getY(i);
        const ripple = 9 * u - phase + v * 0.84 + 0.5 * sin(phase * 0.5);
        position.setXYZ(
          i,
          u * (4.15 + 0.09 * sin(ripple)),
          -v * 1.72 - 0.33 * sin(u * PI) + u * (0.24 * sin(ripple * 0.5) + 0.1 * cos(ripple)),
          u * (0.55 * sin(ripple) + 0.14 * sin(2 * ripple + v) + 0.21 * cos(phase * 0.5)),
        );
      }
      position.needsUpdate = true;
      geo.computeVertexNormals();
    };
  }
  const flutter = makeFlag();

  // Continuous terrain sampling keeps the trees and the road on the same slopes.
  const noiseTable = Float32Array.from({ length: 65536 }, random);
  function noise(x, z) {
    const i = floor(x),
      j = floor(z),
      u = smooth(0, 1, x - i),
      v = smooth(0, 1, z - j);
    const read = (x, z) => noiseTable[(x & 255) + ((z & 255) << 8)];
    return mix(mix(read(i, j), read(i + 1, j), u), mix(read(i, j + 1), read(i + 1, j + 1), u), v);
  }
  function roadX(z) {
    return 7 * sin((z - 10) * 0.22) * smooth(9, 17, z);
  }
  function river(x, z) {
    return abs(x + 58 + 18 * sin(z * 0.042) + 7 * sin(z * 0.082));
  }
  const waterLine = -15.85;
  function ground(x, z) {
    const r = hypot(x, z);
    if (r < 8) return -0.024;
    const variation = noise(x * 0.21, z * 0.21) - 0.5;
    const s = r + variation * 2.7 * smooth(9.8, 14, r);
    const summit =
      -0.024 -
      0.69 * smooth(9, 13, s) -
      5.8 * smooth(12, 19, s) -
      7.5 * smooth(15, 32, s) +
      variation * 1.35 * smooth(10, 15, r);
    const road = -0.024 - 0.69 * smooth(9, 13, z) - 6 * smooth(12, 22, z) - 7.4 * smooth(18, 31, z);
    const hill = mix(summit, road, (1 - smooth(2.07, 4.27, abs(x - roadX(z)))) * smooth(6, 9, z));
    if (r < 22) return hill;
    const valley =
      -15.3 +
      noise(0.072 * x, 0.072 * z) * 3.1 +
      (noise(0.024 * x, 0.024 * z) * 9 + noise(0.052 * x, 0.052 * z) * 3) * smooth(29, 97, r) +
      smooth(85, 170, r) * noise(x * 0.027, z * 0.027) * 8;
    const channel = waterLine - 1 + max(0, river(x, z) - 5) * 0.81 + variation * 0.56;
    return mix(hill, min(valley, channel), smooth(22, 39, r));
  }
  function meadow(x, z, y) {
    const r = hypot(x, z);
    const p = noise(x * 0.3, z * 0.3) * 0.65 + noise(x * 0.86, z * 0.86) * 0.35;
    const top = blend(0x6a9c31, 0xc7d74a, p);
    const low = blend(0x174838, 0x527f33, noise(0.126 * x, 0.126 * z));
    const color = blend(top, low, smooth(11, 24, r));
    if (r < 9.8) color.multiplyScalar(0.62 + 0.3 * smooth(8, 9.8, r));
    if (y < waterLine + 0.63 && river(x, z) < 9)
      return blend(0xeed08c, color, smooth(waterLine, waterLine + 0.63, y));
    return tint(color, range(0.92, 1.05));
  }
  // Concentric bands give the summit much finer triangles than the forest floor.
  function land() {
    const n = 160;
    let prev;
    for (let r = 0; r < 210; r += r < 32 ? 0.55 : r < 50 ? 1.24 : 2.33) {
      const row = [];
      for (let i = 0; i < n; i++) {
        const a = ((i + range(-0.28, 0.28)) * tau) / n;
        const d = max(0, r + range(-0.16, 0.16)),
          x = sin(a) * d,
          z = cos(a) * d,
          y = ground(x, z);
        row.push({ p: [x, y, z], c: meadow(x, z, y) });
      }
      if (prev)
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n,
            p = prev[i],
            q = prev[j],
            s = row[i],
            t = row[j];
          tri(p.p, s.p, q.p, p.c, s.c, q.c);
          tri(q.p, s.p, t.p, q.c, s.c, t.c);
        }
      prev = row;
    }
    batch(false);
  }
  land();
  function road() {
    let prev;
    const paving = 0xe6b676;
    for (let z = 7.51; z < 33; z += 0.22) {
      const w = 1.14 + range(-0.09, 0.09);
      const row = [-w, -w + 0.22, w - 0.22, w].map((u) => {
        const x = roadX(z) + u;
        return [x, ground(x, z) + 0.062 + 0.068 * smooth(13, 20, z), z];
      });
      if (prev)
        for (let i = 0; i < 3; i++) {
          const c = i === 1 ? paving : 0xc19656;
          quad(prev[i], row[i], row[i + 1], prev[i + 1], c);
        }
      prev = row;
      if (z < 14 && random() < 0.7) {
        const x = roadX(z) + range(-0.74, 0.74);
        block(
          frame(x, z, range(-0.13, 0.13)),
          0,
          ground(x, z) + 0.054,
          0,
          range(0.22, 0.62),
          0.031,
          0.15,
          0xf6d094,
        );
      }
    }
    for (const s of [-1, 1]) {
      const f = frame(s * 1.29, 8);
      block(f, 0, -0.04, 1.05, 0.31, 0.33, 2.82, ashlar);
      block(f, 0, 0.26, 1.05, 0.38, 0.095, 2.82, chalk);
      for (const z of [0, 2.47]) {
        block(f, 0, -0.26, z, 0.47, 0.86, 0.47, ashlar, limestone);
        block(f, 0, 0.6, z, 0.55, 0.115, 0.55, chalk);
      }
    }
  }
  road();

  // Broken columns of stone form the outcrops below the grass.
  function crag(x, z, w, h, d) {
    const y = ground(x, z),
      f = frame(x, z, Math.atan2(x, z) + range(-0.45, 0.45));
    const col = pick([0x897e70, 0xb0a391, 0x817872, 0x989186, 0x747274, 0xc1aa92]);
    const top = [],
      edges = [],
      base = [];
    for (let i = 0; i < 7; i++) {
      const a = (i * tau) / 7,
        u = w * sin(a) * range(0.8, 1.1),
        v = d * cos(a) * range(0.82, 1.14);
      top.push(f(u * 0.73, y + h * (0.97 - (0.28 * v) / d + range(-0.16, 0.15)), v * 0.74));
      edges.push(f(u, y + h * (0.42 - (0.3 * v) / d + range(-0.26, 0.19)), v));
      base.push(f(u * 1.36, y - 3.98, v * 1.25));
    }
    for (let i = 0; i < 7; i++) {
      const j = (i + 1) % 7;
      quad(base[i], base[j], edges[j], edges[i], tint(col, 0.27), col);
      quad(edges[i], edges[j], top[j], top[i], col, tint(col, 1.13));
      tri(top[i], top[j], f(0, y + h, 0), col);
    }
  }
  function nearRoad(x, z, margin = 0) {
    return z > 6 && z < 35 && abs(x - roadX(z)) < 1.53 + margin;
  }
  for (let i = 0; i < 175; i++) {
    const a = range(0, tau),
      r = range(12.1, 18.3),
      x = r * sin(a),
      z = r * cos(a);
    const w = range(0.61, 1.9);
    if (!nearRoad(x, z, w + 1)) crag(x, z, w, min(range(0.55, 2.63), -ground(x, z) + 0.19), w * range(0.8, 1.33));
  }
  for (let i = 0; i < 380; i++) {
    const a = range(0, tau),
      r = range(9.97, 16.9),
      x = r * sin(a),
      z = r * cos(a);
    const w = range(0.09, 0.63);
    if (!nearRoad(x, z, w * 0.5))
      lump(x, ground(x, z), z, w, w * range(0.42, 1.27), w * 0.92, pick([0xa79981, 0xd3c0a1, 0x908679]));
  }
  batch();

  // The river follows the carved channel, with narrow glints along the current.
  for (let z = -204; z < 204; z += 1) {
    const line = (z, u) => [u - 58 - 18 * sin(z * 0.042) - 7 * sin(z * 0.082), waterLine, z];
    quad(line(z, -15), line(z + 1, -15), line(z + 1, 15), line(z, 15), 0x38b2bb);
    for (let j = 0; j < 4; j++) {
      const [x, y, t] = line(z, range(-6, 6));
      const w = range(0.42, 2.15);
      tri(
        [x, y + 0.05, t],
        [x + w, y + 0.05, t + 0.08],
        [x + w * 0.43, y + 0.05, t - 0.093],
        pick([0x8ddede, 0xfffada, 0x67c7c9]),
      );
    }
  }
  batch(false, false, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }));

  const pineColors = [0x235c49, 0x307350, 0x357753, 0x37804c, 0x649442, 0x397649, 0x235650];
  const groveColors = [0xaec830, 0xeab63c, 0x92be39, 0xd78d29, 0x6daa37, 0x82bb36];
  function pine(x, y, z, h, c, near) {
    const n = near ? 7 : 5,
      count = near ? 4 : 3;
    const radius = h * range(0.165, 0.26) * (near ? 1 : 1.47);
    if (near) drum(x, z, y - 0.32, h * 0.65, h * 0.041, h * 0.024, 0x543726, 5, 0x543726, 0, false);
    for (let k = 0; k < count; k++) {
      const t = k / count;
      const foot = y + h * (near ? 0.16 + t * 0.68 : -0.03 + t * 0.86);
      const r = radius * (1 - t * 0.58),
        a = random() * tau;
      const peak = [x, k === count - 1 ? y + h : foot + h * (near ? 0.42 : 0.49), z];
      const col = blend(c, 0xaedc58, 0.27 * t * t);
      const light = tint(col, 0.91 + 0.34 * t),
        dark = tint(col, 0.43 + 0.28 * t);
      const base = [];
      for (let i = 0; i < n; i++)
        base.push(radial(x, foot + h * range(-0.05, 0.05), z, r * range(0.81, 1.08), a + (i * tau) / n));
      for (let i = 0; i < n; i++) {
        const p = base[i],
          q = base[(i + 1) % n];
        tri(p, q, peak, dark, dark, light);
        if (near && k === 0) tri(q, p, [x, foot + h * 0.06, z], dark);
      }
    }
  }
  function oak(x, y, z, h, c) {
    drum(x, z, y - 0.24, h * 0.99, 0.054 * h, 0.021 * h, 0x614024, 6);
    const w = h * 0.3;
    for (let i = 0; i < 5; i++) {
      const a = 2.4 * i,
        r = i === 4 ? 0 : w * 0.65;
      lump(
        x + r * sin(a),
        y + h * (i === 4 ? 0.84 : 0.58 + 0.045 * i),
        z + r * cos(a),
        w,
        w * 1.03,
        w,
        tint(c, 0.73 + i * 0.084),
      );
    }
  }
  function woods() {
    for (let i = 0; i < 35; i++) {
      const a = range(0, tau),
        r = range(9.4, 11.76);
      const x = r * sin(a),
        z = r * cos(a);
      if (!nearRoad(x, z, 0.47) && !(z > 8 && abs(x) < 4.4))
        pine(x, ground(x, z), z, range(1.43, 3.8), pick(pineColors), true);
    }
    for (let i = 0; i < 565; i++) {
      const a = range(0, tau),
        r = range(9.2, 15.7),
        x = r * sin(a),
        z = r * cos(a);
      if (nearRoad(x, z)) continue;
      const w = range(0.14, 0.74);
      const c = pick([0x6d9d21, 0x90ad26, 0x457827, 0x87b82c, 0x528824]);
      lump(x, ground(x, z) + w * 0.18, z, w, w * range(0.66, 1.28), w, c);
    }
    for (let i = 0; i < 1420; i++) {
      const a = range(0, tau),
        r = range(9.26, 14.4),
        x = r * sin(a),
        z = r * cos(a);
      if (nearRoad(x, z, -0.29)) continue;
      const y = ground(x, z),
        h = range(0.09, 0.36);
      tri(
        [x - 0.087, y - 0.04, z],
        [x + 0.082, y - 0.035, z + 0.06],
        [x + 0.09, y + h, z],
        pick([0xb4dc38, 0xc0d738, 0x688917]),
      );
      if (i % 4 === 0) {
        const petal = pick([0xffdf36, 0xfffcdd, 0xff833c]);
        drum(x, z, y + h, 0.045, 0.025, 0.085, petal, 4, petal, random() * tau);
      }
    }
    batch();
    // Jittered cells distribute trees across the valley, leaving glades.
    for (let iz = -5; iz <= 5; iz++)
      for (let ix = -5; ix <= 5; ix++) {
        const near = hypot(ix, iz) < 1.9;
        const step = near ? 1.93 : 2.24;
        for (let u = -15; u < 15; u += step)
          for (let v = -15; v < 15; v += step) {
            const x = ix * 30 + u + random() * step,
              z = iz * 30 + v + random() * step;
            const r = hypot(x, z);
            if (r < range(13, 17.4) || r > 156 || nearRoad(x, z, 0.77)) continue;
            const y = ground(x, z);
            const cover = noise(x * 0.067, z * 0.067);
            if (y < waterLine + 0.28 || random() > 0.58 + cover * 0.61) continue;
            const h =
              range(2.8, 7.63) *
              mix(0.54, 1, smooth(13, 21, r)) *
              (0.8 + cover * 0.38) *
              (1 - 0.32 * smooth(22, 57, r));
            if (r < 38 && random() < 0.175) oak(x, y, z, h * 0.83, pick(groveColors));
            else {
              const c = blend(pick(pineColors), 0x92b936, max(0, noise(x * 0.079 + 14, z * 0.087) - 0.5) * 1.44);
              pine(x, y - 0.22, z, h, tint(c, range(0.82, 1.09)), r < 40);
            }
          }
        if (points.length) batch(near, near);
      }
  }
  woods();

  // Layered alpine ridges. Each radial slice shares its vertices with the
  // next, so the mountain range closes seamlessly behind the camera.
  function mountains(radius, height, color, haze) {
    const count = 320;
    let previous;
    for (let i = 0; i <= count; i++) {
      const a = (i * tau) / count,
        x = sin(a),
        z = cos(a);
      const sample = (f) => noise(radius + f * x, 27 + f * z);
      const peak = height * (0.18 + sample(5) * 0.8 + sample(21) * 0.33 + sample(66) * 0.12);
      const line = [];
      for (let k = 0; k <= 7; k++) {
        const t = k / 7;
        const r = radius - 61 * (1 - t) + sample(14) * 24 + range(-4, 4);
        const y = mix(-22, peak, t) + range(-2.9, 2.9);
        line.push([r * x, y, r * z]);
      }
      function facet(p, q, u) {
        const angle = Math.atan2(p[0], p[2]);
        const snow = smooth(0.63, 0.78, (p[1] + q[1] + u[1]) / (3 * height) + range(-0.04, 0.04));
        const key = 0.5 + 0.5 * sin(angle + 1.3);
        const light = 0.63 + 0.42 * key + 0.14 * sin(angle * 26) + range(-0.09, 0.09);
        const rock = tint(color, light);
        const ice = blend(0x9abdde, 0xfffcf4, 0.12 + 0.59 * key + 0.28 * sin(angle * 26) + range(-0.12, 0.13));
        const col = blend(rock, ice, snow);
        const shade = (v) => blend(col, 0xc4e4f0, haze + 0.52 * (1 - smooth(-5, height * 0.75, v[1])));
        tri(p, q, u, shade(p), shade(q), shade(u));
      }
      if (previous)
        for (let j = 0; j < 7; j++) {
          const p = previous[j],
            q = previous[j + 1],
            u = line[j],
            v = line[j + 1];
          facet(p, q, u);
          facet(q, v, u);
        }
      previous = line;
    }
    batch(false, false, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, fog: false }));
  }
  mountains(310, 40, 0x508bb5, 0.46);
  mountains(225, 25, 0x3c7ba5, 0.32);

  // A sky dome follows the camera. The cloud field is sampled on a plane
  // above the scene, so it foreshortens naturally towards the horizon.
  const sky = new T.Mesh(
    new T.SphereGeometry(540, 40, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `
    varying vec3 ray;
    void main() {
      ray=position;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
      fragmentShader: `
    varying vec3 ray;
    float hash(vec2 p) {
      vec3 p3=fract(vec3(p.xyx)*.1031);
      p3+=dot(p3,p3.yzx+33.33);
      return fract((p3.x+p3.y)*p3.z);
    }
    float noise(vec2 p) {
      vec2 i=floor(p),u=fract(p);
      u=u*u*(3.-2.*u);
      return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),
                 mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);
    }
    float cloud(vec2 p) {
      mat2 m=mat2(1.63,1.23,-1.23,1.63);
      return noise(p)*.54+noise(m*p)*.26+noise(m*m*p)*.13+noise(m*m*m*p)*.07;
    }
    void main() {
      vec3 d=normalize(ray);
      float y=max(0.,d.y);
      float glow=pow(max(0.,dot(d,normalize(vec3(.86,.29,.49)))),7.);
      vec3 blue=mix(vec3(.99,.952,.84),vec3(.17,.595,.89),1.-exp(-y*9.3));
      blue+=vec3(.21,.14,.035)*glow;
      vec2 p=d.xz*1.53/(y+.113);
      float density=cloud(p);
      float mask=smoothstep(.563,.619,density)*smoothstep(.012,.102,y);
      float shade=smoothstep(.5,.75,cloud(p+normalize(d.xz)*.21));
      vec3 cloudColor=mix(vec3(1.,.992,.921),vec3(.78,.89,.97),shade);
      gl_FragColor=vec4(mix(blue,cloudColor,mask),1.);
    }`,
    }),
  );
  sky.renderOrder = 10;
  scene.add(sky);
  // A small flock glides at different heights over the valley.
  function swift(index) {
    const shape = 0x203046;
    const body = [0, 0, 0],
      head = [0, 0.02, 0.22],
      tail = [0, -0.02, -0.26];
    const shoulder = [0.069, 0, 0.088],
      shoulderL = [-0.069, 0, 0.088];
    tri(shoulder, head, shoulderL, shape);
    tri(shoulder, shoulderL, tail, shape);
    for (const s of [-1, 1]) {
      tri(body, [s * 0.113, 0.04, -0.36], tail, shape);
      const wrist = [s * 0.295, 0.105, 0.07],
        elbow = [s * 0.27, 0.084, -0.064];
      const tip = [s * 0.66, 0.17, -0.218];
      quad([0, 0, 0.11], wrist, elbow, [0, 0, -0.115], shape);
      tri(wrist, tip, elbow, shape);
    }
    const bird = batch(false, false, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }));
    bird.scale.setScalar(0.81 + 0.12 * sin(index * 3.4));
    const coords = bird.geometry.attributes.position;
    const rest = coords.array.slice();
    return (time) => {
      const a = 2.18 - (tau * time) / 20 + 0.148 * index;
      const r = 24 + sin(7 * index) * 3;
      bird.position.set(r * sin(a), 14 + 1.6 * sin(a * 2 + index * 0.8) + index * 0.54, r * cos(a));
      bird.rotation.order = "YXZ";
      bird.rotation.set(0.13 * cos(2 * a), a - PI / 2, -0.26 + 0.2 * sin(a * 3 + index));
      const flap = tau * time * 2.35 + index * 2;
      const lift = smooth(0.3, 1, sin(a * 4 + index * 0.6));
      for (let i = 0; i < coords.count; i++) {
        const span = abs(rest[i * 3]);
        coords.setY(i, rest[i * 3 + 1] + lift * span * 0.57 * sin(flap - span));
      }
      coords.needsUpdate = true;
    };
  }
  const flock = Array.from({ length: 5 }, (_, i) => swift(i));

  function resize() {
    const aspect = innerWidth / innerHeight;
    camera.aspect = aspect;
    camera.fov = (360 / PI) * Math.atan(0.363 * max(1, 0.79 / aspect));
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(min(devicePixelRatio, 1.8, sqrt(3200000 / (innerWidth * innerHeight))));
    renderer.setSize(innerWidth, innerHeight, false);
  }
  resize();
  window.addEventListener("resize", resize);
  function paint(time) {
    const angle = 0.43 + (time * tau) / 60;
    camera.position.set(52 * sin(angle), 15.8 + 2.58 * sin(2 * angle - 0.96), 52 * cos(angle));
    camera.lookAt(0, 8.35, 0);
    sky.position.copy(camera.position);
    flutter(time);
    for (const fly of flock) fly(time);
    renderer.render(scene, camera);
  }
  // The camera, flock and cloth all return to their starting pose after 60 seconds.
  let start;
  function animate(now) {
    if (start === undefined) start = now;
    paint(((now - start) * 0.001) % 60);
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);
})();
