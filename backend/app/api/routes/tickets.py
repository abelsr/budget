from typing import Annotated

from fastapi import APIRouter, File, HTTPException, UploadFile
from sqlalchemy import select

from app.api.deps import CurrentUserDep, DbDep
from app.config import settings
from app.core.rate_limit import limiter
from app.core.uploads import IMAGE_CONTENT_TYPES, normalise_content_type
from app.models import Category
from app.schemas.tickets import TicketScanResponse
from app.services.vision import (
    TicketScanError,
    TicketScanUnavailable,
    analyze_ticket,
)

router = APIRouter(prefix="/tickets", tags=["tickets"])

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB


@router.post("/scan", response_model=TicketScanResponse)
async def scan_ticket(
    db: DbDep,
    current_user: CurrentUserDep,
    file: Annotated[UploadFile, File(...)],
) -> TicketScanResponse:
    if current_user.household_id is None:
        raise HTTPException(status_code=400, detail="El usuario no tiene hogar")

    limiter.check(
        f"ticket-scan:{current_user.household_id}",
        settings.ticket_scan_limit,
        settings.ticket_scan_window_seconds,
    )

    content_type = normalise_content_type(file.content_type)
    if content_type not in IMAGE_CONTENT_TYPES:
        raise HTTPException(
            status_code=415, detail="El archivo debe ser una imagen"
        )

    # MAX+1 bytes bastan para detectar el exceso sin leer todo el cuerpo.
    image_bytes = await file.read(MAX_IMAGE_BYTES + 1)
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=413, detail="La imagen excede el límite de 10 MB"
        )

    categories = db.scalars(
        select(Category).where(
            Category.household_id == current_user.household_id,
            Category.type == "expense",
            Category.active.is_(True),
        )
    ).all()
    if not categories:
        raise HTTPException(
            status_code=400,
            detail="No hay categorías de gasto activas en el hogar",
        )
    category_dicts = [{"id": c.id, "name": c.name} for c in categories]

    try:
        result = await analyze_ticket(image_bytes, content_type, category_dicts)
    except TicketScanUnavailable:
        raise HTTPException(
            status_code=501,
            detail="Escáner no configurado: falta OPENROUTER_API_KEY",
        ) from None
    except TicketScanError:
        raise HTTPException(
            status_code=502, detail="Error al analizar el ticket"
        ) from None

    return TicketScanResponse(**result)
