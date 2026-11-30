"""Validadores compartidos entre schemas."""

from typing import Any

from pydantic import field_validator


def _reject_null(value: Any) -> Any:
    if value is None:
        raise ValueError("Este campo no puede ser nulo")
    return value


def reject_null(*fields: str):
    """Validador para PATCH: en los modelos ``Update`` los campos son
    opcionales (``None`` = no enviado), pero un ``null`` explícito en una
    columna NOT NULL llegaba al ``setattr`` y reventaba con IntegrityError
    (500). Con esto responde 422. Los campos de verdad anulables (nota, banco,
    fechas de ciclo...) no se listan y siguen aceptando ``null`` para borrar.
    """
    return field_validator(*fields, mode="before")(_reject_null)
