import os
import sys
import logging

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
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

_DEFAULT_DEV_SECRET = "hotel_frontdesk_secret_key_change_in_production"
SECRET_KEY = os.getenv("SECRET_KEY") or os.getenv("JWT_SECRET") or _DEFAULT_DEV_SECRET
if SECRET_KEY == _DEFAULT_DEV_SECRET:
    if os.getenv("ENV", "development").lower() == "production":
        raise RuntimeError("SECRET_KEY environment variable must be set to a strong random secret in production.")
    logging.getLogger(__name__).warning("Using default development SECRET_KEY. Set SECRET_KEY in .env before deploying.")

ALGORITHM = "HS256"
DATABASE_URL = os.getenv("DATABASE_URL")
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "")
DROPBOX_APP_KEY = os.getenv("DROPBOX_APP_KEY")
DROPBOX_APP_SECRET = os.getenv("DROPBOX_APP_SECRET")
DROPBOX_REFRESH_TOKEN = os.getenv("DROPBOX_REFRESH_TOKEN")

DEFAULT_ROOMS = [
    '101', '102', '103', '104', '105',
    '201', '202', '203', '204', '205',
    '301', '302', '303', '304', '305',
    '401', '402', '403', '404', '405'
]

DEFAULT_ADMIN_FEATURES = {
    "bookings": True,
    "expenses": True,
    "bills": True,
    "guest_ids": True,
    "reports": True,
    "edit_rooms": True,
    "shift_register": True
}

DEFAULT_MANAGER_FEATURES = {
    "bookings": True,
    "guest_ids": True,
    "expenses": False,
    "bills": False,
    "reports": False,
    "edit_rooms": False,
    "shift_register": False
}

