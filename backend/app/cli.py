"""CLI de administración.

Uso (dentro del contenedor)::

    docker compose exec backend python -m app.cli reset-password ana@example.com
    echo 'nueva-contraseña' | docker compose exec -T backend \\
        python -m app.cli reset-password ana@example.com --stdin

v1 no tiene flujo de recuperación por correo: quien administra la instancia
restablece la contraseña desde aquí. Solo cambia el hash de la contraseña y
revoca las sesiones (refresh tokens) del usuario; nada más del perfil.
"""

import argparse
import secrets
import sys
from typing import TextIO

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import hash_password, revoke_user_refresh_tokens
from app.models import User

MIN_PASSWORD_LENGTH = 8


class CliError(Exception):
    """Error de uso: se imprime en stderr y se sale con código 1."""


def generate_password() -> str:
    """Contraseña aleatoria de ~128 bits, legible para copiar a mano."""
    return secrets.token_urlsafe(16)


def reset_password(db: Session, email: str, password: str | None = None) -> tuple[str, int]:
    """Fija una contraseña nueva (aleatoria si no se pasa) y revoca sesiones.

    Devuelve ``(contraseña, sesiones_revocadas)``. El correo se compara sin
    distinguir mayúsculas; si hay más de una fila que solo difiere en
    mayúsculas, exige el correo exacto para no tocar la cuenta equivocada.
    """
    email = email.strip()
    users = db.scalars(select(User).where(func.lower(User.email) == email.lower())).all()
    exact = [user for user in users if user.email == email]
    if len(users) > 1 and len(exact) != 1:
        raise CliError(
            "Hay varias cuentas que solo difieren en mayúsculas: "
            + ", ".join(sorted(user.email for user in users))
            + ". Indica el correo exacto."
        )
    user = exact[0] if len(users) > 1 else (users[0] if users else None)
    if user is None:
        raise CliError(f"No existe ningún usuario con el correo {email}")
    if password is None:
        password = generate_password()
    elif len(password) < MIN_PASSWORD_LENGTH:
        raise CliError(f"La contraseña debe tener al menos {MIN_PASSWORD_LENGTH} caracteres")
    user.hashed_password = hash_password(password)
    revoked = revoke_user_refresh_tokens(db, user.id)
    db.commit()
    return password, revoked


def main(
    argv: list[str] | None = None,
    *,
    session_factory=None,
    stdin: TextIO | None = None,
    stdout: TextIO | None = None,
    stderr: TextIO | None = None,
) -> int:
    stdin = stdin or sys.stdin
    stdout = stdout or sys.stdout
    stderr = stderr or sys.stderr
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Administración de la app")
    commands = parser.add_subparsers(dest="command", required=True)
    reset = commands.add_parser(
        "reset-password",
        help="Restablece la contraseña de un usuario y cierra todas sus sesiones",
    )
    reset.add_argument("email")
    reset.add_argument(
        "--stdin",
        action="store_true",
        help="Lee la contraseña nueva de stdin (primera línea) en vez de generarla",
    )
    args = parser.parse_args(argv)

    if session_factory is None:
        from app.database import SessionLocal

        session_factory = SessionLocal

    password = None
    if args.stdin:
        password = stdin.readline().rstrip("\r\n")
    try:
        with session_factory() as db:
            new_password, revoked = reset_password(db, args.email, password)
    except CliError as exc:
        print(f"Error: {exc}", file=stderr)
        return 1
    print(f"Contraseña restablecida para {args.email}. Sesiones revocadas: {revoked}.", file=stdout)
    if not args.stdin:
        # Se muestra una sola vez: no se guarda en ningún otro sitio.
        print(f"Contraseña nueva: {new_password}", file=stdout)
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
