import uuid
from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Header, Request, status
from sqlalchemy.orm import Session
import jwt

from backend.database import get_db
from backend.models import ManagerAccount, PropertyAccount, RoomModel, RegisterStateModel
from backend.schemas import (
    ManagerRegisterRequest, ManagerLoginRequest, RegisterRequest, LoginRequest,
    UserProfileResponse, ProfileUpdateRequest, ManagerCreateRequest, ManagerUpdateRequest, ChangePasswordRequest
)
from backend.app.services.event_bus import broadcast_sync
from backend.app.core.config import SECRET_KEY, ALGORITHM, DEFAULT_ROOMS
from backend.app.core.security import (
    hash_password, verify_password, create_access_token,
    get_current_property, get_manager_me, resolve_caller_role
)
from backend.app.core.formatters import format_property_response
from backend.app.core.commission import get_staff_salaries, save_staff_salaries
from backend.app.core.rate_limit import auth_rate_limiter


def _save_manager_salary(db: Session, mgr_user: ManagerAccount, role_label: str, prop: Optional[PropertyAccount], monthly_salary: float):
    if role_label == "Admin":
        target_firms = [p.firm_id for p in db.query(PropertyAccount).all() if p.firm_id]
    elif prop and prop.firm_id:
        target_firms = [prop.firm_id]
    else:
        target_firms = []
    for fid in target_firms:
        smap = get_staff_salaries(db, fid)
        smap[mgr_user.id] = {
            "staffId": mgr_user.id,
            "name": mgr_user.name,
            "role": role_label,
            "monthlySalary": float(monthly_salary),
        }
        save_staff_salaries(db, fid, smap)


def _read_manager_salary(db: Session, mgr_id: str, role_label: str, prop: Optional[PropertyAccount], all_props: Optional[list] = None) -> float:
    if prop and prop.firm_id:
        entry = get_staff_salaries(db, prop.firm_id).get(mgr_id)
        if isinstance(entry, dict):
            return float(entry.get("monthlySalary") or 0.0)
    if role_label == "Admin":
        props_to_scan = all_props if all_props is not None else db.query(PropertyAccount).all()
        for p in props_to_scan:
            entry = get_staff_salaries(db, p.firm_id).get(mgr_id)
            if isinstance(entry, dict) and entry.get("monthlySalary"):
                return float(entry.get("monthlySalary") or 0.0)
    return 0.0

router = APIRouter(tags=["Authentication & Users"])

@router.get("/auth/system-status")
def get_system_status(db: Session = Depends(get_db)):
    admin = db.query(ManagerAccount).filter(ManagerAccount.role.in_(["Overall Admin", "Super Admin"])).first()
    return {
        "isAdminRegistered": bool(admin)
    }

@router.post("/auth/admin/register")
def register_overall_admin(req: ManagerRegisterRequest, db: Session = Depends(get_db)):
    existing_admin = db.query(ManagerAccount).filter(ManagerAccount.role.in_(["Overall Admin", "Super Admin"])).first()
    if existing_admin:
        raise HTTPException(status_code=400, detail="Super Admin account has already been registered.")

    clean_name = req.name.strip()
    clean_phone = (req.phone or "").strip()
    clean_email = req.email.strip().lower()
    clean_pass = req.password.strip()

    if not clean_name or not clean_email or not clean_pass:
        raise HTTPException(status_code=400, detail="Please fill out all required admin registration fields.")
    if len(clean_pass) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters long.")

    existing_email = db.query(ManagerAccount).filter(ManagerAccount.email.ilike(clean_email)).first()
    if existing_email:
        raise HTTPException(status_code=400, detail=f'Email "{clean_email}" is already registered.')

    mgr_id = f"admin_{int(datetime.utcnow().timestamp())}_{uuid.uuid4().hex[:4]}"
    admin_mgr = ManagerAccount(
        id=mgr_id,
        name=clean_name,
        email=clean_email,
        phone=clean_phone if clean_phone else None,
        password_hash=hash_password(clean_pass),
        role="Super Admin"
    )
    db.add(admin_mgr)
    db.commit()
    db.refresh(admin_mgr)

    token = create_access_token({
        "sub": mgr_id,
        "manager_id": mgr_id,
        "role": admin_mgr.role,
        "email": admin_mgr.email
    })
    return {
        "token": token,
        "manager": {
            "id": admin_mgr.id,
            "name": admin_mgr.name,
            "email": admin_mgr.email,
            "phone": admin_mgr.phone,
            "role": admin_mgr.role,
            "properties": [],
            "activeProperty": None
        }
    }

@router.post("/auth/manager/register")
def register_manager(req: ManagerRegisterRequest, db: Session = Depends(get_db)):
    existing_admin = db.query(ManagerAccount).filter(ManagerAccount.role.in_(["Overall Admin", "Super Admin"])).first()
    if existing_admin:
        raise HTTPException(
            status_code=403,
            detail="Public manager self-registration is disabled. Please use an invitation link from your Super Admin."
        )
    clean_name = req.name.strip()
    clean_email = req.email.strip().lower()
    clean_pass = req.password.strip()

    if not clean_name or not clean_email or not clean_pass:
        raise HTTPException(status_code=400, detail="Please fill out all manager registration fields.")
    if len(clean_pass) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters long.")

    existing = db.query(ManagerAccount).filter(ManagerAccount.email.ilike(clean_email)).first()
    if existing:
        raise HTTPException(status_code=400, detail=f'Manager "{clean_email}" is already registered.')

    mgr_id = f"mgr_{int(datetime.utcnow().timestamp())}_{uuid.uuid4().hex[:4]}"
    new_mgr = ManagerAccount(
        id=mgr_id,
        name=clean_name,
        email=clean_email,
        password_hash=hash_password(clean_pass),
        role="Property Manager"
    )
    db.add(new_mgr)
    db.commit()
    db.refresh(new_mgr)

    token = create_access_token({
        "sub": mgr_id,
        "manager_id": mgr_id,
        "role": "Manager",
        "email": new_mgr.email
    })
    return {
        "token": token,
        "manager": {
            "id": new_mgr.id,
            "name": new_mgr.name,
            "email": new_mgr.email,
            "role": new_mgr.role,
            "properties": [],
            "activeProperty": None
        }
    }

@router.post("/auth/manager/login")
def login_manager(req: ManagerLoginRequest, request: Request, db: Session = Depends(get_db)):
    auth_rate_limiter.check(request, "login")
    clean_id = req.identity.strip().lower()
    clean_pass = req.password.strip()

    if not clean_id or not clean_pass:
        raise HTTPException(status_code=400, detail="Please enter identity and password.")

    matched = db.query(ManagerAccount).filter(
        (ManagerAccount.email.ilike(clean_id)) |
        (ManagerAccount.name.ilike(clean_id)) |
        (ManagerAccount.phone == clean_id)
    ).first()

    if not matched:
        prop_account = db.query(PropertyAccount).filter(
            (PropertyAccount.firm_name.ilike(clean_id)) |
            (PropertyAccount.name.ilike(clean_id)) |
            (PropertyAccount.email.ilike(clean_id))
        ).first()
        if prop_account and verify_password(clean_pass, prop_account.password_hash):
            if not prop_account.manager_id:
                mgr_id = f"mgr_{int(datetime.utcnow().timestamp())}_{uuid.uuid4().hex[:4]}"
                new_mgr = ManagerAccount(
                    id=mgr_id,
                    name=prop_account.name,
                    email=prop_account.email,
                    password_hash=prop_account.password_hash,
                    role="Property Manager"
                )
                db.add(new_mgr)
                prop_account.manager_id = mgr_id
                db.commit()
                matched = new_mgr
            else:
                matched = db.query(ManagerAccount).filter(ManagerAccount.id == prop_account.manager_id).first()

    is_valid_pass = False
    if matched:
        is_valid_pass = verify_password(clean_pass, matched.password_hash) or (
            bool(matched.temp_password_hash) and verify_password(clean_pass, matched.temp_password_hash)
        )

    if not matched or not is_valid_pass:
        auth_rate_limiter.record_failure(request, "login")
        raise HTTPException(status_code=400, detail="Invalid email/username or password.")

    auth_rate_limiter.clear(request, "login")

    is_super = matched.role in ["Overall Admin", "Super Admin"]
    is_admin = matched.role == "Admin"
    if is_super or is_admin:
        props = db.query(PropertyAccount).all()
    else:
        props = db.query(PropertyAccount).filter(PropertyAccount.manager_id == matched.id).all()

    prop_responses = [format_property_response(p) for p in props]
    effective_role = "Super Admin" if is_super else ("Admin" if is_admin else "Manager")
    token = create_access_token({
        "sub": matched.id,
        "manager_id": matched.id,
        "role": effective_role,
        "email": matched.email
    })
    return {
        "token": token,
        "manager": {
            "id": matched.id,
            "name": matched.name,
            "email": matched.email,
            "role": effective_role,
            "properties": prop_responses,
            "activeProperty": prop_responses[0] if prop_responses else None
        }
    }

@router.get("/auth/manager/me")
def get_manager_me_route(
    authorization: Optional[str] = Header(None),
    x_property_id: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    return get_manager_me(authorization=authorization, x_property_id=x_property_id, db=db)

@router.post("/auth/register")
def register_property(req: RegisterRequest, db: Session = Depends(get_db)):
    existing_admin = db.query(ManagerAccount).filter(ManagerAccount.role.in_(["Overall Admin", "Super Admin"])).first()
    if existing_admin:
        raise HTTPException(
            status_code=403,
            detail="Public property self-registration is disabled. Contact Super Admin to provision a new property."
        )
    clean_firm = req.firmName.strip()
    clean_name = req.name.strip()
    clean_email = (req.email or "").strip().lower()
    clean_pass = req.password.strip()

    if not clean_firm or not clean_name or not clean_pass:
        raise HTTPException(status_code=400, detail="Please fill out all registration fields.")

    existing = db.query(PropertyAccount).filter(
        (PropertyAccount.firm_name.ilike(clean_firm)) |
        (PropertyAccount.name.ilike(clean_name)) |
        (PropertyAccount.email.ilike(clean_email) if clean_email else False)
    ).first()

    if existing:
        raise HTTPException(
            status_code=400,
            detail=f'Property "{clean_firm}" or Manager "{clean_name}" is already registered.'
        )

    firm_id = f"firm_{int(datetime.utcnow().timestamp())}_{uuid.uuid4().hex[:4]}"
    parts = clean_name.split(" ")
    initials = (parts[0][0] + parts[1][0]).upper() if len(parts) >= 2 else clean_name[:2].upper()
    email_val = clean_email or f"{clean_name.lower().replace(' ', '')}@property.com"

    clean_code = (req.propertyCode or "").strip().upper()
    if not clean_code:
        words = clean_firm.split()
        prefix = "".join(w[0] for w in words if w.isalnum())[:4].upper() or "PR"
        clean_code = f"{prefix}-{uuid.uuid4().hex[:4].upper()}"

    new_account = PropertyAccount(
        firm_id=firm_id,
        property_code=clean_code,
        firm_name=clean_firm,
        name=clean_name,
        email=email_val,
        password_hash=hash_password(clean_pass),
        initials=initials,
        session_timeout_minutes=15
    )
    db.add(new_account)

    for rm in DEFAULT_ROOMS:
        db.add(RoomModel(firm_id=firm_id, room_number=rm))

    db.add(RegisterStateModel(firm_id=firm_id, is_open=True))
    db.commit()
    db.refresh(new_account)

    token = create_access_token({"firm_id": firm_id})
    user_data = UserProfileResponse(
        firmId=new_account.firm_id,
        propertyCode=new_account.property_code,
        firmName=new_account.firm_name,
        name=new_account.name,
        managerId=new_account.manager_id,
        ownerName=new_account.owner_name,
        ownerPhone=new_account.owner_phone,
        tnebNumber=new_account.tneb_number,
        email=new_account.email,
        firmLogo=new_account.firm_logo,
        eSignature=new_account.e_signature,
        sessionTimeoutMinutes=new_account.session_timeout_minutes,
        role=new_account.role,
        initials=new_account.initials,
        loginTime=datetime.now().strftime("%I:%M %p")
    )
    return {"token": token, "user": user_data}

@router.post("/auth/login")
def login_property(req: LoginRequest, request: Request, db: Session = Depends(get_db)):
    auth_rate_limiter.check(request, "login")
    clean_id = req.identity.strip().lower()
    clean_pass = req.password.strip()

    if not clean_id or not clean_pass:
        raise HTTPException(status_code=400, detail="Please enter identity and password.")

    matched = db.query(PropertyAccount).filter(
        (PropertyAccount.firm_name.ilike(clean_id)) |
        (PropertyAccount.name.ilike(clean_id)) |
        (PropertyAccount.email.ilike(clean_id))
    ).first()

    if not matched or not verify_password(clean_pass, matched.password_hash):
        auth_rate_limiter.record_failure(request, "login")
        raise HTTPException(
            status_code=400,
            detail="Invalid Property Manager credentials or incorrect password."
        )

    auth_rate_limiter.clear(request, "login")

    token = create_access_token({"firm_id": matched.firm_id})
    user_data = UserProfileResponse(
        firmId=matched.firm_id,
        propertyCode=matched.property_code,
        firmName=matched.firm_name,
        name=matched.name,
        managerId=matched.manager_id,
        ownerName=matched.owner_name,
        ownerPhone=matched.owner_phone,
        tnebNumber=matched.tneb_number,
        email=matched.email,
        firmLogo=matched.firm_logo,
        eSignature=matched.e_signature,
        address=matched.address,
        phone=matched.phone,
        sessionTimeoutMinutes=matched.session_timeout_minutes or 15,
        role=matched.role or "Property Manager",
        initials=matched.initials or "PM",
        loginTime=datetime.now().strftime("%I:%M %p")
    )
    return {"token": token, "user": user_data}

@router.get("/auth/me", response_model=UserProfileResponse)
def get_me(current_user: PropertyAccount = Depends(get_current_property)):
    return UserProfileResponse(
        firmId=current_user.firm_id,
        propertyCode=current_user.property_code,
        firmName=current_user.firm_name,
        name=current_user.name,
        managerId=current_user.manager_id,
        ownerName=current_user.owner_name,
        ownerPhone=current_user.owner_phone,
        tnebNumber=current_user.tneb_number,
        email=current_user.email,
        firmLogo=current_user.firm_logo,
        eSignature=current_user.e_signature,
        address=current_user.address,
        phone=current_user.phone,
        mapLocation=getattr(current_user, "map_location", None),
        checkinBufferMinutes=getattr(current_user, "checkin_buffer_minutes", 120) or 120,
        sessionTimeoutMinutes=current_user.session_timeout_minutes or 15,
        role=current_user.role or "Property Manager",
        initials=current_user.initials or "PM",
        loginTime=datetime.now().strftime("%I:%M %p")
    )

@router.put("/auth/profile", response_model=UserProfileResponse)
def update_profile(
    req: ProfileUpdateRequest,
    authorization: Optional[str] = Header(None),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    caller_role = resolve_caller_role(authorization, db)

    is_prop_edit = False
    if req.firmName is not None and req.firmName.strip() != (current_user.firm_name or ""):
        is_prop_edit = True
    if req.propertyCode is not None and req.propertyCode.strip().upper() != (current_user.property_code or ""):
        is_prop_edit = True
    if req.firmLogo is not None and req.firmLogo != current_user.firm_logo:
        is_prop_edit = True
    if req.ownerName is not None and req.ownerName.strip() != (current_user.owner_name or ""):
        is_prop_edit = True
    if req.ownerPhone is not None and req.ownerPhone.strip() != (current_user.owner_phone or ""):
        is_prop_edit = True
    if req.tnebNumber is not None and req.tnebNumber.strip() != (current_user.tneb_number or ""):
        is_prop_edit = True

    if is_prop_edit and caller_role not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(
            status_code=403,
            detail="Only Super Admin is authorized to edit property details. Admins and Managers cannot edit properties."
        )

    if req.sessionTimeoutMinutes is not None and not (1 <= req.sessionTimeoutMinutes <= 480):
        raise HTTPException(status_code=400, detail="Session timeout must be between 1 and 480 minutes.")

    if req.firmName is not None:
        current_user.firm_name = req.firmName.strip()
    if req.propertyCode is not None:
        current_user.property_code = req.propertyCode.strip().upper()
    if req.ownerName is not None:
        current_user.owner_name = req.ownerName.strip()
    if req.ownerPhone is not None:
        current_user.owner_phone = req.ownerPhone.strip()
    if req.tnebNumber is not None:
        current_user.tneb_number = req.tnebNumber.strip()
    if req.name is not None:
        current_user.name = req.name.strip()
        parts = current_user.name.split(" ")
        current_user.initials = (parts[0][0] + parts[1][0]).upper() if len(parts) >= 2 else current_user.name[:2].upper()
    if req.email is not None:
        current_user.email = req.email.strip().lower()
    if req.firmLogo is not None:
        current_user.firm_logo = req.firmLogo or None
    if req.eSignature is not None:
        current_user.e_signature = req.eSignature or None
    if req.address is not None:
        current_user.address = req.address.strip()
    if req.phone is not None:
        current_user.phone = req.phone.strip()
    if req.sessionTimeoutMinutes is not None:
        current_user.session_timeout_minutes = req.sessionTimeoutMinutes

    db.commit()
    db.refresh(current_user)

    return UserProfileResponse(
        firmId=current_user.firm_id,
        propertyCode=current_user.property_code,
        firmName=current_user.firm_name,
        name=current_user.name,
        managerId=current_user.manager_id,
        ownerName=current_user.owner_name,
        ownerPhone=current_user.owner_phone,
        tnebNumber=current_user.tneb_number,
        email=current_user.email,
        firmLogo=current_user.firm_logo,
        eSignature=current_user.e_signature,
        address=current_user.address,
        phone=current_user.phone,
        mapLocation=getattr(current_user, "map_location", None),
        checkinBufferMinutes=getattr(current_user, "checkin_buffer_minutes", 120) or 120,
        sessionTimeoutMinutes=current_user.session_timeout_minutes or 15,
        role=current_user.role or "Property Manager",
        initials=current_user.initials or "PM",
        loginTime=datetime.now().strftime("%I:%M %p")
    )

@router.post("/auth/change-password")
def change_password(
    req: ChangePasswordRequest,
    request: Request,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    auth_rate_limiter.check(request, "change_password")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication token required.")
    token = authorization.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        manager_id = payload.get("manager_id") or payload.get("sub")
        firm_id = payload.get("firm_id")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token session.")

    clean_current = req.currentPassword.strip()
    clean_new = req.newPassword.strip()

    if not clean_current or not clean_new:
        raise HTTPException(status_code=400, detail="Please provide both current and new passwords.")

    if len(clean_new) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters long.")

    if manager_id:
        mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
        if not mgr:
            raise HTTPException(status_code=404, detail="User account not found.")

        is_curr_valid = verify_password(clean_current, mgr.password_hash) or (
            bool(mgr.temp_password_hash) and verify_password(clean_current, mgr.temp_password_hash)
        )
        if not is_curr_valid:
            auth_rate_limiter.record_failure(request, "change_password")
            raise HTTPException(status_code=400, detail="Current password does not match.")

        auth_rate_limiter.clear(request, "change_password")
        # Clear temporary passwords permanently once the user sets a new personal password
        mgr.temp_password_hash = None
        mgr.temp_password_plain = None
        mgr.password_hash = hash_password(clean_new)
        props = db.query(PropertyAccount).filter(PropertyAccount.manager_id == mgr.id).all()
        for p in props:
            p.password_hash = mgr.password_hash

        db.commit()
        return {"success": True, "message": "Password changed successfully."}

    elif firm_id:
        prop = db.query(PropertyAccount).filter(PropertyAccount.firm_id == firm_id).first()
        if not prop:
            raise HTTPException(status_code=404, detail="Property account not found.")

        if not verify_password(clean_current, prop.password_hash):
            auth_rate_limiter.record_failure(request, "change_password")
            raise HTTPException(status_code=400, detail="Current password does not match.")

        auth_rate_limiter.clear(request, "change_password")
        prop.password_hash = hash_password(clean_new)
        db.commit()
        return {"success": True, "message": "Password changed successfully."}

    raise HTTPException(status_code=401, detail="Unauthorized.")

@router.post("/managers/create")
def create_manager_account(
    req: ManagerCreateRequest,
    db: Session = Depends(get_db),
    mgr_token_payload: dict = Depends(get_manager_me)
):
    caller_role = mgr_token_payload.get("role")
    if caller_role not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Unauthorized to create user accounts.")

    target_role = "Admin" if req.role == "Admin" else "Manager"
    if target_role == "Admin" and caller_role not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin can create Admin accounts.")

    clean_name = req.name.strip()
    clean_email = req.email.strip().lower()
    clean_pass = req.tempPassword.strip()
    prop_id = req.propertyId.strip()

    if not clean_name or not clean_email or not clean_pass:
        raise HTTPException(status_code=400, detail="Please fill in all user fields.")

    if len(clean_pass) < 6:
        raise HTTPException(status_code=400, detail="Temporary password must be at least 6 characters.")

    prop = None
    if prop_id and prop_id != "all":
        prop = db.query(PropertyAccount).filter(PropertyAccount.firm_id == prop_id).first()
        if not prop and target_role == "Manager":
            raise HTTPException(status_code=404, detail="Selected property was not found.")

    hashed_pass = hash_password(clean_pass)
    existing_mgr = db.query(ManagerAccount).filter(ManagerAccount.email.ilike(clean_email)).first()
    if existing_mgr:
        if existing_mgr.role in ["Overall Admin", "Super Admin"] and caller_role not in ["Overall Admin", "Super Admin"]:
            raise HTTPException(status_code=403, detail="Cannot modify a Super Admin account.")
        if existing_mgr.role == "Admin" and caller_role not in ["Overall Admin", "Super Admin"]:
            raise HTTPException(status_code=403, detail="Only Super Admin can modify an Admin account.")
        existing_mgr.name = clean_name
        existing_mgr.password_hash = hashed_pass
        existing_mgr.temp_password_hash = hashed_pass
        existing_mgr.temp_password_plain = clean_pass
        existing_mgr.role = target_role
        mgr_user = existing_mgr
    else:
        prefix = "admin" if target_role == "Admin" else "mgr"
        mgr_id = f"{prefix}_{int(datetime.utcnow().timestamp())}_{uuid.uuid4().hex[:4]}"
        mgr_user = ManagerAccount(
            id=mgr_id,
            name=clean_name,
            email=clean_email,
            password_hash=hashed_pass,
            temp_password_hash=hashed_pass,
            temp_password_plain=clean_pass,
            role=target_role,
            created_by=mgr_token_payload.get("id")
        )
        db.add(mgr_user)
        db.flush()

    if prop and target_role == "Manager":
        prop.manager_id = mgr_user.id
        prop.name = mgr_user.name
        prop.email = clean_email
        prop.password_hash = mgr_user.password_hash

    db.commit()
    db.refresh(mgr_user)
    if prop:
        db.refresh(prop)

    saved_salary = 0.0
    if req.monthlySalary is not None and req.monthlySalary >= 0:
        saved_salary = float(req.monthlySalary)
        _save_manager_salary(db, mgr_user, target_role, prop, saved_salary)
    else:
        saved_salary = _read_manager_salary(db, mgr_user.id, target_role, prop)

    broadcast_sync(None, "STAFF_UPDATED", {"id": mgr_user.id})

    return {
        "success": True,
        "message": f"{target_role} '{clean_name}' created successfully.",
        "manager": {
            "id": mgr_user.id,
            "name": mgr_user.name,
            "email": mgr_user.email,
            "role": target_role,
            "propertyId": prop.firm_id if prop else "All",
            "propertyCode": prop.property_code if prop else ("ALL" if target_role == "Admin" else ""),
            "propertyName": prop.firm_name if prop else "All Super Admin Properties",
            "monthlySalary": saved_salary,
            "tempPassword": clean_pass
        }
    }

@router.get("/managers")
def list_managers(
    db: Session = Depends(get_db),
    mgr_token_payload: dict = Depends(get_manager_me)
):
    caller_role = mgr_token_payload.get("role")
    if caller_role not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Unauthorized to view users.")

    if caller_role in ["Overall Admin", "Super Admin"]:
        users = db.query(ManagerAccount).filter(ManagerAccount.role.in_(["Admin", "Manager", "Property Manager"])).all()
    else:
        users = db.query(ManagerAccount).filter(ManagerAccount.role.in_(["Manager", "Property Manager"])).all()

    props = db.query(PropertyAccount).all()
    prop_by_mgr = {p.manager_id: p for p in props if p.manager_id}

    result = []
    for m in users:
        assigned_prop = prop_by_mgr.get(m.id)
        role_label = "Admin" if m.role == "Admin" else "Manager"
        result.append({
            "id": m.id,
            "name": m.name,
            "email": m.email,
            "role": role_label,
            "createdAt": m.created_at.isoformat() if m.created_at else None,
            "propertyId": assigned_prop.firm_id if assigned_prop else None,
            "propertyCode": assigned_prop.property_code if assigned_prop else ("ALL" if role_label == "Admin" else None),
            "propertyName": assigned_prop.firm_name if assigned_prop else ("All Properties" if role_label == "Admin" else "Unassigned"),
            "monthlySalary": _read_manager_salary(db, m.id, role_label, assigned_prop, props),
            "canViewConfidential": bool(m.can_view_confidential),
            "tempPassword": m.temp_password_plain if caller_role in ["Overall Admin", "Super Admin"] else None
        })
    return result

@router.put("/managers/{manager_id}")
def update_manager_account(
    manager_id: str,
    req: ManagerUpdateRequest,
    db: Session = Depends(get_db),
    mgr_token_payload: dict = Depends(get_manager_me)
):
    caller_role = mgr_token_payload.get("role")
    caller_id = mgr_token_payload.get("id")
    if caller_role not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Unauthorized to edit staff accounts.")

    mgr_user = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
    if not mgr_user:
        raise HTTPException(status_code=404, detail="Staff account not found.")

    if mgr_user.role in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Cannot modify a Super Admin account here.")
    if mgr_user.role == "Admin" and caller_role not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin can edit an Admin account.")

    if req.role is not None:
        target_role = "Admin" if req.role == "Admin" else "Manager"
        if target_role == "Admin" and caller_role not in ["Overall Admin", "Super Admin"]:
            raise HTTPException(status_code=403, detail="Only Super Admin can assign the Admin role.")
        if mgr_user.id == caller_id and target_role != mgr_user.role:
            raise HTTPException(status_code=400, detail="You cannot change your own role.")
        mgr_user.role = target_role

    if req.name is not None:
        clean_name = req.name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Full name cannot be empty.")
        mgr_user.name = clean_name

    if req.email is not None:
        clean_email = req.email.strip().lower()
        if len(clean_email) < 3:
            raise HTTPException(status_code=400, detail="Username or email must be at least 3 characters.")
        conflict = db.query(ManagerAccount).filter(
            ManagerAccount.email.ilike(clean_email),
            ManagerAccount.id != mgr_user.id
        ).first()
        if conflict:
            raise HTTPException(status_code=400, detail=f'Login "{clean_email}" is already used by another account.')
        mgr_user.email = clean_email

    if req.tempPassword is not None and req.tempPassword.strip():
        clean_pass = req.tempPassword.strip()
        if len(clean_pass) < 6:
            raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
        hashed_pass = hash_password(clean_pass)
        mgr_user.password_hash = hashed_pass
        mgr_user.temp_password_hash = hashed_pass
        mgr_user.temp_password_plain = clean_pass

    final_role = "Admin" if mgr_user.role == "Admin" else "Manager"
    assigned_prop = None

    if final_role == "Admin":
        for p in db.query(PropertyAccount).filter(PropertyAccount.manager_id == mgr_user.id).all():
            p.manager_id = None
    else:
        if req.propertyId is not None:
            clean_prop_id = req.propertyId.strip()
            if clean_prop_id in ("", "all", "unassigned"):
                for p in db.query(PropertyAccount).filter(PropertyAccount.manager_id == mgr_user.id).all():
                    p.manager_id = None
            else:
                assigned_prop = db.query(PropertyAccount).filter(PropertyAccount.firm_id == clean_prop_id).first()
                if not assigned_prop:
                    raise HTTPException(status_code=404, detail="Selected property was not found.")
                for p in db.query(PropertyAccount).filter(
                    PropertyAccount.manager_id == mgr_user.id,
                    PropertyAccount.firm_id != clean_prop_id
                ).all():
                    p.manager_id = None
                assigned_prop.manager_id = mgr_user.id
        else:
            assigned_prop = db.query(PropertyAccount).filter(PropertyAccount.manager_id == mgr_user.id).first()

        for p in db.query(PropertyAccount).filter(PropertyAccount.manager_id == mgr_user.id).all():
            p.name = mgr_user.name
            p.email = mgr_user.email
            p.password_hash = mgr_user.password_hash

    db.commit()
    db.refresh(mgr_user)
    if assigned_prop:
        db.refresh(assigned_prop)

    if req.monthlySalary is not None and req.monthlySalary >= 0:
        _save_manager_salary(db, mgr_user, final_role, assigned_prop, float(req.monthlySalary))
    current_sal = _read_manager_salary(db, mgr_user.id, final_role, assigned_prop)

    broadcast_sync(None, "STAFF_UPDATED", {"id": mgr_user.id})

    return {
        "success": True,
        "message": f"{final_role} '{mgr_user.name}' updated successfully.",
        "manager": {
            "id": mgr_user.id,
            "name": mgr_user.name,
            "email": mgr_user.email,
            "role": final_role,
            "propertyId": assigned_prop.firm_id if assigned_prop else None,
            "propertyCode": assigned_prop.property_code if assigned_prop else ("ALL" if final_role == "Admin" else None),
            "propertyName": assigned_prop.firm_name if assigned_prop else ("All Properties" if final_role == "Admin" else "Unassigned"),
            "monthlySalary": current_sal,
            "tempPassword": mgr_user.temp_password_plain if caller_role in ["Overall Admin", "Super Admin"] else None
        }
    }

@router.delete("/managers/{manager_id}")
def delete_manager_account(
    manager_id: str,
    db: Session = Depends(get_db),
    mgr_token_payload: dict = Depends(get_manager_me)
):
    caller_role = mgr_token_payload.get("role")
    caller_id = mgr_token_payload.get("id")
    if caller_role not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Unauthorized to delete staff accounts.")

    mgr_user = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
    if not mgr_user:
        raise HTTPException(status_code=404, detail="Staff account not found.")

    if mgr_user.id == caller_id:
        raise HTTPException(status_code=400, detail="You cannot delete your own active account.")
    if mgr_user.role in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Cannot delete a Super Admin account.")
    if mgr_user.role == "Admin" and caller_role not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin can delete an Admin account.")

    for p in db.query(PropertyAccount).filter(PropertyAccount.manager_id == mgr_user.id).all():
        p.manager_id = None

    deleted_name = mgr_user.name
    db.delete(mgr_user)
    db.commit()
    broadcast_sync(None, "STAFF_UPDATED", {"id": manager_id, "deleted": True})
    return {"success": True, "message": f"Account '{deleted_name}' removed successfully."}

@router.post("/auth/impersonate/{user_id}")
def impersonate_user(
    user_id: str,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = authorization.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        mgr_id = payload.get("manager_id")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token.")

    caller = db.query(ManagerAccount).filter(ManagerAccount.id == mgr_id).first() if mgr_id else None
    if not caller or caller.role not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin can switch to view as other users.")

    target_user = db.query(ManagerAccount).filter(ManagerAccount.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="Target user account not found.")

    target_role = "Admin" if target_user.role == "Admin" else ("Super Admin" if target_user.role in ["Overall Admin", "Super Admin"] else "Manager")
    impersonation_token = create_access_token({
        "sub": target_user.id,
        "manager_id": target_user.id,
        "role": target_role,
        "email": target_user.email,
        "impersonated_by": caller.id
    })
    return {
        "success": True,
        "token": impersonation_token,
        "targetUser": {
            "id": target_user.id,
            "name": target_user.name,
            "email": target_user.email,
            "role": target_role
        }
    }

