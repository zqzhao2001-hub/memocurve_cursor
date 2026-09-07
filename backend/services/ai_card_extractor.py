"""
AI-powered card extraction service.

Architecture:
  ┌─────────────────────────────────────────────────────────────┐
  │  § 1. Configuration & Constants                             │
  │  § 2. Text Processing (chunking, dedup, token estimation)   │
  │  § 3. AI Client (singleton, retry, adaptive tokens)         │
  │  § 4. Response Parsing & Validation                         │
  │  § 5. Main Extraction Pipeline (concurrent + progress)      │
  │  § 6. SQ3R Fallback                                         │
  └─────────────────────────────────────────────────────────────┘
"""
from __future__ import annotations

import json
import logging
import os
import re
import asyncio
import time
from dataclasses import dataclass, field
from typing import Callable, Optional

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 1. Configuration & Constants
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

logger = logging.getLogger("ai_extractor")

CHUNK_MAX_CHARS = 2500
CHUNK_OVERLAP = 50
CHUNK_MIN_CHARS = 60
DEDUP_THRESHOLD = 0.55
PER_CHUNK_CARDS = 25
MAX_TOTAL_CARDS = 120
CONCURRENCY = 6
CHUNK_TIMEOUT_SEC = 30
RETRY_ATTEMPTS = 1
RETRY_BACKOFF_SEC = 0.5


@dataclass
class ExtractionStats:
    """Tracks metrics for a single extraction run."""
    total_chunks: int = 0
    processed_chunks: int = 0
    skipped_chunks: int = 0
    failed_chunks: int = 0
    retried_chunks: int = 0
    raw_cards: int = 0
    valid_cards: int = 0
    deduped_cards: int = 0
    elapsed_sec: float = 0.0
    errors: list[str] = field(default_factory=list)


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 2. Text Processing
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

def _chunk_text(
    text: str,
    max_chars: int = CHUNK_MAX_CHARS,
    overlap: int = CHUNK_OVERLAP,
) -> list[str]:
    """
    Split text into chunks at natural boundaries (paragraphs → sentences)
    with overlap to preserve cross-boundary context.
    """
    sections = re.split(r'\n{2,}|(?=\n#{1,3} )', text.strip())
    chunks: list[str] = []
    current = ""

    for section in sections:
        section = section.strip()
        if not section:
            continue
        if len(current) + len(section) + 2 <= max_chars:
            current = (current + "\n\n" + section).strip()
        else:
            if current:
                chunks.append(current)
            if len(section) <= max_chars:
                if chunks and overlap > 0:
                    prev_tail = chunks[-1][-overlap:]
                    candidate = prev_tail + "\n" + section
                    current = candidate if len(candidate) <= max_chars else section
                else:
                    current = section
            else:
                # Split oversized section at sentence boundaries
                sentences = re.split(r'(?<=[。！？.!?\n])\s*', section)
                current = ""
                for sent in sentences:
                    if len(current) + len(sent) + 1 <= max_chars:
                        current = (current + " " + sent).strip()
                    else:
                        if current:
                            chunks.append(current)
                        current = sent[:max_chars]

    if current:
        chunks.append(current)

    return [c for c in chunks if len(c.strip()) > CHUNK_MIN_CHARS]


def _deduplicate_chunks(chunks: list[str], threshold: float = DEDUP_THRESHOLD) -> list[str]:
    """
    Remove near-duplicate chunks using character-bigram Jaccard similarity.
    O(n²) but n is typically <20 chunks for a document.
    """
    def _bigrams(s: str) -> set[str]:
        s = re.sub(r'\s+', '', s)
        return {s[i:i+2] for i in range(len(s) - 1)} if len(s) > 1 else {s}

    kept: list[str] = []
    seen_bigrams: list[set[str]] = []

    for chunk in chunks:
        bg = _bigrams(chunk)
        is_dup = any(
            (len(bg & prev) / len(bg | prev)) > threshold
            for prev in seen_bigrams
            if len(bg | prev) > 0
        )
        if not is_dup:
            kept.append(chunk)
            seen_bigrams.append(bg)

    return kept


def _estimate_tokens(text: str) -> int:
    """Rough token count: ~1.5 per CJK char, ~0.4 per other char."""
    cn_chars = len(re.findall(r'[\u4e00-\u9fff]', text))
    return int(cn_chars * 1.5 + (len(text) - cn_chars) * 0.4)


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 3. AI Client
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

_client_cache: dict[str, object] = {}


def _get_client_and_model() -> tuple[object | None, str]:
    """
    Return (OpenAI client, model_name). Client is cached per (key, base_url).
    Returns (None, "") if not configured.
    """
    api_key = os.getenv("AI_API_KEY") or os.getenv("OPENAI_API_KEY", "")
    if not api_key:
        return None, ""

    base_url = os.getenv("AI_BASE_URL") or ""
    cache_key = f"{api_key[:8]}:{base_url}"

    if cache_key not in _client_cache:
        try:
            from openai import OpenAI
            raw = base_url or None
            if raw:
                for suffix in ("/chat/completions", "/completions"):
                    if raw.rstrip("/").endswith(suffix):
                        raw = raw.rstrip("/")[: -len(suffix)]
                        break
                raw = raw.rstrip("/")
            _client_cache[cache_key] = OpenAI(api_key=api_key, base_url=raw)
        except ImportError:
            return None, ""

    model = os.getenv("AI_MODEL", "").strip()
    if not model:
        if "deepseek" in base_url:       model = "deepseek-chat"
        elif "moonshot" in base_url:     model = "moonshot-v1-8k"
        elif "bigmodel" in base_url or "zhipu" in base_url:
            model = "glm-4-flash"
        elif "siliconflow" in base_url:  model = "Qwen/Qwen3-8B"
        elif "dashscope" in base_url:    model = "qwen-turbo"
        else:                            model = "gpt-5.5"

    return _client_cache[cache_key], model


def _get_fallback_models() -> list[str]:
    """Return ordered fallback model list for retry on failure."""
    fallbacks = []
    for key in ("AI_MODEL_FALLBACK_1", "AI_MODEL_FALLBACK_2", "AI_MODEL_FALLBACK_3"):
        m = os.getenv(key, "").strip()
        if m:
            fallbacks.append(m)
    return fallbacks


def _get_vision_model() -> str:
    """Return model for image understanding tasks."""
    return os.getenv("AI_VISION_MODEL", "").strip() or os.getenv("AI_MODEL", "gpt-5.5")


def _supports_json_mode(model: str) -> bool:
    """Check if the model supports response_format=json_object."""
    keywords = ("gpt-4o", "gpt-4-turbo", "gpt-3.5-turbo-1106",
                "gpt-3.5-turbo-0125", "gpt-5", "deepseek", "qwen")
    return any(k in model.lower() for k in keywords)


def _adaptive_max_tokens(chunk_len: int, max_cards: int) -> int:
    """Estimate output tokens needed. ~150 tokens per card + JSON overhead."""
    estimated_cards = min(max_cards, max(3, chunk_len // 120))
    return min(3000, max(600, estimated_cards * 160 + 80))


def _call_ai_sync(system: str, user: str, max_tokens: int = 2048) -> str:
    """
    Synchronous AI call with fast-fail fallback.
    Priority: AI_MODEL → AI_MODEL_FALLBACK_1 → AI_MODEL_FALLBACK_2
    Only 1 retry per model, short backoff.
    """
    client, primary_model = _get_client_and_model()
    if client is None:
        raise RuntimeError("AI not configured")

    models_to_try = [primary_model] + _get_fallback_models()
    last_error: Exception | None = None

    for model in models_to_try:
        kwargs: dict = dict(
            model=model,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            temperature=0.2,
            max_tokens=max_tokens,
        )
        if _supports_json_mode(model):
            kwargs["response_format"] = {"type": "json_object"}

        for attempt in range(RETRY_ATTEMPTS):
            try:
                resp = client.chat.completions.create(**kwargs)
                content = resp.choices[0].message.content or ""
                if not content.strip():
                    raise ValueError("Empty response from AI")
                return content
            except Exception as e:
                last_error = e
                err_str = str(e).lower()
                if any(k in err_str for k in ("401", "403", "quota", "insufficient")):
                    raise RuntimeError(f"AI auth/quota error: {e}") from e
                if attempt < RETRY_ATTEMPTS - 1:
                    time.sleep(RETRY_BACKOFF_SEC)
                    logger.warning(f"[{model}] Retry {attempt+1}: {e}")

        logger.warning(f"Model {model} failed, trying next...")

    raise RuntimeError(f"AI call failed on all models: {last_error}")


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 4. Response Parsing & Validation
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

SYSTEM_PROMPT = """从文本提取知识点生成卡片。输出JSON数组，无解释。
题型：single(填空,1正确3干扰)|multi(多选,2-4正确)|judge(判断,正确/错误)
字段：concept(≤12字),question_type,question,correct_answers[],distractors[],definition(≤80字),cloze(挖空版),blank_answer
[{"concept":"","question_type":"","question":"","correct_answers":[],"distractors":[],"definition":"","cloze":"","blank_answer":""}]"""

USER_PROMPT_TEMPLATE = "提取所有知识点（上限{max_cards}张）：\n\n{text}"


def _parse_ai_response(raw: str) -> list[dict]:
    """
    Robustly extract a JSON array from AI response.
    Handles: markdown fences, wrapper objects, trailing commas, truncated JSON.
    """
    # Strip markdown fences
    raw = re.sub(r"```(?:json)?\s*", "", raw).strip().rstrip("```").strip()

    # If wrapped in an object, extract the array value
    if raw.startswith("{"):
        try:
            obj = json.loads(raw)
            for v in obj.values():
                if isinstance(v, list):
                    return [item for item in v if isinstance(item, dict)]
        except json.JSONDecodeError:
            pass

    # Direct array parse
    match = re.search(r'\[.*\]', raw, re.DOTALL)
    if match:
        try:
            data = json.loads(match.group())
            if isinstance(data, list):
                return [item for item in data if isinstance(item, dict)]
        except json.JSONDecodeError:
            pass

    # Last resort: fix truncated JSON (model hit max_tokens)
    if raw.startswith("[") and not raw.endswith("]"):
        # Find the last complete object
        last_brace = raw.rfind("}")
        if last_brace > 0:
            attempt = raw[:last_brace + 1] + "]"
            try:
                data = json.loads(attempt)
                if isinstance(data, list):
                    logger.warning("Recovered truncated JSON response")
                    return [item for item in data if isinstance(item, dict)]
            except json.JSONDecodeError:
                pass

    logger.warning(f"Failed to parse AI response ({len(raw)} chars)")
    return []


# ─── Validation ───────────────────────────────────────────────────────────────

_SECTION_NUM_RE = re.compile(r'^\d+(\.\d+)+\s*')
_LEADING_NUM_RE = re.compile(r'^[\d一二三四五六七八九十百千]+[\s\.．、，。）)]+\s*')
_CHINESE_SECTION_RE = re.compile(r'^第[\d一二三四五六七八九十百千]+[节章课篇部]\s*')
_PAREN_NUM_RE = re.compile(r'^[（(][\d一二三四五六七八九十百千]+[）)]\s*')

_INVALID_DISTRACTORS = frozenset({
    "无法确定", "以上均不正确", "无法从上下文判断", "以上都不是",
    "该概念目前无统一定义", "不确定", "以上皆不是", "无法判断",
    "以上均正确", "都不是", "无",
})


def _clean_concept(concept: str) -> str:
    """Strip leading numbering / section prefixes."""
    concept = concept.strip()
    for pattern in (_CHINESE_SECTION_RE, _PAREN_NUM_RE, _SECTION_NUM_RE, _LEADING_NUM_RE):
        concept = pattern.sub('', concept)
    return concept.rstrip('：:。，,').strip()


def _validate_card(card: dict) -> bool:
    """
    Validate card structure and quality. Cleans concept in-place.
    Returns False for cards that don't meet quality bar.
    """
    if not isinstance(card, dict):
        return False

    card["concept"] = _clean_concept(card.get("concept", ""))
    concept = card["concept"]
    definition = card.get("definition", "")
    question_type = card.get("question_type", "single")
    question = card.get("question", "")
    correct_answers = card.get("correct_answers", [])
    distractors = card.get("distractors", [])

    # Basic field presence
    if not concept or len(concept) > 20:
        return False
    if not definition or len(definition) < 8:
        return False
    if not question:
        return False
    if not correct_answers or not isinstance(correct_answers, list):
        return False

    # Normalize question_type
    if question_type not in ("single", "multi", "judge"):
        card["question_type"] = "single"
        question_type = "single"

    # Filter invalid distractors
    if isinstance(distractors, list):
        card["distractors"] = [
            d for d in distractors
            if isinstance(d, str) and d.strip() and d.strip() not in _INVALID_DISTRACTORS
        ]
        distractors = card["distractors"]
    else:
        card["distractors"] = []
        distractors = []

    # Type-specific validation
    if question_type == "single":
        if len(correct_answers) != 1:
            return False
        if len(distractors) < 2:
            return False
    elif question_type == "multi":
        if len(correct_answers) < 2:
            return False
        if len(distractors) < 1:
            return False
    elif question_type == "judge":
        if not correct_answers or correct_answers[0] not in ("正确", "错误"):
            return False

    return True


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 5. Main Extraction Pipeline
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

ProgressCallback = Callable[[int, str], None]


async def extract_cards_with_ai(
    text: str,
    max_cards: int = MAX_TOTAL_CARDS,
    concurrency: int = CONCURRENCY,
    progress_callback: Optional[ProgressCallback] = None,
) -> list[dict]:
    """
    Extract structured flashcards from document text using AI.

    Pipeline:
      - Small text (≤5000 chars): single fast AI call, no chunking
      - Large text: chunk → dedup → concurrent AI calls → parse → validate → dedup cards

    Returns list of validated card dicts. Raises RuntimeError if AI not configured.
    """
    client, _ = _get_client_and_model()
    if client is None:
        raise RuntimeError("AI not configured — set AI_API_KEY in .env")

    stats = ExtractionStats()
    t0 = time.time()

    # ── Fast path: small text, single API call ─────────────────────────────────
    if len(text.strip()) <= 5000:
        if progress_callback:
            progress_callback(10, "快速提取中…")
        try:
            loop = asyncio.get_event_loop()
            cards_per = min(max_cards, max(5, len(text) // 80))
            user_msg = USER_PROMPT_TEMPLATE.format(max_cards=cards_per, text=text.strip())
            tokens = _adaptive_max_tokens(len(text), cards_per)

            raw = await asyncio.wait_for(
                loop.run_in_executor(None, _call_ai_sync, SYSTEM_PROMPT, user_msg, tokens),
                timeout=25,
            )
            cards = _parse_ai_response(raw)
            valid = [c for c in cards if _validate_card(c)]
            if progress_callback:
                progress_callback(90, f"提取完成 {len(valid)} 张")
            stats.elapsed_sec = time.time() - t0
            logger.info(f"Fast path: {len(valid)} cards in {stats.elapsed_sec:.1f}s")
            return valid
        except Exception as e:
            logger.warning(f"Fast path failed ({e}), falling back to chunked mode")

    # ── Standard path: Chunk & deduplicate text ────────────────────────────────
    chunks = _chunk_text(text, max_chars=CHUNK_MAX_CHARS, overlap=CHUNK_OVERLAP)
    stats.total_chunks = len(chunks)

    chunks = _deduplicate_chunks(chunks, threshold=DEDUP_THRESHOLD)
    stats.skipped_chunks = stats.total_chunks - len(chunks)
    stats.total_chunks = len(chunks)

    if not chunks:
        return []

    # ── Step 2: Concurrent AI extraction ──────────────────────────────────────
    all_cards: list[dict] = []
    seen_concepts: set[str] = set()
    semaphore = asyncio.Semaphore(concurrency)
    loop = asyncio.get_event_loop()

    async def _process_chunk(idx: int, chunk: str) -> list[dict]:
        """Process a single chunk with semaphore and timeout."""
        async with semaphore:
            user_msg = USER_PROMPT_TEMPLATE.format(max_cards=PER_CHUNK_CARDS, text=chunk)
            adaptive_tokens = _adaptive_max_tokens(len(chunk), PER_CHUNK_CARDS)

            try:
                raw = await asyncio.wait_for(
                    loop.run_in_executor(
                        None, _call_ai_sync, SYSTEM_PROMPT, user_msg, adaptive_tokens
                    ),
                    timeout=CHUNK_TIMEOUT_SEC,
                )
                cards = _parse_ai_response(raw)
                stats.processed_chunks += 1
                stats.raw_cards += len(cards)
                return cards

            except asyncio.TimeoutError:
                stats.failed_chunks += 1
                stats.errors.append(f"chunk {idx+1}: timeout")
                logger.warning(f"Chunk {idx+1}/{stats.total_chunks} timed out")
                return []

            except RuntimeError as e:
                # Permanent error (auth, quota) — propagate to stop pipeline
                raise

            except Exception as e:
                stats.failed_chunks += 1
                stats.errors.append(f"chunk {idx+1}: {type(e).__name__}")
                logger.warning(f"Chunk {idx+1} failed: {e}")
                return []

    # ── Step 3: Batch processing with progress ────────────────────────────────
    batch_size = concurrency
    n_chunks = len(chunks)

    for batch_start in range(0, n_chunks, batch_size):
        if len(all_cards) >= max_cards:
            break

        batch_end = min(batch_start + batch_size, n_chunks)
        batch = chunks[batch_start:batch_end]

        if progress_callback:
            pct = int(100 * batch_start / n_chunks)
            progress_callback(pct, f"AI 提取第 {batch_start+1}-{batch_end}/{n_chunks} 段…")

        tasks = [_process_chunk(batch_start + i, c) for i, c in enumerate(batch)]
        results = await asyncio.gather(*tasks, return_exceptions=True)

        for result in results:
            # Propagate permanent errors
            if isinstance(result, RuntimeError):
                raise result
            if isinstance(result, Exception):
                continue
            if not isinstance(result, list):
                continue

            for card in result:
                if not _validate_card(card):
                    continue
                stats.valid_cards += 1
                key = card["concept"].strip().lower()
                if key in seen_concepts:
                    stats.deduped_cards += 1
                    continue
                seen_concepts.add(key)
                all_cards.append(card)
                if len(all_cards) >= max_cards:
                    break
            if len(all_cards) >= max_cards:
                break

    # ── Done ──────────────────────────────────────────────────────────────────
    stats.elapsed_sec = time.time() - t0
    logger.info(
        f"Extraction complete: {len(all_cards)} cards from {stats.total_chunks} chunks "
        f"in {stats.elapsed_sec:.1f}s "
        f"(failed={stats.failed_chunks}, deduped={stats.deduped_cards})"
    )

    return all_cards


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 6. SQ3R Fallback
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

def extract_cards_rule_based(text: str) -> list[dict]:
    """SQ3R rule-based extraction. Used when AI is unavailable."""
    from models.memory_algorithm import sq3r_segment, generate_cards_from_sq3r

    sq3r = sq3r_segment(text)
    cards = generate_cards_from_sq3r(sq3r)

    result = []
    for c in cards:
        concept = c.get("hint", "")
        definition = c.get("back", "")
        cloze_front = c.get("front_s2", "")

        blank_answer = ""
        if "_____" in cloze_front and definition:
            parts = cloze_front.split("_____", 1)
            if len(parts) == 2:
                prefix, suffix = parts[0].strip(), parts[1].strip()
                if prefix in definition and suffix and suffix in definition:
                    start = len(prefix)
                    end = definition.find(suffix, start)
                    if end > start:
                        blank_answer = definition[start:end].strip()

        result.append({
            "concept": concept or c.get("front", "").replace("是什么？", "").strip(),
            "definition": definition,
            "cloze": cloze_front,
            "blank_answer": blank_answer,
            "distractors": [],
            "ai_generated": False,
        })

    return result
