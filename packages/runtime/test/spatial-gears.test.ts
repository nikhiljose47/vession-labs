import { expect, it } from 'vitest';
import { gearOutline } from '@vession/runtime/spatial';

type Point = [number, number];
const place = (outline: Point[], dx: number, angle: number): Point[] => outline.map(([x, y]) => [dx + x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)]);
const orientation = (a: Point, b: Point, c: Point): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const crosses = (a: Point, b: Point, c: Point, d: Point): boolean => orientation(a, b, c) * orientation(a, b, d) < 0 && orientation(c, d, a) * orientation(c, d, b) < 0;
const edges = (poly: Point[]): [Point, Point][] => poly.map((point, i) => [point, poly[(i + 1) % poly.length]!]);

it('the sampled 12-tooth and 24-tooth gear outlines need the half-tooth phase', () => {
  const driver = gearOutline(12, 0.05), driven = gearOutline(24, 0.05);
  const collision = (phase: number): boolean => {
    for (let degrees = 0; degrees <= 60; degrees += 0.5) {
      const angle = degrees * Math.PI / 180;
      const left = edges(place(driver, 0, angle));
      const right = edges(place(driven, 0.9, phase - angle / 2));
      if (left.some(([a, b]) => right.some(([c, d]) => crosses(a, b, c, d)))) return true;
    }
    return false;
  };
  expect(collision(0)).toBe(true);
  expect(collision(Math.PI / 24)).toBe(false);
});
