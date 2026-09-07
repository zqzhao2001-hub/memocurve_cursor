import json as _json
from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.orm import Session
from sqlalchemy import func
from datetime import datetime, timedelta
import uuid
from collections import defaultdict

from models.database import get_db, DeckModel, CardModel
from models.schemas import DeckCreate, DeckOut, UpdateStagesRequest, StageStats
from models.memory_algorithm import calculate_retention, STAGE_CONFIGS, apply_stage_config_migration

router = APIRouter(prefix="/decks", tags=["decks"])


def _stage_stats(cards: list, stage: int, now: datetime) -> dict:
    """Compute stats for a single stage."""
    s_cards = [c for c in cards if (getattr(c, "stage", 1) or 1) == stage]
    due = 0
    mastered = 0
    threshold = STAGE_CONFIGS.get(stage, {}).get("retention_threshold", 0.85)
    for c in s_cards:
        if c.last_review_date:
            days = (now - c.last_review_date).total_seconds() / 86400
            ret = calculate_retention(days, c.stability)
        else:
            ret = 0.0
        if ret < threshold or c.due_date <= now:
            due += 1
        if ret >= 0.90:
            mastered += 1
    total = len(s_cards)
    return {
        "card_count": total,
        "due_count": due,
        "mastered": int(mastered / total * 100) if total else 0,
    }


def _deck_to_out(deck: DeckModel, db: Session) -> DeckOut:
    cards = db.query(CardModel).filter(CardModel.deck_id == deck.id).all()
    now = datetime.utcnow()

    try:
        enabled_stages: list[int] = _json.loads(
            getattr(deck, "enabled_stages", "[1,2]") or "[1,2]"
        )
    except Exception:
        enabled_stages = [1, 2]

    stage_stats = {s: _stage_stats(cards, s, now) for s in [1, 2, 3]}

    # Summary: count only cards in enabled stages
    active_cards = [c for c in cards if (getattr(c, "stage", 1) or 1) in enabled_stages]
    total_due = sum(stage_stats[s]["due_count"] for s in enabled_stages if s in stage_stats)
    total_mastered = (
        sum(1 for c in active_cards
            if c.last_review_date and
            calculate_retention((now - c.last_review_date).total_seconds() / 86400, c.stability) >= 0.90)
    )
    mastered_pct = int(total_mastered / len(active_cards) * 100) if active_cards else 0

    return DeckOut(
        id=deck.id,
        title=deck.title,
        description=deck.description or "",
        subject=deck.subject,
        level=getattr(deck, "level", "simple") or "simple",
        enabled_stages=enabled_stages,
        cover_emoji=deck.cover_emoji,
        color=deck.color,
        tags=deck.tags or [],
        card_count=len(cards),
        due_count=total_due,
        mastered=mastered_pct,
        streak=deck.streak,
        last_studied=deck.last_studied.isoformat() if deck.last_studied else None,
        created_at=deck.created_at.isoformat(),
        deleted_at=deck.deleted_at.isoformat() if deck.deleted_at else None,
        stage_stats=stage_stats,
    )


@router.get("", response_model=list[DeckOut])
async def list_decks(db: Session = Depends(get_db)):
    decks = db.query(DeckModel).filter(
        DeckModel.deleted_at.is_(None)
    ).order_by(DeckModel.created_at.desc()).all()

    if not decks:
        return []

    # Batch-load all cards for all visible decks in ONE query (avoids N+1)
    deck_ids = [d.id for d in decks]
    all_cards = db.query(CardModel).filter(CardModel.deck_id.in_(deck_ids)).all()
    cards_by_deck: dict[str, list] = defaultdict(list)
    for c in all_cards:
        cards_by_deck[c.deck_id].append(c)

    now = datetime.utcnow()
    return [_deck_to_out_with_cards(d, cards_by_deck.get(d.id, []), now) for d in decks]


def _deck_to_out_with_cards(deck: DeckModel, cards: list, now: datetime) -> DeckOut:
    """Build DeckOut from pre-loaded cards (no extra DB query)."""
    try:
        enabled_stages: list[int] = _json.loads(
            getattr(deck, "enabled_stages", "[1,2]") or "[1,2]"
        )
    except Exception:
        enabled_stages = [1, 2]

    stage_stats = {s: _stage_stats(cards, s, now) for s in [1, 2, 3]}

    active_cards = [c for c in cards if (getattr(c, "stage", 1) or 1) in enabled_stages]
    total_due = sum(stage_stats[s]["due_count"] for s in enabled_stages if s in stage_stats)
    total_mastered = (
        sum(1 for c in active_cards
            if c.last_review_date and
            calculate_retention((now - c.last_review_date).total_seconds() / 86400, c.stability) >= 0.90)
    )
    mastered_pct = int(total_mastered / len(active_cards) * 100) if active_cards else 0

    return DeckOut(
        id=deck.id,
        title=deck.title,
        description=deck.description or "",
        subject=deck.subject,
        level=getattr(deck, "level", "simple") or "simple",
        enabled_stages=enabled_stages,
        cover_emoji=deck.cover_emoji,
        color=deck.color,
        tags=deck.tags or [],
        card_count=len(cards),
        due_count=total_due,
        mastered=mastered_pct,
        streak=deck.streak,
        last_studied=deck.last_studied.isoformat() if deck.last_studied else None,
        created_at=deck.created_at.isoformat(),
        deleted_at=deck.deleted_at.isoformat() if deck.deleted_at else None,
        stage_stats=stage_stats,
    )


@router.get("/trash", response_model=list[DeckOut])
async def list_trash(db: Session = Depends(get_db)):
    """List all decks in the recycle bin. Auto-purges expired (>30 days) items."""
    cutoff = datetime.utcnow() - timedelta(days=30)
    expired = db.query(DeckModel).filter(
        DeckModel.deleted_at.isnot(None),
        DeckModel.deleted_at < cutoff,
    ).all()
    for deck in expired:
        db.delete(deck)
    if expired:
        db.commit()

    decks = db.query(DeckModel).filter(DeckModel.deleted_at.isnot(None)).all()
    return [_deck_to_out(d, db) for d in decks]


@router.delete("/trash/purge", status_code=200)
async def purge_expired_trash(db: Session = Depends(get_db)):
    """Permanently delete all decks that have been in trash > 30 days."""
    cutoff = datetime.utcnow() - timedelta(days=30)
    expired = db.query(DeckModel).filter(
        DeckModel.deleted_at.isnot(None),
        DeckModel.deleted_at < cutoff,
    ).all()
    count = len(expired)
    for deck in expired:
        db.delete(deck)
    db.commit()
    return {"purged": count}


@router.get("/{deck_id}", response_model=DeckOut)
async def get_deck(deck_id: str, db: Session = Depends(get_db)):
    deck = db.get(DeckModel, deck_id)
    if not deck:
        raise HTTPException(status_code=404, detail="Deck not found")
    return _deck_to_out(deck, db)


@router.post("", response_model=DeckOut, status_code=201)
async def create_deck(body: DeckCreate, db: Session = Depends(get_db)):
    deck = DeckModel(
        id=str(uuid.uuid4()),
        title=body.title,
        description=body.description,
        subject=body.subject,
        level=body.level,
        enabled_stages="[1,2]",
        cover_emoji=body.cover_emoji,
        color=body.color,
        tags=body.tags,
    )
    db.add(deck)
    db.commit()
    db.refresh(deck)
    return _deck_to_out(deck, db)


@router.delete("/{deck_id}", status_code=204)
async def delete_deck(deck_id: str, db: Session = Depends(get_db)):
    """Soft-delete: move to recycle bin (deleted_at timestamp)."""
    deck = db.get(DeckModel, deck_id)
    if not deck:
        raise HTTPException(status_code=404, detail="Deck not found")
    deck.deleted_at = datetime.utcnow()
    db.commit()


@router.post("/{deck_id}/restore", status_code=200)
async def restore_deck(deck_id: str, db: Session = Depends(get_db)):
    """Restore a deck from the recycle bin."""
    deck = db.get(DeckModel, deck_id)
    if not deck:
        raise HTTPException(status_code=404, detail="Deck not found")
    if not deck.deleted_at:
        raise HTTPException(status_code=400, detail="Deck is not in recycle bin")
    deck.deleted_at = None
    db.commit()
    return {"status": "restored", "deck_id": deck_id}


@router.delete("/{deck_id}/permanent", status_code=204)
async def permanent_delete_deck(deck_id: str, db: Session = Depends(get_db)):
    """Permanently delete a deck from recycle bin (irreversible)."""
    deck = db.get(DeckModel, deck_id)
    if not deck:
        raise HTTPException(status_code=404, detail="Deck not found")
    db.delete(deck)
    db.commit()


@router.put("/{deck_id}/stages", response_model=DeckOut)
async def update_stages(
    deck_id: str,
    body: UpdateStagesRequest,
    db: Session = Depends(get_db),
):
    """
    Update the enabled stages for a deck and migrate cards proportionally.

    Migration rules:
    - Card already in an enabled stage → unchanged
    - Card below min(new_stages) → promote to min with proportional SRS transfer
    - Card above max(new_stages) → demote to max with proportional SRS transfer
    """
    deck = db.get(DeckModel, deck_id)
    if not deck:
        raise HTTPException(status_code=404, detail="Deck not found")

    new_stages = sorted(set(s for s in body.enabled_stages if s in [1, 2, 3]))
    if not new_stages:
        raise HTTPException(status_code=400, detail="At least one stage must be enabled")

    now = datetime.utcnow()
    cards = db.query(CardModel).filter(CardModel.deck_id == deck_id).all()

    migrated = 0
    for card in cards:
        current_stage = getattr(card, "stage", 1) or 1
        result = apply_stage_config_migration(
            current_stage=current_stage,
            interval=card.interval,
            ease_factor=card.ease_factor,
            stability=card.stability,
            repetitions=card.repetitions,
            new_enabled_stages=new_stages,
        )
        if result["changed"]:
            card.stage = result["stage"]
            card.interval = result["interval"]
            card.ease_factor = result["ease_factor"]
            card.stability = result["stability"]
            card.repetitions = result["repetitions"]
            card.consec_good = 0
            card.consec_fail = 0
            card.due_date = now + timedelta(days=result["interval"])
            migrated += 1

    deck.enabled_stages = _json.dumps(new_stages)
    db.commit()
    db.refresh(deck)

    out = _deck_to_out(deck, db)
    # Attach migration count as extra info (frontend can read from response header or body)
    # We embed it in the description temporarily — cleaner: add a response wrapper later
    return out
