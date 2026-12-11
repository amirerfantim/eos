"""`require_user`: the guard every feature router is mounted behind (main.py).

Reads the session cookie, loads its user, and slides the cookie's lifetime.
No cookie / unknown / expired → 401, which the frontend turns into the sign-in
screen.
"""

from typing import Annotated

from fastapi import Depends, HTTPException, Request, Response, status

from app.common.deps import SessionDep
from app.core.config import settings
from app.features.auth import service
from app.models import AuthSession, User


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        settings.session_cookie_name,
        token,
        max_age=int(service.session_ttl().total_seconds()),
        httponly=True,  # page scripts can't read it
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
    )


_UNAUTHORIZED = HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Not signed in")


async def current_session(
    request: Request, response: Response, session: SessionDep
) -> tuple[User, AuthSession]:
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        raise _UNAUTHORIZED
    found = await service.resolve(session, token)
    if found is None:
        raise _UNAUTHORIZED
    user, row, renewed = found
    if renewed:
        set_session_cookie(response, token)
    return user, row


async def require_user(
    found: Annotated[tuple[User, AuthSession], Depends(current_session)],
) -> User:
    return found[0]


CurrentUser = Annotated[User, Depends(require_user)]
CurrentSession = Annotated[tuple[User, AuthSession], Depends(current_session)]
