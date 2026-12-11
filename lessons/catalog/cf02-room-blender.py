"""CF02 illustrated room: assembled in Blender (asset preparation only), lit once and baked into one painted texture.
    blender -b --factory-startup -P lessons/catalog/cf02-room-blender.py -- local/cf02/assets-src local/cf02/room [samples]
Coordinates are Blender's (Z up, the camera looks +Y). The desk top is at 0.76 m, where Maya's notebook lies.
"""
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
src, out = os.path.abspath(args[0]), os.path.abspath(args[1])
samples = int(args[2]) if len(args) > 2 else 96
os.makedirs(out, exist_ok=True)
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
materials = {}


def linear(hex_colour):
    def channel(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(channel(int(hex_colour[i:i + 2], 16)) for i in (1, 3, 5)) + (1,)


def paint(colour, glow=0.0):
    key = (colour, glow)
    if key not in materials:
        made = bpy.data.materials.new(f'p{len(materials)}')
        made.use_nodes = True
        shader = made.node_tree.nodes['Principled BSDF']
        shader.inputs['Base Color'].default_value = linear(colour)
        shader.inputs['Roughness'].default_value = 1
        shader.inputs['Specular IOR Level'].default_value = 0
        if glow:
            shader.inputs['Base Color'].default_value = (0, 0, 0, 1)
            shader.inputs['Emission Color'].default_value = linear(colour)
            shader.inputs['Emission Strength'].default_value = glow
        materials[key] = made
    return materials[key]


def mesh_object(name, points, faces, colour, glow=0.0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.materials.append(paint(colour, glow))
    made = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(made)
    return made


def box(size, centre, colour, bevel=0.012, turn=0.0, glow=0.0):
    x, y, z = (s / 2 for s in size)
    points = [(i * x, j * y, k * z) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
    made = mesh_object('box', points, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], colour, glow)
    made.location = centre
    made.rotation_euler = (0, 0, math.radians(turn))
    if bevel:
        modifier = made.modifiers.new('bevel', 'BEVEL')
        modifier.width = min(bevel, min(size) * 0.3)
        modifier.segments = 2
    return made


def model(name, at, height, turn=0.0, tint=None):
    """A CC0 Poly Haven prop, scaled to a height and stood on a point."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(src, name, 'model', f'{name}.gltf'))
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    corners = [o.matrix_world @ Vector(c) for o in new if o.type == 'MESH' for c in o.bound_box]
    low = Vector(tuple(min(c[i] for c in corners) for i in range(3)))
    high = Vector(tuple(max(c[i] for c in corners) for i in range(3)))
    scale = height / (high.z - low.z)
    foot = Vector(((low.x + high.x) / 2, (low.y + high.y) / 2, low.z))
    move = Matrix.Translation(at) @ Matrix.Rotation(math.radians(turn), 4, 'Z') @ Matrix.Scale(scale, 4) @ Matrix.Translation(-foot)
    for o in new:
        if o.parent is None:
            o.matrix_world = move @ o.matrix_world
    if tint:
        for o in new:
            if o.type == 'MESH':
                o.data.materials.clear()
                o.data.materials.append(paint(tint))


# ---- shell ----
for i in range(26):
    x = -2.0 + 0.19 * i + 0.095
    for y, length in ((-0.9, 2.4), (1.05, 1.5)):
        shift = random.uniform(-0.25, 0.25) if y < 0 else 0
        box((0.186, length, 0.05), (x, y + shift, -0.025), random.choice(('#b98a5e', '#b07f53', '#c29467', '#a8774d')), bevel=0.004)
box((4.9, 3.9, 0.02), (0.45, 0.0, -0.065), '#6d4a33', bevel=0)
WALL, TRIM = '#a9c3bb', '#f3ead9'
# Back wall with a window opening 0.95..2.05 x 0.95..2.15.
box((2.95, 0.12, 2.8), (-0.525, 1.86, 1.4), WALL, bevel=0)
box((0.85, 0.12, 2.8), (2.475, 1.86, 1.4), WALL, bevel=0)
box((1.1, 0.12, 0.95), (1.5, 1.86, 0.475), WALL, bevel=0)
box((1.1, 0.12, 0.65), (1.5, 1.86, 2.475), WALL, bevel=0)
box((0.12, 3.9, 2.8), (-2.06, 0.0, 1.4), '#b7cdc4', bevel=0)
box((0.12, 3.9, 2.8), (2.96, 0.0, 1.4), '#b7cdc4', bevel=0)
box((4.9, 0.03, 0.1), (0.45, 1.79, 0.05), TRIM)
box((0.03, 3.8, 0.1), (-1.99, 0.0, 0.05), TRIM)
box((0.03, 3.8, 0.1), (2.89, 0.0, 0.05), TRIM)
# Window: frame, mullions, sill, and a painted evening outside.
for size, centre in (((1.22, 0.07, 0.07), (1.5, 1.79, 2.15)), ((1.22, 0.07, 0.07), (1.5, 1.79, 0.95)), ((0.07, 0.07, 1.2), (0.95, 1.79, 1.55)), ((0.07, 0.07, 1.2), (2.05, 1.79, 1.55)),
                     ((0.04, 0.04, 1.2), (1.5, 1.82, 1.55)), ((1.1, 0.04, 0.04), (1.5, 1.82, 1.62))):
    box(size, centre, TRIM)
box((1.3, 0.17, 0.045), (1.5, 1.74, 0.915), TRIM)
box((2.6, 0.02, 2.4), (1.5, 2.35, 1.6), '#bfe0f2', bevel=0, glow=0.9)
for x, z, radius, colour in ((0.75, 0.85, 0.55, '#7fae78'), (1.75, 0.7, 0.62, '#5f9368'), (2.35, 1.0, 0.45, '#8dbb82'), (1.95, 1.95, 0.11, '#fff3c4'), (1.1, 1.85, 0.14, '#ffffff'), (1.25, 1.88, 0.18, '#ffffff'), (1.42, 1.84, 0.12, '#ffffff')):
    ring = [(x + math.cos(a * math.pi / 20) * radius, 2.3 - radius * 0.02, z + math.sin(a * math.pi / 20) * radius) for a in range(40)]
    mesh_object('hill', ring, [list(range(40))], colour, glow=0.85)
# Curtains in soft folds.
for side, x0 in ((-1, 0.9), (1, 2.1)):
    columns = 24
    points = []
    for i in range(columns + 1):
        u = i / columns
        x = x0 + side * u * 0.34
        wave = math.sin(u * math.pi * 6) * 0.035
        points += [(x, 1.72 + wave, 0.55), (x - side * 0.03 * (1 - u), 1.72 + wave, 2.3)]
    mesh_object('curtain', points, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(columns)], '#e8795f')
box((1.75, 0.04, 0.04), (1.5, 1.7, 2.32), '#6d4a33')

# ---- desk, where the notebook lies ----
box((1.1, 0.56, 0.05), (-0.02, -0.005, 0.735), '#d9a066', bevel=0.014)
box((1.0, 0.025, 0.09), (-0.02, 0.22, 0.665), '#a86f45')
for x in (-0.53, 0.49):
    for y in (-0.25, 0.23):
        box((0.045, 0.045, 0.71), (x, y, 0.355), '#7d5238')
box((0.34, 0.5, 0.16), (-0.33, 0.0, 0.63), '#c98b57')
box((0.1, 0.02, 0.02), (-0.33, -0.26, 0.63), TRIM)
# Things on the desk, clear of the notebook.
model('desk_lamp_arm_01', (0.45, 0.14, 0.76), 0.5, turn=-45)
box((0.075, 0.075, 0.1), (-0.46, 0.14, 0.81), '#3f6fb5', bevel=0.02)
for dx, tilt, colour in ((-0.012, 8, '#e8795f'), (0.006, -10, '#f2c14e'), (0.016, 18, '#5f9368')):
    pencil = box((0.008, 0.008, 0.16), (-0.46 + dx, 0.14, 0.89), colour, bevel=0.002)
    pencil.rotation_euler = (math.radians(tilt), math.radians(tilt / 2), 0)
box((0.2, 0.28, 0.012), (0.22, -0.1, 0.766), '#fbf6e9', turn=-14)
box((0.2, 0.28, 0.01), (0.25, -0.08, 0.776), '#fbf6e9', turn=9)
model('alarm_clock_01', (0.42, -0.12, 0.76), 0.13, turn=-20)

# ---- rug, chair, shelves, bed, pictures, plants ----
box((2.0, 1.45, 0.012), (-0.05, 0.1, 0.006), '#e8795f', bevel=0.005)
box((1.76, 1.21, 0.014), (-0.05, 0.1, 0.008), '#f3ead9', bevel=0.005)
box((1.58, 1.03, 0.016), (-0.05, 0.1, 0.009), '#7f9ec2', bevel=0.005)
model('SchoolChair_01', (-0.95, 0.15, 0.0), 0.92, turn=65)
SHELF_X = -1.15
for z in (0.42, 0.86, 1.3, 1.74):
    box((1.15, 0.28, 0.04), (SHELF_X, 1.64, z), '#c98b57')
    x = SHELF_X - 0.52
    while x < SHELF_X + (0.1 if z in (0.86, 1.74) else 0.46):
        w, h = random.uniform(0.035, 0.075), random.uniform(0.2, 0.33)
        box((w, 0.19, h), (x + w / 2, 1.64, z + 0.02 + h / 2), random.choice(('#3f6fb5', '#e8795f', '#f2c14e', '#5f9368', '#8a6bb0', '#f3ead9', '#2f4b6e')), bevel=0.006)
        x += w + 0.004
for x in (SHELF_X - 0.59, SHELF_X + 0.59):
    box((0.045, 0.3, 1.9), (x, 1.64, 0.95), '#7d5238')
model('ceramic_vase_01', (SHELF_X + 0.34, 1.62, 0.88), 0.34)
model('potted_plant_04', (SHELF_X + 0.34, 1.62, 1.76), 0.3)
model('book_encyclopedia_set_01', (SHELF_X + 0.22, 1.6, 0.04), 0.26)
model('potted_plant_04', (0.62, 1.55, 0.0), 0.75, turn=40)
model('hanging_picture_frame_02', (-0.12, 1.77, 1.42), 0.5)
model('fancy_picture_frame_01', (0.5, 1.77, 1.62), 0.34)
box((0.9, 0.012, 0.012), (0.1, 1.79, 2.2), '#6d4a33')
for i, colour in enumerate(('#f2c14e', '#fbf6e9', '#e8795f', '#fbf6e9', '#7f9ec2')):
    box((0.13, 0.008, 0.16), (-0.24 + i * 0.17, 1.785, 2.1 + math.sin(i * 1.9) * 0.012), colour, bevel=0.002)
# Bed against the back wall, right of the window.
box((0.82, 1.35, 0.26), (2.46, 1.1, 0.2), '#a86f45', bevel=0.03)
box((0.78, 1.3, 0.16), (2.46, 1.1, 0.4), '#fbf6e9', bevel=0.06)
box((0.8, 0.9, 0.1), (2.46, 0.88, 0.48), '#7f9ec2', bevel=0.045)
box((0.58, 0.3, 0.12), (2.46, 1.55, 0.52), '#f2c14e', bevel=0.055)
box((0.86, 0.06, 0.72), (2.46, 1.76, 0.5), '#7d5238', bevel=0.03)

# ---- light it once ----
world = bpy.data.worlds.new('soft')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = linear('#cfe0f0')
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.75


def light(kind, energy, colour, at, towards, size=1.0):
    data = bpy.data.lights.new(kind, kind)
    data.energy = energy
    data.color = linear(colour)[:3]
    if kind == 'AREA':
        data.size = size
    if kind == 'SUN':
        data.angle = math.radians(14)
    made = bpy.data.objects.new(kind, data)
    made.location = at
    made.rotation_euler = (Vector(at) - Vector(towards)).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(made)


light('SUN', 1.7, '#ffe6c2', (-2.0, -3.0, 4.0), (0.2, 0.4, 0.4))
light('AREA', 26, '#fff0cf', (1.5, 1.72, 1.6), (0.6, 0.0, 0.5), 1.0)
light('AREA', 14, '#ffd7a8', (-0.2, -1.4, 2.6), (-0.4, 0.8, 0.6), 1.6)

# ---- one mesh, one atlas ----
bpy.ops.object.select_all(action='DESELECT')
meshes = [o for o in scene.objects if o.type == 'MESH']
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.make_single_user(object=True, obdata=True)
bpy.ops.object.convert(target='MESH')
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.join()
room = bpy.context.view_layer.objects.active
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
original = [layer.name for layer in room.data.uv_layers]
if not original:
    room.data.uv_layers.new(name='UVMap')
    original = ['UVMap']
bake = room.data.uv_layers.new(name='bake')
room.data.uv_layers.active = bake
room.data.uv_layers[original[0]].active_render = True
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0006, area_weight=0.0)
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(margin=0.0006)
bpy.ops.object.mode_set(mode='OBJECT')
image = bpy.data.images.new('room-paint', 4096, 4096, alpha=False)
for slot in room.material_slots:
    tree = slot.material.node_tree
    node = tree.nodes.new('ShaderNodeTexImage')
    node.image = image
    tree.nodes.active = node
scene.render.engine = 'CYCLES'
preferences = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA'):
    preferences.compute_device_type = kind
    preferences.get_devices()
    if any(d.type == kind for d in preferences.devices):
        for d in preferences.devices:
            d.use = d.type == kind
        scene.cycles.device = 'GPU'
        break
scene.cycles.samples = samples
bpy.ops.object.bake(type='COMBINED', pass_filter={'DIRECT', 'INDIRECT', 'DIFFUSE', 'EMIT', 'COLOR'}, margin=6)
image.filepath_raw = os.path.join(out, 'room-paint.jpg')
image.file_format = 'JPEG'
scene.render.image_settings.quality = 90
image.save()

# ---- export as one unlit-ready textured mesh ----
painted = bpy.data.materials.new('painted')
painted.use_nodes = True
tree = painted.node_tree
node = tree.nodes.new('ShaderNodeTexImage')
node.image = bpy.data.images.load(image.filepath_raw)
tree.links.new(node.outputs['Color'], tree.nodes['Principled BSDF'].inputs['Base Color'])
painted.use_backface_culling = False
room.data.materials.clear()
room.data.materials.append(painted)
for polygon in room.data.polygons:
    polygon.material_index = 0
for name in [layer.name for layer in room.data.uv_layers if layer.name != 'bake']:
    room.data.uv_layers.remove(room.data.uv_layers[name])
bpy.ops.object.select_all(action='DESELECT')
room.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'room-raw.glb'), export_format='GLB', use_selection=True, export_animations=False,
                          export_yup=True, export_image_format='JPEG', export_image_quality=90, export_normals=True, export_tangents=False)
print('ROOM', len(room.data.polygons))
