from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import PropertyAccount
from backend.app.models.audit import AuditLogModel
from backend.app.schemas.audit import AuditLogResponse
from backend.app.core.security import get_current_property

router = APIRouter(prefix="/audit-logs", tags=["Audit Logs"])

@router.get("", response_model=List[AuditLogResponse])
def get_audit_logs(
    entity_type: Optional[str] = Query(None),
    entity_id: Optional[str] = Query(None),
    limit: int = Query(50, le=200),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    query = db.query(AuditLogModel).filter(AuditLogModel.property_id == current_user.firm_id)
    if entity_type:
        query = query.filter(AuditLogModel.entity_type == entity_type)
    if entity_id:
        query = query.filter(AuditLogModel.entity_id == entity_id)

    logs = query.order_by(AuditLogModel.created_at.desc()).limit(limit).all()
    return [
        AuditLogResponse(
            id=l.id,
            propertyId=l.property_id,
            userId=l.user_id,
            userName=l.user_name,
            action=l.action,
            entityType=l.entity_type,
            entityId=l.entity_id,
            beforeState=l.before_state,
            afterState=l.after_state,
            createdAt=l.created_at.isoformat() if l.created_at else ""
        )
        for l in logs
    ]

