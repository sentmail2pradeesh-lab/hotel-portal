import uuid
from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import EmployeeModel
from backend.schemas import EmployeeCreate, EmployeeUpdate, EmployeeResponse
from backend.app.core.security import require_property_staff_access

router = APIRouter(tags=["Employees"])

@router.get("/properties/{firm_id}/employees", response_model=List[EmployeeResponse])
def get_property_employees(
    firm_id: str,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    require_property_staff_access(authorization, db, firm_id)
    employees = db.query(EmployeeModel).filter(EmployeeModel.firm_id == firm_id).order_by(EmployeeModel.created_at.desc()).all()
    return [
        EmployeeResponse(
            id=e.id,
            firmId=e.firm_id,
            name=e.name,
            role=e.role,
            phone=e.phone,
            email=e.email,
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

    return EmployeeResponse(
        id=new_emp.id,
        firmId=new_emp.firm_id,
        name=new_emp.name,
        role=new_emp.role,
        phone=new_emp.phone,
        email=new_emp.email,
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

    return EmployeeResponse(
        id=emp.id,
        firmId=emp.firm_id,
        name=emp.name,
        role=emp.role,
        phone=emp.phone,
        email=emp.email,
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
        require_property_staff_access(authorization, db, emp.firm_id)
        db.delete(emp)
        db.commit()
    return {"success": True}

