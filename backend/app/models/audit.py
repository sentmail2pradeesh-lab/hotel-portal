import uuid
from datetime import datetime
from sqlalchemy import Column, String, DateTime, Text, JSON
from backend.database import Base

class AuditLogModel(Base):
    __tablename__ = "audit_logs"

    id = Column(String(128), primary_key=True, default=lambda: f"aud_{uuid.uuid4().hex}")
    property_id = Column(String(191), nullable=False, index=True)
    user_id = Column(String(128), nullable=False, index=True)
    user_name = Column(String(255), nullable=False)
    action = Column(String(64), nullable=False, index=True)  # e.g., "BOOKING_CREATED", "CHECK_IN", "CHECK_OUT", "RATE_OVERRIDE"
    entity_type = Column(String(64), nullable=False, index=True)  # "booking", "room", "bill", "expense"
    entity_id = Column(String(128), nullable=False, index=True)
    before_state = Column(JSON, nullable=True)
    after_state = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)

