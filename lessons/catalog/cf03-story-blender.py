"""CF03 story clip (derived from cf03-maya-blender.py): the 30 s room acting, then she turns, leaves the room, walks the garden path
holding the notebook to her chest, sets it on the picnic table and rests her hands. One clip, one rig, one notebook.
CF02 Maya: asset preparation in Blender (owner-approved; not a Vession renderer).
    blender -b --factory-startup -P lessons/catalog/cf02-maya-blender.py -- local/cf02/assets-src local/cf02/maya

From the CC0 VRoid sample "Sendagaya Shino" and the CC0 Quaternius walk it writes one clip-bearing GLB (walk in, turn, search,
notice, reach, grasp a notebook, lift it, relief) and renders front, three-quarter and side views of the same model.
All poses are solved here, per frame, so playback needs no IK.
"""
import json
import math
import os
import struct
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector

args = sys.argv[sys.argv.index('--') + 1:]
src, out = os.path.abspath(args[0]), os.path.abspath(args[1])
os.makedirs(out, exist_ok=True)
FPS, SECONDS = 30, 66.0
FRAMES = int(FPS * SECONDS)
# Where she works (Blender, Z up; she faces -Y). The room puts a desk top at this height.
TOP = 0.76
YARD = json.load(open(os.path.join(os.path.dirname(out), 'yard.json')))
BOOK = Vector((-0.14, 0.10, TOP + 0.018))
STAND = Vector((0.02, 0.43, 0.0))
START = Vector((2.25, 0.52, 0.0))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS


def vrm_json(path):
    data = open(path, 'rb').read()
    length = struct.unpack('<I', data[12:16])[0]
    return json.loads(data[20:20 + length])


vrm_path = os.path.join(out, 'shino.glb')
open(vrm_path, 'wb').write(open(os.path.join(src, 'maya', 'Sendagaya_Shino.vrm'), 'rb').read())
meta = vrm_json(vrm_path)
human = {h['bone']: meta['nodes'][h['node']]['name'] for h in meta['extensions']['VRM']['humanoid']['humanBones']}
binds = {g['name']: g['binds'] for g in meta['extensions']['VRM']['blendShapeMaster']['blendShapeGroups']}


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def face_front(objects, armature):
    """Apply the importer's object transforms, then turn so that she faces -Y."""
    left, right = armature.data.bones, None
    del left, right
    roots = [o for o in objects if o.parent is None]
    bpy.context.view_layer.update()
    hips = next(b for b in armature.data.bones if b.name in (human.get('hips'), 'pelvis'))
    lhand = next(b for b in armature.data.bones if b.name in (human.get('leftHand'), 'hand_l'))
    # Facing -Y puts her left hand on +X.
    if (armature.matrix_world @ lhand.head_local).x < (armature.matrix_world @ hips.head_local).x:
        for o in roots:
            o.matrix_world = Matrix.Rotation(math.pi, 4, 'Z') @ o.matrix_world
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


# ---- the walk's source skeleton ----
source_objects = import_glb(os.path.join(src, 'quaternius_anim', 'ual', 'UAL1_Standard.glb'))
source = next(o for o in source_objects if o.type == 'ARMATURE')
face_front(source_objects, source)
actions = {a.name.split('|')[-1]: a for a in bpy.data.actions}


def action_named(prefix):
    return next(a for n, a in actions.items() if n.startswith(prefix))


def sample_source(action, seconds):
    """Armature-space rotation of every source bone at a time, and the pelvis position."""
    source.animation_data.action = action
    if hasattr(source.animation_data, 'action_slot') and len(action.slots):
        source.animation_data.action_slot = action.slots[0]
    start, end = action.frame_range
    frame = start + ((seconds * FPS) % max(1.0, end - start))
    scene.frame_set(int(frame), subframe=frame - int(frame))
    return {b.name: b.matrix.to_quaternion() for b in source.pose.bones}, source.pose.bones['pelvis'].head.copy()


reference, reference_hips = sample_source(action_named('A_TPose'), 0)
walk_samples = [sample_source(action_named('Walk_Loop'), f / FPS) for f in range(FRAMES + 1)]
idle_samples = [sample_source(action_named('Idle_Loop'), f / FPS) for f in range(FRAMES + 1)]
for o in source_objects:
    bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)

# ---- Maya ----
objects = import_glb(vrm_path)
rig = next(o for o in objects if o.type == 'ARMATURE')
face_front(objects, rig)
meshes = [o for o in rig.children_recursive if o.type == 'MESH']
for o in objects:
    if o.type == 'MESH' and o not in meshes:
        bpy.data.objects.remove(o, do_unlink=True)
bones = rig.data.bones
keep = set()
for name in human.values():
    bone = bones.get(name)
    while bone:
        keep.add(bone.name)
        bone = bone.parent


def kept_ancestor(bone):
    while bone.name not in keep:
        bone = bone.parent
    return bone.name


# Hair and skirt spring bones become part of the humanoid bone that carries them.
moved = {b.name: kept_ancestor(b) for b in bones if b.name not in keep}
for mesh in meshes:
    for old, new in moved.items():
        group = mesh.vertex_groups.get(old)
        if not group:
            continue
        target = mesh.vertex_groups.get(new) or mesh.vertex_groups.new(name=new)
        for v in mesh.data.vertices:
            for g in v.groups:
                if g.group == group.index and g.weight > 0:
                    target.add([v.index], g.weight, 'ADD')
        mesh.vertex_groups.remove(group)

HIPS = human['hips']
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
edit = rig.data.edit_bones
for name in moved:
    edit.remove(edit[name])
if edit[HIPS].parent is None:
    base = edit.new('root')
    base.head, base.tail = (0, 0, 0), (0, 0, 0.1)
    edit[HIPS].parent = base
prop = edit.new('prop')
prop.head, prop.tail = BOOK, BOOK + Vector((0, 0, 0.1))
top_bone = next(b for b in edit if b.parent is None and b.name != 'prop')
prop.parent = top_bone
shade = edit.new('shadow')
shade.head, shade.tail = (0, 0, 0.004), (0, 0, 0.104)
shade.parent = top_bone
bpy.ops.object.mode_set(mode='OBJECT')
bones = rig.data.bones
print('JOINTS', len(bones))

# Expressions: keep only the shape keys the story uses.
face = next(m for m in meshes if m.data.shape_keys)
keys = face.data.shape_keys.key_blocks
wanted = {name: [(b['index'] + 1, b['weight'] / 100) for b in binds[name]] for name in ('Joy', 'Sorrow', 'Surprised', 'Fun', 'Blink', *(args[2].split(',') if len(args) > 2 else ()))}
shapes = {name: [(keys[i].name, w) for i, w in value] for name, value in wanted.items()}
used = {k for value in shapes.values() for k, _ in value}
for mesh in meshes:
    if not mesh.data.shape_keys:
        continue
    for block in list(mesh.data.shape_keys.key_blocks)[1:][::-1]:
        if mesh is not face or block.name not in used:
            mesh.shape_key_remove(block)


def notebook():
    """A notebook with a cover, pages and a band, weighted wholly to the prop bone."""
    made = []

    def part(name, size, offset, colour):
        mesh = bpy.data.meshes.new(name)
        x, y, z = (s / 2 for s in size)
        points = [BOOK + offset + Vector((i * x, j * y, k * z)) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
        mesh.from_pydata(points, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
        material = bpy.data.materials.new(name)
        material.use_nodes = True
        shader = material.node_tree.nodes['Principled BSDF']
        shader.inputs['Base Color'].default_value = colour
        shader.inputs['Roughness'].default_value = 1
        mesh.materials.append(material)
        obj = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(obj)
        group = obj.vertex_groups.new(name='prop')
        group.add(range(8), 1.0, 'REPLACE')
        obj.parent = rig
        obj.modifiers.new('rig', 'ARMATURE').object = rig
        made.append(obj)

    part('book-cover', (0.19, 0.25, 0.034), Vector((0, 0, 0)), (0.045, 0.13, 0.36, 1))
    part('book-pages', (0.185, 0.253, 0.022), Vector((0.006, 0, 0)), (0.85, 0.8, 0.66, 1))
    part('book-band', (0.022, 0.256, 0.037), Vector((0.055, 0, 0)), (0.55, 0.05, 0.04, 1))
    return made


props = notebook()


def soft_shadow():
    """Flat rings of fading darkness under her feet: an unlit room cannot receive a live shadow."""
    made = []
    for i, (radius, alpha) in enumerate(((0.27, 0.07), (0.2, 0.09), (0.13, 0.11))):
        mesh = bpy.data.meshes.new(f'shade{i}')
        points = [(math.cos(a * math.pi / 16) * radius, math.sin(a * math.pi / 16) * radius * 0.8, 0.004 + i * 0.001) for a in range(32)]
        mesh.from_pydata(points, [], [list(range(32))])
        material = bpy.data.materials.new(f'shade{i}')
        material.use_nodes = True
        shader = material.node_tree.nodes['Principled BSDF']
        shader.inputs['Base Color'].default_value = (0.02, 0.01, 0.01, 1)
        shader.inputs['Alpha'].default_value = alpha
        material.surface_render_method = 'BLENDED'
        mesh.materials.append(material)
        obj = bpy.data.objects.new(f'shade{i}', mesh)
        scene.collection.objects.link(obj)
        obj.vertex_groups.new(name='shadow').add(range(32), 1.0, 'REPLACE')
        obj.parent = rig
        obj.modifiers.new('rig', 'ARMATURE').object = rig
        made.append(obj)
    return made


shades = soft_shadow()

# ---- forward kinematics in armature space ----
order = []


def visit(bone):
    order.append(bone.name)
    for child in bone.children:
        visit(child)


for bone in bones:
    if bone.parent is None:
        visit(bone)
rest_q = {b.name: b.matrix_local.to_quaternion() for b in bones}
rest_p = {b.name: b.head_local.copy() for b in bones}
parent = {b.name: (b.parent.name if b.parent else None) for b in bones}
SOURCE = {'hips': 'pelvis', 'spine': 'spine_01', 'chest': 'spine_02', 'upperChest': 'spine_03', 'neck': 'neck_01', 'head': 'Head'}
for side, s in (('left', 'l'), ('right', 'r')):
    SOURCE.update({f'{side}Shoulder': f'clavicle_{s}', f'{side}UpperArm': f'upperarm_{s}', f'{side}LowerArm': f'lowerarm_{s}', f'{side}Hand': f'hand_{s}',
                   f'{side}UpperLeg': f'thigh_{s}', f'{side}LowerLeg': f'calf_{s}', f'{side}Foot': f'foot_{s}', f'{side}Toes': f'ball_{s}'})
    for mine, theirs in (('Thumb', 'thumb'), ('Index', 'index'), ('Middle', 'middle'), ('Ring', 'ring'), ('Little', 'pinky')):
        for i, joint in enumerate(('Proximal', 'Intermediate', 'Distal')):
            SOURCE[f'{side}{mine}{joint}'] = f'{theirs}_0{i + 1}_{s}'
mine_to_source = {human[k]: v for k, v in SOURCE.items() if k in human and k != 'hips'}
mine_to_source[HIPS] = 'pelvis'
hip_scale = rest_p[HIPS].z / reference_hips.z


WARP = [(0, 3.1), (2.5, 4.4), (5.0, 4.9), (8.0, 5.55), (11.0, 5.9), (13.5, 7.2), (15.8, 8.7), (19.0, 9.6), (24.0, 10.4), (30.0, 12.0)]


def warp(film):
    for (a, ta), (b, tb) in zip(WARP, WARP[1:]):
        if film <= b:
            return ta + (tb - ta) * (film - a) / (b - a)
    return WARP[-1][1]


def unwarp(story):
    for (a, ta), (b, tb) in zip(WARP, WARP[1:]):
        if story <= tb:
            return a + (b - a) * (story - ta) / (tb - ta)
    return WARP[-1][0]


def smooth(t, a, b):
    u = max(0.0, min(1.0, (t - a) / (b - a)))
    return u * u * (3 - 2 * u)


ROOM_EXIT = 22.0      # film seconds: she turns toward the door
WALK0, WALK1 = 23.2, 43.0   # walks from the desk to the table
PLACE0, RELEASE, LETGO = 46.0, 49.6, 52.5
STAND_Y_END = 0.5
TABLE_STAND = Vector((YARD['tableEndX'] - 0.14, STAND_Y_END, 0.0))
BOOK_TABLE = Vector((YARD['tableEndX'] + 0.16, STAND_Y_END, YARD['tableTopY'] + 0.018))
CTX = {}


def story_time(film):
    return warp(min(film, 30.0))


def loco(film):
    """Ground position, heading and walk weight over the whole story."""
    if film < ROOM_EXIT:
        return STAND.copy(), 0.0, 0.0
    heading = math.pi / 2 * smooth(film, ROOM_EXIT, ROOM_EXIT + 1.2)
    D = TABLE_STAND.x - STAND.x
    a, d = 0.6, 1.4
    v = D / (WALK1 - WALK0 - (a + d) / 2)
    if film < WALK0:
        run, speed = 0.0, 0.0
    elif film < WALK0 + a:
        run, speed = 0.5 * v * (film - WALK0) ** 2 / a, v * (film - WALK0) / a
    elif film < WALK1 - d:
        run, speed = 0.5 * v * a + v * (film - WALK0 - a), v
    elif film < WALK1:
        run, speed = D - 0.5 * v * (WALK1 - film) ** 2 / d, v * (WALK1 - film) / d
    else:
        run, speed = D, 0.0
    ground = Vector((STAND.x + run, STAND.y + (STAND_Y_END - STAND.y) * min(1.0, run / D), 0.0))
    return ground, heading, min(1.0, speed / (0.6 * v))


def to_world(v):
    """A point given for her standing at the desk, carried with her body."""
    return CTX['ground'] + CTX['turn'] @ (v - Vector((STAND.x, STAND.y, 0.0)))


def blend(a, b, w):
    return a.slerp(b, w) if w > 0 else a


def pulse(t, *points):
    """Piecewise eased curve through (time, value) points."""
    if t <= points[0][0]:
        return points[0][1]
    for (a, va), (b, vb) in zip(points, points[1:]):
        if t <= b:
            return va + (vb - va) * smooth(t, a, b)
    return points[-1][1]


WALK_END, TURN_END = 2.5, 3.3
GRAB, LIFT = 7.2, 8.7
ARM = {'right': -1, 'left': 1}


def solve(frame, grabbed):
    """Pose of every bone at a frame: world rotations, head positions and basis rotations."""
    film = frame / FPS
    t = story_time(film)
    ground, heading, walking = loco(film)
    turn = Quaternion((0, 0, 1), heading)
    CTX['ground'], CTX['turn'], CTX['film'] = ground, turn, film
    letgo = 1 - smooth(film, RELEASE + 0.9, LETGO)
    walk, walk_hips = walk_samples[frame]
    idle, idle_hips = idle_samples[frame]
    lean = pulse(t, (5.9, 0), (6.9, math.radians(25)), (7.5, math.radians(25)), (8.6, 0))
    yaw_head = pulse(t, (3.1, 0), (3.8, math.radians(34)), (4.5, math.radians(34)), (5.0, math.radians(-30)), (5.7, math.radians(-12)), (6.2, math.radians(-8)),
                     (8.4, math.radians(-8)), (9.3, 0), (10.2, math.radians(6)))
    pitch_head = pulse(t, (3.1, 0), (3.9, math.radians(12)), (4.9, math.radians(16)), (5.6, math.radians(22)), (7.4, math.radians(20)), (8.8, math.radians(14)), (9.6, math.radians(-4)))
    tilt_head = pulse(t, (9.2, 0), (10.0, math.radians(9)))
    # looking down at the book while setting it down, then up and round the garden
    yaw_head += math.radians(26) * smooth(film, 57.5, 59.5) * (1 - smooth(film, 62.0, 64.0)) - math.radians(18) * smooth(film, 62.0, 64.0) * (1 - smooth(film, 65.0, 66.0))
    lean += math.radians(10) * smooth(film, PLACE0 - 0.5, RELEASE) * (1 - smooth(film, RELEASE + 0.8, LETGO + 0.6))
    pitch_head += math.radians(16) * smooth(film, 44.5, 46.5) * (1 - smooth(film, 50.5, 53.0)) - math.radians(8) * smooth(film, 56.5, 58.5)
    bob = (walk_hips - reference_hips) * hip_scale * walking + (idle_hips - reference_hips) * hip_scale * (1 - walking)
    world, place, basis = {}, {}, {}
    holds = {}
    for name in order:
        up = parent[name]
        rel = rest_q[up].inverted() @ rest_q[name] if up else rest_q[name]
        default = world[up] @ rel if up else rest_q[name]
        offset = rest_q[up].inverted() @ (rest_p[name] - rest_p[up]) if up else rest_p[name]
        place[name] = place[up] + world[up] @ offset if up else rest_p[name].copy()
        wanted_q = default
        theirs = mine_to_source.get(name)
        if theirs:
            a = walk[theirs] @ reference[theirs].inverted()
            b = idle[theirs] @ reference[theirs].inverted()
            moving = turn @ blend(b, a, walking) @ rest_q[name]
            wanted_q = moving
        if name == HIPS:
            place[name] = ground + Vector((0, 0, rest_p[HIPS].z)) + turn @ Vector((bob.x, bob.y, bob.z)) + Vector((0, 0, -0.012 * smooth(t, 5.9, 6.9) * (1 - smooth(t, 7.5, 8.6))))
        if name in (human.get('spine'), human.get('chest')):
            wanted_q = Quaternion(turn @ Vector((1, 0, 0)), lean * 0.5) @ wanted_q
        if name == human.get('neck') or name == human.get('head'):
            share = 0.4 if name == human.get('neck') else 0.6
            q = Quaternion((0, 0, 1), yaw_head * share) @ Quaternion(turn @ Vector((1, 0, 0)), pitch_head * share) @ Quaternion(turn @ Vector((0, 1, 0)), tilt_head * share)
            wanted_q = q @ wanted_q
        for side, sign in ARM.items():
            # How much of this arm is solved rather than taken from the clips.
            weight = (smooth(t, 5.9, 6.8) if side == 'right' else smooth(t, 7.4, 8.5)) * letgo
            if name == human[f'{side}UpperArm'] and weight > 0:
                elbow_rest = rest_p[human[f'{side}LowerArm']] - rest_p[name]
                wrist_rest = rest_p[human[f'{side}Hand']] - rest_p[human[f'{side}LowerArm']]
                a, b = elbow_rest.length, wrist_rest.length
                shoulder = place[name]
                target = goal(side, t, grabbed)
                reach = target - shoulder
                d = max(abs(a - b) + 0.01, min(a + b - 0.002, reach.length))
                along = reach.normalized()
                pole = turn @ Vector((sign * 0.7, 0.45, -0.55))
                pole = (pole - along * pole.dot(along)).normalized()
                cos = (a * a + d * d - b * b) / (2 * a * d)
                elbow = shoulder + along * (a * cos) + pole * (a * math.sqrt(max(0.0, 1 - cos * cos)))
                holds[side] = (elbow, shoulder + along * d, weight)
                now = (default @ rest_q[name].inverted()) @ elbow_rest
                solved = now.rotation_difference(elbow - shoulder) @ default
                wanted_q = blend(wanted_q, solved, weight)
            if name == human[f'{side}LowerArm'] and side in holds:
                elbow, wrist, weight = holds[side]
                wrist_rest = rest_p[human[f'{side}Hand']] - rest_p[name]
                now = (default @ rest_q[name].inverted()) @ wrist_rest
                solved = now.rotation_difference(wrist - place[name]) @ default
                wanted_q = blend(default, solved, weight) if weight >= 1 else blend(wanted_q, solved, weight)
            if name == human[f'{side}Hand'] and side in holds:
                weight = holds[side][2]
                # In the rest pose her fingers point out sideways with the palm down.
                rest_frame = basis_of(Vector((sign, 0, 0)), Vector((0, 0, -1)))
                chest = smooth(t, GRAB + 0.25, LIFT)
                fingers = turn @ Vector((0.12, -1, -0.12)).lerp(Vector((sign * -0.55, -0.7, 0.2)), chest).normalized()
                palm = turn @ Vector((0, 0, -1)).lerp(Vector((sign * -0.35, 0.15, 0.9)), chest).normalized()
                turned = (basis_of(fingers, palm) @ rest_frame.inverted()).to_quaternion()
                wanted_q = blend(wanted_q, turned @ rest_q[name], weight)
        for side, sign in ARM.items():
            for finger in ('Thumb', 'Index', 'Middle', 'Ring', 'Little'):
                for i, joint in enumerate(('Proximal', 'Intermediate', 'Distal')):
                    if name != human.get(f'{side}{finger}{joint}'):
                        continue
                    curl = pulse(t, (6.8, 8), (GRAB - 0.1, 14), (GRAB + 0.2, 34), (LIFT, 24)) if side == 'right' else pulse(t, (7.6, 8), (LIFT, 26))
                    if finger == 'Thumb':
                        curl *= 0.4
                    axis = Vector((sign, 0, 0)).cross(Vector((0, 0, -1))).normalized()
                    angle = math.radians(curl * (1.0 if i == 0 else 1.15))
                    local = rest_q[name].inverted() @ Quaternion(axis, angle) @ rest_q[name]
                    wanted_q = default @ local
        if name == 'prop':
            if grabbed is None or t < GRAB:
                wanted_q, place[name] = rest_q[name], BOOK.copy()
            else:
                hand = human['rightHand']
                chest = smooth(t, GRAB, LIFT)
                held_q = world[hand] @ grabbed[0] if hand in world else rest_q[name]
                held_p = place.get(hand, BOOK) + world.get(hand, Quaternion()) @ grabbed[1]
                # Settle between both hands, tipped towards her, as she brings it up.
                mid = to_world(CHEST)
                show = Quaternion((1, 0, 0), math.radians(58)) @ rest_q[name]
                wanted_q, place[name] = blend(held_q, show, chest), held_p.lerp(mid, chest)
                if film > PLACE0:
                    down = smooth(film, PLACE0, RELEASE)
                    wanted_q, place[name] = blend(wanted_q, rest_q[name], down), place[name].lerp(BOOK_TABLE, down)
        if name == 'shadow':
            wanted_q, place[name] = rest_q[name], Vector((place[HIPS].x, place[HIPS].y, 0.004))
        world[name] = wanted_q
        basis[name] = default.inverted() @ wanted_q
    return world, place, basis


def basis_of(forward, normal):
    y = forward.normalized()
    z = (normal - y * normal.dot(y)).normalized()
    return Matrix((y.cross(z), y, z)).transposed()


CHEST = Vector((0.02, STAND.y - 0.27, rest_p[human['chest']].z - 0.02))


def goal(side, t, grabbed):
    """Where each wrist should be."""
    film = CTX['film']
    down = smooth(film, PLACE0, RELEASE)
    if t >= LIFT and down > 0:
        carried = to_world(CHEST + Vector((-0.13, 0.035, -0.07))) if side == 'right' else to_world(CHEST + Vector((0.13, 0.035, -0.07)))
        side_off = CTX['turn'] @ Vector((-0.1 if side == 'right' else 0.1, 0.0, 0.0))
        onto = BOOK_TABLE + CTX['turn'] @ Vector((0.0, 0.0, 0.0)) + side_off + Vector((0, 0, 0.07))
        # hands sit on the sides of the notebook, one each: the near edge is toward her
        onto = onto + CTX['turn'] @ Vector((0.0, 0.0, 0.0))
        return carried.lerp(onto, down)
    if side == 'right':
        near = BOOK + Vector((-0.045, 0.11, 0.075))
        above = near + Vector((-0.02, 0.05, 0.16))
        grab = above.lerp(near, smooth(t, 6.4, GRAB))
        chest = to_world(CHEST + Vector((-0.13, 0.035, -0.07)))
        return grab.lerp(chest, smooth(t, GRAB + 0.2, LIFT))
    return to_world(CHEST + Vector((0.13, 0.035, -0.07)))


def reorder():
    """The hands must be solved before the prop that rides in them."""
    order.remove('prop')
    order.append('prop')


reorder()
_, grab_place, _ = solve(int(unwarp(GRAB) * FPS) - 1, None)
grab_world, grab_place, _ = solve(int(unwarp(GRAB) * FPS), None)
hand = human['rightHand']
grabbed = (grab_world[hand].inverted() @ rest_q['prop'], grab_world[hand].inverted() @ (BOOK - grab_place[hand]))
gap = (grab_place[hand] - goal('right', GRAB, None)).length

for bone in rig.pose.bones:
    bone.rotation_mode = 'QUATERNION'
rig.animation_data_create()
last = {}
for frame in range(FRAMES + 1):
    world, place, basis = solve(frame, grabbed)
    t = story_time(frame / FPS)
    film = frame / FPS
    for name in order:
        pose = rig.pose.bones[name]
        q = basis[name]
        if name in last and q.dot(last[name]) < 0:
            q.negate()
        last[name] = q.copy()
        pose.rotation_quaternion = q
        pose.keyframe_insert('rotation_quaternion', frame=frame)
        if name in (HIPS, 'prop', 'shadow'):
            up = parent[name]
            offset = rest_q[up].inverted() @ (rest_p[name] - rest_p[up]) if up else rest_p[name]
            default_p = (place[up] + world[up] @ offset) if up else rest_p[name]
            default_q = (world[up] @ rest_q[up].inverted() @ rest_q[name]) if up else rest_q[name]
            pose.location = default_q.inverted() @ (place[name] - default_p)
            pose.keyframe_insert('location', frame=frame)
    weights = {
        'Sorrow': pulse(t, (3.2, 0), (3.8, 0.85), (5.0, 0.85), (5.4, 0)),
        'Surprised': pulse(t, (5.1, 0), (5.4, 1.0), (6.1, 0.7), (6.6, 0)),
        'Fun': pulse(t, (7.4, 0), (8.2, 0.5), (9.0, 0.2), (9.4, 0)),
        'Joy': pulse(t, (8.8, 0), (9.5, 0.9), (12, 0.9)) * (1 - 0.55 * smooth(film, 30, 42)) + 0.25 * smooth(film, 52, 56),
        'Blink': max(0.0, *(1 - abs(t - c) / 0.1 for c in (1.3, 4.6, 7.9, 11.2, 15.9, 20.4, 24.8, 28.1, 32.6, 37.2, 41.5, 45.9, 50.8, 55.4, 60.1, 64.0))),
    }
    for name, parts in shapes.items():
        for key, scale in parts:
            keys[key].value = weights.get(name, 0.0) * scale  # extra faces stay at rest for later recipes
            keys[key].keyframe_insert('value', frame=frame)
scene.frame_start, scene.frame_end = 0, FRAMES

# ---- export: her, the notebook and one clip ----
pass
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
for mesh in meshes + props + shades:
    mesh.select_set(True)
scene.frame_set(0)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'maya-raw.glb'), export_format='GLB', use_selection=True, export_animations=True,
                          export_animation_mode='SCENE', export_force_sampling=True, export_morph=True, export_morph_normal=False,
                          export_yup=True, export_skins=True, export_extras=False)
height = max((m.matrix_world @ Vector(c)).z for m in meshes for c in m.bound_box)
print('YARDFACTS', json.dumps({'tableStand': list(TABLE_STAND), 'bookTable': list(BOOK_TABLE)}))
print('MAYA', json.dumps({'joints': len(bones), 'height': height, 'wristGapAtGrab': gap, 'frames': FRAMES, 'graspFilmSeconds': unwarp(GRAB), 'liftFilmSeconds': unwarp(LIFT)}))
