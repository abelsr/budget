"""Utilidades compartidas para subidas de archivos (adjuntos, avatar, tickets)."""

from urllib.parse import quote

#: Imágenes aceptadas. ``image/*`` a secas dejaba pasar SVG (XML con scripts:
#: XSS al servirse inline desde nuestro origen), así que se usa allowlist.
IMAGE_CONTENT_TYPES = frozenset({
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "image/gif",
})


def normalise_content_type(content_type: str | None) -> str:
    """``"Image/PNG; charset=x"`` → ``"image/png"``."""
    return (content_type or "").split(";", 1)[0].strip().lower()


def content_disposition(disposition: str, filename: str) -> str:
    """Cabecera ``Content-Disposition`` segura para cualquier nombre.

    Las cabeceras HTTP se codifican en latin-1: un nombre como ``recibo-😀.pdf``
    o ``收据.pdf`` reventaba con 500. Se manda un ``filename`` ASCII de respaldo
    (sin comillas ni barras) más ``filename*`` en UTF-8 (RFC 5987/6266).
    """
    fallback = "".join(
        char if 32 <= ord(char) < 127 and char not in '"\\' else "_"
        for char in filename
    ) or "archivo"
    encoded = quote(filename, safe="")
    return f"{disposition}; filename=\"{fallback}\"; filename*=UTF-8''{encoded}"
