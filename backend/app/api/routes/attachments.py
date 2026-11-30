from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Response, UploadFile

from app.api.deps import CurrentUserDep, DbDep
from app.core.uploads import IMAGE_CONTENT_TYPES, content_disposition, normalise_content_type
from sqlalchemy import select

from app.models import Account, Attachment, Transaction, User
from app.schemas.attachments import AttachmentResponse
from app.services import storage
from app.services.account_access import visible_accounts

router = APIRouter(tags=["attachments"])

MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024  # 10 MB

#: Allowlist explícita (sin SVG ni ``image/*`` genérico). Word se mantiene
#: porque el SPA lo ofrece en el selector de comprobantes.
ALLOWED_CONTENT_TYPES = IMAGE_CONTENT_TYPES | {
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def _household_id(user: User) -> str:
    if user.household_id is None:
        raise HTTPException(status_code=400, detail="El usuario no pertenece a un hogar")
    return user.household_id


def _get_attachment(db, household_id: str, user_id: str, attachment_id: str) -> Attachment:
    attachment = db.scalar(select(Attachment).join(Transaction).join(Account).where(
        Attachment.id == attachment_id,
        Attachment.household_id == household_id,
        Transaction.deleted_at.is_(None),
        visible_accounts(user_id),
    ))
    if attachment is None:
        raise HTTPException(status_code=404, detail="Adjunto no encontrado")
    return attachment


@router.post("/transactions/{transaction_id}/attachments", status_code=201)
def upload_attachment(
    transaction_id: str,
    db: DbDep,
    user: CurrentUserDep,
    file: Annotated[UploadFile, File(...)],
) -> AttachmentResponse:
    household_id = _household_id(user)
    tx = db.scalar(select(Transaction).join(Account).where(
        Transaction.id == transaction_id,
        Transaction.household_id == household_id,
        Transaction.deleted_at.is_(None),
        visible_accounts(user.id),
    ))
    if tx is None:
        raise HTTPException(status_code=404, detail="Transacción no encontrada")

    content_type = normalise_content_type(file.content_type)
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(status_code=415, detail="Tipo de archivo no permitido")

    # Lee como máximo MAX+1 bytes: basta para saber si se pasa del límite sin
    # cargar en memoria un archivo arbitrariamente grande.
    content = file.file.read(MAX_ATTACHMENT_BYTES + 1)
    if len(content) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status_code=413, detail="El archivo excede el límite de 10 MB")

    attachment = Attachment(
        transaction_id=tx.id,
        household_id=household_id,
        filename=file.filename or "archivo",
        content_type=content_type,
        size_bytes=len(content),
        storage_path="",
    )
    db.add(attachment)
    db.flush()  # genera attachment.id

    suffix = Path(attachment.filename).suffix
    object_key = f"{household_id}/{attachment.id}{suffix}"
    try:
        storage.put_attachment(object_key, content, content_type)
    except storage.StorageError:
        db.rollback()  # no queda registro huérfano
        raise HTTPException(status_code=502, detail="Error al guardar el comprobante") from None

    attachment.storage_path = object_key
    db.commit()
    db.refresh(attachment)
    return AttachmentResponse.model_validate(attachment)


@router.get("/attachments/{attachment_id}")
def download_attachment(
    attachment_id: str, db: DbDep, user: CurrentUserDep
) -> Response:
    household_id = _household_id(user)
    attachment = _get_attachment(db, household_id, user.id, attachment_id)
    try:
        content = storage.get_attachment(attachment.storage_path)
    except storage.StorageError:
        raise HTTPException(status_code=404, detail="Adjunto no encontrado") from None
    return Response(
        content=content,
        media_type=attachment.content_type,
        headers={
            "Content-Disposition": content_disposition("inline", attachment.filename),
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete("/attachments/{attachment_id}", status_code=204)
def delete_attachment(attachment_id: str, db: DbDep, user: CurrentUserDep) -> None:
    household_id = _household_id(user)
    attachment = _get_attachment(db, household_id, user.id, attachment_id)
    try:
        storage.delete_attachment(attachment.storage_path)
    except storage.StorageError:
        # El registro se conserva: borrar solo la fila dejaría el objeto
        # huérfano en MinIO. El usuario puede reintentar.
        raise HTTPException(status_code=502, detail="No se pudo borrar el comprobante") from None
    db.delete(attachment)
    db.commit()
