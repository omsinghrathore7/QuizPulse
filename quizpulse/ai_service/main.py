from __future__ import annotations

import json
import os
from typing import Any, Dict, List

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from rag_pipeline import (
    EMBEDDING_DIMENSION,
    RagPipeline,
    chunk_document_pages,
    extract_document_pages,
)

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"))

MAX_FILE_BYTES = 20 * 1024 * 1024  # 20 MB

app = FastAPI(
    title="QuizPulse Smart AI + RAG Service",
    version="2.0.0",
    description="Universal file ingestion (PDF/DOC/DOCX/TXT/XLS/XLSX/CSV/PPT/PPTX/JPG/PNG), embeddings, and Smart AI/RAG streaming",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

rag = RagPipeline()


class EmbedRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=8000)
    task_type: str = Field(default="RETRIEVAL_QUERY")


class RetrievedChunkPayload(BaseModel):
    documentId: str = ""
    documentName: str
    chunkIndex: int = 0
    pageNumber: int = 1
    score: float = 0.0
    text: str


class ChatMessageItem(BaseModel):
    role: str
    content: str


class ChatStreamRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=4000)
    retrievedChunks: List[RetrievedChunkPayload] = Field(default_factory=list)
    chatHistory: List[ChatMessageItem] = Field(default_factory=list)
    hasDocuments: bool = False
    documentNames: List[str] = Field(default_factory=list)


@app.get("/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "quizpulse-smart-rag-ai",
        "geminiConfigured": rag.is_configured(),
        "embeddingDimension": EMBEDDING_DIMENSION,
        "cachedEmbeddings": len(rag.cache),
    }


@app.post("/ingest")
async def ingest_document(
    file: UploadFile = File(...),
    chunk_size: int = Form(default=850),
    overlap: int = Form(default=150),
) -> Dict[str, Any]:
    filename = (file.filename or "").strip()
    if not filename:
        raise HTTPException(status_code=400, detail="Missing filename.")

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(raw_bytes) > MAX_FILE_BYTES:
        raise HTTPException(
            status_code=413, detail="Uploaded file exceeds 20 MB size limit."
        )

    try:
        extracted = extract_document_pages(
            filename, raw_bytes, genai_client=rag.get_client_optional()
        )
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err

    chunks = chunk_document_pages(
        extracted.pages,
        chunk_size=max(300, min(1800, chunk_size)),
        overlap=max(40, min(400, overlap)),
    )
    if not chunks:
        raise HTTPException(
            status_code=400,
            detail="Document did not produce any indexable text chunks.",
        )

    try:
        vectors, _ = await rag.embed_texts(
            [c.text for c in chunks], task_type="RETRIEVAL_DOCUMENT"
        )
    except Exception as err:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(err)) from err

    total_chars = sum(len(p.text) for p in extracted.pages)
    preview_text = "\n\n".join(p.text for p in extracted.pages)[:4500]

    serialized_chunks = [
        {
            "chunkIndex": chunk.chunk_index,
            "pageNumber": chunk.page_number,
            "text": chunk.text,
            "embedding": vectors[idx],
        }
        for idx, chunk in enumerate(chunks)
    ]

    return {
        "filename": filename,
        "fileType": extracted.file_type,
        "sizeBytes": len(raw_bytes),
        "pageCount": len(extracted.pages),
        "chunkCount": len(serialized_chunks),
        "totalChars": total_chars,
        "vectorDimensions": EMBEDDING_DIMENSION,
        "previewText": preview_text,
        "previewImageDataUrl": extracted.preview_image_data_url,
        "chunks": serialized_chunks,
    }


@app.post("/embed")
async def embed_query(payload: EmbedRequest) -> Dict[str, Any]:
    try:
        vectors, cached = await rag.embed_texts(
            [payload.text], task_type=payload.task_type
        )
    except Exception as err:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(err)) from err

    return {
        "embedding": vectors[0],
        "cached": cached,
        "dimensions": len(vectors[0]),
    }


@app.post("/chat/stream")
async def chat_stream(payload: ChatStreamRequest) -> StreamingResponse:
    async def event_generator():
        used_model = "gemini-3.5-flash-lite"
        try:
            async for kind, data in rag.stream_smart_assistant(
                query=payload.query,
                retrieved_chunks=[c.model_dump() for c in payload.retrievedChunks],
                chat_history=[m.model_dump() for m in payload.chatHistory],
                has_documents=payload.hasDocuments,
                document_names=payload.documentNames,
            ):
                if kind == "mode":
                    yield f"data: {json.dumps({'type': 'mode', 'mode': data})}\n\n"
                elif kind == "token":
                    yield f"data: {json.dumps({'type': 'token', 'text': data})}\n\n"
                elif kind == "model":
                    used_model = data
                elif kind == "error":
                    yield f"data: {json.dumps({'type': 'error', 'error': data})}\n\n"
                    return
            yield f"data: {json.dumps({'type': 'done', 'model': used_model})}\n\n"
        except Exception as err:  # noqa: BLE001
            yield f"data: {json.dumps({'type': 'error', 'error': str(err)})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
