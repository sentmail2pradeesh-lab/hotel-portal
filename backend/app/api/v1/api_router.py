from fastapi import APIRouter

from backend.app.api.v1.routers import (
    auth, properties, rooms, bookings,
    billing, expenses, employees, invitations,
    reports, system, documents, audit, events
)

api_router = APIRouter()

api_router.include_router(auth.router)
api_router.include_router(properties.router)
api_router.include_router(rooms.router)
api_router.include_router(bookings.router)
api_router.include_router(billing.router)
api_router.include_router(expenses.router)
api_router.include_router(employees.router)
api_router.include_router(invitations.router)
api_router.include_router(reports.router)
api_router.include_router(system.router)
api_router.include_router(documents.router)
api_router.include_router(audit.router)
api_router.include_router(events.router)

