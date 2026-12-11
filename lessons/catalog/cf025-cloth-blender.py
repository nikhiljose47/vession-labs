"""CF02.5 F025I: a flag simulated by Blender's cloth solver under the shared wind, with a ball swung through it.
The cache is written out as vertex positions in the player's coordinates (Y up), ready to be recorded as shape targets.
    blender -b --factory-startup -P lessons/catalog/cf025-cloth-blender.py -- <out.json> <wind> <seconds> <samples>
"""
import json
import math
import sys

import bpy
from mathutils import Vector

out, wind, seconds, samples = sys.argv[sys.argv.index('--') + 1:]
wind, seconds, samples = float(wind), float(seconds), int(samples)
FPS, SETTLE = 30, 45
frames = int(seconds * FPS) + SETTLE
COLUMNS, ROWS, WIDTH, HEIGHT, TOP = 36, 24, 1.2, 0.8, 1.9

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS
points = [(WIDTH * i / COLUMNS, 0.0, TOP - HEIGHT * j / ROWS) for j in range(ROWS + 1) for i in range(COLUMNS + 1)]
faces = []
for j in range(ROWS):
    for i in range(COLUMNS):
        a = j * (COLUMNS + 1) + i
        faces.append((a, a + COLUMNS + 1, a + COLUMNS + 2, a + 1))
mesh = bpy.data.meshes.new('flag')
mesh.from_pydata(points, [], faces)
flag = bpy.data.objects.new('flag', mesh)
scene.collection.objects.link(flag)
pin = flag.vertex_groups.new(name='pin')
pin.add([j * (COLUMNS + 1) for j in range(ROWS + 1)], 1.0, 'REPLACE')
cloth = flag.modifiers.new('cloth', 'CLOTH')
settings = cloth.settings
settings.quality = 10
settings.mass = 0.06
settings.tension_stiffness = settings.compression_stiffness = 18
settings.shear_stiffness = 6
settings.bending_stiffness = 0.15
settings.air_damping = 2.5
settings.vertex_group_mass = 'pin'
cloth.collision_settings.use_self_collision = True
cloth.collision_settings.self_distance_min = 0.008
cloth.point_cache.frame_start, cloth.point_cache.frame_end = 1, frames

# The same ball the scene draws: it swings through the flag from the front.
RADIUS = 0.14
bpy.ops.mesh.primitive_uv_sphere_add(radius=RADIUS, location=(0, 0, 0))
ball = bpy.context.object
ball.modifiers.new('collision', 'COLLISION')
ball.collision.thickness_outer = 0.02


def ball_at(t):
    swing = max(0.0, min(1.0, (t - 2.6) / 1.8))
    return Vector((0.75, -0.9 + 1.8 * swing * swing * (3 - 2 * swing), 1.45))


for f in range(1, frames + 1):
    ball.location = ball_at((f - SETTLE) / FPS)
    ball.keyframe_insert('location', frame=f)

bpy.ops.object.effector_add(type='WIND', location=(-1, 0, TOP - 0.4), rotation=(0, math.radians(90), math.radians(40)))
field = bpy.context.object.field
field.noise = 1.5
field.seed = 7
for f in range(1, frames + 1):
    t = (f - SETTLE) / FPS
    field.strength = wind * 4000 * (1 + 0.45 * math.sin(2 * math.pi * 0.35 * t) + 0.2 * math.sin(2 * math.pi * 0.93 * t + 1.7))
    field.keyframe_insert('strength', frame=f)

scene.frame_start, scene.frame_end = 1, frames
wanted = [SETTLE + round(i * seconds * FPS / (samples - 1)) for i in range(samples)]
shots, balls = [], []
for f in range(1, frames + 1):
    scene.frame_set(f)
    while len(shots) < samples and wanted[len(shots)] == f:
        evaluated = flag.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        shots.append([[round(v.co.x, 4), round(v.co.z, 4), round(-v.co.y, 4)] for v in evaluated.vertices])
        b = ball_at((f - SETTLE) / FPS)
        balls.append([round(b.x, 4), round(b.z, 4), round(-b.y, 4)])
json.dump({'columns': COLUMNS, 'rows': ROWS, 'seconds': seconds, 'radius': RADIUS, 'samples': shots, 'ball': balls}, open(out, 'w'))
print('CLOTH', len(shots))
