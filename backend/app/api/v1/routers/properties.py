import uuid
from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy.orm import Session
import jwt

from backend.database import get_db
from backend.models import (
    ManagerAccount, PropertyAccount, RoomModel, BookingModel,
    ExpenseModel, BillModel, EmployeeModel, DocumentModel,
    RegisterStateModel, InvitationModel
)
from backend.schemas import PropertyCreateRequest, PropertyUpdateRequest, PropertyResponse
from backend.app.core.config import SECRET_KEY, ALGORITHM, DEFAULT_ROOMS
from backend.app.core.formatters import format_property_response
from backend.app.services.event_bus import broadcast_sync

router = APIRouter(prefix="/properties", tags=["Properties"])

@router.get("", response_model=List[PropertyResponse])
def get_manager_properties(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing authorization token.")
    token = authorization.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        manager_id = payload.get("manager_id")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token.")

    if not manager_id:
        raise HTTPException(status_code=401, detail="Manager authorization required.")

    mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
    if mgr and (mgr.role in ["Overall Admin", "Super Admin"]):
        props = db.query(PropertyAccount).all()
    else:
        props = db.query(PropertyAccount).filter(PropertyAccount.manager_id == manager_id).all()
    return [format_property_response(p) for p in props]

@router.post("", response_model=PropertyResponse)
def create_property(
    req: PropertyCreateRequest,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing authorization token.")
    token = authorization.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        manager_id = payload.get("manager_id")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token.")

    mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first() if manager_id else None
    if not mgr:
        raise HTTPException(status_code=401, detail="Manager account not found.")

    if mgr.role not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin is authorized to create properties. Admin accounts cannot create properties.")

    clean_code = (req.propertyCode or "").strip().upper()
    clean_firm = (req.firmName or "").strip()
    if not clean_code and not clean_firm:
        raise HTTPException(status_code=400, detail="Property code or name is required.")

    if not clean_code:
        words = clean_firm.split()
        prefix = "".join(w[0] for w in words if w.isalnum())[:4].upper() or "PR"
        clean_code = f"{prefix}-{uuid.uuid4().hex[:4].upper()}"

    if not clean_firm:
        clean_firm = clean_code

    assigned_mgr_id = None
    assigned_mgr_name = mgr.name
    if req.managerId and req.managerId.strip():
        target_mgr = db.query(ManagerAccount).filter(ManagerAccount.id == req.managerId.strip()).first()
        if target_mgr:
            assigned_mgr_id = target_mgr.id
            assigned_mgr_name = target_mgr.name
    elif req.managerName and req.managerName.strip():
        assigned_mgr_name = req.managerName.strip()
    else:
        assigned_mgr_id = mgr.id
        assigned_mgr_name = mgr.name

    owner_name = req.ownerName.strip() if req.ownerName and req.ownerName.strip() else None
    owner_phone = req.ownerPhone.strip() if req.ownerPhone and req.ownerPhone.strip() else None
    tneb_number = req.tnebNumber.strip() if req.tnebNumber and req.tnebNumber.strip() else None

    firm_id = f"firm_{int(datetime.utcnow().timestamp())}_{uuid.uuid4().hex[:4]}"
    parts = assigned_mgr_name.split(" ")
    initials = (parts[0][0] + parts[1][0]).upper() if len(parts) >= 2 else assigned_mgr_name[:2].upper()
    email_val = req.email.strip().lower() if req.email and req.email.strip() else f"{clean_firm.lower().replace(' ', '')}_{uuid.uuid4().hex[:4]}@property.com"
    address_val = req.address.strip() if req.address and req.address.strip() else None
    phone_val = req.phone.strip() if req.phone and req.phone.strip() else None

    new_prop = PropertyAccount(
        manager_id=assigned_mgr_id,
        property_code=clean_code,
        firm_id=firm_id,
        firm_name=clean_firm,
        name=assigned_mgr_name,
        owner_name=owner_name,
        owner_phone=owner_phone,
        tneb_number=tneb_number,
        email=email_val,
        address=address_val,
        phone=phone_val,
        password_hash=mgr.password_hash,
        firm_logo=req.firmLogo,
        e_signature=req.eSignature,
        initials=initials,
        session_timeout_minutes=15,
        map_location=req.mapLocation.strip() if req.mapLocation and req.mapLocation.strip() else None,
        checkin_buffer_minutes=req.checkinBufferMinutes if req.checkinBufferMinutes is not None else 120
    )
    db.add(new_prop)

    if req.initialRooms is not None and len(req.initialRooms) > 0:
        seen_nums = set()
        for rm in req.initialRooms:
            if isinstance(rm, dict):
                r_num = str(rm.get("roomNumber", "")).strip()
                r_type = str(rm.get("roomType", "Standard")).strip() or "Standard"
                r_staff = bool(rm.get("isStaffRoom", False))
            else:
                r_num = str(rm).strip()
                r_type = "Standard"
                r_staff = False
            if r_num and r_num not in seen_nums:
                seen_nums.add(r_num)
                db.add(RoomModel(firm_id=firm_id, room_number=r_num, room_type=r_type, is_staff_room=r_staff))
    elif req.initialRooms is None:
        for rm in DEFAULT_ROOMS:
            db.add(RoomModel(firm_id=firm_id, room_number=rm))

    if req.initialEmployees and isinstance(req.initialEmployees, list):
        for emp in req.initialEmployees:
            if isinstance(emp, dict) and emp.get("name") and emp.get("name").strip():
                emp_id = f"emp_{int(datetime.utcnow().timestamp())}_{uuid.uuid4().hex[:4]}"
                db.add(EmployeeModel(
                    id=emp_id,
                    firm_id=firm_id,
                    name=emp["name"].strip(),
                    role=emp.get("role", "Front Desk").strip(),
                    phone=emp.get("phone", "").strip() or None,
                    email=emp.get("email", "").strip() or None
                ))

    db.add(RegisterStateModel(firm_id=firm_id, is_open=True))
    db.commit()
    db.refresh(new_prop)
    broadcast_sync(None, "PROPERTY_SYNC", {"firmId": firm_id})

    return format_property_response(new_prop)

@router.put("/{firm_id}", response_model=PropertyResponse)
def update_property(
    firm_id: str,
    req: PropertyUpdateRequest,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing authorization token.")
    token = authorization.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        manager_id = payload.get("manager_id")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token.")

    if not manager_id:
        raise HTTPException(status_code=401, detail="Manager authorization required.")

    mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
    if not mgr or mgr.role not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin is authorized to edit properties.")

    prop = db.query(PropertyAccount).filter(PropertyAccount.firm_id == firm_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found.")

    if req.propertyCode is not None and req.propertyCode.strip():
        new_code = req.propertyCode.strip().upper()
        existing = db.query(PropertyAccount).filter(
            PropertyAccount.property_code == new_code,
            PropertyAccount.firm_id != firm_id
        ).first()
        if existing:
            raise HTTPException(
                status_code=400,
                detail=f"Property code '{new_code}' is already used by another property ({existing.firm_name})."
            )
        prop.property_code = new_code

    if req.firmName is not None and req.firmName.strip():
        prop.firm_name = req.firmName.strip()

    if req.managerId is not None:
        clean_mgr_id = req.managerId.strip()
        if clean_mgr_id:
            target_mgr = db.query(ManagerAccount).filter(ManagerAccount.id == clean_mgr_id).first()
            if target_mgr:
                prop.manager_id = target_mgr.id
                prop.name = target_mgr.name
                parts = target_mgr.name.split(" ")
                prop.initials = (parts[0][0] + parts[1][0]).upper() if len(parts) >= 2 else target_mgr.name[:2].upper()
        else:
            prop.manager_id = None
            custom_name = (req.managerName or req.name or "").strip()
            if custom_name:
                prop.name = custom_name
                parts = custom_name.split(" ")
                prop.initials = (parts[0][0] + parts[1][0]).upper() if len(parts) >= 2 else custom_name[:2].upper()
            else:
                prop.name = mgr.name
                parts = mgr.name.split(" ")
                prop.initials = (parts[0][0] + parts[1][0]).upper() if len(parts) >= 2 else mgr.name[:2].upper()
    elif req.managerName is not None or req.name is not None:
        custom_name = (req.managerName or req.name or "").strip()
        if custom_name:
            prop.name = custom_name
            parts = custom_name.split(" ")
            prop.initials = (parts[0][0] + parts[1][0]).upper() if len(parts) >= 2 else custom_name[:2].upper()

    if req.ownerName is not None:
        prop.owner_name = req.ownerName.strip() or None
    if req.ownerPhone is not None:
        prop.owner_phone = req.ownerPhone.strip() or None
    if req.tnebNumber is not None:
        prop.tneb_number = req.tnebNumber.strip() or None
    if req.address is not None:
        prop.address = req.address.strip() or None
    if req.phone is not None:
        prop.phone = req.phone.strip() or None
    if req.email is not None:
        prop.email = req.email.strip().lower() or None
    if req.firmLogo is not None:
        prop.firm_logo = req.firmLogo
    if req.eSignature is not None:
        prop.e_signature = req.eSignature
    if req.mapLocation is not None:
        prop.map_location = req.mapLocation.strip() or None
    if req.checkinBufferMinutes is not None:
        prop.checkin_buffer_minutes = req.checkinBufferMinutes

    db.commit()
    db.refresh(prop)
    broadcast_sync(firm_id, "PROPERTY_SYNC", {"firmId": firm_id})
    return format_property_response(prop)

@router.delete("/{firm_id}")
def delete_property(
    firm_id: str,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing authorization token.")
    token = authorization.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        manager_id = payload.get("manager_id")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token.")

    if not manager_id:
        raise HTTPException(status_code=401, detail="Manager authorization required.")

    mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
    if not mgr or mgr.role not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin is authorized to delete properties.")

    prop = db.query(PropertyAccount).filter(PropertyAccount.firm_id == firm_id).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found.")

    prop_name = prop.firm_name
    db.query(BookingModel).filter(BookingModel.firm_id == firm_id).delete()
    db.query(RoomModel).filter(RoomModel.firm_id == firm_id).delete()
    db.query(ExpenseModel).filter(ExpenseModel.firm_id == firm_id).delete()
    db.query(BillModel).filter(BillModel.firm_id == firm_id).delete()
    db.query(EmployeeModel).filter(EmployeeModel.firm_id == firm_id).delete()
    db.query(DocumentModel).filter(DocumentModel.firm_id == firm_id).delete()
    db.query(RegisterStateModel).filter(RegisterStateModel.firm_id == firm_id).delete()
    db.query(InvitationModel).filter(InvitationModel.property_id == firm_id).delete()

    db.delete(prop)
    db.commit()
    broadcast_sync(None, "PROPERTY_SYNC", {"firmId": firm_id, "deleted": True})

    return {"success": True, "message": f"Property '{prop_name}' deleted successfully."}

