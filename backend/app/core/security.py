import os
import hmac
from datetime import datetime, timedelta
from typing import Optional
from fastapi import Depends, HTTPException, status, Header
from sqlalchemy.orm import Session
import jwt
import bcrypt

from backend.database import get_db
from backend.models import ManagerAccount, PropertyAccount, BookingModel
from backend.app.core.config import SECRET_KEY, ALGORITHM
from backend.app.core.formatters import format_property_response

def hash_password(password: str) -> str:
    pwd_bytes = password.encode('utf-8')[:72]
    salt = bcrypt.gensalt(rounds=10)
    return bcrypt.hashpw(pwd_bytes, salt).decode('utf-8')

def verify_password(plain_password: str, hashed_password: str) -> bool:
    if not plain_password or not hashed_password:
        return False
    if hashed_password.startswith(("$2a$", "$2b$", "$2y$")):
        try:
            pwd_bytes = plain_password.encode('utf-8')[:72]
            hash_bytes = hashed_password.encode('utf-8')
            return bcrypt.checkpw(pwd_bytes, hash_bytes)
        except Exception:
            return False
    # Constant-time comparison only for legacy non-bcrypt hashes
    return hmac.compare_digest(plain_password.encode('utf-8'), hashed_password.encode('utf-8'))

def resolve_caller_role(authorization: Optional[str], db: Session) -> str:
    """Resolve the live database role of the authenticated caller from the Bearer token."""
    if not authorization or not authorization.startswith("Bearer "):
        return "Property"
    token = authorization.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except Exception:
        return "Property"
    manager_id = payload.get("manager_id")
    if manager_id:
        mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
        if mgr and mgr.role:
            return mgr.role
    return "Property"

def verify_property_access(payload: dict, firm_id: str, db: Session) -> bool:
    """Verify that the decoded JWT payload has authorized access to the target property firm_id."""
    manager_id = payload.get("manager_id")
    if manager_id:
        mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
        if not mgr:
            return False
        if mgr.role in ["Overall Admin", "Super Admin", "Admin"]:
            return bool(db.query(PropertyAccount.firm_id).filter(
                (PropertyAccount.firm_id == firm_id) | (PropertyAccount.property_code == firm_id)
            ).first())
        return bool(db.query(PropertyAccount.firm_id).filter(
            ((PropertyAccount.firm_id == firm_id) | (PropertyAccount.property_code == firm_id)),
            PropertyAccount.manager_id == manager_id
        ).first())
    token_firm_id = payload.get("firm_id")
    return bool(token_firm_id and token_firm_id == firm_id)

def create_access_token(data: dict) -> str:
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(days=7)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def get_current_property(
    authorization: Optional[str] = Header(None),
    x_property_id: Optional[str] = Header(None),
    db: Session = Depends(get_db)
) -> PropertyAccount:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid authentication token."
        )
    token = authorization.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        manager_id: Optional[str] = payload.get("manager_id")
        firm_id: Optional[str] = payload.get("firm_id")
    except Exception:
        raise HTTPException(status_code=401, detail="Could not validate credentials.")

    clean_prop_id = x_property_id.strip() if x_property_id else None
    if clean_prop_id in ["null", "undefined", ""]:
        clean_prop_id = None

    if manager_id:
        mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
        if not mgr:
            raise HTTPException(status_code=401, detail="Manager session is no longer valid.")
        is_privileged = mgr.role in ["Overall Admin", "Super Admin", "Admin"]
        if clean_prop_id:
            if is_privileged:
                prop = db.query(PropertyAccount).filter(
                    (PropertyAccount.firm_id == clean_prop_id) | (PropertyAccount.property_code == clean_prop_id)
                ).first()
            else:
                prop = db.query(PropertyAccount).filter(
                    ((PropertyAccount.firm_id == clean_prop_id) | (PropertyAccount.property_code == clean_prop_id)),
                    PropertyAccount.manager_id == manager_id
                ).first()
            if prop:
                return prop
            raise HTTPException(status_code=404, detail="Selected property was not found or is not assigned to this account.")
        if is_privileged:
            raise HTTPException(status_code=400, detail="Select a property before continuing.")
        prop = db.query(PropertyAccount).filter(PropertyAccount.manager_id == manager_id).first()
        if prop:
            return prop
        raise HTTPException(status_code=404, detail="No properties found under this manager account.")
    elif firm_id:
        prop = db.query(PropertyAccount).filter(PropertyAccount.firm_id == firm_id).first()
        if prop:
            return prop
        raise HTTPException(status_code=404, detail="Property account not found.")

    raise HTTPException(status_code=401, detail="Invalid token payload.")

def get_manager_me(
    authorization: Optional[str] = Header(None),
    x_property_id: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid authentication token.")
    token = authorization.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        manager_id = payload.get("manager_id")
        firm_id = payload.get("firm_id")
    except Exception:
        raise HTTPException(status_code=401, detail="Could not validate credentials.")

    if manager_id:
        mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
        if not mgr:
            raise HTTPException(status_code=404, detail="Manager account not found.")

        is_super = mgr.role in ["Overall Admin", "Super Admin"]
        is_admin = mgr.role == "Admin"
        if is_super or is_admin:
            props = db.query(PropertyAccount).all()
        else:
            props = db.query(PropertyAccount).filter(PropertyAccount.manager_id == mgr.id).all()

        prop_responses = [format_property_response(p) for p in props]

        active_prop = None
        if x_property_id:
            active_prop = next((p for p in prop_responses if p.firmId == x_property_id), None)
        if not active_prop and prop_responses:
            active_prop = prop_responses[0]

        effective_role = "Super Admin" if is_super else ("Admin" if is_admin else "Manager")
        return {
            "id": mgr.id,
            "name": mgr.name,
            "email": mgr.email,
            "phone": getattr(mgr, "phone", None),
            "canViewConfidential": mgr.role in ["Overall Admin", "Super Admin", "Admin"] or bool(mgr.can_view_confidential),
            "role": effective_role,
            "properties": prop_responses,
            "activeProperty": active_prop
        }
    elif firm_id:
        prop = db.query(PropertyAccount).filter(PropertyAccount.firm_id == firm_id).first()
        if not prop:
            raise HTTPException(status_code=404, detail="Property not found.")
        prop_resp = format_property_response(prop)
        return {
            "id": f"mgr_{prop.firm_id}",
            "name": prop.name,
            "email": prop.email,
            "role": "Property Manager",
            "properties": [prop_resp],
            "activeProperty": prop_resp
        }
    raise HTTPException(status_code=401, detail="Invalid token payload.")

def require_property_staff_access(authorization: Optional[str], db: Session, firm_id: str):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid authentication token.")
    try:
        payload = jwt.decode(authorization.split(" ")[1], SECRET_KEY, algorithms=[ALGORITHM])
    except Exception:
        raise HTTPException(status_code=401, detail="Could not validate credentials.")

    manager_id = payload.get("manager_id")
    if manager_id:
        mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
        if mgr and mgr.role in ["Overall Admin", "Super Admin", "Admin"]:
            return
        if mgr and db.query(PropertyAccount).filter(
            PropertyAccount.firm_id == firm_id,
            PropertyAccount.manager_id == mgr.id
        ).first():
            return
    elif payload.get("firm_id") == firm_id:
        return
    raise HTTPException(status_code=403, detail="You do not have access to this property's staff.")

def confidential_access_allowed(authorization: Optional[str], db: Session) -> bool:
    if not authorization or not authorization.startswith("Bearer "):
        return False
    try:
        payload = jwt.decode(authorization.split(" ")[1], SECRET_KEY, algorithms=[ALGORITHM])
    except Exception:
        return False
    manager_id = payload.get("manager_id")
    if not manager_id:
        return False
    mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
    if not mgr:
        return False
    return mgr.role in ["Overall Admin", "Super Admin", "Admin"] or bool(mgr.can_view_confidential)

def confidential_booking_ids(db: Session, firm_id: Optional[str] = None) -> set:
    query = db.query(BookingModel.id).filter(BookingModel.is_confidential == True)
    if firm_id:
        query = query.filter(BookingModel.firm_id == firm_id)
    return {row[0] for row in query.all()}

