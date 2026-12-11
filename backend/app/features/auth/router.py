"""Sign in / sign out / who am I / change password.

There is no sign-up: the single account is made with
`python -m app.cli create-user`.
"""

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from app.common.deps import SessionDep
from app.core.config import settings
from app.features.auth import limiter, service
from app.features.auth.deps import (
    CurrentSession,
    CurrentUser,
    clear_session_cookie,
    set_session_cookie,
)

router = APIRouter(prefix="/auth", tags=["auth"])

MIN_PASSWORD = 8


class LoginIn(BaseModel):
    email: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=1024)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=MIN_PASSWORD, max_length=1024)


class Me(BaseModel):
    email: str


@router.post("/login", response_model=Me)
async def login(
    payload: LoginIn, request: Request, response: Response, session: SessionDep
) -> Me:
    """Check the email + password and start a session (sets the cookie)."""
    keys = [
        f"ip:{request.client.host if request.client else '?'}",
        f"email:{service.normalize_email(payload.email)}",
    ]
    wait = limiter.retry_after(keys)
    if wait:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many tries. Wait a few minutes and try again.",
            headers={"Retry-After": str(wait)},
        )
    user = await service.authenticate(session, payload.email, payload.password)
    if user is None:
        limiter.record_failure(keys)
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED, detail="Wrong email or password"
        )
    limiter.clear(keys)
    set_session_cookie(response, await service.start_session(session, user))
    return Me(email=user.email)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(request: Request, response: Response, session: SessionDep) -> None:
    """End this device's session. Safe to call when already signed out."""
    token = request.cookies.get(settings.session_cookie_name)
    if token:
        await service.end_session(session, token)
    clear_session_cookie(response)


@router.get("/me", response_model=Me)
async def me(user: CurrentUser) -> Me:
    return Me(email=user.email)


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    payload: PasswordChange, found: CurrentSession, session: SessionDep
) -> None:
    """Change the password. Other devices are signed out; this one stays."""
    user, row = found
    if not await service.authenticate(session, user.email, payload.current_password):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Current password is wrong"
        )
    await service.set_password(session, user, payload.new_password, keep_session=row.id)
