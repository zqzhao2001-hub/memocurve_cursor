"""
AI-assisted card generation router.

Architecture:
  ┌─────────────────────────────────────────────────────────────┐
  │  § 1. Schema Definitions                                    │
  │  § 2. Prompt Templates                                      │
  │  § 3. AI Client (singleton, shared with ai_card_extractor)  │
  │  § 4. Response Parsing Utilities                            │
  │  § 5. Rule-based Fallback                                   │
  │  § 6. API Endpoints                                         │
  └─────────────────────────────────────────────────────────────┘
"""
from __future__ import annotations

import json
import logging
import os
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 1. Schema Definitions
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

router = APIRouter(prefix="/ai", tags=["ai"])
logger = logging.getLogger("ai_router")

DifficultyLevel = Literal["simple", "medium", "advanced"]
CardType = Literal["qa", "cloze", "feynman"]


class GenerateBackRequest(BaseModel):
    front: str
    level: DifficultyLevel = "medium"
    card_type: CardType = "qa"
    context: Optional[str] = None


class GenerateBackResponse(BaseModel):
    back: str
    hint: Optional[str] = None
    tags: list[str] = []


class GenerateCardsFromTextRequest(BaseModel):
    text: str
    level: DifficultyLevel = "medium"
    max_cards: int = Field(default=20, ge=1, le=100)
    subject: Optional[str] = None


class GenerateCardsFromTextResponse(BaseModel):
    cards: list[dict]
    total: int


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 2. Prompt Templates
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

SYSTEM_PROMPTS: dict[str, str] = {
    "simple": "记忆教练。为初学者设计卡片。答案≤2句，语言简洁易懂。直接给出答案。",
    "medium": "记忆教练。为中级学习者设计卡片。包含核心概念、关键机制和1-2个示例。适合完形填空或自由回忆。",
    "advanced": "记忆教练。为深度学习者设计费曼技巧卡片。包含本质原理、概念联系、可向外行解释的角度。",
}

GENERATE_BACK_PROMPT = """闪卡正面: {front}
类型: {card_type} | 难度: {level}
{context_section}

返回JSON：{{"back":"答案","hint":"回忆提示(不暴露答案)","tags":["标签1","标签2"]}}

规则：back-{back_instruction}；hint-引导思考方向；tags-2-4个主题标签。"""

BACK_INSTRUCTIONS: dict[str, str] = {
    "qa": "清晰准确地回答问题，包含核心要点",
    "cloze": "提供完整原句，确保填空部分有清晰标注",
    "feynman": "用费曼方式解释：(1)核心原理 (2)类比 (3)可以向别人如何解释",
}

GENERATE_CARDS_PROMPT = """从文本提取知识点，生成{max_cards}张{level_cn}卡片。学科:{subject}

{text}

返回JSON数组：
[{{"front":"问题","back":"答案","hint":"提示","type":"qa|cloze|feynman","tags":["标签"]}}]

要求：每卡一个知识点，{level_instruction}，优先提取核心概念和关键定义。"""

LEVEL_CN: dict[str, str] = {"simple": "初级", "medium": "中级", "advanced": "高级"}
LEVEL_INSTRUCTIONS: dict[str, str] = {
    "simple": "题目简单直接，答案简洁（1-2句）",
    "medium": "包含完形填空和问答，答案包含说明和示例",
    "advanced": "主要使用费曼技巧，答案深入分析原理",
}


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 3. AI Client (singleton)
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

_client_instance: object | None = None
_client_config_hash: str = ""


def _get_ai_client():
    """
    Singleton OpenAI-compatible client. Recreated only when config changes.
    """
    global _client_instance, _client_config_hash

    api_key = os.getenv("AI_API_KEY") or os.getenv("OPENAI_API_KEY", "")
    if not api_key:
        return None

    base_url = os.getenv("AI_BASE_URL", "")
    config_hash = f"{api_key[:8]}:{base_url}"

    if config_hash != _client_config_hash or _client_instance is None:
        try:
            from openai import OpenAI
            raw = base_url or None
            if raw:
                for suffix in ("/chat/completions", "/completions"):
                    if raw.rstrip("/").endswith(suffix):
                        raw = raw.rstrip("/")[: -len(suffix)]
                        break
                raw = raw.rstrip("/")
            _client_instance = OpenAI(api_key=api_key, base_url=raw)
            _client_config_hash = config_hash
        except ImportError:
            return None

    return _client_instance


def _get_model() -> str:
    """Resolve model name from env or auto-detect from base URL."""
    model = os.getenv("AI_MODEL", "").strip()
    if model:
        return model
    base = os.getenv("AI_BASE_URL", "")
    if "deepseek" in base:     return "deepseek-chat"
    if "moonshot" in base:     return "moonshot-v1-8k"
    if "bigmodel" in base or "zhipu" in base: return "glm-4-flash"
    if "siliconflow" in base:  return "Qwen/Qwen3-8B"
    if "dashscope" in base:    return "qwen-turbo"
    if "lingyiwanwu" in base:  return "yi-medium"
    return "gpt-5.5"


async def _call_ai(system: str, user: str, max_tokens: int = 0) -> str:
    """
    Call AI endpoint. Raises ValueError if not configured.
    Uses adaptive max_tokens if not explicitly provided.
    """
    client = _get_ai_client()
    if not client:
        raise ValueError("AI API key not configured (set AI_API_KEY in .env)")

    model = _get_model()
    temperature = float(os.getenv("AI_TEMPERATURE", "0.5"))
    if max_tokens <= 0:
        max_tokens = int(os.getenv("AI_MAX_TOKENS", "1200"))

    base_url = os.getenv("AI_BASE_URL", "")
    supports_json = not any(
        x in base_url for x in ("moonshot", "bigmodel", "siliconflow", "lingyiwanwu")
    )

    kwargs: dict = dict(
        model=model,
        messages=[
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        temperature=temperature,
        max_tokens=max_tokens,
    )
    if supports_json:
        kwargs["response_format"] = {"type": "json_object"}

    response = client.chat.completions.create(**kwargs)
    content = response.choices[0].message.content or "{}"

    if not content.strip():
        raise ValueError("Empty response from AI")
    return content


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 4. Response Parsing Utilities
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

def _strip_markdown_fences(raw: str) -> str:
    """Remove ```json ... ``` wrapping if present."""
    raw = raw.strip()
    if raw.startswith("```"):
        raw = raw.removeprefix("```json").removeprefix("```")
    if raw.endswith("```"):
        raw = raw.removesuffix("```")
    return raw.strip()


def _safe_parse_json(raw: str) -> dict | list | None:
    """Parse JSON with fallback for common AI quirks."""
    raw = _strip_markdown_fences(raw)
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        pass

    # Try to find a JSON object or array
    import re
    for pattern in (r'\{.*\}', r'\[.*\]'):
        match = re.search(pattern, raw, re.DOTALL)
        if match:
            try:
                return json.loads(match.group())
            except json.JSONDecodeError:
                continue

    logger.warning(f"Failed to parse AI JSON response ({len(raw)} chars)")
    return None


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 5. Rule-based Fallback
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

def _rule_based_back(front: str, level: DifficultyLevel, card_type: CardType) -> dict:
    """Simple rule-based answer when AI is unavailable."""
    if card_type == "cloze":
        words = front.replace("_____", "").split()
        return {
            "back": " ".join(words),
            "hint": f"思考：{words[0] if words else '...'}",
            "tags": [],
        }
    if card_type == "feynman":
        return {
            "back": f"（费曼技巧）请用自己的语言解释：{front}\n\n参考要点：核心定义 → 举例说明 → 类比解释",
            "hint": "如果你能向别人讲清楚，说明你真正理解了",
            "tags": [],
        }
    return {
        "back": f"（请根据学习材料填写答案）\n\n问题：{front}",
        "hint": "回忆学习材料中的相关段落",
        "tags": [],
    }


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# § 6. API Endpoints
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

@router.post("/generate-back", response_model=GenerateBackResponse)
async def generate_back(body: GenerateBackRequest):
    """Generate the back (answer) of a flashcard from its front."""
    context_section = f"上下文：{body.context}" if body.context else ""

    prompt = GENERATE_BACK_PROMPT.format(
        front=body.front,
        card_type=body.card_type,
        level=body.level,
        context_section=context_section,
        back_instruction=BACK_INSTRUCTIONS[body.card_type],
    )

    try:
        raw = await _call_ai(SYSTEM_PROMPTS[body.level], prompt)
        data = _safe_parse_json(raw)
        if isinstance(data, dict):
            return GenerateBackResponse(
                back=data.get("back", ""),
                hint=data.get("hint"),
                tags=data.get("tags", []),
            )
        raise ValueError("Unexpected response format")
    except Exception as e:
        logger.warning(f"generate-back AI failed ({e}), using fallback")
        result = _rule_based_back(body.front, body.level, body.card_type)
        return GenerateBackResponse(**result)


@router.post("/generate-cards", response_model=GenerateCardsFromTextResponse)
async def generate_cards_from_text(body: GenerateCardsFromTextRequest):
    """Generate flashcards from a block of text using AI."""
    text = body.text.strip()
    if len(text) < 50:
        raise HTTPException(status_code=400, detail="文本太短，请提供更多内容")

    # Adaptive truncation based on text length
    max_input = min(6000, max(2000, len(text)))
    truncated_text = text[:max_input]

    prompt = GENERATE_CARDS_PROMPT.format(
        max_cards=body.max_cards,
        level_cn=LEVEL_CN[body.level],
        subject=body.subject or "通用",
        text=truncated_text,
        level_instruction=LEVEL_INSTRUCTIONS[body.level],
    )

    # Adaptive output tokens: ~120 tokens per card
    output_tokens = min(4096, body.max_cards * 120 + 100)

    try:
        raw = await _call_ai(SYSTEM_PROMPTS[body.level], prompt, max_tokens=output_tokens)
        data = _safe_parse_json(raw)
        if isinstance(data, list):
            cards = data
        elif isinstance(data, dict):
            cards = data.get("cards", [])
        else:
            raise ValueError("Unexpected response format")
        return GenerateCardsFromTextResponse(cards=cards[:body.max_cards], total=len(cards))
    except Exception as e:
        logger.warning(f"generate-cards AI failed ({e}), using SQ3R fallback")
        from models.memory_algorithm import sq3r_segment, generate_cards_from_sq3r
        sq3r = sq3r_segment(body.text)
        cards = generate_cards_from_sq3r(sq3r, body.level)
        return GenerateCardsFromTextResponse(cards=cards[:body.max_cards], total=len(cards))


@router.get("/health")
async def ai_health():
    """Check AI API status and effective configuration."""
    has_key = bool(os.getenv("AI_API_KEY") or os.getenv("OPENAI_API_KEY"))
    client = _get_ai_client()
    effective_base = str(client.base_url).rstrip("/") if client else "https://api.openai.com/v1"
    model = _get_model()
    return {
        "configured": has_key,
        "effective_base_url": effective_base,
        "model": model,
        "fallback": "rule-based SQ3R",
        "status": "ready" if has_key else "fallback_only",
    }
