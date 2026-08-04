# app.py
# -----------------------------------------------------------------
# Windows Error Translator -- Flask backend.
#
# What this file does, in plain terms:
#   1. Serves the single HTML page (templates/index.html)
#   2. Gives the page data through a small JSON API:
#        GET  /api/errors                -> list all errors (with optional
#                                            ?q= search and ?category= filter)
#        GET  /api/errors/<error_id>     -> one error's full detail
#        GET  /api/assistant/<category>  -> rule-based escalation hint
#        GET  /api/export/<error_id>     -> download a report (PDF or TXT)
#
# Run it with:
#   pip install -r requirements.txt
#   python app.py
# Then open http://127.0.0.1:5000 in your browser.
# -----------------------------------------------------------------

from flask import Flask, jsonify, request, render_template, send_file, abort
from io import BytesIO
from datetime import datetime

from data import DB, CATEGORY_META, ESCALATION_HINTS

app = Flask(__name__)


# --- small helper: find one error entry by its ID -----------------
def find_by_id(error_id: str):
    target = error_id.strip().lower()
    for entry in DB:
        if entry["id"].lower() == target:
            return entry
    return None


# --- small helper: does a search text match this entry? -----------
def matches(entry, q: str) -> bool:
    q = q.strip().lower()
    if not q:
        return True
    if q in entry["id"].lower():
        return True
    if q in entry["title"].lower():
        return True
    for alias in entry["aliases"]:
        if q in alias.lower():
            return True
    return False


# --- page route -----------------------------------------------------
@app.route("/")
def index():
    return render_template("index.html", categories=list(CATEGORY_META.keys()))


# --- API: list / search / filter errors ------------------------------
@app.route("/api/errors")
def api_errors():
    q = request.args.get("q", "")
    category = request.args.get("category", "")

    results = DB
    if category:
        results = [e for e in results if e["category"] == category]
    if q:
        results = [e for e in results if matches(e, q)]

    # Return a light version for the table / instant search list
    light = [
        {
            "id": e["id"],
            "title": e["title"],
            "category": e["category"],
            "color": CATEGORY_META[e["category"]]["color"],
        }
        for e in results
    ]
    return jsonify({"count": len(light), "results": light})


# --- API: one error's full detail -------------------------------------
@app.route("/api/errors/<path:error_id>")
def api_error_detail(error_id):
    entry = find_by_id(error_id)
    if not entry:
        return jsonify({"error": "not found"}), 404

    similar = [
        {"id": e["id"], "title": e["title"]}
        for e in DB
        if e["category"] == entry["category"] and e["id"] != entry["id"]
    ][:3]

    data = dict(entry)
    data["color"] = CATEGORY_META[entry["category"]]["color"]
    data["similar"] = similar
    return jsonify(data)


# --- API: rule-based troubleshooting assistant -------------------------
@app.route("/api/assistant/<category>")
def api_assistant(category):
    hint = ESCALATION_HINTS.get(category)
    if not hint:
        return jsonify({"error": "no hint for this category"}), 404
    return jsonify({"category": category, "hint": hint, "source": "rule-based, not AI"})


# --- API: dashboard summary stats --------------------------------------
@app.route("/api/stats")
def api_stats():
    per_category = {}
    for e in DB:
        per_category[e["category"]] = per_category.get(e["category"], 0) + 1
    return jsonify(
        {
            "total": len(DB),
            "categories": len(CATEGORY_META),
            "per_category": per_category,
        }
    )


# --- API: export a report as TXT or PDF ---------------------------------
@app.route("/api/export/<path:error_id>")
def api_export(error_id):
    entry = find_by_id(error_id)
    if not entry:
        abort(404)

    fmt = request.args.get("format", "txt").lower()

    if fmt == "txt":
        return _export_txt(entry)
    elif fmt == "pdf":
        return _export_pdf(entry)
    else:
        return jsonify({"error": "format must be txt or pdf"}), 400


def _export_txt(entry):
    lines = []
    lines.append(f"WINDOWS ERROR TRANSLATOR - TROUBLESHOOTING REPORT")
    lines.append(f"Generated: {datetime.now().strftime('%Y-%m-%d %H:%M')}")
    lines.append("=" * 60)
    lines.append(f"\n{entry['id']} -- {entry['title']}")
    lines.append(f"Category: {entry['category']}\n")
    lines.append("EXPLANATION")
    lines.append(entry["explanation"] + "\n")
    lines.append("LIKELY CAUSES")
    for c in entry["causes"]:
        lines.append(f"  - {c}")
    lines.append("\nTROUBLESHOOTING STEPS")
    for i, s in enumerate(entry["steps"], 1):
        lines.append(f"  {i}. {s}")
    if entry["commands"]:
        lines.append("\nCOMMANDS")
        for c in entry["commands"]:
            lines.append(f"  > {c}")
    lines.append(f"\nMore info: https://learn.microsoft.com/en-us/search/?terms={entry['ms_search_term'].replace(' ', '+')}")

    content = "\n".join(lines)
    buf = BytesIO(content.encode("utf-8"))
    buf.seek(0)
    filename = f"{entry['id'].replace(' ', '_')}_report.txt"
    return send_file(buf, mimetype="text/plain", as_attachment=True, download_name=filename)


def _export_pdf(entry):
    # reportlab is a widely-used, reliable PDF library for Python.
    from reportlab.lib.pagesizes import letter
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, ListFlowable, ListItem
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import inch
    from reportlab.lib import colors

    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, topMargin=0.7 * inch, bottomMargin=0.7 * inch)
    styles = getSampleStyleSheet()

    title_style = ParagraphStyle("TitleStyle", parent=styles["Heading1"], fontSize=16, spaceAfter=4)
    meta_style = ParagraphStyle("MetaStyle", parent=styles["Normal"], textColor=colors.HexColor("#605E5C"), fontSize=9, spaceAfter=14)
    heading_style = ParagraphStyle("HeadingStyle", parent=styles["Heading3"], fontSize=11, spaceBefore=12, spaceAfter=4)
    body_style = styles["Normal"]

    story = []
    story.append(Paragraph(f"{entry['id']} -- {entry['title']}", title_style))
    story.append(Paragraph(f"Category: {entry['category']} | Generated: {datetime.now().strftime('%Y-%m-%d %H:%M')}", meta_style))

    story.append(Paragraph("Explanation", heading_style))
    story.append(Paragraph(entry["explanation"], body_style))

    story.append(Paragraph("Likely Causes", heading_style))
    story.append(ListFlowable([ListItem(Paragraph(c, body_style)) for c in entry["causes"]], bulletType="bullet"))

    story.append(Paragraph("Troubleshooting Steps", heading_style))
    story.append(ListFlowable([ListItem(Paragraph(s, body_style)) for s in entry["steps"]], bulletType="1"))

    if entry["commands"]:
        story.append(Paragraph("Commands", heading_style))
        cmd_style = ParagraphStyle("CmdStyle", parent=body_style, fontName="Courier", backColor=colors.HexColor("#F3F3F3"))
        for c in entry["commands"]:
            story.append(Paragraph(c, cmd_style))
            story.append(Spacer(1, 4))

    story.append(Spacer(1, 12))
    link = f"https://learn.microsoft.com/en-us/search/?terms={entry['ms_search_term'].replace(' ', '+')}"
    story.append(Paragraph(f"More info: <link href='{link}'>{link}</link>", meta_style))

    doc.build(story)
    buf.seek(0)
    filename = f"{entry['id'].replace(' ', '_')}_report.pdf"
    return send_file(buf, mimetype="application/pdf", as_attachment=True, download_name=filename)


if __name__ == "__main__":
    app.run(debug=True)
