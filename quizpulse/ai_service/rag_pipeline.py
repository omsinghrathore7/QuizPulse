from __future__ import annotations

import asyncio
import base64
from collections import OrderedDict
import csv
from dataclasses import dataclass
import hashlib
import io
import math
import os
import re
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple

from docx import Document as DocxDocument
from google import genai
from google.genai import types
import httpx
import openpyxl
from PIL import Image
from pptx import Presentation
from pypdf import PdfReader
import xlrd

EMBEDDING_DIMENSION = 768
MAX_CACHE_ITEMS = 512


@dataclass
class ExtractedPage:
    page_number: int
    text: str


@dataclass
class TextChunk:
    chunk_index: int
    page_number: int
    text: str


@dataclass
class ExtractedDocumentResult:
    file_type: str
    pages: List[ExtractedPage]
    preview_image_data_url: str = ""


def _clean_text(text: str) -> str:
    text = text.replace("\x00", " ")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _extract_legacy_binary_strings(raw_bytes: bytes) -> str:
    """Extracts readable ASCII and UTF-16LE text segments from legacy .doc / .ppt binaries."""
    segments: List[str] = []
    # UTF-16LE text runs (common in MS Word/PowerPoint binary streams)
    for match in re.finditer(rb"(?:[\x20-\x7E\r\n\t]\x00){6,}", raw_bytes):
        try:
            decoded = match.group(0).decode("utf-16-le", errors="ignore").strip()
            if len(decoded) >= 12:
                segments.append(decoded)
        except Exception:  # noqa: BLE001
            pass

    # Fallback ASCII runs if minimal UTF-16 found
    if len("\n".join(segments)) < 80:
        for match in re.finditer(rb"[\x20-\x7E]{12,}", raw_bytes):
            txt = match.group(0).decode("ascii", errors="ignore").strip()
            if any(c.isalpha() for c in txt) and "Microsoft" not in txt[:20]:
                segments.append(txt)

    # Deduplicate consecutive identical segments
    deduped: List[str] = []
    seen = set()
    for seg in segments:
        cleaned = _clean_text(seg)
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            deduped.append(cleaned)
    return "\n".join(deduped)


def _resize_image_to_data_url(raw_bytes: bytes, mime_type: str) -> str:
    """Creates a compact JPEG/PNG preview data URL for image uploads."""
    try:
        img = Image.open(io.BytesIO(raw_bytes))
        img = img.convert("RGB")
        img.thumbnail((800, 800))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=82)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/jpeg;base64,{b64}"
    except Exception:  # noqa: BLE001
        b64 = base64.b64encode(raw_bytes[:200000]).decode("ascii")
        return f"data:{mime_type};base64,{b64}"


def extract_document_pages(
    filename: str,
    raw_bytes: bytes,
    genai_client: Optional[genai.Client] = None,
) -> ExtractedDocumentResult:
    """Extracts structured text from PDF, DOC, DOCX, TXT, MD, CSV, XLS, XLSX, PPT, PPTX, JPG, PNG, WEBP."""
    lower = filename.lower().strip()

    if lower.endswith(".pdf"):
        reader = PdfReader(io.BytesIO(raw_bytes))
        pages: List[ExtractedPage] = []
        for idx, page in enumerate(reader.pages, start=1):
            extracted = _clean_text(page.extract_text() or "")
            if extracted:
                pages.append(ExtractedPage(page_number=idx, text=extracted))
        if not pages:
            raise ValueError(
                "Could not extract readable text from this PDF. If it is a scanned document, upload a JPG/PNG screenshot or searchable PDF."
            )
        return ExtractedDocumentResult(file_type="pdf", pages=pages)

    if lower.endswith(".docx"):
        doc = DocxDocument(io.BytesIO(raw_bytes))
        blocks: List[str] = []
        for p in doc.paragraphs:
            t = p.text.strip()
            if t:
                blocks.append(t)
        for table in doc.tables:
            for row in table.rows:
                cells = [c.text.strip() for c in row.cells if c.text.strip()]
                if cells:
                    blocks.append(" | ".join(cells))
        combined = _clean_text("\n".join(blocks))
        if not combined:
            raise ValueError("The uploaded DOCX file contains no readable text.")
        return ExtractedDocumentResult(
            file_type="docx", pages=[ExtractedPage(page_number=1, text=combined)]
        )

    if lower.endswith(".doc"):
        combined = _clean_text(_extract_legacy_binary_strings(raw_bytes))
        if len(combined) < 20:
            raise ValueError(
                "Could not extract readable text from this legacy .doc binary. Please re-save as .docx or .pdf."
            )
        return ExtractedDocumentResult(
            file_type="doc", pages=[ExtractedPage(page_number=1, text=combined)]
        )

    if lower.endswith(".xlsx"):
        wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), data_only=True, read_only=True)
        pages = []
        for s_idx, sheet_name in enumerate(wb.sheetnames, start=1):
            ws = wb[sheet_name]
            rows_text: List[str] = [f"Sheet: {sheet_name}"]
            headers: List[str] = []
            for r_idx, row in enumerate(ws.iter_rows(values_only=True), start=1):
                vals = [str(v).strip() if v is not None else "" for v in row]
                if not any(vals):
                    continue
                if r_idx == 1:
                    headers = vals
                    rows_text.append("Columns: " + " | ".join(v for v in vals if v))
                else:
                    if headers and any(headers):
                        pairs = [
                            f"{headers[i] or f'Col{i+1}'}: {vals[i]}"
                            for i in range(min(len(vals), len(headers)))
                            if vals[i]
                        ]
                        rows_text.append(" | ".join(pairs))
                    else:
                        rows_text.append(" | ".join(v for v in vals if v))
                if len(rows_text) >= 2500:
                    break
            sheet_str = _clean_text("\n".join(rows_text))
            if len(sheet_str) > 15:
                pages.append(ExtractedPage(page_number=s_idx, text=sheet_str))
        wb.close()
        if not pages:
            raise ValueError("The uploaded XLSX workbook does not contain readable data.")
        return ExtractedDocumentResult(file_type="xlsx", pages=pages)

    if lower.endswith(".xls"):
        wb = xlrd.open_workbook(file_contents=raw_bytes)
        pages = []
        for s_idx in range(wb.nsheets):
            ws = wb.sheet_by_index(s_idx)
            rows_text = [f"Sheet: {ws.name}"]
            headers: List[str] = []
            for r_idx in range(min(ws.nrows, 2500)):
                vals = [str(ws.cell_value(r_idx, c)).strip() for c in range(ws.ncols)]
                if not any(vals):
                    continue
                if r_idx == 0:
                    headers = vals
                    rows_text.append("Columns: " + " | ".join(v for v in vals if v))
                else:
                    if headers and any(headers):
                        pairs = [
                            f"{headers[i] or f'Col{i+1}'}: {vals[i]}"
                            for i in range(min(len(vals), len(headers)))
                            if vals[i]
                        ]
                        rows_text.append(" | ".join(pairs))
                    else:
                        rows_text.append(" | ".join(v for v in vals if v))
            sheet_str = _clean_text("\n".join(rows_text))
            if len(sheet_str) > 15:
                pages.append(ExtractedPage(page_number=s_idx + 1, text=sheet_str))
        if not pages:
            raise ValueError("The uploaded XLS workbook is empty.")
        return ExtractedDocumentResult(file_type="xls", pages=pages)

    if lower.endswith(".csv"):
        decoded = ""
        for enc in ("utf-8-sig", "utf-8", "latin-1"):
            try:
                decoded = raw_bytes.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        reader = csv.reader(io.StringIO(decoded))
        lines: List[str] = []
        headers: List[str] = []
        for r_idx, row in enumerate(reader):
            vals = [c.strip() for c in row]
            if not any(vals):
                continue
            if r_idx == 0:
                headers = vals
                lines.append("Columns: " + " | ".join(v for v in vals if v))
            else:
                if headers:
                    pairs = [
                        f"{headers[i] if i < len(headers) and headers[i] else f'Col{i+1}'}: {vals[i]}"
                        for i in range(len(vals))
                        if vals[i]
                    ]
                    lines.append(" | ".join(pairs))
                else:
                    lines.append(" | ".join(v for v in vals if v))
            if len(lines) >= 3000:
                break
        combined = _clean_text("\n".join(lines))
        if not combined:
            raise ValueError("The uploaded CSV file is empty.")
        return ExtractedDocumentResult(
            file_type="csv", pages=[ExtractedPage(page_number=1, text=combined)]
        )

    if lower.endswith(".pptx"):
        prs = Presentation(io.BytesIO(raw_bytes))
        pages = []
        for s_idx, slide in enumerate(prs.slides, start=1):
            slide_parts: List[str] = [f"Slide {s_idx}"]
            for shape in slide.shapes:
                if shape.has_text_frame:
                    txt = _clean_text(shape.text_frame.text or "")
                    if txt:
                        slide_parts.append(txt)
                if shape.has_table:
                    for row in shape.table.rows:
                        cells = [c.text.strip() for c in row.cells if c.text.strip()]
                        if cells:
                            slide_parts.append(" | ".join(cells))
            if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
                notes = _clean_text(slide.notes_slide.notes_text_frame.text or "")
                if notes:
                    slide_parts.append(f"Speaker Notes: {notes}")
            combined_slide = _clean_text("\n".join(slide_parts))
            if len(combined_slide) > 10:
                pages.append(ExtractedPage(page_number=s_idx, text=combined_slide))
        if not pages:
            raise ValueError("The uploaded PPTX deck contains no readable slide text.")
        return ExtractedDocumentResult(file_type="pptx", pages=pages)

    if lower.endswith(".ppt"):
        combined = _clean_text(_extract_legacy_binary_strings(raw_bytes))
        if len(combined) < 20:
            raise ValueError(
                "Could not extract readable text from this legacy .ppt binary. Please save as .pptx or .pdf."
            )
        return ExtractedDocumentResult(
            file_type="ppt", pages=[ExtractedPage(page_number=1, text=combined)]
        )

    if lower.endswith((".jpg", ".jpeg", ".png", ".webp")):
        mime_type = (
            "image/png"
            if lower.endswith(".png")
            else "image/webp"
            if lower.endswith(".webp")
            else "image/jpeg"
        )
        preview_url = _resize_image_to_data_url(raw_bytes, mime_type)
        description = f"Uploaded Image File: {filename}"
        if genai_client is not None:
            vision_prompt = (
                "Analyze this image thoroughly so a user can ask detailed questions about it later. "
                "Transcribe ALL visible text, formulas, code, table rows, numbers, and diagram labels verbatim, "
                "and concisely summarize charts, objects, or visual concepts shown."
            )
            for model_name in (
                os.environ.get("GEMINI_MODEL", "").strip(),
                "gemini-3.5-flash-lite",
                "gemini-2.5-flash",
            ):
                if not model_name:
                    continue
                try:
                    resp = genai_client.models.generate_content(
                        model=model_name,
                        contents=[
                            types.Part.from_bytes(data=raw_bytes, mime_type=mime_type),
                            vision_prompt,
                        ],
                    )
                    if resp.text and resp.text.strip():
                        description = _clean_text(resp.text)
                        break
                except Exception:  # noqa: BLE001
                    continue

        return ExtractedDocumentResult(
            file_type="image",
            pages=[ExtractedPage(page_number=1, text=description)],
            preview_image_data_url=preview_url,
        )

    if lower.endswith((".txt", ".md", ".json", ".log", ".rtf")):
        decoded = ""
        for enc in ("utf-8-sig", "utf-8", "utf-16", "latin-1"):
            try:
                decoded = raw_bytes.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        combined = _clean_text(decoded)
        if not combined:
            raise ValueError("The uploaded text file is empty.")
        ft = "md" if lower.endswith(".md") else "txt"
        return ExtractedDocumentResult(
            file_type=ft, pages=[ExtractedPage(page_number=1, text=combined)]
        )

    raise ValueError(
        "Unsupported file format. Upload PDF, DOC, DOCX, TXT, MD, CSV, XLS, XLSX, PPT, PPTX, JPG, PNG, or WEBP."
    )


def chunk_document_pages(
    pages: List[ExtractedPage],
    chunk_size: int = 850,
    overlap: int = 150,
) -> List[TextChunk]:
    """Splits extracted pages into overlapping semantic chunks preserving page/slide/sheet numbers."""
    chunks: List[TextChunk] = []
    chunk_index = 0

    for page in pages:
        text = page.text.strip()
        if not text:
            continue

        start = 0
        text_len = len(text)
        while start < text_len:
            end = min(text_len, start + chunk_size)
            if end < text_len:
                window_start = max(start + int(chunk_size * 0.55), start)
                snap = -1
                for sep in ("\n\n", "\n", ". ", "? ", "! ", "; "):
                    pos = text.rfind(sep, window_start, end)
                    if pos > snap:
                        snap = pos + len(sep)
                if snap > start:
                    end = snap

            piece = text[start:end].strip()
            if len(piece) >= 12:
                chunks.append(
                    TextChunk(
                        chunk_index=chunk_index,
                        page_number=page.page_number,
                        text=piece,
                    )
                )
                chunk_index += 1

            if end >= text_len:
                break
            start = max(start + 1, end - overlap)

    return chunks


def _l2_normalize(vec: List[float]) -> List[float]:
    norm = math.sqrt(sum(v * v for v in vec))
    if norm <= 1e-12:
        return vec
    return [float(v / norm) for v in vec]


def _needs_external_web_search(query: str) -> bool:
    q = query.lower()
    patterns = (
        r"\b(latest|today|current|yesterday|recent|breaking news|stock price|weather|live score)\b",
        r"\b(2025|2026|2027)\b",
        r"\bwho is the current\b",
        r"\bsearch (the )?(web|google|internet|online)\b",
    )
    return any(re.search(p, q) for p in patterns)


def _asks_specifically_about_uploaded_docs(query: str) -> bool:
    q = query.lower()
    patterns = (
        r"\b(uploaded|attached|my document|my file|this pdf|this file|this doc|this sheet|in the document|in the pdf|in the slides|summarize the file)\b",
    )
    return any(re.search(p, q) for p in patterns)


class LruEmbeddingCache:
    def __init__(self, max_items: int = MAX_CACHE_ITEMS):
        self._store: OrderedDict[str, List[float]] = OrderedDict()
        self._max_items = max_items

    @staticmethod
    def _key(task_type: str, text: str) -> str:
        return hashlib.sha256(f"{task_type}:{text}".encode("utf-8")).hexdigest()

    def get(self, task_type: str, text: str) -> Optional[List[float]]:
        k = self._key(task_type, text)
        val = self._store.get(k)
        if val is not None:
            self._store.move_to_end(k)
        return val

    def set(self, task_type: str, text: str, vec: List[float]) -> None:
        k = self._key(task_type, text)
        self._store[k] = vec
        self._store.move_to_end(k)
        while len(self._store) > self._max_items:
            self._store.popitem(last=False)

    def __len__(self) -> int:
        return len(self._store)


class RagPipeline:
    def __init__(self) -> None:
        self.cache = LruEmbeddingCache()
        self._client: Optional[genai.Client] = None
        self._client_key: str = ""

    def get_client(self) -> genai.Client:
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not api_key or api_key.startswith("your-"):
            raise RuntimeError("GEMINI_API_KEY is not configured in environment.")
        if self._client is None or self._client_key != api_key:
            self._client = genai.Client(api_key=api_key)
            self._client_key = api_key
        return self._client

    def get_client_optional(self) -> Optional[genai.Client]:
        try:
            return self.get_client()
        except Exception:  # noqa: BLE001
            return None

    def is_configured(self) -> bool:
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        return bool(api_key and not api_key.startswith("your-"))

    def _embed_batch_sync(self, texts: List[str], task_type: str) -> List[List[float]]:
        client = self.get_client()
        model_candidates = [
            os.environ.get("GEMINI_EMBED_MODEL", "").strip(),
            "gemini-embedding-001",
            "text-embedding-004",
        ]
        models_to_try = [
            m
            for i, m in enumerate(model_candidates)
            if m and m not in model_candidates[:i]
        ]

        last_err: Optional[Exception] = None
        for model_name in models_to_try:
            try:
                resp = client.models.embed_content(
                    model=model_name,
                    contents=texts,
                    config=types.EmbedContentConfig(
                        task_type=task_type,
                        output_dimensionality=EMBEDDING_DIMENSION,
                    ),
                )
                embeddings = getattr(resp, "embeddings", None) or []
                vectors: List[List[float]] = []
                for item in embeddings:
                    vals = list(getattr(item, "values", None) or [])
                    vectors.append(_l2_normalize(vals))
                if len(vectors) == len(texts):
                    return vectors
            except Exception as exc:  # noqa: BLE001
                last_err = exc
                continue
        raise RuntimeError(f"Gemini embedding failed: {last_err}")

    async def embed_texts(
        self, texts: List[str], task_type: str = "RETRIEVAL_DOCUMENT"
    ) -> Tuple[List[List[float]], bool]:
        if not texts:
            return [], False

        results: List[Optional[List[float]]] = [None] * len(texts)
        missing_indices: List[int] = []
        missing_texts: List[str] = []
        any_cache_hit = False

        for i, txt in enumerate(texts):
            normalized_txt = txt.strip()
            cached = self.cache.get(task_type, normalized_txt)
            if cached is not None:
                results[i] = cached
                any_cache_hit = True
            else:
                missing_indices.append(i)
                missing_texts.append(normalized_txt)

        if missing_texts:
            batch_size = 32
            for start in range(0, len(missing_texts), batch_size):
                sub_texts = missing_texts[start : start + batch_size]
                sub_indices = missing_indices[start : start + batch_size]
                vectors = await asyncio.to_thread(
                    self._embed_batch_sync, sub_texts, task_type
                )
                for idx_pos, vec in zip(sub_indices, vectors):
                    results[idx_pos] = vec
                    self.cache.set(task_type, texts[idx_pos].strip(), vec)

        return [vec if vec is not None else [] for vec in results], any_cache_hit

    async def stream_smart_assistant(
        self,
        query: str,
        retrieved_chunks: List[Dict[str, Any]],
        chat_history: List[Dict[str, str]],
        has_documents: bool = False,
        document_names: Optional[List[str]] = None,
    ) -> AsyncIterator[Tuple[str, str]]:
        """
        Smart AI + RAG + Web Search streaming router:
        - If relevant retrieved_chunks exist -> 'rag' hybrid mode (grounded + cited + general synthesis)
        - Else if query asks for live web/current info -> 'web' mode (Google Search tool with general fallback)
        - Else -> 'general' ChatGPT-like AI assistant mode (coding, math, writing, Q&A — works with zero documents!)
        """
        client = self.get_client()

        history_lines: List[str] = []
        for msg in chat_history[-10:]:
            role = "User" if msg.get("role") == "user" else "Assistant"
            content = str(msg.get("content", "")).strip()[:1200]
            if content:
                history_lines.append(f"{role}: {content}")
        history_block = "\n".join(history_lines)

        use_rag = len(retrieved_chunks) > 0
        use_web = (not use_rag) and _needs_external_web_search(query)
        doc_specific_miss = (
            (not use_rag)
            and has_documents
            and _asks_specifically_about_uploaded_docs(query)
        )

        if use_rag:
            active_mode = "rag"
            context_lines: List[str] = []
            for idx, ch in enumerate(retrieved_chunks, start=1):
                doc_name = str(ch.get("documentName", "Document"))
                page_num = ch.get("pageNumber", 1)
                chunk_num = int(ch.get("chunkIndex", 0)) + 1
                score = ch.get("score", 0.0)
                snippet = str(ch.get("text", "")).strip()
                context_lines.append(
                    f"[{idx}] Source: {doc_name} (Page/Slide {page_num}, Chunk #{chunk_num}, Match {score:.2f})\n{snippet}"
                )
            context_block = "\n\n---\n\n".join(context_lines)

            system_instruction = (
                "You are QuizPulse Smart AI & Document Assistant (similar to ChatGPT with Document RAG).\n"
                "1. Retrieved Document Context is provided below. Use those document facts as the authoritative source for document-specific details and cite them inline like [filename, Page X, Chunk #Y].\n"
                "2. You may smoothly combine document facts with helpful general explanation, examples, code, or step-by-step clarity when appropriate — while NEVER fabricating facts about what is inside the document.\n"
                "3. Format responses cleanly with Markdown headings, lists, and fenced code blocks where helpful."
            )
            user_prompt = (
                f"Retrieved Document Context:\n{context_block}\n\n"
                + (f"Conversation History:\n{history_block}\n\n" if history_block else "")
                + f"User Question: {query.strip()}"
            )
            temperature = 0.35
        elif doc_specific_miss:
            active_mode = "rag"
            names_str = ", ".join((document_names or [])[:8]) or "your uploaded files"
            system_instruction = (
                "You are QuizPulse Smart AI & Document Assistant.\n"
                f"The user asked specifically about their uploaded documents ({names_str}), "
                "but vector retrieval found no relevant matching passage for this query. "
                "Clearly state that this detail was not found in the uploaded files, avoid fabricating document quotes, "
                "and if useful, offer clear general help or suggest what to check."
            )
            user_prompt = (
                (f"Conversation History:\n{history_block}\n\n" if history_block else "")
                + f"User Question: {query.strip()}"
            )
            temperature = 0.4
        else:
            active_mode = "web" if use_web else "general"
            system_instruction = (
                "You are QuizPulse AI Assistant, a fast, accurate, helpful ChatGPT-style AI assistant.\n"
                "Answer general questions, programming/debugging tasks, math problems, explanations, and creative or educational queries clearly and thoroughly.\n"
                "Use crisp Markdown formatting (headings, bullet lists, tables, and language-tagged fenced code blocks like ```python or ```ts)."
            )
            user_prompt = (
                (f"Conversation History:\n{history_block}\n\n" if history_block else "")
                + f"User Question: {query.strip()}"
            )
            temperature = 0.65

        yield ("mode", active_mode)

        env_rag_model = os.environ.get("RAG_CHAT_MODEL", "").strip()
        env_gemini_model = os.environ.get("GEMINI_MODEL", "").strip()
        model_candidates = [
            env_rag_model,
            env_gemini_model,
            "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite",
            "gemini-2.5-flash",
        ]
        models_to_try = [
            m
            for i, m in enumerate(model_candidates)
            if m and m not in model_candidates[:i]
        ]

        queue: asyncio.Queue[Tuple[str, str]] = asyncio.Queue()
        loop = asyncio.get_running_loop()

        def _run_stream(enable_web_tool: bool) -> Tuple[bool, Optional[Exception], str]:
            last_error: Optional[Exception] = None
            for model_name in models_to_try:
                emitted_any = False
                try:
                    config_kwargs: Dict[str, Any] = {
                        "system_instruction": system_instruction,
                        "temperature": temperature,
                    }
                    if enable_web_tool:
                        config_kwargs["tools"] = [
                            types.Tool(google_search=types.GoogleSearch())
                        ]

                    stream = client.models.generate_content_stream(
                        model=model_name,
                        contents=user_prompt,
                        config=types.GenerateContentConfig(**config_kwargs),
                    )
                    for chunk in stream:
                        txt = getattr(chunk, "text", None) or ""
                        if txt:
                            emitted_any = True
                            loop.call_soon_threadsafe(queue.put_nowait, ("token", txt))
                    return True, None, model_name
                except Exception as exc:  # noqa: BLE001
                    last_error = exc
                    if emitted_any:
                        return True, None, model_name
                    continue
            return False, last_error, ""

        def _run_groq_fallback_stream() -> Tuple[bool, Optional[Exception], str]:
            groq_key = os.environ.get("GROQ_API_KEY", "").strip()
            if not groq_key or groq_key.startswith("your-"):
                raw_openai = os.environ.get("OPENAI_API_KEY", "").strip()
                groq_key = raw_openai if raw_openai.startswith("gsk_") else ""
            if not groq_key:
                return False, None, ""

            groq_model = os.environ.get("GROQ_MODEL", "").strip() or "llama-3.3-70b-versatile"
            emitted_any = False
            try:
                with httpx.stream(
                    "POST",
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {groq_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": groq_model,
                        "stream": True,
                        "temperature": temperature,
                        "messages": [
                            {"role": "system", "content": system_instruction},
                            {"role": "user", "content": user_prompt},
                        ],
                    },
                    timeout=45.0,
                ) as resp:
                    if resp.status_code >= 400:
                        return False, RuntimeError(f"Groq fallback HTTP {resp.status_code}"), ""
                    for line in resp.iter_lines():
                        if not line or not line.startswith("data:"):
                            continue
                        raw = line[5:].strip()
                        if raw == "[DONE]":
                            break
                        try:
                            import json as _json
                            chunk_obj = _json.loads(raw)
                            delta = (
                                chunk_obj.get("choices", [{}])[0]
                                .get("delta", {})
                                .get("content")
                                or ""
                            )
                            if delta:
                                emitted_any = True
                                loop.call_soon_threadsafe(queue.put_nowait, ("token", delta))
                        except Exception:  # noqa: BLE001
                            continue
                return emitted_any, None, f"groq:{groq_model}"
            except Exception as exc:  # noqa: BLE001
                return emitted_any, exc, ""

        def _worker() -> None:
            ok, err, used_model = _run_stream(use_web)
            if not ok and use_web:
                # Fallback cleanly without web search tool if unsupported on key
                loop.call_soon_threadsafe(queue.put_nowait, ("mode", "general"))
                ok, err, used_model = _run_stream(False)

            if not ok:
                groq_ok, groq_err, groq_model = _run_groq_fallback_stream()
                if groq_ok:
                    ok = True
                    used_model = groq_model
                elif groq_err is not None:
                    err = groq_err

            if ok:
                loop.call_soon_threadsafe(queue.put_nowait, ("model", used_model))
            else:
                raw_msg = str(err or "")
                friendly = (
                    "AI models are currently experiencing a temporary high-demand spike. Please retry in a few seconds."
                    if ("503" in raw_msg or "UNAVAILABLE" in raw_msg or "high demand" in raw_msg.lower())
                    else "The AI service encountered a temporary error. Please try again."
                )
                loop.call_soon_threadsafe(queue.put_nowait, ("error", friendly))
            loop.call_soon_threadsafe(queue.put_nowait, ("__end__", ""))

        worker_task = asyncio.create_task(asyncio.to_thread(_worker))
        try:
            while True:
                kind, payload = await queue.get()
                if kind == "__end__":
                    break
                yield (kind, payload)
        finally:
            await worker_task
