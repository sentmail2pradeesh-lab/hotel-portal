import os
import re
import uuid
from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import ManagerAccount, PropertyAccount, InvitationModel
from backend.schemas import InvitationCreateRequest, AcceptInvitationRequest, PropertyResponse
from backend.app.core.security import hash_password, create_access_token, get_manager_me
from backend.app.core.formatters import get_initials
from backend.app.core.rate_limit import auth_rate_limiter

router = APIRouter(prefix="/invitations", tags=["Invitations"])

_TRUSTED_ORIGIN_RE = re.compile(
    r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$|^https://([a-z0-9-]+\.)*aszenventures\.com$|^https://[a-z0-9-]+\.(vercel\.app|onrender\.com)$"
)

def _resolve_safe_frontend_origin(request: Request) -> str:
    env_url = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
    if env_url:
        return env_url
    raw_origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if raw_origin and _TRUSTED_ORIGIN_RE.match(raw_origin):
        return raw_origin
    return "https://aszenventures.com"

def send_invitation_email(recipient_email: str, property_name: str, invite_url: str, admin_sender_email: str):
    sender_email = admin_sender_email.strip()
    smtp_pass = os.environ.get("SMTP_PASSWORD", "").strip()
    smtp_host = os.environ.get("SMTP_HOST", "smtp.gmail.com").strip()
    smtp_port_raw = os.environ.get("SMTP_PORT", "587").strip()
    smtp_port = int(smtp_port_raw) if smtp_port_raw.isdigit() else 587

    subject = f"Invitation to manage {property_name}"
    body = (
        f"Hello,\n\n"
        f"You have been invited by the Super Admin ({sender_email}) to register as the Property Manager for '{property_name}'.\n\n"
        f"Please click the secure activation link below to complete your setup and set your password:\n"
        f"{invite_url}\n\n"
        f"Best regards,\n"
        f"Hotel Operations Team"
    )

    if sender_email and smtp_pass:
        try:
            import smtplib
            from email.mime.text import MIMEText
            msg = MIMEText(body)
            msg['Subject'] = subject
            msg['From'] = sender_email
            msg['To'] = recipient_email
            with smtplib.SMTP(smtp_host, smtp_port, timeout=10) as server:
                server.starttls()
                server.login(sender_email, smtp_pass)
                server.sendmail(sender_email, [recipient_email], msg.as_string())
            print(f"[SMTP DISPATCH SUCCESS] Email sent from {sender_email} to {recipient_email}")
            return True, f"Email sent from {sender_email} via SMTP."
        except Exception as e:
            print(f"[SMTP DISPATCH ERROR] Could not deliver live SMTP from {sender_email} ({e}). Activation Link: {invite_url}")
            return False, f"SMTP error: {e}"
    else:
        return False, "SMTP_PASSWORD not configured on server."

@router.post("/send")
def send_invitation(
    req: InvitationCreateRequest,
    request: Request,
    db: Session = Depends(get_db),
    mgr_token_payload: dict = Depends(get_manager_me)
):
    if mgr_token_payload.get("role") not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin can send manager invitations.")

    admin_email = mgr_token_payload.get("email", "").strip()
    if not admin_email:
        super_admin = db.query(ManagerAccount).filter(ManagerAccount.role.in_(["Overall Admin", "Super Admin"])).first()
        admin_email = super_admin.email if super_admin else ""

    prop = db.query(PropertyAccount).filter(PropertyAccount.firm_id == req.propertyId).first()
    if not prop:
        raise HTTPException(status_code=404, detail="Property not found.")

    token = f"inv_{uuid.uuid4().hex}"
    invite = InvitationModel(
        id=token,
        property_id=prop.firm_id,
        property_name=prop.firm_name,
        email=req.email.strip().lower(),
        sender_email=admin_email,
        status="pending"
    )
    db.add(invite)
    db.commit()
    db.refresh(invite)

    origin = _resolve_safe_frontend_origin(request)
    invite_url = f"{origin}/#register?token={token}"
    email_sent, email_msg = send_invitation_email(req.email.strip(), prop.firm_name, invite_url, admin_email)

    return {
        "id": invite.id,
        "propertyId": invite.property_id,
        "propertyName": invite.property_name,
        "email": invite.email,
        "senderEmail": invite.sender_email,
        "status": invite.status,
        "inviteUrl": invite_url,
        "emailSent": email_sent,
        "emailMessage": email_msg,
        "createdAt": invite.created_at.isoformat() if invite.created_at else ""
    }

@router.get("/{token}")
def get_invitation_details(token: str, db: Session = Depends(get_db)):
    invite = db.query(InvitationModel).filter(InvitationModel.id == token).first()
    if not invite:
        raise HTTPException(status_code=404, detail="Invitation link is invalid or expired.")
    if invite.status == "accepted":
        raise HTTPException(status_code=400, detail="This invitation has already been accepted.")

    return {
        "id": invite.id,
        "propertyId": invite.property_id,
        "propertyName": invite.property_name,
        "email": invite.email,
        "senderEmail": invite.sender_email,
        "status": invite.status,
        "createdAt": invite.created_at.isoformat() if invite.created_at else ""
    }

@router.post("/accept")
def accept_invitation(req: AcceptInvitationRequest, request: Request, db: Session = Depends(get_db)):
    auth_rate_limiter.check(request, "invite_accept")
    invite = db.query(InvitationModel).filter(InvitationModel.id == req.token).first()
    if not invite:
        auth_rate_limiter.record_failure(request, "invite_accept")
        raise HTTPException(status_code=404, detail="Invitation link is invalid or expired.")
    if invite.status == "accepted":
        raise HTTPException(status_code=400, detail="This invitation has already been accepted.")

    clean_name = req.name.strip()
    clean_pass = req.password.strip()
    if not clean_name or not clean_pass:
        raise HTTPException(status_code=400, detail="Please enter your name and password.")
    if len(clean_pass) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters long.")

    existing_mgr = db.query(ManagerAccount).filter(ManagerAccount.email.ilike(invite.email)).first()
    if existing_mgr:
        if existing_mgr.role in ["Overall Admin", "Super Admin", "Admin"]:
            raise HTTPException(status_code=400, detail="Cannot overwrite an existing administrator account via invitation.")
        existing_mgr.name = clean_name
        existing_mgr.password_hash = hash_password(clean_pass)
        existing_mgr.temp_password_hash = None
        existing_mgr.temp_password_plain = None
        mgr_user = existing_mgr
    else:
        mgr_id = f"mgr_{int(datetime.utcnow().timestamp())}_{uuid.uuid4().hex[:4]}"
        mgr_user = ManagerAccount(
            id=mgr_id,
            name=clean_name,
            email=invite.email,
            password_hash=hash_password(clean_pass),
            role="Property Manager"
        )
        db.add(mgr_user)

    prop = db.query(PropertyAccount).filter(PropertyAccount.firm_id == invite.property_id).first()
    if prop:
        prop.manager_id = mgr_user.id
        prop.name = mgr_user.name
        prop.email = invite.email
        prop.password_hash = mgr_user.password_hash

    invite.status = "accepted"
    try:
        db.commit()
    except Exception:
        db.rollback()
        if prop:
            prop.manager_id = mgr_user.id
            prop.name = mgr_user.name
            prop.password_hash = mgr_user.password_hash
        invite.status = "accepted"
        db.commit()

    token = create_access_token({
        "sub": mgr_user.id,
        "manager_id": mgr_user.id,
        "role": mgr_user.role or "Property Manager",
        "email": mgr_user.email
    })

    prop_resp = PropertyResponse(
        firmId=prop.firm_id,
        propertyCode=prop.property_code,
        firmName=prop.firm_name,
        name=prop.name,
        managerId=prop.manager_id,
        ownerName=prop.owner_name,
        ownerPhone=prop.owner_phone,
        tnebNumber=prop.tneb_number,
        email=prop.email,
        firmLogo=prop.firm_logo,
        eSignature=prop.e_signature,
        address=prop.address,
        phone=prop.phone,
        sessionTimeoutMinutes=prop.session_timeout_minutes or 15,
        role=prop.role or "Property Manager",
        initials=get_initials(prop.firm_name)
    ) if prop else None

    return {
        "token": token,
        "manager": {
            "id": mgr_user.id,
            "name": mgr_user.name,
            "email": mgr_user.email,
            "role": mgr_user.role,
            "properties": [prop_resp] if prop_resp else [],
            "activeProperty": prop_resp
        }
    }

@router.get("")
def list_invitations(
    request: Request,
    db: Session = Depends(get_db),
    mgr_token_payload: dict = Depends(get_manager_me)
):
    if mgr_token_payload.get("role") not in ["Overall Admin", "Super Admin"]:
        raise HTTPException(status_code=403, detail="Only Super Admin can view invitations.")

    origin = _resolve_safe_frontend_origin(request)
    invites = db.query(InvitationModel).order_by(InvitationModel.created_at.desc()).all()
    res = []
    for inv in invites:
        res.append({
            "id": inv.id,
            "propertyId": inv.property_id,
            "propertyName": inv.property_name,
            "email": inv.email,
            "senderEmail": inv.sender_email,
            "status": inv.status,
            "inviteUrl": f"{origin}/#register?token={inv.id}",
            "createdAt": inv.created_at.isoformat() if inv.created_at else ""
        })
    return res

