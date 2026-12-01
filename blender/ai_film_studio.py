# AI FILM STUDIO - construction et rendu des scenes de previsualisation dans Blender.
#
# Lance par le studio :
#   blender -b --factory-startup --python-exit-code 1 -P ai_film_studio.py -- job.json
# Utilisable aussi a la main (ou par Claude via le MCP Blender) avec le meme job.json.
#
# job.json :
#   mode      "build"  : construit toutes les scenes depuis la mise en place, enregistre le .blend, rend
#             "render" : rouvre le .blend (avec tes retouches) et rend seulement
#   blendFile chemin du .blend a ecrire / relire
#   outDir    dossier des images rendues (shot_<id>/frame_####.png)
#   engine    "eevee" | "workbench" | "cycles"
#   fps, width, height, shots (liste optionnelle d'ids a rendre), film (donnees du film)
#
# Conventions : metres, Z vers le haut, sol a z=0, decor centre sur l'origine,
# +Y = fond du decor ; un personnage oriente a 0 degre regarde vers -Y.

import json
import math
import os
import sys

import bpy  # en premier : le module bpy autonome charge bmesh et mathutils
import bmesh
from mathutils import Vector


def log(msg):
    print(msg, flush=True)


def read_job():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else argv[1:]
    if not argv:
        raise SystemExit("job.json manquant")
    with open(argv[0], encoding="utf-8") as fh:
        return json.load(fh)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(value, alpha=1.0):
    value = (value or "#808080").lstrip("#")
    try:
        r, g, b = (int(value[i:i + 2], 16) / 255 for i in (0, 2, 4))
    except ValueError:
        r = g = b = 0.5
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def set_input(node, names, value):
    for name in names:
        if name in node.inputs:
            node.inputs[name].default_value = value
            return


MATERIALS = {}


def material(name, color, emissive=False, strength=6.0, roughness=0.6):
    key = (name, color, emissive)
    if key in MATERIALS:
        return MATERIALS[key]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    rgba = hex_rgba(color)
    mat.diffuse_color = rgba  # utilise par Workbench
    if bsdf:
        set_input(bsdf, ["Base Color"], rgba)
        set_input(bsdf, ["Roughness"], roughness)
        if emissive:
            set_input(bsdf, ["Emission Color", "Emission"], rgba)
            set_input(bsdf, ["Emission Strength"], strength)
    MATERIALS[key] = mat
    return mat


def mesh_object(name, shape, collection, mat):
    bm = bmesh.new()
    if shape == "box":
        bmesh.ops.create_cube(bm, size=1.0)
    elif shape == "sphere":
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=0.5)
    elif shape == "cylinder":
        bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.5, radius2=0.5, depth=1.0)
    elif shape == "cone":
        bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.5, radius2=0.0, depth=1.0)
    else:  # plane
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = shape in ("sphere", "cylinder", "cone")
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def aim(obj, target):
    direction = Vector(target) - obj.location
    if direction.length < 1e-6:
        direction = Vector((0, 0, -1))
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


# ------------------------------------------------------------------ decors

def build_set(layout, name):
    col = bpy.data.collections.new("SET_" + layout["setId"])
    w, d, h = layout["width"], layout["depth"], layout["height"]
    floor = mesh_object(name + "_sol", "box", col, material("sol_" + layout["setId"], layout["floorColor"], roughness=0.8))
    floor.scale = (w, d, 0.05)
    floor.location = (0, 0, -0.025)
    if layout.get("interior"):
        wall = material("mur_" + layout["setId"], layout["wallColor"], roughness=0.9)
        for wname, loc, scale in (
            ("fond", (0, d / 2, h / 2), (w, 0.1, h)),
            ("gauche", (-w / 2, 0, h / 2), (0.1, d, h)),
            ("droite", (w / 2, 0, h / 2), (0.1, d, h)),
            ("plafond", (0, 0, h), (w, d, 0.1)),
        ):
            obj = mesh_object(name + "_" + wname, "box", col, wall)
            obj.location = loc
            obj.scale = scale
    for i, prop in enumerate(layout.get("props", [])):
        mat = material("acc_%s_%d" % (layout["setId"], i), prop["color"], emissive=prop.get("emissive", False))
        obj = mesh_object(prop["name"][:40] or "objet", prop["shape"], col, mat)
        obj.location = (prop["x"], prop["y"], prop["z"])
        obj.scale = (prop["sx"], prop["sy"], 1.0 if prop["shape"] == "plane" else prop["sz"])
        obj.rotation_euler = (0, 0, math.radians(prop.get("rotationZ", 0)))
    for i, light in enumerate(layout.get("lights", [])):
        ltype = {"point": "POINT", "area": "AREA", "spot": "SPOT", "sun": "SUN"}.get(light["type"], "POINT")
        data = bpy.data.lights.new("lum_%s_%d" % (layout["setId"], i), ltype)
        data.color = hex_rgba(light["color"])[:3]
        data.energy = light["power"]
        if ltype == "AREA":
            data.size = 1.5
        if ltype == "SPOT":
            data.spot_size = math.radians(55)
            data.spot_blend = 0.4
        obj = bpy.data.objects.new(data.name, data)
        obj.location = (light["x"], light["y"], light["z"])
        aim(obj, (light["tx"], light["ty"], light["tz"]))
        col.objects.link(obj)
    world = bpy.data.worlds.new("MONDE_" + layout["setId"])
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        set_input(bg, ["Color"], hex_rgba(layout.get("worldColor", "#101418")))
        set_input(bg, ["Strength"], max(0.25, layout.get("worldStrength", 0.3)))
    world.color = hex_rgba(layout.get("worldColor", "#101418"))[:3]
    return col, world


# ------------------------------------------------------------------ personnages

CAST_COLORS = ["#C8862F", "#4F8FBF", "#B5523B", "#7FAF5A", "#9A6FB0", "#D4C26A"]


def build_character(c_block, char, index, col, frames):
    color = CAST_COLORS[index % len(CAST_COLORS)]
    skin = material("perso_" + char["id"], color, roughness=0.5)
    root = bpy.data.objects.new("PERSO_" + char["name"][:30], None)
    root.empty_display_type = "PLAIN_AXES"
    col.objects.link(root)
    posture = c_block.get("posture", "debout")
    lift = {"debout": 0.0, "assis": -0.45, "allonge": 0.0}.get(posture, 0.0)
    parts = (
        ("corps", "cylinder", (0, 0, 0.71 + lift), (0.42, 0.3, 1.42)),
        ("tete", "sphere", (0, 0, 1.58 + lift), (0.24, 0.26, 0.32)),
        ("nez", "box", (0, -0.13, 1.6 + lift), (0.05, 0.08, 0.05)),
    )
    for pname, shape, loc, scale in parts:
        obj = mesh_object("%s_%s" % (char["name"][:20], pname), shape, col, skin)
        obj.location = loc
        obj.scale = scale
        obj.parent = root
    if posture == "allonge":
        root.rotation_mode = "XYZ"
    start = (c_block["x"], c_block["y"], 0.25 if posture == "allonge" else 0.0)
    end = (c_block.get("toX", c_block["x"]), c_block.get("toY", c_block["y"]), start[2])
    rx = math.radians(90) if posture == "allonge" else 0.0
    root.location = start
    root.rotation_euler = (rx, 0, math.radians(c_block.get("facingDeg", 0)))
    root.keyframe_insert("location", frame=1)
    root.keyframe_insert("rotation_euler", frame=1)
    root.location = end
    root.rotation_euler = (rx, 0, math.radians(c_block.get("toFacingDeg", c_block.get("facingDeg", 0))))
    root.keyframe_insert("location", frame=frames)
    root.keyframe_insert("rotation_euler", frame=frames)
    return root


# ------------------------------------------------------------------ plans

def set_engine(scene, engine):
    wanted = {
        "eevee": ["BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"],
        "workbench": ["BLENDER_WORKBENCH"],
        "cycles": ["CYCLES"],
    }.get(engine, ["BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"])
    for name in wanted:
        try:
            scene.render.engine = name
            break
        except TypeError:
            continue
    if scene.render.engine.startswith("BLENDER_EEVEE"):
        try:
            scene.eevee.taa_render_samples = 16
        except AttributeError:
            pass
    if scene.render.engine == "CYCLES":
        scene.cycles.samples = 12
        scene.cycles.use_denoising = False
        scene.cycles.device = "CPU"
    if scene.render.engine == "BLENDER_WORKBENCH":
        scene.display.shading.light = "STUDIO"
        scene.display.shading.color_type = "MATERIAL"
        scene.display.shading.show_shadows = True
    for view in ("AgX", "Filmic"):
        try:
            scene.view_settings.view_transform = view
            break
        except TypeError:
            continue


def build_shot(job, shot, blocking, set_cols, chars):
    fps = job["fps"]
    frames = max(2, int(round(shot["durationSec"] * fps)))
    scene = bpy.data.scenes.new("PLAN_" + shot["id"])
    scene["studio_shot"] = shot["id"]
    scene.render.fps = fps
    scene.frame_start = 1
    scene.frame_end = frames
    scene.render.resolution_x = job["width"]
    scene.render.resolution_y = job["height"]
    scene.render.resolution_percentage = int(job.get("scale", 100))
    set_col, world = set_cols[shot["setId"]]
    scene.collection.children.link(set_col)
    scene.world = world

    cast = bpy.data.collections.new("DISTRIBUTION_" + shot["id"])
    scene.collection.children.link(cast)
    for i, c_block in enumerate(blocking.get("characters", [])):
        char = chars.get(c_block["characterId"])
        if char:
            build_character(c_block, char, list(chars).index(char["id"]), cast, frames)

    cam_data = bpy.data.cameras.new("CAM_" + shot["id"])
    cam_data.sensor_width = 36
    cam_data.clip_end = 1000
    cam = bpy.data.objects.new("CAM_" + shot["id"], cam_data)
    target = bpy.data.objects.new("VISEE_" + shot["id"], None)
    cast.objects.link(cam)
    cast.objects.link(target)
    track = cam.constraints.new("TRACK_TO")
    track.target = target
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"
    for frame, key in ((1, blocking["camera"]["start"]), (frames, blocking["camera"]["end"])):
        cam.location = (key["x"], key["y"], key["z"])
        target.location = (key["tx"], key["ty"], key["tz"])
        cam_data.lens = key["focalMm"]
        cam.keyframe_insert("location", frame=frame)
        target.keyframe_insert("location", frame=frame)
        cam_data.keyframe_insert("lens", frame=frame)
    scene.camera = cam

    # Lisibilite de la previsualisation : une lumiere douce qui suit la camera.
    # L'ambiance definitive vient du rendu Higgsfield (prompts + bible visuelle).
    if job.get("readableLight", True):
        fill = bpy.data.lights.new("LECTURE_" + shot["id"], "AREA")
        fill.energy = 120
        fill.size = 4.0
        fill.color = (1.0, 0.95, 0.88)
        fill_obj = bpy.data.objects.new(fill.name, fill)
        fill_obj.parent = cam
        fill_obj.location = (0.6, 0.8, 0.5)
        cast.objects.link(fill_obj)
        top = bpy.data.lights.new("AMBIANCE_" + shot["id"], "SUN")
        top.energy = 1.2
        top.color = (0.85, 0.9, 1.0)
        top_obj = bpy.data.objects.new(top.name, top)
        top_obj.rotation_euler = (math.radians(35), 0, math.radians(25))
        cast.objects.link(top_obj)
        scene.view_settings.exposure = 0.5

    set_engine(scene, job.get("engine", "eevee"))
    return scene


def build(job):
    film = job["film"]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    staging = film["staging"]
    layouts = {l["setId"]: l for l in staging["sets"]}
    blockings = {b["shotId"]: b for b in staging["shots"]}
    chars = {c["id"]: c for c in film["characters"]}
    set_cols = {}
    for s in film["sets"]:
        layout = layouts.get(s["id"])
        if layout:
            set_cols[s["id"]] = build_set(layout, s["name"][:30])
    built = 0
    for shot in film["shots"]:
        if shot["id"] in blockings and shot["setId"] in set_cols:
            build_shot(job, shot, blockings[shot["id"]], set_cols, chars)
            built += 1
    for scene in list(bpy.data.scenes):
        if "studio_shot" not in scene and len(bpy.data.scenes) > 1:
            bpy.data.scenes.remove(scene)
    os.makedirs(os.path.dirname(job["blendFile"]), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=job["blendFile"])
    log("STUDIO_BUILT %d" % built)


def render(job):
    scenes = sorted(
        (s for s in bpy.data.scenes if "studio_shot" in s),
        key=lambda s: [sh["id"] for sh in job["film"]["shots"]].index(s["studio_shot"])
        if s["studio_shot"] in [sh["id"] for sh in job["film"]["shots"]] else 999,
    )
    wanted = set(job.get("shots") or [])
    if wanted:
        scenes = [s for s in scenes if s["studio_shot"] in wanted]
    total = len(scenes)
    for i, scene in enumerate(scenes):
        shot_id = scene["studio_shot"]
        log("STUDIO_PROGRESS %d/%d %s" % (i, total, shot_id))
        folder = os.path.join(job["outDir"], "shot_" + shot_id)
        os.makedirs(folder, exist_ok=True)
        for name in os.listdir(folder):
            if name.endswith(".png"):
                os.remove(os.path.join(folder, name))
        scene.render.filepath = os.path.join(folder, "frame_")
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGB"
        if job.get("engine") and job.get("forceEngine"):
            set_engine(scene, job["engine"])
        try:
            bpy.ops.render.render(animation=True, scene=scene.name)
        except Exception as exc:  # moteur indisponible (ex. EEVEE sans GPU) : repli Cycles CPU
            log("STUDIO_WARN moteur %s indisponible (%s) : repli Cycles" % (scene.render.engine, exc))
            set_engine(scene, "cycles")
            bpy.ops.render.render(animation=True, scene=scene.name)
        log("STUDIO_SHOT_DONE %s %d %s" % (shot_id, scene.frame_end, scene.render.engine))
    log("STUDIO_PROGRESS %d/%d fin" % (total, total))


def main():
    job = read_job()
    log("STUDIO_BLENDER %s" % bpy.app.version_string)
    if job["mode"] == "build":
        build(job)
    else:
        bpy.ops.wm.open_mainfile(filepath=job["blendFile"])
    render(job)


main()
