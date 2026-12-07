// AD11 reusable environment templates (authoring only). A template is data: placements with stable ids and roles, bounds,
// walkable areas, lighting and camera framing. `instantiate` turns one plus the asset manifest into ordinary
// schemaVersion 1 events (MODEL version 2, SPATIAL_ENVIRONMENT, SPATIAL_CAMERA): no new format, clock or renderer.
// Units are metres, y up. Collision proxies are the placed assets' bounding boxes; nothing here simulates contact.
const UM = 1_000_000;
const um = (v) => Math.round(v * UM);

/** [id, asset, role, x, z, yawDegrees = 0, y = 0] */
export const TEMPLATES = {
  room: {
    title: 'Furnished room', bounds: { min: [-3, 0, -2.5], max: [3, 2.8, 2.5] },
    lighting: { environment: 'INDOOR', sky: 'sky-lebombo', exposure: 950, rotation: 0 },
    camera: { eye: [2.9, 2.3, 4.4], lookAt: [-0.4, 0.85, -0.7], lens: 420 },
    walkable: [{ min: [-2.8, -0.6], max: [2.8, 2.3] }],
    placements: [
      ['room-shell', 'room-shell', 'shell', 0, 0],
      ['sofa', 'sofa', 'seat', -0.9, -1.9], ['table', 'table', 'work-surface', 1.3, -0.5],
      ['chair-a', 'chair', 'seat', 1.3, -1.15], ['chair-b', 'chair', 'seat', 1.3, 0.2, 180],
      ['shelf', 'bookshelf', 'storage', -2.8, -0.7, 90], ['lamp', 'floor-lamp', 'light', -2.45, -1.95],
    ],
    labels: [['table', 'Work surface: place the object being taught here'], ['shelf', 'Storage']],
  },
  workshop: {
    title: 'Workshop and laboratory', bounds: { min: [-4, 0, -3], max: [4, 3.4, 3] },
    lighting: { environment: 'INDOOR', sky: 'sky-autoshop_01', exposure: 900, rotation: 0 },
    camera: { eye: [3.6, 2.7, 5.2], lookAt: [-0.3, 0.9, -1], lens: 430 },
    walkable: [{ min: [-3.4, -0.8], max: [3.6, 2.8] }],
    placements: [
      ['workshop-shell', 'workshop-shell', 'shell', 0, 0],
      ['bench-main', 'workbench', 'work-surface', 1.7, -2.35], ['lathe', 'lathe', 'machine', -1.3, -1.7],
      ['rack', 'rack', 'storage', -3.6, -0.4, 90], ['barrel-a', 'barrel', 'prop', -3.45, 1.35], ['barrel-b', 'barrel', 'prop', -2.8, 1.65],
      ['crate-a', 'crate', 'prop', 3.35, -0.9, 12], ['crate-b', 'crate', 'prop', 3.4, -0.2, -8], ['stool', 'chair', 'seat', 1.4, -1.5, 195],
    ],
    labels: [['lathe', 'Machine under study'], ['bench-main', 'Work bench']],
  },
  street: {
    title: 'Street', bounds: { min: [-12, 0, -20], max: [12, 9, 20] },
    lighting: { environment: 'DAYLIGHT', sky: 'sky-urban_street_01', exposure: 950, rotation: 900 },
    camera: { eye: [8.5, 4.6, 12.5], lookAt: [-0.6, 0.9, -1.5], lens: 450 },
    walkable: [{ min: [3.6, -19], max: [5.9, 19] }, { min: [-5.9, -19], max: [-3.6, 19] }],
    lane: { x: -1.7, zFrom: -13, zTo: 7 },
    placements: [
      ['street-ground', 'street-ground', 'shell', 0, 0],
      ['house-a', 'building-brick', 'building', -9.2, -9], ['house-b', 'building-cream', 'building', -9.2, -2], ['house-c', 'building-brick', 'building', -9.2, 5],
      ['house-d', 'building-cream', 'building', 10, -10, 180], ['tree-a', 'tree', 'planting', 7.3, -4.5], ['tree-b', 'tree', 'planting', 7.3, 2.5], ['tree-c', 'tree', 'planting', -6.7, 9.5],
      ['lamp-a', 'street-lamp', 'light', -4.2, -6], ['lamp-b', 'street-lamp', 'light', 4.2, 1, 180], ['bench-a', 'bench', 'seat', 5.4, -1.5, -90],
      ['crate-a', 'crate', 'prop', -5.4, 1.8, 20], ['barrel-a', 'barrel', 'prop', -5.3, 2.6],
    ],
    labels: [],
  },
};
/** The street's one moving vehicle: body centre and wheel hubs in the car's own frame. */
export const CAR = { radius: 0.34, hubs: [[-0.86, 1.32], [0.86, 1.32], [-0.86, -1.32], [0.86, -1.32]] };

/**
 * Events and lesson assets for one template. `manifest.assets` carries bounds, hashes and review state. With
 * `publicOnly` every asset must be approved by a person; unknown licences are refused in every mode.
 * `offset` is the number of lesson assets that already precede these (MODEL refers to assets by position).
 */
export function instantiate(name, manifest, { assets = [], publicOnly = false } = {}) {
  const template = TEMPLATES[name];
  if (!template) throw new RangeError(`unknown environment template ${name}`);
  const position = (id) => {
    const entry = manifest.assets.find((a) => a.id === id);
    if (!entry) throw new Error(`asset ${id} is not in the manifest`);
    if (entry.state === 'quarantined') throw new Error(`asset ${id} is quarantined: ${entry.quarantine}`);
    if (publicOnly && entry.state !== 'approved') throw new Error(`asset ${id} is ${entry.state}; only approved assets are delivered`);
    let at = assets.findIndex((a) => a.id === id);
    if (at < 0) {
      assets.push({ id, kind: entry.kind === 'sky' ? 1 : 3, sha256: entry.sha256, sizeBytes: entry.bytes, mime: entry.mime, width: entry.width ?? 0, height: entry.height ?? 0, durationTicks: 0, alt: entry.kind === 'sky' ? `Surroundings of the ${template.title.toLowerCase()}` : null });
      at = assets.length - 1;
    }
    return { index: at + 1, entry };
  };
  const events = [], colliders = [];
  const object = (id, generator, params, parent, at, yaw = 0, version = 1) => events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...at.map(um), 0, Math.round(yaw * 10), 0, 1000, 1000, 1000] });
  const model = (id, asset, parent, base, yaw = 0) => {
    const { index, entry } = position(asset);
    const a = (yaw * Math.PI) / 180, c = entry.centre;
    // A MODEL is centred on its bounding box, so put that centre where the authored origin would place it.
    const at = [base[0] + c[0] * Math.cos(a) + c[2] * Math.sin(a), base[1] + c[1], base[2] - c[0] * Math.sin(a) + c[2] * Math.cos(a)];
    object(id, 'MODEL', [index, um(entry.fit), entry.triangles], parent, at, yaw, 2);
    return { entry, at, a };
  };
  const { lighting, camera } = template;
  position(lighting.sky);
  events.push({ tick: 0, op: 'SPATIAL_ENVIRONMENT', environment: lighting.environment, sky: lighting.sky, settings: [lighting.exposure, lighting.rotation] });
  events.push({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: camera.eye.map(um), lookAt: camera.lookAt.map(um), lens: camera.lens });
  for (const [id, asset, role, x, z, yaw = 0, y = 0] of template.placements) {
    const { entry, at, a } = model(id, asset, null, [x, y, z], yaw);
    if (role !== 'shell') {
      const [w, h, d] = entry.size, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
      colliders.push({ id, role, centre: at.map((v) => +v.toFixed(3)), size: [+(w * cos + d * sin).toFixed(3), h, +(w * sin + d * cos).toFixed(3)] });
    }
  }
  const ids = { car: null, spins: [] };
  if (template.lane) {
    ids.car = 'car';
    object('car', 'GROUP', [], null, [template.lane.x, 0, template.lane.zFrom]);
    model('car-body', 'car-body', 'car', [0, 0, 0]);
    CAR.hubs.forEach(([x, z], i) => {
      object(`hub-${i + 1}`, 'GROUP', [], 'car', [x, CAR.radius, z]);
      model(`wheel-${i + 1}`, 'wheel', `hub-${i + 1}`, [0, 0, 0]);
      ids.spins.push(`hub-${i + 1}`);
    });
  }
  const used = new Set(events.filter((e) => e.op === 'SPATIAL_OBJECT' && e.generator === 'MODEL').map((e) => assets[e.params[0] - 1].id)).add(lighting.sky);
  const triangles = events.filter((e) => e.generator === 'MODEL').reduce((n, e) => n + e.params[2], 0);
  const bytes = [...used].reduce((n, id) => n + manifest.assets.find((a) => a.id === id).bytes, 0);
  return {
    events, assets, ids, labels: template.labels,
    region: { template: name, bounds: template.bounds, walkable: template.walkable, colliders, lighting, camera },
    cost: { triangles, bytes, assets: used.size },
  };
}
