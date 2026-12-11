"""Blender Cycles reference of the CF02 workshop (owner-approved for comparison and asset preparation only; not a Vession renderer).
    blender -b --factory-startup -P lessons/catalog/cf02-blender.py -- local/cf02/scene.json local/cf02/frames [samples]
Reads the same scene file as the Vession export: same assets, sizes, positions, cameras, HDRI, sun and exposure. The linear
render is tone mapped with Three.js's ACES filmic curve, so the colour pipeline matches too.
"""
import json
import math
import os
import shutil
import sys
import time

import bpy
import numpy as np
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
scene_file, out_dir = os.path.abspath(args[0]), os.path.abspath(args[1])
samples = int(args[2]) if len(args) > 2 else 128
with open(scene_file, encoding='utf-8') as handle:
    spec = json.load(handle)
surfaces_dir = os.path.join(os.path.dirname(scene_file), 'surfaces')
profile = spec['surfaces']


def z_up(v):
    """Vession is y-up, Blender z-up."""
    return Vector((v[0], -v[2], v[1]))


def linear(rgb):
    def channel(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (channel((rgb >> 16) & 255), channel((rgb >> 8) & 255), channel(rgb & 255), 1)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, rgb, roughness, metalness, maps):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    tree = made.node_tree
    shader = tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = linear(rgb)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metalness

    def image(file, data):
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(os.path.join(surfaces_dir, file))
        if data:
            node.image.colorspace_settings.name = 'Non-Color'
        return node

    if maps:
        if 'color' in maps:
            tree.links.new(image(maps['color'], False).outputs['Color'], shader.inputs['Base Color'])
        if 'roughness' in maps:
            tree.links.new(image(maps['roughness'], True).outputs['Color'], shader.inputs['Roughness'])
        if 'normal' in maps:
            bend = tree.nodes.new('ShaderNodeNormalMap')
            tree.links.new(image(maps['normal'], True).outputs['Color'], bend.inputs['Color'])
            tree.links.new(bend.outputs['Normal'], shader.inputs['Normal'])
    return made


def room_role(size):
    x, y, z = size
    if y <= 0.25 and x * z >= 4:
        return 'floor'
    return 'wall' if (z <= 0.35 and x * y >= 2) or (x <= 0.35 and z * y >= 2) else None


# Boxes: the same sizes, rounded edges and box-projected texture coordinates in metres.
CORNERS = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
for box in spec['boxes']:
    size, centre = box['size'], box['centre']
    role = room_role(size)
    maps = profile['surfaces'].get(role) if role else None
    half = [s / 2 for s in size]
    points = [(x * half[0], y * half[1], z * half[2]) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    faces = []
    for normal in CORNERS:
        axis = next(i for i in range(3) if normal[i])
        face = [i for i, p in enumerate(points) if p[axis] * normal[axis] > 0]
        u, v = [i for i in range(3) if i != axis]
        face.sort(key=lambda i: math.atan2(points[i][v], points[i][u]))
        a, b, c = (Vector(points[i]) for i in face[:3])
        if (b - a).cross(c - a).dot(Vector(normal)) < 0:
            face.reverse()
        faces.append((face, axis))
    mesh = bpy.data.meshes.new(box['id'])
    mesh.from_pydata([tuple(z_up(p)) for p in points], [], [f for f, _ in faces])
    layer = mesh.uv_layers.new()
    metres = maps['metres'] if maps else 1
    for polygon, (face, axis) in zip(mesh.polygons, faces):
        a, b = {0: (2, 1), 1: (0, 2), 2: (0, 1)}[axis]
        for loop, index in zip(polygon.loop_indices, face):
            layer.data[loop].uv = (points[index][a] / metres, points[index][b] / metres)
    made = bpy.data.objects.new(box['id'], mesh)
    made.location = z_up(centre)
    mesh.materials.append(material(box['id'], box['rgb'], box['roughness'], box['metalness'], maps))
    scene.collection.objects.link(made)
    bevel = made.modifiers.new('bevel', 'BEVEL')
    bevel.width = min(0.006, min(size) * 0.2)
    bevel.segments = 3

# Models: the same files, fitted by their largest side and centred on the same point.
def as_glb(file):
    """The importer goes by the extension; the asset folder names files by their digest alone."""
    named = os.path.join(out_dir, os.path.basename(file) + '.glb')
    os.makedirs(out_dir, exist_ok=True)
    shutil.copyfile(file, named)
    return named


for model in spec['models']:
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=model['file'] if model['file'].endswith('.glb') else as_glb(model['file']))
    new = [o for o in scene.objects if o not in before]
    bpy.context.view_layer.update()
    corners = [o.matrix_world @ Vector(c) for o in new if o.type == 'MESH' for c in o.bound_box]
    low = Vector((min(c[i] for c in corners) for i in range(3)))
    high = Vector((max(c[i] for c in corners) for i in range(3)))
    factor = model['fit'] / max(high - low)
    holder = bpy.data.objects.new('holder', None)
    inner = bpy.data.objects.new('centre', None)
    scene.collection.objects.link(holder)
    scene.collection.objects.link(inner)
    inner.parent = holder
    inner.scale = (factor,) * 3
    inner.location = -(low + high) / 2 * factor
    for o in new:
        if o.parent is None:
            o.parent = inner
    # Vession turns x, then y (up), then z; y-up becomes Blender's z-up.
    rx, ry, rz = (math.radians(a) for a in model['turn'])
    holder.rotation_mode = 'XZY'
    holder.rotation_euler = (rx, -rz, ry)
    holder.location = z_up(model['position'])

# The same HDRI (its equirectangular mapping agrees with Three.js after the axis change), and the same key light.
key = profile['key']
world = bpy.data.worlds.new('hdr')
scene.world = world
world.use_nodes = True
environment = world.node_tree.nodes.new('ShaderNodeTexEnvironment')
environment.image = bpy.data.images.load(os.path.join(surfaces_dir, profile['hdr']))
background = world.node_tree.nodes['Background']
world.node_tree.links.new(environment.outputs['Color'], background.inputs['Color'])
background.inputs['Strength'].default_value = key['fill']
sun = bpy.data.lights.new('key', 'SUN')
sun.energy = key['intensity']
sun.color = linear(int(key['color'][1:], 16))[:3]
sun.angle = math.radians(3)
lamp = bpy.data.objects.new('key', sun)
lamp.rotation_euler = z_up(key['direction']).to_track_quat('Z', 'Y').to_euler()
scene.collection.objects.link(lamp)

scene.render.engine = 'CYCLES'
preferences = bpy.context.preferences.addons['cycles'].preferences
device = 'CPU'
for kind in ('OPTIX', 'CUDA'):
    try:
        preferences.compute_device_type = kind
    except TypeError:
        continue
    preferences.get_devices()
    if any(d.type == kind for d in preferences.devices):
        for d in preferences.devices:
            d.use = d.type == kind
        scene.cycles.device = 'GPU'
        device = kind
        break
scene.cycles.samples = samples
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = 1920, 1080
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'OPEN_EXR'
scene.render.image_settings.color_depth = '16'
camera = bpy.data.cameras.new('camera')
camera.sensor_fit = 'VERTICAL'
eye = bpy.data.objects.new('camera', camera)
scene.collection.objects.link(eye)
scene.camera = eye

ACES_IN = np.array([[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]])
ACES_OUT = np.array([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]])


def tone_map(exr, png):
    loaded = bpy.data.images.load(exr)
    pixels = np.empty(loaded.size[0] * loaded.size[1] * 4, dtype=np.float32)
    loaded.pixels.foreach_get(pixels)
    pixels = pixels.reshape(-1, 4)
    alpha = np.clip(pixels[:, 3:4], 0, 1)
    colour = (pixels[:, :3] / np.maximum(alpha, 1e-6)) * (spec['exposure'] / 0.6)
    colour = colour @ ACES_IN.T
    colour = (colour * (colour + 0.0245786) - 0.000090537) / (colour * (0.983729 * colour + 0.4329510) + 0.238081)
    colour = np.clip(colour @ ACES_OUT.T, 0, 1)
    colour = np.where(colour <= 0.0031308, colour * 12.92, 1.055 * np.power(colour, 1 / 2.4) - 0.055)
    pixels[:, :3] = colour * alpha + (1 - alpha)  # over the white board
    pixels[:, 3] = 1
    out = bpy.data.images.new(os.path.basename(png), loaded.size[0], loaded.size[1], alpha=True)
    out.pixels.foreach_set(pixels.astype(np.float32).ravel())
    out.filepath_raw, out.file_format = png, 'PNG'
    out.save()


os.makedirs(out_dir, exist_ok=True)
report = {'blender': bpy.app.version_string, 'device': device, 'samples': samples, 'resolution': '1920x1080', 'seconds': {}}
for name, shot in spec['cameras'].items():
    eye.location = z_up(shot['eye'])
    eye.rotation_euler = (z_up(shot['eye']) - z_up(shot['target'])).to_track_quat('Z', 'Y').to_euler()
    camera.angle_y = math.radians(shot['fov'])
    scene.render.filepath = os.path.join(out_dir, f'cycles-{name}.exr')
    started = time.time()
    bpy.ops.render.render(write_still=True)
    report['seconds'][name] = round(time.time() - started, 1)
    tone_map(scene.render.filepath, os.path.join(out_dir, f'cycles-{name}.png'))
with open(os.path.join(out_dir, 'cycles-report.json'), 'w', encoding='utf-8') as handle:
    json.dump(report, handle, indent=1)
print('CYCLES', json.dumps(report))
