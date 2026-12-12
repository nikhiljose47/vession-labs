"""Stylised launch vehicle, service tower and pad for the "Child's Dream" realistic slice (asset preparation only).
    blender -b --factory-startup -P lessons/catalog/f9-rocket-blender.py -- local/f9
Writes rocket-raw.glb, tower-raw.glb and pad-raw.glb. Original geometry, no logos or lettering; not to scale (48 m tall so that it
fits the 50 m model limit). Coordinates are Blender's (Z up); the glTF export converts to Y up.
"""
import math
import os
import sys

import bpy

out = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
materials = {}


def linear(hex_colour):
    def channel(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(channel(int(hex_colour[i:i + 2], 16)) for i in (1, 3, 5)) + (1,)


def paint(name, colour, rough=0.5, metal=0.0):
    if name not in materials:
        made = bpy.data.materials.new(name)
        made.use_nodes = True
        shader = made.node_tree.nodes['Principled BSDF']
        shader.inputs['Base Color'].default_value = linear(colour)
        shader.inputs['Roughness'].default_value = rough
        shader.inputs['Metallic'].default_value = metal
        materials[name] = made
    return materials[name]


def link(mesh, name, material, location=(0, 0, 0)):
    mesh.materials.append(material)
    made = bpy.data.objects.new(name, mesh)
    made.location = location
    scene.collection.objects.link(made)
    return made


def lathe(name, profile, material, sides=64, location=(0, 0, 0)):
    """Revolve a (radius, height) profile about Z; closed with flat caps where the radius is above zero."""
    points, faces = [], []
    for ring, (r, z) in enumerate(profile):
        for s in range(sides):
            a = 2 * math.pi * s / sides
            points.append((r * math.cos(a), r * math.sin(a), z))
    for ring in range(len(profile) - 1):
        for s in range(sides):
            a, b = ring * sides + s, ring * sides + (s + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    for ring in (0, len(profile) - 1):
        if profile[ring][0] > 1e-6:
            cap = [ring * sides + s for s in range(sides)]
            faces.append(tuple(reversed(cap)) if ring == 0 else tuple(cap))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    return link(mesh, name, material, location)


def box(name, size, centre, material, turn=(0, 0, 0)):
    x, y, z = (v / 2 for v in size)
    points = [(i * x, j * y, k * z) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    made = link(mesh, name, material, centre)
    made.rotation_euler = tuple(math.radians(t) for t in turn)
    return made


def beam(name, a, b, thickness, material):
    """A square-section bar between two points."""
    dx, dy, dz = (b[i] - a[i] for i in range(3))
    length = math.sqrt(dx * dx + dy * dy + dz * dz)
    centre = tuple((a[i] + b[i]) / 2 for i in range(3))
    made = box(name, (thickness, thickness, length), centre, material)
    from mathutils import Vector
    made.rotation_mode = 'QUATERNION'
    made.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(Vector((dx, dy, dz)).normalized())
    return made


def export(names, filename):
    bpy.ops.object.select_all(action='DESELECT')
    count = 0
    for obj in scene.objects:
        if obj.name.split('#')[0] in names or obj.get('group') in names:
            obj.select_set(True)
            count += 1
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, filename), export_format='GLB', use_selection=True, export_animations=False,
                              export_yup=True, export_normals=True, export_tangents=False)
    print('EXPORT', filename, count)


def group(objects, label):
    for obj in objects:
        obj['group'] = label


# ------------------------------------------------------------------ the rocket (foot at the origin, 48 m tall, 2.5 m wide)
R = 1.25
white = paint('paint-white', '#f3f4f6', 0.32, 0.0)
black = paint('interstage', '#16181c', 0.55, 0.1)
soot_dark = paint('soot-dark', '#34302c', 0.85, 0.0)
soot_light = paint('soot-light', '#8a8680', 0.75, 0.0)
metal = paint('metal-dark', '#2a2d33', 0.38, 0.9)
rocket = []
rocket.append(lathe('soot-a', [(R + 0.004, 0.0), (R + 0.004, 1.6)], soot_dark))
rocket.append(lathe('soot-b', [(R + 0.003, 1.6), (R + 0.003, 3.4)], soot_light))
rocket.append(lathe('stage1', [(R, 3.4), (R, 26.0)], white))
rocket.append(lathe('interstage', [(R + 0.01, 26.0), (R + 0.01, 29.2)], black))
rocket.append(lathe('stage2', [(R, 29.2), (R, 37.8)], white))
# ogive nose cone from z 37.8 to 48
nose = []
for i in range(0, 25):
    t = i / 24
    nose.append((max(0.0, R * (1 - t ** 1.7) ** 0.62 if t < 1 else 0.0), 37.8 + 10.2 * t))
rocket.append(lathe('fairing', nose, white))
rocket.append(lathe('engine-skirt', [(R - 0.05, 0.0), (R - 0.12, -0.35)], metal))
rocket.append(lathe('octaweb', [(1.1, -0.35), (1.1, -0.45)], metal))
# nine engines: one in the centre, eight around it
for k in range(9):
    if k == 0:
        cx, cy = 0.0, 0.0
    else:
        a = 2 * math.pi * (k - 1) / 8
        cx, cy = 0.78 * math.cos(a), 0.78 * math.sin(a)
    rocket.append(lathe(f'nozzle{k}', [(0.1, -0.45), (0.13, -0.8), (0.24, -1.45), (0.0 + 0.24, -1.45)], metal, sides=20, location=(cx, cy, 0)))
# four landing legs folded against the first stage, and four grid fins near its top
for k in range(4):
    a = math.radians(45 + 90 * k)
    ca, sa = math.cos(a), math.sin(a)
    rocket.append(beam(f'leg{k}', ((R + 0.18) * ca, (R + 0.18) * sa, 1.0), ((R + 0.12) * ca, (R + 0.12) * sa, 7.2), 0.3, metal))
    rocket.append(beam(f'legbrace{k}', ((R + 0.02) * ca, (R + 0.02) * sa, 3.4), ((R + 0.16) * ca, (R + 0.16) * sa, 2.0), 0.12, metal))
    b = math.radians(90 * k)
    cb, sb = math.cos(b), math.sin(b)
    fin = box(f'gridfin{k}', (0.12, 1.5, 1.1), ((R + 0.55) * cb, (R + 0.55) * sb, 25.2), metal, turn=(0, 0, math.degrees(b)))
    rocket.append(fin)
    rocket.append(beam(f'finarm{k}', (R * cb, R * sb, 25.2), ((R + 0.55) * cb, (R + 0.55) * sb, 25.2), 0.14, metal))
# a thin dark umbilical channel up one side, as on a real vehicle
rocket.append(box('raceway', (0.12, 0.22, 36.0), (0.0, -(R + 0.06), 19.0), paint('raceway', '#c9ccd1', 0.5, 0.2)))
group(rocket, 'rocket')

# ------------------------------------------------------------------ the service tower (foot at the origin, 62 m tall)
steel = paint('steel', '#b4452e', 0.6, 0.35)   # weathered red-orange steelwork
grey = paint('steel-grey', '#8b9097', 0.55, 0.45)
tower = []
W, H, STEP = 5.0, 46.0, 4.0
corners = [(-W / 2, -W / 2), (W / 2, -W / 2), (W / 2, W / 2), (-W / 2, W / 2)]
for i, (cx, cy) in enumerate(corners):
    tower.append(box(f'post{i}', (0.55, 0.55, H), (cx, cy, H / 2), steel))
levels = [k * STEP for k in range(int(H / STEP) + 1)]
for z in levels:
    for i in range(4):
        (ax, ay), (bx, by) = corners[i], corners[(i + 1) % 4]
        tower.append(beam(f'rung{z}-{i}', (ax, ay, z), (bx, by, z), 0.28, steel))
for z0, z1 in zip(levels, levels[1:]):
    for i in range(4):
        (ax, ay), (bx, by) = corners[i], corners[(i + 1) % 4]
        sign = 1 if (int(z0 / STEP) + i) % 2 == 0 else -1
        tower.append(beam(f'diag{z0}-{i}', (ax, ay, z0 if sign > 0 else z1), (bx, by, z1 if sign > 0 else z0), 0.2, steel))
# three service arms reaching towards the vehicle, and a lightning mast
for z in (11.0, 23.0, 35.0):
    tower.append(box(f'arm{z}', (8.0, 1.2, 0.7), (-W / 2 - 3.6, 0.0, z), grey))
    tower.append(beam(f'armbrace{z}', (-W / 2, 0.0, z - 3.0), (-W / 2 - 6.6, 0.0, z), 0.22, grey))
tower.append(beam('mast', (0, 0, H), (0, 0, H + 3.0), 0.18, grey))
group(tower, 'tower')

# ------------------------------------------------------------------ the pad: slab, flame trench, and four water-deluge posts
concrete = paint('concrete', '#9c9a95', 0.92, 0.0)
dark = paint('trench', '#1d1c1b', 0.95, 0.0)
pad = []
S, T = 34.0, 1.4
pad.append(box('slab-w', (S / 2 - 4.5, S, T), (-(S / 2 + 4.5) / 2, 0, -T / 2), concrete))
pad.append(box('slab-e', (S / 2 - 4.5, S, T), ((S / 2 + 4.5) / 2, 0, -T / 2), concrete))
pad.append(box('slab-n', (9.0, S / 2 - 4.5, T), (0, (S / 2 + 4.5) / 2, -T / 2), concrete))
pad.append(box('slab-s', (9.0, S / 2 - 4.5, T), (0, -(S / 2 + 4.5) / 2, -T / 2), concrete))
pad.append(box('trench', (9.0, 9.0, 0.2), (0, 0, -T + 0.1), dark))
pad.append(box('ring-w', (0.7, 10.4, 0.8), (-5.0, 0, 0.4), grey))
pad.append(box('ring-e', (0.7, 10.4, 0.8), (5.0, 0, 0.4), grey))
pad.append(box('ring-n', (10.4, 0.7, 0.8), (0, 5.0, 0.4), grey))
pad.append(box('ring-s', (10.4, 0.7, 0.8), (0, -5.0, 0.4), grey))
for i, (px, py) in enumerate([(-13, -13), (13, -13), (13, 13), (-13, 13)]):
    pad.append(lathe(f'post{i}', [(0.45, 0.0), (0.45, 9.0), (0.0, 9.0)], grey, sides=24, location=(px, py, 0)))
group(pad, 'pad')

export({'rocket'}, 'rocket-raw.glb')
export({'tower'}, 'tower-raw.glb')
export({'pad'}, 'pad-raw.glb')
