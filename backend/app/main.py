from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.app.api.routes import router
from backend.app.config import settings
from backend.app.db.session import init_db
from backend.app.services.scan_recovery import recover_interrupted_scans


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    recovered = await recover_interrupted_scans()
    if recovered:
        import logging

        logging.getLogger("uvicorn.error").warning(
            "Marked %d interrupted scan(s) as failed after startup", recovered
        )
    yield


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=settings.cors_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)


@app.get("/health")
async def health():
    return {"status": "ok", "app": settings.app_name}
