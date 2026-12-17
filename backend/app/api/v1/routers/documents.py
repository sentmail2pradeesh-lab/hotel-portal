import os
import re
import uuid
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Header, Query, UploadFile, File, Form
from fastapi.responses import Response
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import PropertyAccount, DocumentModel
from backend.app.core.security import (
    get_current_property,
    confidential_access_allowed,
    confidential_booking_ids
)
from backend import dropbox_storage

router = APIRouter(prefix="/documents", tags=["Documents"])

DOCUMENT_TYPES = {"id_scan", "bill", "report", "backup"}
DOCUMENT_FOLDERS = {"bills", "bookings", "expenses", "docs", "reports", "backups"}
DEFAULT_DOCUMENT_FOLDER = {"id_scan": "docs", "bill": "bills", "report": "reports", "backup": "backups"}
MAX_DOCUMENT_BYTES = 15 * 1024 * 1024

# Strict allowlist to prevent Stored XSS (blocks HTML, SVG, JS, XML)
ALLOWED_MIME_TYPES = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/gif",
    "application/pdf",
    "text/csv",
    "text/plain",
    "application/octet-stream",
}
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf", ".csv", ".txt"}

def safe_path_part(value: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|]+', "_", str(value)).strip().strip(".")
    return cleaned or "document"

def document_to_dict(doc: DocumentModel) -> dict:
    return {
        "id": doc.id,
        "docType": doc.doc_type,
        "refId": doc.ref_id,
        "fileName": doc.file_name,
        "mimeType": doc.mime_type,
        "sizeBytes": doc.size_bytes,
        "createdBy": doc.created_by,
        "createdAt": doc.created_at,
    }

@router.post("")
async def upload_document(
    file: UploadFile = File(...),
    doc_type: str = Form(...),
    ref_id: Optional[str] = Form(None),
    folder: Optional[str] = Form(None),
    file_name: Optional[str] = Form(None),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    if doc_type not in DOCUMENT_TYPES:
        raise HTTPException(status_code=400, detail="Unknown document type.")

    raw_name = file_name or os.path.basename(file.filename or "document")
    name = safe_path_part(raw_name)
    _, ext = os.path.splitext(name.lower())
    content_type = (file.content_type or "application/octet-stream").split(";")[0].strip().lower()

    if content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported or unsafe file type '{content_type}'. Allowed: images, PDF, CSV, TXT.")
    if ext and ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"Unsupported file extension '{ext}'.")

    # Stream-bounded read to avoid memory exhaustion on oversized uploads
    chunks = []
    total_size = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total_size += len(chunk)
        if total_size > MAX_DOCUMENT_BYTES:
            raise HTTPException(status_code=413, detail="The file is larger than 15 MB.")
        chunks.append(chunk)
    data = b"".join(chunks)
    if not data:
        raise HTTPException(status_code=400, detail="The file is empty.")

    folder_name = folder if folder in DOCUMENT_FOLDERS else DEFAULT_DOCUMENT_FOLDER[doc_type]
    property_folder = safe_path_part(current_user.firm_name or current_user.firm_id)
    try:
        dropbox_path = dropbox_storage.upload_file(data, f"{property_folder}/{folder_name}", name)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Dropbox upload failed: {e}")

    doc = DocumentModel(
        id=uuid.uuid4().hex,
        firm_id=current_user.firm_id,
        doc_type=doc_type,
        ref_id=ref_id,
        file_name=name,
        mime_type=content_type,
        size_bytes=len(data),
        dropbox_path=dropbox_path,
        created_by=current_user.name,
        created_at=datetime.now(timezone.utc).isoformat(),
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return document_to_dict(doc)

@router.get("")
def list_documents(
    doc_type: Optional[str] = Query(None),
    ref_id: Optional[str] = Query(None),
    authorization: Optional[str] = Header(None),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    query = db.query(DocumentModel).filter(DocumentModel.firm_id == current_user.firm_id)
    if doc_type:
        query = query.filter(DocumentModel.doc_type == doc_type)
    if ref_id:
        query = query.filter(DocumentModel.ref_id == ref_id)
    docs = query.order_by(DocumentModel.created_at.desc()).all()

    if not confidential_access_allowed(authorization, db):
        hidden_ids = confidential_booking_ids(db, current_user.firm_id)
        docs = [d for d in docs if d.ref_id not in hidden_ids]

    return [document_to_dict(d) for d in docs]

@router.get("/{doc_id}/file")
def get_document_file(
    doc_id: str,
    authorization: Optional[str] = Header(None),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    doc = db.query(DocumentModel).filter(
        DocumentModel.id == doc_id,
        DocumentModel.firm_id == current_user.firm_id
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")

    if doc.ref_id and not confidential_access_allowed(authorization, db):
        if doc.ref_id in confidential_booking_ids(db, current_user.firm_id):
            raise HTTPException(status_code=404, detail="Document not found.")

    try:
        data = dropbox_storage.download_file(doc.dropbox_path)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Dropbox download failed: {e}")

    safe_name = re.sub(r'["\r\n;]+', "", doc.file_name or "document")
    safe_mime = (doc.mime_type or "application/octet-stream").split(";")[0].strip().lower()
    if safe_mime not in ALLOWED_MIME_TYPES:
        safe_mime = "application/octet-stream"

    return Response(
        content=data,
        media_type=safe_mime,
        headers={
            "Content-Disposition": f'inline; filename="{safe_name}"',
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    )
