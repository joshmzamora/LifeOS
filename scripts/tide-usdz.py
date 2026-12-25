"""Tide's GLB -> an animated USDZ for Apple's AR viewer, one for each stage of growth: five spine joints and one
looping swim stroke. Needs usd-core, numpy, pillow and matplotlib. After a change, raise the version in the names
here, in apps/web/src/lib/suite/tide-room.ts and in the /lab page: phones keep these files for good.
Usage: python scripts/tide-usdz.py apps/web/public/tide-v1.glb apps/web/public <folder for previews>"""
import json, struct, math, os, sys
import numpy as np
from pxr import Usd, UsdGeom, UsdShade, UsdSkel, UsdUtils, Sdf, Gf, Vt, UsdValidation
import io; from PIL import Image
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
src, folder, work = map(os.path.abspath, sys.argv[1:4])
# Metres from nose to flukes, and frames for one swim. Smaller than life after the first, or it wouldn't fit a room.
STAGES = {'calf': (2.4, 60), 'juvenile': (2.7, 66), 'young': (3.1, 75), 'adult': (3.5, 84), 'leader': (3.9, 96)}
b = open(src, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; g = json.loads(b[20:20+n]); base = 28 + n
def view(i):
    v = g['bufferViews'][i]; o = base + v.get('byteOffset', 0); return b[o:o+v['byteLength']]
SOURCE = np.frombuffer(view(0), '<f4').reshape(-1, 3).copy(); N = np.frombuffer(view(1), '<f4').reshape(-1, 3).copy()
T = np.frombuffer(view(2), '<f4').reshape(-1, 2).copy(); I = np.frombuffer(view(3), '<u2').astype(int)
T[:, 1] = 1 - T[:, 1]
os.makedirs(work, exist_ok=True); os.chdir(work)
open('skin.jpg', 'wb').write(view(4)); open('rough.jpg', 'wb').write(view(5))

def make(stage, LENGTH, FRAMES):
    out = f'{folder}/tide-room-{stage}-v1.usdz'
    SIZE = LENGTH / 7.0
    LIFT = .21 * LENGTH        # swims above the floor
    P = SOURCE * SIZE; P[:, 1] += LIFT
    st = Usd.Stage.CreateNew('tide.usdc')
    FPS = 24
    UsdGeom.SetStageUpAxis(st, 'Y'); UsdGeom.SetStageMetersPerUnit(st, 1)
    st.SetStartTimeCode(0); st.SetEndTimeCode(FRAMES); st.SetTimeCodesPerSecond(FPS); st.SetFramesPerSecond(FPS)
    root = UsdSkel.Root.Define(st, '/Tide'); st.SetDefaultPrim(root.GetPrim()); Usd.ModelAPI(root).SetKind('component')
    y = 1.6 * SIZE + LIFT       # the spine's height
    zs = [.35, -.35, -.95, -1.65, -2.45]; zs = [z * SIZE for z in zs]
    names, path = [], ''
    for i in range(5): path = f'{path}/s{i}' if path else 's0'; names.append(path)
    bind = [Gf.Matrix4d(1).SetTranslate(Gf.Vec3d(0, y, z)) for z in zs]
    rest = [bind[0]] + [Gf.Matrix4d(1).SetTranslate(Gf.Vec3d(0, 0, zs[i]-zs[i-1])) for i in range(1, 5)]
    sk = UsdSkel.Skeleton.Define(st, '/Tide/Skeleton'); sk.CreateJointsAttr(names); sk.CreateBindTransformsAttr(Vt.Matrix4dArray(bind)); sk.CreateRestTransformsAttr(Vt.Matrix4dArray(rest))
    an = UsdSkel.Animation.Define(st, '/Tide/Skeleton/Swim'); an.CreateJointsAttr(names)
    tr, ro = an.CreateTranslationsAttr(), an.CreateRotationsAttr(); an.CreateScalesAttr(Vt.Vec3hArray([Gf.Vec3h(1)]*5))
    amp = [1.5, 2.6, 4.8, 7, 9.5]  # degrees, growing towards the flukes
    RAISED = 2.2  # the model is saved with its tail up; level it so the stroke goes both ways
    for f in range(0, FRAMES + 1, 3):
        w = 2 * math.pi * f / FRAMES
        pos = [Gf.Vec3f(0, float(y + .0135 * LENGTH * math.sin(w)), float(zs[0]))] + [Gf.Vec3f(0, 0, float(zs[i]-zs[i-1])) for i in range(1, 5)]
        tr.Set(Vt.Vec3fArray(pos), f)
        q = []
        for i, a in enumerate(amp):
            t = math.radians((-a if i == 0 else a) * math.sin(w - .55 * i) - (RAISED if i > 1 else 0)) / 2
            q.append(Gf.Quatf(math.cos(t), math.sin(t), 0, 0))
        ro.Set(Vt.QuatfArray(q), f)
    UsdSkel.BindingAPI.Apply(sk.GetPrim()).CreateAnimationSourceRel().SetTargets([an.GetPath()])
    m = UsdGeom.Mesh.Define(st, '/Tide/Body')
    m.CreatePointsAttr(Vt.Vec3fArray.FromNumpy(P)); m.CreateFaceVertexIndicesAttr(Vt.IntArray.FromNumpy(I.astype('i4'))); m.CreateFaceVertexCountsAttr(Vt.IntArray([3]*(len(I)//3)))
    m.CreateNormalsAttr(Vt.Vec3fArray.FromNumpy(N)); m.SetNormalsInterpolation('vertex'); m.CreateSubdivisionSchemeAttr('none'); m.CreateDoubleSidedAttr(True)
    pad = .25; m.CreateExtentAttr([Gf.Vec3f(*(P.min(0)-pad).tolist()), Gf.Vec3f(*(P.max(0)+pad).tolist())])
    UsdGeom.PrimvarsAPI(m).CreatePrimvar('st', Sdf.ValueTypeNames.TexCoord2fArray, 'vertex').Set(Vt.Vec2fArray.FromNumpy(T))
    # Each point follows the two joints it lies between.
    z = P[:, 2]; idx = np.zeros((len(P), 2), 'i4'); wt = np.zeros((len(P), 2), 'f4'); wt[:, 0] = 1
    for i in range(4):
        s = (z <= zs[i]) & (z > zs[i+1]); t = (zs[i] - z[s]) / (zs[i] - zs[i+1]); t = t*t*(3-2*t)
        idx[s] = [i, i+1]; wt[s, 0] = 1 - t; wt[s, 1] = t
    s = z <= zs[4]; idx[s] = [4, 0]
    ba = UsdSkel.BindingAPI.Apply(m.GetPrim()); ba.CreateSkeletonRel().SetTargets([sk.GetPath()]); ba.CreateGeomBindTransformAttr(Gf.Matrix4d(1))
    ba.CreateJointIndicesPrimvar(False, 2).Set(Vt.IntArray.FromNumpy(idx.ravel())); ba.CreateJointWeightsPrimvar(False, 2).Set(Vt.FloatArray.FromNumpy(wt.ravel()))
    mat = UsdShade.Material.Define(st, '/Tide/Skin')
    def node(name, kind): s = UsdShade.Shader.Define(st, f'/Tide/Skin/{name}'); s.CreateIdAttr(kind); return s
    pbr, uv = node('Surface', 'UsdPreviewSurface'), node('UV', 'UsdPrimvarReader_float2'); uv.CreateInput('varname', Sdf.ValueTypeNames.String).Set('st')
    uvo = uv.CreateOutput('result', Sdf.ValueTypeNames.Float2)
    def tex(name, file, space):
        t = node(name, 'UsdUVTexture'); t.CreateInput('file', Sdf.ValueTypeNames.Asset).Set(file); t.CreateInput('st', Sdf.ValueTypeNames.Float2).ConnectToSource(uvo); t.CreateInput('sourceColorSpace', Sdf.ValueTypeNames.Token).Set(space)
        for w in ('wrapS', 'wrapT'): t.CreateInput(w, Sdf.ValueTypeNames.Token).Set('repeat')
        return t
    c, r = tex('Color', './skin.jpg', 'sRGB'), tex('Rough', './rough.jpg', 'raw')
    pbr.CreateInput('diffuseColor', Sdf.ValueTypeNames.Color3f).ConnectToSource(c.CreateOutput('rgb', Sdf.ValueTypeNames.Float3))
    pbr.CreateInput('roughness', Sdf.ValueTypeNames.Float).ConnectToSource(r.CreateOutput('g', Sdf.ValueTypeNames.Float)); pbr.CreateInput('metallic', Sdf.ValueTypeNames.Float).Set(0.0)
    mat.CreateSurfaceOutput().ConnectToSource(pbr.CreateOutput('surface', Sdf.ValueTypeNames.Token))
    UsdShade.MaterialBindingAPI.Apply(m.GetPrim()).Bind(mat)
    st.GetRootLayer().Save()
    if os.path.exists(out): os.remove(out)
    print('packed', UsdUtils.CreateNewARKitUsdzPackage('tide.usdc', out), os.path.getsize(out))
    bad = [ (e.GetName(), e.GetMessage()[:200]) for e in UsdValidation.ValidationContext(UsdValidation.ValidationRegistry().GetOrLoadAllValidators()).Validate(Usd.Stage.Open(out)) ]
    print('validation', bad)
    # Bake three moments to look at.
    s2 = Usd.Stage.Open(out); UsdSkel.BakeSkinning(Usd.PrimRange(s2.GetPrimAtPath('/Tide'))) if hasattr(UsdSkel, 'BakeSkinning') else None
    im = np.asarray(Image.open(io.BytesIO(view(4))).convert('RGB')); h, w_, _ = im.shape
    col = im[np.clip(((1-T[:, 1])*h).astype(int), 0, h-1), np.clip((T[:, 0]*w_).astype(int), 0, w_-1)]/255
    fig, ax = plt.subplots(1, 4, figsize=(18, 4))
    pts = UsdGeom.Mesh(s2.GetPrimAtPath('/Tide/Body')).GetPointsAttr()
    for a, f in zip(ax, [0, FRAMES // 12 * 3, FRAMES // 2, FRAMES // 4 * 3]):
        q = np.array(pts.Get(f)); o = np.argsort(-q[:, 0]); a.scatter(q[o, 2], q[o, 1], c=col[o], s=1.5); a.set_aspect('equal'); a.set_title(f'{f}: z {q[:,2].min():.2f}..{q[:,2].max():.2f}'); a.set_facecolor('#4a90b8')
    plt.savefig(f'{stage}.png', dpi=70); plt.close(fig)

for name, (length, frames) in STAGES.items(): make(name, length, frames)
