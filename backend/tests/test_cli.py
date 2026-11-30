"""CLI ``python -m app.cli reset-password`` (sin flujo de correo en v1)."""

import io
import subprocess
import sys

from sqlalchemy.orm import sessionmaker

from app.cli import main
from app.core.security import create_access_token, verify_password
from app.models import RefreshToken
from tests.helpers import create_user


def _factory(session):
    return sessionmaker(bind=session.get_bind(), autoflush=False, expire_on_commit=False)


def _run(session, *argv, stdin=""):
    out, err = io.StringIO(), io.StringIO()
    code = main(list(argv), session_factory=_factory(session), stdin=io.StringIO(stdin), stdout=out, stderr=err)
    return code, out.getvalue(), err.getvalue()


def test_reset_password_generates_prints_and_revokes(session):
    user = create_user(session, "ana@example.com", "Ana")
    _, jti = create_access_token(session, user.id)
    session.commit()
    code, out, _ = _run(session, "reset-password", "ANA@example.com")
    assert code == 0
    password = out.strip().splitlines()[-1].removeprefix("Contraseña nueva: ")
    assert len(password) >= 16
    session.expire_all()
    session.refresh(user)
    assert verify_password(password, user.hashed_password)
    assert not verify_password("password123", user.hashed_password)
    assert user.name == "Ana" and user.email == "ana@example.com"
    assert session.get(RefreshToken, jti).revoked_at is not None


def test_reset_password_from_stdin_does_not_echo(session):
    user = create_user(session, "bob@example.com", "Bob")
    session.commit()
    code, out, _ = _run(session, "reset-password", "bob@example.com", "--stdin", stdin="nueva-clave-1\n")
    assert code == 0
    assert "nueva-clave-1" not in out
    session.expire_all()
    session.refresh(user)
    assert verify_password("nueva-clave-1", user.hashed_password)


def test_reset_password_errors(session):
    create_user(session, "Dup@example.com", "A")
    create_user(session, "dup@example.com", "B")
    session.commit()
    assert _run(session, "reset-password", "nadie@example.com")[0] == 1
    assert _run(session, "reset-password", "dup@example.com", "--stdin", stdin="corta\n")[0] == 1
    code, _, err = _run(session, "reset-password", "DUP@example.com")
    assert code == 1 and "exacto" in err
    assert _run(session, "reset-password", "dup@example.com")[0] == 0


def test_cli_module_is_runnable():
    result = subprocess.run(
        [sys.executable, "-m", "app.cli", "reset-password", "--help"],
        capture_output=True, text=True, check=False,
    )
    assert result.returncode == 0
    assert "--stdin" in result.stdout
