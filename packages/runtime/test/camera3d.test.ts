import { describe, expect, it } from 'vitest';
import { primitive3d, projected3dAnchors } from '../src/render/primitive3d.js';
import { solidTopology, viewFaces } from '../src/render/solids.js';
import {
  decodeAnchors, serializeAnchors, isPlainTurn, viewFromOrientation, type V3,
} from '../src/render/camera3d.js';
import type { ElementSpec } from '../src/render/elements.js';

/**
 * ADR 0039: one camera, orbit that survives a seek and a resize, section and exploded views,
 * projected anchors and near-plane clipping. jsdom cannot hit-test, so nothing here is evidence
 * about pointers; these are the geometry and the published anchor contract.
 */

const BOX = [0, 0, 300, 300];
const CUBE_EDGE = 100;
const EXTENT = Math.hypot(50, 50, 50);
const scaleFor = (w: number, h: number): number => Math.min(w, h) * 0.35 / EXTENT;

const anchorsOf = (spec: ElementSpec) => decodeAnchors(String(spec.attrs['data-anchors3d'] ?? ''));
const anchor = (spec: ElementSpec, id: string) => anchorsOf(spec).find((a) => a.id === id);
const polygons = (spec: ElementSpec) => (spec.children ?? []).filter((c) => c.tag === 'polygon');
const coords = (spec: ElementSpec): number[] =>
  polygons(spec).flatMap((poly) => String(poly.attrs['points']).split(/[ ,]/).map(Number));

/** The projection the renderer publishes, written out independently of it. */
function expectedProjection(v: V3, yawTenths: number, pitchTenths: number, centre: [number, number], scale: number): [number, number] {
  const yaw = yawTenths * Math.PI / 1800, pitch = pitchTenths * Math.PI / 1800;
  const horizontal = v[0] * Math.cos(yaw) + v[2] * Math.sin(yaw);
  const depth = -v[0] * Math.sin(yaw) + v[2] * Math.cos(yaw);
  const up = v[1] * Math.cos(pitch) - depth * Math.sin(pitch);
  return [centre[0] + horizontal * scale, centre[1] - up * scale];
}

describe('the view vector', () => {
  it('reads a plain turn out of the two-entry orientation every lesson can write', () => {
    const view = viewFromOrientation([350, 250]);
    expect(view).toEqual({ yaw: 350, pitch: 250, sectionAxis: 0, sectionKeepFar: false, sectionPermille: 0, explodePermille: 0 });
    expect(isPlainTurn(view)).toBe(true);
  });

  it('reads an optional section and explode, and which side of the cut is kept', () => {
    expect(viewFromOrientation([0, 0, 2, -200, 300])).toMatchObject({ sectionAxis: 2, sectionKeepFar: false, sectionPermille: -200, explodePermille: 300 });
    expect(viewFromOrientation([0, 0, 5, 400, 0])).toMatchObject({ sectionAxis: 2, sectionKeepFar: true, sectionPermille: 400 });
  });

  it('clamps nonsense and treats a missing or unusable entry as zero', () => {
    expect(viewFromOrientation([0, 0, 99, 9000, -40])).toMatchObject({ sectionAxis: 3, sectionPermille: 1000, explodePermille: 0 });
    expect(viewFromOrientation([Number.NaN, 0])).toMatchObject({ yaw: 0 });
    expect(viewFromOrientation(undefined)).toMatchObject({ yaw: 0, sectionAxis: 0 });
  });

  it('a longer view vector of zeros draws exactly the picture the two-entry one draws', () => {
    const plain = primitive3d([...BOX, 1, [CUBE_EDGE]], [350, 250]);
    const padded = primitive3d([...BOX, 1, [CUBE_EDGE]], [350, 250, 0, 0, 0]);
    expect(JSON.stringify(padded)).toBe(JSON.stringify(plain));
  });
});

describe('orbit and projected anchors', () => {
  it('puts every named corner and face of a cube where the published projection says', () => {
    const scale = scaleFor(300, 300);
    for (const [yaw, pitch] of [[0, 0], [350, 250], [900, -450], [2700, 1800]]) {
      const spec = primitive3d([...BOX, 1, [CUBE_EDGE]], [yaw!, pitch!]);
      const corner = anchor(spec, 'x+y+z+')!;
      const [ex, ey] = expectedProjection([50, 50, 50], yaw!, pitch!, [150, 150], scale);
      // Two decimals: that is the precision the published attribute carries.
      expect(corner.x).toBeCloseTo(ex, 2);
      expect(corner.y).toBeCloseTo(ey, 2);
      const face = anchor(spec, 'face:z+')!;
      const [fx, fy] = expectedProjection([0, 0, 50], yaw!, pitch!, [150, 150], scale);
      expect(face.x).toBeCloseTo(fx, 2);
      expect(face.y).toBeCloseTo(fy, 2);
      // Eight corners, six faces: every part of the cube is reachable by name.
      expect(anchorsOf(spec)).toHaveLength(14);
    }
  });

  it('tells a cue when the part it is attached to has gone round the back', () => {
    const front = primitive3d([...BOX, 1, [CUBE_EDGE]], [0, 0]);
    const behind = primitive3d([...BOX, 1, [CUBE_EDGE]], [1800, 0]);
    expect(anchor(front, 'face:z+')!.visible).toBe(true);
    expect(anchor(front, 'face:z-')!.visible).toBe(false);
    expect(anchor(behind, 'face:z+')!.visible).toBe(false);
    expect(anchor(behind, 'face:z-')!.visible).toBe(true);
    // A corner belongs to three faces, so it is visible while any one of them faces the viewer.
    expect(anchor(front, 'x+y+z+')!.visible).toBe(true);
    expect(anchor(behind, 'x+y+z+')!.visible).toBe(false);
  });

  it('keeps a molecule orbiting on the same camera, with an anchor on every atom', () => {
    const molecule = [...BOX, 5, [[[0, 0, 0, 20], [60, 0, 0, 12], [-60, 0, 0, 12]], [[0, 1], [0, 2]]]];
    const turned = primitive3d(molecule, [900, 0]);
    const extent = 72; // the widest atom centre plus its radius
    const scale = scaleFor(300, 300) * EXTENT / extent;
    const [ex, ey] = expectedProjection([60, 0, 0], 900, 0, [150, 150], scale);
    expect(anchor(turned, 'atom1')!.x).toBeCloseTo(ex, 2);
    expect(anchor(turned, 'atom1')!.y).toBeCloseTo(ey, 2);
    expect([...anchorsOf(turned).map((a) => a.id)].sort()).toEqual(['atom0', 'atom1', 'atom2', 'centre']);
  });

  it('answers with the same anchors whether asked through the element or the geometry', () => {
    const geom = [...BOX, 1, [CUBE_EDGE]];
    const fromElement = anchorsOf(primitive3d(geom, [350, 250]));
    const fromApi = projected3dAnchors(geom, [350, 250]);
    expect(fromApi).toHaveLength(fromElement.length);
    for (const published of fromElement) {
      const direct = fromApi.find((a) => a.id === published.id)!;
      expect(direct.x).toBeCloseTo(published.x, 1);
      expect(direct.visible).toBe(published.visible);
    }
  });
});

describe('the view survives a seek and a resize', () => {
  it('draws the same picture from the same view vector, every time', () => {
    const a = primitive3d([...BOX, 1, [CUBE_EDGE]], [412, -233, 1, 150, 250]);
    const b = primitive3d([...BOX, 1, [CUBE_EDGE]], [412, -233, 1, 150, 250]);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it('is similar under a resize: the same pose, scaled about the new centre', () => {
    const small = primitive3d([0, 0, 300, 300, 1, [CUBE_EDGE]], [350, 250]);
    const large = primitive3d([100, 50, 600, 600, 1, [CUBE_EDGE]], [350, 250]);
    const smalls = anchorsOf(small), larges = anchorsOf(large);
    expect(larges).toHaveLength(smalls.length);
    for (const s of smalls) {
      const l = larges.find((a) => a.id === s.id)!;
      expect(l.x - 400).toBeCloseTo((s.x - 150) * 2, 1);
      expect(l.y - 350).toBeCloseTo((s.y - 150) * 2, 1);
      expect(l.visible).toBe(s.visible);
    }
  });
});

describe('section', () => {
  const topo = solidTopology(1, [CUBE_EDGE])!;

  it('cuts a cube in half and returns the exact square cross-section', () => {
    const faces = viewFaces(topo, viewFromOrientation([0, 0, 1, 0, 0]), EXTENT);
    const cut = faces.find((f) => f.id === 'cut')!;
    expect(cut.loop).toHaveLength(4);
    for (const v of cut.loop) expect(v[0]).toBeCloseTo(0, 9);
    const ys = cut.loop.map((v) => v[1]), zs = cut.loop.map((v) => v[2]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(CUBE_EDGE, 9);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(CUBE_EDGE, 9);
  });

  it('keeps only the chosen side, and the other side with the flipped flag', () => {
    const near = viewFaces(topo, viewFromOrientation([0, 0, 1, 0, 0]), EXTENT);
    for (const face of near) for (const v of face.loop) expect(v[0]).toBeLessThanOrEqual(1e-9);
    const far = viewFaces(topo, viewFromOrientation([0, 0, 4, 0, 0]), EXTENT);
    for (const face of far) for (const v of face.loop) expect(v[0]).toBeGreaterThanOrEqual(-1e-9);
    // The x- face survives the near cut whole; the x+ face is removed entirely.
    expect(near.map((f) => f.id)).toContain('x-');
    expect(near.map((f) => f.id)).not.toContain('x+');
  });

  it('cuts off centre where the plane is asked for, in permille of the half-extent', () => {
    const offset = 0.2 * EXTENT;
    const faces = viewFaces(topo, viewFromOrientation([0, 0, 1, 200, 0]), EXTENT);
    const cut = faces.find((f) => f.id === 'cut')!;
    for (const v of cut.loop) expect(v[0]).toBeCloseTo(offset, 9);
  });

  it('draws the cut surface with its own id and hatching, and says so to a screen reader', () => {
    const spec = primitive3d([...BOX, 1, [CUBE_EDGE]], [350, 250, 1, 0, 0]);
    const faces = (spec.children ?? []).filter((c) => c.attrs['data-solid-face'] === 'cut');
    expect(faces).toHaveLength(1);
    expect((spec.children ?? []).some((c) => c.attrs['data-solid-face'] === 'cut-hatch')).toBe(true);
    expect(spec.attrs['aria-label']).toMatch(/Cut by a plane across the x axis/);
    expect(spec.attrs['aria-label']).toMatch(/no dashed hidden edges/);
  });

  it('drops the anchors of a part the cut removed', () => {
    const whole = anchorsOf(primitive3d([...BOX, 1, [CUBE_EDGE]], [350, 250]));
    const halved = anchorsOf(primitive3d([...BOX, 1, [CUBE_EDGE]], [350, 250, 1, 0, 0]));
    expect(whole.map((a) => a.id)).toContain('face:x+');
    expect(halved.map((a) => a.id)).not.toContain('face:x+');
    expect(halved.map((a) => a.id)).toContain('face:cut');
  });

  it('leaves a solid whole when no section is asked for', () => {
    expect(viewFaces(topo, viewFromOrientation([350, 250]), EXTENT)).toHaveLength(6);
  });
});

describe('exploded view', () => {
  it('moves every face out along its own normal by the amount asked for, keeping its shape', () => {
    const topo = solidTopology(1, [CUBE_EDGE])!;
    const open = 0.4 * EXTENT;
    const faces = viewFaces(topo, viewFromOrientation([0, 0, 0, 0, 400]), EXTENT);
    expect(faces).toHaveLength(6);
    for (const face of faces) {
      const centroid = face.loop.reduce((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]] as V3, [0, 0, 0] as V3)
        .map((c) => c / face.loop.length) as V3;
      // A cube's face centre sits at half the edge along its normal; it is now `open` further.
      const along = centroid[0] * face.normal[0] + centroid[1] * face.normal[1] + centroid[2] * face.normal[2];
      expect(along).toBeCloseTo(CUBE_EDGE / 2 + open, 9);
      const edge = Math.hypot(face.loop[0]![0] - face.loop[1]![0], face.loop[0]![1] - face.loop[1]![1], face.loop[0]![2] - face.loop[1]![2]);
      expect(edge).toBeCloseTo(CUBE_EDGE, 9);
    }
  });

  it('draws all six faces of an exploded cube, where a closed one draws at most three', () => {
    const closed = primitive3d([...BOX, 1, [CUBE_EDGE]], [350, 250]);
    const open = primitive3d([...BOX, 1, [CUBE_EDGE]], [350, 250, 0, 0, 400]);
    expect(polygons(closed)).toHaveLength(3);
    expect(polygons(open)).toHaveLength(6);
    expect(open.attrs['aria-label']).toMatch(/Shown exploded/);
  });

  it('opens a molecule radially, every atom moving out from the centre', () => {
    const molecule = [...BOX, 5, [[[0, 0, 0, 20], [60, 0, 0, 12]], [[0, 1]]]];
    const closed = anchor(primitive3d(molecule, [0, 0]), 'atom1')!;
    const open = anchor(primitive3d(molecule, [0, 0, 0, 0, 500]), 'atom1')!;
    const extent = 72, scale = scaleFor(300, 300) * EXTENT / extent;
    expect(open.x - 150).toBeCloseTo((closed.x - 150) + 0.5 * extent * scale, 4);
    expect(open.y).toBeCloseTo(closed.y, 2);
  });
});

describe('near-plane clipping', () => {
  const camera = (halfExtents: number) => [...BOX, 1, [CUBE_EDGE], halfExtents << 3];

  it('leaves a gentle camera untouched: nothing reaches the near plane', () => {
    const spec = primitive3d(camera(8), [350, 250]);
    expect(spec.attrs['aria-label']).toMatch(/Drawn in perspective\./);
    expect(spec.attrs['aria-label']).not.toMatch(/near plane/);
  });

  it('cuts a solid that reaches through the near plane instead of abandoning the pose', () => {
    const spec = primitive3d(camera(1), [350, 250]);
    expect(spec.attrs['aria-label']).toMatch(/Drawn in perspective\./);
    expect(spec.attrs['aria-label']).toMatch(/cut away by the near plane/);
    // ADR 0034 fell back to the parallel image here; ADR 0039 clips, so the two now differ.
    expect(JSON.stringify(spec)).not.toBe(JSON.stringify(primitive3d([...BOX, 1, [CUBE_EDGE]], [350, 250])));
  });

  it('never flings a point to infinity: magnification is capped at two by the near plane', () => {
    for (const halfExtents of [1, 2, 3, 8, 63]) {
      const values = coords(primitive3d(camera(halfExtents), [350, 250]));
      expect(values.length).toBeGreaterThan(0);
      for (const v of values) {
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v - 150)).toBeLessThanOrEqual(2 * EXTENT * scaleFor(300, 300) + 1e-6);
      }
    }
  });

  it('does not clip under parallel projection, which is what every lesson today uses', () => {
    const values = coords(primitive3d([...BOX, 1, [CUBE_EDGE]], [350, 250]));
    for (const v of values) expect(Math.abs(v - 150)).toBeLessThanOrEqual(EXTENT * scaleFor(300, 300) + 1e-6);
  });
});

describe('the published anchor attribute', () => {
  it('round-trips, nearest first, and is bounded', () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ id: `atom${i}`, x: i, y: -i, depth: i, visible: i % 2 === 0 }));
    const decoded = decodeAnchors(serializeAnchors(many));
    expect(decoded).toHaveLength(64);
    expect(decoded[0]).toEqual({ id: 'atom99', x: 99, y: -99, visible: false });
    expect(decodeAnchors('')).toEqual([]);
  });

  it('caps what a large molecule publishes without dropping the near atoms', () => {
    const atoms = Array.from({ length: 200 }, (_, i) => [i, 0, i, 1]);
    const spec = primitive3d([...BOX, 5, [atoms, []]], [0, 0]);
    expect(anchorsOf(spec)).toHaveLength(64);
  });
});
