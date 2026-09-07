"""
File upload & card generation router.

Architecture:
  ┌─────────────────────────────────────────────────────────────┐
  │  § 1. Configuration & Constants                             │
  │  § 2. Progress State Management                             │
  │  § 3. API Endpoints (upload, status)                        │
  │  § 4. Background Pipeline (parse → extract → persist)       │
  │  § 5. Card Persistence Helper                               │
  └─────────────────────────────────────────────────────────────┘
"""
from __future__ import annotations

import hashlib
import json as _json
import logging
import os
import uuid
from datetime import datetime
from typing import Optional

import aiofiles
from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile

from models.memory_algorithm import STAGE_CONFIGS, generate_cards_from_sq3r, sq3r_segment
from models.schemas import DifficultyLevel, ParseStatusResponse, UploadResponse
from services.file_parser import parse_file

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 1. Configuration & Constants
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

router = APIRouter(prefix="/upload", tags=["upload"])
logger = logging.getLogger("upload")

UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

ALLOWED_TYPES = frozenset({
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
    "image/jpeg",
    "image/png",
    "image/webp",
})

SUBJECT_EMOJIS = ["📚", "🧠", "🔬", "🌍", "💡", "🎯", "📝", "🏛️"]

MAX_FILE_SIZE_MB = 20


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 2. Progress State Management
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

_parse_status: dict[str, dict] = {}


def _set_progress(source_id: str, progress: int, phase: str) -> None:
    """Update parse progress (thread-safe for single-worker)."""
    if source_id in _parse_status:
        _parse_status[source_id]["progress"] = min(99, max(0, progress))
        _parse_status[source_id]["phase"] = phase


def _set_error(source_id: str, error_msg: str) -> None:
    """Mark a task as failed."""
    if source_id in _parse_status:
        _parse_status[source_id].update({
            "status": "error",
            "message": error_msg,
            "progress": 0,
            "phase": "解析出错",
        })
    logger.error(f"[{source_id[:8]}] {error_msg}")


def _set_done(source_id: str, card_count: int, parsed_at: str) -> None:
    """Mark a task as complete."""
    _parse_status[source_id].update({
        "status": "done",
        "card_count": card_count,
        "parsed_at": parsed_at,
        "progress": 100,
        "phase": f"完成！已生成 {card_count} 张卡片",
    })


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 3. API Endpoints
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

@router.post("", response_model=UploadResponse)
async def upload_file(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    subject: str = Form(...),
    deck_id: Optional[str] = Form(None),
    level: Optional[DifficultyLevel] = Form(None),
    start_stage: int = Form(1),
):
    """
    Upload a file and start async card generation.
    start_stage: 1/2/3 — which stage cards start at.
    Returns immediately with source_id for progress polling.
    """
    # ── Validation ────────────────────────────────────────────────────────────
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(
            status_code=415,
            detail=f"不支持的文件类型: {file.content_type}。支持: PDF, Word, TXT, 图片",
        )
    if start_stage not in (1, 2, 3):
        start_stage = 1

    source_id = str(uuid.uuid4())
    new_deck_id = deck_id or str(uuid.uuid4())

    # ── Save file ─────────────────────────────────────────────────────────────
    safe_name = f"{source_id}_{file.filename}"
    file_path = os.path.join(UPLOAD_DIR, safe_name)

    content = await file.read()
    if len(content) > MAX_FILE_SIZE_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"文件过大，上限 {MAX_FILE_SIZE_MB}MB")

    async with aiofiles.open(file_path, "wb") as f:
        await f.write(content)

    # ── Init status ───────────────────────────────────────────────────────────
    _parse_status[source_id] = {
        "status": "parsing",
        "card_count": 0,
        "parsed_at": None,
        "deck_id": new_deck_id,
        "progress": 2,
        "phase": "文件已上传",
    }

    # ── Launch background pipeline ────────────────────────────────────────────
    background_tasks.add_task(
        _pipeline,
        source_id=source_id,
        file_path=file_path,
        mime_type=file.content_type,
        deck_id=new_deck_id,
        subject=subject,
        start_stage=start_stage,
    )

    return UploadResponse(
        source_id=source_id,
        deck_id=new_deck_id,
        card_count=0,
        status="parsing",
        message="文件上传成功，正在解析中...",
    )


@router.get("/status/{source_id}", response_model=ParseStatusResponse)
async def get_parse_status(source_id: str):
    """Poll parsing progress."""
    if source_id not in _parse_status:
        raise HTTPException(status_code=404, detail="上传记录不存在")
    info = _parse_status[source_id]
    return ParseStatusResponse(
        source_id=source_id,
        status=info["status"],
        card_count=info["card_count"],
        parsed_at=info.get("parsed_at"),
        progress=info.get("progress", 0),
        phase=info.get("phase", "准备中"),
    )


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 4. Background Pipeline
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async def _pipeline(
    source_id: str,
    file_path: str,
    mime_type: str,
    deck_id: str,
    subject: str,
    start_stage: int = 1,
) -> None:
    """
    Background pipeline: parse → extract → persist → cleanup.
    Each phase updates progress. Errors are caught and reported.
    """
    try:
        # ── Phase 1: Parse file (0→15%) ───────────────────────────────────────
        _set_progress(source_id, 5, "正在读取文件…")
        raw_text = await parse_file(file_path, mime_type)

        if not raw_text or len(raw_text.strip()) < 30:
            _set_error(source_id, "文件内容为空或过短")
            return

        _set_progress(source_id, 15, "文件解析完成")

        # ── Phase 2: AI extraction (15→80%) ───────────────────────────────────
        ai_cards = await _extract_cards(source_id, raw_text)

        # ── Phase 3: Persist to DB (80→95%) ───────────────────────────────────
        total = await _persist_cards(source_id, deck_id, subject, ai_cards, start_stage)

        # ── Done ──────────────────────────────────────────────────────────────
        _set_done(source_id, total, datetime.utcnow().isoformat())

    except Exception as e:
        import traceback
        traceback.print_exc()
        _set_error(source_id, str(e))

    finally:
        # ── Cleanup: remove uploaded file ─────────────────────────────────────
        _safe_delete_file(file_path)


async def _extract_cards(source_id: str, raw_text: str) -> list[dict]:
    """
    Try AI extraction with progress callback, fall back to SQ3R on failure.
    """
    ai_cards: list[dict] = []

    try:
        from services.ai_card_extractor import extract_cards_with_ai

        def _progress_cb(pct: int, phase: str):
            mapped = 18 + int(pct * 0.6)
            _set_progress(source_id, mapped, phase)

        _set_progress(source_id, 18, "AI 并发提取中…")
        ai_cards = await extract_cards_with_ai(
            raw_text,
            max_cards=120,
            concurrency=3,
            progress_callback=_progress_cb,
        )

        if ai_cards:
            logger.info(f"[{source_id[:8]}] AI extracted {len(ai_cards)} cards")
            return ai_cards

    except RuntimeError as e:
        logger.warning(f"[{source_id[:8]}] AI unavailable ({e}), using SQ3R")
    except Exception as e:
        logger.warning(f"[{source_id[:8]}] AI failed ({e}), using SQ3R")

    # ── SQ3R fallback ─────────────────────────────────────────────────────────
    _set_progress(source_id, 30, "规则提取知识点…")
    sq3r_data = sq3r_segment(raw_text)
    _set_progress(source_id, 60, "生成卡片结构…")
    raw_cards = generate_cards_from_sq3r(sq3r_data)

    return [
        {
            "concept": c.get("hint", c.get("front", "").replace("是什么？", "").strip()),
            "definition": c.get("back", ""),
            "cloze": c.get("front_s2", ""),
            "blank_answer": "",
            "distractors": [],
            "front_s3": c.get("front_s3", ""),
            "_front_s1": c.get("front", ""),
            "ai_generated": False,
        }
        for c in raw_cards
    ]


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 5. Card Persistence Helper
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async def _persist_cards(
    source_id: str,
    deck_id: str,
    subject: str,
    cards_data: list[dict],
    start_stage: int = 1,
) -> int:
    """Create deck + cards in DB. Returns total card count."""
    from models.database import CardModel, DeckModel, engine
    from sqlalchemy.orm import Session

    _set_progress(source_id, 82, "保存卡片到数据库…")

    now = datetime.utcnow()
    emoji_idx = int(hashlib.md5(subject.encode()).hexdigest(), 16) % len(SUBJECT_EMOJIS)
    emoji = SUBJECT_EMOJIS[emoji_idx]
    stage_cfg = STAGE_CONFIGS.get(start_stage, STAGE_CONFIGS[1])
    ai_ok = any(c.get("ai_generated", True) for c in cards_data)

    # Build enabled_stages list based on start_stage
    enabled_stages = list(range(start_stage, 4))  # e.g. start=2 → [2,3]

    with Session(engine) as db:
        deck = DeckModel(
            id=deck_id,
            title=subject,
            description="由文档自动生成 · MemoProgressive™ 阶段式学习",
            subject=subject,
            level="simple",
            enabled_stages=_json.dumps(enabled_stages),
            cover_emoji=emoji,
            color="#007AFF",
            tags=[subject],
        )
        db.add(deck)
        db.flush()

        total = 0
        n = max(1, len(cards_data))

        for idx, card_data in enumerate(cards_data):
            concept     = card_data.get("concept", "")
            definition  = card_data.get("definition", "")
            cloze       = card_data.get("cloze", "")
            distractors = card_data.get("distractors", [])
            q_type      = card_data.get("question_type", "single")
            correct_ans = card_data.get("correct_answers", [])
            is_ai       = card_data.get("ai_generated", ai_ok)

            front_s1 = (
                card_data.get("question")
                or card_data.get("_front_s1")
                or (f"{concept}是什么？" if concept else "")
            )
            front_s2 = cloze if ("_____" in cloze) else ""
            if not front_s2:
                # Generate a proper cloze from concept + definition
                if concept and concept in definition:
                    front_s2 = definition.replace(concept, "_____", 1)
                elif concept:
                    front_s2 = f"_____ 是指 {definition[:60]}..."
                else:
                    front_s2 = f"_____ 是指 {definition[:60]}..."
            front_s3 = card_data.get("front_s3") or (
                f"请用自己的话解释「{concept}」，并举一个具体例子。" if concept else ""
            )

            card = CardModel(
                id=str(uuid.uuid4()),
                deck_id=deck.id,
                front=front_s1,
                front_s2=front_s2,
                front_s3=front_s3,
                back=definition,
                hint=concept,
                question_type=q_type,
                correct_answers=_json.dumps(correct_ans, ensure_ascii=False) if correct_ans else None,
                distractors=_json.dumps(distractors, ensure_ascii=False) if distractors else None,
                ai_generated=is_ai,
                tags=[subject],
                level="simple",
                stage=start_stage,
                consec_good=0,
                consec_fail=0,
                due_date=now,
                stability=stage_cfg["initial_stability"],
                ease_factor=2.5,
                repetitions=0,
            )
            db.add(card)
            total += 1

            if idx % max(1, n // 5) == 0:
                pct = 82 + int(13 * idx / n)
                _set_progress(source_id, pct, f"保存卡片 {idx+1}/{n}…")

        db.commit()

    return total


def _safe_delete_file(path: str) -> None:
    """Delete uploaded file after processing. Swallow errors."""
    try:
        if os.path.isfile(path):
            os.remove(path)
            logger.debug(f"Cleaned up: {path}")
    except OSError:
        pass
