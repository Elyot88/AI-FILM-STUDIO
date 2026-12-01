# AI FILM STUDIO - construction et rendu des scenes de previsualisation dans Unreal Engine 5.
#
# Lance par le studio (editeur Unreal, sans intervention) :
#   UnrealEditor.exe AIFilmStudio.uproject -ExecutePythonScript="ai_film_studio_ue.py" -unattended
# avec la variable d'environnement STUDIO_UE_JOB = chemin du job.json (meme format que pour Blender).
#
# mode "build"  : reconstruit un niveau + une sequence par plan (dossier /Game/AIFilmStudio/Plans), puis rend
# mode "render" : garde les niveaux et sequences (avec tes retouches dans Unreal) et rend seulement
#
# Rendu : Movie Render Queue (images PNG dans outDir/shot_<id>/frame_####.png).
# Suivi : lignes STUDIO_* ecrites dans outDir/ue_progress.log (lu par le studio).
#
# Conventions de la mise en place (comme Blender) : metres, Z vers le haut, +Y = fond du decor,
# un personnage oriente a 0 degre regarde vers -Y.
# Conversion vers Unreal (centimetres, repere main gauche) : X_ue = y * 100, Y_ue = x * 100, Z_ue = z * 100,
# rotation autour de Z : yaw_ue = -angle.

import json
import math
import os
import re
import traceback

import unreal

ROOT = "/Game/AIFilmStudio"
PLANS = ROOT + "/Plans"
JOB = {}
PROGRESS = None
STATE = {"executor": None, "shots": {}, "order": [], "done": 0, "total": 0, "quit_ticks": 0, "tick_handle": None}


# ------------------------------------------------------------------ journal

def say(line):
    global PROGRESS
    unreal.log("AI FILM STUDIO | " + line)
    try:
        if PROGRESS is None:
            PROGRESS = open(os.path.join(JOB["outDir"], "ue_progress.log"), "a", encoding="utf-8")
        PROGRESS.write(line + "\n")
        PROGRESS.flush()
    except Exception:
        pass


def warn(msg):
    say("STUDIO_WARN " + str(msg).replace("\n", " ")[:400])


def setp(obj, name, value):
    try:
        obj.set_editor_property(name, value)
        return True
    except Exception as exc:
        warn("propriete %s : %s" % (name, exc))
        return False


# ------------------------------------------------------------------ conversions

def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def color(value, alpha=1.0):
    value = (value or "#808080").lstrip("#")
    try:
        r, g, b = (int(value[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    except ValueError:
        r = g = b = 0.5
    return unreal.LinearColor(srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def pos(x, y, z):
    """Position de la mise en place (metres) -> Unreal (cm)."""
    return unreal.Vector(float(y) * 100.0, float(x) * 100.0, float(z) * 100.0)


def safe(text):
    return re.sub(r"[^A-Za-z0-9_]", "_", str(text))[:48] or "plan"


def smooth(u):
    return u * u * (3.0 - 2.0 * u)


def lerp(a, b, u):
    return a + (b - a) * u


# ------------------------------------------------------------------ assets

ASSETS = unreal.EditorAssetLibrary
TOOLS = unreal.AssetToolsHelpers.get_asset_tools()
MEL = unreal.MaterialEditingLibrary
MESHES = {}
MATERIALS = {}
BASE = {"mat": None}


def mesh(shape):
    paths = {
        "box": "/Engine/BasicShapes/Cube.Cube",
        "sphere": "/Engine/BasicShapes/Sphere.Sphere",
        "cylinder": "/Engine/BasicShapes/Cylinder.Cylinder",
        "cone": "/Engine/BasicShapes/Cone.Cone",
        "plane": "/Engine/BasicShapes/Plane.Plane",
    }
    path = paths.get(shape, paths["box"])
    if path not in MESHES:
        MESHES[path] = unreal.load_asset(path)
    return MESHES[path]


def base_material():
    """Materiau du studio : Color (base + emission), Emissive (intensite), Roughness ; double face."""
    if BASE["mat"]:
        return BASE["mat"]
    path = ROOT + "/M_Studio"
    if ASSETS.does_asset_exist(path):
        BASE["mat"] = unreal.load_asset(path)
        return BASE["mat"]
    mat = TOOLS.create_asset("M_Studio", ROOT, unreal.Material, unreal.MaterialFactoryNew())
    col = MEL.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -700, 0)
    setp(col, "parameter_name", "Color")
    setp(col, "default_value", unreal.LinearColor(0.5, 0.5, 0.5, 1.0))
    MEL.connect_material_property(col, "", unreal.MaterialProperty.MP_BASE_COLOR)
    emi = MEL.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, -700, 250)
    setp(emi, "parameter_name", "Emissive")
    setp(emi, "default_value", 0.0)
    mul = MEL.create_material_expression(mat, unreal.MaterialExpressionMultiply, -350, 200)
    MEL.connect_material_expressions(col, "", mul, "A")
    MEL.connect_material_expressions(emi, "", mul, "B")
    MEL.connect_material_property(mul, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    rough = MEL.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, -700, 400)
    setp(rough, "parameter_name", "Roughness")
    setp(rough, "default_value", 0.6)
    MEL.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    setp(mat, "two_sided", True)
    MEL.recompile_material(mat)
    ASSETS.save_loaded_asset(mat)
    BASE["mat"] = mat
    return mat


def material(key, hex_color, emissive=0.0, roughness=0.6):
    name = "MI_" + safe(key)
    if name in MATERIALS:
        return MATERIALS[name]
    folder = ROOT + "/Materiaux"
    path = folder + "/" + name
    if ASSETS.does_asset_exist(path):
        mi = unreal.load_asset(path)
    else:
        mi = TOOLS.create_asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
        MEL.set_material_instance_parent(mi, base_material())
    MEL.set_material_instance_vector_parameter_value(mi, "Color", color(hex_color))
    MEL.set_material_instance_scalar_parameter_value(mi, "Emissive", float(emissive))
    MEL.set_material_instance_scalar_parameter_value(mi, "Roughness", float(roughness))
    ASSETS.save_loaded_asset(mi)
    MATERIALS[name] = mi
    return mi


# ------------------------------------------------------------------ acteurs

ACTORS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
LEVELS = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)


def spawn(cls, location=None, rotation=None, label=None):
    actor = ACTORS.spawn_actor_from_class(cls, location or unreal.Vector(0, 0, 0), rotation or unreal.Rotator(0, 0, 0))
    if label:
        actor.set_actor_label(label)
    return actor


def shape_actor(label, shape, mat, location, scale, yaw=0.0, movable=False, shadows=True):
    actor = spawn(unreal.StaticMeshActor, location, unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw), label)
    comp = actor.static_mesh_component
    if movable:
        comp.set_mobility(unreal.ComponentMobility.MOVABLE)
    comp.set_static_mesh(mesh(shape))
    comp.set_material(0, mat)
    if not shadows:
        setp(comp, "cast_shadow", False)
    actor.set_actor_scale3d(scale)
    return actor


def light_actor(light, set_id, index, span_cm):
    kind = light.get("type", "point")
    origin = pos(light["x"], light["y"], light["z"])
    target = pos(light["tx"], light["ty"], light["tz"])
    rot = unreal.MathLibrary.find_look_at_rotation(origin, target)
    cls = {"point": unreal.PointLight, "spot": unreal.SpotLight, "area": unreal.RectLight, "sun": unreal.DirectionalLight}.get(kind, unreal.PointLight)
    actor = spawn(cls, origin, rot, "LUM_%s_%d" % (set_id, index))
    comp = actor.root_component
    try:
        comp.set_mobility(unreal.ComponentMobility.MOVABLE)
    except Exception:
        pass
    comp.set_light_color(color(light.get("color")))
    power = float(light.get("power", 100))
    if kind == "sun":
        comp.set_intensity(max(1.0, power * 40.0))  # lux
    else:
        setp(comp, "intensity_units", unreal.LightUnits.LUMENS)
        comp.set_intensity(max(10.0, power * 40.0))  # ~ watts Blender -> lumens (equilibre relatif)
        try:
            comp.set_attenuation_radius(max(1500.0, span_cm * 1.5))
        except Exception:
            pass
    if kind == "spot":
        comp.set_outer_cone_angle(27.5)
        comp.set_inner_cone_angle(16.5)
    if kind == "area":
        setp(comp, "source_width", 150.0)
        setp(comp, "source_height", 150.0)
    return actor


def build_set(layout, label):
    sid = safe(layout["setId"])
    w, d, h = float(layout["width"]), float(layout["depth"]), float(layout["height"])
    span = max(w, d, h) * 100.0
    floor = material("sol_" + sid, layout.get("floorColor"), roughness=0.8)
    shape_actor(label + "_sol", "box", floor, pos(0, 0, -0.025), unreal.Vector(d, w, 0.05))
    if layout.get("interior"):
        wall = material("mur_" + sid, layout.get("wallColor"), roughness=0.9)
        for name, (x, y, z), (sx, sy, sz) in (
            ("fond", (0, d / 2, h / 2), (w, 0.1, h)),
            ("gauche", (-w / 2, 0, h / 2), (0.1, d, h)),
            ("droite", (w / 2, 0, h / 2), (0.1, d, h)),
            ("plafond", (0, 0, h), (w, d, 0.1)),
        ):
            # echelle Unreal : X = profondeur (sy), Y = largeur (sx)
            shape_actor(label + "_" + name, "box", wall, pos(x, y, z), unreal.Vector(sy, sx, sz))
    for i, prop in enumerate(layout.get("props", [])):
        emissive = 4.0 if prop.get("emissive") else 0.0
        mat = material("acc_%s_%d" % (sid, i), prop.get("color"), emissive=emissive)
        sz = 1.0 if prop["shape"] == "plane" else float(prop["sz"])
        shape_actor((prop.get("name") or "objet")[:40], prop["shape"], mat, pos(prop["x"], prop["y"], prop["z"]),
                    unreal.Vector(float(prop["sy"]), float(prop["sx"]), sz), yaw=-float(prop.get("rotationZ", 0)))
    for i, light in enumerate(layout.get("lights", [])):
        light_actor(light, sid, i, span)
    # ambiance : un grand ciel de la couleur du monde (sans ombre) capte par une lumiere de ciel
    sky = material("ciel_" + sid, layout.get("worldColor", "#101418"), emissive=max(0.3, float(layout.get("worldStrength", 0.3))) * 2.0)
    shape_actor("CIEL", "sphere", sky, unreal.Vector(0, 0, 0), unreal.Vector(800.0, 800.0, 800.0), shadows=False)
    skylight = spawn(unreal.SkyLight, unreal.Vector(0, 0, 300), None, "LUMIERE_CIEL")
    comp = skylight.root_component
    try:
        comp.set_mobility(unreal.ComponentMobility.MOVABLE)
    except Exception:
        pass
    setp(comp, "source_type", unreal.SkyLightSourceType.SLS_CAPTURED_SCENE)
    setp(comp, "sky_distance_threshold", 5000.0)
    comp.set_intensity(1.0)


CAST_COLORS = ["#C8862F", "#4F8FBF", "#B5523B", "#7FAF5A", "#9A6FB0", "#D4C26A"]


def build_character(block, char, index):
    mat = material("perso_" + char["id"], CAST_COLORS[index % len(CAST_COLORS)], roughness=0.5)
    posture = block.get("posture", "debout")
    lift = {"debout": 0.0, "assis": -0.45, "allonge": 0.0}.get(posture, 0.0)
    root = spawn(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), None, "PERSO_" + char["name"][:30])
    root.static_mesh_component.set_mobility(unreal.ComponentMobility.MOVABLE)
    parts = (
        ("corps", "cylinder", (0, 0, 0.71 + lift), (0.42, 0.3, 1.42)),
        ("tete", "sphere", (0, 0, 1.58 + lift), (0.24, 0.26, 0.32)),
        ("nez", "box", (0, -0.13, 1.6 + lift), (0.05, 0.08, 0.05)),
    )
    for pname, shape, (x, y, z), (sx, sy, sz) in parts:
        part = shape_actor("%s_%s" % (char["name"][:20], pname), shape, mat, pos(x, y, z), unreal.Vector(sy, sx, sz), movable=True)
        part.attach_to_actor(root, "", unreal.AttachmentRule.KEEP_WORLD, unreal.AttachmentRule.KEEP_WORLD, unreal.AttachmentRule.KEEP_WORLD, False)
    z = 25.0 if posture == "allonge" else 0.0
    pitch = 90.0 if posture == "allonge" else 0.0
    start = pos(block["x"], block["y"], 0)
    start.z = z
    end = pos(block.get("toX", block["x"]), block.get("toY", block["y"]), 0)
    end.z = z
    yaw0 = -float(block.get("facingDeg", 0))
    yaw1 = -float(block.get("toFacingDeg", block.get("facingDeg", 0)))
    root.set_actor_location_and_rotation(start, unreal.Rotator(roll=0.0, pitch=pitch, yaw=yaw0), False, False)
    return root, (start, end, pitch, yaw0, yaw1)


# ------------------------------------------------------------------ sequence

def channels_of(section):
    for name in ("get_all_channels", "get_channels"):
        fn = getattr(section, name, None)
        if fn:
            return fn()
    return []


def add_track(sequence, track_type):
    fn = getattr(sequence, "add_track", None) or getattr(sequence, "add_master_track")
    return fn(track_type)


def key(channel, frame, value):
    channel.add_key(unreal.FrameNumber(int(frame)), float(value))


def transform_keys(binding, frames, samples):
    """samples : liste de (frame, Vector, Rotator)."""
    track = binding.add_track(unreal.MovieScene3DTransformTrack)
    section = track.add_section()
    section.set_range(0, frames)
    ch = channels_of(section)
    for frame, loc, rot in samples:
        key(ch[0], frame, loc.x)
        key(ch[1], frame, loc.y)
        key(ch[2], frame, loc.z)
        key(ch[3], frame, rot.roll)
        key(ch[4], frame, rot.pitch)
        key(ch[5], frame, rot.yaw)


def build_shot(shot, blocking, layouts, chars, set_names):
    sid = safe(shot["id"])
    folder = "%s/%s" % (PLANS, sid)
    level_path = "%s/L_%s" % (folder, sid)
    if not LEVELS.new_level(level_path):
        raise RuntimeError("niveau impossible a creer : " + level_path)
    build_set(layouts[shot["setId"]], set_names.get(shot["setId"], "decor")[:30])

    fps = int(JOB["fps"])
    frames = max(2, int(round(float(shot["durationSec"]) * fps)))
    sequence = TOOLS.create_asset("SEQ_" + sid, folder, unreal.LevelSequence, unreal.LevelSequenceFactoryNew())
    sequence.set_display_rate(unreal.FrameRate(fps, 1))
    sequence.set_playback_start(0)
    sequence.set_playback_end(frames)

    # personnages
    order = list(chars)
    for block in blocking.get("characters", []):
        char = chars.get(block["characterId"])
        if not char:
            continue
        root, (start, end, pitch, yaw0, yaw1) = build_character(block, char, order.index(char["id"]))
        if (start.x, start.y, yaw0) != (end.x, end.y, yaw1):
            binding = sequence.add_possessable(root)
            transform_keys(binding, frames, [
                (0, start, unreal.Rotator(roll=0.0, pitch=pitch, yaw=yaw0)),
                (frames - 1, end, unreal.Rotator(roll=0.0, pitch=pitch, yaw=yaw1)),
            ])

    # camera (filmback 36 mm comme Blender, pas de flou de mise au point)
    cam_start, cam_end = blocking["camera"]["start"], blocking["camera"]["end"]
    p0 = pos(cam_start["x"], cam_start["y"], cam_start["z"])
    t0 = pos(cam_start["tx"], cam_start["ty"], cam_start["tz"])
    camera = spawn(unreal.CineCameraActor, p0, unreal.MathLibrary.find_look_at_rotation(p0, t0), "CAM_" + sid)
    camera.root_component.set_mobility(unreal.ComponentMobility.MOVABLE)
    comp = camera.get_cine_camera_component()
    filmback = comp.get_editor_property("filmback")
    setp(filmback, "sensor_width", 36.0)
    setp(filmback, "sensor_height", 36.0 * float(JOB["height"]) / float(JOB["width"]))
    setp(comp, "filmback", filmback)
    focus = comp.get_editor_property("focus_settings")
    setp(focus, "focus_method", unreal.CameraFocusMethod.DISABLE)
    setp(comp, "focus_settings", focus)
    setp(comp, "current_focal_length", float(cam_start["focalMm"]))

    cam_binding = sequence.add_possessable(camera)
    samples = []
    last_yaw = None
    step = max(1, fps // 4)
    marks = list(range(0, frames, step))
    if marks[-1] != frames - 1:
        marks.append(frames - 1)
    for f in marks:
        u = smooth(f / float(max(1, frames - 1)))
        loc = pos(lerp(cam_start["x"], cam_end["x"], u), lerp(cam_start["y"], cam_end["y"], u), lerp(cam_start["z"], cam_end["z"], u))
        aim = pos(lerp(cam_start["tx"], cam_end["tx"], u), lerp(cam_start["ty"], cam_end["ty"], u), lerp(cam_start["tz"], cam_end["tz"], u))
        rot = unreal.MathLibrary.find_look_at_rotation(loc, aim)
        yaw = rot.yaw
        if last_yaw is not None:
            while yaw - last_yaw > 180:
                yaw -= 360
            while yaw - last_yaw < -180:
                yaw += 360
        last_yaw = yaw
        samples.append((f, loc, unreal.Rotator(roll=0.0, pitch=rot.pitch, yaw=yaw)))
    transform_keys(cam_binding, frames, samples)
    if float(cam_end["focalMm"]) != float(cam_start["focalMm"]):
        try:
            comp_binding = sequence.add_possessable(comp)
            try:
                comp_binding.set_parent(cam_binding)
            except Exception:
                pass
            track = comp_binding.add_track(unreal.MovieSceneFloatTrack)
            track.set_property_name_and_path("CurrentFocalLength", "CurrentFocalLength")
            section = track.add_section()
            section.set_range(0, frames)
            ch = channels_of(section)
            key(ch[0], 0, cam_start["focalMm"])
            key(ch[0], frames - 1, cam_end["focalMm"])
        except Exception as exc:
            warn("focale animee ignoree (%s)" % exc)

    cut = add_track(sequence, unreal.MovieSceneCameraCutTrack)
    cut_section = cut.add_section()
    cut_section.set_range(0, frames)
    try:
        binding_id = sequence.get_binding_id(cam_binding)
    except Exception:
        binding_id = unreal.MovieSceneObjectBindingID()
        setp(binding_id, "guid", cam_binding.get_id())
    try:
        cut_section.set_camera_binding_id(binding_id)
    except Exception:
        setp(cut_section, "camera_binding_id", binding_id)

    # lisibilite de la previsualisation : une lumiere douce qui suit la camera + un leger soleil
    if JOB.get("readableLight", True):
        fill = spawn(unreal.RectLight, p0, None, "LECTURE_" + sid)
        fc = fill.root_component
        fc.set_mobility(unreal.ComponentMobility.MOVABLE)
        setp(fc, "intensity_units", unreal.LightUnits.LUMENS)
        fc.set_intensity(4800.0)
        fc.set_light_color(unreal.LinearColor(1.0, 0.95, 0.88, 1.0))
        setp(fc, "source_width", 400.0)
        setp(fc, "source_height", 400.0)
        fill.attach_to_actor(camera, "", unreal.AttachmentRule.SNAP_TO_TARGET, unreal.AttachmentRule.SNAP_TO_TARGET, unreal.AttachmentRule.KEEP_WORLD, False)
        fill.set_actor_relative_location(unreal.Vector(-60.0, 60.0, 50.0), False, False)
        sun = spawn(unreal.DirectionalLight, unreal.Vector(0, 0, 500), unreal.Rotator(roll=0.0, pitch=-55.0, yaw=-25.0), "AMBIANCE_" + sid)
        sun.root_component.set_mobility(unreal.ComponentMobility.MOVABLE)
        sun.root_component.set_intensity(48.0)
        sun.root_component.set_light_color(unreal.LinearColor(0.85, 0.9, 1.0, 1.0))

    ASSETS.save_loaded_asset(sequence)
    LEVELS.save_current_level()
    return level_path, sequence.get_path_name(), frames


def build():
    film = JOB["film"]
    staging = film["staging"]
    layouts = {l["setId"]: l for l in staging["sets"]}
    blockings = {b["shotId"]: b for b in staging["shots"]}
    chars = {c["id"]: c for c in film["characters"]}
    set_names = {s["id"]: s["name"] for s in film["sets"]}
    if ASSETS.does_directory_exist(PLANS):
        ASSETS.delete_directory(PLANS)
    base_material()
    built = {}
    shots = [s for s in film["shots"] if s["id"] in blockings and s["setId"] in layouts]
    for i, shot in enumerate(shots):
        say("STUDIO_PROGRESS %d/%d construction-%s" % (i, len(shots), shot["id"]))
        level, seq, frames = build_shot(shot, blockings[shot["id"]], layouts, chars, set_names)
        built[shot["id"]] = (level, seq, frames)
    say("STUDIO_BUILT %d" % len(built))
    return built


def existing():
    found = {}
    for shot in JOB["film"]["shots"]:
        sid = safe(shot["id"])
        level = "%s/%s/L_%s" % (PLANS, sid, sid)
        seq = "%s/%s/SEQ_%s" % (PLANS, sid, sid)
        if ASSETS.does_asset_exist(level) and ASSETS.does_asset_exist(seq):
            found[shot["id"]] = (level, "%s.SEQ_%s" % (seq, sid), 0)
    return found


# ------------------------------------------------------------------ rendu (Movie Render Queue)

def asset_object_path(package_path):
    name = package_path.rsplit("/", 1)[-1]
    return package_path if "." in name else "%s.%s" % (package_path, name)


def frames_in(folder):
    try:
        return len([f for f in os.listdir(folder) if f.startswith("frame_") and f.endswith(".png")])
    except OSError:
        return 0


def render(shots):
    subsystem = unreal.get_editor_subsystem(unreal.MoviePipelineQueueSubsystem)
    queue = subsystem.get_queue()
    queue.delete_all_jobs()
    width = int(int(JOB["width"]) * int(JOB.get("scale", 100)) / 100) // 2 * 2
    height = int(int(JOB["height"]) * int(JOB.get("scale", 100)) / 100) // 2 * 2
    wanted = set(JOB.get("shots") or [])
    ordered = [s["id"] for s in JOB["film"]["shots"] if s["id"] in shots and (not wanted or s["id"] in wanted)]
    for shot_id in ordered:
        level, seq, _ = shots[shot_id]
        folder = os.path.join(JOB["outDir"], "shot_" + shot_id)
        os.makedirs(folder, exist_ok=True)
        for name in os.listdir(folder):
            if name.endswith(".png"):
                os.remove(os.path.join(folder, name))
        job = queue.allocate_new_job(unreal.MoviePipelineExecutorJob)
        setp(job, "job_name", shot_id)
        setp(job, "sequence", unreal.SoftObjectPath(asset_object_path(seq)))
        setp(job, "map", unreal.SoftObjectPath(asset_object_path(level)))
        config = job.get_configuration()
        out = config.find_or_add_setting_by_class(unreal.MoviePipelineOutputSetting)
        setp(out, "output_directory", unreal.DirectoryPath(folder))
        setp(out, "file_name_format", "frame_{frame_number}")
        setp(out, "output_resolution", unreal.IntPoint(width, height))
        setp(out, "zero_pad_frame_numbers", 4)
        setp(out, "override_existing_output", True)
        setp(out, "flush_disk_writes_per_shot", True)
        config.find_or_add_setting_by_class(unreal.MoviePipelineDeferredPassBase)
        config.find_or_add_setting_by_class(unreal.MoviePipelineImageSequenceOutput_PNG)
        aa = config.find_or_add_setting_by_class(unreal.MoviePipelineAntiAliasingSetting)
        setp(aa, "spatial_sample_count", 1)
        setp(aa, "temporal_sample_count", 1)
        setp(aa, "engine_warm_up_count", 24)
        setp(aa, "render_warm_up_count", 24)
        setp(aa, "render_warm_up_frames", True)
        STATE["shots"][shot_id] = folder
    STATE["total"] = len(ordered)
    STATE["order"] = ordered
    if not ordered:
        finish(False, "aucun plan a rendre")
        return
    say("STUDIO_PROGRESS 0/%d %s" % (len(ordered), ordered[0]))
    executor = unreal.MoviePipelinePIEExecutor()
    STATE["executor"] = executor
    executor.on_individual_job_finished_delegate.add_callable_unique(on_job_finished)
    executor.on_executor_finished_delegate.add_callable_unique(on_executor_finished)
    try:
        executor.on_executor_errored_delegate.add_callable_unique(on_executor_errored)
    except Exception:
        pass
    subsystem.render_queue_with_executor_instance(executor)


def on_job_finished(*args):
    try:
        job = args[0]
        ok = bool(args[1]) if len(args) > 1 else True
        shot_id = str(job.get_editor_property("job_name"))
        folder = STATE["shots"].get(shot_id)
        count = frames_in(folder) if folder else 0
        STATE["done"] += 1
        if ok and count:
            say("STUDIO_SHOT_DONE %s %d unreal-%s" % (shot_id, count, engine_version()))
        else:
            warn("plan %s : rendu sans image" % shot_id)
        order = STATE["order"]
        nxt = order[STATE["done"]] if STATE["done"] < len(order) else "fin"
        say("STUDIO_PROGRESS %d/%d %s" % (min(STATE["done"], STATE["total"]), STATE["total"], nxt))
    except Exception:
        warn(traceback.format_exc()[-300:])


def on_executor_errored(*args):
    try:
        warn("Movie Render Queue : %s" % (args[3] if len(args) > 3 else args))
    except Exception:
        pass


def on_executor_finished(*args):
    ok = bool(args[1]) if len(args) > 1 else True
    finish(ok, None if ok else "Movie Render Queue a signale une erreur")


def engine_version():
    try:
        return unreal.SystemLibrary.get_engine_version().split("-")[0]
    except Exception:
        return "5"


# ------------------------------------------------------------------ fin

def finish(ok, error=None):
    if error:
        say("STUDIO_ERROR " + error)
    say("STUDIO_PROGRESS %d/%d fin" % (STATE["total"], STATE["total"]))
    say("STUDIO_END %s" % ("ok" if ok and not error else "erreur"))
    # quitter quelques images plus tard, hors du rappel de Movie Render Queue
    def tick(_delta):
        STATE["quit_ticks"] += 1
        if STATE["quit_ticks"] > 30:
            try:
                unreal.unregister_slate_post_tick_callback(STATE["tick_handle"])
            except Exception:
                pass
            unreal.SystemLibrary.quit_editor()
    STATE["tick_handle"] = unreal.register_slate_post_tick_callback(tick)


def main():
    global JOB
    job_file = os.environ.get("STUDIO_UE_JOB", "")
    with open(job_file, encoding="utf-8") as fh:
        JOB = json.load(fh)
    os.makedirs(JOB["outDir"], exist_ok=True)
    say("STUDIO_UNREAL %s" % engine_version())
    try:
        shots = build() if JOB["mode"] == "build" else existing()
        if not shots:
            finish(False, "aucun niveau de plan dans le projet Unreal : construis d'abord les scenes")
            return
        render(shots)
    except Exception:
        finish(False, traceback.format_exc().strip().replace("\n", " | ")[-900:])


main()
