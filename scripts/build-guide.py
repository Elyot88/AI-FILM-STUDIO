"""Genere docs/Mode-emploi.html depuis LISEZMOI.md (pip install markdown pillow)."""
import base64
import io
import pathlib

import markdown
from PIL import Image

root = pathlib.Path(__file__).resolve().parent.parent
src = (root / "LISEZMOI.md").read_text(encoding="utf-8")
body = markdown.markdown(src, extensions=["tables", "fenced_code", "sane_lists"])
im = Image.open(root / "public" / "studio-icon.png").resize((128, 128), Image.LANCZOS)
buf = io.BytesIO()
im.save(buf, "PNG")
icon = base64.b64encode(buf.getvalue()).decode()
css = """
:root{--bg:#0d0f12;--panel:#14171c;--line:#262a31;--text:#e9e6df;--dim:#a9a49a;--accent:#d9a441}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15.5px/1.6 "Segoe UI",system-ui,sans-serif}
header{display:flex;align-items:center;gap:18px;padding:34px max(24px,calc(50% - 470px)) 26px;border-bottom:1px solid var(--line);background:linear-gradient(180deg,#16191f,#0d0f12)}
header img{width:64px;height:64px}
header .k{color:var(--accent);letter-spacing:.18em;font-size:12px;text-transform:uppercase}
header .t{margin:2px 0 0;font-size:28px;font-weight:700;letter-spacing:.02em}
main{max-width:940px;margin:0 auto;padding:10px 24px 80px}
main>h1:first-child{display:none}
h2{margin:44px 0 12px;font-size:22px;padding-bottom:8px;border-bottom:1px solid var(--line)}
h3{margin:30px 0 8px;font-size:17px;color:var(--accent)}
a{color:var(--accent)}
code{font-family:Consolas,"Cascadia Mono",monospace;font-size:13px;background:#1d2128;border:1px solid var(--line);border-radius:5px;padding:1px 5px;color:#f1d49b}
pre{background:#1d2128;border:1px solid var(--line);border-radius:8px;padding:12px 14px;overflow:auto}
pre code{border:0;padding:0;background:none}
table{width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;background:var(--panel);border:1px solid var(--line);border-radius:10px;overflow:hidden}
th,td{text-align:left;vertical-align:top;padding:9px 12px;border-bottom:1px solid var(--line)}
th{background:#1a1e24;color:var(--dim);font-weight:600;font-size:12.5px;text-transform:uppercase;letter-spacing:.06em}
tr:last-child td{border-bottom:0}
strong{color:#fff}
ul,ol{padding-left:22px}
li{margin:4px 0}
footer{max-width:940px;margin:0 auto;padding:0 24px 40px;color:var(--dim);font-size:13px}
"""
page = f"""<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI FILM STUDIO — Mode d'emploi</title>
<link rel="icon" href="data:image/png;base64,{icon}">
<style>{css}</style></head><body>
<header><img src="data:image/png;base64,{icon}" alt=""><div><div class="k">Claude × Blender / Unreal × IA</div><div class="t">AI FILM STUDIO — Mode d'emploi</div></div></header>
<main>{body}</main>
<footer>Ce guide reprend le fichier LISEZMOI.md du dossier « programme ».</footer>
</body></html>"""
(root / "docs").mkdir(exist_ok=True)
(root / "docs" / "Mode-emploi.html").write_text(page, encoding="utf-8")
print("docs/Mode-emploi.html")
