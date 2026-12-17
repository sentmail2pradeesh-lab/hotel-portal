import uuid
from datetime import datetime
from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import PropertyAccount, ExpenseModel
from backend.schemas import (
    ExpenseCreate, ExpenseUpdate, ExpenseResponse,
    ExpenseBulkImportRequest, ExpenseBulkImportResponse
)
from backend.app.core.security import get_current_property
from backend.app.services.event_bus import broadcast_sync

router = APIRouter(prefix="/expenses", tags=["Expenses"])

@router.get("", response_model=List[ExpenseResponse])
def get_expenses(
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    expenses = (
        db.query(ExpenseModel)
        .filter(ExpenseModel.firm_id == current_user.firm_id)
        .order_by(ExpenseModel.date.desc(), ExpenseModel.created_at.desc())
        .all()
    )
    res = []
    for e in expenses:
        res.append(ExpenseResponse(
            id=e.id,
            date=e.date,
            category=e.category,
            description=e.description or "",
            amount=e.amount,
            createdAt=e.created_at
        ))
    return res

@router.post("", response_model=ExpenseResponse)
def create_expense(
    req: ExpenseCreate,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    if (req.amount or 0.0) < 0:
        raise HTTPException(status_code=400, detail="Expense amount cannot be negative.")
    exp_id = req.id if req.id else f"EXP-{int(uuid.uuid4().int % 90000 + 1000)}"
    while db.query(ExpenseModel).filter(ExpenseModel.id == exp_id).first():
        exp_id = f"EXP-{int(uuid.uuid4().int % 90000 + 1000)}"
    now_iso = datetime.utcnow().isoformat() + "Z"

    new_e = ExpenseModel(
        id=exp_id,
        firm_id=current_user.firm_id,
        date=req.date,
        category=req.category,
        description=req.description,
        amount=req.amount,
        created_at=now_iso
    )
    db.add(new_e)
    db.commit()
    db.refresh(new_e)
    broadcast_sync(current_user.firm_id, "EXPENSE_UPDATED", {"id": new_e.id})

    return ExpenseResponse(
        id=new_e.id,
        date=new_e.date,
        category=new_e.category,
        description=new_e.description or "",
        amount=new_e.amount,
        createdAt=new_e.created_at
    )

@router.post("/bulk-import", response_model=ExpenseBulkImportResponse)
def bulk_import_expenses(
    req: ExpenseBulkImportRequest,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    if not req.expenses:
        return ExpenseBulkImportResponse(
            success=True,
            importedCount=0,
            skippedDuplicatesCount=0,
            importedExpenses=[]
        )

    existing_own = db.query(ExpenseModel).filter(ExpenseModel.firm_id == current_user.firm_id).all()
    existing_own_ids = set(e.id.strip().lower() for e in existing_own if e.id)
    existing_own_refs = set()
    for e in existing_own:
        if e.description and "[Ref:" in e.description:
            for part in e.description.split("[Ref:"):
                if "]" in part:
                    existing_own_refs.add(part.split("]", 1)[0].strip().lower())

    all_exp_ids = set(row[0] for row in db.query(ExpenseModel.id).all() if row[0])
    all_exp_ids_lower = set(eid.lower() for eid in all_exp_ids)
    today_str = datetime.now().strftime("%Y-%m-%d")
    now_iso = datetime.utcnow().isoformat() + "Z"
    imported_list = []
    skipped_count = 0

    for item in req.expenses:
        clean_ref = (item.refId or "").strip()[:120]
        if clean_ref and (clean_ref.lower() in existing_own_ids or clean_ref.lower() in existing_own_refs):
            skipped_count += 1
            continue

        desc = (item.description or "").strip()
        if clean_ref and clean_ref.lower() not in all_exp_ids_lower:
            exp_id = clean_ref
        else:
            exp_id = f"EXP-{int(uuid.uuid4().int % 90000 + 1000)}"
            while exp_id.lower() in all_exp_ids_lower:
                exp_id = f"EXP-{int(uuid.uuid4().int % 90000 + 1000)}"
            if clean_ref and f"[Ref: {clean_ref}]" not in desc:
                desc = f"{desc} [Ref: {clean_ref}]".strip()

        all_exp_ids.add(exp_id)
        all_exp_ids_lower.add(exp_id.lower())
        if clean_ref:
            existing_own_ids.add(clean_ref.lower())

        amt = max(0.0, float(item.amount or 0.0))
        new_e = ExpenseModel(
            id=exp_id,
            firm_id=current_user.firm_id,
            date=(item.date or today_str).strip()[:50],
            category=(item.category or "Miscellaneous").strip()[:100] or "Miscellaneous",
            description=desc,
            amount=amt,
            created_at=now_iso
        )
        db.add(new_e)
        imported_list.append(ExpenseResponse(
            id=new_e.id,
            date=new_e.date,
            category=new_e.category,
            description=new_e.description or "",
            amount=new_e.amount,
            createdAt=new_e.created_at
        ))

    db.commit()
    broadcast_sync(current_user.firm_id, "EXPENSE_UPDATED", {"imported": len(imported_list)})
    return ExpenseBulkImportResponse(
        success=True,
        importedCount=len(imported_list),
        skippedDuplicatesCount=skipped_count,
        importedExpenses=imported_list
    )

@router.put("/{expense_id}", response_model=ExpenseResponse)
def update_expense(
    expense_id: str,
    req: ExpenseUpdate,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    e = db.query(ExpenseModel).filter(
        ExpenseModel.id == expense_id,
        ExpenseModel.firm_id == current_user.firm_id
    ).first()
    if not e:
        raise HTTPException(status_code=404, detail="Expense not found.")

    if req.date is not None:
        e.date = req.date
    if req.category is not None:
        e.category = req.category
    if req.description is not None:
        e.description = req.description
    if req.amount is not None:
        if req.amount < 0:
            raise HTTPException(status_code=400, detail="Expense amount cannot be negative.")
        e.amount = req.amount

    db.commit()
    db.refresh(e)
    broadcast_sync(current_user.firm_id, "EXPENSE_UPDATED", {"id": e.id})
    return ExpenseResponse(
        id=e.id,
        date=e.date,
        category=e.category,
        description=e.description or "",
        amount=e.amount,
        createdAt=e.created_at
    )

@router.delete("/{expense_id}")
def delete_expense(
    expense_id: str,
    current_user: PropertyAccount = Depends(get_current_property),
    db: Session = Depends(get_db)
):
    e = db.query(ExpenseModel).filter(
        ExpenseModel.id == expense_id,
        ExpenseModel.firm_id == current_user.firm_id
    ).first()
    if e:
        db.delete(e)
        db.commit()
        broadcast_sync(current_user.firm_id, "EXPENSE_UPDATED", {"id": expense_id, "deleted": True})
    return {"success": True}

