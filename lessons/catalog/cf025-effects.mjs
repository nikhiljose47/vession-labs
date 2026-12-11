// CF02.5 F025I recipes. Each takes plain parameters and returns a recorded model; nothing here is specific to one shot.
// Water, drops and leaves are illustrative analytic motion; cloth, flame and smoke are Blender solver caches.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { gust, random, record, sphere } from './cf025-mesh.mjs';

const G = 9.81;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (t, a, b) => { const u = clamp((t - a) / (b - a)); return u * u * (3 - 2 * u); };
const times = (seconds, n) => range(n).map((i) => (seconds * i) / (n - 1));
const grid = (columns, rows) => range(rows).flatMap((j) => range(columns).flatMap((i) => { const a = j * (columns + 1) + i; return [a, a + columns + 1, a + columns + 2, a, a + columns + 2, a + 1]; }));

/**
 * A pool with wind waves, falling bodies, their splashes and rings, and a body that then floats.
 * events: [{ at: release second, x, z, height, radius, floats?: boolean, color }]
 */
export async function water(path, { events, wind = 0.5, seconds = 8, size = [3.2, 2.4], cells = [80, 60], seed = 3, level = [0, 0, 0] }) {
  const rand = random(seed);
  const falls = events.map((e) => {
    const hit = e.at + Math.sqrt((2 * e.height) / G);
    return { ...e, hit, speed: G * (hit - e.at), amplitude: clamp(e.radius * Math.sqrt(e.radius) * 2.6, 0.006, 0.07) };
  });
  const RIPPLE = 0.55, WAVE = 0.26; // ring speed (m/s) and length (m)
  /** Surface height anywhere, any time: wind swell plus every impact's cavity and expanding rings. */
  const surface = (x, z, t) => {
    const w = wind * (0.6 + 0.4 * gust(t));
    let y = w * (0.011 * Math.sin(6.1 * x + 1.4 * z - 5.2 * t) + 0.006 * Math.sin(11 * x - 4 * z - 8.1 * t + 2) + 0.003 * Math.sin(17 * z + 19 * x - 11 * t));
    for (const f of falls) {
      const age = t - f.hit;
      if (age <= 0) continue;
      const r = Math.hypot(x - f.x, z - f.z), front = RIPPLE * age;
      const ring = Math.sin((2 * Math.PI * (r - front)) / WAVE) * (1 - smooth(r, front - 0.04, front + 0.08)) * smooth(r, front - WAVE * 3.2, front - WAVE * 1.5);
      y += (f.amplitude * ring * Math.exp(-age * 0.45)) / Math.sqrt(1 + 4 * r);
      // The cavity the body opens, closing into a rebound.
      y -= f.amplitude * 2.2 * Math.exp(-((r / (f.radius * 2.2)) ** 2)) * Math.exp(-age * 4) * Math.cos(age * 11);
    }
    return y;
  };

  const [columns, rows] = cells;
  const at = range((columns + 1) * (rows + 1)).map((i) => [level[0] + size[0] * ((i % (columns + 1)) / columns - 0.5), level[2] + size[1] * (Math.floor(i / (columns + 1)) / rows - 0.5)]);
  const shot = times(seconds, 64);
  const parts = [{ positions: at.flatMap(([x, z]) => [x, level[1], z]), indices: grid(columns, rows), material: { color: [0.05, 0.22, 0.3, 0.9], roughness: 0.06, metallic: 0.25, alpha: 'BLEND' }, morph: { times: shot, shape: (i) => at.flatMap(([x, z]) => [x, level[1] + surface(x, z, shot[i]), z]) } }];

  const joints = [], tracks = [];
  const frames = times(seconds, Math.round(seconds * 30) + 1);
  /** One moving piece: `state(t)` gives { p, s } or null while it is not there. */
  const piece = (radius, color, state, roughness = 0.12) => {
    const joint = joints.length, home = [0, -1, 0];
    joints.push({ at: home });
    const ball = sphere(radius);
    parts.push({ positions: ball.positions.map((v, i) => v + home[i % 3]), indices: ball.indices, joint, material: { color, roughness, metallic: 0.1, ...(color[3] < 1 ? { alpha: 'BLEND' } : {}) } });
    const states = frames.map(state);
    tracks.push({ joint, path: 'translation', times: frames, values: states.flatMap((s) => (s ? [s.p[0], s.p[1] + level[1], s.p[2]] : home)) });
    tracks.push({ joint, path: 'scale', times: frames, values: states.flatMap((s) => s?.s ?? [0, 0, 0]), step: true });
  };
  const DROP = [0.5, 0.72, 0.85, 0.6];
  const budget = Math.floor((78 - falls.length) / falls.length);
  for (const f of falls) {
    // The body itself: falls, then either vanishes into the water or comes back up and floats downwind.
    piece(f.radius, f.color ?? DROP, (t) => {
      if (t < f.at) return null;
      if (t <= f.hit) {
        const stretch = f.floats ? 0 : clamp((G * (t - f.at)) / 14, 0, 0.5);
        return { p: [f.x, f.height - 0.5 * G * (t - f.at) ** 2, f.z], s: [1 - stretch * 0.4, 1 + stretch, 1 - stretch * 0.4] };
      }
      if (!f.floats) return null;
      const age = t - f.hit, x = f.x + wind * 0.05 * age * gust(t);
      return { p: [x, surface(x, f.z, t) + f.radius * 0.35 - (f.radius * 2.4) * Math.exp(-age * 2.4) * Math.sin(age * 7), f.z], s: [1, 1, 1] };
    }, f.floats ? 0.35 : 0.08);
    // Crown and rebound jet: ballistic, pushed by the same wind, gone when they fall back in.
    for (const k of range(budget)) {
      const jet = k === 0, angle = 2 * Math.PI * ((k + rand()) / budget);
      const up = jet ? f.speed * 0.42 : f.speed * (0.14 + 0.24 * rand()), out = jet ? 0 : f.speed * (0.05 + 0.13 * rand());
      const born = f.hit + (jet ? 0.14 : 0.01 * rand()), life = (2 * up) / G, r = f.radius * (jet ? 0.35 : 0.12 + 0.16 * rand());
      piece(clamp(r * 0.65, 0.004, 0.017), DROP, (t) => {
        const age = t - born;
        if (age <= 0 || age >= life) return null;
        const p = [f.x + Math.cos(angle) * (f.radius * 0.8 * +!jet + out * age) + 0.35 * wind * gust(t) * age * age, up * age - 0.5 * G * age * age, f.z + Math.sin(angle) * (f.radius * 0.8 * +!jet + out * age)];
        const fast = clamp(Math.abs(up - G * age) / 2.5, 0, 1.4);
        return { p, s: [1, 1 + fast, 1] };
      });
    }
  }
  return { ...(await record(path, { parts, joints, tracks })), impacts: falls.map((f) => ({ x: f.x, z: f.z, second: +f.hit.toFixed(3), speedMps: +f.speed.toFixed(2) })) };
}

/**
 * Wind in a real plant model: stems bend with height under the shared gusts, leaves flutter, and anything passing through
 * (`push(t)` -> { centre, radius } or null) shoves the leaves aside. The pot and soil stay still.
 */
export async function foliage(path, { gltf, moving, at = [0, 0, 0], height = 0.8, wind = 0.5, seconds = 6, push = () => null, loop = false, show = false }) {
  const document = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(gltf);
  const meshes = document.getRoot().listNodes().filter((n) => n.getMesh());
  const all = meshes.flatMap((n) => n.getMesh().listPrimitives().map((p) => ({ name: n.getName(), p })));
  const points = all.flatMap(({ p }) => { const a = p.getAttribute('POSITION'); return range(a.getCount()).map((i) => a.getElement(i, [])); });
  const low = Math.min(...points.map((p) => p[1])), high = Math.max(...points.map((p) => p[1])), scale = height / (high - low);
  const shot = times(seconds, 64);
  const parts = all.map(({ name, p }) => {
    const a = p.getAttribute('POSITION'), uv = p.getAttribute('TEXCOORD_0'), source = p.getMaterial(), texture = source.getBaseColorTexture();
    const base = range(a.getCount()).map((i) => { const v = a.getElement(i, []); return [at[0] + v[0] * scale, at[1] + (v[1] - low) * scale, at[2] + v[2] * scale]; });
    const part = {
      positions: base.flat(), uvs: range(a.getCount()).flatMap((i) => uv.getElement(i, [])), indices: [...p.getIndices().getArray()],
      material: { color: source.getBaseColorFactor(), roughness: 0.75, image: texture.getImage(), mime: texture.getMimeType(), ...(source.getAlphaMode() !== 'OPAQUE' ? { alpha: source.getAlphaMode() } : {}) },
    };
    if (!moving.test(name)) return part;
    const phase = base.map(([x, y, z]) => 9 * x + 13 * y + 11 * z);
    const bend = (i, t) => {
      const [x, y, z] = base[i], h = clamp((y - at[1]) / height - 0.3, 0, 1) / 0.7;
      const lean = wind * h * h * (0.1 * (gust(t - x * 0.4) - 0.7) + 0.012 * Math.sin(2 * Math.PI * 1.7 * t + phase[i] * 0.4));
      const flutter = wind * h * 0.012 * Math.sin(2 * Math.PI * 2.4 * t + phase[i]);
      const moved = [x + lean * height, y - Math.abs(lean) * height * 0.25 + flutter * 0.5, z + flutter];
      const body = push(t);
      if (body) {
        const next = push(t + 0.1) ?? body, travel = [next.centre[0] - body.centre[0], 0, next.centre[2] - body.centre[2]];
        const way = Math.hypot(travel[0], travel[2]) || 1, reach = Math.hypot(moved[0] - body.centre[0], moved[2] - body.centre[2]);
        // Falls off in height as well, so a body below the leaves does not move them.
        const near = clamp(1 - Math.abs(moved[1] - body.centre[1]) / (body.radius * 2.5));
        if (h > 0) for (const k of [0, 2]) moved[k] += (travel[k] / way) * body.radius * 0.6 * (1 - smooth(reach, 0, body.radius * 1.8)) * h * near;
      }
      return moved;
    };
    // A looping clip ends where it began.
    const shape = (n) => { const t = shot[n], back = loop ? smooth(t, seconds - 1.2, seconds) : 0; return range(base.length).flatMap((i) => { const now = bend(i, t); return back ? now.map((v, k) => v + (bend(i, t - seconds)[k] - v) * back) : now; }); };
    return { ...part, morph: { times: shot, shape } };
  });
  const joints = [], tracks = [];
  if (show) {
    const when = times(seconds, Math.round(seconds * 30) + 1), seen = when.map(push), first = seen.find(Boolean);
    const home = first.centre, ball = sphere(first.radius * 0.45, 20, 14);
    joints.push({ at: home });
    parts.push({ positions: ball.positions.map((v, i) => v + home[i % 3]), indices: ball.indices, joint: 0, material: { color: [0.1, 0.35, 0.6, 1], roughness: 0.4 } });
    tracks.push({ joint: 0, path: 'translation', times: when, values: seen.flatMap((s) => s?.centre ?? home) });
    tracks.push({ joint: 0, path: 'scale', times: when, values: seen.flatMap((s) => (s ? [1, 1, 1] : [0, 0, 0])), step: true });
  }
  return record(path, { parts, joints, tracks });
}

/** The Blender flag cache as a model, with the ball that was in the simulation. */
export async function flag(path, { cache, at = [0, 0, 0], loop = false, ball = true }) {
  const sim = JSON.parse(await readFile(cache, 'utf8')), n = sim.samples.length;
  const shot = times(sim.seconds, n), indices = grid(sim.columns, sim.rows);
  const sample = (i) => {
    const back = loop ? smooth(shot[i], sim.seconds - 1.2, sim.seconds) : 0;
    return sim.samples[i].flatMap((p, v) => p.map((c, k) => at[k] + c + (sim.samples[0][v][k] - c) * back));
  };
  const uvs = range((sim.rows + 1) * (sim.columns + 1)).flatMap((i) => [(i % (sim.columns + 1)) / sim.columns, Math.floor(i / (sim.columns + 1)) / sim.rows]);
  const parts = [], joints = [], tracks = [];
  // Two colour bands, so that the folds read.
  for (const [from, to, color] of [[0, sim.rows / 2, [0.72, 0.09, 0.07, 1]], [sim.rows / 2, sim.rows, [0.93, 0.78, 0.2, 1]]]) {
    const first = from * (sim.columns + 1), count = (to - from + 1) * (sim.columns + 1);
    const cut = (flat) => flat.slice(first * 3, (first + count) * 3);
    parts.push({ positions: cut(sample(0)), uvs: uvs.slice(first * 2, (first + count) * 2), indices: grid(sim.columns, to - from), material: { color, roughness: 0.85 }, morph: { times: shot, shape: (i) => cut(sample(i)) } });
  }
  if (indices.length && ball) {
    const home = sim.ball[0].map((c, k) => c + at[k]), round = sphere(sim.radius, 20, 14);
    joints.push({ at: home });
    parts.push({ positions: round.positions.map((v, i) => v + home[i % 3]), indices: round.indices, joint: 0, material: { color: [0.1, 0.35, 0.6, 1], roughness: 0.4 } });
    tracks.push({ joint: 0, path: 'translation', times: shot, values: sim.ball.flatMap((p) => p.map((c, k) => c + at[k])) });
  }
  return { ...(await record(path, { parts, joints, tracks })), ball: sim.ball };
}

/**
 * A Blender flame or smoke cache as camera-facing flipbook cards: an ignition run, then a loop of its settled part.
 * The cards face +z; `size` is the width and height of the simulated box in the scene.
 */
export async function flipbook(path, { frames, count, at, size = [1, 1.5], cells = 48, settled = 24, rate = 15, seconds = 6, atlas, first = 1, delay = 0 }) {
  const columns = 8, rows = Math.ceil(cells / columns);
  const pick = range(cells).map((i) => first + Math.round((i * (count - first)) / (cells - 1)));
  const select = pick.map((f) => `eq(n\\,${f - 1})`).join('+');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-start_number', '1', '-i', `${frames}/f%03d.png`, '-vf', `select='${select}',scale=256:384,tile=${columns}x${rows}`, '-frames:v', '1', '-fps_mode', 'vfr', atlas]);
  const image = new Uint8Array(await readFile(atlas));
  const steps = Math.round(seconds * rate), wait = Math.round(delay * rate);
  // Nothing before `delay`: smoke has no business appearing ahead of the flame that makes it.
  const show = range(steps).map((n) => { const i = n - wait; return i < cells ? Math.max(-1, i) : cells - settled + ((i - cells) % settled); });
  const joints = [], parts = [], tracks = [];
  const [w, h] = size;
  for (const cell of range(cells)) {
    joints.push({ at });
    const u = (cell % columns) / columns, v = Math.floor(cell / columns) / rows, du = 1 / columns, dv = 1 / rows;
    parts.push({
      positions: [at[0] - w / 2, at[1], at[2], at[0] + w / 2, at[1], at[2], at[0] + w / 2, at[1] + h, at[2], at[0] - w / 2, at[1] + h, at[2]],
      uvs: [u, v + dv, u + du, v + dv, u + du, v, u, v], indices: [0, 1, 2, 0, 2, 3], joint: cell,
      material: { color: [1, 1, 1, 1], image, alpha: 'BLEND', unlit: true },
    });
    tracks.push({ joint: cell, path: 'scale', times: show.map((_, i) => i / rate), values: show.flatMap((c) => (c === cell ? [1, 1, 1] : [0, 0, 0])), step: true });
  }
  return record(path, { parts, joints, tracks });
}
