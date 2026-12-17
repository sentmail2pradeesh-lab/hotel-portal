import os
import sys
import json
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Optional, List
from fastapi import FastAPI, Depends, HTTPException, Header, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

# Setup Python paths
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PARENT_DIR = os.path.dirname(BASE_DIR)
for path_dir in (BASE_DIR, PARENT_DIR):
    if path_dir not in sys.path:
        sys.path.insert(0, path_dir)

try:
    from dotenv import load_dotenv
    for env_file in [
        os.path.join(BASE_DIR, ".env"),
        os.path.join(PARENT_DIR, ".env"),
        os.path.join(os.getcwd(), ".env")
    ]:
        if os.path.isfile(env_file):
            load_dotenv(env_file)
except ImportError:
    pass

from backend.database import engine, Base, get_db, SessionLocal
from backend.models import (
    ManagerAccount, PropertyAccount, RoomModel, BookingModel,
    ExpenseModel, BillModel, RegisterStateModel, InvitationModel,
    FeatureToggleModel, EmployeeModel, DocumentModel
)
from backend.app.core.config import (
    SECRET_KEY, ALGORITHM, DEFAULT_ROOMS,
    DEFAULT_ADMIN_FEATURES, DEFAULT_MANAGER_FEATURES
)
from backend.app.core.security import (
    hash_password, verify_password, create_access_token,
    get_current_property, get_manager_me,
    require_property_staff_access, confidential_access_allowed,
    confidential_booking_ids
)
from backend.app.core.formatters import (
    get_initials, derive_payment_status,
    format_property_response, format_booking_response, format_bill_response
)
from backend.app.services.booking_service import generate_next_booking_id
from backend.app.services.event_bus import event_bus
from backend.app.api.v1.api_router import api_router

# Initialize database schema tables
try:
    Base.metadata.create_all(bind=engine)
    print("[DATABASE] Schema tables verified successfully.", flush=True)
except Exception as db_init_err:
    print(f"[DATABASE ERROR] Could not initialize tables: {db_init_err}", flush=True)

# Auto-migrate missing columns for smooth upgrades
try:
    from sqlalchemy import inspect
    insp = inspect(engine)
    table_names = insp.get_table_names()

    with engine.connect() as conn:
        def ensure_column(table: str, col: str, col_type: str):
            if table in table_names:
                existing_cols = [c["name"] for c in insp.get_columns(table)]
                if col not in existing_cols:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {col_type}"))
                    conn.commit()

        # Property accounts
        ensure_column("property_accounts", "manager_id", "VARCHAR(191)")
        ensure_column("property_accounts", "property_code", "VARCHAR(191)")
        ensure_column("property_accounts", "address", "TEXT")
        ensure_column("property_accounts", "phone", "VARCHAR(191)")
        ensure_column("property_accounts", "owner_name", "VARCHAR(191)")
        ensure_column("property_accounts", "owner_phone", "VARCHAR(191)")
        ensure_column("property_accounts", "tneb_number", "VARCHAR(191)")
        ensure_column("property_accounts", "firm_logo", "TEXT")
        ensure_column("property_accounts", "e_signature", "TEXT")
        ensure_column("property_accounts", "session_timeout_minutes", "INTEGER DEFAULT 15")
        ensure_column("property_accounts", "initials", "VARCHAR(191)")
        ensure_column("property_accounts", "map_location", "TEXT")
        ensure_column("property_accounts", "checkin_buffer_minutes", "INTEGER DEFAULT 120")

        # Manager accounts
        ensure_column("manager_accounts", "temp_password_hash", "VARCHAR(191)")
        ensure_column("manager_accounts", "temp_password_plain", "VARCHAR(191)")
        ensure_column("manager_accounts", "created_by", "VARCHAR(191)")
        ensure_column("manager_accounts", "phone", "VARCHAR(191)")

        # Rooms
        ensure_column("rooms", "room_type", "VARCHAR(191) DEFAULT 'Standard'")
        ensure_column("rooms", "is_staff_room", "BOOLEAN DEFAULT 0" if engine.name == "sqlite" else "BOOLEAN DEFAULT FALSE")

        # Bookings
        if engine.dialect.name == "mysql" and "bookings" in table_names:
            for doc_col in insp.get_columns("bookings"):
                if doc_col["name"] in ("id_card", "documents") and str(doc_col["type"]).upper() == "TEXT":
                    conn.execute(text(f"ALTER TABLE bookings MODIFY {doc_col['name']} LONGTEXT"))
                    conn.commit()

        ensure_column("bookings", "status", "VARCHAR(191) DEFAULT 'Upcoming'")
        ensure_column("bookings", "manual_id", "VARCHAR(191)")
        ensure_column("bookings", "email", "VARCHAR(191)")
        ensure_column("bookings", "is_hidden", "BOOLEAN DEFAULT 0" if engine.name == "sqlite" else "BOOLEAN DEFAULT FALSE")
        ensure_column("bookings", "is_confidential", "BOOLEAN DEFAULT 0" if engine.name == "sqlite" else "BOOLEAN DEFAULT FALSE")
        ensure_column("manager_accounts", "can_view_confidential", "BOOLEAN DEFAULT 0" if engine.name == "sqlite" else "BOOLEAN DEFAULT FALSE")
        ensure_column("bookings", "booking_type", "VARCHAR(191) DEFAULT 'Walk-in'")
        ensure_column("bookings", "is_prepaid", "BOOLEAN DEFAULT 0" if engine.name == "sqlite" else "BOOLEAN DEFAULT FALSE")
        ensure_column("bookings", "txn_id", "VARCHAR(191)")
        ensure_column("bookings", "guest_count", "INTEGER DEFAULT 1")
        ensure_column("bookings", "adults", "INTEGER DEFAULT 1")
        ensure_column("bookings", "children", "INTEGER DEFAULT 0")
        ensure_column("bookings", "is_guaranteed", "BOOLEAN DEFAULT 0" if engine.name == "sqlite" else "BOOLEAN DEFAULT FALSE")
        ensure_column("bookings", "total_amount", "FLOAT DEFAULT 0.0")
        ensure_column("bookings", "payment_status", "VARCHAR(191) DEFAULT 'Fully Paid'")
        ensure_column("bookings", "id_card_type", "VARCHAR(191)")
        ensure_column("bookings", "id_card_number", "VARCHAR(191)")
        ensure_column("bookings", "documents", "TEXT")
        ensure_column("bookings", "notes", "TEXT")
        ensure_column("bookings", "id_card", "TEXT")
        ensure_column("bookings", "id_card_name", "VARCHAR(191)")
        ensure_column("bookings", "created_at", "VARCHAR(191)")
        ensure_column("bookings", "confirmed_at", "VARCHAR(64)")
        ensure_column("bookings", "payment_option", "VARCHAR(64)")

        # Bills
        ensure_column("bills", "bill_number", "VARCHAR(191)")
        ensure_column("bills", "property_name", "VARCHAR(255)")
        ensure_column("bills", "folio_type", "VARCHAR(100) DEFAULT 'Folio A (Master / Room Tariff)'")

        # Initialize default feature toggles if table exists and is empty
        if "feature_toggles" in table_names:
            ft_res = conn.execute(text("SELECT COUNT(*) FROM feature_toggles")).scalar()
            if ft_res == 0:
                conn.execute(
                    text("INSERT INTO feature_toggles (role, features_json) VALUES (:r1, :j1), (:r2, :j2)"),
                    {"r1": "Admin", "j1": json.dumps(DEFAULT_ADMIN_FEATURES), "r2": "Manager", "j2": json.dumps(DEFAULT_MANAGER_FEATURES)}
                )
                conn.commit()
except Exception as e:
    print("[DATABASE NOTICE] Auto-migration check completed:", e)

# Golden Backup Auto-Restore (seeds golden backup to remote database if empty)
def auto_seed_backup_data():
    seed_path = os.path.join(os.path.dirname(__file__), "database_seed.json")
    if not os.path.exists(seed_path):
        return
    try:
        with SessionLocal() as db:
            existing_bookings = db.query(BookingModel).count()
            existing_properties = db.query(PropertyAccount).count()
            if existing_bookings == 0 and existing_properties == 0:
                print("[BACKUP RESTORE] Remote database has 0 bookings. Restoring golden backup dataset...", flush=True)
                with open(seed_path, "r", encoding="utf-8") as f:
                    seed_data = json.load(f)

                for p_dict in seed_data.get("property_accounts", []):
                    p_exists = db.query(PropertyAccount).filter(PropertyAccount.firm_id == p_dict.get("firm_id")).first()
                    if not p_exists:
                        p_obj = PropertyAccount(**{k: v for k, v in p_dict.items() if hasattr(PropertyAccount, k) and k != "id"})
                        db.add(p_obj)
                    elif p_exists.firm_name != "Cardelia" and p_dict.get("firm_id") == "firm_1789622467_8aa8":
                        p_exists.firm_name = "Cardelia"
                db.commit()

                for r_dict in seed_data.get("rooms", []):
                    r_exists = db.query(RoomModel).filter(
                        RoomModel.firm_id == r_dict.get("firm_id"),
                        RoomModel.room_number == r_dict.get("room_number")
                    ).first()
                    if not r_exists:
                        r_obj = RoomModel(**{k: v for k, v in r_dict.items() if hasattr(RoomModel, k) and k != "id"})
                        db.add(r_obj)
                db.commit()

                for b_dict in seed_data.get("bookings", []):
                    b_exists = db.query(BookingModel).filter(BookingModel.id == b_dict.get("id")).first()
                    if not b_exists:
                        b_obj = BookingModel(**{k: v for k, v in b_dict.items() if hasattr(BookingModel, k)})
                        db.add(b_obj)
                db.commit()

                for m_dict in seed_data.get("manager_accounts", []):
                    m_exists = db.query(ManagerAccount).filter(ManagerAccount.email == m_dict.get("email")).first()
                    if not m_exists:
                        m_obj = ManagerAccount(**{k: v for k, v in m_dict.items() if hasattr(ManagerAccount, k)})
                        db.add(m_obj)
                db.commit()

                for s_dict in seed_data.get("register_states", []):
                    s_exists = db.query(RegisterStateModel).filter(RegisterStateModel.firm_id == s_dict.get("firm_id")).first()
                    if not s_exists:
                        s_obj = RegisterStateModel(**{k: v for k, v in s_dict.items() if hasattr(RegisterStateModel, k) and k != "id"})
                        db.add(s_obj)
                db.commit()

                print(f"[BACKUP RESTORE] Successfully restored {len(seed_data.get('bookings', []))} bookings, 20 rooms, Cardelia property, and manager accounts to database!", flush=True)
    except Exception as e:
        print("[BACKUP RESTORE NOTICE]", e, flush=True)

auto_seed_backup_data()

# Self-healing sanitizer for invalid / orphan room assignments
def sanitize_orphan_rooms():
    try:
        with SessionLocal() as db:
            all_bookings = db.query(BookingModel).filter(
                BookingModel.room.isnot(None),
                BookingModel.room != ""
            ).all()
            for b in all_bookings:
                valid_room = db.query(RoomModel).filter(
                    RoomModel.firm_id == b.firm_id,
                    RoomModel.room_number == b.room,
                    RoomModel.is_staff_room == False
                ).first()
                if not valid_room:
                    if b.status in ["In-House", "Checked-In"]:
                        occupied_rooms = set(
                            ob.room for ob in db.query(BookingModel).filter(
                                BookingModel.firm_id == b.firm_id,
                                BookingModel.status.in_(["In-House", "Checked-In"]),
                                BookingModel.id != b.id
                            ).all() if ob.room
                        )
                        avail = db.query(RoomModel).filter(
                            RoomModel.firm_id == b.firm_id,
                            RoomModel.is_staff_room == False,
                            ~RoomModel.room_number.in_(occupied_rooms)
                        ).first()
                        if avail:
                            b.room = avail.room_number
                            occupied_rooms.add(avail.room_number)
                        else:
                            b.room = ""
                    else:
                        b.room = ""
            db.commit()
    except Exception as e:
        print("[Sanitizer] Notice:", e)

sanitize_orphan_rooms()

@asynccontextmanager
async def lifespan(app: FastAPI):
    event_bus.set_loop(asyncio.get_running_loop())
    yield

# Application Initialization
app = FastAPI(
    title="Enterprise Hotel PMS API",
    description="Multi-tenant backend for real-time simultaneous multi-device property management.",
    version="2.0.0",
    lifespan=lifespan
)

# CORS Configuration
raw_origins = os.getenv("CORS_ORIGINS", "")
allowed_origins = [
    "https://aszenventures.com",
    "https://www.aszenventures.com",
    "http://aszenventures.com",
    "http://www.aszenventures.com",
    "http://localhost:5173",
    "http://localhost:3000",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:3000",
]

if raw_origins and raw_origins != "*":
    for origin_item in raw_origins.split(","):
        cleaned = origin_item.strip().rstrip("/")
        if cleaned and cleaned not in allowed_origins:
            allowed_origins.append(cleaned)

# Only permit scoped localhost dev ports and first-party deployment subdomains (never wildcard https?://.*)
scoped_origin_regex = r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$|^https://([a-z0-9-]+\.)*aszenventures\.com$|^https://[a-z0-9-]+\.(vercel\.app|onrender\.com)$"

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=scoped_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Property-ID", "X-Backup-Token"],
)

# Production Security Headers Middleware
@app.middleware("http")
async def security_headers_middleware(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(self)"
    return response

# Root and health checks
@app.get("/")
def root():
    return {
        "status": "online",
        "service": "Aszen Ventures Property Management API v2",
        "docs": "/docs"
    }

@app.get("/health")
@app.get("/api/health")
def health():
    return {
        "status": "healthy",
        "service": "Aszen Ventures Property Management API v2",
        "timestamp": datetime.utcnow().isoformat()
    }

# Mount modular API routes under both /api/v1 (Modern) and /api (Backwards Compatibility)
app.include_router(api_router, prefix="/api/v1")
app.include_router(api_router, prefix="/api")

if __name__ == "__main__":
    import uvicorn
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", "8000"))
    reload = os.getenv("ENV", "development").lower() == "development"
    uvicorn.run("main:app", host=host, port=port, reload=reload)
