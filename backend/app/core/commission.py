import json
from typing import Dict, Any
from sqlalchemy.orm import Session
from backend.models import FeatureToggleModel

DEFAULT_GUEST_COMMISSION = 324.0
DEFAULT_PG_COMMISSION = 150.0


def commission_key(firm_id: str) -> str:
    return f"comm_{firm_id}"[:64]


def salary_key(firm_id: str) -> str:
    return f"sal_{firm_id}"[:64]


def get_commission_settings(db: Session, firm_id: str) -> Dict[str, float]:
    row = db.query(FeatureToggleModel).filter(FeatureToggleModel.role == commission_key(firm_id)).first()
    if row and row.features_json:
        try:
            data = json.loads(row.features_json)
            return {
                "guestCommission": max(0.0, float(data.get("guestCommission", DEFAULT_GUEST_COMMISSION))),
                "pgCommission": max(0.0, float(data.get("pgCommission", DEFAULT_PG_COMMISSION))),
            }
        except Exception:
            pass
    return {"guestCommission": DEFAULT_GUEST_COMMISSION, "pgCommission": DEFAULT_PG_COMMISSION}


def save_commission_settings(db: Session, firm_id: str, guest_comm: float, pg_comm: float) -> Dict[str, float]:
    payload = {
        "guestCommission": max(0.0, round(float(guest_comm), 2)),
        "pgCommission": max(0.0, round(float(pg_comm), 2)),
    }
    key = commission_key(firm_id)
    row = db.query(FeatureToggleModel).filter(FeatureToggleModel.role == key).first()
    if not row:
        row = FeatureToggleModel(role=key, features_json=json.dumps(payload))
        db.add(row)
    else:
        row.features_json = json.dumps(payload)
    db.commit()
    return payload


def get_staff_salaries(db: Session, firm_id: str) -> Dict[str, Any]:
    row = db.query(FeatureToggleModel).filter(FeatureToggleModel.role == salary_key(firm_id)).first()
    if row and row.features_json:
        try:
            data = json.loads(row.features_json)
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {}


def save_staff_salaries(db: Session, firm_id: str, salaries: Dict[str, Any]) -> Dict[str, Any]:
    key = salary_key(firm_id)
    row = db.query(FeatureToggleModel).filter(FeatureToggleModel.role == key).first()
    if not row:
        row = FeatureToggleModel(role=key, features_json=json.dumps(salaries))
        db.add(row)
    else:
        row.features_json = json.dumps(salaries)
    db.commit()
    return salaries


def is_walk_in_booking(booking_type: str | None) -> bool:
    bt = (booking_type or "").strip().lower()
    return bt in ("walk-in", "walk in", "walkin") or "walk-in" in bt or "walk in" in bt
