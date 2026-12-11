"""Sign-in: the guard on every route, sessions, cookie, password change,
rate limiting, the CSRF header, and the account CLI."""

import datetime as dt

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.core.config import settings
from app.features.auth import limiter, security
from app.main import app
from app.models import AuthSession, User
from tests.conftest import EMAIL, PASSWORD

PROTECTED = [
    ("GET", "/habits"),
    ("GET", "/habits/archived"),
    ("GET", "/habits/summary?from=2026-12-01&to=2026-12-02"),
    ("POST", "/habits"),
    ("PATCH", "/habits/x"),
    ("PUT", "/habits/reorder"),
    ("DELETE", "/habits/x"),
    ("GET", "/habits/x/completions"),
    ("PUT", "/habits/x/completions/2026-12-01"),
    ("GET", "/habits/x/notes"),
    ("PUT", "/habits/x/notes/2026-12-01"),
    ("GET", "/stats"),
    ("GET", "/settings"),
    ("PATCH", "/settings"),
    ("GET", "/backup/export"),
    ("GET", "/backup/export.csv"),
    ("POST", "/backup/import"),
    ("GET", "/auth/me"),
    ("POST", "/auth/password"),
]


async def login(c, email=EMAIL, password=PASSWORD):
    return await c.post("/auth/login", json={"email": email, "password": password})


@pytest.mark.parametrize(("method", "path"), PROTECTED)
async def test_every_route_needs_sign_in(anon_client, method, path):
    r = await anon_client.request(method, path, json={})
    assert r.status_code == 401, (method, path, r.text)
    assert r.json() == {"detail": "Not signed in"}


async def test_public_routes_stay_open(anon_client):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        assert (await c.get("/health")).status_code == 200
        assert (await c.get("/openapi.json")).status_code == 200


async def test_login_sets_httponly_cookie_and_me(anon_client):
    r = await login(anon_client, email="  ME@Example.com ")  # trims + any case
    assert r.status_code == 200 and r.json() == {"email": EMAIL}
    cookie = r.headers["set-cookie"]
    assert cookie.startswith(f"{settings.session_cookie_name}=")
    assert "HttpOnly" in cookie and "samesite=lax" in cookie.lower()
    assert "Max-Age=2592000" in cookie and "Path=/" in cookie
    assert (await anon_client.get("/auth/me")).json() == {"email": EMAIL}
    assert (await anon_client.get("/habits")).status_code == 200


async def test_token_is_stored_hashed(anon_client, session_factory):
    await login(anon_client)
    token = anon_client.cookies[settings.session_cookie_name]
    async with session_factory() as s:
        ids = (await s.execute(select(AuthSession.id))).scalars().all()
    assert ids == [security.token_id(token)] and token not in ids


async def test_wrong_password_and_unknown_email_look_the_same(anon_client):
    a = await login(anon_client, password="wrong password")
    b = await login(anon_client, email="nobody@example.com")
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json() == {"detail": "Wrong email or password"}
    assert "set-cookie" not in a.headers


async def test_logout_ends_the_session(client):
    old = client.cookies[settings.session_cookie_name]
    r = await client.post("/auth/logout")
    assert r.status_code == 204 and 'eos_session=""' in r.headers["set-cookie"]
    assert (await client.get("/habits")).status_code == 401
    # The old token is dead even if replayed.
    client.cookies.set(settings.session_cookie_name, old)
    assert (await client.get("/habits")).status_code == 401
    # Logging out again is harmless.
    assert (await client.post("/auth/logout")).status_code == 204


async def test_bogus_cookie_is_rejected(anon_client):
    anon_client.cookies.set(settings.session_cookie_name, "made-up")
    assert (await anon_client.get("/habits")).status_code == 401


async def test_expired_session_is_rejected_and_removed(client, session_factory):
    async with session_factory() as s:
        row = (await s.execute(select(AuthSession))).scalar_one()
        row.expires_at = dt.datetime.now(dt.UTC) - dt.timedelta(seconds=1)
        s.add(row)
        await s.commit()
    assert (await client.get("/habits")).status_code == 401
    async with session_factory() as s:
        assert (await s.execute(select(AuthSession))).first() is None


async def test_session_slides_forward(client, session_factory):
    old_expiry = dt.datetime.now(dt.UTC) + dt.timedelta(days=3)
    async with session_factory() as s:
        row = (await s.execute(select(AuthSession))).scalar_one()
        row.expires_at = old_expiry
        s.add(row)
        await s.commit()
    r = await client.get("/habits")
    assert r.status_code == 200
    assert "Max-Age=2592000" in r.headers["set-cookie"]  # cookie renewed too
    async with session_factory() as s:
        row = (await s.execute(select(AuthSession))).scalar_one()
        new = row.expires_at.replace(tzinfo=row.expires_at.tzinfo or dt.UTC)
    assert new - dt.datetime.now(dt.UTC) > dt.timedelta(days=29)
    # A fresh session isn't rewritten on every request.
    assert "set-cookie" not in (await client.get("/habits")).headers


async def test_change_password(client, session_factory):
    # A second device.
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test/api/v1",
        headers={"X-Eos-Client": "1"},
    ) as other:
        assert (await login(other)).status_code == 200
        bad = await client.post(
            "/auth/password",
            json={"current_password": "nope", "new_password": "new password 1"},
        )
        assert bad.status_code == 400
        short = await client.post(
            "/auth/password",
            json={"current_password": PASSWORD, "new_password": "short"},
        )
        assert short.status_code == 422
        r = await client.post(
            "/auth/password",
            json={"current_password": PASSWORD, "new_password": "new password 1"},
        )
        assert r.status_code == 204
        assert (await client.get("/habits")).status_code == 200  # this device stays
        assert (await other.get("/habits")).status_code == 401  # others signed out
        assert (await login(other)).status_code == 401
        assert (await login(other, password="new password 1")).status_code == 200


async def test_too_many_failures_are_slowed_down(anon_client):
    for _ in range(settings.login_max_failures):
        assert (await login(anon_client, password="bad")).status_code == 401
    r = await login(anon_client)  # even the right password must wait
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0
    limiter.reset()
    assert (await login(anon_client)).status_code == 200


async def test_success_clears_failures(anon_client):
    for _ in range(settings.login_max_failures - 1):
        await login(anon_client, password="bad")
    assert (await login(anon_client)).status_code == 200
    for _ in range(settings.login_max_failures - 1):
        await login(anon_client, password="bad")
    assert (await login(anon_client)).status_code == 200


async def test_writes_need_the_client_header(client):
    r = await client.post(
        "/habits",
        json={"name": "x", "color": "#000000", "icon": "x"},
        headers={"X-Eos-Client": ""},
    )
    assert r.status_code == 201  # header present (any value) is enough
    del client.headers["X-Eos-Client"]
    r = await client.post(
        "/habits", json={"name": "x", "color": "#000000", "icon": "x"}
    )
    assert r.status_code == 403
    assert (await client.post("/auth/login", json={})).status_code == 403
    assert (await client.get("/habits")).status_code == 200  # reads don't need it


def test_password_hash_roundtrip():
    h = security.hash_password("hunter2 hunter2")
    assert h.startswith("scrypt$") and "hunter2" not in h
    assert security.verify_password("hunter2 hunter2", h)
    assert not security.verify_password("hunter2 hunter3", h)
    assert security.hash_password("same") != security.hash_password("same")  # salted
    assert not security.verify_password("x", "garbage")
    assert not security.verify_password("x", "bcrypt$1$2$3$aa$bb")


async def test_cli_create_and_set_password(
    engine, session_factory, monkeypatch, fast_hash
):
    from app import cli

    monkeypatch.setattr(cli, "AsyncSessionLocal", session_factory)
    monkeypatch.setenv("EOS_PASSWORD", "first password")
    await cli._create("a@b.co", cli._read_password(confirm=True))
    with pytest.raises(SystemExit, match="already exists"):
        await cli._create("c@d.co", "another password")
    monkeypatch.setenv("EOS_PASSWORD", "short")
    with pytest.raises(SystemExit, match="at least 8"):
        cli._read_password(confirm=True)
    await cli._set_password("a@b.co", "second password")
    with pytest.raises(SystemExit, match="No account"):
        await cli._set_password("x@y.co", "second password")
    async with session_factory() as s:
        users = (await s.execute(select(User))).scalars().all()
    assert [u.email for u in users] == ["a@b.co"]
    assert security.verify_password("second password", users[0].password_hash)
