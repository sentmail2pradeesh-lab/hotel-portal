import os
import json
import hmac
from datetime import datetime, timezone, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Header, BackgroundTasks, UploadFile, File
from sqlalchemy.orm import Session
import jwt

from backend.database import get_db, engine, Base
from backend.models import (
    PropertyAccount, RoomModel, BookingModel, ExpenseModel,
    BillModel, RegisterStateModel, FeatureToggleModel, ManagerAccount, EmployeeModel
)
from backend.schemas import (
    RegisterStateResponse, FeatureToggleRequest, ExpenseResponse,
    CommissionSettingsRequest, SalaryAdvanceCreateRequest, StaffSalaryUpdateRequest
)
from backend.app.core.config import (
    SECRET_KEY, ALGORITHM, DEFAULT_ROOMS,
    DEFAULT_ADMIN_FEATURES, DEFAULT_MANAGER_FEATURES
)
from backend.app.core.commission import (
    get_commission_settings, save_commission_settings,
    get_staff_salaries, save_staff_salaries
)
from backend.app.core.security import get_current_property, confidential_booking_ids, resolve_caller_role
from backend.app.core.formatters import format_booking_response, format_bill_response
from backend.app.services.audit_service import log_audit_event
from backend.app.services.event_bus import broadcast_sync
from backend.app.services.pdf_parser import extract_pdf_table
from backend import backup_service

router = APIRouter(tags=["System & Operations"])

def _local_day_of(timestamp, tz) -> Optional[str]:
    if not timestamp:
        return None
    try:
        parsed = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(tz).strftime("%Y-%m-%d")
    except Exception:
        return None

@router.get("/sync")
def sync_property_data(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    rooms = db.query(RoomModel).filter(RoomModel.firm_id == current_user.firm_id).all()
    if not rooms:
        for rm in DEFAULT_ROOMS:
            db.add(RoomModel(firm_id=current_user.firm_id, room_number=rm, room_type="Standard", is_staff_room=False))
        db.commit()
        rooms = db.query(RoomModel).filter(RoomModel.firm_id == current_user.firm_id).all()
    room_list = sorted([r.room_number for r in rooms], key=lambda x: (x.isdigit(), int(x) if x.isdigit() else x))

    today_str = datetime.now().strftime("%Y-%m-%d")
    bookings = db.query(BookingModel).filter(BookingModel.firm_id == current_user.firm_id).all()
    has_expired_updates = False
    for b in bookings:
        if b.status in ["In-House", "Checked-In"] and b.check_out and b.check_out < today_str:
            b.status = "Completed"
            has_expired_updates = True
    if has_expired_updates:
        db.commit()
    booking_list = [format_booking_response(b) for b in bookings if not b.is_confidential]

    valid_non_staff_rooms = set(r.room_number for r in rooms if not r.is_staff_room)
    active_inhouse_rooms = set(
        b.room for b in bookings
        if b.status in ["In-House", "Checked-In"]
        and b.room and b.room.strip()
        and b.room.strip() in valid_non_staff_rooms
    )
    guaranteed_reserved_rooms = set(
        b.room for b in bookings
        if (b.is_guaranteed or b.is_prepaid or b.booking_type == "Online Pre-paid")
        and b.room and b.room.strip()
        and b.room.strip() in valid_non_staff_rooms
        and b.status not in ["Completed", "Checked-Out", "Cancelled"]
    )
    room_details = []
    for r in rooms:
        is_occ = r.room_number in active_inhouse_rooms
        is_staff = bool(r.is_staff_room)
        is_res = (r.room_number in guaranteed_reserved_rooms) and (not is_occ)
        is_avail = (not is_occ) and (not is_staff) and (not is_res)
        default_clean = "Occupied Dirty" if is_occ else "Clean"
        clean_status = getattr(r, "cleanliness_status", None) or default_clean
        room_details.append({
            "roomNumber": r.room_number,
            "roomType": r.room_type or "Standard",
            "isStaffRoom": is_staff,
            "isOccupied": is_occ,
            "isReserved": is_res,
            "isAvailable": is_avail,
            "cleanlinessStatus": clean_status
        })
    room_details.sort(key=lambda x: (x["roomNumber"].isdigit(), int(x["roomNumber"]) if x["roomNumber"].isdigit() else x["roomNumber"]))

    expenses = db.query(ExpenseModel).filter(ExpenseModel.firm_id == current_user.firm_id).all()
    expense_list = [
        ExpenseResponse(
            id=e.id, date=e.date, category=e.category,
            description=e.description or "", amount=e.amount,
            createdAt=e.created_at
        ) for e in expenses
    ]

    hidden_ids = confidential_booking_ids(db, current_user.firm_id)
    bills = db.query(BillModel).filter(BillModel.firm_id == current_user.firm_id).all()
    bill_list = [format_bill_response(b, current_user.firm_name) for b in bills if b.booking_id not in hidden_ids]

    reg_state = db.query(RegisterStateModel).filter(RegisterStateModel.firm_id == current_user.firm_id).first()
    is_open = reg_state.is_open if reg_state else True

    toggles = db.query(FeatureToggleModel).all()
    feature_toggles = {}
    for t in toggles:
        if t.role.startswith(("comm_", "sal_")):
            continue
        try:
            feature_toggles[t.role] = json.loads(t.features_json)
        except Exception:
            feature_toggles[t.role] = {}
    if "Admin" not in feature_toggles:
        feature_toggles["Admin"] = DEFAULT_ADMIN_FEATURES
    if "Manager" not in feature_toggles:
        feature_toggles["Manager"] = DEFAULT_MANAGER_FEATURES

    commission_settings = get_commission_settings(db, current_user.firm_id)

    return {
        "rooms": room_list,
        "roomDetails": room_details,
        "bookings": booking_list,
        "expenses": expense_list,
        "bills": bill_list,
        "registerStatus": {"isOpen": is_open},
        "featureToggles": feature_toggles,
        "commissionSettings": commission_settings
    }

@router.get("/register-status", response_model=RegisterStateResponse)
def get_register_status(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    state = db.query(RegisterStateModel).filter(RegisterStateModel.firm_id == current_user.firm_id).first()
    if not state:
        state = RegisterStateModel(firm_id=current_user.firm_id, is_open=True)
        db.add(state)
        db.commit()
        db.refresh(state)
    return RegisterStateResponse(isOpen=state.is_open)

@router.post("/register-status/toggle", response_model=RegisterStateResponse)
def toggle_register_status(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    state = db.query(RegisterStateModel).filter(RegisterStateModel.firm_id == current_user.firm_id).first()
    if not state:
        state = RegisterStateModel(firm_id=current_user.firm_id, is_open=False)
        db.add(state)
    else:
        state.is_open = not state.is_open
    db.commit()
    db.refresh(state)
    broadcast_sync(current_user.firm_id, "REGISTER_UPDATED", {"isOpen": state.is_open})
    return RegisterStateResponse(isOpen=state.is_open)

@router.get("/system/feature-toggles")
def get_feature_toggles(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    toggles = db.query(FeatureToggleModel).all()
    result = {}
    for t in toggles:
        if t.role.startswith(("comm_", "sal_")):
            continue
        try:
            result[t.role] = json.loads(t.features_json)
        except Exception:
            result[t.role] = {}
    if "Admin" not in result:
        result["Admin"] = DEFAULT_ADMIN_FEATURES
    if "Manager" not in result:
        result["Manager"] = DEFAULT_MANAGER_FEATURES
    return result

@router.get("/system/commission-settings")
def api_get_commission_settings(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    return get_commission_settings(db, current_user.firm_id)

@router.post("/system/commission-settings")
def api_update_commission_settings(
    req: CommissionSettingsRequest,
    authorization: Optional[str] = Header(None),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    caller_role = resolve_caller_role(authorization, db)
    if caller_role not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin or Admin can update commission rates.")
    if req.guestCommission < 0 or req.pgCommission < 0:
        raise HTTPException(status_code=400, detail="Commission rates cannot be negative.")
    saved = save_commission_settings(db, current_user.firm_id, req.guestCommission, req.pgCommission)
    broadcast_sync(current_user.firm_id, "PROPERTY_SYNC", {"commissionSettings": saved})
    return {"success": True, **saved}

@router.get("/staff/salary-advances")
def get_salary_advances(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    salaries_map = get_staff_salaries(db, current_user.firm_id)

    # Eligible staff: everyone except Super Admin (Admin, Property Manager, Front Desk, House Keeping)
    staff_roster = []
    seen_ids = set()

    # Property Manager assigned to this property (if any) + Admins
    mgrs = db.query(ManagerAccount).filter(ManagerAccount.role.in_(["Admin", "Manager", "Property Manager"])).all()
    for m in mgrs:
        if m.role == "Admin" or m.id == current_user.manager_id:
            if m.id not in seen_ids:
                seen_ids.add(m.id)
                sal_info = salaries_map.get(m.id, {})
                staff_roster.append({
                    "staffId": m.id,
                    "name": m.name,
                    "role": "Admin" if m.role == "Admin" else "Manager",
                    "monthlySalary": float(sal_info.get("monthlySalary") or 0.0),
                })

    # Property Employees (Front Desk, House Keeping, etc.)
    emps = db.query(EmployeeModel).filter(EmployeeModel.firm_id == current_user.firm_id).all()
    for emp in emps:
        if emp.id not in seen_ids:
            seen_ids.add(emp.id)
            sal_info = salaries_map.get(emp.id, {})
            staff_roster.append({
                "staffId": emp.id,
                "name": emp.name,
                "role": emp.role,
                "monthlySalary": float(sal_info.get("monthlySalary") or 0.0),
            })

    # Include any custom staff keys from saved salaries map
    for sid, info in salaries_map.items():
        if sid not in seen_ids and isinstance(info, dict):
            seen_ids.add(sid)
            staff_roster.append({
                "staffId": sid,
                "name": info.get("name") or sid,
                "role": info.get("role") or "Staff",
                "monthlySalary": float(info.get("monthlySalary") or 0.0),
            })

    advance_expenses = (
        db.query(ExpenseModel)
        .filter(
            ExpenseModel.firm_id == current_user.firm_id,
            ExpenseModel.category == "Salary Advance"
        )
        .order_by(ExpenseModel.date.desc(), ExpenseModel.created_at.desc())
        .all()
    )

    advances_by_staff = {}
    logs = []
    for e in advance_expenses:
        desc = e.description or ""
        sid = None
        if "[StaffID:" in desc:
            sid = desc.split("[StaffID:", 1)[1].split("]", 1)[0].strip()
        if sid:
            advances_by_staff[sid] = advances_by_staff.get(sid, 0.0) + float(e.amount or 0.0)
        logs.append({
            "id": e.id,
            "staffId": sid,
            "date": e.date,
            "description": desc,
            "amount": float(e.amount or 0.0),
            "createdAt": e.created_at,
        })

    for member in staff_roster:
        taken = advances_by_staff.get(member["staffId"], 0.0)
        member["advanceTaken"] = taken
        member["remainingSalary"] = max(0.0, member["monthlySalary"] - taken) if member["monthlySalary"] > 0 else 0.0

    return {"staff": staff_roster, "advances": logs}

@router.post("/staff/salary-advances")
def create_salary_advance(
    req: SalaryAdvanceCreateRequest,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    import uuid
    if (req.amount or 0.0) <= 0:
        raise HTTPException(status_code=400, detail="Advance amount must be greater than 0.")
    if (req.staffRole or "").strip() in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=400, detail="Salary advance is not applicable for Super Admin.")

    salaries_map = get_staff_salaries(db, current_user.firm_id)
    entry = salaries_map.get(req.staffId, {}) if isinstance(salaries_map.get(req.staffId), dict) else {}
    effective_salary = entry.get("monthlySalary", 0.0)
    if req.monthlySalary is not None and req.monthlySalary >= 0:
        effective_salary = float(req.monthlySalary)
        salaries_map[req.staffId] = {
            "staffId": req.staffId,
            "name": req.staffName.strip(),
            "role": req.staffRole.strip(),
            "monthlySalary": effective_salary,
        }
        save_staff_salaries(db, current_user.firm_id, salaries_map)

    exp_id = f"ADV-{int(uuid.uuid4().int % 90000 + 1000)}"
    while db.query(ExpenseModel).filter(ExpenseModel.id == exp_id).first():
        exp_id = f"ADV-{int(uuid.uuid4().int % 90000 + 1000)}"

    notes_part = f" - {req.notes.strip()}" if (req.notes and req.notes.strip()) else ""
    sal_part = f" | Salary: Rs.{int(effective_salary)}" if effective_salary > 0 else ""
    desc = f"Salary Advance: {req.staffName.strip()} ({req.staffRole.strip()}){notes_part}{sal_part} [StaffID:{req.staffId}]"
    now_iso = datetime.utcnow().isoformat() + "Z"

    new_exp = ExpenseModel(
        id=exp_id,
        firm_id=current_user.firm_id,
        date=(req.date or datetime.now().strftime("%Y-%m-%d")).strip()[:50],
        category="Salary Advance",
        description=desc,
        amount=float(req.amount),
        created_at=now_iso,
    )
    db.add(new_exp)
    db.commit()
    db.refresh(new_exp)

    broadcast_sync(current_user.firm_id, "EXPENSE_UPDATED", {"id": new_exp.id})
    return {
        "success": True,
        "expense": ExpenseResponse(
            id=new_exp.id,
            date=new_exp.date,
            category=new_exp.category,
            description=new_exp.description or "",
            amount=new_exp.amount,
            createdAt=new_exp.created_at,
        ),
        "monthlySalary": effective_salary,
    }

@router.put("/staff/salaries/{staff_id}")
def update_staff_salary(
    staff_id: str,
    req: StaffSalaryUpdateRequest,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    if req.monthlySalary < 0:
        raise HTTPException(status_code=400, detail="Monthly salary cannot be negative.")
    if (req.staffRole or "").strip() in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=400, detail="Salary advance is not applicable for Super Admin.")
    salaries_map = get_staff_salaries(db, current_user.firm_id)
    salaries_map[staff_id] = {
        "staffId": staff_id,
        "name": req.staffName.strip(),
        "role": req.staffRole.strip(),
        "monthlySalary": float(req.monthlySalary),
    }
    save_staff_salaries(db, current_user.firm_id, salaries_map)
    broadcast_sync(current_user.firm_id, "EXPENSE_UPDATED", {"staffId": staff_id})
    return {"success": True, "staffId": staff_id, "monthlySalary": float(req.monthlySalary)}

@router.post("/system/feature-toggles")
def update_feature_toggles(
    req: FeatureToggleRequest,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = authorization.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        manager_id = payload.get("manager_id")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token.")

    mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first() if manager_id else None
    if not mgr or mgr.role not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin can configure feature releases.")

    ft = db.query(FeatureToggleModel).filter(FeatureToggleModel.role == req.role).first()
    if not ft:
        ft = FeatureToggleModel(role=req.role, features_json=json.dumps(req.features))
        db.add(ft)
    else:
        ft.features_json = json.dumps(req.features)
    db.commit()
    broadcast_sync(None, "PROPERTY_SYNC", {"role": req.role})
    return {"success": True, "role": req.role, "features": req.features}

@router.post("/bookings/check-auto-archive")
def run_auto_archive_check(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    hotel_tz = timezone(timedelta(hours=5, minutes=30))
    now = datetime.now(hotel_tz)
    today_str = now.strftime("%Y-%m-%d")
    buffer_mins = getattr(current_user, "checkin_buffer_minutes", 120) or 120

    upcoming = db.query(BookingModel).filter(
        BookingModel.firm_id == current_user.firm_id,
        BookingModel.status == "Upcoming",
        BookingModel.is_hidden == False
    ).all()

    archived_count = 0
    for b in upcoming:
        confirmed_day = _local_day_of(b.confirmed_at or b.created_at, hotel_tz)
        if confirmed_day and confirmed_day >= today_str:
            continue
        if b.check_in < today_str:
            b.status = "Archived"
            b.notes = ((b.notes or "") + f" [Auto-Archived: No-show on {b.check_in}]").strip()
            archived_count += 1

    if archived_count > 0:
        db.commit()

    return {"success": True, "archivedCount": archived_count}

def _run_backup_job():
    try:
        result = backup_service.store_backup(engine, Base)
        print(f"[BACKUP] Stored {result['file']} ({result['bytes']} bytes), pruned {result['pruned']} old backup(s).", flush=True)
    except Exception as e:
        print(f"[BACKUP] Failed: {e}", flush=True)

@router.post("/system/backup", status_code=202)
def run_backup(background_tasks: BackgroundTasks, x_backup_token: Optional[str] = Header(None)):
    expected = os.getenv("BACKUP_TOKEN")
    if not expected:
        raise HTTPException(status_code=503, detail="Backups are not configured on this server.")
    if not x_backup_token or not hmac.compare_digest(x_backup_token, expected):
        raise HTTPException(status_code=401, detail="Invalid backup token.")
    background_tasks.add_task(_run_backup_job)
    return {"ok": True, "started": True}

@router.post("/system/night-audit")
def run_night_audit(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    """
    Automated Front Desk Night Audit.
    Reconciles room turnovers, transitions overdue active bookings,
    and calculates end-of-day balances.
    """
    today_str = datetime.now().strftime("%Y-%m-%d")
    overdue_bookings = db.query(BookingModel).filter(
        BookingModel.firm_id == current_user.firm_id,
        BookingModel.status.in_(["In-House", "Checked-In"]),
        BookingModel.check_out < today_str
    ).all()

    reconciled_count = 0
    for b in overdue_bookings:
        b.status = "Completed"
        if b.room and b.room.strip():
            rm = db.query(RoomModel).filter(
                RoomModel.firm_id == current_user.firm_id,
                RoomModel.room_number == b.room.strip()
            ).first()
            if rm:
                rm.cleanliness_status = "Cleaning in Progress"
        reconciled_count += 1

    if reconciled_count > 0:
        db.commit()

    log_audit_event(
        db=db,
        property_id=current_user.firm_id,
        user_id=current_user.firm_id,
        user_name=current_user.name,
        action="NIGHT_AUDIT_RUN",
        entity_type="SYSTEM",
        entity_id=today_str,
        after_state={"reconciled_overdue_stays": reconciled_count, "date": today_str}
    )

    broadcast_sync(current_user.firm_id, "NIGHT_AUDIT_COMPLETED", {"reconciled": reconciled_count, "date": today_str})
    return {
        "success": True,
        "date": today_str,
        "reconciledStays": reconciled_count,
        "message": f"Night audit completed. {reconciled_count} overdue stay(s) reconciled."
    }

@router.post("/import/parse-pdf")
async def parse_import_pdf(
    file: UploadFile = File(...),
    current_user: PropertyAccount = Depends(get_current_property)
):
    """Extract clean, column-aligned tables from uploaded PDF reports (OYO, OTA, Bills, Expenses)."""
    if not file or not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a valid .pdf file.")
    raw_bytes = await file.read()
    if len(raw_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="PDF file exceeds the 10 MB limit.")
    try:
        result = extract_pdf_table(raw_bytes)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Unable to read PDF table: {exc}")
    return result


