"""
QuantumVault AI - Reports & Evidence Centre API (Step 31A). Mounted at /reports.

Reports are compiled deterministically from persisted evidence, stored
append-only with a SHA-256 content hash, and audited (REPORT_GENERATED).
There are no update or delete endpoints.
"""

import json
import logging
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from app.services import report_generator as rg
from app.services import report_render


router = APIRouter()
logger = logging.getLogger(__name__)


class ReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Workflow session to report on (optional for an evidence-only report).
    session_id: UUID | None = None

    # Explicitly selected standalone experiment audit records.
    supplemental_audit_ids: list[UUID] = Field(default_factory=list, max_length=rg.MAX_SUPPLEMENTAL)


class SupplementalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    supplemental_audit_ids: list[UUID] = Field(default_factory=list, max_length=rg.MAX_SUPPLEMENTAL)


async def _run(operation, *args, **kwargs):
    try:
        return await operation(*args, **kwargs)
    except rg.ReportNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from None
    except rg.ReportCorruptedError:
        # Fail safely: never serve or export content that no longer matches its hash.
        raise HTTPException(
            status_code=409,
            detail="The stored report failed integrity verification. Export refused; see /verify.",
        ) from None
    except rg.ReportIntegrityError:
        raise HTTPException(status_code=500, detail="Report failed integrity or security validation.") from None
    except rg.ReportError as exc:
        # Includes EvidenceBoundaryError; messages are fixed strings plus ids.
        raise HTTPException(status_code=422, detail=str(exc)) from None
    except Exception as exc:
        logger.error("Report operation failed: %s", type(exc).__name__)
        raise HTTPException(status_code=500, detail="Internal report generation error.") from None


def _generated(result):
    report = result["report"]
    return {
        "status": "SUCCESS",
        "report_id": report["report_id"],
        "schema_version": report["schema_version"],
        "overall_status": report["executive_summary"]["overall_status"],
        "content_hash": result["content_hash"],
        "audit_log_id": result["audit_log_id"],
        "report": report,
    }


@router.post("/generate", status_code=201)
async def generate(request: ReportRequest):
    result = await _run(
        rg.generate_report,
        str(request.session_id) if request.session_id else None,
        [str(i) for i in request.supplemental_audit_ids],
    )
    return _generated(result)


@router.post("/{session_id}/generate", status_code=201)
async def generate_for_session(session_id: UUID, request: SupplementalRequest | None = None):
    """Session report (path used by the existing frontend client)."""
    ids = [str(i) for i in (request.supplemental_audit_ids if request else [])]
    result = await _run(rg.generate_report, str(session_id), ids)
    return _generated(result)


@router.get("")
async def list_reports(
    limit: int = Query(default=50, ge=1, le=200),
    session_id: UUID | None = Query(default=None),
):
    reports = await _run(rg.list_reports, limit, str(session_id) if session_id else None)
    return {"status": "SUCCESS", "count": len(reports), "reports": reports}


BASE_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
}

HTML_CSP = (
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; "
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
)


def _export_headers(row, extension, disposition="attachment"):
    return {
        **BASE_HEADERS,
        "Content-Disposition": f'{disposition}; filename="{report_render.safe_filename(row.report_id, extension)}"',
        # Hash of the canonical (compact, sorted) JSON form, verified before export.
        "X-Report-Content-SHA256": row.content_hash,
    }


@router.get("/{report_id}")
async def get_report(report_id: UUID):
    row, report = await _run(rg.load_verified, str(report_id))
    return {
        "status": "SUCCESS",
        "report_id": row.report_id,
        "content_hash": row.content_hash,
        "content_intact": True,
        "audit_log_id": row.audit_log_id,
        "report": report,
    }


@router.get("/{report_id}/json")
async def download_json(report_id: UUID):
    row, report = await _run(rg.load_verified, str(report_id))
    body = json.dumps(report, indent=2, sort_keys=True, ensure_ascii=False)
    return Response(content=body, media_type="application/json", headers=_export_headers(row, "json"))


@router.get("/{report_id}/html")
async def download_html(report_id: UUID, download: bool = Query(default=False)):
    """Standalone HTML rendering of the stored canonical report."""
    row, report = await _run(rg.load_verified, str(report_id))
    try:
        # Step 34B.1 (G-2): rendering is CPU-bound; keep the event loop free.
        document = await run_in_threadpool(report_render.render_html, report, row.content_hash)
    except Exception as exc:
        logger.error("HTML rendering failed: %s", type(exc).__name__)
        raise HTTPException(status_code=500, detail="Report rendering failed.") from None
    headers = {
        **_export_headers(row, "html", "attachment" if download else "inline"),
        "Content-Security-Policy": HTML_CSP,
        "X-Frame-Options": "DENY",
    }
    return Response(content=document, media_type="text/html; charset=utf-8", headers=headers)


@router.get("/{report_id}/pdf")
async def download_pdf(report_id: UUID):
    """ReportLab PDF rendering of the stored canonical report."""
    row, report = await _run(rg.load_verified, str(report_id))
    try:
        # Step 34B.1 (G-2): ReportLab rendering runs in a worker thread so one
        # PDF cannot stall every other visitor's requests.
        document = await run_in_threadpool(report_render.render_pdf, report, row.content_hash)
    except report_render.ReportRenderUnavailable:
        raise HTTPException(status_code=503, detail="PDF rendering is unavailable on this server.") from None
    except Exception as exc:
        logger.error("PDF rendering failed: %s", type(exc).__name__)
        raise HTTPException(status_code=500, detail="Report rendering failed.") from None
    return Response(content=document, media_type="application/pdf", headers=_export_headers(row, "pdf"))


@router.get("/{report_id}/verify")
async def verify(report_id: UUID):
    result = await _run(rg.verify_report, str(report_id))
    return {"status": "SUCCESS", **result}
