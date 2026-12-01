import { ParticleKind } from '@vession/protocol';
import { colorToCss } from '../layout/style-css.js';
import { isStreakKind, PARTICLE_NODE_ID_BASE, type ParticleGroup } from '../particles.js';
import type { ElementSpec } from './elements.js';
import type { DiagramNode } from './plan.js';

/** Trim float noise while keeping sub-unit precision, as `elements.ts` does. */
const round = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * One emitter's particles as a single SVG group (ADR 0038).
 *
 * The group is decoration: it is never focusable, never hit-tested and carries no authored
 * text, so it cannot become a second interaction surface. A speck is a circle; a rain drop and
 * a speed line are short strokes along their own direction of travel.
 */
export function particleGroupElement(group: ParticleGroup): ElementSpec {
  const css = colorToCss(group.color);
  const streak = isStreakKind(group.kind);
  const hollow = group.kind === ParticleKind.BUBBLES;
  const children: ElementSpec[] = group.particles.map((p): ElementSpec => {
    if (streak) {
      const radians = (p.angleTenths / 1800) * Math.PI;
      const dx = Math.cos(radians) * p.size;
      const dy = Math.sin(radians) * p.size;
      return {
        tag: 'line',
        attrs: {
          x1: round(p.x - dx), y1: round(p.y - dy), x2: round(p.x + dx), y2: round(p.y + dy),
          stroke: css, 'stroke-width': round(Math.max(0.5, p.size / 4)), 'stroke-linecap': 'round',
          opacity: round(p.opacity),
        },
      };
    }
    return {
      tag: 'circle',
      attrs: {
        cx: round(p.x), cy: round(p.y), r: round(Math.max(0, p.size)),
        ...(hollow
          ? { fill: 'none', stroke: css, 'stroke-width': round(Math.max(0.5, p.size / 5)) }
          : { fill: css }),
        opacity: round(p.opacity),
      },
    };
  });
  return { tag: 'g', attrs: { 'pointer-events': 'none', 'aria-hidden': 'true' }, children };
}

/** A particle group as a draw node, with an id that no object in a scene can take. */
export function particleNode(group: ParticleGroup): DiagramNode {
  return {
    id: PARTICLE_NODE_ID_BASE + group.emitterId,
    type: 0,
    visible: true,
    element: particleGroupElement(group),
    children: [],
  };
}
