"""Shared test fixtures.

Each test gets a fresh, empty database and an HTTP client wired to the app.

The database is SQLite in memory by default (fast, no setup). Set
TEST_DATABASE_URL to an async Postgres URL to run the same suite against the
real engine — e.g. inside the dev container:

    TEST_DATABASE_URL=postgresql+asyncpg://eos:eos@db:5432/eos_test pytest

On Postgres the schema comes from the Alembic migrations (see `pg_schema`).

"Today" is pinned (see `today`) so date-dependent behaviour is deterministic.
"""

import datetime as dt
import os
from collections.abc import AsyncGenerator
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel

import app.models  # noqa: F401 — registers tables on SQLModel.metadata
from app.core.db import get_session
from app.features.auth import limiter, security
from app.features.auth import service as auth_service
from app.features.habits import router as habits_router
from app.features.mood import router as mood_router
from app.features.review import router as review_router
from app.features.stats import router as stats_router
from app.main import app

# A Thursday, mid ISO week (Mon 2026-12-07 … Sun 2026-12-13).
TODAY = dt.date(2026, 12, 10)

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "sqlite+aiosqlite://")


IS_SQLITE = TEST_DATABASE_URL.startswith("sqlite")


@pytest.fixture(scope="session")
def pg_schema():
    """Postgres only: build the schema once with the real Alembic migrations, so
    tests run against exactly what production gets (not `create_all`)."""
    if IS_SQLITE:
        yield
        return
    import asyncio

    from alembic import command
    from alembic.config import Config

    async def _reset() -> None:
        aeng = create_async_engine(TEST_DATABASE_URL)
        async with aeng.begin() as conn:
            await conn.execute(text("DROP SCHEMA public CASCADE"))
            await conn.execute(text("CREATE SCHEMA public"))
        await aeng.dispose()

    asyncio.run(_reset())

    root = Path(__file__).resolve().parents[1]
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "migrations"))
    cfg.attributes["database_url"] = TEST_DATABASE_URL
    command.upgrade(cfg, "head")
    yield


@pytest.fixture
async def engine(pg_schema):
    if IS_SQLITE:
        # One shared in-memory connection, so every session sees the same DB.
        eng = create_async_engine(
            TEST_DATABASE_URL,
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        async with eng.begin() as conn:
            await conn.run_sync(SQLModel.metadata.create_all)
        yield eng
        await eng.dispose()
        return
    eng = create_async_engine(TEST_DATABASE_URL)
    async with eng.begin() as conn:
        await conn.execute(
            text(
                "TRUNCATE habit, completion, daynote, settings,"
                " habit_pause, day_mood, auth_session, app_user CASCADE"
            )
        )
    yield eng
    await eng.dispose()


@pytest.fixture
def session_factory(engine):
    return async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


@pytest.fixture
def today(monkeypatch) -> dt.date:
    """Pin the server's notion of 'today' to TODAY."""
    monkeypatch.setattr(habits_router, "today_in", lambda _tz: TODAY)
    monkeypatch.setattr(stats_router, "today_in", lambda _tz: TODAY)
    monkeypatch.setattr(review_router, "today_in", lambda _tz: TODAY)
    monkeypatch.setattr(mood_router, "today_in", lambda _tz: TODAY)
    return TODAY


EMAIL = "me@example.com"
PASSWORD = "correct horse battery"
CLIENT_HEADERS = {"X-Eos-Client": "1"}


@pytest.fixture
def fast_hash(monkeypatch):
    """Cheap scrypt for tests (hashes carry their own cost, so this only
    affects hashes made during the test)."""
    monkeypatch.setattr(security, "SCRYPT_N", 2**10)
    limiter.reset()
    yield
    limiter.reset()


@pytest.fixture
async def anon_client(
    session_factory, today, fast_hash
) -> AsyncGenerator[AsyncClient, None]:
    """A client that isn't signed in (the account exists)."""

    async def _session() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as s:
            yield s

    app.dependency_overrides[get_session] = _session
    async with session_factory() as s:
        await auth_service.create_user(s, EMAIL, PASSWORD)
    transport = ASGITransport(app=app)
    async with AsyncClient(
        transport=transport, base_url="http://test/api/v1", headers=CLIENT_HEADERS
    ) as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture
async def client(anon_client) -> AsyncClient:
    """A signed-in client — what almost every test uses."""
    r = await anon_client.post(
        "/auth/login", json={"email": EMAIL, "password": PASSWORD}
    )
    assert r.status_code == 200, r.text
    return anon_client


@pytest.fixture
def make_habit(client):
    """Create a habit via the API; returns the response JSON."""

    async def _make(**overrides) -> dict:
        body = {"name": "Read", "color": "#8b5cf6", "icon": "📖", **overrides}
        r = await client.post("/habits", json=body)
        assert r.status_code == 201, r.text
        return r.json()

    return _make
