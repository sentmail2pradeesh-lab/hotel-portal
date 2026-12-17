import os
import sys
from concurrent.futures import ThreadPoolExecutor
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT_DIR = os.path.dirname(BASE_DIR)
for p in (ROOT_DIR, BASE_DIR):
    if p not in sys.path:
        sys.path.insert(0, p)

from backend.database import Base, get_db
from backend.main import app


@pytest.fixture(scope="module")
def edge_client():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    prev_override = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = override_get_db
    Base.metadata.create_all(bind=engine)
    try:
        yield TestClient(app)
    finally:
        Base.metadata.drop_all(bind=engine)
        if prev_override is not None:
            app.dependency_overrides[get_db] = prev_override
        else:
            app.dependency_overrides.pop(get_db, None)


@pytest.fixture(scope="module")
def env_setup(edge_client):
    reg = edge_client.post("/api/auth/admin/register", json={
        "name": "Edge Super Admin",
        "email": "edge_admin@hotel.com",
        "password": "EdgePassword123",
        "phone": "9999988888"
    })
    assert reg.status_code == 200
    token = reg.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    prop_a_res = edge_client.post("/api/properties", json={
        "firmName": "Alpha Grand Hotel",
        "propertyCode": "AGH-01",
        "initialRooms": [
            {"roomNumber": "101", "roomType": "Deluxe", "isStaffRoom": False},
            {"roomNumber": "102", "roomType": "Standard", "isStaffRoom": False},
            {"roomNumber": "103", "roomType": "Standard", "isStaffRoom": False},
            {"roomNumber": "901", "roomType": "Staff Room", "isStaffRoom": True}
        ]
    }, headers=headers)
    assert prop_a_res.status_code == 200
    firm_a = prop_a_res.json()["firmId"]

    prop_b_res = edge_client.post("/api/properties", json={
        "firmName": "Beta Suites",
        "propertyCode": "BS-02",
        "initialRooms": [
            {"roomNumber": "101", "roomType": "Deluxe", "isStaffRoom": False}
        ]
    }, headers=headers)
    assert prop_b_res.status_code == 200
    firm_b = prop_b_res.json()["firmId"]

    return {
        "token": token,
        "firm_a": firm_a,
        "firm_b": firm_b,
        "headers_a": {"Authorization": f"Bearer {token}", "X-Property-ID": firm_a},
        "headers_b": {"Authorization": f"Bearer {token}", "X-Property-ID": firm_b},
    }


def _booking_payload(**overrides):
    base = {
        "guestName": "Test Guest",
        "phone": "9876500001",
        "room": "101",
        "checkIn": "2026-12-20",
        "checkOut": "2026-12-24",
        "totalAmount": 4000.0,
        "amountPaid": 4000.0,
        "paidVia": "Cash",
        "idCardType": "Aadhaar Card",
        "status": "Upcoming",
    }
    base.update(overrides)
    return base


def test_double_booking_all_overlap_scenarios(edge_client, env_setup):
    h_a = env_setup["headers_a"]
    h_b = env_setup["headers_b"]

    # Base stay on Room 101: Dec 20 -> Dec 24
    r_base = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Base Occupant",
        room="101",
        checkIn="2026-12-20",
        checkOut="2026-12-24"
    ), headers=h_a)
    assert r_base.status_code == 200
    base_id = r_base.json()["id"]

    # 1. Exact same dates -> BLOCKED
    r_exact = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Overlap Exact", room="101", checkIn="2026-12-20", checkOut="2026-12-24"
    ), headers=h_a)
    assert r_exact.status_code == 400

    # 2. Partial overlap at start (Dec 18 -> Dec 21) -> BLOCKED
    r_start = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Overlap Start", room="101", checkIn="2026-12-18", checkOut="2026-12-21"
    ), headers=h_a)
    assert r_start.status_code == 400

    # 3. Partial overlap at end (Dec 23 -> Dec 26) -> BLOCKED
    r_end = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Overlap End", room="101", checkIn="2026-12-23", checkOut="2026-12-26"
    ), headers=h_a)
    assert r_end.status_code == 400

    # 4. Containment: new wraps base (Dec 19 -> Dec 26) -> BLOCKED
    r_wrap = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Overlap Wrap", room="101", checkIn="2026-12-19", checkOut="2026-12-26"
    ), headers=h_a)
    assert r_wrap.status_code == 400

    # 5. Containment: new strictly inside base (Dec 21 -> Dec 23) -> BLOCKED
    r_inner = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Overlap Inner", room="101", checkIn="2026-12-21", checkOut="2026-12-23"
    ), headers=h_a)
    assert r_inner.status_code == 400

    # 6. Back-to-back SAME-DAY turnover: checkIn == 2026-12-24 -> ALLOWED
    r_after = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Turnover After", room="101", checkIn="2026-12-24", checkOut="2026-12-26"
    ), headers=h_a)
    assert r_after.status_code == 200
    after_id = r_after.json()["id"]

    # 7. Back-to-back BEFORE: checkOut == 2026-12-20 -> ALLOWED
    r_before = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Turnover Before", room="101", checkIn="2026-12-18", checkOut="2026-12-20"
    ), headers=h_a)
    assert r_before.status_code == 200

    # 8. Extending Turnover After backward into Dec 23 via PUT -> BLOCKED
    r_upd_collide = edge_client.put(f"/api/bookings/{after_id}", json={
        "checkIn": "2026-12-23"
    }, headers=h_a)
    assert r_upd_collide.status_code == 400

    # 9. Cross-property isolation: Property B booking Room 101 on Dec 20 -> Dec 24 -> ALLOWED
    r_prop_b = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Prop B Guest", room="101", checkIn="2026-12-20", checkOut="2026-12-24"
    ), headers=h_b)
    assert r_prop_b.status_code == 200

    # 10. Staff room / nonexistent room -> BLOCKED
    r_staff = edge_client.post("/api/bookings", json=_booking_payload(room="901"), headers=h_a)
    assert r_staff.status_code == 400
    r_ghost = edge_client.post("/api/bookings", json=_booking_payload(room="999"), headers=h_a)
    assert r_ghost.status_code == 400

    # 11. Cancelled stay releases room for overlapping re-booking
    r_cancel = edge_client.put(f"/api/bookings/{base_id}", json={"status": "Cancelled"}, headers=h_a)
    assert r_cancel.status_code == 200
    r_rebook = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Replacement Guest", room="101", checkIn="2026-12-20", checkOut="2026-12-24"
    ), headers=h_a)
    assert r_rebook.status_code == 200


def test_concurrent_double_booking_race_condition(edge_client, env_setup):
    h_a = env_setup["headers_a"]

    def attempt_book(idx):
        return edge_client.post("/api/bookings", json=_booking_payload(
            guestName=f"Concurrent Clerk {idx}",
            room="102",
            checkIn="2027-01-10",
            checkOut="2027-01-12"
        ), headers=h_a)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(attempt_book, [1, 2]))

    codes = sorted([r.status_code for r in results])
    assert codes == [200, 400], f"Expected exactly one 200 and one 400 on race booking, got {codes}"


def test_payment_structure_and_checkout_worst_cases(edge_client, env_setup):
    h_a = env_setup["headers_a"]

    # 1. Online Pre-paid with totalAmount=5000 but amountPaid=0 MUST NOT be marked Fully Paid
    r_prepaid_unpaid = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="False Prepaid",
        room="102",
        checkIn="2026-12-28",
        checkOut="2026-12-30",
        bookingType="Online Pre-paid",
        isPrepaid=True,
        totalAmount=5000.0,
        amountPaid=0.0,
        paidVia="Online Payment"
    ), headers=h_a)
    assert r_prepaid_unpaid.status_code == 200
    b_unpaid_id = r_prepaid_unpaid.json()["id"]
    assert r_prepaid_unpaid.json()["paymentStatus"] == "Unpaid"

    # Check in -> attempt checkout -> MUST be blocked due to ₹5000 balance
    assert edge_client.post(f"/api/bookings/{b_unpaid_id}/checkin", headers=h_a).status_code == 200
    assert edge_client.post(f"/api/bookings/{b_unpaid_id}/checkout", headers=h_a).status_code == 400

    # 2. Overpayment (amountPaid > totalAmount) -> BLOCKED (400)
    r_overpay = edge_client.put(f"/api/bookings/{b_unpaid_id}", json={
        "totalAmount": 5000.0,
        "amountPaid": 6500.0
    }, headers=h_a)
    assert r_overpay.status_code == 400

    # 3. Partial settlement -> status becomes Partially Paid -> checkout STILL blocked
    r_part = edge_client.put(f"/api/bookings/{b_unpaid_id}", json={
        "amountPaid": 2500.0,
        "paidVia": "Cash"
    }, headers=h_a)
    assert r_part.status_code == 200
    assert r_part.json()["paymentStatus"] == "Partially Paid"
    assert edge_client.post(f"/api/bookings/{b_unpaid_id}/checkout", headers=h_a).status_code == 400

    # 4. UPI settlement without UTR/TxnID -> BLOCKED (400), including lowercase variant
    r_upi_missing = edge_client.put(f"/api/bookings/{b_unpaid_id}", json={
        "amountPaid": 5000.0,
        "paidVia": "UPI (owner upi)"
    }, headers=h_a)
    assert r_upi_missing.status_code == 400

    # 5. Full UPI settlement with UTR -> Fully Paid -> checkout succeeds & room transitions to Cleaning in Progress
    r_upi_ok = edge_client.put(f"/api/bookings/{b_unpaid_id}", json={
        "amountPaid": 5000.0,
        "paidVia": "UPI (Owner UPI)",
        "txnId": "UTR44556677"
    }, headers=h_a)
    assert r_upi_ok.status_code == 200
    assert r_upi_ok.json()["paymentStatus"] == "Fully Paid"

    r_co = edge_client.post(f"/api/bookings/{b_unpaid_id}/checkout", headers=h_a)
    assert r_co.status_code == 200
    assert r_co.json()["status"] == "Completed"

    sync_res = edge_client.get("/api/sync", headers=h_a).json()
    rm_102 = next(r for r in sync_res["roomDetails"] if r["roomNumber"] == "102")
    assert rm_102["cleanlinessStatus"] == "Cleaning in Progress"

    # 6. Trying to mark unassigned booking In-House via PUT -> BLOCKED (400)
    r_no_room = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Unassigned Draft",
        room=None,
        checkIn="2027-02-01",
        checkOut="2027-02-03",
        status="Draft",
        idCardType=None
    ), headers=h_a)
    assert r_no_room.status_code == 200
    draft_id = r_no_room.json()["id"]
    r_bypass = edge_client.put(f"/api/bookings/{draft_id}", json={"status": "In-House"}, headers=h_a)
    assert r_bypass.status_code == 400

    # 7. Zero-tariff complimentary stay checks out cleanly
    r_comp = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Complimentary VIP",
        room="103",
        checkIn="2027-02-05",
        checkOut="2027-02-06",
        totalAmount=0.0,
        amountPaid=0.0,
        paidVia="Cash",
        status="In-House"
    ), headers=h_a)
    assert r_comp.status_code == 200
    comp_id = r_comp.json()["id"]
    assert edge_client.post(f"/api/bookings/{comp_id}/checkout", headers=h_a).status_code == 200


def test_split_billing_and_cross_property_bill_edge_cases(edge_client, env_setup):
    h_a = env_setup["headers_a"]
    h_b = env_setup["headers_b"]

    stay_a = edge_client.post("/api/bookings", json=_booking_payload(
        guestName="Folio Stay Guest",
        room="103",
        checkIn="2027-03-01",
        checkOut="2027-03-04",
        totalAmount=6000.0,
        amountPaid=6000.0
    ), headers=h_a)
    assert stay_a.status_code == 200
    b_id = stay_a.json()["id"]

    # Folio A & Folio B linked to Property A stay
    fa = edge_client.post("/api/bills", json={
        "bookingId": b_id,
        "folioType": "Folio A (Master / Room Tariff)",
        "guestName": "Folio Stay Guest",
        "roomNo": "103",
        "roomCharge": 6000.0,
        "addOns": [],
        "total": 6000.0,
        "date": "2027-03-04"
    }, headers=h_a)
    assert fa.status_code == 200
    assert fa.json()["folioType"] == "Folio A (Master / Room Tariff)"

    fb = edge_client.post("/api/bills", json={
        "bookingId": b_id,
        "folioType": "Folio B (Incidentals & Personal)",
        "guestName": "Folio Stay Guest",
        "roomNo": "103",
        "roomCharge": 0.0,
        "addOns": [
            {"id": "1", "name": "Room Service Dinner", "amount": 850.0},
            {"id": "2", "name": "Laundry", "amount": 250.0}
        ],
        "total": 1100.0,
        "date": "2027-03-04"
    }, headers=h_a)
    assert fb.status_code == 200
    assert fb.json()["folioType"] == "Folio B (Incidentals & Personal)"

    # Negative add-on inside positive total -> BLOCKED (400)
    bad_addon = edge_client.post("/api/bills", json={
        "bookingId": b_id,
        "guestName": "Folio Stay Guest",
        "roomNo": "103",
        "roomCharge": 1000.0,
        "addOns": [{"id": "x", "name": "Fake Credit", "amount": -200.0}],
        "total": 800.0,
        "date": "2027-03-04"
    }, headers=h_a)
    assert bad_addon.status_code == 400

    # Property B trying to link a bill to Property A's bookingId -> BLOCKED (404)
    cross_bill = edge_client.post("/api/bills", json={
        "bookingId": b_id,
        "guestName": "Cross Tenant",
        "roomNo": "101",
        "roomCharge": 500.0,
        "addOns": [],
        "total": 500.0,
        "date": "2027-03-04"
    }, headers=h_b)
    assert cross_bill.status_code == 404
