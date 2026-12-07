"""AD11: original procedural props and shells, built in Blender (offline authoring only).

  blender --background --factory-startup --python tools/environments/props.py -- <textures dir> <hdri dir> <out dir>

Coordinates below are glTF's (x right, y up, z towards the viewer), metres. Geometry is original; the only third-party
inputs are the CC0 Poly Haven maps named in sources.json.
"""
import math, os, random, sys

import bmesh
import bpy
from mathutils import Matrix, Vector

TEX, HDR, OUT = sys.argv[sys.argv.index("--") + 1:]
random.seed(11)
parts, mats = [], {}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    parts.clear()
    mats.clear()


def B(x, y, z):
    return Vector((x, -z, y))


def flat(name, rgb, rough=0.6, metal=0.0, alpha=1.0):
    if name not in mats:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        p = m.node_tree.nodes["Principled BSDF"]
        p.inputs["Base Color"].default_value = (*[(c / 255) ** 2.2 for c in rgb], 1)
        p.inputs["Roughness"].default_value = rough
        p.inputs["Metallic"].default_value = metal
        if alpha < 1:
            p.inputs["Alpha"].default_value = alpha
            m.surface_render_method = "BLENDED"
        mats[name] = m
    return mats[name]


def textured(tex, side):
    name = f"{tex}-{side}"
    if name not in mats:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        p = nt.nodes["Principled BSDF"]

        def image(kind, data):
            n = nt.nodes.new("ShaderNodeTexImage")
            n.image = bpy.data.images.load(os.path.join(TEX, str(side), f"{tex}_{kind}.jpg"))
            if data:
                n.image.colorspace_settings.name = "Non-Color"
            return n

        nt.links.new(image("diff", False).outputs["Color"], p.inputs["Base Color"])
        normal = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(image("nor_gl", True).outputs["Color"], normal.inputs["Color"])
        nt.links.new(normal.outputs["Normal"], p.inputs["Normal"])
        split = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(image("arm", True).outputs["Color"], split.inputs["Color"])
        nt.links.new(split.outputs["Green"], p.inputs["Roughness"])
        nt.links.new(split.outputs["Blue"], p.inputs["Metallic"])
        mats[name] = m
    return mats[name]


def add(bm, mat, tile=1.0, bevel=0.0, smooth=False):
    """Finish a bmesh built in glTF coordinates: bevel, box-projected UVs in metres, material."""
    for v in bm.verts:
        v.co = B(*v.co)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES", profile=0.5)
    uv = bm.loops.layers.uv.new("UVMap")
    bm.normal_update()
    for f in bm.faces:
        n = f.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        a, b = [i for i in range(3) if i != axis]
        for loop in f.loops:
            loop[uv].uv = (loop.vert.co[a] / tile, loop.vert.co[b] / tile)
        f.smooth = smooth
    mesh = bpy.data.meshes.new("m")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new("o", mesh)
    bpy.context.collection.objects.link(obj)
    parts.append(obj)


def box(size, at, mat, bevel=0.006, tile=1.0, yaw=0.0, roll=0.0, pitch=0.0):
    bm = bmesh.new()
    turn = Matrix.Rotation(yaw, 3, "Y") @ Matrix.Rotation(pitch, 3, "X") @ Matrix.Rotation(roll, 3, "Z")
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = turn @ Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])) + Vector(at)
    add(bm, mat, tile, min(bevel, min(size) * 0.3))


def tube(r, length, at, mat, axis="y", top=None, sides=20, bevel=0.004, tile=1.0, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r, radius2=r if top is None else top, depth=length)
    turn = {"y": Matrix.Rotation(-math.pi / 2, 3, "X"), "x": Matrix.Rotation(math.pi / 2, 3, "Y"), "z": Matrix.Identity(3)}[axis]
    for v in bm.verts:
        v.co = turn @ v.co + Vector(at)
    add(bm, mat, tile, bevel, False)
    if smooth:
        for p in parts[-1].data.polygons:
            p.use_smooth = len(p.vertices) == 4


def blob(r, at, mat, squash=1.0, jitter=0.18):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=r)
    for v in bm.verts:
        k = 1 + random.uniform(-jitter, jitter)
        v.co = Vector((v.co.x * k, v.co.y * k * squash, v.co.z * k)) + Vector(at)
    add(bm, mat)


def profile(points, width, mat, bevel=0.06):
    """Extrude a side outline [(z, y), ...] across x."""
    bm = bmesh.new()
    face = bm.faces.new([bm.verts.new((-width / 2, y, z)) for z, y in points])
    out = bmesh.ops.extrude_face_region(bm, geom=[face])
    for v in [e for e in out["geom"] if isinstance(e, bmesh.types.BMVert)]:
        v.co.x += width
    add(bm, mat, 1.0, bevel)


def export(name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    bpy.context.view_layer.objects.active.name = name
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name + ".glb"), export_format="GLB", use_selection=True,
                              export_image_format="AUTO", export_animations=False, export_apply=True, export_yup=True)


# ---------- shared colours ----------
def steel():
    return flat("steel", (150, 156, 164), 0.35, 0.9)


def dark():
    return flat("dark", (38, 40, 44), 0.55, 0.3)


# ---------- reusable props ----------
def table(s, side):
    wood = textured("wood_table_001", side)
    box((1.4, 0.06, 0.8), (0, 0.74, 0), wood, 0.012, 1.4)
    for x in (-0.62, 0.62):
        for z in (-0.32, 0.32):
            box((0.07, 0.71, 0.07), (x, 0.355, z), wood, 0.008, 1.4)
    box((1.2, 0.08, 0.03), (0, 0.67, -0.32), wood)
    tube(0.045, 0.1, (0.35, 0.82, 0.1), flat("mug", (190, 70, 50), 0.3))
    box((0.3, 0.025, 0.22), (-0.3, 0.783, 0.05), flat("book", (40, 80, 130), 0.7), 0.004, yaw=0.3)


def chair(s, side):
    wood = textured("wood_table_001", side)
    box((0.45, 0.05, 0.45), (0, 0.46, 0), wood, 0.012)
    for x in (-0.19, 0.19):
        box((0.045, 0.45, 0.045), (x, 0.225, 0.19), wood)
        box((0.045, 0.92, 0.045), (x, 0.46, -0.19), wood)
    box((0.43, 0.2, 0.03), (0, 0.8, -0.19), wood, 0.01)


def crate(s, side):
    wood = textured("wood_table_001", side)
    box((0.56, 0.56, 0.56), (0, 0.3, 0), wood, 0.008, 0.8)
    trim = flat("trim", (96, 66, 38), 0.8)
    for y in (0.04, 0.56):
        for z in (-0.29, 0.29):
            box((0.62, 0.07, 0.04), (0, y, z), trim)
        for x in (-0.29, 0.29):
            box((0.04, 0.07, 0.62), (x, y, 0), trim)
    for z in (-0.29, 0.29):
        box((0.05, 0.7, 0.025), (0, 0.3, z), trim, roll=math.pi / 4.2)


def barrel(s, side):
    paint = flat("barrel", (35, 90, 150), 0.4, 0.5)
    tube(0.29, 0.88, (0, 0.44, 0), paint, sides=28, bevel=0.01)
    for y in (0.02, 0.3, 0.58, 0.86):
        tube(0.302, 0.03, (0, y, 0), steel(), sides=28)
    tube(0.05, 0.03, (0.12, 0.89, 0.05), dark())


def bench(s, side):
    wood = textured("wood_table_001", side)
    for i in range(3):
        box((1.6, 0.04, 0.11), (0, 0.46, -0.13 + i * 0.13), wood, 0.008)
    for i in range(2):
        box((1.6, 0.1, 0.03), (0, 0.68 + i * 0.16, -0.24), wood, 0.008)
    for x in (-0.68, 0.68):
        box((0.06, 0.46, 0.42), (x, 0.23, 0), dark())
        box((0.05, 0.5, 0.05), (x, 0.68, -0.22), dark())


# ---------- room ----------
def room_shell(s, side):
    floor, wall = textured("wood_floor", s), textured("painted_plaster_wall", s)
    box((6, 0.1, 5), (0, -0.05, 0), floor, 0, 2.0)
    box((6, 2.8, 0.12), (0, 1.4, -2.56), wall, 0, 2.5)
    box((0.12, 2.8, 5), (-3.06, 1.4, 0), wall, 0, 2.5)
    white = flat("white", (235, 232, 224), 0.5)
    box((6, 0.09, 0.025), (0, 0.045, -2.48), white)
    box((0.025, 0.09, 5), (-2.99, 0.045, 0), white)
    glass = flat("glass", (170, 205, 235), 0.05, 0.0, 0.45)
    box((1.5, 1.1, 0.02), (0.9, 1.6, -2.49), glass, 0)
    for x in (0.15, 0.9, 1.65):
        box((0.06, 1.18, 0.07), (x, 1.6, -2.48), white)
    for y in (1.03, 2.17):
        box((1.58, 0.06, 0.07), (0.9, y, -2.48), white)
    box((0.04, 2.1, 0.95), (-2.98, 1.05, 1.2), flat("door", (140, 92, 54), 0.55))
    tube(0.025, 0.07, (-2.93, 1.0, 0.85), steel(), axis="x")
    box((2.6, 0.012, 1.8), (-0.4, 0.007, -0.1), flat("rug", (120, 44, 52), 0.95), 0.004)
    box((2.3, 0.014, 1.5), (-0.4, 0.009, -0.1), flat("rug-in", (205, 180, 140), 0.95), 0.004)
    box((0.7, 0.5, 0.03), (-1.4, 1.75, -2.48), dark())
    box((0.62, 0.42, 0.02), (-1.4, 1.75, -2.46), flat("art", (80, 130, 150), 0.7), 0)


def sofa(s, side):
    cloth = flat("sofa", (62, 98, 112), 0.95)
    box((2.0, 0.24, 0.85), (0, 0.24, 0), cloth, 0.05)
    box((2.0, 0.62, 0.2), (0, 0.62, -0.36), cloth, 0.07, pitch=-0.12)
    for x in (-1.04, 1.04):
        box((0.2, 0.5, 0.88), (x, 0.4, 0), cloth, 0.07)
    for x in (-0.47, 0.47):
        box((0.9, 0.16, 0.66), (x, 0.43, 0.07), cloth, 0.06)
        box((0.82, 0.38, 0.14), (x, 0.68, -0.22), flat("cushion", (214, 166, 82), 0.95), 0.06, pitch=-0.18)
    for x in (-0.95, 0.95):
        for z in (-0.34, 0.34):
            tube(0.03, 0.12, (x, 0.06, z), dark())


def bookshelf(s, side):
    wood = textured("wood_table_001", side)
    for x in (-0.55, 0.55):
        box((0.04, 1.9, 0.32), (x, 0.95, 0), wood)
    colours = [(150, 40, 40), (40, 90, 60), (40, 60, 120), (200, 160, 60), (90, 50, 110), (220, 220, 205)]
    for level in range(5):
        y = 0.08 + level * 0.44
        box((1.14, 0.035, 0.32), (0, y, 0), wood)
        x = -0.5
        while level < 4 and x < 0.46:
            w, h = random.uniform(0.03, 0.07), random.uniform(0.24, 0.36)
            if random.random() < 0.85:
                c = random.choice(colours)
                box((w, h, 0.22), (x + w / 2, y + 0.018 + h / 2, 0.02), flat("b%d%d%d" % c, c, 0.7), 0.003)
            x += w + 0.004


def floor_lamp(s, side):
    tube(0.18, 0.03, (0, 0.015, 0), dark())
    tube(0.015, 1.45, (0, 0.74, 0), steel())
    tube(0.24, 0.3, (0, 1.55, 0), flat("shade", (240, 222, 180), 0.8), top=0.15)


# ---------- workshop / laboratory ----------
def workshop_shell(s, side):
    concrete, wall, metal = textured("concrete_floor_worn_001", s), textured("painted_plaster_wall", s), textured("metal_plate", s)
    box((8, 0.12, 6), (0, -0.06, 0), concrete, 0, 3.0)
    box((8, 3.4, 0.14), (0, 1.7, -3.07), wall, 0, 3.0)
    box((0.14, 3.4, 6), (-4.07, 1.7, 0), wall, 0, 3.0)
    for x in (-3.85, 0, 3.85):
        box((0.16, 3.4, 0.16), (x, 1.7, -2.9), metal, 0.008, 1.0)
    box((8, 0.2, 0.12), (0, 3.2, -2.9), metal, 0.008, 1.0)
    yellow = flat("safety", (230, 175, 20), 0.5)
    for z in (-0.9, 1.5):
        box((5.2, 0.004, 0.08), (0.2, 0.003, z), yellow, 0)
    tube(0.07, 7.8, (0, 2.85, -2.85), steel(), axis="x")
    tube(0.05, 7.8, (0, 2.62, -2.88), flat("pipe-red", (170, 40, 35), 0.4, 0.6), axis="x")
    for x in (1.4, 2.6):
        box((0.9, 0.8, 0.04), (x, 1.95, -2.97), flat("board", (176, 142, 100), 0.9))
        for i in range(4):
            tube(0.016, 0.42 - i * 0.05, (x - 0.3 + i * 0.2, 1.95, -2.92), steel())
            box((0.1, 0.07, 0.04), (x - 0.3 + i * 0.2, 2.18 - i * 0.025, -2.92), dark())


def workbench(s, side):
    metal, wood = textured("metal_plate", side), textured("wood_table_001", side)
    box((2.0, 0.07, 0.8), (0, 0.9, 0), wood, 0.01, 1.4)
    for x in (-0.92, 0.92):
        for z in (-0.33, 0.33):
            box((0.07, 0.87, 0.07), (x, 0.435, z), metal)
    box((1.84, 0.04, 0.66), (0, 0.25, 0), metal)
    box((0.22, 0.1, 0.16), (0.68, 0.985, 0.2), flat("vice", (40, 80, 130), 0.4, 0.7), 0.015)
    tube(0.012, 0.3, (0.68, 0.99, 0.36), steel(), axis="x")
    box((0.5, 0.24, 0.26), (-0.55, 1.055, -0.12), flat("toolbox", (178, 38, 30), 0.35, 0.4), 0.02)
    tube(0.012, 0.34, (-0.55, 1.2, -0.12), dark(), axis="x")


def lathe(s, side):
    body, metal = flat("machine", (58, 110, 100), 0.4, 0.5), textured("metal_plate", side)
    for x in (-0.7, 0.7):
        box((0.35, 0.75, 0.55), (x, 0.375, 0), body, 0.03)
    box((1.9, 0.18, 0.42), (0, 0.84, 0), metal, 0.015)
    box((0.45, 0.45, 0.46), (-0.68, 1.15, 0), body, 0.05)
    tube(0.15, 0.12, (-0.38, 1.15, 0), steel(), axis="x", sides=32)
    tube(0.05, 0.7, (0.05, 1.15, 0), steel(), axis="x")
    box((0.22, 0.26, 0.3), (0.62, 1.05, 0), body, 0.03)
    tube(0.035, 0.28, (0.44, 1.15, 0), steel(), axis="x")
    box((0.2, 0.12, 0.34), (0.1, 0.99, 0.08), dark(), 0.012)
    for x in (0.0, 0.2):
        tube(0.07, 0.025, (x, 0.9, 0.29), dark(), axis="z")


def rack(s, side):
    metal = textured("metal_plate", side)
    for x in (-0.75, 0.75):
        for z in (-0.28, 0.28):
            box((0.05, 2.1, 0.05), (x, 1.05, z), flat("upright", (35, 70, 140), 0.4, 0.6))
    for level in range(4):
        y = 0.15 + level * 0.6
        box((1.55, 0.035, 0.62), (0, y, 0), metal)
        if level < 3:
            for i in range(3):
                if random.random() < 0.8:
                    c = random.choice([(180, 140, 90), (90, 100, 112), (190, 60, 45)])
                    box((0.4, random.uniform(0.2, 0.38), 0.45), (-0.5 + i * 0.5, y + 0.19, 0), flat("bin%d%d%d" % c, c, 0.75), 0.015)


# ---------- street ----------
def street_ground(s, side):
    asphalt, pavers, grass = textured("asphalt_02", s), textured("concrete_pavers", s), textured("aerial_grass_rock", s)
    box((7, 0.1, 40), (0, -0.05, 0), asphalt, 0, 4.0)
    for sign in (-1, 1):
        box((2.5, 0.2, 40), (sign * 4.75, 0.0, 0), pavers, 0.015, 2.0)
        box((6, 0.1, 40), (sign * 9, -0.01, 0), grass, 0, 5.0)
    white = flat("marking", (232, 232, 224), 0.7)
    for i in range(13):
        box((0.14, 0.006, 1.6), (0, 0.004, -18 + i * 3), white, 0)
    for x in (-3.2, 3.2):
        box((0.1, 0.006, 40), (x, 0.004, 0), white, 0)


def building(wall_rgb, floors):
    def make(s, side):
        wall = flat("wall%d%d%d" % wall_rgb, wall_rgb, 0.85)
        trim, glass = flat("btrim", (226, 220, 206), 0.7), flat("bglass", (45, 70, 96), 0.08, 0.7)
        h = floors * 3.0
        box((4, h, 5), (0, h / 2, 0), wall, 0.03)
        box((4.3, 0.2, 5.3), (0, h + 0.1, 0), trim, 0.03)
        for f in range(floors):
            y = 1.6 + f * 3.0
            for z in (-1.5, 0, 1.5):
                if f == 0 and z == 0:
                    box((0.1, 2.3, 1.0), (2.01, 1.15, 0), flat("bdoor", (90, 52, 34), 0.5))
                    continue
                for x in (-2.01, 2.01):
                    box((0.06, 1.35, 1.0), (x, y, z), trim, 0.01)
                    box((0.08, 1.2, 0.86), (x, y, z), glass, 0.004)
            for x in (-1.0, 1.0):
                box((0.9, 1.35, 0.06), (x, y, 2.51), trim, 0.01)
                box((0.76, 1.2, 0.08), (x, y, 2.51), glass, 0.004)
    return make


def street_lamp(s, side):
    tube(0.12, 0.25, (0, 0.125, 0), dark())
    tube(0.055, 4.2, (0, 2.1, 0), dark(), top=0.04)
    box((0.9, 0.06, 0.06), (0.42, 4.2, 0), dark())
    box((0.42, 0.12, 0.24), (0.85, 4.15, 0), dark(), 0.04)
    box((0.34, 0.03, 0.18), (0.85, 4.08, 0), flat("bulb", (255, 238, 190), 0.3), 0.01)


def tree(s, side):
    tube(0.16, 1.8, (0, 0.9, 0), flat("trunk", (92, 66, 44), 0.95), top=0.1, sides=10)
    for at, r, c in [((0, 2.6, 0), 1.0, (62, 112, 48)), ((0.55, 2.2, 0.2), 0.65, (78, 128, 52)), ((-0.55, 2.35, -0.15), 0.7, (52, 98, 44)), ((0.05, 3.3, 0.1), 0.65, (88, 136, 58))]:
        blob(r, at, flat("leaf%d" % c[1], c, 0.95), 0.85)


def car_body(s, side):
    paint, glass = flat("paint", (186, 34, 36), 0.22, 0.55), flat("cglass", (40, 62, 80), 0.05, 0.6)
    profile([(-2.0, 0.34), (-2.04, 0.84), (-1.55, 0.94), (0.75, 0.94), (1.55, 0.84), (2.04, 0.68), (2.02, 0.34)], 1.72, paint, 0.09)
    profile([(-1.45, 0.9), (-0.95, 1.42), (0.3, 1.45), (1.02, 0.9)], 1.52, glass, 0.05)
    box((1.54, 0.08, 1.35), (0, 1.455, -0.3), paint, 0.035)
    for x in (-0.765, 0.765):
        box((0.04, 0.54, 0.09), (x, 1.17, -0.25), paint)
    for x in (-0.58, 0.58):
        box((0.34, 0.13, 0.05), (x, 0.67, 2.05), flat("head", (255, 246, 214), 0.15, 0.2), 0.015)
        box((0.34, 0.13, 0.05), (x, 0.72, -2.05), flat("tail", (230, 20, 20), 0.25), 0.015)
        box((0.16, 0.1, 0.2), (x * 1.62, 0.99, 0.72), paint, 0.03)
    box((0.8, 0.18, 0.05), (0, 0.52, 2.04), dark(), 0.015)
    box((1.76, 0.14, 4.06), (0, 0.33, 0), dark(), 0.05)


def wheel(s, side):
    tyre, rim = flat("tyre", (22, 22, 24), 0.92), flat("rim", (196, 200, 206), 0.25, 1.0)
    tube(0.34, 0.24, (0, 0, 0), tyre, axis="x", sides=40, bevel=0.05)
    tube(0.225, 0.25, (0, 0, 0), rim, axis="x", sides=32)
    tube(0.17, 0.256, (0, 0, 0), dark(), axis="x", sides=32)
    for i in range(5):
        a = i * math.tau / 5
        box((0.262, 0.38, 0.05), (0, 0, 0), rim, 0.01, pitch=a) if i < 3 else None
    tube(0.06, 0.28, (0, 0, 0), rim, axis="x")


PROPS = {
    "table": table, "chair": chair, "crate": crate, "barrel": barrel, "bench": bench,
    "room-shell": room_shell, "sofa": sofa, "bookshelf": bookshelf, "floor-lamp": floor_lamp,
    "workshop-shell": workshop_shell, "workbench": workbench, "lathe": lathe, "rack": rack,
    "street-ground": street_ground, "building-brick": building((168, 96, 70), 2), "building-cream": building((214, 192, 150), 3),
    "street-lamp": street_lamp, "tree": tree, "car-body": car_body, "wheel": wheel,
}

SIZES = sorted(int(d) for d in os.listdir(TEX))
SHELL_SIDE, PROP_SIDE = SIZES[-1], SIZES[0]
only = os.environ.get("PROP_SIDE")
if only:
    PROP_SIDE = int(only)
for name, make in PROPS.items():
    reset()
    random.seed(name)
    make(SHELL_SIDE, PROP_SIDE)
    export(name)

# Sky pictures: the HDRI tone-mapped to an 8-bit equirectangular JPEG (the lesson format carries no HDR image).
reset()
for file in sorted(os.listdir(HDR)):
    image = bpy.data.images.load(os.path.join(HDR, file))
    image.scale(1024, 512)
    scene = bpy.context.scene
    scene.view_settings.view_transform = "AgX"
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 82
    image.save_render(os.path.join(OUT, "sky-" + file.rsplit(".", 1)[0] + ".jpg"), scene=scene)
print("AD11 props built:", len(PROPS))
