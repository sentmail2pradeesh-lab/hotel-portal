import json
import re
from datetime import datetime, timezone, timedelta
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy.orm import Session
import jwt

from backend.database import get_db
from backend.models import PropertyAccount, RoomModel, BookingModel, ManagerAccount
from backend.schemas import (
    BookingCreate, BookingUpdate, BookingResponse, AllotRoomRequest, EarlyCheckoutRequest,
    BulkImportRequest, BulkImportResponse
)
from backend.app.core.config import SECRET_KEY, ALGORITHM
from backend.app.core.security import (
    get_current_property, get_manager_me,
    confidential_access_allowed
)
from backend.app.core.formatters import derive_payment_status, format_booking_response
from backend.app.services.booking_service import (
    BOOKING_WRITE_LOCK, generate_next_booking_id, BookingService
)
from backend.app.services.audit_service import log_audit_event
from backend.app.services.event_bus import broadcast_sync

router = APIRouter(tags=["Bookings"])

@router.get("/bookings", response_model=List[BookingResponse])
def get_bookings(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    today_str = datetime.now().strftime("%Y-%m-%d")
    bookings = db.query(BookingModel).filter(BookingModel.firm_id == current_user.firm_id).all()
    has_expired_updates = False
    for b in bookings:
        if b.status in ["In-House", "Checked-In"] and b.check_out and b.check_out < today_str:
            b.status = "Completed"
            has_expired_updates = True
    if has_expired_updates:
        db.commit()
    res = [format_booking_response(b) for b in bookings if not b.is_confidential]
    return res

@router.get("/bookings/confidential", response_model=List[BookingResponse])
def list_confidential_bookings(
    authorization: Optional[str] = Header(None),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    if not confidential_access_allowed(authorization, db):
        raise HTTPException(status_code=403, detail="You do not have access to hidden bookings.")
    rows = db.query(BookingModel).filter(
        BookingModel.firm_id == current_user.firm_id,
        BookingModel.is_confidential == True
    ).order_by(BookingModel.check_in.desc()).all()
    return [format_booking_response(b) for b in rows]

@router.patch("/managers/{manager_id}/confidential-access")
def set_manager_confidential_access(
    manager_id: str,
    body: dict,
    mgr_token_payload: dict = Depends(get_manager_me),
    db: Session = Depends(get_db)
):
    if mgr_token_payload.get("role") not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Only admin accounts can change hidden-booking access.")
    mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
    if not mgr:
        raise HTTPException(status_code=404, detail="Manager not found.")
    mgr.can_view_confidential = bool(body.get("canViewConfidential"))
    db.commit()
    return {"id": mgr.id, "canViewConfidential": bool(mgr.can_view_confidential)}

@router.get("/bookings/all-properties")
def list_bookings_all_properties(
    mgr_payload: dict = Depends(get_manager_me),
    db: Session = Depends(get_db)
):
    if mgr_payload.get("role") not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Only admin accounts can view bookings across all properties.")
    props = {p.firm_id: p for p in db.query(PropertyAccount).all()}
    rows = []
    for b in db.query(BookingModel).filter(BookingModel.is_confidential == False).order_by(BookingModel.created_at.desc()).all():
        data = format_booking_response(b).model_dump()
        prop = props.get(b.firm_id)
        data["propertyCode"] = (prop.property_code if prop else None) or ""
        data["propertyName"] = (prop.firm_name if prop else None) or ""
        rows.append(data)
    return rows

@router.post("/bookings", response_model=BookingResponse)
def create_booking(
    req: BookingCreate,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db),
    authorization: Optional[str] = Header(None)
):
    if req.isConfidential and not confidential_access_allowed(authorization, db):
        raise HTTPException(status_code=403, detail="You do not have access to create hidden bookings.")
    with BOOKING_WRITE_LOCK:
        booking_id = None
        if req.id:
            existing = db.query(BookingModel).filter(BookingModel.id == req.id).first()
            if not existing:
                booking_id = req.id

        if not booking_id:
            booking_id = generate_next_booking_id(db)

        now_iso = datetime.utcnow().isoformat() + "Z"
        effective_booking_type = req.bookingType or ("Online Pre-paid" if req.isPrepaid else "Walk-in")
        effective_is_prepaid = bool(req.isPrepaid or (effective_booking_type == "Online Pre-paid"))

        effective_is_guaranteed = bool(
            req.isGuaranteed or
            effective_is_prepaid or
            (req.paidVia in ["UPI", "Credit Card", "Debit Card", "Net Banking"] and req.amountPaid and req.amountPaid > 0)
        )

        if (req.amountPaid is not None and req.amountPaid < 0) or (req.totalAmount is not None and req.totalAmount < 0):
            raise HTTPException(status_code=400, detail="Booking monetary amounts cannot be negative.")
        if (req.adults is not None and req.adults < 0) or (req.children is not None and req.children < 0) or (req.guestCount is not None and req.guestCount < 0):
            raise HTTPException(status_code=400, detail="Guest counts cannot be negative.")

        adults_cnt = req.adults if (req.adults is not None and req.adults > 0) else 1
        children_cnt = req.children if (req.children is not None and req.children >= 0) else 0
        total_guest_cnt = req.guestCount if (req.guestCount is not None and req.guestCount > 0) else (adults_cnt + children_cnt)

        is_draft = (req.status == "Draft")

        clean_in = (req.checkIn or "").strip()
        clean_out = (req.checkOut or "").strip()
        if not clean_in or not clean_out:
            raise HTTPException(status_code=400, detail="Check-in and check-out dates are mandatory.")
        if clean_out <= clean_in:
            raise HTTPException(status_code=400, detail="Check-out date must be strictly after check-in date.")

        allocated_room = req.room.strip() if (req.room and req.room.strip()) else ""
        if (req.status or "Upcoming") in ["In-House", "Checked-In"] and not allocated_room:
            raise HTTPException(status_code=400, detail="Cannot create an In-House stay without an allotted room suite.")
        room_rec = None
        if allocated_room and not is_draft:
            room_rec = db.query(RoomModel).filter(
                RoomModel.firm_id == current_user.firm_id,
                RoomModel.room_number == allocated_room
            ).first()
            if not room_rec:
                raise HTTPException(status_code=400, detail=f"Room suite '{allocated_room}' does not exist in property inventory.")
            if room_rec.is_staff_room:
                raise HTTPException(status_code=400, detail=f"Room '{allocated_room}' is a designated staff room and cannot be assigned to guests.")

            BookingService.check_room_collision_with_lock(
                db=db,
                firm_id=current_user.firm_id,
                room=allocated_room,
                check_in=clean_in,
                check_out=clean_out
            )

        doc_type = req.idCardType
        if not doc_type and req.documents and len(req.documents) > 0:
            doc_type = req.documents[0].get("type")
        if not is_draft and (not doc_type or not str(doc_type).strip()):
            raise HTTPException(status_code=400, detail="Identity Document Type is mandatory for stay registration.")

        clean_paid_via = req.paidVia or "Cash"
        if not is_draft and "upi" in clean_paid_via.lower() and not (req.txnId and req.txnId.strip()):
            raise HTTPException(status_code=400, detail="Transaction ID / UTR is mandatory for UPI payments.")

        docs_json = json.dumps(req.documents[:5]) if req.documents else "[]"
        id_card_val = req.idCard
        id_card_name_val = req.idCardName or "ID Document"
        id_card_type_val = doc_type or "Aadhaar Card"
        id_card_num_val = req.idCardNumber or ""
        if req.documents and len(req.documents) > 0:
            first_doc = req.documents[0]
            if isinstance(first_doc, dict):
                id_card_val = first_doc.get("dataUrl") or id_card_val
                id_card_name_val = first_doc.get("name") or id_card_name_val
                id_card_type_val = first_doc.get("type") or id_card_type_val
                id_card_num_val = first_doc.get("number") or id_card_num_val

        clean_guest_name = req.guestName.strip() if (req.guestName and req.guestName.strip()) else ("Draft Booking" if is_draft else "")
        if not clean_guest_name:
            raise HTTPException(status_code=400, detail="Guest name is required.")

        clean_total = float(req.totalAmount if (req.totalAmount is not None and req.totalAmount > 0) else (req.amountPaid or 0.0))
        clean_paid = float(req.amountPaid or 0.0)
        if clean_total > 0 and clean_paid > clean_total:
            raise HTTPException(status_code=400, detail="Amount paid cannot exceed total booking amount.")
        calculated_p_status = derive_payment_status(clean_total, clean_paid, clean_paid_via, effective_is_prepaid)
        clean_p_status = req.paymentStatus or calculated_p_status
        if clean_total > 0 and clean_paid < clean_total and clean_p_status == "Fully Paid":
            clean_p_status = "Unpaid" if clean_paid <= 0 else "Partially Paid"

        new_b = BookingModel(
            id=booking_id,
            manual_id=req.manualId.strip() if req.manualId else booking_id,
            firm_id=current_user.firm_id,
            guest_name=clean_guest_name,
            phone=req.phone,
            email=req.email,
            room=allocated_room,
            guest_count=total_guest_cnt,
            adults=adults_cnt,
            children=children_cnt,
            check_in=clean_in,
            check_out=clean_out,
            amount_paid=clean_paid,
            total_amount=clean_total,
            payment_status=clean_p_status,
            paid_via=clean_paid_via,
            txn_id=req.txnId.strip() if req.txnId else None,
            notes=req.notes,
            id_card=id_card_val,
            id_card_name=id_card_name_val,
            id_card_type=id_card_type_val,
            id_card_number=id_card_num_val,
            documents=docs_json,
            status=req.status or "Upcoming",
            booking_type=effective_booking_type,
            is_prepaid=effective_is_prepaid,
            is_guaranteed=effective_is_guaranteed,
            is_hidden=bool(req.isHidden),
            is_confidential=bool(req.isConfidential),
            created_at=now_iso,
            confirmed_at=now_iso if (req.status or "Upcoming") == "Upcoming" else None,
            payment_option=req.paymentOption
        )
        db.add(new_b)
        if (new_b.status in ["In-House", "Checked-In"]) and allocated_room and not is_draft and room_rec is not None:
            room_rec.cleanliness_status = "Occupied Dirty"
        db.commit()
        db.refresh(new_b)

    log_audit_event(
        db=db,
        property_id=current_user.firm_id,
        user_id=current_user.firm_id,
        user_name=current_user.name,
        action="BOOKING_CREATED",
        entity_type="booking",
        entity_id=new_b.id,
        after_state={"guest": new_b.guest_name, "room": new_b.room, "total": new_b.total_amount}
    )

    broadcast_sync(current_user.firm_id, "BOOKING_CREATED", {"id": new_b.id, "room": new_b.room, "guest": new_b.guest_name})
    return format_booking_response(new_b)

def _clean_import_phone(raw_phone: Optional[str]) -> str:
    val = (raw_phone or "").strip()[:50]
    if not val or re.match(r'^0+(\.0+)?$', val) or val.lower() in ("na", "n/a", "-", "none", "null"):
        return ""
    return val


def _resolve_room_for_import(raw_room: Optional[str], valid_rooms_map: dict) -> str:
    if not raw_room:
        return ""
    r_clean = str(raw_room).strip()
    if not r_clean:
        return ""
    matched_rm = valid_rooms_map.get(r_clean.lower())
    if matched_rm:
        return "" if matched_rm.is_staff_room else matched_rm.room_number[:64]
    stripped = re.sub(r'^(?:room|suite|rm|no\.?|#)\s*[-:]?\s*', '', r_clean, flags=re.IGNORECASE).strip()
    matched_rm = valid_rooms_map.get(stripped.lower())
    if matched_rm:
        return "" if matched_rm.is_staff_room else matched_rm.room_number[:64]
    for tok in re.findall(r'[a-z0-9]+(?:-[a-z0-9]+)?', r_clean.lower()):
        matched_rm = valid_rooms_map.get(tok)
        if matched_rm and not matched_rm.is_staff_room:
            return matched_rm.room_number[:64]
    return ""


def _parse_import_booking_fields(item, today_str: str, valid_rooms_map: dict) -> dict:
    in_date = (item.checkIn or "").strip()[:50] or today_str
    out_date = (item.checkOut or "").strip()[:50] or today_str
    if not out_date or out_date < in_date:
        out_date = in_date

    has_explicit_status = bool(item.status and item.status.strip())
    if has_explicit_status:
        raw_status = item.status.strip().lower()
        if raw_status in ["checked in", "checked-in", "in-house", "in house"]:
            stay_status = "In-House"
        elif raw_status in ["checked out", "checked-out", "completed"]:
            stay_status = "Completed"
        elif raw_status in ["cancelled", "canceled"]:
            stay_status = "Cancelled"
        elif raw_status in ["no show", "no-show", "noshow", "archived"]:
            stay_status = "Archived"
        elif raw_status in ["confirmed", "upcoming", "booked", "reserved"]:
            stay_status = "Upcoming"
        else:
            stay_status = item.status.strip()[:64]
    else:
        stay_status = "Completed" if out_date < today_str else "Upcoming"

    allocated_room = _resolve_room_for_import(item.room, valid_rooms_map)
    effective_btype = (item.bookingType or "OTA").strip()[:64]
    raw_paid_via = (item.paidVia or "").strip()
    paid_via_lower = raw_paid_via.lower()
    is_pay_at_hotel = any(k in paid_via_lower for k in ["pay at hotel", "pending", "unpaid", "collect at hotel"])

    tot_amt = float(item.totalAmount or item.amountPaid or 0.0)
    if item.remainingAmount is not None and tot_amt > 0:
        rem_amt = max(0.0, float(item.remainingAmount or 0.0))
        amt_paid = max(0.0, tot_amt - rem_amt)
    else:
        amt_paid = float(item.amountPaid or 0.0)

    if is_pay_at_hotel and not item.isPrepaid and amt_paid == 0:
        effective_paid_via = "Pending"
        amt_paid = 0.0
    elif is_pay_at_hotel and raw_paid_via.lower() in ["pay at hotel", "pending", "unpaid"] and not item.isPrepaid and item.remainingAmount is None:
        effective_paid_via = "Pending"
        if tot_amt > 0 and item.amountPaid:
            amt_paid = 0.0
    elif amt_paid <= 0 and tot_amt > 0 and not item.isPrepaid:
        effective_paid_via = "Pending"
    else:
        effective_paid_via = (raw_paid_via or "Online Pre-paid")[:50]

    is_prepaid = bool(
        item.isPrepaid
        or effective_btype in ["Online Pre-paid", "OYO Prepaid"]
        or ("prepaid" in paid_via_lower or "pre-paid" in paid_via_lower or "online" in paid_via_lower)
    )
    is_guaranteed = bool(item.isGuaranteed or is_prepaid or amt_paid > 0)
    derived_pay_status = item.paymentStatus or derive_payment_status(tot_amt, amt_paid, effective_paid_via, is_prepaid)

    adults_cnt = item.adults if (item.adults and item.adults > 0) else 1
    children_cnt = item.children if (item.children and item.children >= 0) else 0
    total_guests = item.guestCount if (item.guestCount and item.guestCount > 0) else (adults_cnt + children_cnt)

    return {
        "in_date": in_date,
        "out_date": out_date,
        "has_explicit_status": has_explicit_status,
        "stay_status": stay_status,
        "allocated_room": allocated_room,
        "effective_btype": effective_btype,
        "raw_paid_via": raw_paid_via,
        "tot_amt": tot_amt,
        "amt_paid": amt_paid,
        "effective_paid_via": effective_paid_via,
        "is_prepaid": is_prepaid,
        "is_guaranteed": is_guaranteed,
        "derived_pay_status": derived_pay_status,
        "adults_cnt": adults_cnt,
        "children_cnt": children_cnt,
        "total_guests": total_guests,
        "phone": _clean_import_phone(item.phone),
    }


@router.post("/bookings/bulk-import", response_model=BulkImportResponse)
def bulk_import_bookings(
    req: BulkImportRequest,
    authorization: Optional[str] = Header(None),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    caller_role = None
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ")[1]
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            manager_id = payload.get("manager_id")
            if manager_id:
                mgr = db.query(ManagerAccount).filter(ManagerAccount.id == manager_id).first()
                if mgr:
                    caller_role = mgr.role
            elif payload.get("firm_id"):
                caller_role = "Property"
        except Exception:
            pass

    allowed_roles = ["Overall Admin", "Super Admin", "Admin", "Manager", "Property Manager", "Property"]
    if caller_role not in allowed_roles:
        raise HTTPException(
            status_code=403,
            detail="Unauthorized to import external booking files."
        )

    if not req.bookings:
        return BulkImportResponse(
            success=True,
            importedCount=0,
            updatedCount=0,
            skippedDuplicatesCount=0,
            importedBookings=[],
            updatedBookings=[]
        )

    existing_bookings = db.query(BookingModel).filter(BookingModel.firm_id == current_user.firm_id).all()
    existing_by_manual_id = {
        (b.manual_id or "").strip().lower(): b
        for b in existing_bookings
        if b.manual_id and b.manual_id.strip()
    }
    existing_by_id = {b.id: b for b in existing_bookings if b.id}

    # Compute next ASZ-NNN ID once across the whole table to avoid N+1 full-table queries in the loop
    all_db_ids = set(b[0] for b in db.query(BookingModel.id).all() if b[0])
    max_num = 0
    for bid in all_db_ids:
        if bid.startswith("ASZ-"):
            try:
                num_part = int(bid.replace("ASZ-", ""))
                if num_part > max_num:
                    max_num = num_part
            except ValueError:
                pass
    next_seq = max_num + 1

    def alloc_system_id() -> str:
        nonlocal next_seq
        candidate = f"ASZ-{next_seq:03d}"
        while candidate in all_db_ids:
            next_seq += 1
            candidate = f"ASZ-{next_seq:03d}"
        next_seq += 1
        all_db_ids.add(candidate)
        return candidate

    property_rooms = db.query(RoomModel).filter(RoomModel.firm_id == current_user.firm_id).all()
    valid_rooms_map = {r.room_number.strip().lower(): r for r in property_rooms}

    today_str = datetime.now().strftime("%Y-%m-%d")
    now_iso = datetime.utcnow().isoformat() + "Z"

    imported_list = []
    updated_list = []
    skipped_count = 0
    batch_seen_manual_ids = set()
    batch_seen_ids = set()

    for item in req.bookings:
        m_id = (item.manualId or "").strip()[:64]
        custom_id = (item.id or "").strip()[:128]
        m_key = m_id.lower()

        # Skip true intra-file duplicates appearing multiple times in the same uploaded report
        if (custom_id and custom_id in batch_seen_ids) or (m_key and m_key in batch_seen_manual_ids):
            skipped_count += 1
            continue
        if custom_id:
            batch_seen_ids.add(custom_id)
        if m_key:
            batch_seen_manual_ids.add(m_key)

        parsed = _parse_import_booking_fields(item, today_str, valid_rooms_map)
        existing_b = existing_by_id.get(custom_id) if custom_id else None
        if not existing_b and m_key:
            existing_b = existing_by_manual_id.get(m_key)

        if existing_b:
            changed = False

            # Option 1: Always sync room from newer OYO report whenever the report provides a room
            if parsed["allocated_room"] and parsed["allocated_room"] != (existing_b.room or "").strip():
                old_room = (existing_b.room or "").strip()
                if old_room and (existing_b.status in ["In-House", "Checked-In"]):
                    old_rm_obj = valid_rooms_map.get(old_room.lower())
                    if old_rm_obj:
                        old_rm_obj.cleanliness_status = "Cleaning in Progress"
                existing_b.room = parsed["allocated_room"]
                changed = True

            # Sync dates when changed
            if parsed["in_date"] and parsed["in_date"] != (existing_b.check_in or ""):
                existing_b.check_in = parsed["in_date"]
                changed = True
            if parsed["out_date"] and parsed["out_date"] != (existing_b.check_out or ""):
                existing_b.check_out = parsed["out_date"]
                changed = True

            # Advance / update stay status when explicitly provided or expired
            if (parsed["has_explicit_status"] or parsed["stay_status"] == "Completed") and parsed["stay_status"] != (existing_b.status or ""):
                old_room = (existing_b.room or "").strip()
                if parsed["stay_status"] in ["Archived", "Cancelled"] and old_room:
                    old_rm_obj = valid_rooms_map.get(old_room.lower())
                    if old_rm_obj and (existing_b.status in ["In-House", "Checked-In"]):
                        old_rm_obj.cleanliness_status = "Cleaning in Progress"
                    existing_b.room = ""
                elif parsed["stay_status"] == "Completed" and old_room and (existing_b.status in ["In-House", "Checked-In"]):
                    old_rm_obj = valid_rooms_map.get(old_room.lower())
                    if old_rm_obj:
                        old_rm_obj.cleanliness_status = "Cleaning in Progress"
                existing_b.status = parsed["stay_status"]
                changed = True

            # Sync room occupancy state for active In-House stays
            if (existing_b.status in ["In-House", "Checked-In"]) and (existing_b.room or "").strip():
                curr_rm_obj = valid_rooms_map.get(existing_b.room.strip().lower())
                if curr_rm_obj and curr_rm_obj.cleanliness_status != "Occupied Dirty":
                    curr_rm_obj.cleanliness_status = "Occupied Dirty"

            # Sync phone (and purge legacy placeholder "0.00")
            if existing_b.phone and re.match(r'^0+(\.0+)?$', existing_b.phone.strip()):
                existing_b.phone = parsed["phone"]
                changed = True
            elif parsed["phone"] and parsed["phone"] != (existing_b.phone or ""):
                existing_b.phone = parsed["phone"]
                changed = True

            if item.email and item.email.strip()[:191] != (existing_b.email or ""):
                existing_b.email = item.email.strip()[:191]
                changed = True

            clean_gname = (item.guestName or "").strip()[:255]
            if clean_gname and not re.match(r'^Guest\s+\d+$', clean_gname) and clean_gname != (existing_b.guest_name or ""):
                existing_b.guest_name = clean_gname
                changed = True

            # Sync payment amounts and payment status
            if parsed["tot_amt"] > 0 and parsed["tot_amt"] != float(existing_b.total_amount or 0.0):
                existing_b.total_amount = parsed["tot_amt"]
                changed = True
            if (item.amountPaid is not None or item.remainingAmount is not None or parsed["amt_paid"] > 0) and parsed["amt_paid"] != float(existing_b.amount_paid or 0.0):
                existing_b.amount_paid = parsed["amt_paid"]
                changed = True
            if parsed["raw_paid_via"] and parsed["effective_paid_via"] != (existing_b.paid_via or ""):
                existing_b.paid_via = parsed["effective_paid_via"]
                changed = True

            recomputed_tot = float(existing_b.total_amount or 0.0)
            recomputed_paid = float(existing_b.amount_paid or 0.0)
            new_pay_status = derive_payment_status(recomputed_tot, recomputed_paid, existing_b.paid_via or "Cash", bool(existing_b.is_prepaid or parsed["is_prepaid"]))
            if new_pay_status != (existing_b.payment_status or ""):
                existing_b.payment_status = new_pay_status[:64]
                changed = True

            if changed:
                updated_list.append(format_booking_response(existing_b))
            else:
                skipped_count += 1
            continue

        # New reservation row
        if custom_id and custom_id in all_db_ids:
            skipped_count += 1
            continue

        system_id = custom_id if custom_id else alloc_system_id()
        new_b = BookingModel(
            id=system_id,
            manual_id=m_id if m_id else system_id[:64],
            firm_id=current_user.firm_id,
            guest_name=(item.guestName.strip() if item.guestName else "Guest")[:255],
            phone=parsed["phone"],
            email=(item.email or "").strip()[:191],
            room=parsed["allocated_room"],
            guest_count=parsed["total_guests"],
            adults=parsed["adults_cnt"],
            children=parsed["children_cnt"],
            check_in=parsed["in_date"],
            check_out=parsed["out_date"],
            amount_paid=parsed["amt_paid"],
            total_amount=parsed["tot_amt"],
            payment_status=parsed["derived_pay_status"][:64],
            id_card_type=(item.idCardType or "Aadhaar Card")[:64],
            id_card_number=(item.idCardNumber or "")[:128],
            paid_via=parsed["effective_paid_via"][:50],
            txn_id=item.txnId[:128] if item.txnId else None,
            notes=item.notes or f"Imported from {parsed['effective_btype']}",
            status=parsed["stay_status"],
            booking_type=parsed["effective_btype"],
            is_prepaid=parsed["is_prepaid"],
            is_guaranteed=parsed["is_guaranteed"],
            is_hidden=False,
            created_at=now_iso
        )
        db.add(new_b)
        if parsed["stay_status"] in ["In-House", "Checked-In"] and parsed["allocated_room"]:
            curr_rm_obj = valid_rooms_map.get(parsed["allocated_room"].lower())
            if curr_rm_obj:
                curr_rm_obj.cleanliness_status = "Occupied Dirty"

        all_db_ids.add(system_id)
        if m_key:
            existing_by_manual_id[m_key] = new_b
        existing_by_id[system_id] = new_b

        imported_list.append(format_booking_response(new_b))

    db.commit()
    broadcast_sync(current_user.firm_id, "BOOKING_CREATED", {"imported": len(imported_list), "updated": len(updated_list)})

    return BulkImportResponse(
        success=True,
        importedCount=len(imported_list),
        updatedCount=len(updated_list),
        skippedDuplicatesCount=skipped_count,
        importedBookings=imported_list,
        updatedBookings=updated_list
    )

@router.post("/bookings/{booking_id}/checkin", response_model=BookingResponse)
def checkin_booking(
    booking_id: str,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    b = db.query(BookingModel).filter(
        BookingModel.id == booking_id,
        BookingModel.firm_id == current_user.firm_id
    ).first()

    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")

    if b.status in ["Cancelled", "Archived"]:
        raise HTTPException(status_code=400, detail=f"Cannot check in a {b.status.lower()} booking.")

    if not b.room or not b.room.strip():
        raise HTTPException(status_code=400, detail="Cannot check in without an allotted room suite. Please allot a room first.")

    active_occupant = db.query(BookingModel).filter(
        BookingModel.firm_id == current_user.firm_id,
        BookingModel.id != booking_id,
        BookingModel.room == b.room.strip(),
        BookingModel.status.in_(["In-House", "Checked-In"])
    ).first()
    if active_occupant:
        raise HTTPException(
            status_code=400,
            detail=f"Room {b.room} is currently occupied by guest '{active_occupant.guest_name}'. Check out the current occupant before checking in another guest."
        )

    b.status = "In-House"
    room_obj = db.query(RoomModel).filter(
        RoomModel.firm_id == current_user.firm_id,
        RoomModel.room_number == b.room.strip()
    ).first()
    if room_obj:
        room_obj.cleanliness_status = "Occupied Dirty"

    db.commit()
    db.refresh(b)

    log_audit_event(
        db=db,
        property_id=current_user.firm_id,
        user_id=current_user.firm_id,
        user_name=current_user.name,
        action="GUEST_CHECKIN",
        entity_type="booking",
        entity_id=b.id,
        after_state={"room": b.room, "status": "In-House"}
    )

    broadcast_sync(current_user.firm_id, "CHECK_IN", {"id": b.id, "room": b.room, "status": "In-House"})
    return format_booking_response(b)

@router.post("/bookings/{booking_id}/checkout", response_model=BookingResponse)
def checkout_booking(
    booking_id: str,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    b = db.query(BookingModel).filter(
        BookingModel.id == booking_id,
        BookingModel.firm_id == current_user.firm_id
    ).first()

    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")

    if b.status not in ["In-House", "Checked-In"]:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot check out a booking with status '{b.status}'. Only in-house guests can be checked out."
        )

    tot = float(b.total_amount or 0.0)
    paid = float(b.amount_paid or 0.0)
    if (tot > 0 and paid < tot) or b.payment_status in ["Unpaid", "Partially Paid"]:
        outstanding = max(0.0, tot - paid)
        raise HTTPException(
            status_code=400,
            detail=f"Checkout blocked: Full payment is required before checkout. Outstanding balance: ₹{outstanding:,.2f}. Please collect full payment to proceed."
        )

    b.status = "Completed"
    if b.room and b.room.strip():
        room_obj = db.query(RoomModel).filter(
            RoomModel.firm_id == current_user.firm_id,
            RoomModel.room_number == b.room.strip()
        ).first()
        if room_obj:
            room_obj.cleanliness_status = "Cleaning in Progress"

    db.commit()
    db.refresh(b)

    log_audit_event(
        db=db,
        property_id=current_user.firm_id,
        user_id=current_user.firm_id,
        user_name=current_user.name,
        action="GUEST_CHECKOUT",
        entity_type="booking",
        entity_id=b.id,
        after_state={"room": b.room, "status": "Completed"}
    )

    broadcast_sync(current_user.firm_id, "CHECK_OUT", {"id": b.id, "room": b.room, "status": "Completed"})
    return format_booking_response(b)

@router.post("/bookings/{booking_id}/early-checkout")
def early_checkout_booking(
    booking_id: str,
    req: EarlyCheckoutRequest,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    b = db.query(BookingModel).filter(
        BookingModel.id == booking_id,
        BookingModel.firm_id == current_user.firm_id
    ).first()

    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")

    if b.status not in ["In-House", "Checked-In"]:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot perform early check-out on a booking with status '{b.status}'. Only in-house guests can be checked out."
        )

    tot = float(b.total_amount or 0.0)
    paid = float(b.amount_paid or 0.0)
    if (tot > 0 and paid < tot) or b.payment_status in ["Unpaid", "Partially Paid"]:
        outstanding = max(0.0, tot - paid)
        raise HTTPException(
            status_code=400,
            detail=f"Checkout blocked: Full payment is required before checkout. Outstanding balance: ₹{outstanding:,.2f}. Please collect full payment to proceed."
        )

    today_str = datetime.now().strftime("%Y-%m-%d")
    orig_checkout = b.check_out

    b.status = "Completed"
    b.check_out = max(b.check_in, today_str) if b.check_in else today_str

    if b.room and b.room.strip():
        room_obj = db.query(RoomModel).filter(
            RoomModel.firm_id == current_user.firm_id,
            RoomModel.room_number == b.room.strip()
        ).first()
        if room_obj:
            room_obj.cleanliness_status = "Cleaning in Progress"

    hidden_booking = None
    if req.createHiddenSlot and orig_checkout > today_str:
        new_id = generate_next_booking_id(db)
        hidden_b = BookingModel(
            id=new_id,
            manual_id=f"HIDDEN-{b.manual_id or b.id}",
            firm_id=current_user.firm_id,
            guest_name=f"[HIDDEN BOOKING] Room {b.room}",
            phone=b.phone or "",
            email=b.email or "",
            room=b.room,
            guest_count=b.guest_count or 1,
            adults=b.adults or 1,
            children=b.children or 0,
            check_in=today_str,
            check_out=orig_checkout,
            amount_paid=0.0,
            paid_via="N/A",
            notes=f"Early release hidden slot from original stay {b.id} ({b.guest_name})",
            status="Upcoming",
            is_hidden=True,
            created_at=datetime.utcnow().isoformat() + "Z"
        )
        db.add(hidden_b)
        hidden_booking = hidden_b

    db.commit()
    db.refresh(b)
    if hidden_booking:
        db.refresh(hidden_booking)

    log_audit_event(
        db=db,
        property_id=current_user.firm_id,
        user_id=current_user.firm_id,
        user_name=current_user.name,
        action="EARLY_CHECKOUT",
        entity_type="booking",
        entity_id=b.id,
        after_state={"room": b.room, "status": "Completed", "checkOut": b.check_out}
    )
    broadcast_sync(current_user.firm_id, "CHECK_OUT", {"id": b.id, "room": b.room, "status": "Completed"})

    return {
        "updatedBooking": format_booking_response(b),
        "hiddenBooking": format_booking_response(hidden_booking) if hidden_booking else None
    }

@router.post("/bookings/{booking_id}/confirm", response_model=BookingResponse)
def confirm_booking(
    booking_id: str,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    b = db.query(BookingModel).filter(
        BookingModel.id == booking_id,
        BookingModel.firm_id == current_user.firm_id
    ).first()

    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")

    b.status = "Upcoming"
    b.confirmed_at = b.confirmed_at or datetime.utcnow().isoformat(timespec="seconds") + "Z"
    db.commit()
    db.refresh(b)

    broadcast_sync(current_user.firm_id, "ROOM_ALLOTTED", {"id": b.id, "room": b.room, "status": b.status})
    return format_booking_response(b)

@router.post("/bookings/{booking_id}/no-show", response_model=BookingResponse)
def mark_booking_no_show(
    booking_id: str,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    """
    Mark an Arriving Today (or overdue Upcoming) booking as No-Show after the
    2-hour check-in buffer expires, releasing its allotted room and moving it
    to the No-Show / Archived registry.
    """
    b = db.query(BookingModel).filter(
        BookingModel.id == booking_id,
        BookingModel.firm_id == current_user.firm_id
    ).first()
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")

    if b.status in ["In-House", "Checked-In", "Completed", "Checked-Out", "Cancelled"]:
        raise HTTPException(status_code=400, detail=f"Cannot mark a {b.status.lower()} booking as No-Show.")
    if b.status == "Archived":
        return format_booking_response(b)

    hotel_tz = timezone(timedelta(hours=5, minutes=30))
    now = datetime.now(hotel_tz)
    today_str = now.strftime("%Y-%m-%d")
    check_in_day = (b.check_in or "")[:10]
    buffer_mins = getattr(current_user, "checkin_buffer_minutes", 120) or 120

    if check_in_day > today_str:
        raise HTTPException(status_code=400, detail="No-Show can only be marked on or after the guest's arrival date.")

    if check_in_day == today_str:
        cutoff_mins = 12 * 60 + buffer_mins
        now_mins = now.hour * 60 + now.minute
        if now_mins < cutoff_mins:
            rem = cutoff_mins - now_mins
            hrs = rem // 60
            mins = rem % 60
            wait_label = f"{hrs}h {mins}m" if hrs > 0 else f"{mins}m"
            raise HTTPException(
                status_code=400,
                detail=f"No-Show is enabled after the {buffer_mins // 60}-hour check-in buffer ({wait_label} remaining)."
            )

    b.status = "Archived"
    b.room = ""
    b.notes = ((b.notes or "") + f" [Marked No-Show at {now.strftime('%Y-%m-%d %H:%M')}]").strip()
    db.commit()
    db.refresh(b)

    log_audit_event(
        db=db,
        property_id=current_user.firm_id,
        user_id=current_user.firm_id,
        user_name=current_user.name,
        action="BOOKING_NO_SHOW",
        entity_type="BOOKING",
        entity_id=b.id,
        after_state={"status": "Archived", "guest_name": b.guest_name}
    )
    broadcast_sync(current_user.firm_id, "BOOKING_UPDATED", {"id": b.id, "status": "Archived"})
    return format_booking_response(b)

@router.post("/bookings/{booking_id}/allot-room", response_model=BookingResponse)
def allot_room(
    booking_id: str,
    req: AllotRoomRequest,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    b = db.query(BookingModel).filter(
        BookingModel.id == booking_id,
        BookingModel.firm_id == current_user.firm_id
    ).first()
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")

    if b.status in ["Cancelled", "Archived", "Completed"]:
        raise HTTPException(status_code=400, detail=f"Cannot allot a room to a {b.status.lower()} booking.")

    target_room = req.room.strip() if req.room else ""
    if not target_room:
        raise HTTPException(status_code=400, detail="Room suite number is required.")

    room_obj = db.query(RoomModel).filter(
        RoomModel.firm_id == current_user.firm_id,
        RoomModel.room_number == target_room
    ).first()
    if not room_obj:
        raise HTTPException(status_code=400, detail=f"Room suite '{target_room}' does not exist in property inventory.")
    if room_obj.is_staff_room:
        raise HTTPException(status_code=400, detail=f"Room {target_room} is a designated staff room and cannot be allotted to guests.")

    BookingService.check_room_collision_with_lock(
        db=db,
        firm_id=current_user.firm_id,
        room=target_room,
        check_in=b.check_in,
        check_out=b.check_out,
        exclude_booking_id=booking_id
    )

    old_room = (b.room or "").strip()
    b.room = target_room
    if req.status:
        b.status = req.status
    if b.status in ["In-House", "Checked-In"]:
        room_obj.cleanliness_status = "Occupied Dirty"
        if old_room and old_room != target_room:
            old_room_obj = db.query(RoomModel).filter(
                RoomModel.firm_id == current_user.firm_id,
                RoomModel.room_number == old_room
            ).first()
            if old_room_obj:
                old_room_obj.cleanliness_status = "Out of Order" if req.oldRoomIssue else "Cleaning in Progress"
            reason_suffix = f" ({req.reason.strip()})" if req.reason and req.reason.strip() else ""
            b.notes = ((b.notes or "") + f" [Room Changed: {old_room} -> {target_room}{reason_suffix}]").strip()
    if req.isGuaranteed is not None:
        b.is_guaranteed = req.isGuaranteed
    else:
        b.is_guaranteed = True

    db.commit()
    db.refresh(b)

    broadcast_sync(current_user.firm_id, "ROOM_ALLOTTED", {"id": b.id, "room": b.room, "status": b.status})
    return format_booking_response(b)

@router.put("/bookings/{booking_id}", response_model=BookingResponse)
def update_booking(
    booking_id: str,
    req: BookingUpdate,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db),
    authorization: Optional[str] = Header(None)
):
    b = db.query(BookingModel).filter(
        BookingModel.id == booking_id,
        BookingModel.firm_id == current_user.firm_id
    ).first()

    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")

    if (req.amountPaid is not None and req.amountPaid < 0) or (req.totalAmount is not None and req.totalAmount < 0):
        raise HTTPException(status_code=400, detail="Booking monetary amounts cannot be negative.")
    if (req.adults is not None and req.adults < 0) or (req.children is not None and req.children < 0) or (req.guestCount is not None and req.guestCount < 0):
        raise HTTPException(status_code=400, detail="Guest counts cannot be negative.")

    eff_checkin = (req.checkIn or b.check_in).strip()
    eff_checkout = (req.checkOut or b.check_out).strip()
    dates_changed = (
        (req.checkIn is not None and req.checkIn.strip() != (b.check_in or "").strip()) or
        (req.checkOut is not None and req.checkOut.strip() != (b.check_out or "").strip())
    )
    if eff_checkout < eff_checkin or (dates_changed and eff_checkout <= eff_checkin):
        raise HTTPException(status_code=400, detail="Check-out date must be strictly after check-in date.")

    eff_room = (req.room.strip() if req.room is not None else (b.room or "")).strip()
    eff_status = req.status or b.status or "Upcoming"
    was_in_house = b.status in ["In-House", "Checked-In"]
    had_room = bool((b.room or "").strip())
    if eff_status in ["In-House", "Checked-In"] and not eff_room and (not was_in_house or had_room):
        raise HTTPException(status_code=400, detail="Cannot mark booking In-House without an allotted room suite.")
    if eff_room and eff_status in ["In-House", "Checked-In", "Upcoming", "Confirmed"]:
        BookingService.check_room_collision_with_lock(
            db=db,
            firm_id=current_user.firm_id,
            room=eff_room,
            check_in=eff_checkin,
            check_out=eff_checkout,
            exclude_booking_id=booking_id
        )

    if req.manualId is not None:
        b.manual_id = req.manualId.strip()
    if req.guestName is not None:
        b.guest_name = req.guestName
    if req.phone is not None:
        b.phone = req.phone
    if req.email is not None:
        b.email = req.email
    if req.room is not None:
        clean_room = req.room.strip() if req.room.strip() else None
        if clean_room:
            room_rec = db.query(RoomModel).filter(
                RoomModel.firm_id == current_user.firm_id,
                RoomModel.room_number == clean_room
            ).first()
            if not room_rec:
                raise HTTPException(status_code=400, detail=f"Room suite '{clean_room}' does not exist in property inventory.")
            if room_rec.is_staff_room:
                raise HTTPException(status_code=400, detail=f"Room '{clean_room}' is a designated staff room and cannot be assigned to guests.")
        b.room = clean_room or ""
    if req.guestCount is not None:
        b.guest_count = req.guestCount
    if req.adults is not None:
        b.adults = req.adults
    if req.children is not None:
        b.children = req.children
    if req.checkIn is not None:
        b.check_in = req.checkIn
    if req.checkOut is not None:
        b.check_out = req.checkOut
    if req.amountPaid is not None:
        b.amount_paid = req.amountPaid
    if req.totalAmount is not None:
        b.total_amount = req.totalAmount
    if req.paymentStatus is not None:
        b.payment_status = req.paymentStatus
    if req.paidVia is not None:
        b.paid_via = req.paidVia
        if "upi" in req.paidVia.lower() and not ((req.txnId and req.txnId.strip()) or (b.txn_id and b.txn_id.strip())):
            raise HTTPException(status_code=400, detail="Transaction ID / UTR is mandatory for UPI payments.")
    if req.paymentOption is not None:
        b.payment_option = req.paymentOption
    if req.txnId is not None:
        b.txn_id = req.txnId.strip() if req.txnId else None
    if req.notes is not None:
        b.notes = req.notes
    if req.documents is not None:
        b.documents = json.dumps(req.documents[:5])
        if len(req.documents) > 0:
            first_doc = req.documents[0]
            if isinstance(first_doc, dict):
                if first_doc.get("dataUrl"): b.id_card = first_doc["dataUrl"]
                if first_doc.get("name"): b.id_card_name = first_doc["name"]
                if first_doc.get("type"): b.id_card_type = first_doc["type"]
                if first_doc.get("number"): b.id_card_number = first_doc["number"]
    if req.idCard is not None:
        b.id_card = req.idCard
    if req.idCardName is not None:
        b.id_card_name = req.idCardName
    if req.idCardType is not None:
        b.id_card_type = req.idCardType
    if req.idCardNumber is not None:
        b.id_card_number = req.idCardNumber
    if req.status is not None:
        b.status = req.status
        if req.status == "Upcoming" and not b.confirmed_at:
            b.confirmed_at = datetime.utcnow().isoformat(timespec="seconds") + "Z"
        if eff_room:
            rm_sync = db.query(RoomModel).filter(
                RoomModel.firm_id == current_user.firm_id,
                RoomModel.room_number == eff_room
            ).first()
            if rm_sync:
                if req.status in ["In-House", "Checked-In"]:
                    rm_sync.cleanliness_status = "Occupied Dirty"
                elif req.status == "Completed":
                    rm_sync.cleanliness_status = "Cleaning in Progress"
    if req.bookingType is not None:
        b.booking_type = req.bookingType
    if req.isPrepaid is not None:
        b.is_prepaid = req.isPrepaid
    if req.isGuaranteed is not None:
        b.is_guaranteed = req.isGuaranteed
    if req.isHidden is not None:
        b.is_hidden = req.isHidden
    if b.is_confidential and not confidential_access_allowed(authorization, db):
        raise HTTPException(status_code=404, detail="Booking not found.")
    if req.isConfidential is not None:
        if req.isConfidential != bool(b.is_confidential) and not confidential_access_allowed(authorization, db):
            raise HTTPException(status_code=403, detail="You do not have access to change hidden bookings.")
        b.is_confidential = req.isConfidential

    clean_tot = float(b.total_amount if b.total_amount is not None else (b.amount_paid or 0.0))
    clean_pd = float(b.amount_paid or 0.0)
    if clean_tot > 0 and clean_pd > clean_tot:
        raise HTTPException(status_code=400, detail="Amount paid cannot exceed total booking amount.")
    if req.paymentStatus is None:
        b.payment_status = derive_payment_status(clean_tot, clean_pd, b.paid_via, bool(b.is_prepaid))
    else:
        b.payment_status = req.paymentStatus
        if clean_tot > 0 and clean_pd < clean_tot and b.payment_status == "Fully Paid":
            b.payment_status = "Unpaid" if clean_pd <= 0 else "Partially Paid"
    db.commit()
    db.refresh(b)

    broadcast_sync(current_user.firm_id, "ROOM_ALLOTTED", {"id": b.id, "room": b.room, "status": b.status})
    return format_booking_response(b)

@router.delete("/bookings/{booking_id}")
def delete_booking(
    booking_id: str,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db),
    authorization: Optional[str] = Header(None)
):
    b = db.query(BookingModel).filter(
        BookingModel.id == booking_id,
        BookingModel.firm_id == current_user.firm_id
    ).first()
    if b and b.is_confidential and not confidential_access_allowed(authorization, db):
        raise HTTPException(status_code=404, detail="Booking not found.")
    if b:
        if b.status in ["In-House", "Checked-In"] and b.room and b.room.strip():
            rm_del = db.query(RoomModel).filter(
                RoomModel.firm_id == current_user.firm_id,
                RoomModel.room_number == b.room.strip()
            ).first()
            if rm_del:
                rm_del.cleanliness_status = "Cleaning in Progress"
        db.delete(b)
        db.commit()
        broadcast_sync(current_user.firm_id, "BOOKING_UPDATED", {"id": booking_id, "deleted": True})
    return {"success": True}

