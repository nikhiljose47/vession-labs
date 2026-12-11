"""CF02.5 F025I: a real smoke or fire simulation (Mantaflow) under the shared wind, rendered once into flipbook frames.
    blender -b --factory-startup -P lessons/catalog/cf025-fire-blender.py -- <out> <FIRE|SMOKE> <windX> <frames> <resolution>
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

out, style, wind, frames, res = sys.argv[sys.argv.index('--') + 1:]
out, wind, frames, res = os.path.abspath(out), float(wind), int(frames), int(res)
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

bpy.ops.mesh.primitive_uv_sphere_add(radius=0.28, location=(0, 0, 0.3))
source = bpy.context.object
source.scale = (1, 1, 0.5)
bpy.ops.object.quick_smoke(style=style)
domain = bpy.context.object
# A fixed box, 2 m wide and 3 m tall, standing on the ground; the flipbook frame is exactly this box seen from the front.
domain.location = (0, 0, 1.5)
domain.scale = (1, 1, 1)
mesh = domain.data
for v in mesh.vertices:
    v.co = Vector((1 if v.co.x > 0 else -1, 0.6 if v.co.y > 0 else -0.6, 1.5 if v.co.z > 0 else -1.5))
settings = next(m for m in domain.modifiers if m.type == 'FLUID').domain_settings
settings.resolution_max = res
settings.cache_directory = os.path.join(out, 'cache')
settings.cache_type = 'ALL'
settings.cache_frame_start, settings.cache_frame_end = 1, frames
settings.use_noise = False
settings.beta = 4.0
settings.alpha = 1.5
settings.time_scale = 1.3
settings.burning_rate = 0.35
settings.flame_smoke = 2.0
settings.vorticity = 0.12
if style == 'SMOKE':
    settings.use_dissolve_smoke = True
    settings.dissolve_speed = 70
    settings.time_scale = 2.6
flow = next(m for m in source.modifiers if m.type == 'FLUID').flow_settings
flow.flow_behavior = 'INFLOW'
if style == 'FIRE':
    flow.fuel_amount = 2.5
    flow.surface_distance = 1.5
bpy.ops.object.effector_add(type='WIND', location=(-1.5, 0, 1.2), rotation=(0, math.radians(90), 0))
field = bpy.context.object.field
# Gusts follow the same profile every other effect uses (cf025-wind.mjs).
for f in range(1, frames + 1):
    t = f / 30
    field.strength = wind * 7 * (1 + 0.45 * math.sin(2 * math.pi * 0.35 * t) + 0.2 * math.sin(2 * math.pi * 0.93 * t + 1.7))
    field.keyframe_insert('strength', frame=f)

scene.frame_start, scene.frame_end = 1, frames
bpy.context.view_layer.objects.active = domain
bpy.ops.fluid.bake_all()

WIDTH, HEIGHT = 256, 384
COLOUR = os.environ.get('SMOKE_RGB', '0.62,0.63,0.66')


def volume(name, shape):
    grid = getattr(next(m for m in domain.evaluated_get(bpy.context.evaluated_depsgraph_get()).modifiers if m.type == 'FLUID').domain_settings, name)
    return np.array(grid[:], dtype=np.float32).reshape(shape) if len(grid) else np.zeros(shape, np.float32)


def resize(image):
    """Bilinear, rows then columns."""
    h, w = image.shape[:2]
    ys, xs = np.linspace(0, h - 1, HEIGHT), np.linspace(0, w - 1, WIDTH)
    y0, x0 = ys.astype(int), xs.astype(int)
    y1, x1 = np.minimum(y0 + 1, h - 1), np.minimum(x0 + 1, w - 1)
    fy, fx = (ys - y0)[:, None, None], (xs - x0)[None, :, None]
    return (image[y0][:, x0] * (1 - fy) * (1 - fx) + image[y0][:, x1] * (1 - fy) * fx
            + image[y1][:, x0] * fy * (1 - fx) + image[y1][:, x1] * fy * fx)


def picture():
    """The simulated grids seen from the front: smoke lit from above, flame adding its own light."""
    res = list(next(m for m in domain.evaluated_get(bpy.context.evaluated_depsgraph_get()).modifiers if m.type == 'FLUID').domain_settings.domain_resolution)
    shape = (res[2], res[1], res[0])  # z (up), y (depth, towards -y is the eye), x
    cell = 3.0 / res[2]
    density, flame = volume('density_grid', shape), volume('flame_grid', shape)
    thick = 22.0 if style == 'SMOKE' else 2.0
    above = np.cumsum(density[::-1], axis=0)[::-1] * cell
    shade = 0.35 + 0.65 * np.exp(-above * thick * 0.5)
    base = np.array([float(c) for c in COLOUR.split(',')], np.float32)
    if style == 'FIRE':
        base = base * 0.35
    colour = np.zeros((res[2], res[0], 3), np.float32)
    through = np.ones((res[2], res[0]), np.float32)
    for d in range(res[1]):
        a = 1 - np.exp(-density[:, d, :] * thick * cell * 4)
        colour += (through * a * shade[:, d, :])[..., None] * base
        through *= 1 - a
    alpha = 1 - through
    heat = 1 - np.exp(-flame.sum(axis=1) * cell * 1.7)
    if heat.any():
        # Tone mapped: red at the thin edges, orange in the body, yellow only where the flame is deepest.
        stops = [0.0, 0.2, 0.45, 0.72, 1.0]
        ramp = np.stack([np.interp(heat, stops, c) for c in ([0.35, 0.75, 0.98, 1.0, 1.0], [0.02, 0.1, 0.36, 0.66, 0.92], [0.0, 0.01, 0.03, 0.12, 0.55])], axis=-1)
        glow = np.clip(heat * 1.6, 0, 1)[..., None]
        colour = colour * (1 - glow) + ramp * glow
        alpha = np.maximum(alpha, glow[..., 0] * 0.95)
    straight = np.clip(colour / np.maximum(alpha, 1e-3)[..., None], 0, 1)
    # Whatever leaves the simulated box fades out instead of ending on a straight edge.
    edge = np.minimum(np.linspace(0, 1, res[0]), np.linspace(1, 0, res[0])) * 7
    top = np.linspace(1, 0, res[2]) * 7
    alpha = alpha * np.clip(edge, 0, 1)[None, :] * np.clip(top, 0, 1)[:, None]
    return resize(np.dstack([straight, alpha]))


for f in range(1, frames + 1):
    scene.frame_set(f)
    image = bpy.data.images.new('f', WIDTH, HEIGHT, alpha=True)
    # Row 0 of a Blender image is the bottom, as is z = 0 of the grid.
    image.pixels.foreach_set(picture().astype(np.float32).ravel())
    image.filepath_raw, image.file_format = os.path.join(out, f'f{f:03d}.png'), 'PNG'
    image.save()
    bpy.data.images.remove(image)
print('SIM', style, frames)
