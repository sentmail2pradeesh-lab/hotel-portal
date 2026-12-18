from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import PropertyAccount, RoomModel, BookingModel, ExpenseModel, BillModel, EmployeeModel
from backend.app.core.security import get_manager_me, confidential_booking_ids
from backend.app.core.formatters import format_booking_response, format_bill_response
from backend.app.core.commission import get_commission_settings, is_walk_in_booking

router = APIRouter(tags=["Reports & Analytics"])

@router.get("/admin/report-records")
def get_report_records(
    mgr_payload: dict = Depends(get_manager_me),
    db: Session = Depends(get_db)
):
    if mgr_payload.get("role") not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Only admin accounts can export reports across all properties.")

    props = {p.firm_id: p for p in db.query(PropertyAccount).all()}

    def owner(firm_id):
        prop = props.get(firm_id)
        return {
            "firmId": firm_id,
            "propertyCode": (prop.property_code if prop else None) or "",
            "propertyName": (prop.firm_name if prop else None) or "",
        }

    hidden_ids = confidential_booking_ids(db)
    bookings = [
        {**format_booking_response(b).model_dump(), **owner(b.firm_id)}
        for b in db.query(BookingModel).all() if not b.is_confidential and not b.is_hidden
    ]
    bills = [
        {**format_bill_response(b, props[b.firm_id].firm_name if b.firm_id in props else None).model_dump(), **owner(b.firm_id)}
        for b in db.query(BillModel).all() if b.booking_id not in hidden_ids
    ]
    expenses = [
        {"id": e.id, "date": e.date, "category": e.category, "description": e.description or "", "amount": e.amount, **owner(e.firm_id)}
        for e in db.query(ExpenseModel).all()
    ]
    return {"bookings": bookings, "bills": bills, "expenses": expenses}

@router.get("/admin/properties-summary")
def get_admin_properties_summary(
    mgr_payload: dict = Depends(get_manager_me),
    db: Session = Depends(get_db)
):
    caller_role = mgr_payload.get("role")
    if caller_role not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Unauthorized.")

    properties = db.query(PropertyAccount).all()
    now_dt = datetime.now()
    today_str = now_dt.strftime("%Y-%m-%d")
    current_month_prefix = now_dt.strftime("%Y-%m")
    month_days_elapsed = max(1, now_dt.day)

    results = []
    for p in properties:
        rooms = db.query(RoomModel).filter(RoomModel.firm_id == p.firm_id, RoomModel.is_staff_room == False).all()
        pg_rooms_count = db.query(RoomModel).filter(RoomModel.firm_id == p.firm_id, RoomModel.is_staff_room == True).count()
        total_rooms = len(rooms)
        valid_room_numbers = set(r.room_number for r in rooms)
        comm_rates = get_commission_settings(db, p.firm_id)
        guest_comm_rate = comm_rates["guestCommission"]
        pg_comm_rate = comm_rates["pgCommission"]

        occupancy_bookings = db.query(BookingModel).filter(BookingModel.firm_id == p.firm_id, BookingModel.is_hidden == False).all()
        all_bookings = [b for b in occupancy_bookings if not b.is_confidential and b.status not in ["Draft", "Cancelled"]]

        in_house_stays = [b for b in all_bookings if b.status in ["In-House", "Checked-In"]]
        occupied_rooms = len(set(b.room for b in occupancy_bookings if b.status in ["In-House", "Checked-In"] and b.room and b.room.strip() in valid_room_numbers))

        today_bookings = [b for b in all_bookings if (b.check_in or "")[:10] == today_str]
        month_bookings = [b for b in all_bookings if (b.check_in or "").startswith(current_month_prefix)]

        today_income = sum(b.amount_paid or 0.0 for b in today_bookings if b.payment_status != "Unpaid")
        monthly_income = sum(b.amount_paid or 0.0 for b in month_bookings if b.payment_status != "Unpaid")

        today_online_count = sum(1 for b in today_bookings if not is_walk_in_booking(b.booking_type))
        month_online_count = sum(1 for b in month_bookings if not is_walk_in_booking(b.booking_type))

        today_guest_comm = today_online_count * guest_comm_rate
        today_pg_comm = pg_rooms_count * pg_comm_rate
        today_commission = today_guest_comm + today_pg_comm

        month_guest_comm = month_online_count * guest_comm_rate
        month_pg_comm = pg_rooms_count * pg_comm_rate * month_days_elapsed
        monthly_commission = month_guest_comm + month_pg_comm

        expenses = db.query(ExpenseModel).filter(ExpenseModel.firm_id == p.firm_id).all()
        today_expense = sum(e.amount or 0.0 for e in expenses if e.date == today_str)
        monthly_expense = sum(e.amount or 0.0 for e in expenses if (e.date or "").startswith(current_month_prefix))

        unpaid_balance = sum(
            max(0.0, (b.total_amount or b.amount_paid or 0.0) - (b.amount_paid or 0.0))
            for b in in_house_stays
        )

        emp_count = db.query(EmployeeModel).filter(EmployeeModel.firm_id == p.firm_id).count()

        results.append({
            "firmId": p.firm_id,
            "propertyCode": p.property_code or "PR",
            "firmName": p.firm_name,
            "address": p.address,
            "phone": p.phone,
            "mapLocation": getattr(p, "map_location", None),
            "checkinBufferMinutes": getattr(p, "checkin_buffer_minutes", 120) or 120,
            "totalRooms": total_rooms,
            "pgRoomsCount": pg_rooms_count,
            "occupiedRooms": occupied_rooms,
            "availableRooms": max(0, total_rooms - occupied_rooms),
            "occupancyRate": round((occupied_rooms / total_rooms * 100), 1) if total_rooms > 0 else 0.0,
            "inHouseGuests": len(in_house_stays),
            "guestCommissionRate": guest_comm_rate,
            "pgCommissionRate": pg_comm_rate,
            "todayIncome": today_income,
            "todayCommission": today_commission,
            "todayNetAfterCommission": today_income - today_commission,
            "todayExpense": today_expense,
            "monthlyIncome": monthly_income,
            "monthlyCommission": monthly_commission,
            "monthlyNetAfterCommission": monthly_income - monthly_commission,
            "monthlyExpense": monthly_expense,
            "netMonthlyProfit": (monthly_income - monthly_commission) - monthly_expense,
            "unpaidBalance": unpaid_balance,
            "employeeCount": emp_count
        })

    return results

@router.get("/admin/consolidated-financial-logs")
def get_consolidated_financial_logs(
    mgr_payload: dict = Depends(get_manager_me),
    db: Session = Depends(get_db)
):
    caller_role = mgr_payload.get("role")
    if caller_role not in ["Overall Admin", "Super Admin", "Admin"]:
        raise HTTPException(status_code=403, detail="Unauthorized.")

    properties = {p.firm_id: p for p in db.query(PropertyAccount).all()}
    hidden_ids = confidential_booking_ids(db)
    all_bills = [b for b in db.query(BillModel).order_by(BillModel.date.desc()).all() if b.booking_id not in hidden_ids]
    all_expenses = db.query(ExpenseModel).order_by(ExpenseModel.date.desc()).all()
    all_bookings = db.query(BookingModel).filter(BookingModel.is_hidden == False, BookingModel.is_confidential == False).order_by(BookingModel.check_in.desc()).all()

    bill_logs = []
    for b in all_bills:
        prop = properties.get(b.firm_id)
        bill_logs.append({
            "type": "Bill",
            "id": b.id,
            "billNumber": getattr(b, "bill_number", None) or b.id,
            "propertyName": getattr(b, "property_name", None) or (prop.firm_name if prop else "Unknown"),
            "propertyCode": prop.property_code if prop else "",
            "guestName": b.guest_name,
            "roomNo": b.room_no,
            "amount": b.total,
            "date": b.date,
            "category": "Room Billing & Add-ons"
        })

    expense_logs = []
    for e in all_expenses:
        prop = properties.get(e.firm_id)
        expense_logs.append({
            "type": "Expense",
            "id": e.id,
            "propertyName": prop.firm_name if prop else "Unknown",
            "propertyCode": prop.property_code if prop else "",
            "category": e.category,
            "description": e.description,
            "amount": e.amount,
            "date": e.date
        })

    booking_logs = []
    for bk in all_bookings:
        prop = properties.get(bk.firm_id)
        tot = float(bk.total_amount or bk.amount_paid or 0.0)
        paid = float(bk.amount_paid or 0.0)
        due = max(0.0, tot - paid)
        booking_logs.append({
            "type": "Booking Payment",
            "id": bk.id,
            "manualId": bk.manual_id or bk.id,
            "propertyName": prop.firm_name if prop else "Unknown",
            "propertyCode": prop.property_code if prop else "",
            "guestName": bk.guest_name,
            "roomNo": bk.room,
            "totalAmount": tot,
            "amountPaid": paid,
            "balanceDue": due,
            "paidVia": bk.paid_via,
            "paymentStatus": bk.payment_status,
            "date": bk.check_in,
            "status": bk.status
        })

    bill_booking_ids = set(b.booking_id for b in all_bills if b.booking_id)
    bills_rev = sum(b.total for b in all_bills)
    standalone_booking_rev = sum(
        bk.amount_paid or 0.0 for bk in all_bookings
        if bk.id not in bill_booking_ids and bk.payment_status != "Unpaid"
    )
    total_revenue = bills_rev + standalone_booking_rev
    total_expenses = sum(e.amount for e in all_expenses)
    total_dues = sum(max(0.0, (bk.total_amount or 0.0) - (bk.amount_paid or 0.0)) for bk in all_bookings if bk.status in ["In-House", "Checked-In"])

    return {
        "summary": {
            "totalRevenue": total_revenue,
            "totalExpenses": total_expenses,
            "netProfit": total_revenue - total_expenses,
            "totalDues": total_dues,
            "totalProperties": len(properties)
        },
        "bills": bill_logs,
        "expenses": expense_logs,
        "bookingPayments": booking_logs
    }

