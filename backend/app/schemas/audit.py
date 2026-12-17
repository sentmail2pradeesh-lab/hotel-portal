from pydantic import BaseModel, ConfigDict
from typing import Optional, Any
from datetime import datetime

class AuditLogResponse(BaseModel):
    id: str
    propertyId: str
    userId: str
    userName: str
    action: str
    entityType: str
    entityId: str
    beforeState: Optional[Any] = None
    afterState: Optional[Any] = None
    createdAt: str

    model_config = ConfigDict(from_attributes=True)

