// Authoring-time draw-call reduction: bake node transforms and join every primitive that shares a material.
// Only for parts that move as one piece; anything that must move alone is split into its own part first.
import { dedup, flatten, join, prune } from '@gltf-transform/functions';

/** A mesh placed many times becomes one copy per placement, so those copies can be joined too. */
function unshare(document) {
  const seen = new Set();
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    if (!seen.has(mesh)) { seen.add(mesh); continue; }
    const copy = document.createMesh(mesh.getName());
    for (const primitive of mesh.listPrimitives()) copy.addPrimitive(primitive.clone());
    node.setMesh(copy);
  }
}

export const countPrimitives = (document) => document.getRoot().listNodes()
  .reduce((sum, node) => sum + (node.getMesh()?.listPrimitives().length ?? 0), 0);

export async function mergeByMaterial(document) {
  await document.transform(dedup({ propertyTypes: ['Material', 'Texture', 'Accessor'] }));
  unshare(document);
  await document.transform(flatten(), join(), prune());
}
