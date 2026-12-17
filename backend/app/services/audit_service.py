import uuid
from datetime import datetime
from typing import Optional, Any
from sqlalchemy.orm import Session
from backend.app.models.audit import AuditLogModel

def log_audit_event(
    db: Session,
    property_id: str,
    user_id: str,
    user_name: str,
    action: str,
    entity_type: str,
    entity_id: str,
    before_state: Optional[Any] = None,
    after_state: Optional[Any] = None
) -> Optional[AuditLogModel]:
    try:
        log_entry = AuditLogModel(
            id=f"aud_{uuid.uuid4().hex}",
            property_id=property_id,
            user_id=user_id or "system",
            user_name=user_name or "System",
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            before_state=before_state,
            after_state=after_state,
            created_at=datetime.utcnow()
        )
        db.add(log_entry)
        db.flush()
        return log_entry
    except Exception as e:
        print(f"[AUDIT WARNING] Failed to record audit log: {e}", flush=True)
        return None

