import os
import sys
import pytest
from datetime import datetime, timedelta
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

# Setup path
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT_DIR = os.path.dirname(BASE_DIR)
for p in (ROOT_DIR, BASE_DIR):
    if p not in sys.path:
        sys.path.insert(0, p)

from backend.database import Base, get_db
from backend.main import app

# Use isolated in-memory SQLite database for test suite
TEST_DATABASE_URL = "sqlite:///:memory:"

test_engine = create_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()

app.dependency_overrides[get_db] = override_get_db

@pytest.fixture(scope="session", autouse=True)
def setup_database():
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)

@pytest.fixture
def client():
    return TestClient(app)

def test_system_status_initial(client):
    res = client.get("/api/auth/system-status")
    assert res.status_code == 200
    data = res.json()
    assert "isAdminRegistered" in data

def test_admin_registration_and_login(client):
    # Register Super Admin
    reg_payload = {
        "name": "Super Admin Test",
        "email": "superadmin_test@hotel.com",
        "password": "AdminPassword123",
        "phone": "9876543210"
    }
    res = client.post("/api/auth/admin/register", json=reg_payload)
    assert res.status_code == 200
    data = res.json()
    assert "token" in data
    assert data["manager"]["email"] == "superadmin_test@hotel.com"
    assert data["manager"]["role"] == "Super Admin"

    # Cannot register second Super Admin
    dup_res = client.post("/api/auth/admin/register", json=reg_payload)
    assert dup_res.status_code == 400

    # Login
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    assert login_res.status_code == 200
    login_data = login_res.json()
    assert "token" in login_data
    assert login_data["manager"]["role"] == "Super Admin"

def test_property_lifecycle(client):
    # Get Admin Token
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Create Property
    prop_payload = {
        "firmName": "Seaside Resort",
        "propertyCode": "SEA-01",
        "ownerName": "John Doe",
        "ownerPhone": "9876543211",
        "address": "Beach Road, Goa",
        "initialRooms": [
            {"roomNumber": "101", "roomType": "Deluxe", "isStaffRoom": False},
            {"roomNumber": "102", "roomType": "Standard", "isStaffRoom": False},
            {"roomNumber": "103", "roomType": "Staff Quarters", "isStaffRoom": True}
        ]
    }
    res = client.post("/api/properties", json=prop_payload, headers=headers)
    assert res.status_code == 200
    prop_data = res.json()
    firm_id = prop_data["firmId"]
    assert prop_data["firmName"] == "Seaside Resort"
    assert prop_data["propertyCode"] == "SEA-01"

    # List Properties
    list_res = client.get("/api/properties", headers=headers)
    assert list_res.status_code == 200
    assert any(p["firmId"] == firm_id for p in list_res.json())

    # Update Property
    update_res = client.put(f"/api/properties/{firm_id}", json={
        "firmName": "Seaside Luxury Resort"
    }, headers=headers)
    assert update_res.status_code == 200
    assert update_res.json()["firmName"] == "Seaside Luxury Resort"

def test_rooms_and_availability(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # Add single room
    add_res = client.post("/api/rooms", json={"roomNumber": "104", "roomType": "Suite", "isStaffRoom": False}, headers=headers)
    assert add_res.status_code == 200

    # Duplicate room should fail
    dup_res = client.post("/api/rooms", json={"roomNumber": "104"}, headers=headers)
    assert dup_res.status_code == 400

    # Add bulk rooms
    bulk_res = client.post("/api/rooms/bulk", json={
        "rooms": [
            {"roomNumber": "201", "roomType": "Deluxe"},
            {"roomNumber": "202", "roomType": "Deluxe"}
        ]
    }, headers=headers)
    assert bulk_res.status_code == 200
    assert bulk_res.json()["createdCount"] == 2

    # Check available rooms
    avail_res = client.get("/api/rooms/available?checkIn=2026-11-01&checkOut=2026-11-03", headers=headers)
    assert avail_res.status_code == 200
    avail_data = avail_res.json()
    assert "101" in avail_data["availableRooms"]
    assert "103" not in avail_data["availableRooms"]  # staff room excluded

def test_booking_creation_and_room_collision(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # 1. Create booking for room 101: 2026-11-10 to 2026-11-15
    booking_1 = {
        "guestName": "Alice Johnson",
        "phone": "9123456780",
        "room": "101",
        "checkIn": "2026-11-10",
        "checkOut": "2026-11-15",
        "totalAmount": 5000.0,
        "amountPaid": 5000.0,
        "paidVia": "Cash",
        "idCardType": "Aadhaar Card",
        "status": "Upcoming"
    }
    res1 = client.post("/api/bookings", json=booking_1, headers=headers)
    assert res1.status_code == 200
    b1_data = res1.json()
    assert b1_data["room"] == "101"

    # 2. Overlapping booking for room 101 should be rejected!
    booking_2_collide = {
        "guestName": "Bob Smith",
        "phone": "9123456781",
        "room": "101",
        "checkIn": "2026-11-12",
        "checkOut": "2026-11-14",
        "totalAmount": 2000.0,
        "amountPaid": 2000.0,
        "paidVia": "Cash",
        "idCardType": "Passport",
        "status": "Upcoming"
    }
    res2 = client.post("/api/bookings", json=booking_2_collide, headers=headers)
    # This should fail with 400 because Room 101 is already booked!
    assert res2.status_code == 400, f"Expected 400 collision error, got {res2.status_code}: {res2.text}"

def test_booking_date_validation(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # Invalid dates: checkOut <= checkIn
    invalid_booking = {
        "guestName": "Invalid Date Guest",
        "phone": "9123456782",
        "checkIn": "2026-11-20",
        "checkOut": "2026-11-18",
        "idCardType": "Aadhaar Card"
    }
    res = client.post("/api/bookings", json=invalid_booking, headers=headers)
    assert res.status_code == 400

def test_checkin_and_checkout_workflow(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # Create stay with unpaid balance
    stay = {
        "guestName": "Charlie Brown",
        "phone": "9123456783",
        "room": "102",
        "checkIn": "2026-11-01",
        "checkOut": "2026-11-05",
        "totalAmount": 4000.0,
        "amountPaid": 2000.0,
        "paidVia": "Cash",
        "idCardType": "Voter ID",
        "status": "Upcoming"
    }
    res = client.post("/api/bookings", json=stay, headers=headers)
    assert res.status_code == 200
    b_id = res.json()["id"]

    # Check in
    checkin_res = client.post(f"/api/bookings/{b_id}/checkin", headers=headers)
    assert checkin_res.status_code == 200
    assert checkin_res.json()["status"] == "In-House"

    # Try to checkout without full payment -> must be BLOCKED
    checkout_res = client.post(f"/api/bookings/{b_id}/checkout", headers=headers)
    assert checkout_res.status_code == 400
    assert "Full payment is required" in checkout_res.json()["detail"]

    # Settle payment
    update_res = client.put(f"/api/bookings/{b_id}", json={
        "amountPaid": 4000.0,
        "paymentStatus": "Fully Paid"
    }, headers=headers)
    assert update_res.status_code == 200
    assert update_res.json()["paymentStatus"] == "Fully Paid"

    # Checkout now succeeds
    checkout_success = client.post(f"/api/bookings/{b_id}/checkout", headers=headers)
    assert checkout_success.status_code == 200
    assert checkout_success.json()["status"] == "Completed"

def test_sync_property_data(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    sync_res = client.get("/api/sync", headers=headers)
    assert sync_res.status_code == 200
    data = sync_res.json()
    assert "rooms" in data
    assert "roomDetails" in data
    assert "bookings" in data
    assert "expenses" in data
    assert "bills" in data
    assert "registerStatus" in data
    assert "featureToggles" in data


def test_expense_crud(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # 1. Create expense
    exp_payload = {
        "title": "Laundry Detergent",
        "category": "Housekeeping",
        "amount": 450.0,
        "paymentMode": "Cash",
        "date": "2026-11-01"
    }
    create_res = client.post("/api/expenses", json=exp_payload, headers=headers)
    assert create_res.status_code == 200
    exp_data = create_res.json()
    exp_id = exp_data["id"]
    assert exp_data["amount"] == 450.0

    # 2. Get expenses
    get_res = client.get("/api/expenses", headers=headers)
    assert get_res.status_code == 200
    assert any(e["id"] == exp_id for e in get_res.json())

    # 3. Update expense (New PUT endpoint)
    update_res = client.put(f"/api/expenses/{exp_id}", json={
        "description": "Bulk Laundry Detergent",
        "amount": 550.0
    }, headers=headers)
    assert update_res.status_code == 200
    updated_data = update_res.json()
    assert updated_data["description"] == "Bulk Laundry Detergent"
    assert updated_data["amount"] == 550.0

    # 4. Delete expense
    del_res = client.delete(f"/api/expenses/{exp_id}", headers=headers)
    assert del_res.status_code == 200
    assert del_res.json()["success"] is True

def test_room_deletion_protection(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # Add room 205
    client.post("/api/rooms", json={"roomNumber": "205", "roomType": "Standard"}, headers=headers)

    # Book room 205 and check in
    booking_res = client.post("/api/bookings", json={
        "guestName": "David Resident",
        "phone": "9988776655",
        "room": "205",
        "checkIn": "2026-11-01",
        "checkOut": "2026-11-05",
        "totalAmount": 3000.0,
        "amountPaid": 3000.0,
        "paidVia": "Cash",
        "idCardType": "Aadhaar Card"
    }, headers=headers)
    assert booking_res.status_code == 200
    b_id = booking_res.json()["id"]

    # Check in
    client.post(f"/api/bookings/{b_id}/checkin", headers=headers)

    # Attempt to delete room 205 while guest is In-House -> MUST be blocked (400)
    del_res = client.delete("/api/rooms/205", headers=headers)
    assert del_res.status_code == 400
    assert "currently staying in it" in del_res.json()["detail"].lower()

    # Checkout guest
    co_res = client.post(f"/api/bookings/{b_id}/checkout", headers=headers)
    assert co_res.status_code == 200

    # Room 205 can now be safely deleted
    del_ok = client.delete("/api/rooms/205", headers=headers)
    assert del_ok.status_code == 200
    assert del_ok.json()["success"] is True

def test_early_checkout_workflow(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # Book room 201
    booking_res = client.post("/api/bookings", json={
        "guestName": "Elena Rostova",
        "phone": "9988776644",
        "room": "201",
        "checkIn": "2026-11-01",
        "checkOut": "2026-11-06",
        "totalAmount": 5000.0,
        "amountPaid": 5000.0,
        "paidVia": "UPI",
        "txnId": "UPI9876543210",
        "idCardType": "Passport"
    }, headers=headers)
    assert booking_res.status_code == 200
    b_id = booking_res.json()["id"]

    # Check in
    client.post(f"/api/bookings/{b_id}/checkin", headers=headers)

    # Early checkout
    eco_res = client.post(f"/api/bookings/{b_id}/early-checkout", json={"createHiddenSlot": False}, headers=headers)
    assert eco_res.status_code == 200
    assert eco_res.json()["updatedBooking"]["status"] == "Completed"

    # Cannot early checkout again
    eco_repeat = client.post(f"/api/bookings/{b_id}/early-checkout", json={"createHiddenSlot": False}, headers=headers)
    assert eco_repeat.status_code == 400

def test_employee_crud(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Create employee
    emp_payload = {
        "name": "Rajesh Kumar",
        "role": "Receptionist",
        "phone": "9811223344",
        "email": "rajesh@hotel.com"
    }
    create_res = client.post(f"/api/properties/{firm_id}/employees", json=emp_payload, headers=headers)
    assert create_res.status_code == 200
    emp_data = create_res.json()
    emp_id = emp_data["id"]
    assert emp_data["name"] == "Rajesh Kumar"

    # 2. List employees
    list_res = client.get(f"/api/properties/{firm_id}/employees", headers=headers)
    assert list_res.status_code == 200
    assert any(e["id"] == emp_id for e in list_res.json())

    # 3. Update employee
    upd_res = client.put(f"/api/employees/{emp_id}", json={
        "name": "Rajesh K.",
        "role": "Senior Receptionist"
    }, headers=headers)
    assert upd_res.status_code == 200
    assert upd_res.json()["role"] == "Senior Receptionist"

    # 4. Delete employee
    del_res = client.delete(f"/api/employees/{emp_id}", headers=headers)
    assert del_res.status_code == 200
    assert del_res.json()["success"] is True

def test_manager_invitation_lifecycle(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Admin sends invitation
    inv_payload = {
        "propertyId": firm_id,
        "email": "newmanager@hotel.com"
    }
    inv_res = client.post("/api/invitations/send", json=inv_payload, headers=headers)
    assert inv_res.status_code == 200
    inv_data = inv_res.json()
    token_str = inv_data["id"]
    assert inv_data["status"] == "pending"

    # 2. Get invitation details
    detail_res = client.get(f"/api/invitations/{token_str}")
    assert detail_res.status_code == 200
    assert detail_res.json()["email"] == "newmanager@hotel.com"

    # 3. Accept invitation
    accept_payload = {
        "token": token_str,
        "name": "New Manager",
        "password": "ManagerPassword456"
    }
    accept_res = client.post("/api/invitations/accept", json=accept_payload)
    assert accept_res.status_code == 200
    assert "token" in accept_res.json()

    # 4. New Manager logs in
    mgr_login = client.post("/api/auth/manager/login", json={
        "identity": "newmanager@hotel.com",
        "password": "ManagerPassword456"
    })
    assert mgr_login.status_code == 200
    assert mgr_login.json()["manager"]["email"] == "newmanager@hotel.com"


def test_audit_logging_and_v1_router(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # Verify /api/v1 prefix functions identically
    v1_status = client.get("/api/v1/auth/system-status")
    assert v1_status.status_code == 200
    assert v1_status.json()["isAdminRegistered"] is True

    # Query audit logs
    audit_res = client.get("/api/v1/audit-logs", headers=headers)
    assert audit_res.status_code == 200
    logs = audit_res.json()
    assert isinstance(logs, list)


def test_room_cleanliness_workflow(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # Fetch room inventory
    rooms_res = client.get("/api/rooms", headers=headers)
    assert rooms_res.status_code == 200
    rooms = rooms_res.json()
    assert len(rooms) > 0
    test_room = rooms[0]

    # Update cleanliness status to 'Cleaning in Progress'
    clean_res = client.put(f"/api/v1/rooms/{test_room}/cleanliness", json={
        "cleanlinessStatus": "Cleaning in Progress"
    }, headers=headers)
    assert clean_res.status_code == 200
    assert clean_res.json()["cleanlinessStatus"] == "Cleaning in Progress"

    # Verify sync returns the updated cleanlinessStatus
    sync_res = client.get("/api/v1/sync", headers=headers)
    assert sync_res.status_code == 200
    details = sync_res.json()["roomDetails"]
    matched = next((r for r in details if r["roomNumber"] == test_room), None)
    assert matched is not None
    assert matched["cleanlinessStatus"] == "Cleaning in Progress"

    # Transition to 'Clean'
    clean_done = client.put(f"/api/v1/rooms/{test_room}/cleanliness", json={
        "cleanlinessStatus": "Clean"
    }, headers=headers)
    assert clean_done.status_code == 200
    assert clean_done.json()["cleanlinessStatus"] == "Clean"


def test_night_audit_and_security_headers(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    prop = login_res.json()["manager"]["properties"][0]
    firm_id = prop["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # Verify security response headers
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.headers.get("x-content-type-options") == "nosniff"
    assert res.headers.get("x-frame-options") == "SAMEORIGIN"
    assert res.headers.get("referrer-policy") == "strict-origin-when-cross-origin"

    # Execute night audit
    audit_res = client.post("/api/v1/system/night-audit", headers=headers)
    assert audit_res.status_code == 200
    data = audit_res.json()
    assert data["success"] is True
    assert "reconciledStays" in data
    assert "date" in data


def test_security_system_status_and_auth_hardening(client):
    # 1. Public system status must NOT leak admin email
    status_res = client.get("/api/auth/system-status")
    assert status_res.status_code == 200
    assert "adminEmail" not in status_res.json()

    # 2. Public uninvited manager self-registration must be blocked once admin exists
    reg_res = client.post("/api/auth/manager/register", json={
        "name": "Rogue Manager",
        "email": "rogue@evil.com",
        "password": "Password123"
    })
    assert reg_res.status_code == 403

    # 3. Feature toggles endpoint requires authentication
    ft_res = client.get("/api/system/feature-toggles")
    assert ft_res.status_code == 401

    # 4. CORS must NOT reflect arbitrary third-party origins
    cors_res = client.options("/api/health", headers={
        "Origin": "https://evil.com",
        "Access-Control-Request-Method": "GET"
    })
    assert cors_res.headers.get("access-control-allow-origin") != "https://evil.com"


def test_security_cross_tenant_idor_and_privilege_escalation(client):
    admin_login = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    admin_token = admin_login.json()["token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    prop_a = admin_login.json()["manager"]["properties"][0]["firmId"]

    # Create Property B
    prop_b_res = client.post("/api/properties", json={
        "firmName": "Mountain Lodge B",
        "propertyCode": "MLB-02"
    }, headers=admin_headers)
    assert prop_b_res.status_code == 200
    prop_b = prop_b_res.json()["firmId"]

    # Create Property A Manager and Property B Admin
    mgr_a_res = client.post("/api/managers/create", json={
        "name": "Clerk A",
        "email": "clerka@hotel.com",
        "propertyId": prop_a,
        "tempPassword": "TempPassword123",
        "role": "Manager"
    }, headers=admin_headers)
    assert mgr_a_res.status_code == 200

    admin_b_res = client.post("/api/managers/create", json={
        "name": "Secondary Admin",
        "email": "adminb@hotel.com",
        "propertyId": "all",
        "tempPassword": "AdminBPassword123",
        "role": "Admin"
    }, headers=admin_headers)
    assert admin_b_res.status_code == 200

    # Login as Clerk A (Manager of Property A)
    clerk_login = client.post("/api/auth/manager/login", json={
        "identity": "clerka@hotel.com",
        "password": "TempPassword123"
    })
    assert clerk_login.status_code == 200
    clerk_token = clerk_login.json()["token"]

    # Clerk A must be blocked from subscribing to Property B's SSE event stream
    sse_res = client.get(f"/api/v1/events/stream/{prop_b}?token={clerk_token}")
    assert sse_res.status_code == 403

    # Secondary Admin must NOT be able to overwrite another Admin's password
    admin_b_login = client.post("/api/auth/manager/login", json={
        "identity": "adminb@hotel.com",
        "password": "AdminBPassword123"
    })
    admin_b_token = admin_b_login.json()["token"]
    takeover_res = client.post("/api/managers/create", json={
        "name": "Hijacked",
        "email": "superadmin_test@hotel.com",
        "propertyId": "all",
        "tempPassword": "HijackedPassword123",
        "role": "Manager"
    }, headers={"Authorization": f"Bearer {admin_b_token}"})
    assert takeover_res.status_code == 403

    # Clerk A changes password -> old TempPassword123 MUST stop working
    chg_res = client.post("/api/auth/change-password", json={
        "currentPassword": "TempPassword123",
        "newPassword": "NewPersonalPassword999"
    }, headers={"Authorization": f"Bearer {clerk_token}"})
    assert chg_res.status_code == 200

    old_login = client.post("/api/auth/manager/login", json={
        "identity": "clerka@hotel.com",
        "password": "TempPassword123"
    })
    assert old_login.status_code == 400

    new_login = client.post("/api/auth/manager/login", json={
        "identity": "clerka@hotel.com",
        "password": "NewPersonalPassword999"
    })
    assert new_login.status_code == 200


def test_security_validation_xss_and_rate_limit(client):
    from backend.app.core.rate_limit import auth_rate_limiter

    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = login_res.json()["token"]
    firm_id = login_res.json()["manager"]["properties"][0]["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # 1. Negative monetary inputs must be rejected
    neg_booking = client.post("/api/bookings", json={
        "guestName": "Negative Tester",
        "phone": "9000000000",
        "checkIn": "2026-12-20",
        "checkOut": "2026-12-22",
        "amountPaid": -500.0,
        "totalAmount": 1000.0,
        "idCardType": "Passport"
    }, headers=headers)
    assert neg_booking.status_code == 400

    neg_expense = client.post("/api/expenses", json={
        "date": "2026-12-20",
        "category": "Supplies",
        "description": "Invalid",
        "amount": -25.0
    }, headers=headers)
    assert neg_expense.status_code == 400

    neg_bill = client.post("/api/bills", json={
        "guestName": "Negative Bill",
        "roomNo": "101",
        "roomCharge": -100.0,
        "total": -100.0,
        "date": "2026-12-20"
    }, headers=headers)
    assert neg_bill.status_code == 400

    # Valid Folio B split bill persists folioType properly
    folio_b = client.post("/api/bills", json={
        "guestName": "Split Folio Guest",
        "roomNo": "101",
        "folioType": "Folio B (Incidentals & Personal)",
        "roomCharge": 0.0,
        "addOns": [{"id": "a1", "name": "Laundry", "amount": 350.0}],
        "total": 350.0,
        "date": "2026-12-20"
    }, headers=headers)
    assert folio_b.status_code == 200
    assert folio_b.json()["folioType"] == "Folio B (Incidentals & Personal)"

    # 2. Blocking unsafe HTML / SVG file uploads (Stored XSS prevention)
    xss_upload = client.post(
        "/api/documents",
        files={"file": ("payload.html", b"<script>alert(1)</script>", "text/html")},
        data={"doc_type": "id_scan"},
        headers=headers
    )
    assert xss_upload.status_code == 400

    svg_upload = client.post(
        "/api/documents",
        files={"file": ("icon.svg", b"<svg onload=alert(1)></svg>", "image/svg+xml")},
        data={"doc_type": "id_scan"},
        headers=headers
    )
    assert svg_upload.status_code == 400

    # 3. Rate limit on repeated failed login attempts
    auth_rate_limiter.reset_all()
    try:
        for _ in range(10):
            r = client.post("/api/auth/manager/login", json={
                "identity": "superadmin_test@hotel.com",
                "password": "WrongPassword!"
            })
            assert r.status_code == 400
        blocked = client.post("/api/auth/manager/login", json={
            "identity": "superadmin_test@hotel.com",
            "password": "WrongPassword!"
        })
        assert blocked.status_code == 429
    finally:
        auth_rate_limiter.reset_all()


def test_bulk_import_bookings(client):
    login_res = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    assert login_res.status_code == 200
    token = login_res.json()["token"]
    firm_id = login_res.json()["manager"]["properties"][0]["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    today_str = datetime.now().strftime("%Y-%m-%d")
    checkout_str = (datetime.now() + timedelta(days=2)).strftime("%Y-%m-%d")

    payload = {
        "bookings": [
            {
                "manualId": "OYO-CSV-001",
                "guestName": "Vikram O'Connor",
                "phone": "9876543210",
                "email": "vikram@example.com",
                "room": "101",
                "checkIn": today_str,
                "checkOut": checkout_str,
                "amountPaid": 4800.0,
                "totalAmount": 4800.0,
                "paidVia": "Online Pre-paid",
                "bookingType": "OYO",
                "guestCount": 2
            },
            {
                "manualId": "OYO-CSV-002",
                "guestName": "Ananya Sen",
                "phone": "9812345678",
                "email": "",
                "room": None,
                "checkIn": today_str,
                "checkOut": checkout_str,
                "amountPaid": 3600.0,
                "totalAmount": 3600.0,
                "paidVia": "Pay at Hotel",
                "bookingType": "OYO",
                "guestCount": 1
            },
            {
                "manualId": "OYO-CSV-001",
                "guestName": "Duplicate In Batch",
                "checkIn": today_str,
                "checkOut": checkout_str,
                "amountPaid": 1000.0
            }
        ]
    }

    res = client.post("/api/bookings/bulk-import", json=payload, headers=headers)
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["success"] is True
    assert data["importedCount"] == 2
    assert data["skippedDuplicatesCount"] == 1
    assert len(data["importedBookings"]) == 2

    first_bk, second_bk = data["importedBookings"]
    assert first_bk["id"] != second_bk["id"]
    assert first_bk["paymentStatus"] == "Fully Paid"
    assert first_bk["status"] == "Upcoming"
    assert second_bk["paymentStatus"] == "Unpaid"
    assert second_bk["amountPaid"] == 0.0
    assert second_bk["totalAmount"] == 3600.0
    assert second_bk["paidVia"] == "Pending"

    # Manager and Admin roles can also bulk-import for their assigned property
    mgr_create = client.post("/api/managers/create", json={
        "name": "CSV Import Manager",
        "email": "csv_mgr@hotel.com",
        "propertyId": firm_id,
        "tempPassword": "MgrCsvPassword1",
        "role": "Manager"
    }, headers=headers)
    assert mgr_create.status_code == 200

    mgr_login = client.post("/api/auth/manager/login", json={
        "identity": "csv_mgr@hotel.com",
        "password": "MgrCsvPassword1"
    })
    assert mgr_login.status_code == 200
    mgr_headers = {"Authorization": f"Bearer {mgr_login.json()['token']}", "X-Property-ID": firm_id}

    mgr_import = client.post("/api/bookings/bulk-import", json={
        "bookings": [{
            "manualId": "MGR-CSV-001",
            "guestName": "Manager Imported Guest",
            "checkIn": today_str,
            "checkOut": checkout_str,
            "amountPaid": 2200.0,
            "paidVia": "Cash",
            "bookingType": "OTA"
        }]
    }, headers=mgr_headers)
    assert mgr_import.status_code == 200, mgr_import.text
    assert mgr_import.json()["importedCount"] == 1


def test_staff_edit_role_change_and_delete(client):
    """Super Admin and Admin can edit staff details, change roles, reassign properties, and delete staff safely."""
    admin_login = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    super_headers = {"Authorization": f"Bearer {admin_login.json()['token']}"}

    # Create two properties
    p1 = client.post("/api/properties", json={"firmName": "Staff Test Hotel A", "propertyCode": "STA1"}, headers=super_headers)
    assert p1.status_code == 200
    firm_a = p1.json()["firmId"]

    p2 = client.post("/api/properties", json={"firmName": "Staff Test Hotel B", "propertyCode": "STB1"}, headers=super_headers)
    assert p2.status_code == 200
    firm_b = p2.json()["firmId"]

    # Create an Admin and a Manager
    adm_res = client.post("/api/managers/create", json={
        "name": "Ops Admin",
        "email": "ops_admin@hotel.com",
        "propertyId": "all",
        "tempPassword": "OpsAdminPass1",
        "role": "Admin"
    }, headers=super_headers)
    assert adm_res.status_code == 200
    ops_admin_id = adm_res.json()["manager"]["id"]

    mgr_res = client.post("/api/managers/create", json={
        "name": "Desk Lead",
        "email": "desk_lead@hotel.com",
        "propertyId": firm_a,
        "tempPassword": "DeskLeadPass1",
        "role": "Manager"
    }, headers=super_headers)
    assert mgr_res.status_code == 200
    mgr_id = mgr_res.json()["manager"]["id"]

    ops_login = client.post("/api/auth/manager/login", json={
        "identity": "ops_admin@hotel.com",
        "password": "OpsAdminPass1"
    })
    assert ops_login.status_code == 200
    ops_headers = {"Authorization": f"Bearer {ops_login.json()['token']}"}

    # Admin can edit Manager and reassign to Hotel B
    upd_by_admin = client.put(f"/api/managers/{mgr_id}", json={
        "name": "Desk Lead Updated",
        "propertyId": firm_b
    }, headers=ops_headers)
    assert upd_by_admin.status_code == 200, upd_by_admin.text
    assert upd_by_admin.json()["manager"]["name"] == "Desk Lead Updated"
    assert upd_by_admin.json()["manager"]["propertyId"] == firm_b

    # Admin CANNOT promote a Manager to Admin, delete self, or delete another Admin
    promote_by_admin = client.put(f"/api/managers/{mgr_id}", json={"role": "Admin"}, headers=ops_headers)
    assert promote_by_admin.status_code == 403
    del_self_by_admin = client.delete(f"/api/managers/{ops_admin_id}", headers=ops_headers)
    assert del_self_by_admin.status_code == 400

    adm2_res = client.post("/api/managers/create", json={
        "name": "Ops Admin Two",
        "email": "ops_admin2@hotel.com",
        "propertyId": "all",
        "tempPassword": "OpsAdminPass2",
        "role": "Admin"
    }, headers=super_headers)
    assert adm2_res.status_code == 200
    ops_admin2_id = adm2_res.json()["manager"]["id"]
    del_other_admin = client.delete(f"/api/managers/{ops_admin2_id}", headers=ops_headers)
    assert del_other_admin.status_code == 403

    # Super Admin CAN promote Manager -> Admin (clears property link cleanly)
    promote_by_super = client.put(f"/api/managers/{mgr_id}", json={"role": "Admin"}, headers=super_headers)
    assert promote_by_super.status_code == 200, promote_by_super.text
    assert promote_by_super.json()["manager"]["role"] == "Admin"
    assert promote_by_super.json()["manager"]["propertyId"] is None

    # Create and edit/move Front Desk employee -> House Keeping on Hotel B
    emp_create = client.post(f"/api/properties/{firm_a}/employees", json={
        "name": "Ramesh",
        "role": "Front Desk"
    }, headers=ops_headers)
    assert emp_create.status_code == 200
    emp_id = emp_create.json()["id"]

    emp_update = client.put(f"/api/employees/{emp_id}", json={
        "name": "Ramesh Kumar",
        "role": "House Keeping",
        "firmId": firm_b
    }, headers=ops_headers)
    assert emp_update.status_code == 200
    assert emp_update.json()["role"] == "House Keeping"
    assert emp_update.json()["firmId"] == firm_b

    # Delete employee & delete manager account; properties remain intact
    emp_del = client.delete(f"/api/employees/{emp_id}", headers=ops_headers)
    assert emp_del.status_code == 200
    mgr_del = client.delete(f"/api/managers/{mgr_id}", headers=super_headers)
    assert mgr_del.status_code == 200
    props_after = client.get("/api/properties", headers=super_headers).json()
    assert any(p["firmId"] == firm_a for p in props_after)
    assert any(p["firmId"] == firm_b for p in props_after)


def test_sse_broadcast_sync_from_worker_thread():
    """broadcast_sync from a sync worker thread delivers SSE events onto the main asyncio loop."""
    import asyncio
    from concurrent.futures import ThreadPoolExecutor
    from backend.app.services.event_bus import event_bus, broadcast_sync

    async def run_scenario():
        q = await event_bus.subscribe("firm_sse_test")
        try:
            with ThreadPoolExecutor(max_workers=1) as pool:
                pool.submit(broadcast_sync, "firm_sse_test", "EXPENSE_UPDATED", {"id": "EXP-1"}).result(timeout=2)
            msg = await asyncio.wait_for(q.get(), timeout=2)
            assert "event: EXPENSE_UPDATED" in msg
            assert "EXP-1" in msg
        finally:
            await event_bus.unsubscribe("firm_sse_test", q)

    asyncio.run(run_scenario())


def _build_bordered_pdf(tables):
    """Build a minimal valid PDF containing bordered vector tables for pdfplumber tests."""
    cmds = ["0.5 w"]
    for table in tables:
        col_widths = table["col_widths"]
        rows = table["rows"]
        start_x = table["x"]
        top_y = table["y"]
        row_h = table.get("row_h", 22)
        total_w = sum(col_widths)
        total_h = row_h * len(rows)

        # Horizontal grid lines
        for r_idx in range(len(rows) + 1):
            yy = top_y - r_idx * row_h
            cmds.append(f"{start_x} {yy} m {start_x + total_w} {yy} l S")

        # Vertical grid lines
        xx = start_x
        cmds.append(f"{xx} {top_y} m {xx} {top_y - total_h} l S")
        for w in col_widths:
            xx += w
            cmds.append(f"{xx} {top_y} m {xx} {top_y - total_h} l S")

        # Cell text (supports multi-line headers separated by \n)
        for r_idx, row in enumerate(rows):
            cx = start_x
            cell_top = top_y - r_idx * row_h
            for c_idx, cell_val in enumerate(row):
                lines = str(cell_val).split("\n")
                for l_idx, line_txt in enumerate(lines):
                    esc = line_txt.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
                    ty = cell_top - 9 - l_idx * 9
                    tx = cx + 3
                    cmds.append(f"BT /F1 7 Tf {tx} {ty} Td ({esc}) Tj ET")
                cx += col_widths[c_idx]

    stream_bytes = "\n".join(cmds).encode("latin-1")
    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n",
        b"4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        f"5 0 obj << /Length {len(stream_bytes)} >> stream\n".encode("latin-1") + stream_bytes + b"\nendstream\nendobj\n",
    ]

    pdf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for obj in objs:
        offsets.append(len(pdf))
        pdf.extend(obj)
    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets:
        pdf.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    pdf.extend(f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1"))
    return bytes(pdf)


def test_pdf_parse_and_bulk_import_all_models(client):
    """PDF parser extracts exact OYO columns without shifts, and Reports bulk-import works for Bookings, Bills, Expenses with Ref IDs."""
    admin_login = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = admin_login.json()["token"]
    prop_res = client.post("/api/properties", json={"firmName": "PDF Import Hotel", "propertyCode": "PDF1"}, headers={"Authorization": f"Bearer {token}"})
    assert prop_res.status_code == 200
    firm_id = prop_res.json()["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    oyo_pdf_bytes = _build_bordered_pdf([
        {
            "x": 20, "y": 540, "row_h": 20,
            "col_widths": [150, 150, 150],
            "rows": [
                ["Bookings", "Sleepers", "Revenue"],
                ["2", "3", "2024.00"],
            ],
        },
        {
            "x": 15, "y": 470, "row_h": 24,
            "col_widths": [55, 70, 55, 55, 55, 60, 45, 50, 55, 50, 55, 60, 75],
            "rows": [
                [
                    "Booking ID", "Guest Name", "Booking Status", "Arrival", "Departure",
                    "Booking Source", "Room Nights", "Room Rate", "Room Revenue",
                    "Other Bills", "Total Amount", "Remaining\nAmount", "Cancellation/ No\nShow Value"
                ],
                ["GSZH2701", "Arun", "Checked In", "2026-12-17", "2026-12-18", "IOS App", "1", "932.00", "932.00", "113.00", "1045.00", "0.00", "0.00"],
                ["CQK24158", "Surendra Kumar", "Checked In", "2026-12-17", "2026-12-18", "Walk In", "1", "939.00", "939.00", "40.00", "979.00", "955.00", "0.00"],
                ["Total", "", "", "", "", "", "", "1871.00", "1871.00", "153.00", "2024.00", "955.00", "0.00"],
            ],
        },
    ])

    parse_res = client.post(
        "/api/import/parse-pdf",
        files={"file": ("oyo_report.pdf", oyo_pdf_bytes, "application/pdf")},
        headers=headers
    )
    assert parse_res.status_code == 200, parse_res.text
    parsed = parse_res.json()
    assert parsed["headers"] == [
        "Booking ID", "Guest Name", "Booking Status", "Arrival", "Departure",
        "Booking Source", "Room Nights", "Room Rate", "Room Revenue",
        "Other Bills", "Total Amount", "Remaining Amount", "Cancellation/ No Show Value"
    ]
    assert parsed["rowCount"] == 2
    assert parsed["rows"][0]["Booking ID"] == "GSZH2701"
    assert parsed["rows"][1]["Guest Name"] == "Surendra Kumar"
    assert parsed["rows"][1]["Remaining Amount"] == "955.00"

    # Import parsed OYO rows with totalAmount & remainingAmount preserving ASZ ID + manualId Ref ID
    bk_import = client.post("/api/bookings/bulk-import", json={
        "bookings": [
            {
                "manualId": "GSZH2701",
                "guestName": "Arun",
                "checkIn": "2026-12-17",
                "checkOut": "2026-12-18",
                "status": "Checked In",
                "totalAmount": 1045.0,
                "remainingAmount": 0.0,
                "bookingType": "IOS App"
            },
            {
                "manualId": "CQK24158",
                "guestName": "Surendra Kumar",
                "checkIn": "2026-12-17",
                "checkOut": "2026-12-18",
                "status": "Checked In",
                "totalAmount": 979.0,
                "remainingAmount": 955.0,
                "bookingType": "Walk In"
            }
        ]
    }, headers=headers)
    assert bk_import.status_code == 200, bk_import.text
    imported = bk_import.json()["importedBookings"]
    assert len(imported) == 2
    assert imported[0]["id"].startswith("ASZ-")
    assert imported[0]["manualId"] == "GSZH2701"
    assert imported[0]["paymentStatus"] == "Fully Paid"
    assert imported[1]["manualId"] == "CQK24158"
    assert imported[1]["amountPaid"] == 24.0
    assert imported[1]["totalAmount"] == 979.0
    assert imported[1]["paymentStatus"] == "Partially Paid"

    # Bills bulk import preserving billNumber Ref ID + bookingId Ref ID & skipping duplicates
    bill_import = client.post("/api/bills/bulk-import", json={
        "bills": [
            {
                "billNumber": "INV-GSZH2701",
                "bookingId": "GSZH2701",
                "guestName": "Arun",
                "roomNo": "101",
                "roomCharge": 932.0,
                "addOns": [{"id": "a1", "name": "Other Bills", "amount": 113.0}],
                "total": 1045.0,
                "date": "2026-12-17"
            },
            {
                "billNumber": "INV-GSZH2701",
                "bookingId": "GSZH2701",
                "guestName": "Arun",
                "roomNo": "101",
                "roomCharge": 932.0,
                "total": 1045.0,
                "date": "2026-12-17"
            }
        ]
    }, headers=headers)
    assert bill_import.status_code == 200, bill_import.text
    assert bill_import.json()["importedCount"] == 1
    assert bill_import.json()["skippedDuplicatesCount"] == 1
    assert bill_import.json()["importedBills"][0]["billNumber"] == "INV-GSZH2701"
    assert bill_import.json()["importedBills"][0]["bookingId"] == "GSZH2701"

    # Expenses bulk import preserving refId & skipping duplicates
    exp_import = client.post("/api/expenses/bulk-import", json={
        "expenses": [
            {"refId": "VCH-901", "date": "2026-12-17", "category": "Utilities", "description": "Water tanker", "amount": 600.0},
            {"refId": "VCH-901", "date": "2026-12-17", "category": "Utilities", "description": "Water tanker", "amount": 600.0}
        ]
    }, headers=headers)
    assert exp_import.status_code == 200, exp_import.text
    assert exp_import.json()["importedCount"] == 1
    assert exp_import.json()["skippedDuplicatesCount"] == 1
    assert exp_import.json()["importedExpenses"][0]["id"] == "VCH-901"


def test_commissions_noshow_room_swap_and_salary_advances(client):
    """Verify OYO commission math (324 online guest / 150 PG daily), No-Show buffer, In-House Change Room, and Salary Advances."""
    admin_login = client.post("/api/auth/manager/login", json={
        "identity": "superadmin_test@hotel.com",
        "password": "AdminPassword123"
    })
    token = admin_login.json()["token"]
    prop_res = client.post("/api/properties", json={"firmName": "Commission Ops Hotel", "propertyCode": "COM1"}, headers={"Authorization": f"Bearer {token}"})
    assert prop_res.status_code == 200
    firm_id = prop_res.json()["firmId"]
    headers = {"Authorization": f"Bearer {token}", "X-Property-ID": firm_id}

    # Mark 2 rooms as PG / Staff rooms
    for pg_rm in ["101", "102"]:
        r_upd = client.put(f"/api/rooms/{pg_rm}", json={"roomNumber": pg_rm, "roomType": "Standard", "isStaffRoom": True}, headers=headers)
        assert r_upd.status_code == 200

    # Default commission settings: 324 guest / 150 PG
    comm_get = client.get("/api/system/commission-settings", headers=headers)
    assert comm_get.status_code == 200
    assert comm_get.json()["guestCommission"] == 324.0
    assert comm_get.json()["pgCommission"] == 150.0

    # Create 1 Walk-in booking + 1 OYO online booking today, plus 1 overdue booking for No-Show
    today_str = datetime.now().strftime("%Y-%m-%d")
    yesterday_str = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
    tomorrow_str = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d")

    walkin_bk = client.post("/api/bookings", json={
        "guestName": "Walkin Guest",
        "room": "103",
        "checkIn": today_str,
        "checkOut": tomorrow_str,
        "amountPaid": 2000.0,
        "paidVia": "Cash",
        "bookingType": "Walk-in",
        "status": "In-House",
        "idCardType": "Aadhaar Card"
    }, headers=headers)
    assert walkin_bk.status_code == 200
    inhouse_id = walkin_bk.json()["id"]

    oyo_bk = client.post("/api/bookings", json={
        "guestName": "OYO Online Guest",
        "room": "104",
        "checkIn": today_str,
        "checkOut": tomorrow_str,
        "amountPaid": 1500.0,
        "paidVia": "Online Pre-paid",
        "bookingType": "OYO",
        "status": "Upcoming",
        "idCardType": "Aadhaar Card"
    }, headers=headers)
    assert oyo_bk.status_code == 200

    overdue_bk = client.post("/api/bookings", json={
        "guestName": "Late Guest",
        "room": "105",
        "checkIn": yesterday_str,
        "checkOut": tomorrow_str,
        "amountPaid": 1000.0,
        "paidVia": "Cash",
        "bookingType": "Walk-in",
        "status": "Upcoming",
        "idCardType": "Aadhaar Card"
    }, headers=headers)
    assert overdue_bk.status_code == 200
    overdue_id = overdue_bk.json()["id"]

    # Overdue arriving stay can be marked No-Show -> becomes Archived and frees room 105
    noshow_res = client.post(f"/api/bookings/{overdue_id}/no-show", headers=headers)
    assert noshow_res.status_code == 200, noshow_res.text
    assert noshow_res.json()["status"] == "Archived"
    assert noshow_res.json()["room"] is None

    # In-House Change Room with oldRoomIssue=True frees Room 103 as Out of Order and moves guest to 105
    swap_res = client.post(f"/api/bookings/{inhouse_id}/allot-room", json={
        "room": "105",
        "status": "In-House",
        "oldRoomIssue": True,
        "reason": "AC cooling issue"
    }, headers=headers)
    assert swap_res.status_code == 200, swap_res.text
    assert swap_res.json()["room"] == "105"

    sync_data = client.get("/api/sync", headers=headers).json()
    rm103 = next(r for r in sync_data["roomDetails"] if r["roomNumber"] == "103")
    rm105 = next(r for r in sync_data["roomDetails"] if r["roomNumber"] == "105")
    assert rm103["cleanlinessStatus"] == "Out of Order"
    assert rm105["isOccupied"] is True

    # Summary checks: today online count = 1 (324) + 2 PG rooms (300) = 624 todayCommission
    summaries = client.get("/api/admin/properties-summary", headers={"Authorization": f"Bearer {token}"}).json()
    com_prop = next(p for p in summaries if p["firmId"] == firm_id)
    assert com_prop["pgRoomsCount"] == 2
    assert com_prop["todayIncome"] == 3500.0
    assert com_prop["todayCommission"] == 624.0
    assert com_prop["todayNetAfterCommission"] == 2876.0

    # Salary Advance for Front Desk Rahul created WITH monthlySalary in Add Employees: 1000 -> Advance 500 -> Remaining 500
    emp_res = client.post(f"/api/properties/{firm_id}/employees", json={
        "name": "Rahul",
        "role": "Front Desk",
        "monthlySalary": 1000.0
    }, headers=headers)
    assert emp_res.status_code == 200
    assert emp_res.json()["monthlySalary"] == 1000.0
    rahul_id = emp_res.json()["id"]

    # Manager created with level-based monthlySalary exposes allotted salary immediately
    mgr_sal_res = client.post("/api/managers/create", json={
        "name": "Kiran Manager",
        "email": "kiran_sal_mgr@hotel.com",
        "propertyId": firm_id,
        "tempPassword": "MgrPassword123",
        "role": "Manager",
        "monthlySalary": 20000.0
    }, headers={"Authorization": f"Bearer {token}"})
    assert mgr_sal_res.status_code == 200, mgr_sal_res.text
    assert mgr_sal_res.json()["manager"]["monthlySalary"] == 20000.0

    sal_before = client.get("/api/staff/salary-advances", headers=headers).json()
    kiran_row = next(s for s in sal_before["staff"] if s["staffId"] == mgr_sal_res.json()["manager"]["id"])
    assert kiran_row["monthlySalary"] == 20000.0

    adv_res = client.post("/api/staff/salary-advances", json={
        "staffId": rahul_id,
        "staffName": "Rahul",
        "staffRole": "Front Desk",
        "amount": 500.0,
        "date": today_str,
        "notes": "Advance before salary date"
    }, headers=headers)
    assert adv_res.status_code == 200, adv_res.text
    assert adv_res.json()["expense"]["category"] == "Salary Advance"
    assert adv_res.json()["expense"]["amount"] == 500.0

    sal_list = client.get("/api/staff/salary-advances", headers=headers).json()
    rahul_row = next(s for s in sal_list["staff"] if s["staffId"] == rahul_id)
    assert rahul_row["monthlySalary"] == 1000.0
    assert rahul_row["advanceTaken"] == 500.0
    assert rahul_row["remainingSalary"] == 500.0

    # Super Admin cannot receive salary advance
    super_adv = client.post("/api/staff/salary-advances", json={
        "staffId": "sup1",
        "staffName": "Arun Raj",
        "staffRole": "Super Admin",
        "amount": 500.0,
        "date": today_str
    }, headers=headers)
    assert super_adv.status_code == 400

    # Update commission rates dynamically in Settings API
    upd_comm = client.post("/api/system/commission-settings", json={"guestCommission": 400.0, "pgCommission": 200.0}, headers=headers)
    assert upd_comm.status_code == 200
    assert upd_comm.json()["guestCommission"] == 400.0
    assert upd_comm.json()["pgCommission"] == 200.0

    # Imported unallotted In-House stay can still be edited (phone/notes) and later allotted a room
    imp_unallotted = client.post("/api/bookings/bulk-import", json={
        "bookings": [{
            "manualId": "OYO-UNALLOT-1",
            "guestName": "Unallotted InHouse",
            "phone": "",
            "room": "",
            "checkIn": today_str,
            "checkOut": today_str,
            "totalAmount": 1045.0,
            "amountPaid": 1045.0,
            "paidVia": "Online Pre-paid",
            "status": "Checked In",
            "bookingType": "OYO"
        }]
    }, headers=headers)
    assert imp_unallotted.status_code == 200
    unallotted_id = imp_unallotted.json()["importedBookings"][0]["id"]

    # Editing phone/notes without changing dates or room succeeds cleanly
    edit_unallotted = client.put(f"/api/bookings/{unallotted_id}", json={
        "phone": "9876543211",
        "notes": "Updated on click-to-edit"
    }, headers=headers)
    assert edit_unallotted.status_code == 200, edit_unallotted.text
    assert edit_unallotted.json()["phone"] == "9876543211"

    # Allotting a room to unallotted In-House stay works and marks room occupied
    allot_unallotted = client.post(f"/api/bookings/{unallotted_id}/allot-room", json={
        "room": "104",
        "status": "In-House"
    }, headers=headers)
    assert allot_unallotted.status_code == 200, allot_unallotted.text
    assert allot_unallotted.json()["room"] == "104"

    # Clearing an allotted room on an In-House stay via PUT is still blocked (400)
    clear_room = client.put(f"/api/bookings/{unallotted_id}", json={"room": ""}, headers=headers)
    assert clear_room.status_code == 400

    # Smart OYO Sync Upsert: re-importing Morning unallotted booking with Afternoon Daily Report
    # fills/overwrites room number (even with "Room 103" format), updates status/payment without duplicates
    sync_up_res = client.post("/api/bookings/bulk-import", json={
        "bookings": [
            {
                "manualId": "OYO-SYNC-100",
                "guestName": "Morning Arrival",
                "phone": "0.00",
                "room": "",
                "checkIn": today_str,
                "checkOut": (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d"),
                "totalAmount": 1200.0,
                "amountPaid": 0.0,
                "paidVia": "Pay at Hotel",
                "status": "Confirmed",
                "bookingType": "OYO"
            }
        ]
    }, headers=headers)
    assert sync_up_res.status_code == 200, sync_up_res.text
    created_sync_bk = sync_up_res.json()["importedBookings"][0]
    assert not created_sync_bk["room"]
    assert created_sync_bk["phone"] == ""  # placeholder 0.00 cleaned
    assert created_sync_bk["status"] == "Upcoming"

    # Manually assign Guest Room 103 in ASZEN before Daily Report arrives
    client.post(f"/api/bookings/{created_sync_bk['id']}/allot-room", json={"room": "103", "status": "In-House"}, headers=headers)

    # Afternoon OYO Daily Report says guest actually got "Room 104" (with prefix), paid Cash, Checked In
    daily_report_res = client.post("/api/bookings/bulk-import", json={
        "bookings": [
            {
                "manualId": "OYO-SYNC-100",
                "guestName": "Morning Arrival",
                "phone": "9988776655",
                "room": "Room 104",
                "checkIn": today_str,
                "checkOut": (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d"),
                "totalAmount": 1200.0,
                "amountPaid": 1200.0,
                "paidVia": "Cash",
                "status": "Checked In",
                "bookingType": "OYO"
            }
        ]
    }, headers=headers)
    assert daily_report_res.status_code == 200, daily_report_res.text
    dr_data = daily_report_res.json()
    assert dr_data["importedCount"] == 0
    assert dr_data["updatedCount"] == 1
    assert len(dr_data["updatedBookings"]) == 1
    synced_bk = dr_data["updatedBookings"][0]
    assert synced_bk["id"] == created_sync_bk["id"]
    assert synced_bk["room"] == "104"  # overwritten by OYO Daily Report (Option 1)
    assert synced_bk["phone"] == "9988776655"
    assert synced_bk["paymentStatus"] == "Fully Paid"
    assert synced_bk["status"] == "In-House"







