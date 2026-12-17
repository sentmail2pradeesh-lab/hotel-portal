from typing import Optional, List
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, Query, Header
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import PropertyAccount, RoomModel, BookingModel
from backend.schemas import RoomCreate, RoomUpdate, BulkRoomsCreate
from backend.app.core.config import DEFAULT_ROOMS
from backend.app.core.security import get_current_property, resolve_caller_role
from backend.app.services.event_bus import broadcast_sync

router = APIRouter(prefix="/rooms", tags=["Rooms"])

@router.get("", response_model=List[str])
def get_rooms(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    rooms = db.query(RoomModel).filter(RoomModel.firm_id == current_user.firm_id).all()
    if not rooms:
        for rm in DEFAULT_ROOMS:
            db.add(RoomModel(firm_id=current_user.firm_id, room_number=rm, room_type="Standard", is_staff_room=False))
        db.commit()
        rooms = db.query(RoomModel).filter(RoomModel.firm_id == current_user.firm_id).all()

    room_list = [r.room_number for r in rooms]
    return sorted(room_list, key=lambda x: (x.isdigit(), int(x) if x.isdigit() else x))

@router.get("/available")
def get_available_rooms(
    check_in: Optional[str] = Query(None, alias="checkIn"),
    check_out: Optional[str] = Query(None, alias="checkOut"),
    exclude_booking_id: Optional[str] = Query(None, alias="excludeBookingId"),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    rooms = db.query(RoomModel).filter(
        RoomModel.firm_id == current_user.firm_id,
        RoomModel.is_staff_room == False
    ).all()
    all_room_numbers = sorted([r.room_number for r in rooms], key=lambda x: (x.isdigit(), int(x) if x.isdigit() else x))

    query = db.query(BookingModel).filter(
        BookingModel.firm_id == current_user.firm_id,
        BookingModel.status.in_(["In-House", "Checked-In", "Upcoming", "Confirmed"]),
        BookingModel.room.isnot(None)
    )
    if exclude_booking_id:
        query = query.filter(BookingModel.id != exclude_booking_id)

    active_bookings = query.all()

    blocked_rooms = set()
    occupied_rooms = set()
    guaranteed_rooms = set()

    for b in active_bookings:
        if not b.room or not b.room.strip():
            continue
        clean_rm = b.room.strip()
        has_overlap = True
        if check_in and check_out:
            if not (b.check_in < check_out and b.check_out > check_in):
                has_overlap = False

        if has_overlap:
            blocked_rooms.add(clean_rm)
            if b.status in ["In-House", "Checked-In"]:
                occupied_rooms.add(clean_rm)
            elif b.is_guaranteed or b.is_prepaid or b.booking_type == "Online Pre-paid":
                guaranteed_rooms.add(clean_rm)

    available_rooms = [rm for rm in all_room_numbers if rm not in blocked_rooms]

    return {
        "availableRooms": available_rooms,
        "occupiedRooms": list(occupied_rooms),
        "guaranteedRooms": list(guaranteed_rooms),
        "totalRooms": len(all_room_numbers),
        "availableCount": len(available_rooms)
    }

@router.post("")
def add_room(
    req: RoomCreate,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    clean_num = req.roomNumber.strip()
    if not clean_num:
        raise HTTPException(status_code=400, detail="Room identifier is required.")

    existing = db.query(RoomModel).filter(
        RoomModel.firm_id == current_user.firm_id,
        RoomModel.room_number == clean_num
    ).first()

    if existing:
        raise HTTPException(status_code=400, detail=f"Room {clean_num} already exists in inventory.")

    new_room = RoomModel(
        firm_id=current_user.firm_id,
        room_number=clean_num,
        room_type=req.roomType or "Standard",
        is_staff_room=bool(req.isStaffRoom)
    )
    db.add(new_room)
    db.commit()
    broadcast_sync(current_user.firm_id, "ROOM_UPDATED", {"room": clean_num})
    return {"success": True}

@router.post("/bulk")
def add_rooms_bulk(
    req: BulkRoomsCreate,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    if not req.rooms or len(req.rooms) == 0:
        raise HTTPException(status_code=400, detail="No rooms provided in request.")

    existing_rooms = set(
        r[0] for r in db.query(RoomModel.room_number).filter(
            RoomModel.firm_id == current_user.firm_id
        ).all()
    )

    created_rooms = []
    skipped_rooms = []

    for r in req.rooms:
        clean_num = str(r.roomNumber).strip()
        if not clean_num:
            continue
        if clean_num in existing_rooms:
            skipped_rooms.append(clean_num)
            continue

        new_room = RoomModel(
            firm_id=current_user.firm_id,
            room_number=clean_num,
            room_type=r.roomType or "Standard",
            is_staff_room=bool(r.isStaffRoom)
        )
        db.add(new_room)
        existing_rooms.add(clean_num)
        created_rooms.append(clean_num)

    db.commit()
    if created_rooms:
        broadcast_sync(current_user.firm_id, "ROOM_UPDATED", {"count": len(created_rooms)})
    return {
        "success": True,
        "createdCount": len(created_rooms),
        "createdRooms": created_rooms,
        "skippedCount": len(skipped_rooms),
        "skippedRooms": skipped_rooms
    }

@router.put("/{room_number}")
def update_room(
    room_number: str,
    req: RoomUpdate,
    authorization: Optional[str] = Header(None),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    caller_role = resolve_caller_role(authorization, db)
    if caller_role not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin and Admin can modify room settings.")

    room = db.query(RoomModel).filter(
        RoomModel.firm_id == current_user.firm_id,
        RoomModel.room_number == room_number
    ).first()

    if not room:
        raise HTTPException(status_code=404, detail="Room not found.")

    new_num = req.roomNumber.strip() if req.roomNumber else room_number
    if new_num != room_number:
        exists = db.query(RoomModel).filter(
            RoomModel.firm_id == current_user.firm_id,
            RoomModel.room_number == new_num
        ).first()
        if exists:
            raise HTTPException(status_code=400, detail=f"Room {new_num} already exists in inventory.")

        db.query(BookingModel).filter(
            BookingModel.firm_id == current_user.firm_id,
            BookingModel.room == room_number
        ).update({"room": new_num}, synchronize_session=False)

        room.room_number = new_num

    if req.roomType is not None:
        room.room_type = req.roomType
    if req.isStaffRoom is not None:
        room.is_staff_room = req.isStaffRoom
        if req.isStaffRoom:
            db.query(BookingModel).filter(
                BookingModel.firm_id == current_user.firm_id,
                BookingModel.room == room.room_number
            ).update({"room": ""}, synchronize_session=False)

    db.commit()
    broadcast_sync(current_user.firm_id, "ROOM_UPDATED", {"room": room.room_number})
    return {"success": True}

@router.delete("/{room_number}")
def delete_room(
    room_number: str,
    authorization: Optional[str] = Header(None),
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    caller_role = resolve_caller_role(authorization, db)
    if caller_role not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin and Admin can delete rooms.")

    room = db.query(RoomModel).filter(
        RoomModel.firm_id == current_user.firm_id,
        RoomModel.room_number == room_number
    ).first()
    if not room:
        raise HTTPException(status_code=404, detail=f"Room '{room_number}' not found.")

    occupied = db.query(BookingModel).filter(
        BookingModel.firm_id == current_user.firm_id,
        BookingModel.room == room_number,
        BookingModel.status.in_(["In-House", "Checked-In"])
    ).first()
    if occupied:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete Room '{room_number}' because guest '{occupied.guest_name}' is currently staying in it. Check out the guest first."
        )

    db.query(BookingModel).filter(
        BookingModel.firm_id == current_user.firm_id,
        BookingModel.room == room_number
    ).update({"room": ""}, synchronize_session=False)
    db.delete(room)
    db.commit()
    broadcast_sync(current_user.firm_id, "ROOM_UPDATED", {"room": room_number, "deleted": True})
    return {"success": True}

class RoomCleanlinessUpdate(BaseModel):
    cleanlinessStatus: str

@router.put("/{room_number}/cleanliness")
def update_room_cleanliness(
    room_number: str,
    req: RoomCleanlinessUpdate,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    valid_statuses = ["Clean", "Occupied Dirty", "Cleaning in Progress", "Inspected", "Out of Order"]
    if req.cleanlinessStatus not in valid_statuses:
        raise HTTPException(status_code=400, detail=f"Invalid cleanliness status. Allowed: {valid_statuses}")

    room = db.query(RoomModel).filter(
        RoomModel.firm_id == current_user.firm_id,
        RoomModel.room_number == room_number
    ).first()
    if not room:
        raise HTTPException(status_code=404, detail=f"Room '{room_number}' not found.")

    room.cleanliness_status = req.cleanlinessStatus
    db.commit()

    broadcast_sync(current_user.firm_id, "ROOM_CLEANLINESS_UPDATED", {
        "room": room_number,
        "cleanlinessStatus": req.cleanlinessStatus
    })

    return {
        "success": True,
        "roomNumber": room_number,
        "cleanlinessStatus": req.cleanlinessStatus
    }


