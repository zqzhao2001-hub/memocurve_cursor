"""
Knowledge Chunking Service — AI-powered semantic text segmentation.

Provides:
  - Semantic chunking: split text by logical paragraphs & keyword density
  - Memory-cue title generation for each chunk
  - Keyword extraction for cloze mode
  - Mind map structure generation
"""
import os
import json
import logging
import re
from dataclasses import dataclass, field, asdict
from typing import Optional

logger = logging.getLogger(__name__)


@dataclass
class KnowledgeChunk:
    """A semantically coherent knowledge block."""
    id: str
    index: int
    title: str              # AI-generated memory-cue title
    content: str            # full text of the chunk
    keywords: list[str]     # core keywords for cloze mode
    summary: str = ""       # one-line summary
    parent_id: Optional[str] = None  # for hierarchical structure


@dataclass
class ChunkResult:
    """Result of chunking a document."""
    source_title: str
    total_chunks: int
    chunks: list[KnowledgeChunk] = field(default_factory=list)
    outline: list[dict] = field(default_factory=list)  # mind map structure


def _get_ai_client():
    """Get configured OpenAI-compatible client."""
    api_key = os.getenv("AI_API_KEY") or os.getenv("OPENAI_API_KEY", "")
    if not api_key:
        return None, ""
    base_url = os.getenv("AI_BASE_URL", "")
    model = os.getenv("AI_MODEL", "gpt-5.5")

    from openai import OpenAI
    raw = base_url or None
    if raw:
        for suffix in ("/chat/completions", "/completions"):
            if raw.rstrip("/").endswith(suffix):
                raw = raw.rstrip("/")[: -len(suffix)]
                break
        raw = raw.rstrip("/")
    return OpenAI(api_key=api_key, base_url=raw), model


async def chunk_text_semantically(
    text: str,
    subject: str = "",
    max_chunks: int = 20,
) -> ChunkResult:
    """
    Use AI to semantically segment text into knowledge blocks.
    Each block gets a memory-cue title and extracted keywords.
    """
    client, model = _get_ai_client()
    if not client:
        raise RuntimeError("AI not configured")

    # Truncate very long text
    if len(text) > 15000:
        text = text[:15000]

    prompt = f"""你是一位知识结构化专家。请将以下文本按语义逻辑切割成知识块。

要求：
1. 按逻辑段落、概念边界划分，每块应该是一个完整的知识点
2. 为每个知识块生成一个"记忆线索标题"（简短、便于回忆的标题）
3. 提取每个块中的3-5个核心关键词（用于挖空背诵）
4. 生成一句话摘要
5. 最多切分 {max_chunks} 个块

学科/主题：{subject or '通用'}

输出严格JSON格式：
{{
  "chunks": [
    {{
      "title": "记忆线索标题",
      "content": "原文内容（保持原文不要改写）",
      "keywords": ["关键词1", "关键词2", "关键词3"],
      "summary": "一句话摘要"
    }}
  ],
  "outline": [
    {{"title": "大标题", "children": ["子标题1", "子标题2"]}}
  ]
}}

文本内容：
{text}"""

    try:
        resp = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": "你是知识结构化AI，输出严格JSON。"},
                {"role": "user", "content": prompt},
            ],
            temperature=0.3,
            max_tokens=4000,
        )
        raw_content = resp.choices[0].message.content or ""
        data = _parse_json(raw_content)
    except Exception as e:
        logger.error(f"AI chunking failed: {e}")
        # Fallback: simple paragraph-based chunking
        return _fallback_chunk(text, subject)

    chunks = []
    for i, item in enumerate(data.get("chunks", [])):
        chunks.append(KnowledgeChunk(
            id=f"chunk_{i}",
            index=i,
            title=item.get("title", f"知识块 {i+1}"),
            content=item.get("content", ""),
            keywords=item.get("keywords", []),
            summary=item.get("summary", ""),
        ))

    outline = data.get("outline", [])

    return ChunkResult(
        source_title=subject or "未命名文档",
        total_chunks=len(chunks),
        chunks=chunks,
        outline=outline,
    )


def generate_cloze_from_chunk(chunk: KnowledgeChunk) -> str:
    """Generate cloze text by blanking out keywords."""
    text = chunk.content
    for kw in chunk.keywords:
        text = text.replace(kw, "______", 1)
    return text


async def generate_mindmap(text: str, subject: str = "") -> dict:
    """Generate a mind map structure from text."""
    client, model = _get_ai_client()
    if not client:
        raise RuntimeError("AI not configured")

    if len(text) > 10000:
        text = text[:10000]

    prompt = f"""根据以下文本生成思维导图结构。

要求：
1. 提取核心主题作为中心节点
2. 分出3-6个主要分支
3. 每个分支下可有2-4个子节点
4. 节点文字简短（不超过15字）

输出JSON格式：
{{
  "center": "中心主题",
  "branches": [
    {{
      "label": "分支名",
      "children": ["子节点1", "子节点2"]
    }}
  ]
}}

学科：{subject or '通用'}
文本：{text}"""

    try:
        resp = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": "输出严格JSON格式的思维导图结构。"},
                {"role": "user", "content": prompt},
            ],
            temperature=0.3,
            max_tokens=1500,
        )
        return _parse_json(resp.choices[0].message.content or "")
    except Exception as e:
        logger.error(f"Mindmap generation failed: {e}")
        return {"center": subject or "主题", "branches": []}


async def ai_quiz_from_chunks(chunks: list[KnowledgeChunk], count: int = 5) -> list[dict]:
    """Generate quiz questions from knowledge chunks."""
    client, model = _get_ai_client()
    if not client:
        raise RuntimeError("AI not configured")

    combined = "\n\n".join(f"[{c.title}] {c.content}" for c in chunks[:10])
    if len(combined) > 8000:
        combined = combined[:8000]

    prompt = f"""根据以下知识内容，生成 {count} 道检测题。

题型混合：选择题、填空题、判断题。
输出JSON数组：
[
  {{
    "type": "choice|fill|judge",
    "question": "题目",
    "options": ["A选项", "B选项", "C选项", "D选项"],
    "answer": "正确答案",
    "explanation": "解析",
    "related_chunk": "相关知识块标题"
  }}
]

内容：
{combined}"""

    try:
        resp = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": "你是出题专家，输出严格JSON数组。"},
                {"role": "user", "content": prompt},
            ],
            temperature=0.5,
            max_tokens=2500,
        )
        result = _parse_json(resp.choices[0].message.content or "")
        if isinstance(result, list):
            return result
        return result.get("questions", result.get("quiz", []))
    except Exception as e:
        logger.error(f"Quiz generation failed: {e}")
        return []


def _parse_json(text: str) -> dict | list:
    """Robustly parse JSON from AI response."""
    text = text.strip()
    # Remove markdown fences
    if text.startswith("```"):
        text = re.sub(r"^```\w*\n?", "", text)
        text = re.sub(r"\n?```$", "", text)
    text = text.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        # Try to find JSON in the text
        match = re.search(r'[\[{]', text)
        if match:
            text = text[match.start():]
        # Try to fix truncated JSON
        for end in ("}", "]", "}]", "]}"):
            try:
                return json.loads(text + end)
            except:
                continue
    return {"chunks": [], "outline": []}


def _fallback_chunk(text: str, subject: str) -> ChunkResult:
    """Simple paragraph-based fallback when AI fails."""
    paragraphs = [p.strip() for p in text.split("\n\n") if len(p.strip()) > 30]
    if not paragraphs:
        paragraphs = [p.strip() for p in text.split("\n") if len(p.strip()) > 20]

    chunks = []
    for i, para in enumerate(paragraphs[:20]):
        words = re.findall(r'[\u4e00-\u9fff]{2,4}', para)
        keywords = list(set(words))[:5]
        chunks.append(KnowledgeChunk(
            id=f"chunk_{i}",
            index=i,
            title=para[:20] + "…" if len(para) > 20 else para,
            content=para,
            keywords=keywords,
            summary=para[:50],
        ))

    return ChunkResult(
        source_title=subject or "未命名文档",
        total_chunks=len(chunks),
        chunks=chunks,
        outline=[],
    )


async def evaluate_recitation(original: str, recited: str) -> dict:
    """
    AI-supervised recitation: compare user's recited text against original,
    identify errors, missing points, and hesitations.
    """
    client, model = _get_ai_client()
    if not client:
        return {"score": 0, "feedback": "AI未配置", "errors": [], "missing": []}

    prompt = f"""你是背诵检测AI。比较用户的背诵内容与原文，分析：

原文：
{original[:3000]}

用户背诵：
{recited[:3000]}

输出JSON：
{{
  "score": 0-100的得分,
  "feedback": "总体评价（简洁）",
  "errors": ["错误1", "错误2"],
  "missing": ["遗漏的关键信息1", "遗漏2"],
  "weak_points": ["薄弱知识点1", "薄弱知识点2"]
}}"""

    try:
        resp = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": "输出严格JSON。"},
                {"role": "user", "content": prompt},
            ],
            temperature=0.3,
            max_tokens=1000,
        )
        return _parse_json(resp.choices[0].message.content or "")
    except Exception as e:
        logger.error(f"Recitation evaluation failed: {e}")
        return {"score": 0, "feedback": f"评估失败: {e}", "errors": [], "missing": []}
