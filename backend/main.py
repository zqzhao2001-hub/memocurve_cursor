"""
MemoCurve Backend — FastAPI Server
Adaptive memory scheduling with MemoCore™ algorithm.

Run: uvicorn main:app --reload --port 8000
"""
import os
from pathlib import Path
from dotenv import load_dotenv

# Load .env from the backend directory
load_dotenv(Path(__file__).parent / ".env")

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from routers import upload, cards, study, decks, ai, knowledge
from models.database import create_tables

app = FastAPI(
    title="MemoCurve API",
    description="Adaptive memory system: Ebbinghaus + SM-2 SRS + Active Recall + Interleaving + SQ3R + DCT",
    version="1.0.0",
)

# CORS for Expo dev client and production
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # restrict to your domain in production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    create_tables()


# Register routers
app.include_router(upload.router)
app.include_router(cards.router)
app.include_router(study.router)
app.include_router(decks.router)
app.include_router(ai.router)
app.include_router(knowledge.router)


@app.get("/")
async def root():
    return {
        "name": "MemoCurve API",
        "version": "1.0.0",
        "docs": "/docs",
        "algorithm": "MemoCore™ — Ebbinghaus + SM-2 SRS + Active Recall + Interleaving + SQ3R + DCT",
    }


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    return JSONResponse(
        status_code=500,
        content={"detail": str(exc), "type": type(exc).__name__},
    )
