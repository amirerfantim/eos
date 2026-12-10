"""Shared test fixtures.

Each test gets a fresh, empty database and an HTTP client wired to the app.

The database is SQLite in memory by default (fast, no setup). Set
TEST_DATABASE_URL to an async Postgres URL to run the same suite against the
real engine — e.g. inside the dev container:

    TEST_DATABASE_URL=postgresql+asyncpg://eos:eos@db:5432/eos_test pytest

"Today" is pinned (see `today`) so date-dependent behaviour is deterministic.
"""

import datetime as dt
import os
from collections.abc import AsyncGenerator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel

import app.models  # noqa: F401 — registers tables on SQLModel.metadata
from app.core.db import get_session
from app.features.habits import router as habits_router
from app.main import app

# A Thursday, mid ISO week (Mon 2026-12-07 … Sun 2026-12-13).
TODAY = dt.date(2026, 12, 10)

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "sqlite+aiosqlite://")


@pytest.fixture
async def engine():
    if TEST_DATABASE_URL.startswith("sqlite"):
        # One shared in-memory connection, so every session sees the same DB.
        eng = create_async_engine(
            TEST_DATABASE_URL,
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
    else:
        eng = create_async_engine(TEST_DATABASE_URL)
    async with eng.begin() as conn:
        await conn.run_sync(SQLModel.metadata.drop_all)
        await conn.run_sync(SQLModel.metadata.create_all)
    yield eng
    async with eng.begin() as conn:
        await conn.run_sync(SQLModel.metadata.drop_all)
    await eng.dispose()


@pytest.fixture
def session_factory(engine):
    return async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


@pytest.fixture
def today(monkeypatch) -> dt.date:
    """Pin the server's notion of 'today' to TODAY."""
    monkeypatch.setattr(habits_router, "today_in", lambda _tz: TODAY)
    return TODAY


@pytest.fixture
async def client(session_factory, today) -> AsyncGenerator[AsyncClient, None]:
    async def _session() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as s:
            yield s

    app.dependency_overrides[get_session] = _session
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test/api/v1") as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture
def make_habit(client):
    """Create a habit via the API; returns the response JSON."""

    async def _make(**overrides) -> dict:
        body = {"name": "Read", "color": "#8b5cf6", "icon": "📖", **overrides}
        r = await client.post("/habits", json=body)
        assert r.status_code == 201, r.text
        return r.json()

    return _make
