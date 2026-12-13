"""FastAPI application entry point.

Wires together configuration, CORS, the versioned feature routers, and health
probes. Database schema is managed by Alembic (applied on container start), not
created here — so this stays stateless and cloud/orchestrator friendly.
"""

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.core.config import settings
from app.core.db import engine
from app.features.auth.deps import require_user
from app.features.auth.router import router as auth_router
from app.features.backup.router import router as backup_router
from app.features.completions.router import router as completions_router
from app.features.habits.router import router as habits_router
from app.features.mood.router import router as mood_router
from app.features.notes.router import router as notes_router
from app.features.review.router import router as review_router
from app.features.settings.router import router as settings_router
from app.features.stats.router import router as stats_router

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    summary="Habit tracking API for Eos.",
)

# Allow the browser frontend (Vite dev server / deployed origin) to call the API.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
CLIENT_HEADER = "x-eos-client"


@app.middleware("http")
async def require_client_header(request: Request, call_next):
    """CSRF guard: writes must carry a custom header. A page on another site
    can't add one without a CORS preflight, which only our own origins pass —
    so a forged form/fetch from elsewhere can never ride the session cookie."""
    if (
        request.method in _UNSAFE
        and request.url.path.startswith(settings.api_v1_prefix)
        and CLIENT_HEADER not in request.headers
    ):
        return JSONResponse({"detail": "Missing X-Eos-Client header"}, status_code=403)
    return await call_next(request)


app.include_router(auth_router, prefix=settings.api_v1_prefix)

# Every feature router sits behind sign-in. (/health, /ready and the OpenAPI
# docs stay public.)
for router in (
    habits_router,
    completions_router,
    notes_router,
    mood_router,
    settings_router,
    stats_router,
    review_router,
    backup_router,
):
    app.include_router(
        router, prefix=settings.api_v1_prefix, dependencies=[Depends(require_user)]
    )


@app.get("/health", tags=["meta"])
async def health() -> dict[str, str]:
    """Liveness probe — process is up. Cheap, no dependencies."""
    return {"status": "ok"}


@app.get("/ready", tags=["meta"])
async def ready() -> dict[str, str]:
    """Readiness probe — verifies the database is reachable.

    Orchestrators (k8s, etc.) use this to decide when to route traffic.
    """
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception as exc:  # noqa: BLE001 — report any DB failure as not-ready
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="database unavailable"
        ) from exc
    return {"status": "ready"}
