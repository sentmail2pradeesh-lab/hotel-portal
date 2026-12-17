import os
import sys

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

try:
    import pymysql
    pymysql.install_as_MySQLdb()
except Exception:
    pass

from sqlalchemy import create_engine
try:
    from sqlalchemy.orm import declarative_base
except ImportError:
    from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker

default_db_file = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "hotel_booking.db"))
if not os.path.exists(default_db_file):
    default_db_file = os.path.abspath(os.path.join(os.path.dirname(__file__), "hotel_booking.db"))

# Check for explicit DATABASE_URL or individual Hostinger environment variables
env_db_url = os.getenv("DATABASE_URL")
if not env_db_url and os.getenv("HOSTINGER_DB_HOST"):
    h_user = os.getenv("HOSTINGER_DB_USER", "")
    h_pass = os.getenv("HOSTINGER_DB_PASSWORD", "")
    h_host = os.getenv("HOSTINGER_DB_HOST", "")
    h_port = os.getenv("HOSTINGER_DB_PORT", "3306")
    h_name = os.getenv("HOSTINGER_DB_NAME", "")
    env_db_url = f"mysql+pymysql://{h_user}:{h_pass}@{h_host}:{h_port}/{h_name}?charset=utf8mb4"

if not env_db_url or env_db_url == "sqlite:///./hotel_booking.db":
    SQLALCHEMY_DATABASE_URL = f"sqlite:///{default_db_file.replace(os.sep, '/')}"
else:
    SQLALCHEMY_DATABASE_URL = env_db_url

# Auto-correct Hostinger domain if .hstgr.io and .main-hosting.eu were mistakenly merged
if ".hstgr.io.main-hosting.eu" in SQLALCHEMY_DATABASE_URL:
    SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace(".hstgr.io.main-hosting.eu", ".hstgr.io")

# Normalize PostgreSQL driver URLs
if SQLALCHEMY_DATABASE_URL.startswith("postgres://"):
    SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace("postgres://", "postgresql+psycopg2://", 1)
elif SQLALCHEMY_DATABASE_URL.startswith("postgresql://") and not SQLALCHEMY_DATABASE_URL.startswith("postgresql+"):
    SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace("postgresql://", "postgresql+psycopg2://", 1)

# Normalize Hostinger MySQL / MariaDB driver URLs
elif SQLALCHEMY_DATABASE_URL.startswith("mysql://"):
    SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace("mysql://", "mysql+pymysql://", 1)
    if "charset=" not in SQLALCHEMY_DATABASE_URL:
        separator = "&" if "?" in SQLALCHEMY_DATABASE_URL else "?"
        SQLALCHEMY_DATABASE_URL = f"{SQLALCHEMY_DATABASE_URL}{separator}charset=utf8mb4"
elif SQLALCHEMY_DATABASE_URL.startswith("mariadb://"):
    SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace("mariadb://", "mysql+pymysql://", 1)
    if "charset=" not in SQLALCHEMY_DATABASE_URL:
        separator = "&" if "?" in SQLALCHEMY_DATABASE_URL else "?"
        SQLALCHEMY_DATABASE_URL = f"{SQLALCHEMY_DATABASE_URL}{separator}charset=utf8mb4"

# Connection arguments and pooling configurations
is_sqlite = SQLALCHEMY_DATABASE_URL.startswith("sqlite")

if is_sqlite:
    connect_args = {"check_same_thread": False}
    engine = create_engine(SQLALCHEMY_DATABASE_URL, connect_args=connect_args)
else:
    # Managed Hostinger MySQL / PostgreSQL configuration:
    # - Keep a modest LIFO pool so active traffic reuses 1-2 hot connections instead of
    #   rotating through every slot and triggering Hostinger's max_connections_per_hour quota.
    # - pool_pre_ping checks liveness on checkout; pool_recycle=1800 avoids excessive 5-min re-auths.
    pool_size = int(os.getenv("DB_POOL_SIZE", "4"))
    max_overflow = int(os.getenv("DB_MAX_OVERFLOW", "6"))
    pool_recycle = int(os.getenv("DB_POOL_RECYCLE", "1800"))
    connect_args = {"connect_timeout": 10} if SQLALCHEMY_DATABASE_URL.startswith("mysql") else {}
    engine = create_engine(
        SQLALCHEMY_DATABASE_URL,
        pool_pre_ping=True,
        pool_recycle=pool_recycle,
        pool_size=pool_size,
        max_overflow=max_overflow,
        pool_use_lifo=True,
        connect_args=connect_args,
    )
    # Verify the remote connection at startup. Falling back to a local SQLite file
    # silently serves stale data and loses writes, so it is only allowed when
    # explicitly opted in with ALLOW_SQLITE_FALLBACK=1 (offline development).
    try:
        with engine.connect() as test_conn:
            pass
        masked_host = engine.url.host or "unknown"
        print(f"[DATABASE] Successfully connected to remote database on '{masked_host}'.", flush=True)
    except Exception as remote_err:
        masked_url = engine.url.render_as_string(hide_password=True)
        if os.getenv("ALLOW_SQLITE_FALLBACK", "").strip().lower() not in ("1", "true", "yes"):
            raise RuntimeError(
                f"Cannot connect to the configured database ({masked_url}): {remote_err}. "
                "Refusing to start. Fix the database connection, or set ALLOW_SQLITE_FALLBACK=1 "
                "to run against the local SQLite file for offline development only."
            ) from remote_err
        print(f"[DATABASE WARNING] Failed to connect to remote database ({masked_url}): {remote_err}", flush=True)
        print("[DATABASE WARNING] ALLOW_SQLITE_FALLBACK is set: running against local SQLite. Data here is NOT the production database.", flush=True)
        SQLALCHEMY_DATABASE_URL = f"sqlite:///{default_db_file.replace(os.sep, '/')}"
        is_sqlite = True
        connect_args = {"check_same_thread": False}
        engine = create_engine(SQLALCHEMY_DATABASE_URL, connect_args=connect_args)

from sqlalchemy import event
if is_sqlite:
    @event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA busy_timeout=10000")
        cursor.close()

def _verify_schema_revision(db_engine):
    """Refuse to start if the database schema is behind the code.

    create_all() only creates missing tables, it never adds columns to existing
    ones, so a database that missed a migration fails later with 500 errors.
    Compare the database's alembic revision with the newest one in the code.
    """
    from alembic.config import Config
    from alembic.script import ScriptDirectory
    from alembic.runtime.migration import MigrationContext

    cfg = Config()
    cfg.set_main_option("script_location", os.path.join(BASE_DIR, "alembic"))
    head = ScriptDirectory.from_config(cfg).get_current_head()
    with db_engine.connect() as conn:
        current = MigrationContext.configure(conn).get_current_revision()
    if current != head:
        raise RuntimeError(
            f"Database schema revision is '{current}' but the code expects '{head}'. "
            "Run `alembic upgrade head` from the backend folder, then restart the server."
        )
    print(f"[DATABASE] Schema revision is up to date ({head}).", flush=True)

# The schema check applies to the remote database only. The local SQLite file is
# used for offline development (ALLOW_SQLITE_FALLBACK) and may not be migrated.
if not is_sqlite and os.getenv("SKIP_SCHEMA_REVISION_CHECK", "").strip() != "1":
    _verify_schema_revision(engine)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
