from __future__ import annotations

import asyncio
from collections import OrderedDict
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
from pypdf import PdfReader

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


def _clean_text(text: str) -> str:
    text = text.replace("\x00", " ")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def extract_document_pages(filename: str, raw_bytes: bytes) -> Tuple[str, List[ExtractedPage]]:
    """Extracts page-structured text from PDF, DOCX, and TXT uploads."""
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
                "Could not extract readable text from this PDF. Please upload a text-based PDF (not a scanned image-only file)."
            )
        return "pdf", pages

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
            raise ValueError("The uploaded DOCX document does not contain readable text.")
        return "docx", [ExtractedPage(page_number=1, text=combined)]

    if lower.endswith(".txt"):
        decoded = ""
        for enc in ("utf-8-sig", "utf-8", "utf-16", "latin-1"):
            try:
                decoded = raw_bytes.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        combined = _clean_text(decoded)
        if not combined:
            raise ValueError("The uploaded TXT file is empty.")
        return "txt", [ExtractedPage(page_number=1, text=combined)]

    raise ValueError("Unsupported file format. Upload PDF, DOCX, or TXT files only.")


def chunk_document_pages(
    pages: List[ExtractedPage],
    chunk_size: int = 850,
    overlap: int = 150,
) -> List[TextChunk]:
    """Splits extracted pages into overlapping semantic chunks preserving page numbers."""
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
                # Prefer snapping to sentence or newline boundary inside the trailing 220 chars
                window_start = max(start + int(chunk_size * 0.55), start)
                snap = -1
                for sep in ("\n\n", "\n", ". ", "? ", "! ", "; "):
                    pos = text.rfind(sep, window_start, end)
                    if pos > snap:
                        snap = pos + len(sep)
                if snap > start:
                    end = snap

            piece = text[start:end].strip()
            if len(piece) >= 20:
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
            next_start = max(start + 1, end - overlap)
            start = next_start

    return chunks


def _l2_normalize(vec: List[float]) -> List[float]:
    norm = math.sqrt(sum(v * v for v in vec))
    if norm <= 1e-12:
        return vec
    return [float(v / norm) for v in vec]


class LruEmbeddingCache:
    def __init__(self, max_items: int = MAX_CACHE_ITEMS):
        self._store: OrderedDict[str, List[float]] = OrderedDict()
        self._max_items = max_items

    @staticmethod
    def _key(task_type: str, text: str) -> str:
        digest = hashlib.sha256(f"{task_type}:{text}".encode("utf-8")).hexdigest()
        return digest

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

    def _get_client(self) -> genai.Client:
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not api_key or api_key.startswith("your-"):
            raise RuntimeError("GEMINI_API_KEY is not configured in environment.")
        if self._client is None or self._client_key != api_key:
            self._client = genai.Client(api_key=api_key)
            self._client_key = api_key
        return self._client

    def is_configured(self) -> bool:
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        return bool(api_key and not api_key.startswith("your-"))

    def _embed_batch_sync(
        self, texts: List[str], task_type: str
    ) -> List[List[float]]:
        client = self._get_client()
        model_candidates = [
            os.environ.get("GEMINI_EMBED_MODEL", "").strip(),
            "gemini-embedding-001",
            "text-embedding-004",
        ]
        models_to_try = [m for i, m in enumerate(model_candidates) if m and m not in model_candidates[:i]]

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

        final_vectors = [vec if vec is not None else [] for vec in results]
        return final_vectors, any_cache_hit

    async def stream_grounded_answer(
        self,
        query: str,
        retrieved_chunks: List[Dict[str, Any]],
        chat_history: List[Dict[str, str]],
    ) -> AsyncIterator[Tuple[str, str]]:
        """Yields ('token', text) | ('model', model_name) | ('error', msg)."""
        if not retrieved_chunks:
            yield (
                "token",
                "I could not find relevant information in your uploaded documents to answer that question. "
                "Please upload a matching PDF, DOCX, or TXT document or rephrase your query.",
            )
            yield ("model", "grounded-guard")
            return

        client = self._get_client()

        context_lines: List[str] = []
        for idx, ch in enumerate(retrieved_chunks, start=1):
            doc_name = str(ch.get("documentName", "Document"))
            page_num = ch.get("pageNumber", 1)
            chunk_num = int(ch.get("chunkIndex", 0)) + 1
            score = ch.get("score", 0.0)
            snippet = str(ch.get("text", "")).strip()
            context_lines.append(
                f"[{idx}] Source: {doc_name} (Page {page_num}, Chunk #{chunk_num}, Relevance {score:.2f})\n{snippet}"
            )
        context_block = "\n\n---\n\n".join(context_lines)

        history_lines: List[str] = []
        for msg in chat_history[-6:]:
            role = "User" if msg.get("role") == "user" else "Assistant"
            content = str(msg.get("content", "")).strip()[:600]
            if content:
                history_lines.append(f"{role}: {content}")
        history_block = "\n".join(history_lines)

        system_instruction = (
            "You are QuizPulse Document RAG Assistant. Follow these strict rules:\n"
            "1. Answer ONLY using facts explicitly stated in the Retrieved Context snippets provided below.\n"
            "2. NEVER invent, extrapolate, or pull outside facts from general training memory.\n"
            "3. If the Retrieved Context does not contain enough information to answer the question reliably, "
            "explicitly say: \"I could not find this information in your uploaded documents.\" and briefly state what the available sources cover.\n"
            "4. Cite supporting sources inline using brackets like [filename, Page X, Chunk #Y].\n"
            "5. Keep answers clear, well-structured, concise, and helpful."
        )

        user_prompt = (
            f"Retrieved Context:\n{context_block}\n\n"
            + (f"Recent Conversation History:\n{history_block}\n\n" if history_block else "")
            + f"User Question: {query.strip()}"
        )

        env_rag_model = os.environ.get("RAG_CHAT_MODEL", "").strip()
        env_gemini_model = os.environ.get("GEMINI_MODEL", "").strip()
        model_candidates = [
            env_rag_model,
            env_gemini_model,
            "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite",
            "gemini-2.5-flash",
        ]
        models_to_try = [m for i, m in enumerate(model_candidates) if m and m not in model_candidates[:i]]

        queue: asyncio.Queue[Tuple[str, str]] = asyncio.Queue()
        loop = asyncio.get_running_loop()

        def _worker() -> None:
            last_error: Optional[Exception] = None
            for model_name in models_to_try:
                emitted_any = False
                try:
                    stream = client.models.generate_content_stream(
                        model=model_name,
                        contents=user_prompt,
                        config=types.GenerateContentConfig(
                            system_instruction=system_instruction,
                            temperature=0.2,
                        ),
                    )
                    for chunk in stream:
                        txt = getattr(chunk, "text", None) or ""
                        if txt:
                            emitted_any = True
                            loop.call_soon_threadsafe(queue.put_nowait, ("token", txt))
                    loop.call_soon_threadsafe(queue.put_nowait, ("model", model_name))
                    loop.call_soon_threadsafe(queue.put_nowait, ("__end__", ""))
                    return
                except Exception as exc:  # noqa: BLE001
                    last_error = exc
                    if emitted_any:
                        break
                    continue
            loop.call_soon_threadsafe(
                queue.put_nowait,
                ("error", f"Gemini streaming failed: {last_error}"),
            )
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
