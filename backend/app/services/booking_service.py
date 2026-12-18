import json
import threading
from datetime import datetime
from typing import Optional, List
from fastapi import HTTPException
from sqlalchemy.orm import Session

from backend.models import PropertyAccount, RoomModel, BookingModel
from backend.schemas import (
    BookingCreate, BookingUpdate, BookingResponse, AllotRoomRequest, EarlyCheckoutRequest,
    BulkImportRequest, BulkImportResponse
)
from backend.app.core.formatters import derive_payment_status, format_booking_response
from backend.app.services.audit_service import log_audit_event

# Serializes booking ID allocation + room collision checks across concurrent worker threads
BOOKING_WRITE_LOCK = threading.Lock()


def generate_next_booking_id(db: Session) -> str:
    all_booking_ids = [b[0] for b in db.query(BookingModel.id).all() if b[0]]
    max_num = 0
    for bid in all_booking_ids:
        if bid.startswith("ASZ-"):
            try:
                num_part = int(bid.replace("ASZ-", ""))
                if num_part > max_num:
                    max_num = num_part
            except ValueError:
                pass
    candidate_num = max_num + 1
    booking_id = f"ASZ-{candidate_num:03d}"
    while db.query(BookingModel).filter(BookingModel.id == booking_id).first():
        candidate_num += 1
        booking_id = f"ASZ-{candidate_num:03d}"
    return booking_id

class BookingService:
    @staticmethod
    def check_room_collision_with_lock(
        db: Session,
        firm_id: str,
        room: str,
        check_in: str,
        check_out: str,
        exclude_booking_id: Optional[str] = None
    ):
        query = db.query(BookingModel).with_for_update().filter(
            BookingModel.firm_id == firm_id,
            BookingModel.room == room,
            BookingModel.status.in_(["In-House", "Checked-In", "Upcoming", "Confirmed"]),
            BookingModel.check_in < check_out,
            BookingModel.check_out > check_in
        )
        if exclude_booking_id:
            query = query.filter(BookingModel.id != exclude_booking_id)

        conflicts = query.all()
        if conflicts:
            c_names = ", ".join([c.guest_name for c in conflicts])
            raise HTTPException(
                status_code=400,
                detail=f"Room {room} is already occupied or reserved during these stay dates ({check_in} to {check_out}) by {c_names}."
            )

