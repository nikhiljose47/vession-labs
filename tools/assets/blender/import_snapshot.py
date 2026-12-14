# Trusted, checked-in Blender importer for the Vession render snapshot (schema vession.render-snapshot, version 1).
# Started ONLY by tools/assets/blender-render.mjs with a fixed argument array and --factory-startup --disable-autoexec.
# It reads one validated JSON job spec (path after "--") and renders PNG frames. It never executes lesson data and opens no URLs.
# Conventions: Vession is metre, +Y up, right-handed, column-major 4x4 (world = parent * local). Blender is +Z up, so one fixed basis
# change C: (x, y, z) -> (x, -z, y) is applied EXACTLY ONCE to every world matrix, the camera and the HDRI-free lights.
# Imported GLB content is already converted by Blender's glTF importer (Y-up -> Z-up), so a model's empty gets C*M*C^-1.
import bpy, json, math, os, sys
from mathutils import Matrix, Vector, Quaternion

spec = json.load(open(sys.argv[sys.argv.index('--') + 1], 'r', encoding='utf-8'))
snap = spec['snapshot']; out_dir = spec['outDir']; W, H, FPS = spec['width'], spec['height'], spec['fps']
engine = spec['engine']; samples = spec['samples']; look = spec['look']; surfaces = spec.get('surfaces')
only = spec.get('frames')  # optional list of output frame numbers (stills / strips)

C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
Ci = C.inverted()
def mat(m): return Matrix(((m[0], m[4], m[8], m[12]), (m[1], m[5], m[9], m[13]), (m[2], m[6], m[10], m[14]), (m[3], m[7], m[11], m[15])))
def fail(msg): print('VESSION_FAIL ' + msg); sys.exit(3)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.fps = FPS
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'; sc.render.image_settings.color_depth = '8'
sc.view_settings.view_transform = 'Standard' if look == 'studio' else 'AgX'
sc.view_settings.look = 'None'; sc.view_settings.exposure = spec.get('exposure', 0.0)
sc.render.film_transparent = False
ok_engine = False
if engine == 'CYCLES':
    sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.cycles.device = 'CPU'; ok_engine = True
else:
    for name in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try: sc.render.engine = name; ok_engine = True; break
        except TypeError: pass
    if ok_engine:
        sc.eevee.taa_render_samples = samples
        for attr, val in (('use_raytracing', True), ('use_shadows', True)):
            if hasattr(sc.eevee, attr): setattr(sc.eevee, attr, val)
if not ok_engine: fail('render engine ' + engine + ' not available in this Blender')

# ---- world: lighting from the approved HDRI (never seen by the camera in 'studio'), plain background otherwise ------------------
wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True
nt = wd.node_tree; nt.nodes.clear()
outn = nt.nodes.new('ShaderNodeOutputWorld'); bg_env = nt.nodes.new('ShaderNodeBackground'); bg_cam = nt.nodes.new('ShaderNodeBackground')
_c = 2.0 ** (-spec.get('exposure', 0.0)); bg_cam.inputs['Color'].default_value = (_c, _c, _c, 1) if look == 'studio' else (0.55, 0.6, 0.66, 1)
lp = nt.nodes.new('ShaderNodeLightPath'); mix = nt.nodes.new('ShaderNodeMixShader')
hdr = spec.get('hdri')
if hdr:
    if not os.path.isfile(hdr): fail('HDRI file missing: ' + hdr)
    env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(hdr)
    if look == 'studio':  # neutral technical studio: keep the HDRI's shape and reflections but remove its blue cast
        hs = nt.nodes.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = 0.15
        nt.links.new(env.outputs['Color'], hs.inputs['Color']); nt.links.new(hs.outputs['Color'], bg_env.inputs['Color'])
    else: nt.links.new(env.outputs['Color'], bg_env.inputs['Color'])
else: bg_env.inputs['Color'].default_value = (0.8, 0.8, 0.8, 1)
bg_env.inputs['Strength'].default_value = spec.get('hdriStrength', 1.0)
if look == 'studio':
    nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs['Fac']); nt.links.new(bg_env.outputs['Background'], mix.inputs[1]); nt.links.new(bg_cam.outputs['Background'], mix.inputs[2]); nt.links.new(mix.outputs['Shader'], outn.inputs['Surface'])
else:
    nt.links.new(bg_env.outputs['Background'], outn.inputs['Surface'])

# ---- scene objects ----------------------------------------------------------------------------------------------------------
frames = snap['frames']
if not frames: fail('snapshot has no frames')
objects = {}  # id -> dict(empty, content)
def principled(name, rgb, rough, metal):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    lin = lambda v: (v / 255) ** 2.2  # sRGB-ish to linear, as three.js does for colour inputs
    b.inputs['Base Color'].default_value = (lin((rgb >> 16) & 255), lin((rgb >> 8) & 255), lin(rgb & 255), 1)
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m, b
def metal_maps(m, b, size):
    s = surfaces
    if not s: return
    tex = m.node_tree.nodes.new('ShaderNodeTexCoord'); mp = m.node_tree.nodes.new('ShaderNodeMapping')
    k = 1.0 / float(s.get('metres', 0.5)); mp.inputs['Scale'].default_value = (k, k, k)
    m.node_tree.links.new(tex.outputs['Object'], mp.inputs['Vector'])
    def img(path, nonc):
        n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(path); n.projection = 'BOX'; n.projection_blend = 0.2
        if nonc: n.image.colorspace_settings.name = 'Non-Color'
        m.node_tree.links.new(mp.outputs['Vector'], n.inputs['Vector']); return n
    if s.get('normal'):
        nm = m.node_tree.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 1.0
        m.node_tree.links.new(img(s['normal'], True).outputs['Color'], nm.inputs['Color']); m.node_tree.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    if s.get('arm'):
        sp = m.node_tree.nodes.new('ShaderNodeSeparateColor'); m.node_tree.links.new(img(s['arm'], True).outputs['Color'], sp.inputs['Color'])
        m.node_tree.links.new(sp.outputs['Green'], b.inputs['Roughness']); m.node_tree.links.new(sp.outputs['Blue'], b.inputs['Metallic'])
def fcurves_of(act):
    if hasattr(act, 'fcurves') and not hasattr(act, 'layers'): return list(act.fcurves)
    out = []
    for ly in getattr(act, 'layers', []):
        for stp in ly.strips:
            for cb in getattr(stp, 'channelbags', []): out += list(cb.fcurves)
    if not out and hasattr(act, 'fcurves'): out = list(act.fcurves)
    return out
def pose_action(ob, act, frame):
    n = 0
    for fc in fcurves_of(act):
        try:
            prefix, _, prop = fc.data_path.rpartition('.')
            owner = ob.path_resolve(prefix) if prefix else ob
            val = fc.evaluate(frame)
            cur = getattr(owner, prop)
            if hasattr(cur, '__len__'): cur[fc.array_index] = val; setattr(owner, prop, cur)
            else: setattr(owner, prop, val)
            n += 1
        except Exception: pass
    return n
fit_info = []
for o in frames[0]['objects']:
    ob_id = o['id']; gen = o['generator']; e = bpy.data.objects.new('v%s' % ob_id, None); sc.collection.objects.link(e)
    if gen == 2:  # BOX, params in micrometres
        w, h, d = (p / 1e6 for p in o['params'][:3])
        bpy.ops.mesh.primitive_cube_add(size=1); c = bpy.context.active_object; c.scale = (w, d, h); bpy.ops.object.transform_apply(scale=True); c.parent = e
        mt = o.get('material') or {'preset': 0, 'rgb': 0xcccccc, 'roughness': 800, 'metalness': 0}
        m, b = principled('m%s' % ob_id, mt['rgb'], mt['roughness'] / 1000, mt['metalness'] / 1000)
        if mt['preset'] == 3: metal_maps(m, b, (w, h, d))
        c.data.materials.append(m)
        objects[ob_id] = {'e': e}
    elif gen == 12:  # MODEL: pinned GLB, fitted to params[1] micrometres (largest extent) and centred, as the native renderer does
        a = snap['assets'][o['assetIndex'] - 1]
        if not a.get('resolved') or not a['resolved'].get('digestVerified'): fail('asset %s is not resolved with a verified digest' % o['assetIndex'])
        if not (a.get('pinned') and a['pinned'].get('state') == 'approved') and not spec.get('allowUnapproved'): fail('asset %s is not approved' % o['assetIndex'])
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(spec['assetsDir'], a['sha256']))
        new = [x for x in bpy.data.objects if x not in before]
        bpy.context.view_layer.update()  # armature/parent scales must be evaluated before world-space extents are read
        shapes = {pb.custom_shape for x in new if x.type == 'ARMATURE' for pb in x.pose.bones if pb.custom_shape}  # the importer's bone-display helper meshes are not part of the model
        for x in shapes: x.hide_render = True; x.hide_viewport = True
        meshes = [x for x in new if x.type == 'MESH' and x not in shapes]
        if not meshes: fail('GLB of asset %s has no mesh' % o['assetIndex'])
        pts = [x.matrix_world @ Vector(v) for x in meshes for v in x.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))); hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        ext = max(hi - lo); s = (o['params'][1] / 1e6) / ext; ctr = (lo + hi) / 2
        fit = bpy.data.objects.new('fit%s' % ob_id, None); sc.collection.objects.link(fit); fit.parent = e; fit.scale = (s, s, s); fit.location = -ctr * s
        for x in new:
            if x.parent is None: x.parent = fit
        anim = []
        for x in new:  # remember each imported action by clip name, then detach so only OUR evaluation drives the pose (the native clock is authoritative)
            ad = x.animation_data
            if ad is None: continue
            acts = {a.name: a for a in bpy.data.actions}
            for t in ad.nla_tracks: [acts.__setitem__(st.action.name, st.action) for st in t.strips if st.action]
            if ad.action: acts[ad.action.name] = ad.action
            anim.append((x, acts)); x.animation_data_clear()
        objects.setdefault(ob_id, {})['anim'] = anim
        fit_info.append({'object': ob_id, 'asset': o['assetIndex'], 'scale': s, 'largestExtentM': ext})
        objects[ob_id]['e'] = e
    else:
        fail('generator %s on object %s is not supported by this worker (supported: BOX, MODEL)' % (gen, ob_id))

# ---- lights: soft area key (grounded shadows) + the HDRI for fill/reflections ------------------------------------------------------
def area(name, loc, energy, size, target=Vector((0, 0, 0))):
    ld = bpy.data.lights.new(name, 'AREA'); ld.energy = energy; ld.size = size; lo = bpy.data.objects.new(name, ld); sc.collection.objects.link(lo)
    lo.location = loc; lo.rotation_euler = (target - loc).to_track_quat('-Z', 'Y').to_euler(); return lo
ctr_v = Vector((0, 0, 0.0))
scale_m = max(1e-3, spec.get('sceneSizeM', 1.0))
area('key', Vector((-1.2, -1.0, 2.2)) * scale_m, spec.get('keyEnergy', 300) * scale_m ** 2, 1.5 * scale_m)
if look != 'studio': area('rim', Vector((1.6, 1.2, 1.0)) * scale_m, 120 * scale_m ** 2, 1.0 * scale_m)

cam_d = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
cam_d.sensor_fit = 'VERTICAL'; cam_d.clip_start = 0.005; cam_d.clip_end = 500

# ---- per output frame: interpolate the snapshot's 10 Hz samples (linear / slerp), then render ------------------------------------
tps = snap['conventions']['ticksPerSecond'] if 'ticksPerSecond' in snap['conventions'] else 10
# frame 'seconds' restart in every scene: build ONE global timeline from the snapshot's scene table (scenes play back to back)
offs = {}; acc = 0.0
for sc_row in snap['source']['scenes']: offs[sc_row['id']] = acc; acc += sc_row['durationTicks'] / tps
for f in frames: f['g'] = offs[f['scene']] + f['seconds']
t_end = acc; n = int(round(t_end * FPS))
def sample(sec):
    lo = None; hi = None
    for f in frames:
        if f['g'] <= sec + 1e-9: lo = f
        if f['g'] >= sec - 1e-9 and hi is None: hi = f
    hi = hi or lo; lo = lo or hi
    if lo is hi or lo['scene'] != hi['scene']: return lo, lo, 0.0
    return lo, hi, (sec - lo['g']) / max(1e-9, hi['g'] - lo['g'])
def lerp(a, b, t): return [x + (y - x) * t for x, y in zip(a, b)]
os.makedirs(out_dir, exist_ok=True)
todo = only if only else range(n)
for fi in todo:
    sec = fi / FPS; lo, hi, t = sample(sec)
    om = {o['id']: o for o in hi['objects']}
    for o in lo['objects']:
        m0, m1 = mat(o['worldMatrixColumnMajor']), mat(om[o['id']]['worldMatrixColumnMajor'])
        l0, q0, s0 = m0.decompose(); l1, q1, s1 = m1.decompose()
        M = Matrix.LocRotScale(l0.lerp(l1, t), q0.slerp(q1, t), s0.lerp(s1, t))
        ob = objects[o['id']]['e']; ob.matrix_world = C @ M @ Ci; ob.hide_render = not o['visible']
    for o in lo['objects']:
        cl = o.get('clip')
        if cl is None: continue
        a = snap['assets'][o['assetIndex'] - 1]; row = next((c for c in a['clips'] if c['index'] == cl['index']), None)
        if row is None: fail('clip %s of object %s is not in the asset table' % (cl['index'], o['id']))
        c1o = next(x for x in hi['objects'] if x['id'] == o['id']).get('clip') or cl
        s0, s1 = cl['seconds'], c1o['seconds']
        ts = s0 + ((s1 + row['seconds'] - s0) if s1 < s0 else (s1 - s0)) * t
        ts = (ts % row['seconds']) if cl.get('loop') else min(ts, row['seconds'])
        hit = 0
        for (x, acts) in objects[o['id']].get('anim', []):
            act = next((v for k, v in acts.items() if k == row['name'] or k.startswith(row['name'])), None)
            if act: hit += pose_action(x, act, ts * FPS)
        if hit == 0: fail('clip %s did not drive any channel of object %s (no matching action in the GLB)' % (row['name'], o['id']))
    bpy.context.view_layer.update()
    c0, c1 = lo['camera'], hi['camera']
    eye = Vector(lerp(c0['eye'], c1['eye'], t)); tgt = Vector(lerp(c0['target'], c1['target'], t)); up = Vector(c0['up'])
    eye_b, tgt_b, up_b = C @ eye, C @ tgt, C @ up
    cam.location = eye_b; cam.rotation_euler = (tgt_b - eye_b).to_track_quat('-Z', 'Y').to_euler()
    fv = math.radians(c0['fovDegrees'] + (c1['fovDegrees'] - c0['fovDegrees']) * t)
    if W < H:  # portrait: keep the authored 16:9 composition's HORIZONTAL field so nothing is cropped at the sides (a Pack 03 choice, not a native-renderer claim)
        cam_d.sensor_fit = 'HORIZONTAL'; cam_d.angle = 2 * math.atan(math.tan(fv / 2) * 16 / 9)
    else: cam_d.angle = fv
    sc.frame_set(fi + 1)
    sc.render.filepath = os.path.join(out_dir, 'f%05d.png' % fi); bpy.ops.render.render(write_still=True)
    print('VESSION_FRAME %d %d' % (fi, n)); sys.stdout.flush()
json.dump({'blender': bpy.app.version_string, 'engine': sc.render.engine, 'frames': n, 'fit': fit_info}, open(os.path.join(out_dir, 'worker.json'), 'w'))
print('VESSION_DONE')
