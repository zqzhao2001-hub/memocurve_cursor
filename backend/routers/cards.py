from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.orm import Session
from datetime import datetime
from typing import Optional, List
import uuid

from models.database import get_db, CardModel, ReviewModel, DeckModel
from models.schemas import CardOut, CardCreate, CardReviewRequest, CardReviewResponse
from pydantic import BaseModel
from models.memory_algorithm import (
    review_card, calculate_retention, interleave_cards, LEVEL_CONFIG,
    review_card_staged, STAGE_CONFIGS,
)

router = APIRouter(prefix="/cards", tags=["cards"])


def _card_to_out(card: CardModel) -> CardOut:
    import json as _json

    now = datetime.utcnow()
    if card.last_review_date:
        days_elapsed = (now - card.last_review_date).total_seconds() / 86400
        retention = calculate_retention(days_elapsed, card.stability)
    else:
        retention = 0.0

    stage = getattr(card, "stage", 1) or 1

    # Serve the stage-appropriate front so the frontend doesn't need to branch
    stage_front_map = {
        1: card.front,
        2: getattr(card, "front_s2", None) or card.front,
        3: getattr(card, "front_s3", None) or card.front,
    }
    displayed_front = stage_front_map.get(stage, card.front)

    def _parse_json_list(raw) -> list[str] | None:
        if not raw:
            return None
        try:
            parsed = _json.loads(raw)
            if isinstance(parsed, list) and parsed:
                return [str(d) for d in parsed]
        except Exception:
            pass
        return None

    distractors    = _parse_json_list(getattr(card, "distractors", None))
    correct_answers = _parse_json_list(getattr(card, "correct_answers", None))

    return CardOut(
        id=card.id,
        deck_id=card.deck_id,
        front=displayed_front,
        back=card.back,
        hint=getattr(card, "hint", None),
        front_s2=getattr(card, "front_s2", None),
        front_s3=getattr(card, "front_s3", None),
        image_uri=card.image_uri,
        tags=card.tags or [],
        level=getattr(card, "level", "simple") or "simple",
        stage=stage,
        consec_good=getattr(card, "consec_good", 0) or 0,
        distractors=distractors,
        ai_generated=bool(getattr(card, "ai_generated", False)),
        question_type=getattr(card, "question_type", "single") or "single",
        correct_answers=correct_answers,
        interval=card.interval,
        ease_factor=card.ease_factor,
        repetitions=card.repetitions,
        due_date=card.due_date.isoformat(),
        last_review_date=card.last_review_date.isoformat() if card.last_review_date else None,
        stability=card.stability,
        retention=round(retention, 4),
        created_at=card.created_at.isoformat(),
        updated_at=card.updated_at.isoformat(),
    )


class CardUpdate(BaseModel):
    front: Optional[str] = None
    back: Optional[str] = None
    hint: Optional[str] = None
    image_uri: Optional[str] = None
    tags: Optional[List[str]] = None
    level: Optional[str] = None


@router.get("/due", response_model=list[CardOut])
async def get_due_cards(
    deck_id: str | None = None,
    level: str = "medium",
    limit: int = 20,
    db: Session = Depends(get_db),
):
    """
    Return cards due for review, applying Ebbinghaus threshold check.
    Applies interleaving via the MemoCore scheduler.
    """
    threshold = LEVEL_CONFIG.get(level, LEVEL_CONFIG["medium"])["retention_threshold"]
    query = db.query(CardModel)
    if deck_id:
        query = query.filter(CardModel.deck_id == deck_id)

    import re as _re

    def _is_stale(c) -> bool:
        t = (c.front or '') + ' ' + (c.back or '')
        return bool(_re.search(r'概念\s*\d', t) or
                    _re.search(r'这是\s*(simple|medium|advanced|初级|中级|高级)\s*级别的答案', t))

    all_cards = [c for c in query.all() if not _is_stale(c)]
    now = datetime.utcnow()

    due_cards = []
    for c in all_cards:
        if c.last_review_date:
            days = (now - c.last_review_date).total_seconds() / 86400
            retention = calculate_retention(days, c.stability)
        else:
            retention = 0.0
        # Due if retention dropped below threshold OR due_date passed
        if retention < threshold or c.due_date <= now:
            due_cards.append({"card": c, "retention": retention})

    # Sort: most overdue first
    due_cards.sort(key=lambda x: x["retention"])

    # Interleave by deck
    raw = [{"id": x["card"].id, "deck_id": x["card"].deck_id} for x in due_cards]
    interleaved_ids = {c["id"] for c in interleave_cards(raw)[:limit]}

    result = [_card_to_out(x["card"]) for x in due_cards if x["card"].id in interleaved_ids]
    return result[:limit]


@router.post("", response_model=CardOut, status_code=201)
async def create_card(body: CardCreate, db: Session = Depends(get_db)):
    deck = db.get(DeckModel, body.deck_id)
    if not deck:
        raise HTTPException(status_code=404, detail="Deck not found")

    from models.memory_algorithm import LEVEL_CONFIG, INITIAL_STABILITY
    from datetime import timedelta

    cfg = LEVEL_CONFIG[body.level or deck.level]
    stability = INITIAL_STABILITY[body.level or deck.level]
    first_interval = cfg["base_intervals"][0]

    card = CardModel(
        id=str(uuid.uuid4()),
        deck_id=body.deck_id,
        front=body.front,
        back=body.back,
        image_uri=body.image_uri,
        tags=body.tags or [],
        level=body.level or deck.level,
        interval=first_interval,
        ease_factor=2.5,
        repetitions=0,
        due_date=datetime.utcnow() + timedelta(days=first_interval),
        stability=stability,
        retention=0.0,
    )
    db.add(card)

    # Update deck card count
    deck.card_count = (deck.card_count or 0) + 1
    db.commit()
    db.refresh(card)
    return _card_to_out(card)


@router.post("/{card_id}/review", response_model=CardReviewResponse)
async def review_card_endpoint(
    card_id: str,
    body: CardReviewRequest,
    session_id: str | None = None,
    db: Session = Depends(get_db),
):
    """
    Process a card review: apply MemoCore SM-2 + Ebbinghaus update.
    Creates a review log entry for history tracking.
    """
    card = db.get(CardModel, card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")

    # Calculate current retention before review
    now = datetime.utcnow()
    if card.last_review_date:
        days_elapsed = (now - card.last_review_date).total_seconds() / 86400
        retention_before = calculate_retention(days_elapsed, card.stability)
    else:
        retention_before = 0.0

    # Fetch deck to get enabled_stages
    deck = db.get(DeckModel, card.deck_id)
    import json as _json
    enabled_stages = [1, 2]
    if deck and getattr(deck, "enabled_stages", None):
        try:
            enabled_stages = _json.loads(deck.enabled_stages)
        except Exception:
            pass

    # Apply MemoProgressive™ v2 algorithm
    result = review_card_staged(
        rating=body.rating,
        current_interval=card.interval,
        current_ef=card.ease_factor,
        current_stability=card.stability,
        current_repetitions=card.repetitions,
        current_stage=getattr(card, "stage", 1) or 1,
        current_consec_good=getattr(card, "consec_good", 0) or 0,
        current_consec_fail=getattr(card, "consec_fail", 0) or 0,
        enabled_stages=enabled_stages,
    )

    # Log the review
    review_log = ReviewModel(
        id=str(uuid.uuid4()),
        card_id=card_id,
        session_id=session_id,
        rating=body.rating,
        time_taken_ms=body.time_taken_ms,
        interval_before=card.interval,
        interval_after=result["interval"],
        ef_before=card.ease_factor,
        ef_after=result["ease_factor"],
        stability_after=result["stability"],
        retention_at_review=retention_before,
    )
    db.add(review_log)

    # Update card state
    card.interval        = result["interval"]
    card.ease_factor     = result["ease_factor"]
    card.stability       = result["stability"]
    card.repetitions     = result["repetitions"]
    card.retention       = result["retention"]
    card.last_review_date = now
    card.due_date        = datetime.fromisoformat(result["due_date"])
    card.stage           = result["stage"]
    card.consec_good     = result["consec_good"]
    card.consec_fail     = result["consec_fail"]

    db.commit()

    stage_name = STAGE_CONFIGS.get(result["stage"], {}).get("name", "识别")
    return CardReviewResponse(
        card_id=card_id,
        new_interval=result["interval"],
        new_ease_factor=result["ease_factor"],
        new_stability=result["stability"],
        new_retention=result["retention"],
        next_due_date=result["due_date"],
        stage=result["stage"],
        promoted=result["promoted"],
        demoted=result["demoted"],
        stage_name=stage_name,
    )


@router.get("/retention/{card_id}")
async def get_card_retention(
    card_id: str,
    db: Session = Depends(get_db),
):
    card = db.get(CardModel, card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")
    now = datetime.utcnow()
    if card.last_review_date:
        days = (now - card.last_review_date).total_seconds() / 86400
        retention = calculate_retention(days, card.stability)
    else:
        retention = 0.0
    return {"card_id": card_id, "retention": round(retention, 4), "stability": card.stability}


@router.get("/{card_id}", response_model=CardOut)
async def get_card(card_id: str, db: Session = Depends(get_db)):
    """Fetch a single card by ID."""
    card = db.get(CardModel, card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")
    return _card_to_out(card)


@router.put("/{card_id}", response_model=CardOut)
async def update_card(card_id: str, body: CardUpdate, db: Session = Depends(get_db)):
    """Update editable fields of a card."""
    card = db.get(CardModel, card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")
    if body.front is not None:
        card.front = body.front
    if body.back is not None:
        card.back = body.back
    if body.hint is not None:
        card.hint = body.hint
    if body.image_uri is not None:
        card.image_uri = body.image_uri
    if body.tags is not None:
        card.tags = body.tags
    if body.level is not None:
        card.level = body.level
    db.commit()
    db.refresh(card)
    return _card_to_out(card)


@router.delete("/{card_id}", status_code=204)
async def delete_card(card_id: str, db: Session = Depends(get_db)):
    """Delete a card and decrement deck card count."""
    card = db.get(CardModel, card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")
    deck = db.get(DeckModel, card.deck_id)
    db.delete(card)
    if deck:
        deck.card_count = max(0, (deck.card_count or 1) - 1)
    db.commit()


@router.post("/{card_id}/reset-srs", response_model=CardOut)
async def reset_card_srs(card_id: str, db: Session = Depends(get_db)):
    """Reset all SRS progress — card will appear as new."""
    from models.memory_algorithm import INITIAL_STABILITY, LEVEL_CONFIG
    from datetime import timedelta

    card = db.get(CardModel, card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")
    cfg = LEVEL_CONFIG[card.level]
    card.interval = cfg["base_intervals"][0]
    card.ease_factor = 2.5
    card.repetitions = 0
    card.stability = INITIAL_STABILITY[card.level]
    card.retention = 0.0
    card.last_review_date = None
    card.due_date = datetime.utcnow() + timedelta(days=cfg["base_intervals"][0])
    db.commit()
    db.refresh(card)
    return _card_to_out(card)
