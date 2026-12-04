"""
QuantumVault AI - Report export rendering (Step 31A).

JSON, HTML and PDF are all produced from the SAME stored canonical report
dict (report_generator.load_verified). Nothing here computes findings:
`export_sections` only re-arranges canonical values into presentation
blocks, and both renderers draw those blocks.

Security
  - Every value is treated as untrusted. HTML output escapes all text with
    html.escape (quote=True); PDF output escapes ReportLab paragraph markup.
  - The HTML document is self-contained: inline CSS, an inline SVG mark,
    no scripts, no external fonts, images or links to other origins.
  - Table rows and cell text are bounded so a large report cannot produce
    an unbounded document.
"""

import html
import io
import re
from xml.sax.saxutils import escape as xml_escape

from app.security.guardrails import Guardrails


MAX_TABLE_ROWS = 300
MAX_CELL_CHARS = 1500

STATUS_TONE = {
    "MIGRATION_VERIFIED": "ok",
    "MIGRATION_FAILED_RECOVERY_VERIFIED": "warn",
    "MIGRATION_FAILED_ROLLBACK_FAILED": "bad",
    "MANUAL_REVIEW_REQUIRED": "bad",
    "INCONSISTENT_EVIDENCE": "bad",
    "EXECUTED_UNVERIFIED": "bad",
    "MIGRATION_REJECTED": "neutral",
    "APPROVED_NOT_EXECUTED": "warn",
    "AWAITING_HUMAN_DECISION": "warn",
    "INVESTIGATED": "neutral",
    "DISCOVERED": "neutral",
    "NO_EVIDENCE": "neutral",
    "SUPPLEMENTAL_EVIDENCE_ONLY": "neutral",
}


class ReportRenderUnavailable(Exception):
    """The PDF library is not installed (maps to HTTP 503)."""


# ─── Value formatting (shared) ────────────────────────────────────────────────

def fmt(value):
    """Plain-text rendering of a canonical value (bounded)."""
    if value is None:
        text = "—"
    elif isinstance(value, bool):
        text = "yes" if value else "no"
    elif isinstance(value, dict):
        text = "; ".join(f"{k}: {fmt(v)}" for k, v in value.items()) or "—"
    elif isinstance(value, (list, tuple)):
        text = ", ".join(fmt(v) for v in value) or "—"
    else:
        text = str(value)
    if len(text) > MAX_CELL_CHARS:
        text = text[:MAX_CELL_CHARS] + " … (truncated; see JSON export)"
    return text


def _table(columns, rows):
    rows = list(rows)
    shown = rows[:MAX_TABLE_ROWS]
    return {
        "type": "table",
        "columns": columns,
        "rows": [[fmt(c) for c in r] for r in shown],
        "omitted": max(0, len(rows) - len(shown)),
    }


def _kv(pairs):
    return {"type": "kv", "rows": [[k, fmt(v)] for k, v in pairs]}


def _p(text):
    return {"type": "paragraph", "text": fmt(text)}


def _notice(text, tone="neutral"):
    return {"type": "notice", "text": fmt(text), "tone": tone}


def _list(items):
    return {"type": "list", "items": [fmt(i) for i in items]}


def _unavailable(section):
    if isinstance(section, dict) and section.get("status") in ("NOT_AVAILABLE", "NOT_APPLICABLE"):
        return _notice(f"Not available: {section.get('reason') or 'no persisted evidence.'}")
    return None


# ─── Canonical presentation model ─────────────────────────────────────────────

def export_sections(report):
    """Ordered presentation blocks derived only from the canonical report."""
    s = []
    es = report["executive_summary"]
    scope = report["scope"]

    s.append({"id": "summary", "title": "Executive summary", "blocks": [
        _notice(es["headline"], STATUS_TONE.get(es["overall_status"], "neutral")),
        _kv([("Overall status", es["overall_status"]), ("Generation method", es["generation_method"])]),
        _list([f"{p['statement']}" + (f" [evidence: {', '.join(p['evidence'])}]" if p["evidence"] else "")
               for p in es["key_points"]]) if es["key_points"] else _p("No key points: no evidence was recorded."),
    ]})

    s.append({"id": "scope", "title": "Report scope", "blocks": [_kv([
        ("Scope", scope["type"]),
        ("Workflow session", scope.get("session_id")),
        ("Session phase", scope.get("session_phase")),
        ("Investigation", scope.get("investigation_id")),
        ("Investigation session", scope.get("investigation_session_id")),
        ("Supplemental records", scope.get("supplemental_audit_ids")),
        ("Environment", scope.get("environment")),
        ("Session audit list truncated", scope.get("session_audit_truncated")),
    ])]})

    mig = report["migration"]
    vr = report["verification_and_rollback"]
    oa = vr.get("outcome_assessment") or {}
    rec = mig["recommendation"]
    ap = mig["approval"]
    cfg = mig["configuration"]
    blocks = [_kv([
        ("Evidence-derived outcome", oa.get("status")),
        ("Stored workflow report status", vr.get("workflow_final_status")),
        ("Consistent with workflow report", oa.get("consistent_with_workflow_report")),
    ])]
    if oa.get("criteria"):
        blocks.append(_table(["Criterion", "Met", "Detail"],
                             [[c["criterion"], c["met"], c.get("detail")] for c in oa["criteria"]]))
    blocks.append(_unavailable(rec) or _kv([
        ("Recommendation", rec.get("description")),
        ("Priority", rec.get("priority")),
        ("Performance acceptable", rec.get("performance_acceptable")),
        ("Authentication remains classical", rec.get("authentication_remains_classical")),
        ("Recommendation evidence", rec.get("evidence_id")),
    ]))
    blocks.append(_kv([
        ("Human decision", ap.get("status")),
        ("Decided at", ap.get("timestamp")),
        ("Rejection reason", ap.get("rejection_reason")),
        ("Bound to recommended configuration", ap.get("bound_to_recommendation")),
        ("Decision audit record", ap.get("audit_log_id")),
    ] if ap.get("provenance") == "HUMAN_DECISION" else [("Human decision", ap.get("status")), ("Note", ap.get("reason"))]))
    fields = ("server_group", "client_group", "tls_version", "authentication", "config_version")
    blocks.append(_table(["Configuration", "Before", "Attempted", "Current"],
                         [[f, (cfg.get("before") or {}).get(f), (cfg.get("attempted") or {}).get(f),
                           (cfg.get("current") or {}).get(f)] for f in fields]))
    blocks.append(_unavailable(vr) or _kv([
        ("Verification outcome", vr.get("outcome")),
        ("Negotiated group", vr.get("negotiated_group")),
        ("Signature algorithm", vr.get("signature_algorithm")),
        ("Failure reason", vr.get("failure_reason")),
        ("Rollback status", vr.get("rollback_status")),
        ("Rollback snapshot", vr.get("rollback_snapshot_id")),
        ("Verification audit record", vr.get("audit_log_id")),
        ("Rollback audit record", vr.get("rollback_audit_log_id")),
    ]))
    s.append({"id": "migration", "title": "Migration recommendation, decision and outcome", "blocks": blocks})

    cf = report["cryptographic_findings"]
    d = cf["tls_discovery"]
    blocks = [_unavailable(d) or _kv([
        ("Provenance", d.get("provenance")), ("Protocol", d.get("protocol")),
        ("Negotiated group", d.get("negotiated_group")), ("Key establishment", d.get("key_establishment")),
        ("Cipher suite", d.get("cipher_suite")), ("Signature algorithm", d.get("signature_algorithm")),
        ("Authentication", d.get("authentication")), ("Certificate verified", d.get("certificate_verified")),
        ("Audit record", d.get("audit_log_id")),
    ])]
    if cf["supplemental_tls_experiments"]:
        blocks.append(_table(
            ["Audit record", "Experiment", "Auth profile", "Expected", "Actual", "Test passed", "Group", "Key establishment"],
            [[t["audit_log_id"], t.get("experiment"), t.get("authentication_profile"), t.get("expected_outcome"),
              t.get("actual_outcome"), t.get("test_passed"), t.get("negotiated_group"), t.get("key_establishment")]
             for t in cf["supplemental_tls_experiments"]]))
    if cf["supplemental_crypto_experiments"]:
        blocks.append(_table(
            ["Audit record", "Algorithm", "Decryption verified", "Tampering detected", "Agreement verified"],
            [[c["audit_log_id"], c.get("algorithm"), c.get("decryption_verified"), c.get("tampering_detected"),
              c.get("agreement_verified")] for c in cf["supplemental_crypto_experiments"]]))
    s.append({"id": "crypto", "title": "Cryptographic and TLS findings", "blocks": blocks})

    pf = report["performance_findings"]
    sa = pf.get("session_assessment") or {}
    blocks = [_kv([("Status", pf.get("status")), ("Session assessment", sa.get("status")),
                   ("Provenance", sa.get("provenance")), ("Findings", sa.get("findings") or sa.get("reason"))])]
    if pf["supplemental_benchmarks"]:
        blocks.append(_table(
            ["Audit record", "Algorithm", "Iterations", "Payload (B)", "Verified", "Mean total (ms)"],
            [[b["audit_log_id"], b.get("algorithm"), b.get("iterations"), b.get("payload_bytes"),
              b.get("verified_iterations"), b.get("mean_total_ms")] for b in pf["supplemental_benchmarks"]]))
        blocks.append(_p("Benchmarks are wall-clock measurements on a development machine and are indicative only."))
    s.append({"id": "performance", "title": "Performance findings", "blocks": blocks})

    ai = report["ai_investigation"]
    blocks = [_unavailable(ai) or _kv([("Investigation", ai.get("investigation_id")),
                                        ("Investigation session", ai.get("investigation_session_id")),
                                        ("Missing audit references", ai.get("missing_audit_references")),
                                        ("Out-of-scope audit references", ai.get("out_of_scope_audit_references"))])]
    if ai.get("agents"):
        blocks.append(_table(
            ["Agent", "Status", "Mode", "Provenance", "Attempts", "Retries performed", "Findings"],
            [[a["agent_id"], a.get("status"), a.get("mode"), a.get("provenance"), a.get("attempts"),
              a.get("retries_performed"), a.get("findings")] for a in ai["agents"]]))
    s.append({"id": "ai", "title": "AI investigation findings", "blocks": blocks})

    se = report["security_experiments"]
    blocks = [_kv([("Status", se["status"])])]
    if se["controlled_experiments"]:
        blocks.append(_table(["Audit record", "Experiment", "Outcome", "Recorded checks"],
                             [[x["audit_log_id"], x.get("experiment"), x.get("outcome"), x.get("recorded_checks")]
                              for x in se["controlled_experiments"]]))
    if se["guardrail_test_suites"]:
        blocks.append(_table(
            ["Audit record", "Total", "Passed", "Failed", "Pass rate", "Per-test association"],
            [[g["audit_log_id"], g.get("total_tests"), g.get("passed_tests"), g.get("failed_tests"),
              g.get("pass_rate"),
              f"{(g.get('results_association') or {}).get('status')} "
              f"({(g.get('results_association') or {}).get('matched')}/{(g.get('results_association') or {}).get('listed')})"]
             for g in se["guardrail_test_suites"]]))
    s.append({"id": "security", "title": "Security experiment findings", "blocks": blocks})

    h = report["hndl_assessment"]
    blocks = [_kv([("Status", h["status"])])]
    if h["assessments"]:
        blocks.insert(0, _notice("Hypothetical simulation: no traffic was captured and no decryption was attempted. "
                                 "The quantum horizon is a user assumption, not a prediction.", "warn"))
        blocks.append(_table(
            ["Audit record", "Source TLS record", "Key establishment", "Data profile", "Horizon (y)",
             "Migration (y)", "Classification", "Analyst"],
            [[x["audit_log_id"], x.get("tls_audit_log_id"), x.get("key_establishment"), x.get("data_profile"),
              x.get("quantum_horizon_years"), x.get("migration_years"), x.get("classification"),
              x.get("analyst_provenance")] for x in h["assessments"]]))
    s.append({"id": "hndl", "title": "HNDL assessment (hypothetical simulation)", "blocks": blocks})

    risks = report["residual_risks"]
    s.append({"id": "risks", "title": "Residual risks", "blocks": [
        _table(["Risk", "Severity", "Description", "Evidence"],
               [[r["risk_id"], r["severity"], r["description"], r["evidence"]] for r in risks])
        if risks else _p("No residual risks were derived from the recorded evidence.")]})
    recs = report["recommendations"]
    s.append({"id": "recommendations", "title": "Recommendations", "blocks": [
        _table(["For risk", "Recommendation"], [[r["for_risk"], r["recommendation"]] for r in recs])
        if recs else _p("No recommendations: no residual risks were derived.")]})

    checks = report["integrity_checks"]
    s.append({"id": "integrity", "title": "Evidence integrity checks", "blocks": [
        _table(["Check", "Passed"], [[c["check"], c["passed"]] for c in checks])
        if checks else _p("No workflow integrity checks apply to this scope.")]})

    ep = report["evidence_provenance"]
    s.append({"id": "provenance", "title": "Evidence provenance", "blocks": [
        _table(["Class", "Meaning"], list(ep["classes"].items())),
        _table(["Evidence", "Source", "Provenance", "Origin"],
               [[i["evidence_id"], i["source"], i["provenance"], i["origin"]] for i in ep["items"]]),
    ]})

    refs = report["audit_references"]
    s.append({"id": "audit", "title": "Audit references", "blocks": [
        _table(["Audit record", "Event type", "Outcome", "Timestamp", "Origin"],
               [[a["log_id"], a["event_type"], a["outcome"], a["timestamp"], a["origin"]] for a in refs])
        if refs else _p("No audit references.")]})

    s.append({"id": "methodology", "title": "Methodology and limitations",
              "blocks": [_list(report["methodology_and_limitations"])]})
    return s


def export_meta(report, content_hash):
    es = report["executive_summary"]
    return {
        "title": "Security Assessment Report",
        "report_id": report["report_id"],
        "schema_version": report["schema_version"],
        "generated_at": report["generated_at"],
        "overall_status": es["overall_status"],
        "tone": STATUS_TONE.get(es["overall_status"], "neutral"),
        "content_hash": content_hash,
    }


# ─── HTML ─────────────────────────────────────────────────────────────────────

def e(value):
    return html.escape(str(value), quote=True)


_CSS = """
:root{--navy:#0A0E1A;--panel:#141828;--line:#1E2438;--violet:#9B4FDE;--cyan:#00D4FF;--text:#E2E8F0;--muted:#94A3B8;
--ok:#34D399;--warn:#FBBF24;--bad:#F87171}
*{box-sizing:border-box}
body{margin:0;background:var(--navy);color:var(--text);font:14px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
.wrap{max-width:1080px;margin:0 auto;padding:28px 20px 60px}
header{display:flex;gap:16px;align-items:center;border-bottom:1px solid var(--line);padding-bottom:18px;margin-bottom:18px}
.brand{font-size:24px;font-weight:800;letter-spacing:.5px}.brand .q{color:var(--cyan)}.brand .v{color:var(--violet)}
.sub{color:var(--muted);font-size:12px;letter-spacing:.2em;text-transform:uppercase}
h1{font-size:26px;margin:4px 0 0}
h2{font-size:17px;margin:30px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line);color:#fff}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px;margin:14px 0}
.meta div{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:8px 12px}
.meta span{display:block;color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.08em}
.mono,code,td,.meta b{overflow-wrap:anywhere;word-break:break-word}
code,.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.badge{display:inline-block;padding:3px 10px;border-radius:999px;font-weight:700;font-size:12px;border:1px solid}
.tone-ok{color:var(--ok);border-color:var(--ok)}.tone-warn{color:var(--warn);border-color:var(--warn)}
.tone-bad{color:var(--bad);border-color:var(--bad)}.tone-neutral{color:var(--cyan);border-color:var(--cyan)}
.notice{border-left:4px solid var(--cyan);background:var(--panel);padding:10px 14px;border-radius:6px;margin:10px 0}
.notice.tone-ok{border-color:var(--ok)}.notice.tone-warn{border-color:var(--warn)}.notice.tone-bad{border-color:var(--bad)}
.notice{color:var(--text)}
.tbl{overflow-x:auto;margin:10px 0}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th,td{border:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
th{background:var(--panel);color:#cbd5e1;font-weight:600}
table.kv th{width:32%}
ul{padding-left:20px}li{margin:4px 0}
.omitted{color:var(--muted);font-size:12px}
footer{margin-top:40px;border-top:1px solid var(--line);padding-top:12px;color:var(--muted);font-size:12px}
@media (max-width:640px){.wrap{padding:16px 12px}h1{font-size:21px}table{font-size:12px}}
@media print{
 :root{--navy:#fff;--panel:#f3f4f6;--line:#cbd5e1;--text:#111827;--muted:#4b5563}
 body{background:#fff;color:#111827;font-size:11px}.wrap{max-width:none;padding:0}
 h2{color:#111827;break-after:avoid}tr,.notice,.meta div{break-inside:avoid}
 thead{display:table-header-group}.tbl{overflow:visible}
 a{color:inherit;text-decoration:none}
}
"""

_LOGO = (
    '<svg width="46" height="52" viewBox="0 0 46 52" aria-hidden="true">'
    '<path d="M23 2 L43 10 V26 C43 38 34 47 23 50 C12 47 3 38 3 26 V10 Z" fill="#141828" stroke="#9B4FDE" stroke-width="2.5"/>'
    '<path d="M15 26 L21 32 L32 19" fill="none" stroke="#00D4FF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
    '</svg>'
)


def _html_block(b):
    t = b["type"]
    if t == "paragraph":
        return f"<p>{e(b['text'])}</p>"
    if t == "notice":
        return f'<div class="notice tone-{e(b["tone"])}">{e(b["text"])}</div>'
    if t == "list":
        return "<ul>" + "".join(f"<li>{e(i)}</li>" for i in b["items"]) + "</ul>"
    if t == "kv":
        rows = "".join(f"<tr><th scope=\"row\">{e(k)}</th><td>{e(v)}</td></tr>" for k, v in b["rows"])
        return f'<div class="tbl"><table class="kv">{rows}</table></div>'
    if t == "table":
        head = "".join(f'<th scope="col">{e(c)}</th>' for c in b["columns"])
        body = "".join("<tr>" + "".join(f"<td>{e(c)}</td>" for c in r) + "</tr>" for r in b["rows"])
        more = (f'<p class="omitted">{b["omitted"]} further rows omitted; see the JSON export.</p>'
                if b["omitted"] else "")
        return f'<div class="tbl"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>{more}'
    return ""


def render_html(report, content_hash):
    meta = export_meta(report, content_hash)
    sections = export_sections(report)
    parts = [
        "<!DOCTYPE html>",
        '<html lang="en"><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        # Defence in depth for files opened locally (the HTTP response also sends a CSP).
        "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; "
        "img-src data:; base-uri 'none'; form-action 'none'\">",
        f"<title>QuantumVault AI · {e(meta['title'])} · {e(meta['report_id'])}</title>",
        f"<style>{_CSS}</style></head><body><div class=\"wrap\">",
        f"<header>{_LOGO}<div><div class=\"brand\"><span class=\"q\">Quantum</span><span class=\"v\">Vault</span> AI</div>"
        "<div class=\"sub\">Post-Quantum Security &amp; Migration Copilot</div></div></header>",
        f"<h1>{e(meta['title'])}</h1>",
        f'<p><span class="badge tone-{e(meta["tone"])}">{e(meta["overall_status"])}</span></p>',
        '<div class="meta">'
        f"<div><span>Report ID</span><b class=\"mono\">{e(meta['report_id'])}</b></div>"
        f"<div><span>Generated</span><b>{e(meta['generated_at'])}</b></div>"
        f"<div><span>Schema</span><b>{e(meta['schema_version'])}</b></div>"
        f"<div><span>Content SHA-256 (verified at export)</span><b class=\"mono\">{e(meta['content_hash'])}</b></div>"
        "</div>",
        '<nav aria-label="Contents"><p>' + " · ".join(
            f'<a href="#{e(sec["id"])}" style="color:#00D4FF">{e(sec["title"])}</a>' for sec in sections) + "</p></nav>",
    ]
    for sec in sections:
        parts.append(f'<section id="{e(sec["id"])}"><h2>{e(sec["title"])}</h2>')
        parts.extend(_html_block(b) for b in sec["blocks"] if b)
        parts.append("</section>")
    parts.append(
        "<footer>Generated deterministically from recorded laboratory evidence by QuantumVault AI. "
        "The SHA-256 value detects modification of the stored report; it is not a digital signature "
        "and the database is not tamper-proof storage. Controlled local laboratory, synthetic data only."
        f"<br>Report {e(meta['report_id'])} · {e(meta['generated_at'])}</footer>"
    )
    parts.append("</div></body></html>")
    document = "".join(parts)
    if Guardrails.PRIVATE_KEY_PATTERN.search(document):
        raise ValueError("Rendered document contains key material.")
    return document


# ─── PDF ──────────────────────────────────────────────────────────────────────

_PDF_REPLACEMENTS = {
    "≤": "<=", "≥": ">=", "→": "->", "←": "<-", "·": "-", "—": "-", "–": "-", "…": "...",
    "’": "'", "‘": "'", "“": '"', "”": '"', "⊕": "XOR", "×": "x",
}


def _pdf_text(value):
    """cp1252-safe, markup-escaped text for ReportLab's built-in fonts."""
    text = fmt(value) if not isinstance(value, str) else value
    for k, v in _PDF_REPLACEMENTS.items():
        text = text.replace(k, v)
    text = text.encode("cp1252", errors="replace").decode("cp1252")
    return xml_escape(text)


_TOKEN = re.compile(r"\S{19,}")


def render_pdf(report, content_hash):
    try:
        from reportlab.lib import colors
        from reportlab.lib.enums import TA_LEFT
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.pdfgen import canvas as rl_canvas
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    except ImportError as exc:  # pragma: no cover - environment dependent
        raise ReportRenderUnavailable("ReportLab is not installed.") from exc

    meta = export_meta(report, content_hash)
    sections = export_sections(report)

    NAVY = colors.HexColor("#0A0E1A")
    VIOLET = colors.HexColor("#7B2FBE")
    CYAN = colors.HexColor("#0891B2")
    LINE = colors.HexColor("#CBD5E1")
    PANEL = colors.HexColor("#F1F5F9")
    TONES = {"ok": colors.HexColor("#047857"), "warn": colors.HexColor("#B45309"),
             "bad": colors.HexColor("#B91C1C"), "neutral": CYAN}

    base = getSampleStyleSheet()
    body = ParagraphStyle("qvBody", parent=base["BodyText"], fontName="Helvetica", fontSize=9, leading=12)
    small = ParagraphStyle("qvSmall", parent=body, fontSize=7.6, leading=9.6)
    # Long tokens (UUIDs, hashes) may break anywhere so they never clip.
    small_wrap = ParagraphStyle("qvSmallWrap", parent=small, wordWrap="CJK")
    head = ParagraphStyle("qvHead", parent=small, fontName="Helvetica-Bold", textColor=colors.white)
    h1 = ParagraphStyle("qvH1", parent=base["Title"], fontName="Helvetica-Bold", fontSize=20, leading=24,
                        alignment=TA_LEFT, textColor=NAVY, spaceAfter=4)
    h2 = ParagraphStyle("qvH2", parent=base["Heading2"], fontName="Helvetica-Bold", fontSize=12.5, leading=15,
                        textColor=VIOLET, spaceBefore=12, spaceAfter=5, keepWithNext=1)
    brand = ParagraphStyle("qvBrand", parent=body, fontName="Helvetica-Bold", fontSize=15, leading=18, textColor=NAVY)

    width = A4[0] - 32 * mm

    def hexcolor(c):
        return "#" + c.hexval()[2:]

    def cell(value, header=False, cap=MAX_CELL_CHARS):
        text = value if isinstance(value, str) else fmt(value)
        if len(text) > cap:
            text = text[:cap] + " ... (truncated; see JSON export)"
        if header:
            return Paragraph(_pdf_text(text), head)
        return Paragraph(_pdf_text(text), small_wrap if _TOKEN.search(text) else small)

    def table(columns, rows, kv=False):
        rows = list(rows)
        n = 2 if kv else len(columns or [])
        if n == 0 or (not rows and kv):
            return None
        if not rows:
            rows = [["—"] * n]  # explicit "none" row; never an empty table
        widths = [width * 0.32, width * 0.68] if kv else [width / n] * n
        # Bound each cell so no single row can exceed a page (ReportLab
        # cannot split a row): about 55 lines of 7.6 pt text per cell.
        narrowest = min(widths)
        cap = max(80, min(MAX_CELL_CHARS, int(narrowest / 3.8 * 55)))
        data = ([] if kv else [[cell(c, True) for c in columns]]) + [[cell(c, cap=cap) for c in r] for r in rows]
        t = Table(data, colWidths=widths, repeatRows=0 if kv else 1, hAlign="LEFT")
        style = [
            ("GRID", (0, 0), (-1, -1), 0.4, LINE),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 4), ("RIGHTPADDING", (0, 0), (-1, -1), 4),
            ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]
        if kv:
            style.append(("BACKGROUND", (0, 0), (0, -1), PANEL))
        else:
            style.append(("BACKGROUND", (0, 0), (-1, 0), NAVY))
            style.append(("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, PANEL]))
        t.setStyle(TableStyle(style))
        return t

    story = [
        Paragraph('<font color="#0891B2">Quantum</font><font color="#7B2FBE">Vault</font> AI', brand),
        Paragraph("POST-QUANTUM SECURITY &amp; MIGRATION COPILOT", small),
        Spacer(1, 6),
        Paragraph(_pdf_text(meta["title"]), h1),
        Paragraph(f'<font color="{hexcolor(TONES[meta["tone"]])}"><b>{_pdf_text(meta["overall_status"])}</b></font>',
                  body),
        Spacer(1, 6),
        table(None, [["Report ID", meta["report_id"]], ["Generated", meta["generated_at"]],
                     ["Schema", meta["schema_version"]],
                     ["Content SHA-256 (verified at export)", meta["content_hash"]]], kv=True),
        Spacer(1, 4),
    ]

    for sec in sections:
        story.append(Paragraph(_pdf_text(sec["title"]), h2))
        for b in sec["blocks"]:
            if not b:
                continue
            t = b["type"]
            if t == "paragraph":
                story.append(Paragraph(_pdf_text(b["text"]), body))
            elif t == "notice":
                colour = TONES.get(b["tone"], CYAN)
                n = Table([[Paragraph(_pdf_text(b["text"]), body)]], colWidths=[width])
                n.setStyle(TableStyle([("LINEBEFORE", (0, 0), (0, -1), 3, colour),
                                       ("BACKGROUND", (0, 0), (-1, -1), PANEL),
                                       ("LEFTPADDING", (0, 0), (-1, -1), 7)]))
                story.append(n)
            elif t == "list":
                for item in b["items"]:
                    story.append(Paragraph("- " + _pdf_text(item), body))
            elif t in ("kv", "table"):
                tb = table(b.get("columns"), b["rows"], kv=(t == "kv"))
                if tb is not None:
                    story.append(tb)
                if b.get("omitted"):
                    story.append(Paragraph(f"{b['omitted']} further rows omitted; see the JSON export.", small))
            story.append(Spacer(1, 4))

    report_id = meta["report_id"]
    generated = meta["generated_at"]

    class NumberedCanvas(rl_canvas.Canvas):
        """Two-pass canvas: 'Page X of Y' without blank trailing pages."""
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self._pages = []

        def showPage(self):
            self._pages.append(dict(self.__dict__))
            self._startPage()

        def save(self):
            total = len(self._pages)
            for state in self._pages:
                self.__dict__.update(state)
                self.setFont("Helvetica", 7.5)
                self.setFillColor(colors.HexColor("#475569"))
                self.drawString(16 * mm, 10 * mm, f"QuantumVault AI - Report {report_id} - Generated {generated}")
                self.drawRightString(A4[0] - 16 * mm, 10 * mm, f"Page {self._pageNumber} of {total}")
                self.setStrokeColor(LINE)
                self.line(16 * mm, 13 * mm, A4[0] - 16 * mm, 13 * mm)
                super().showPage()
            super().save()

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        leftMargin=16 * mm, rightMargin=16 * mm, topMargin=16 * mm, bottomMargin=20 * mm,
        title=f"QuantumVault AI Security Assessment Report {report_id}",
        author="QuantumVault AI", subject=f"Report {report_id}",
        creator="QuantumVault AI report_render", pageCompression=0,
    )
    doc.build([x for x in story if x is not None], canvasmaker=NumberedCanvas)
    return buffer.getvalue()


def safe_filename(report_id, extension):
    """Filename built only from the UUID characters of the report id."""
    clean = re.sub(r"[^0-9a-fA-F-]", "", str(report_id))[:36] or "report"
    return f"quantumvault-report-{clean}.{extension}"
