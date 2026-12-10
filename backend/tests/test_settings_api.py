"""API tests for settings and health."""

from httpx import ASGITransport, AsyncClient

from app.main import app


async def test_settings_default_and_update(client):
    r = await client.get("/settings")
    assert r.status_code == 200 and "timezone" in r.json()
    r = await client.patch("/settings", json={"timezone": "Asia/Tehran"})
    assert r.json() == {"timezone": "Asia/Tehran"}
    assert (await client.get("/settings")).json() == {"timezone": "Asia/Tehran"}


async def test_health():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        assert (await c.get("/health")).json() == {"status": "ok"}
