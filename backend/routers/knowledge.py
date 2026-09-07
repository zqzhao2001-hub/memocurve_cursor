"""
Knowledge router — semantic chunking, cloze, mindmap, quiz endpoints.
"""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Optional
from dataclasses import asdict

from services.knowledge_chunker import (
    chunk_text_semantically,
    generate_cloze_from_chunk,
    generate_mindmap,
    ai_quiz_from_chunks,
    evaluate_recitation,
    KnowledgeChunk,
)

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


class ChunkRequest(BaseModel):
    text: str
    subject: str = ""
    max_chunks: int = 20


class MindmapRequest(BaseModel):
    text: str
    subject: str = ""


class QuizRequest(BaseModel):
    chunks: list[dict]
    count: int = 5


class ClozeRequest(BaseModel):
    content: str
    keywords: list[str]


@router.post("/chunk")
async def chunk_document(body: ChunkRequest):
    """Semantically chunk text into knowledge blocks with titles & keywords."""
    if len(body.text.strip()) < 20:
        raise HTTPException(400, "文本内容过短")
    result = await chunk_text_semantically(body.text, body.subject, body.max_chunks)
    return {
        "source_title": result.source_title,
        "total_chunks": result.total_chunks,
        "chunks": [asdict(c) for c in result.chunks],
        "outline": result.outline,
    }


@router.post("/cloze")
async def generate_cloze(body: ClozeRequest):
    """Generate cloze text by blanking keywords."""
    chunk = KnowledgeChunk(
        id="temp", index=0, title="", content=body.content, keywords=body.keywords
    )
    return {"cloze_text": generate_cloze_from_chunk(chunk)}


@router.post("/mindmap")
async def create_mindmap(body: MindmapRequest):
    """Generate mind map structure from text."""
    if len(body.text.strip()) < 20:
        raise HTTPException(400, "文本内容过短")
    result = await generate_mindmap(body.text, body.subject)
    return result


@router.post("/quiz")
async def generate_quiz(body: QuizRequest):
    """Generate quiz questions from knowledge chunks."""
    chunks = [
        KnowledgeChunk(
            id=c.get("id", f"c_{i}"),
            index=i,
            title=c.get("title", ""),
            content=c.get("content", ""),
            keywords=c.get("keywords", []),
        )
        for i, c in enumerate(body.chunks)
    ]
    questions = await ai_quiz_from_chunks(chunks, body.count)
    return {"questions": questions}


class RecitationRequest(BaseModel):
    original: str
    recited: str


@router.post("/evaluate-recitation")
async def evaluate_recitation_endpoint(body: RecitationRequest):
    """AI-supervised recitation: score and identify weak points."""
    if len(body.original.strip()) < 10:
        raise HTTPException(400, "原文内容过短")
    result = await evaluate_recitation(body.original, body.recited)
    return result
