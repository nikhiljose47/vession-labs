/** Approved static mesh format. All coordinates are local and all triangles use vertex indices. */
export function parseModel(bytes: Uint8Array): number[][][] {
  if (bytes.byteLength > 5_000_000) throw new Error('Model exceeds 5 MB');
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!value || typeof value !== 'object') throw new Error('Invalid model');
  const model = value as Record<string, unknown>;
  if (Object.keys(model).some(key => !['format', 'vertices', 'triangles'].includes(key)) ||
    model.format !== 'vession-mesh-1' || !Array.isArray(model.vertices) || !Array.isArray(model.triangles) ||
    model.vertices.length === 0 || model.vertices.length > 10000 || model.triangles.length > 10000) throw new Error('Unsupported or oversized model');
  const vertices: number[][] = model.vertices.map((point: unknown) => {
    if (!Array.isArray(point) || point.length !== 3 || !point.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 32768)) throw new Error('Invalid model vertex');
    return point as number[];
  });
  const edges: number[][][] = [];
  const seen = new Set<string>();
  for (const triangle of model.triangles) {
    if (!Array.isArray(triangle) || triangle.length !== 3 ||
      !triangle.every(index => Number.isInteger(index) && index >= 0 && index < vertices.length)) throw new Error('Invalid model triangle');
    for (let i = 0; i < 3; i++) {
      const a = Number(triangle[i]), b = Number(triangle[(i + 1) % 3]);
      if (a === b) throw new Error('Degenerate model edge');
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      if (!seen.has(key)) { seen.add(key); edges.push([vertices[a]!, vertices[b]!]); }
    }
  }
  return edges;
}
