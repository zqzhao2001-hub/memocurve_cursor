"""
MemoCore™ — Adaptive Memory Algorithm
Combines: Ebbinghaus Forgetting Curve + SM-2 SRS + Active Recall design
"""
import math
from datetime import datetime, timedelta
from typing import Literal

DifficultyLevel = Literal["simple", "medium", "advanced"]
CardRating = Literal[1, 2, 3, 4]


# ─── Level Configuration ──────────────────────────────────────────────────────

LEVEL_CONFIG = {
    "simple": {
        "base_intervals": [1, 3, 7, 14, 30],
        "ef_range": (1.3, 1.8),
        "retention_threshold": 0.85,
        "initial_stability": 2.5,
        "interleaving_topics": 2,
        "review_format": "recognition",
        "dct_required": False,
    },
    "medium": {
        "base_intervals": [1, 2, 5, 10, 21],
        "ef_range": (1.8, 2.2),
        "retention_threshold": 0.90,
        "initial_stability": 1.8,
        "interleaving_topics": 4,
        "review_format": "cloze",
        "dct_required": True,
    },
    "advanced": {
        "base_intervals": [1, 2, 4, 8, 16],
        "ef_range": (2.2, 2.5),
        "retention_threshold": 0.92,
        "initial_stability": 1.2,
        "interleaving_topics": 5,
        "review_format": "generation",
        "dct_required": True,
    },
}

DEFAULT_EASE_FACTOR = 2.5

# Legacy compat — used by create_card / reset endpoints
INITIAL_STABILITY = {
    "simple":   1.8,
    "medium":   2.0,
    "advanced": 2.5,
}


# ─── Core Algorithm Functions ─────────────────────────────────────────────────

def calculate_retention(days_since_review: float, stability: float) -> float:
    """
    Ebbinghaus forgetting curve.
    R(t) = e^(-t/S) where t = time elapsed (days), S = stability factor.
    Returns 0.0 – 1.0.
    """
    if stability <= 0:
        return 0.0
    return math.exp(-days_since_review / stability)


def update_ease_factor(ef: float, rating: CardRating) -> float:
    """
    SM-2 ease factor update formula.
    EF = EF + (0.1 - (4-q) * (0.08 + (4-q) * 0.02))
    Clamped to [1.3, 2.5].
    """
    q = rating
    new_ef = ef + (0.1 - (4 - q) * (0.08 + (4 - q) * 0.02))
    return max(1.3, min(2.5, new_ef))


def update_stability(stability: float, rating: CardRating) -> float:
    """
    After successful review, stability grows based on performance quality.
    Failed review (rating=1) partially resets stability.
    """
    multipliers = {1: 0.5, 2: 1.3, 3: 2.0, 4: 2.8}
    return stability * multipliers[rating]


def calculate_next_interval(
    repetitions: int,
    interval: int,
    ease_factor: float,
    rating: CardRating,
    level: DifficultyLevel,
) -> int:
    """
    SM-2 interval calculation adapted per difficulty level.
    - Rating 1 (Again): reset to first base interval
    - Rating 2 (Hard): slightly reduced interval
    - Rating 3-4: standard SM-2 progression
    """
    cfg = LEVEL_CONFIG[level]
    base = cfg["base_intervals"]

    if rating == 1:
        return base[0]

    if repetitions == 0:
        return base[0]
    elif repetitions == 1:
        return base[1] if len(base) > 1 else 2
    else:
        # SM-2 core: I(n+1) = I(n) * EF
        raw = round(interval * ease_factor)
        if rating == 2:
            raw = max(base[0], round(interval * 1.2))
        return raw


def should_review(
    last_review_date: datetime,
    stability: float,
    level: DifficultyLevel,
) -> bool:
    """
    Returns True if card's retention has dropped below the level's threshold.
    Uses Ebbinghaus R(t) = e^(-t/S).
    """
    days_elapsed = (datetime.utcnow() - last_review_date).total_seconds() / 86400
    retention = calculate_retention(days_elapsed, stability)
    threshold = LEVEL_CONFIG[level]["retention_threshold"]
    return retention < threshold


def get_next_due_date(interval_days: int) -> datetime:
    return datetime.utcnow() + timedelta(days=interval_days)


def review_card(
    rating: CardRating,
    current_interval: int,
    current_ef: float,
    current_stability: float,
    current_repetitions: int,
    level: DifficultyLevel,
) -> dict:
    """
    Full card review update. Returns new state for all SRS fields.
    """
    new_ef = update_ease_factor(current_ef, rating)
    new_interval = calculate_next_interval(
        current_repetitions, current_interval, new_ef, rating, level
    )
    new_stability = update_stability(current_stability, rating)
    new_repetitions = current_repetitions + 1 if rating >= 2 else 0
    new_due = get_next_due_date(new_interval)
    new_retention = calculate_retention(0, new_stability)  # just reviewed = 100% effective

    return {
        "interval": new_interval,
        "ease_factor": round(new_ef, 4),
        "stability": round(new_stability, 4),
        "repetitions": new_repetitions,
        "retention": round(new_retention, 4),
        "due_date": new_due.isoformat(),
        "last_review_date": datetime.utcnow().isoformat(),
    }


# ─── MemoProgressive™ v2 — Stage-Based Model ─────────────────────────────────

STAGE_CONFIGS: dict[int, dict] = {
    1: {
        "name": "识别",
        "format": "recognition",           # multiple-choice
        "base_intervals": [1, 2, 4, 7],
        "ef_range": (1.8, 2.7),
        "initial_stability": 1.8,
        "retention_threshold": 0.80,
        "promotion_consec_good": 3,        # need 3 consecutive Good/Easy
        "promotion_min_stability": 7.0,    # memory half-life ≥ 7 days
    },
    2: {
        "name": "回忆",
        "format": "cloze",                 # fill-in-the-blank
        "base_intervals": [2, 5, 10, 21],
        "ef_range": (2.0, 2.9),
        "initial_stability": 2.0,
        "retention_threshold": 0.85,
        "promotion_consec_good": 4,
        "promotion_min_stability": 21.0,
    },
    3: {
        "name": "生成",
        "format": "feynman",               # free recall / Feynman
        "base_intervals": [5, 14, 30, 90],
        "ef_range": (2.2, 3.2),            # wider range — harder format is more forgiving
        "initial_stability": 2.5,
        "retention_threshold": 0.90,
        "promotion_consec_good": None,     # final stage — no promotion
        "promotion_min_stability": None,
    },
}

# Transfer factors when promoting across stages
STAGE_PROMOTION_FACTORS = {
    (1, 2): (0.6, 0.6),   # (interval_factor, stability_factor)
    (2, 3): (0.5, 0.5),
}

# Transfer factors when demoting across stages
STAGE_DEMOTION_FACTORS = {
    (3, 2): (0.4, 0.5),
    (2, 1): (0.5, 0.6),
}


def _ef_clamp(ef: float, stage: int) -> float:
    lo, hi = STAGE_CONFIGS[stage]["ef_range"]
    return max(lo, min(hi, ef))


def _interval_for_stage(repetitions: int, interval: int, ef: float, rating: int, stage: int) -> int:
    """SM-2 interval calculation using stage-specific base intervals."""
    base = STAGE_CONFIGS[stage]["base_intervals"]
    if rating == 1:
        return base[0]
    if repetitions == 0:
        return base[0]
    elif repetitions == 1:
        return base[1] if len(base) > 1 else base[0] * 2
    elif repetitions == 2:
        return base[2] if len(base) > 2 else round(base[-1] * 1.2)
    else:
        raw = round(interval * ef)
        if rating == 2:
            raw = max(base[0], round(interval * 1.2))
        return max(base[0], raw)


def check_stage_transition(
    stage: int,
    consec_good: int,
    consec_fail: int,
    stability: float,
    rating: int,
    enabled_stages: list[int],
) -> dict:
    """
    After a review, decide whether the card should promote or demote.

    Returns:
      {
        "new_stage": int,
        "promoted": bool,
        "demoted": bool,
        "interval_factor": float,
        "stability_factor": float,
        "reset_consec": bool,
      }
    No change if stage stays the same.
    """
    cfg = STAGE_CONFIGS[stage]

    # ── Demotion check ──────────────────────────────────────────────────────
    if rating == 1:
        if stage == 3:
            # Always demote stage 3 → 2 on first failure (if stage 2 enabled)
            target = 2 if 2 in enabled_stages else stage
            if target != stage:
                f = STAGE_DEMOTION_FACTORS[(3, 2)]
                return {"new_stage": target, "promoted": False, "demoted": True,
                        "interval_factor": f[0], "stability_factor": f[1], "reset_consec": True}
        elif stage == 2:
            # Demote stage 2 → 1 only after 2 consecutive failures
            if consec_fail >= 1:   # this will be the 2nd fail after update
                target = 1 if 1 in enabled_stages else stage
                if target != stage:
                    f = STAGE_DEMOTION_FACTORS[(2, 1)]
                    return {"new_stage": target, "promoted": False, "demoted": True,
                            "interval_factor": f[0], "stability_factor": f[1], "reset_consec": True}
        # No demotion — just reset interval to stage base
        return {"new_stage": stage, "promoted": False, "demoted": False,
                "interval_factor": 1.0, "stability_factor": 1.0, "reset_consec": False}

    # ── Promotion check ─────────────────────────────────────────────────────
    promo_reps = cfg["promotion_consec_good"]
    promo_stab = cfg["promotion_min_stability"]

    if promo_reps is None:
        # Stage 3 — no promotion
        return {"new_stage": stage, "promoted": False, "demoted": False,
                "interval_factor": 1.0, "stability_factor": 1.0, "reset_consec": False}

    # consec_good already includes this review (caller increments before calling)
    meets_reps = consec_good >= promo_reps
    meets_stab = stability >= promo_stab

    if meets_reps and meets_stab:
        # Find next enabled stage above current
        next_stage = None
        for s in sorted(enabled_stages):
            if s > stage:
                next_stage = s
                break
        if next_stage and next_stage in STAGE_CONFIGS:
            f = STAGE_PROMOTION_FACTORS.get((stage, next_stage), (0.5, 0.5))
            return {"new_stage": next_stage, "promoted": True, "demoted": False,
                    "interval_factor": f[0], "stability_factor": f[1], "reset_consec": True}

    return {"new_stage": stage, "promoted": False, "demoted": False,
            "interval_factor": 1.0, "stability_factor": 1.0, "reset_consec": False}


def review_card_staged(
    rating: int,
    current_interval: int,
    current_ef: float,
    current_stability: float,
    current_repetitions: int,
    current_stage: int,
    current_consec_good: int,
    current_consec_fail: int,
    enabled_stages: list[int],
) -> dict:
    """
    MemoProgressive™ v2 review function.
    Applies stage-specific SM-2, then checks for promotion/demotion.

    Returns full new state including possible stage change.
    """
    stage = current_stage if current_stage in STAGE_CONFIGS else 1
    now = datetime.utcnow()

    # ── Step 1: Update streak counters ──────────────────────────────────────
    if rating >= 3:   # Good or Easy
        new_consec_good = current_consec_good + 1
        new_consec_fail = 0
    elif rating == 1:  # Again
        new_consec_good = 0
        new_consec_fail = current_consec_fail + 1
    else:              # Hard (2)
        new_consec_good = 0   # Hard doesn't build the streak
        new_consec_fail = 0

    # ── Step 2: Stage transition check ──────────────────────────────────────
    transition = check_stage_transition(
        stage=stage,
        consec_good=new_consec_good,
        consec_fail=new_consec_fail,
        stability=current_stability,
        rating=rating,
        enabled_stages=enabled_stages,
    )
    new_stage = transition["new_stage"]
    iv_factor = transition["interval_factor"]
    st_factor = transition["stability_factor"]
    if transition["reset_consec"]:
        new_consec_good = 0
        new_consec_fail = 0

    # ── Step 3: SM-2 update using current stage params ──────────────────────
    new_ef = _ef_clamp(
        current_ef + (0.1 - (4 - rating) * (0.08 + (4 - rating) * 0.02)),
        stage,
    )
    new_stability = current_stability * {1: 0.5, 2: 1.3, 3: 2.0, 4: 2.8}[rating]
    new_repetitions = current_repetitions + 1 if rating >= 2 else 0

    if rating == 1:
        # Reset interval to stage base on failure
        new_interval = STAGE_CONFIGS[stage]["base_intervals"][0]
    else:
        new_interval = _interval_for_stage(current_repetitions, current_interval, new_ef, rating, stage)

    # ── Step 4: Apply transition factors if stage changed ───────────────────
    if new_stage != stage:
        new_interval = max(1, round(new_interval * iv_factor))
        new_stability = max(0.5, round(new_stability * st_factor, 3))
        # Clamp EF to new stage range
        new_ef = _ef_clamp(new_ef, new_stage)
        new_repetitions = 0   # fresh start in new stage

    new_due = now + timedelta(days=new_interval)

    return {
        "stage": new_stage,
        "interval": new_interval,
        "ease_factor": round(new_ef, 4),
        "stability": round(new_stability, 4),
        "repetitions": new_repetitions,
        "retention": round(math.exp(-0 / max(new_stability, 0.01)), 4),
        "due_date": new_due.isoformat(),
        "last_review_date": now.isoformat(),
        "consec_good": new_consec_good,
        "consec_fail": new_consec_fail,
        "promoted": transition["promoted"],
        "demoted": transition["demoted"],
    }


# ─── Stage Config Migration ───────────────────────────────────────────────────
#
# Called when the user changes enabled_stages on a deck.
# Rule: every card must land in the closest enabled stage.
#   card.stage < min(new) → promote upward  (proportional transfer, gentler than failure demotion)
#   card.stage > max(new) → demote downward (proportional transfer)
#   card.stage already in new → unchanged

# Cumulative transfer coefficients for forced migrations (gentler than review-driven changes)
# Key: (from_stage, to_stage)   Value: (interval_factor, stability_factor)
MIGRATION_FACTORS: dict[tuple[int, int], tuple[float, float]] = {
    # Promotions (adding stages that skip above current)
    (1, 2): (0.65, 0.65),
    (1, 3): (0.35, 0.35),   # direct 1→3 jump (product of both hops)
    (2, 3): (0.55, 0.55),
    # Demotions (removing stages that are above current card's stage)
    (3, 2): (0.80, 0.80),   # gentler than review-driven demotion
    (3, 1): (0.50, 0.50),
    (2, 1): (0.70, 0.70),
}


def apply_stage_config_migration(
    current_stage: int,
    interval: int,
    ease_factor: float,
    stability: float,
    repetitions: int,
    new_enabled_stages: list[int],
) -> dict:
    """
    Compute the new SRS state for a card when the deck's enabled_stages change.

    Returns a dict with keys: stage, interval, ease_factor, stability, changed (bool).
    If the card is already in an enabled stage, returns unchanged=True with same values.
    """
    if current_stage in new_enabled_stages:
        return {
            "stage": current_stage,
            "interval": interval,
            "ease_factor": ease_factor,
            "stability": stability,
            "repetitions": repetitions,
            "changed": False,
        }

    if not new_enabled_stages:
        return {
            "stage": current_stage,
            "interval": interval,
            "ease_factor": ease_factor,
            "stability": stability,
            "repetitions": repetitions,
            "changed": False,
        }

    sorted_stages = sorted(new_enabled_stages)
    min_stage = sorted_stages[0]
    max_stage = sorted_stages[-1]

    if current_stage < min_stage:
        target = min_stage
    else:
        target = max_stage

    f = MIGRATION_FACTORS.get((current_stage, target), (0.5, 0.5))
    new_interval = max(1, round(interval * f[0]))
    new_stability = max(0.5, round(stability * f[1], 3))
    new_ef = _ef_clamp(ease_factor, target)

    return {
        "stage": target,
        "interval": new_interval,
        "ease_factor": round(new_ef, 4),
        "stability": new_stability,
        "repetitions": 0,   # reset reps — starting a new format
        "changed": True,
    }


# ─── Interleaving Scheduler ───────────────────────────────────────────────────

def interleave_cards(cards: list, max_topics: int = 4) -> list:
    """
    Shuffle cards by topic/deck to maximize interleaving.
    Ensures no two consecutive cards are from the same topic.
    """
    if not cards:
        return cards

    # Group by deck
    from collections import defaultdict
    groups: dict[str, list] = defaultdict(list)
    for card in cards:
        groups[card.get("deck_id", "default")].append(card)

    result = []
    group_list = list(groups.values())
    i = 0
    while any(group_list):
        bucket = group_list[i % len(group_list)]
        if bucket:
            result.append(bucket.pop(0))
        # Skip empty groups
        group_list = [g for g in group_list if g]
        if group_list:
            i = (i + 1) % len(group_list)

    return result


# ─── Level Transfer ───────────────────────────────────────────────────────────

# Proportional transfer factors between difficulty levels.
# Based on relative retrieval difficulty: recognition(1×) < cloze(2×) < generation(4×)
TRANSFER_FACTORS: dict[tuple[str, str], float] = {
    ("simple",   "medium"):   0.50,   # cloze is ~2× harder: halve the credit
    ("simple",   "advanced"): 0.25,   # generation is ~4× harder: quarter credit
    ("medium",   "simple"):   1.50,   # cloze mastery implies recognition; extend interval
    ("medium",   "advanced"): 0.50,   # explanation harder than fill-in; halve
    ("advanced", "medium"):   1.20,   # can explain → can fill blank; slight boost
    ("advanced", "simple"):   2.00,   # can explain → definitely recognise; double interval
}


def apply_level_transfer(
    source_interval: int,
    source_repetitions: int,
    source_stability: float,
    target_interval: int,
    target_repetitions: int,
    target_stability: float,
    from_level: str,
    to_level: str,
) -> dict:
    """
    Compute the transferred SRS state when a user switches difficulty levels.

    Rules:
    - Only applied when source card has been studied (source_repetitions > 0).
    - new value = max(existing target value, source value × factor)   ← never go backwards
    - Minimum interval = 1 day always.
    - ease_factor is NOT transferred (format-specific, stays at target card's own value).
    - stability is transferred proportionally (affects forgetting rate).

    Returns dict with keys: interval, repetitions, stability
    """
    if source_repetitions == 0:
        # Source card was never studied — nothing to transfer
        return {
            "interval": target_interval,
            "repetitions": target_repetitions,
            "stability": target_stability,
        }

    factor = TRANSFER_FACTORS.get((from_level, to_level), 1.0)

    new_interval     = max(target_interval,     max(1, round(source_interval     * factor)))
    new_repetitions  = max(target_repetitions,  max(0, round(source_repetitions  * factor)))
    new_stability    = max(target_stability,    max(0.5, round(source_stability  * factor, 2)))

    return {
        "interval":    new_interval,
        "repetitions": new_repetitions,
        "stability":   new_stability,
    }


# ─── SQ3R Content Segmenter ───────────────────────────────────────────────────

def _is_heading(line: str) -> bool:
    """Heuristic: is this line a heading/concept name rather than a body sentence?"""
    stripped = line.rstrip(':：').strip()
    # Must be short enough to be a concept label
    if len(stripped) > 60:
        return False
    # Definitely not a heading if it ends with a period or is a complete sentence
    if line.endswith(('。', '！', '？', '.', '!', '?')):
        return False
    # Heading signals: ends with colon, or contains colon near start
    if line.endswith((':', '：')):
        return True
    # Short lines with no Chinese/English verb markers are likely labels
    verb_markers = ('是', '为', '指', '表示', '代表', ' is ', ' are ', ' means ')
    has_verb = any(m in line for m in verb_markers)
    if not has_verb and len(stripped) < 30:
        return True
    return False


def sq3r_segment(text: str) -> dict:
    """
    Apply SQ3R framework to raw text content.

    Key improvement: pair each heading line with the body text that follows it,
    so card generation has clean (concept, definition) pairs rather than
    relying on fuzzy keyword matching.
    """
    text = _clean_text(text)   # strip tables, markdown, pipe chars first
    lines = [l.strip() for l in text.split('\n') if l.strip()]
    if not lines:
        return {"survey": "", "heading_pairs": [], "sections": [], "key_concepts": []}

    # Walk lines, pairing headings with their following body text
    heading_pairs: list[tuple[str, str]] = []   # (raw_heading, body_text)
    sections: list[str] = []                     # all body paragraphs

    current_heading: str | None = None
    current_body: list[str] = []

    for line in lines:
        if _is_heading(line):
            # Flush previous heading+body
            if current_body:
                body = ' '.join(current_body)
                sections.append(body)
                if current_heading:
                    heading_pairs.append((current_heading, body))
                current_body = []
            current_heading = line
        else:
            current_body.append(line)

    # Flush last group
    if current_body:
        body = ' '.join(current_body)
        sections.append(body)
        if current_heading:
            heading_pairs.append((current_heading, body))

    # Fallback: if no headings detected, treat each paragraph as a section
    if not heading_pairs and sections:
        for s in sections[:15]:
            first = _first_sentence(s, max_len=80)
            if first:
                heading_pairs.append((first, s))

    key_concepts = [_clean_heading(h) for h, _ in heading_pairs]

    return {
        "survey": sections[0][:200] if sections else "",
        "heading_pairs": heading_pairs,
        "sections": sections,
        "key_concepts": key_concepts,
        "questions": [],
    }


import re as _re


def _clean_text(text: str) -> str:
    """
    Strip noise from raw document text before SQ3R segmentation.
    Handles Markdown tables, pipe chars, repeated dashes, links, etc.
    """
    lines = text.split('\n')
    cleaned = []
    for line in lines:
        s = line.strip()

        # Skip blank lines early
        if not s:
            cleaned.append('')
            continue

        # Skip Markdown table rows (lines that start/end with | or are all ---/=)
        if s.startswith('|') or s.endswith('|'):
            continue
        if _re.match(r'^[\s\|\-\=\:]+$', s):
            continue

        # Remove inline Markdown: **bold**, *italic*, `code`, [link](url), ![img](url)
        s = _re.sub(r'!\[.*?\]\(.*?\)', '', s)        # images
        s = _re.sub(r'\[([^\]]*)\]\([^\)]*\)', r'\1', s)  # links → keep text
        s = _re.sub(r'`{1,3}[^`]*`{1,3}', '', s)    # inline code
        s = _re.sub(r'\*{1,3}([^*]+)\*{1,3}', r'\1', s)  # bold/italic
        s = _re.sub(r'_{1,2}([^_]+)_{1,2}', r'\1', s)    # underscore bold/italic

        # Remove HTML tags
        s = _re.sub(r'<[^>]+>', '', s)

        # Remove lone pipe characters and repeated dashes used as visual separators
        s = _re.sub(r'\|', ' ', s)
        s = _re.sub(r'-{3,}', '', s)
        s = _re.sub(r'={3,}', '', s)

        # Skip text-diagram lines: 2+ [bracket] groups or arrow chains like [A]→[B]→[C]
        bracket_count = len(_re.findall(r'\[[^\]]{1,40}\]', s))
        if bracket_count >= 2:
            continue
        if _re.search(r'→|⟶|->|<->', s) and bracket_count >= 1:
            continue

        # Collapse multiple spaces
        s = _re.sub(r' {2,}', ' ', s).strip()

        if s:
            cleaned.append(s)

    return '\n'.join(cleaned)


def _first_sentence(text: str, max_len: int = 160) -> str:
    """Return the first meaningful sentence from a block of text."""
    # Try Chinese/English sentence terminators
    for sep in ['。', '！', '？', '. ', '! ', '? ']:
        idx = text.find(sep)
        if 3 < idx < max_len:
            return text[:idx + len(sep)].strip()
    # Fall back: trim at max_len at a word boundary
    chunk = text[:max_len]
    last_space = max(chunk.rfind(' '), chunk.rfind('，'), chunk.rfind(','))
    return (chunk[:last_space] if last_space > max_len // 2 else chunk).strip()


def _clean_heading(heading: str) -> str:
    """
    Extract a clean concept name from a heading line.
    Removes parenthetical notes, trailing punctuation, and takes only
    the first part before a colon/dash so the front card is concise.
    e.g. 'Web1.0 (约 1990-2004) - "Read Only" (只读):' → 'Web1.0'
    """
    # Remove content in parentheses/brackets
    s = _re.sub(r'[（(（][^)）)]*[)）)]', '', heading).strip()
    # Take part before colon / dash / em-dash
    for sep in ('：', ':', ' - ', '——', '—', '–'):
        if sep in s:
            s = s.split(sep)[0].strip()
            break
    # Remove trailing punctuation
    s = s.rstrip('?？:：、，,。.').strip()
    return s or heading.rstrip('?？:：').strip()


def _find_best_section(query: str, sections: list[str]) -> str:
    """
    Find the section that best answers the query by keyword overlap.
    Excludes sections that ARE the query (heading == section start).
    Returns the first sentence of that section.
    """
    q_clean = _re.sub(r'[^\w\s]', ' ', query.lower())
    keywords = [w for w in q_clean.split() if len(w) > 1]
    best_score = -1
    best_section = ""
    for section in sections:
        # Skip if the section simply repeats the query heading
        if section.lower().startswith(query.lower()[:20]):
            continue
        score = sum(1 for kw in keywords if kw in section.lower())
        if score > best_score:
            best_score = score
            best_section = section
    if not best_section and sections:
        best_section = sections[0]
    return _first_sentence(best_section) if best_section else ""


def _make_cloze_front(concept_name: str, definition: str) -> str | None:
    """Generate a cloze front by blanking the concept name or key phrase."""
    if concept_name in definition and len(definition) > len(concept_name) + 15:
        return definition.replace(concept_name, "_____", 1)
    words = definition.split()
    if len(words) >= 5:
        split = max(2, len(words) // 2)
        return ' '.join(words[:split]) + ' _____'
    return None


def generate_cards_from_sq3r(sq3r_data: dict, level: DifficultyLevel = "simple") -> list[dict]:
    """
    Convert SQ3R heading_pairs into MemoProgressive™ unified cards.

    Each card contains fronts for all 3 stages:
      front    = stage-1 recognition question ("X 是什么？")
      front_s2 = stage-2 cloze ("_____ 是分布式账本...")
      front_s3 = stage-3 feynman ("不看笔记，解释：X")
      back     = definition / answer (shared across stages)
    """
    cards: list[dict] = []
    heading_pairs: list[tuple[str, str]] = sq3r_data.get("heading_pairs", [])
    seen: set[str] = set()

    for raw_heading, body_text in heading_pairs:
        concept_name = _clean_heading(raw_heading)
        if not concept_name or len(concept_name) < 2:
            continue
        key = concept_name.lower()[:40]
        if key in seen:
            continue
        seen.add(key)

        definition = _first_sentence(body_text, max_len=200)
        if not definition or len(definition) < 8:
            continue

        cloze_front = _make_cloze_front(concept_name, definition)
        if not cloze_front:
            continue  # skip concepts with no blanking candidate

        cards.append({
            "front":    f"{concept_name} 是什么？",          # stage 1
            "front_s2": cloze_front,                         # stage 2
            "front_s3": f"不看笔记，用自己的语言解释：{concept_name}",  # stage 3
            "back":     definition,
            "hint":     raw_heading.rstrip(':：').strip()[:60],
            "type":     "progressive",
        })

    return cards
