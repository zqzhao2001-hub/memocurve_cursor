"""
File parsing service — handles PDF, DOCX, TXT, and image uploads.
Extracts raw text, then feeds through SQ3R segmenter.
"""
import io
import os
from pathlib import Path
from typing import Optional


async def parse_file(file_path: str, mime_type: str) -> str:
    """
    Dispatch to the appropriate parser based on MIME type.
    Returns raw extracted text.
    """
    ext = Path(file_path).suffix.lower()
    if mime_type == "application/pdf" or ext == ".pdf":
        return await parse_pdf(file_path)
    elif mime_type in (
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ) or ext in (".doc", ".docx"):
        return await parse_docx(file_path)
    elif mime_type == "text/plain" or ext == ".txt":
        return await parse_txt(file_path)
    elif mime_type.startswith("image/") or ext in (".jpg", ".jpeg", ".png", ".webp"):
        return await parse_image(file_path)
    else:
        raise ValueError(f"Unsupported file type: {mime_type}")


async def parse_pdf(file_path: str) -> str:
    """Extract text from PDF using PyMuPDF."""
    try:
        import fitz  # PyMuPDF
        doc = fitz.open(file_path)
        text_parts = []
        for page in doc:
            text_parts.append(page.get_text("text"))
        doc.close()
        return "\n\n".join(text_parts)
    except ImportError:
        return "[PDF 解析需要 PyMuPDF 库: pip install pymupdf]"
    except Exception as e:
        raise RuntimeError(f"PDF 解析失败: {e}")


async def parse_docx(file_path: str) -> str:
    """Extract text from Word .docx file."""
    try:
        from docx import Document
        doc = Document(file_path)
        paragraphs = [para.text for para in doc.paragraphs if para.text.strip()]
        # Also extract table content
        for table in doc.tables:
            for row in table.rows:
                for cell in row.cells:
                    if cell.text.strip():
                        paragraphs.append(cell.text)
        return "\n\n".join(paragraphs)
    except ImportError:
        return "[DOCX 解析需要 python-docx 库: pip install python-docx]"
    except Exception as e:
        raise RuntimeError(f"DOCX 解析失败: {e}")


async def parse_txt(file_path: str) -> str:
    """Read plain text file with encoding detection."""
    encodings = ["utf-8", "utf-8-sig", "gbk", "gb2312", "latin-1"]
    for enc in encodings:
        try:
            with open(file_path, "r", encoding=enc) as f:
                return f.read()
        except UnicodeDecodeError:
            continue
    raise RuntimeError("无法检测文件编码，请确保文件为 UTF-8 格式")


async def parse_image(file_path: str) -> str:
    """
    Extract text/knowledge from image using AI Vision API.
    Falls back to local OCR (pytesseract) if available.
    """
    # Strategy 1: Use AI Vision to describe and extract content from the image
    try:
        text = await _parse_image_with_ai_vision(file_path)
        if text and len(text.strip()) > 20:
            return text
    except Exception:
        pass

    # Strategy 2: Fall back to local OCR
    try:
        import pytesseract
        from PIL import Image
        img = Image.open(file_path)
        text = pytesseract.image_to_string(img, lang="chi_sim+eng")
        if text.strip():
            return text
    except ImportError:
        pass
    except Exception as e:
        raise RuntimeError(f"图片解析失败: {e}")

    return "[无法解析图片内容，请确保图片清晰且包含文字]"


async def _parse_image_with_ai_vision(file_path: str) -> str:
    """Use AI Vision API to extract knowledge from image."""
    import base64

    api_key = os.getenv("AI_API_KEY") or os.getenv("OPENAI_API_KEY", "")
    if not api_key:
        raise RuntimeError("AI not configured")

    base_url = os.getenv("AI_BASE_URL", "")
    # Vision model priority: AI_VISION_MODEL > AI_MODEL
    model = os.getenv("AI_VISION_MODEL", "").strip() or os.getenv("AI_MODEL", "gpt-5.5")

    # Read and encode image as base64
    with open(file_path, "rb") as f:
        img_data = base64.b64encode(f.read()).decode("utf-8")

    # Determine mime type
    ext = Path(file_path).suffix.lower()
    mime_map = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
    mime = mime_map.get(ext, "image/png")

    from openai import OpenAI

    # Build client
    raw_url = base_url or None
    if raw_url:
        for suffix in ("/chat/completions", "/completions"):
            if raw_url.rstrip("/").endswith(suffix):
                raw_url = raw_url.rstrip("/")[: -len(suffix)]
                break
        raw_url = raw_url.rstrip("/")

    client = OpenAI(api_key=api_key, base_url=raw_url)

    response = client.chat.completions.create(
        model=model,
        messages=[
            {
                "role": "system",
                "content": "你是知识提取助手。请仔细阅读图片中的内容，提取所有可学习的知识点、概念、定义和重点内容。以结构化文本形式输出，使用中文。"
            },
            {
                "role": "user",
                "content": [
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:{mime};base64,{img_data}"}
                    },
                    {
                        "type": "text",
                        "text": "请提取此图片中的所有知识点和核心内容，按条目列出。"
                    }
                ]
            }
        ],
        max_tokens=2000,
        temperature=0.3,
    )

    return response.choices[0].message.content or ""


def estimate_card_count(text: str) -> int:
    """Rough estimate of cards that can be generated from text."""
    word_count = len(text.split())
    sentences = text.count('.') + text.count('。') + text.count('?') + text.count('？')
    # Each ~50 words or 3 sentences ≈ 1 card
    from_words = word_count // 50
    from_sentences = sentences // 3
    return max(5, min(200, (from_words + from_sentences) // 2))
