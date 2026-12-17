import json
from typing import Optional
from backend.models import PropertyAccount, BookingModel, BillModel
from backend.schemas import PropertyResponse, BookingResponse, BillResponse

def get_initials(name_str: Optional[str]) -> str:
    if not name_str:
        return "PM"
    parts = name_str.strip().split()
    if len(parts) >= 2:
        return (parts[0][0] + parts[1][0]).upper()
    return name_str.strip()[:2].upper()

def derive_payment_status(total_amount: Optional[float], amount_paid: float, paid_via: Optional[str], is_prepaid: bool) -> str:
    tot = float(total_amount or 0.0)
    paid = float(amount_paid or 0.0)
    if tot > 0.0:
        if paid_via == "Pending" or paid <= 0.0:
            return "Unpaid"
        if paid < tot:
            return "Partially Paid"
        return "Fully Paid"
    if is_prepaid:
        return "Fully Paid"
    if paid_via == "Pending":
        return "Unpaid"
    return "Fully Paid"

def format_property_response(p: PropertyAccount) -> PropertyResponse:
    return PropertyResponse(
        firmId=p.firm_id,
        propertyCode=p.property_code,
        firmName=p.firm_name,
        name=p.name,
        managerId=p.manager_id,
        ownerName=p.owner_name,
        ownerPhone=p.owner_phone,
        tnebNumber=p.tneb_number,
        email=p.email,
        firmLogo=p.firm_logo,
        eSignature=p.e_signature,
        address=p.address,
        phone=p.phone,
        mapLocation=getattr(p, "map_location", None),
        checkinBufferMinutes=getattr(p, "checkin_buffer_minutes", 120) or 120,
        sessionTimeoutMinutes=p.session_timeout_minutes or 15,
        role=p.role or "Property Manager",
        initials=p.initials or "PM"
    )

def format_booking_response(b: BookingModel) -> BookingResponse:
    tot = getattr(b, "total_amount", None)
    amt_paid = b.amount_paid or 0.0
    if tot is None or tot == 0.0:
        tot = amt_paid

    p_status = getattr(b, "payment_status", None)
    if not p_status or p_status == "Fully Paid":
        p_status = derive_payment_status(tot, amt_paid, b.paid_via, bool(b.is_prepaid))

    docs_raw = getattr(b, "documents", None)
    docs_list = []
    if docs_raw:
        try:
            docs_list = json.loads(docs_raw)
            if not isinstance(docs_list, list):
                docs_list = []
        except Exception:
            docs_list = []
    if not docs_list and b.id_card:
        docs_list = [{
            "id": "doc_1",
            "type": getattr(b, "id_card_type", None) or "Aadhaar Card",
            "number": getattr(b, "id_card_number", None) or "",
            "name": b.id_card_name or "ID Photo",
            "dataUrl": b.id_card
        }]

    return BookingResponse(
        id=b.id,
        manualId=b.manual_id or b.id,
        guestName=b.guest_name,
        phone=b.phone or "",
        email=b.email or "",
        room=b.room if (b.room and b.room.strip()) else None,
        guestCount=b.guest_count or 1,
        adults=b.adults or 1,
        children=b.children or 0,
        checkIn=b.check_in,
        checkOut=b.check_out,
        amountPaid=amt_paid,
        totalAmount=tot,
        paymentStatus=p_status,
        paidVia=b.paid_via or "Cash",
        txnId=b.txn_id,
        notes=b.notes or "",
        idCard=b.id_card,
        idCardName=b.id_card_name or "ID Photo",
        idCardType=getattr(b, "id_card_type", None) or "Aadhaar Card",
        idCardNumber=getattr(b, "id_card_number", None) or "",
        documents=docs_list,
        status=b.status or "Upcoming",
        bookingType=b.booking_type or "Walk-in",
        isPrepaid=bool(b.is_prepaid),
        isGuaranteed=bool(b.is_guaranteed),
        isHidden=bool(b.is_hidden),
        isConfidential=bool(b.is_confidential),
        createdAt=b.created_at,
        confirmedAt=b.confirmed_at,
        paymentOption=b.payment_option
    )

def format_bill_response(b: BillModel, prop_name: Optional[str] = None) -> BillResponse:
    try:
        add_ons_list = json.loads(b.add_ons) if b.add_ons else []
    except Exception:
        add_ons_list = []
    return BillResponse(
        id=b.id,
        billNumber=getattr(b, "bill_number", None) or b.id,
        propertyName=getattr(b, "property_name", None) or prop_name or "Property Stay",
        folioType=getattr(b, "folio_type", None) or "Folio A (Master / Room Tariff)",
        bookingId=b.booking_id,
        guestName=b.guest_name,
        roomNo=b.room_no,
        roomCharge=b.room_charge,
        addOns=add_ons_list,
        total=b.total,
        date=b.date
    )

