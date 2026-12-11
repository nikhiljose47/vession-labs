"""CF02 fictional urban street: assembled in Blender (asset preparation only) from CC0 Poly Haven modules and materials.
    blender -b --factory-startup -P lessons/catalog/cf02-street-blender.py -- local/cf02/assets-src local/cf02/street
Blender coordinates: Z up, the street runs along +Y away from the camera; the road is centred on x = 0.
"""
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
src, out = os.path.abspath(args[0]), os.path.abspath(args[1])
os.makedirs(out, exist_ok=True)
random.seed(11)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
FACADE = 'modular_urban_apartments_facade'


def gltf(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(src, name, 'model', f'{name}.gltf'))
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    return new


def bounds(objects):
    corners = [o.matrix_world @ Vector(c) for o in objects if o.type == 'MESH' for c in o.bound_box]
    return (Vector(tuple(min(c[i] for c in corners) for i in range(3))), Vector(tuple(max(c[i] for c in corners) for i in range(3))))


# ---- the facade kit ----
kit = {o.name.replace(FACADE + '_', ''): o for o in gltf(FACADE) if o.type == 'MESH'}
kit_matrix = {n: o.matrix_world.copy() for n, o in kit.items()}
kit_low = {n: bounds([o])[0] for n, o in kit.items()}


def piece(name, move, rotate):
    """A linked copy of a module, moved as it lay in the kit and then placed."""
    source = kit[name]
    made = bpy.data.objects.new(name, source.data)
    scene.collection.objects.link(made)
    made.matrix_world = rotate @ Matrix.Translation(move) @ kit_matrix[name]
    return made


# A module's wall lies from x0 to x0+3 and z0 upward in the kit; its door or window shares that offset.
WALLS = {'door': ('wall_door_centered_large_01', 'door_centered_large_01'), 'door2': ('wall_door_centered_small_01', 'door_centered_small_01'),
         'window': ('wall_window_centered_large_01', 'window_centered_large_01'), 'upper': ('wall_window_centered_large_02', 'window_centered_large_02'),
         'small': ('wall_window_centered_small_01', 'window_centered_small_01'), 'smallup': ('wall_window_centered_small_02', 'window_centered_small_02'),
         'double': ('wall_window_centered_double_01', 'window_centered_double_01'), 'doubleup': ('wall_window_centered_double_02', 'window_centered_double_02')}


def bay(kind, x, z, rotate):
    wall, insert = WALLS[kind]
    origin = Vector((kit_low[wall].x, 0, kit_low[wall].z))
    move = Vector((x, 0, z)) - origin
    piece(wall, move, rotate)
    piece(insert, move, rotate)


def band(name, x, z, rotate):
    piece(name, Vector((x, 0, z)) - Vector((kit_low[name].x, 0, kit_low[name].z)), rotate)


def building(rotate, ground, floors, bays):
    for i in range(bays):
        x = i * 3.0
        bay(ground[i % len(ground)], x, 0.0, rotate)
        band('cornice_standard_standard_01', x, 2.95, rotate)
        for level in range(floors):
            bay(floors_pattern(level, i), x, 3.15 + level * 3.0, rotate)
        band('crown_standard_standard_01', x, 3.15 + floors * 3.0, rotate)


def floors_pattern(level, i):
    return (('window', 'small', 'double'), ('upper', 'smallup', 'doubleup'))[min(level, 1)][i % 3]


# Both sides of the street. A facade is built along +x facing -y, then turned to face the road.
LEFT = Matrix.Translation((-6.5, -3.0, 0.15)) @ Matrix.Rotation(math.radians(90), 4, 'Z')
RIGHT = Matrix.Translation((6.5, 21.0, 0.15)) @ Matrix.Rotation(math.radians(-90), 4, 'Z')
building(LEFT, ('door', 'window', 'small', 'door2', 'double'), 2, 8)
building(RIGHT, ('window', 'door2', 'double', 'door', 'small'), 2, 8)
END = Matrix.Translation((-7.5, 22.0, 0.15))
building(END, ('double', 'door', 'window'), 2, 5)
for o in list(kit.values()):
    bpy.data.objects.remove(o, do_unlink=True)


# ---- ground ----
def material(name, folder=None, colour=(0.5, 0.5, 0.5, 1), roughness=0.9):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    tree = made.node_tree
    shader = tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = colour
    shader.inputs['Roughness'].default_value = roughness
    if folder:
        def image(file, data):
            node = tree.nodes.new('ShaderNodeTexImage')
            loaded = bpy.data.images.load(os.path.join(src, folder, file))
            loaded.scale(1024, 1024)
            node.image = loaded
            if data:
                loaded.colorspace_settings.name = 'Non-Color'
            return node
        tree.links.new(image('Diffuse.jpg', False).outputs['Color'], shader.inputs['Base Color'])
        bend = tree.nodes.new('ShaderNodeNormalMap')
        tree.links.new(image('nor_gl.jpg', True).outputs['Color'], bend.inputs['Color'])
        tree.links.new(bend.outputs['Normal'], shader.inputs['Normal'])
    return made


def slab(name, x0, x1, y0, y1, z, made, metres=3.0, thick=0.15):
    mesh = bpy.data.meshes.new(name)
    points = [(x, y, zz) for zz in (z - thick, z) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    faces = [(4, 5, 6, 7), (0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    mesh.from_pydata(points, [], faces)
    layer = mesh.uv_layers.new(name='UVMap')
    for polygon in mesh.polygons:
        for loop in polygon.loop_indices:
            p = mesh.vertices[mesh.loops[loop].vertex_index].co
            layer.data[loop].uv = (p.x / metres, p.y / metres)
    mesh.materials.append(made)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


asphalt = material('asphalt', 'asphalt_02', roughness=0.85)
paving = material('paving', 'concrete_pavement', roughness=0.9)
curb = material('curb', colour=(0.42, 0.4, 0.37, 1))
white = material('marking', colour=(0.72, 0.72, 0.68, 1), roughness=0.6)
slab('road', -3.6, 3.6, -8, 24, 0.0, asphalt)
for side in (-1, 1):
    slab('walk', *sorted((side * 3.75, side * 6.7)), -8, 24, 0.15, paving, metres=2.0, thick=0.2)
    slab('curb', *sorted((side * 3.6, side * 3.75)), -8, 24, 0.17, curb, thick=0.2)
    slab('edge', *sorted((side * 3.2, side * 3.3)), -8, 24, 0.004, white, thick=0.004)
y = -7.0
while y < 22:
    slab('lane', -0.07, 0.07, y, y + 2.0, 0.004, white, thick=0.004)
    y += 4.0
# A crossing across the road.
for i in range(7):
    slab('cross', -2.9 + i * 0.92, -2.4 + i * 0.92, 6.0, 8.4, 0.006, white, thick=0.004)


# ---- street furniture ----
def stand(name, at, turn=0.0, scale=1.0):
    new = gltf(name)
    # Some assets ship two weathering variants side by side: keep the first.
    for o in list(new):
        if o.type == 'MESH' and any(word in o.name for word in ('_aged', '_rust')):
            new.remove(o)
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    if name == 'street_lamp_01':
        for o in new:
            if o.type == 'MESH':
                bpy.context.view_layer.objects.active = o
                modifier = o.modifiers.new('fewer', 'DECIMATE')
                modifier.ratio = 0.22
                bpy.ops.object.modifier_apply(modifier=modifier.name)
    low, high = bounds(new)
    foot = Vector(((low.x + high.x) / 2, (low.y + high.y) / 2, low.z))
    move = Matrix.Translation(at) @ Matrix.Rotation(math.radians(turn), 4, 'Z') @ Matrix.Scale(scale, 4) @ Matrix.Translation(-foot)
    for o in new:
        if o.parent is None:
            o.matrix_world = move @ o.matrix_world
    bpy.context.view_layer.update()
    return new


def again(objects, move):
    """Linked copies of a placed prop, shifted."""
    for o in objects:
        if o.type == 'MESH':
            made = bpy.data.objects.new(o.name, o.data)
            scene.collection.objects.link(made)
            made.matrix_world = Matrix.Translation(move) @ o.matrix_world


left_lamp = stand('street_lamp_01', (-4.05, 1.0, 0.15), turn=90)
for dy in (11.0,):
    again(left_lamp, Vector((0, dy, 0)))
right_lamp = stand('street_lamp_01', (4.05, 5.0, 0.15), turn=-90)
for dy in (11.0,):
    again(right_lamp, Vector((0, dy, 0)))
stand('painted_wooden_bench', (-5.9, 4.4, 0.15), turn=90)
stand('fire_hydrant', (4.15, 2.2, 0.15), turn=-90, scale=0.85)
stand('metal_trash_can', (-5.9, 6.6, 0.15), turn=90, scale=0.8)
planter = stand('planter_box_01', (5.9, 8.0, 0.15), turn=-90)
shrub = stand('potted_plant_04', (5.9, 8.0, 0.5), scale=2.4)
for dy in (-4.0, 4.5):
    again(planter, Vector((0, dy, 0)))
    again(shrub, Vector((0, dy, 0)))
stand('utility_box_01', (-6.2, 11.0, 0.15), turn=90)
stand('water_manhole_cover', (1.4, 2.8, -0.055))

# One model's budget: the buildings keep colour and relief at 1K, props keep their colour at 512 px.
used = {m for o in scene.objects if o.type == 'MESH' for m in o.data.materials if m}
for made in used:
    tree = made.node_tree
    big = 'facade' in made.name
    shader = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    for link in list(shader.inputs['Roughness'].links) + list(shader.inputs['Metallic'].links) + ([] if big else list(shader.inputs['Normal'].links)):
        tree.links.remove(link)
    if not big:
        for node in tree.nodes:
            if node.type == 'TEX_IMAGE' and node.image and node.image.size[0] > 512:
                node.image.scale(512, 512)
    for node in list(tree.nodes):
        if node.type == 'TEX_IMAGE' and not any(o.is_linked for o in node.outputs):
            tree.nodes.remove(node)
bpy.context.view_layer.update()
triangles = sum(len(p.vertices) - 2 for o in scene.objects if o.type == 'MESH' for p in o.data.polygons)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'street-raw.glb'), export_format='GLB', export_animations=False, export_yup=True,
                          export_image_format='JPEG', export_image_quality=80, export_normals=True, export_tangents=False, export_extras=False)
print('STREET', triangles, os.path.getsize(os.path.join(out, 'street-raw.glb')))
