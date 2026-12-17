import json
import uuid
from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import PropertyAccount, BillModel, BookingModel
from backend.schemas import (
    BillCreate, BillUpdate, BillResponse,
    BillBulkImportRequest, BillBulkImportResponse
)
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

@router.post("/bulk-import", response_model=BillBulkImportResponse)
def bulk_import_bills(
    req: BillBulkImportRequest,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    if not req.bills:
        return BillBulkImportResponse(
            success=True,
            importedCount=0,
            skippedDuplicatesCount=0,
            importedBills=[]
        )

    existing_bills = db.query(BillModel).filter(BillModel.firm_id == current_user.firm_id).all()
    existing_refs = set()
    for b in existing_bills:
        if b.bill_number:
            existing_refs.add(b.bill_number.strip().lower())
        if b.id:
            existing_refs.add(b.id.strip().lower())

    all_bill_ids = set(row[0] for row in db.query(BillModel.id).all() if row[0])
    year_str = datetime.now().strftime("%Y")
    seq_base = len(existing_bills) + 1
    imported_list = []
    skipped_count = 0

    for item in req.bills:
        clean_ref = (item.billNumber or "").strip()[:128]
        if clean_ref and clean_ref.lower() in existing_refs:
            skipped_count += 1
            continue

        bill_id = f"BILL-{int(uuid.uuid4().int % 90000 + 1000)}"
        while bill_id in all_bill_ids:
            bill_id = f"BILL-{int(uuid.uuid4().int % 90000 + 1000)}"
        all_bill_ids.add(bill_id)

        bill_num = clean_ref if clean_ref else f"BILL-{year_str}-{seq_base:04d}"
        seq_base += 1
        existing_refs.add(bill_num.lower())

        clean_addons = []
        addon_sum = 0.0
        for ad in (item.addOns or []):
            if isinstance(ad, dict):
                ad_amt = max(0.0, float(ad.get("amount") or 0.0))
                ad_name = str(ad.get("name") or "Add-on").strip()
                if ad_name or ad_amt > 0:
                    clean_addons.append({"id": ad.get("id") or f"item_{uuid.uuid4().hex[:6]}", "name": ad_name or "Other Charges", "amount": ad_amt})
                    addon_sum += ad_amt

        rm_charge = max(0.0, float(item.roomCharge or 0.0))
        tot_amt = max(0.0, float(item.total or 0.0))
        if tot_amt <= 0 and (rm_charge > 0 or addon_sum > 0):
            tot_amt = rm_charge + addon_sum
        elif rm_charge <= 0 and tot_amt > 0 and addon_sum < tot_amt:
            rm_charge = max(0.0, tot_amt - addon_sum)

        new_b = BillModel(
            id=bill_id,
            firm_id=current_user.firm_id,
            booking_id=(item.bookingId or "").strip()[:128] or None,
            bill_number=bill_num,
            property_name=(item.propertyName or "").strip()[:255] or current_user.firm_name,
            folio_type=(item.folioType or "").strip()[:100] or "Folio A (Master / Room Tariff)",
            guest_name=(item.guestName or "Guest").strip()[:255],
            room_no=(item.roomNo or "N/A").strip()[:64],
            room_charge=rm_charge,
            add_ons=json.dumps(clean_addons),
            total=tot_amt,
            date=(item.date or datetime.now().strftime("%Y-%m-%d")).strip()[:50]
        )
        db.add(new_b)
        imported_list.append(format_bill_response(new_b, current_user.firm_name))

    db.commit()
    broadcast_sync(current_user.firm_id, "BILL_UPDATED", {"imported": len(imported_list)})
    return BillBulkImportResponse(
        success=True,
        importedCount=len(imported_list),
        skippedDuplicatesCount=skipped_count,
        importedBills=imported_list
    )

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

