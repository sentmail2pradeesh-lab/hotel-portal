import uuid
from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import EmployeeModel, PropertyAccount
from backend.schemas import EmployeeCreate, EmployeeUpdate, EmployeeResponse
from backend.app.core.security import require_property_staff_access
from backend.app.core.commission import get_staff_salaries, save_staff_salaries
from backend.app.services.event_bus import broadcast_sync

router = APIRouter(tags=["Employees"])

@router.get("/properties/{firm_id}/employees", response_model=List[EmployeeResponse])
def get_property_employees(
    firm_id: str,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    require_property_staff_access(authorization, db, firm_id)
    employees = db.query(EmployeeModel).filter(EmployeeModel.firm_id == firm_id).order_by(EmployeeModel.created_at.desc()).all()
    salaries_map = get_staff_salaries(db, firm_id)
    return [
        EmployeeResponse(
            id=e.id,
            firmId=e.firm_id,
            name=e.name,
            role=e.role,
            phone=e.phone,
            email=e.email,
            monthlySalary=float((salaries_map.get(e.id) or {}).get("monthlySalary") or 0.0),
            createdAt=e.created_at.isoformat() if e.created_at else None
        )
        for e in employees
    ]

@router.post("/properties/{firm_id}/employees", response_model=EmployeeResponse)
def create_property_employee(
    firm_id: str,
    req: EmployeeCreate,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    require_property_staff_access(authorization, db, firm_id)
    clean_name = req.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Employee full name is required.")

    clean_role = req.role.strip() if req.role and req.role.strip() else "Front Desk"
    emp_id = f"emp_{int(datetime.utcnow().timestamp())}_{uuid.uuid4().hex[:4]}"
    new_emp = EmployeeModel(
        id=emp_id,
        firm_id=firm_id,
        name=clean_name,
        role=clean_role,
        phone=req.phone.strip() if req.phone and req.phone.strip() else None,
        email=req.email.strip().lower() if req.email and req.email.strip() else None
    )
    db.add(new_emp)
    db.commit()
    db.refresh(new_emp)

    saved_salary = 0.0
    if req.monthlySalary is not None and req.monthlySalary >= 0:
        saved_salary = float(req.monthlySalary)
        salaries_map = get_staff_salaries(db, firm_id)
        salaries_map[new_emp.id] = {
            "staffId": new_emp.id,
            "name": new_emp.name,
            "role": new_emp.role,
            "monthlySalary": saved_salary,
        }
        save_staff_salaries(db, firm_id, salaries_map)

    broadcast_sync(firm_id, "EMPLOYEE_UPDATED", {"id": new_emp.id})

    return EmployeeResponse(
        id=new_emp.id,
        firmId=new_emp.firm_id,
        name=new_emp.name,
        role=new_emp.role,
        phone=new_emp.phone,
        email=new_emp.email,
        monthlySalary=saved_salary,
        createdAt=new_emp.created_at.isoformat() if new_emp.created_at else None
    )

@router.put("/employees/{employee_id}", response_model=EmployeeResponse)
def update_property_employee(
    employee_id: str,
    req: EmployeeUpdate,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    emp = db.query(EmployeeModel).filter(EmployeeModel.id == employee_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found.")
    require_property_staff_access(authorization, db, emp.firm_id)

    old_firm_id = emp.firm_id
    if req.firmId is not None and req.firmId.strip() and req.firmId.strip() != emp.firm_id:
        new_firm_id = req.firmId.strip()
        require_property_staff_access(authorization, db, new_firm_id)
        target_prop = db.query(PropertyAccount).filter(PropertyAccount.firm_id == new_firm_id).first()
        if not target_prop:
            raise HTTPException(status_code=404, detail="Target property not found.")
        emp.firm_id = new_firm_id
    if req.name is not None and req.name.strip():
        emp.name = req.name.strip()
    if req.role is not None and req.role.strip():
        emp.role = req.role.strip()
    if req.phone is not None:
        emp.phone = req.phone.strip() or None
    if req.email is not None:
        emp.email = req.email.strip().lower() or None

    db.commit()
    db.refresh(emp)

    salaries_map = get_staff_salaries(db, emp.firm_id)
    if req.monthlySalary is not None and req.monthlySalary >= 0:
        salaries_map[emp.id] = {
            "staffId": emp.id,
            "name": emp.name,
            "role": emp.role,
            "monthlySalary": float(req.monthlySalary),
        }
        save_staff_salaries(db, emp.firm_id, salaries_map)
    elif emp.id in salaries_map and isinstance(salaries_map[emp.id], dict):
        salaries_map[emp.id]["name"] = emp.name
        salaries_map[emp.id]["role"] = emp.role
        save_staff_salaries(db, emp.firm_id, salaries_map)

    current_salary = float((salaries_map.get(emp.id) or {}).get("monthlySalary") or 0.0)
    broadcast_sync(old_firm_id, "EMPLOYEE_UPDATED", {"id": emp.id})
    if emp.firm_id != old_firm_id:
        broadcast_sync(emp.firm_id, "EMPLOYEE_UPDATED", {"id": emp.id})

    return EmployeeResponse(
        id=emp.id,
        firmId=emp.firm_id,
        name=emp.name,
        role=emp.role,
        phone=emp.phone,
        email=emp.email,
        monthlySalary=current_salary,
        createdAt=emp.created_at.isoformat() if emp.created_at else None
    )

@router.delete("/employees/{employee_id}")
def delete_property_employee(
    employee_id: str,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    emp = db.query(EmployeeModel).filter(EmployeeModel.id == employee_id).first()
    if emp:
        firm_id = emp.firm_id
        require_property_staff_access(authorization, db, firm_id)
        db.delete(emp)
        db.commit()
        broadcast_sync(firm_id, "EMPLOYEE_UPDATED", {"id": employee_id, "deleted": True})
    return {"success": True}

