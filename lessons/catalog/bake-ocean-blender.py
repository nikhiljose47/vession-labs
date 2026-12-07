# AD10 baked continuous media: Blender's Ocean modifier on a fixed 40 x 40 grid, written as raw frames for the existing mesh cache (ADR 0080).
#   blender -b -P bake-ocean-blender.py -- <out.bin>
# Output: uint32 vertices, uint32 indices, uint32 frames; uint16 indices (padded to 4 bytes); float32 positions, y-up metres.
# A prescribed ocean spectrum surface: not a fluid simulation, no volume conservation, nothing reacts to it.
import sys, struct, array
import bpy

OUT = sys.argv[sys.argv.index('--') + 1]
N, SIZE, FRAMES, RATE, AMPLITUDE = 40, 0.8, 61, 10, 0.045

bpy.ops.wm.read_factory_settings(use_empty=True)
h = SIZE / (N - 1)
verts = [(-SIZE / 2 + i * h, -SIZE / 2 + j * h, 0.0) for j in range(N) for i in range(N)]
faces = []
for j in range(N - 1):
    for i in range(N - 1):
        a = j * N + i
        faces += [(a, a + 1, a + N), (a + 1, a + N + 1, a + N)]
mesh = bpy.data.meshes.new('water')
mesh.from_pydata(verts, [], faces)
obj = bpy.data.objects.new('water', mesh)
bpy.context.scene.collection.objects.link(obj)
ocean = obj.modifiers.new('ocean', 'OCEAN')
ocean.geometry_mode = 'DISPLACE'
ocean.spatial_size = 8
ocean.size = SIZE / 8
ocean.resolution = 8
ocean.wind_velocity = 6.0
ocean.wave_scale = 0.6
ocean.choppiness = 0.0
ocean.random_seed = 7

frames = []
for f in range(FRAMES):
    ocean.time = 1.0 + f / RATE
    deps = bpy.context.evaluated_depsgraph_get()
    deps.update()
    ev = obj.evaluated_get(deps)
    m = ev.to_mesh()
    assert len(m.vertices) == N * N, 'topology changed'
    frames.append([(v.co.x, v.co.y, v.co.z) for v in m.vertices])
    ev.to_mesh_clear()

peak = max(abs(z) for fr in frames for (_, _, z) in fr)
assert peak > 1e-6, 'the ocean modifier did not move the grid'
scale = AMPLITUDE / peak
indices = array.array('H', [i for tri in faces for i in tri])
positions = array.array('f')
for fr in frames:
    for (x, y, z) in fr:
        positions.extend((x, z * scale, -y))  # Blender z-up -> y-up, right-handed
with open(OUT, 'wb') as out:
    out.write(struct.pack('<III', N * N, len(indices), FRAMES))
    out.write(indices.tobytes())
    out.write(b'\0' * (-len(indices) * 2 % 4))
    out.write(positions.tobytes())
print('baked', N * N, 'vertices', FRAMES, 'frames; blender', bpy.app.version_string)
