"""Accounts and sign-in sessions.

A session lasts `settings.session_days` and slides: a device used at least
once a month stays signed in. Expired rows are removed when met.
"""

import asyncio
import datetime as dt

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.features.auth import security
from app.models import AuthSession, User


def normalize_email(email: str) -> str:
    return email.strip().lower()


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def _aware(value: dt.datetime) -> dt.datetime:
    """SQLite hands back naive datetimes; they're stored as UTC."""
    return value if value.tzinfo else value.replace(tzinfo=dt.UTC)


def session_ttl() -> dt.timedelta:
    return dt.timedelta(days=settings.session_days)


async def count_users(session: AsyncSession) -> int:
    return await session.scalar(select(func.count()).select_from(User)) or 0


async def get_user_by_email(session: AsyncSession, email: str) -> User | None:
    result = await session.execute(
        select(User).where(User.email == normalize_email(email))
    )
    return result.scalar_one_or_none()


async def create_user(session: AsyncSession, email: str, password: str) -> User:
    user = User(
        email=normalize_email(email),
        password_hash=await asyncio.to_thread(security.hash_password, password),
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)
    return user


async def set_password(
    session: AsyncSession, user: User, password: str, keep_session: str | None = None
) -> None:
    """Change the password and sign out every other device (all of them when
    `keep_session` is None)."""
    user.password_hash = await asyncio.to_thread(security.hash_password, password)
    session.add(user)
    stmt = delete(AuthSession).where(AuthSession.user_id == user.id)
    if keep_session is not None:
        stmt = stmt.where(AuthSession.id != keep_session)
    await session.execute(stmt)
    await session.commit()


async def authenticate(session: AsyncSession, email: str, password: str) -> User | None:
    user = await get_user_by_email(session, email)
    stored = user.password_hash if user else security.DUMMY_HASH
    ok = await asyncio.to_thread(security.verify_password, password, stored)
    return user if user and ok else None


async def start_session(session: AsyncSession, user: User) -> str:
    """Create a session row; returns the token for the cookie."""
    token = security.new_token()
    session.add(
        AuthSession(
            id=security.token_id(token),
            user_id=user.id,
            expires_at=_now() + session_ttl(),
        )
    )
    await session.commit()
    return token


async def end_session(session: AsyncSession, token: str) -> None:
    await session.execute(
        delete(AuthSession).where(AuthSession.id == security.token_id(token))
    )
    await session.commit()


async def resolve(
    session: AsyncSession, token: str
) -> tuple[User, AuthSession, bool] | None:
    """The user behind a cookie token, or None (unknown/expired).

    Also slides the expiry forward (at most once a day); the bool says whether
    it moved, so the caller re-sends the cookie with the new lifetime.
    """
    row = await session.get(AuthSession, security.token_id(token))
    if row is None:
        return None
    now = _now()
    if _aware(row.expires_at) <= now:
        await session.delete(row)
        await session.commit()
        return None
    user = await session.get(User, row.user_id)
    if user is None:
        return None
    renewed = False
    if _aware(row.expires_at) - now < session_ttl() - dt.timedelta(days=1):
        row.expires_at = now + session_ttl()
        session.add(row)
        await session.commit()
        renewed = True
    return user, row, renewed
