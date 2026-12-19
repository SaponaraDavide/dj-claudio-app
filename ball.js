// The sphere of the offline set. It follows the real song: the server sends how strong bass,
// voices and highs are over time, and every screen reads them at the current position.
const Ball = (() => {
  const HUES = 16, DEPTHS = 3;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const unit = ([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };

  // Net: an icosahedron with every side split in four, twice.
  function net() {
    const t = (1 + Math.sqrt(5)) / 2;
    const points = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
      [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
    let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4],
      [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let round = 0; round < 2; round++) {
      const middles = new Map();
      const middle = (a, b) => {
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        if (!middles.has(key)) middles.set(key, points.push(unit(points[a].map((v, i) => v + points[b][i]))) - 1);
        return middles.get(key);
      };
      faces = faces.flatMap(([a, b, c]) => {
        const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
        return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
      });
    }
    const edges = new Map();
    for (const [a, b, c] of faces) for (const [p, q] of [[a, b], [b, c], [c, a]]) edges.set(p < q ? `${p}-${q}` : `${q}-${p}`, [p, q]);
    // Uneven on purpose: a perfect net looks like a golf ball.
    const uneven = points.map(([x, y, z], i) => unit([x + 0.09 * Math.sin(12.9 * i), y + 0.09 * Math.sin(78.2 * i + 1), z + 0.09 * Math.sin(37.7 * i + 2)]));
    return { points: uneven, edges: [...edges.values()] };
  }

  // Dots: rings of points on a smaller sphere inside the net.
  function dots() {
    const list = [];
    for (let row = 1; row < 44; row++) {
      const height = Math.PI * row / 44, count = Math.round(88 * Math.sin(height));
      for (let i = 0; i < count; i++) {
        const turn = 2 * Math.PI * i / count;
        list.push([Math.sin(height) * Math.cos(turn), Math.cos(height), Math.sin(height) * Math.sin(turn)]);
      }
    }
    return list;
  }

  const mesh = net(), inner = dots();
  // Every knot of the net moves in its own way with the voices.
  const own = mesh.points.map(([x, y, z]) => Math.sin(5 * x + 2 * z) * Math.cos(4 * y - 3 * x));
  // Cyan on the left, blue and violet in the middle, pink on the right.
  const color = (hue, depth) => `hsl(${185 + 115 * hue / (HUES - 1)} 85% ${56 + 10 * depth}% / ${[0.16, 0.45, 0.9][depth]})`;
  const shades = Array.from({ length: HUES * DEPTHS }, (_, i) => color(Math.floor(i / DEPTHS), i % DEPTHS));
  const heard = { bass: 0, mid: 0, high: 0 };
  let angle = 0, last = 0;

  function listen(pulse, position, seconds) {
    const at = position / 1000 * (pulse?.fps ?? 1), i = Math.floor(at);
    for (const band of Object.keys(heard)) {
      const line = pulse?.[band];
      const now = line?.length && i < line.length ? (line[i] + (at - i) * ((line[i + 1] ?? line[i]) - line[i])) / 99 : 0;
      // Jump up with a hit, come down gently.
      heard[band] = Math.max(now, heard[band] * Math.exp(-seconds * (band === "high" ? 12 : 7)));
    }
  }

  function draw(canvas, pulse, position) {
    const now = performance.now(), seconds = Math.min(0.1, (now - last) / 1000);
    last = now;
    const side = canvas.clientWidth, scale = Math.min(2, devicePixelRatio || 1);
    if (!side) return;
    if (canvas.width !== Math.round(side * scale)) canvas.width = canvas.height = Math.round(side * scale);
    listen(pulse, position, seconds);
    const move = still.matches ? 0.3 : 1, { bass, mid, high } = heard;
    angle += seconds * move * (0.18 + 0.5 * mid);

    const context = canvas.getContext("2d"), center = canvas.width / 2;
    const size = center * (0.72 + 0.12 * move * bass);
    context.clearRect(0, 0, canvas.width, canvas.height);

    const glow = context.createRadialGradient(center, center, size * 0.5, center, center, center);
    glow.addColorStop(0, `hsl(225 90% 60% / ${0.10 + 0.22 * bass})`);
    glow.addColorStop(0.6, `hsl(255 90% 60% / ${0.07 + 0.16 * bass})`);
    glow.addColorStop(1, "transparent");
    context.fillStyle = glow;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const cos = Math.cos(angle), sin = Math.sin(angle), tilt = 0.35 + 0.12 * Math.sin(angle * 0.7);
    const up = Math.cos(tilt), over = Math.sin(tilt);
    const place = ([x, y, z], radius) => {
      const x1 = x * cos + z * sin, z1 = z * cos - x * sin, y1 = y * up - z1 * over, z2 = y * over + z1 * up;
      const near = 1 + 0.16 * z2;
      return [center + x1 * radius * near, center + y1 * radius * near, z2, x1];
    };
    const shade = (x, z) => Math.max(0, Math.min(HUES - 1, Math.round((x + 1) / 2 * (HUES - 1)))) * DEPTHS
      + (z > 0.25 ? 2 : z > -0.35 ? 1 : 0);
    const paths = shades.map(() => null);
    const path = i => paths[i] ??= new Path2D();

    const dot = scale * (1.1 + 0.9 * high);
    for (const point of inner) {
      const [x, y, z, side] = place(point, size * (0.9 - 0.06 * move * bass));
      path(shade(side, z * 0.6)).rect(x - dot / 2, y - dot / 2, dot, dot);
    }
    paths.forEach((item, i) => { if (item) { context.fillStyle = shades[i]; context.globalAlpha = 0.75 + 0.25 * high; context.fill(item); } });
    context.globalAlpha = 1;

    paths.fill(null);
    const knots = mesh.points.map((point, i) => place(point, size * (1 + 0.12 * move * mid * own[i])));
    for (const [a, b] of mesh.edges) {
      const p = knots[a], q = knots[b], item = path(shade((p[3] + q[3]) / 2, (p[2] + q[2]) / 2));
      item.moveTo(p[0], p[1]);
      item.lineTo(q[0], q[1]);
    }
    context.lineWidth = scale * 0.8;
    paths.forEach((item, i) => { if (item) { context.strokeStyle = shades[i]; context.stroke(item); } });

    paths.fill(null);
    for (const [x, y, z, side] of knots) {
      const radius = scale * (1.5 + 0.9 * z + 1.2 * high * Math.max(0, z)), item = path(shade(side, z));
      item.moveTo(x + radius, y);
      item.arc(x, y, Math.max(0.5, radius), 0, 7);
    }
    paths.forEach((item, i) => { if (item) { context.fillStyle = shades[i]; context.fill(item); } });
  }
  return { draw, heard };
})();
