import json
import uuid
from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import PropertyAccount, BillModel, BookingModel
from backend.schemas import BillCreate, BillUpdate, BillResponse
from backend.app.core.security import get_current_property, confidential_access_allowed
from backend.app.core.formatters import format_bill_response
from backend.app.services.event_bus import broadcast_sync

router = APIRouter(prefix="/bills", tags=["Billing"])

@router.get("", response_model=List[BillResponse])
def get_bills(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    bills = db.query(BillModel).filter(BillModel.firm_id == current_user.firm_id).order_by(BillModel.date.desc()).all()
    return [format_bill_response(b, current_user.firm_name) for b in bills]

@router.post("", response_model=BillResponse)
def create_bill(
    req: BillCreate,
    authorization: Optional[str] = Header(None),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    if (req.roomCharge or 0.0) < 0 or (req.total or 0.0) < 0:
        raise HTTPException(status_code=400, detail="Bill amounts cannot be negative.")
    for item in (req.addOns or []):
        if isinstance(item, dict) and float(item.get("amount") or 0.0) < 0:
            raise HTTPException(status_code=400, detail="Bill add-on amounts cannot be negative.")

    if req.bookingId:
        linked_booking = db.query(BookingModel).filter(
            BookingModel.id == req.bookingId,
            BookingModel.firm_id == current_user.firm_id
        ).first()
        if not linked_booking:
            raise HTTPException(status_code=404, detail="Linked booking was not found under this property.")
        if linked_booking.is_confidential and not confidential_access_allowed(authorization, db):
            raise HTTPException(status_code=403, detail="Unauthorized to create bills for confidential bookings.")

    bill_id = req.id if req.id else f"BILL-{int(uuid.uuid4().int % 90000 + 1000)}"
    while db.query(BillModel).filter(BillModel.id == bill_id).first():
        bill_id = f"BILL-{int(uuid.uuid4().int % 90000 + 1000)}"
    add_ons_json = json.dumps(req.addOns) if req.addOns else "[]"

    bill_count = db.query(BillModel).filter(BillModel.firm_id == current_user.firm_id).count()
    bill_num = req.billNumber.strip() if req.billNumber and req.billNumber.strip() else f"BILL-{datetime.now().strftime('%Y')}-{bill_count + 1:04d}"
    prop_name = req.propertyName.strip() if req.propertyName and req.propertyName.strip() else current_user.firm_name
    folio_type = req.folioType.strip() if req.folioType and req.folioType.strip() else "Folio A (Master / Room Tariff)"

    new_b = BillModel(
        id=bill_id,
        firm_id=current_user.firm_id,
        booking_id=req.bookingId,
        bill_number=bill_num,
        property_name=prop_name,
        folio_type=folio_type,
        guest_name=req.guestName,
        room_no=req.roomNo,
        room_charge=req.roomCharge,
        add_ons=add_ons_json,
        total=req.total,
        date=req.date
    )
    db.add(new_b)
    db.commit()
    db.refresh(new_b)
    broadcast_sync(current_user.firm_id, "BILL_UPDATED", {"id": new_b.id})

    return format_bill_response(new_b, current_user.firm_name)

@router.put("/{bill_id}", response_model=BillResponse)
def update_bill(
    bill_id: str,
    req: BillUpdate,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    b = db.query(BillModel).filter(
        BillModel.id == bill_id,
        BillModel.firm_id == current_user.firm_id
    ).first()

    if not b:
        raise HTTPException(status_code=404, detail="Bill not found.")

    if req.billNumber is not None:
        b.bill_number = req.billNumber.strip()
    if req.propertyName is not None:
        b.property_name = req.propertyName.strip()
    if req.folioType is not None:
        b.folio_type = req.folioType.strip() or "Folio A (Master / Room Tariff)"
    if req.guestName is not None:
        b.guest_name = req.guestName
    if req.roomNo is not None:
        b.room_no = req.roomNo
    if req.roomCharge is not None:
        if req.roomCharge < 0:
            raise HTTPException(status_code=400, detail="Room charge cannot be negative.")
        b.room_charge = req.roomCharge
    if req.addOns is not None:
        for item in req.addOns:
            if isinstance(item, dict) and float(item.get("amount") or 0.0) < 0:
                raise HTTPException(status_code=400, detail="Bill add-on amounts cannot be negative.")
        b.add_ons = json.dumps(req.addOns)
    if req.total is not None:
        if req.total < 0:
            raise HTTPException(status_code=400, detail="Total amount cannot be negative.")
        b.total = req.total
    if req.date is not None:
        b.date = req.date

    db.commit()
    db.refresh(b)
    broadcast_sync(current_user.firm_id, "BILL_UPDATED", {"id": b.id})

    return format_bill_response(b, current_user.firm_name)

@router.delete("/{bill_id}")
def delete_bill(
    bill_id: str,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    b = db.query(BillModel).filter(
        BillModel.id == bill_id,
        BillModel.firm_id == current_user.firm_id
    ).first()
    if b:
        db.delete(b)
        db.commit()
        broadcast_sync(current_user.firm_id, "BILL_UPDATED", {"id": bill_id, "deleted": True})
    return {"success": True}

