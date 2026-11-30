"""Instance administration: updating the running stack from the app.

The instance administrator is the owner of the oldest household on the
server (the person who installed it). Everyone else gets `admin: false` with a
200, so the settings page can hide the section without logging a 403.
"""

from typing import Any

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.api.deps import CurrentUserDep, DbDep
from app.models import Household, User
from app.services import updater

router = APIRouter(prefix="/system", tags=["system"])


def instance_admin_id(db) -> str | None:
    """Owner of the oldest household; for legacy rows without an owner, its
    oldest member."""
    first = db.scalar(select(Household).order_by(Household.created_at, Household.id).limit(1))
    if first is None:
        return None
    if first.owner_id:
        return first.owner_id
    return db.scalar(
        select(User.id).where(User.household_id == first.id).order_by(User.created_at, User.id).limit(1)
    )


def _require_admin(db, user: User) -> None:
    if instance_admin_id(db) != user.id:
        raise HTTPException(status_code=403, detail="Solo el administrador del servidor puede actualizarlo")


def _payload(status: dict[str, Any] | None, *, reachable: bool) -> dict[str, Any]:
    return {"admin": True, "enabled": updater.enabled(), "reachable": reachable, "status": status}


@router.get("/update")
def get_update_status(db: DbDep, user: CurrentUserDep) -> dict[str, Any]:
    if instance_admin_id(db) != user.id:
        return {"admin": False, "enabled": False, "reachable": False, "status": None}
    if not updater.enabled():
        return _payload(None, reachable=False)
    try:
        return _payload(updater.status(), reachable=True)
    except updater.UpdaterUnavailable:
        return _payload(None, reachable=False)


@router.post("/update/check")
def check_for_updates(db: DbDep, user: CurrentUserDep) -> dict[str, Any]:
    _require_admin(db, user)
    try:
        return _payload(updater.check(), reachable=True)
    except updater.UpdaterUnavailable as exc:
        raise HTTPException(status_code=503, detail="El actualizador no está disponible") from exc


@router.post("/update")
def start_update(db: DbDep, user: CurrentUserDep) -> dict[str, Any]:
    _require_admin(db, user)
    try:
        return _payload(updater.start_update(), reachable=True)
    except updater.UpdaterBusy as exc:
        raise HTTPException(status_code=409, detail="Ya hay una actualización en curso") from exc
    except updater.UpdaterUnavailable as exc:
        raise HTTPException(status_code=503, detail="El actualizador no está disponible") from exc
