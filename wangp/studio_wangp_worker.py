# AI FILM STUDIO - pont vers WanGP (DeepBeepMeep), generation locale.
#
# Utilise l'API Python officielle de WanGP (shared/api.py, voir docs/API.md de WanGP).
# Lance par le studio avec le Python de WanGP :
#   <WanGP>\env_venv\Scripts\python.exe studio_wangp_worker.py <dossier WanGP> <dossier de sortie>
#
# Protocole : une commande JSON par ligne sur stdin
#   {"op": "submit", "id": "...", "settings": {...}}   (reglages WanGP, model_type obligatoire)
#   {"op": "cancel", "id": "..."}
#   {"op": "download", "id": "...", "model_type": "..."}  (telecharge le modele sans generer)
# Reponses sur stdout, une par ligne, prefixees par "STUDIO_WANGP " :
#   {"event": "ready"} / {"event": "queued"|"started"|"progress"|"completed"|"failed"|"canceled", "id": ...}
#
# Les reglages par defaut de chaque modele viennent de WanGP lui-meme
# (session.get_default_settings) ; le studio ne remplace que le prompt, les medias,
# la resolution et la duree. Le modele reste charge entre deux plans.
#
# WanGP est un logiciel de DeepBeepMeep, utilise ici selon ses conditions.

import json
import os
import queue
import sys
import threading
import traceback
from pathlib import Path

OUT = sys.__stdout__
LOCK = threading.Lock()


def emit(payload):
    with LOCK:
        OUT.write("STUDIO_WANGP " + json.dumps(payload, ensure_ascii=False) + "\n")
        OUT.flush()


def download_model(session, root, model_type):
    """Telecharge les fichiers d'un modele comme WanGP le fait avant de le charger (load_models),
    sans le charger en memoire ni generer."""
    if not model_type:
        raise ValueError("model_type manquant")
    runtime = session._ensure_runtime()
    m = runtime.module
    previous = os.getcwd()
    os.chdir(root)
    try:
        model_def = m.get_model_def(model_type)
        if model_def is None:
            raise ValueError("modele inconnu de cette version de WanGP : %s" % model_type)
        tq, teq = m.compute_quantization({})
        handler = m.model_types_handlers.get(m.get_base_model_type(model_type))
        resolver = getattr(handler, "resolve_runtime_model_def", None)
        if resolver is not None:
            model_def = resolver(model_def, dict(m.server_config, transformer_quantization=tq, text_encoder_quantization=teq,
                                                 mixed_precision=m.server_config.get("mixed_precision", "0"), vae_precision="16"))
        policy = getattr(m, "transformer_dtype_policy", "")
        files = [(m.get_model_filename(model_type=model_type, quantization=tq, dtype_policy=policy, model_def=model_def), 0, 1)]
        if "URLs2" in model_def:
            files.append((m.get_model_filename(model_type=model_type, quantization=tq, dtype_policy=policy, submodel_no=2, model_def=model_def), 0, 2))
        dtype = m.get_transformer_dtype(model_type, policy)
        modules = m.get_model_recursive_prop(model_type, "modules", return_list=True, model_def=model_def)
        modules = [m.get_model_recursive_prop(mod, "modules", sub_prop_name="_list", return_list=True) if isinstance(mod, str) else mod for mod in modules]
        for mod in modules:
            if isinstance(mod, dict):
                files.append((m.get_model_filename(model_type, tq, dtype, URLs=mod.get("URLs")), 1, 1))
                files.append((m.get_model_filename(model_type, tq, dtype, URLs=mod.get("URLs2")), 1, 2))
            else:
                files.append((m.get_model_filename(model_type, tq, dtype, module_type=mod), True, 0))
        done = 0
        for filename, source, submodel in files:
            if not filename:
                continue
            m.download_models(filename, model_type, source, submodel, model_def=model_def)
            done += 1
        if done == 0:
            m.download_models("", model_type, 0, -1, model_def=model_def)
    finally:
        os.chdir(previous)


def main():
    root = Path(sys.argv[1]).resolve()
    output_dir = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else None
    os.chdir(root)
    sys.path.insert(0, str(root))
    try:
        from shared.api import init  # noqa: E402  (API WanGP)
    except Exception as exc:  # WanGP absent ou trop ancien
        emit({"event": "fatal", "error": "API WanGP introuvable (shared/api.py) : %s" % exc})
        return 2

    kwargs = {"root": root, "cli_args": [], "console_output": False}
    if output_dir:
        output_dir.mkdir(parents=True, exist_ok=True)
        kwargs["output_dir"] = output_dir
    try:
        session = init(**kwargs)
    except Exception as exc:
        emit({"event": "fatal", "error": "Initialisation de WanGP impossible : %s" % exc})
        return 3
    emit({"event": "ready"})

    tasks = queue.Queue()
    cancelled = set()
    current = {"id": None, "job": None}

    def reader():
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if msg.get("op") in ("submit", "download"):
                emit({"event": "queued", "id": msg["id"]})
                tasks.put(msg)
            elif msg.get("op") == "cancel":
                cancelled.add(msg.get("id"))
                if current["id"] == msg.get("id") and current["job"] is not None:
                    try:
                        current["job"].cancel()
                    except Exception:
                        pass
        tasks.put(None)  # stdin ferme : le studio s'est arrete

    threading.Thread(target=reader, daemon=True).start()

    while True:
        msg = tasks.get()
        if msg is None:
            break
        task_id = msg["id"]
        if task_id in cancelled:
            emit({"event": "canceled", "id": task_id})
            continue
        if msg.get("op") == "download":
            current["id"] = task_id
            emit({"event": "started", "id": task_id})
            try:
                download_model(session, root, msg.get("model_type"))
                emit({"event": "completed", "id": task_id, "files": []})
            except Exception as exc:
                emit({"event": "failed", "id": task_id, "error": "%s: %s" % (type(exc).__name__, exc), "trace": traceback.format_exc()[-1500:]})
            finally:
                current["id"] = None
            continue
        wanted = dict(msg.get("settings") or {})
        model_type = wanted.get("model_type")
        try:
            try:
                base = session.get_default_settings(model_type)
            except Exception:
                base = {}
            settings = dict(base or {})
            settings.update(wanted)
            current["id"] = task_id
            job = session.submit_task(settings)
            current["job"] = job
            emit({"event": "started", "id": task_id})
            for event in job.events.iter(timeout=0.5):
                if event.kind == "progress":
                    data = event.data
                    emit({
                        "event": "progress",
                        "id": task_id,
                        "phase": getattr(data, "phase", ""),
                        "progress": getattr(data, "progress", 0),
                        "step": getattr(data, "current_step", None),
                        "steps": getattr(data, "total_steps", None),
                    })
            result = job.result()
            if task_id in cancelled or getattr(result, "cancelled", False):
                emit({"event": "canceled", "id": task_id})
            elif result.success and result.generated_files:
                emit({"event": "completed", "id": task_id, "files": [str(f) for f in result.generated_files]})
            else:
                errors = [getattr(e, "message", str(e)) for e in (result.errors or [])]
                emit({"event": "failed", "id": task_id, "error": " | ".join(errors) or "WanGP n'a produit aucun fichier"})
        except Exception as exc:
            emit({"event": "failed", "id": task_id, "error": "%s: %s" % (type(exc).__name__, exc), "trace": traceback.format_exc()[-1500:]})
        finally:
            current["id"] = None
            current["job"] = None
    return 0


if __name__ == "__main__":
    sys.exit(main())
