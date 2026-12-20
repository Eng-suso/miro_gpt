from __future__ import annotations

import json
import logging
import os
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from dotenv import load_dotenv

load_dotenv() 

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile 
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from langchain_core.messages import AIMessage, AIMessageChunk, HumanMessage  
from pydantic import BaseModel, ConfigDict, StringConstraints 
from starlette.concurrency import run_in_threadpool  

from agent import delete_agent_thread, get_agent
from database import (  
    create_or_update_conversation,
    get_chat_history,
    has_default_title,
    init_db,
    list_conversations,
    update_conversation_title,
    generate_title_from_first_message,
    delete_conversation,
    save_chat_message,
)
from rag import add_document_to_rag  
from typing import BinaryIO


logger = logging.getLogger(__name__)
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", "uploads"))
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_BYTES", str(10 * 1024 * 1024)))
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".md", ".py", ".csv"}

if MAX_UPLOAD_BYTES <= 0:
    raise ValueError("MAX_UPLOAD_BYTES must be positive")


@asynccontextmanager
async def lifespan(_: FastAPI):
    
    if os.getenv("APP_ENV", "development") != "development":
        raise RuntimeError("Public deployment disabled: authentication is not implemented")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    Path("data").mkdir(parents=True, exist_ok=True)
    await run_in_threadpool(init_db)
    yield


app = FastAPI(title="GPT API", lifespan=lifespan)

if frontend_dir := os.getenv("FRONTEND_DIST"):
    frontend_dist = Path(frontend_dir)
    app.mount("/assets", StaticFiles(directory=frontend_dist / "assets"), name="assets")

    @app.get("/", include_in_schema=False)
    @app.get("/c/{thread_id}", include_in_schema=False)
    def serve_frontend(thread_id: uuid.UUID | None = None) -> FileResponse:
        return FileResponse(frontend_dist / "index.html", headers={"Cache-Control": "no-cache"})
#templates = Jinja2Templates(directory="templates")


import time
import uuid
import logging

logger = logging.getLogger(__name__)

@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    request_id = uuid.uuid4().hex
    request.state.request_id = request_id

    start = time.perf_counter()

    try:
        # Passa la richiesta all'endpoint e attende la risposta
        response = await call_next(request)
    except Exception:
        logger.exception(
            "Request failed: request_id=%s",
            request_id
        )
        raise

    duration_ms = (time.perf_counter() - start) * 1000

    response.headers["X-Request-ID"] = request_id

    logger.info(
        "HTTP %s %s status=%s duration_ms=%.2f request_id=%s",
        request.method,
        request.url.path,
        response.status_code,
        duration_ms,
        request_id,
    )

    return response


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10_000)
    ]
    thread_id: uuid.UUID | None = None
    model: Literal[
        "gpt-5.6-luna",
    ] = "gpt-5.6-luna"


class RenameConversationRequest(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


def sse(payload: dict) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def visible_text(chunk, metadata: dict | None) -> str:
    """Extract only user-facing text from the main chatbot node."""
    if (metadata or {}).get("langgraph_node") != "chatbot":
        return ""
    if not isinstance(chunk, (AIMessage, AIMessageChunk)):
        return ""
    if any(
        getattr(chunk, field, None)
        for field in ("tool_calls", "tool_call_chunks", "invalid_tool_calls")
    ) or (getattr(chunk, "additional_kwargs", None) or {}).get("tool_calls"):
        return ""

    content = chunk.content
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return ""

    parts = []
    for item in content:
        if isinstance(item, str):
            parts.append(item)
        elif isinstance(item, dict) and item.get("type") == "text":
            text = item.get("text")
            if isinstance(text, str):
                parts.append(text)
    return "".join(parts)


def save_upload(source: BinaryIO, destination: Path) -> None:
    size = 0
    created = False

    try:
        with destination.open("xb") as output:
            created = True

            while chunk := source.read(1024 * 1024):
                size += len(chunk)

                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail="File exceeds size limit"
                    )

                output.write(chunk)

            if size == 0:
                raise HTTPException(
                    status_code=422,
                    detail="Empty upload"
                )

    except Exception:
        if created:
            destination.unlink(missing_ok=True)
        raise



@app.get("/health/live")
def liveness():
    return {"status": "ok"}


@app.get("/conversations")
def conversations():
    return {
        "conversations": [
            {
                "thread_id": item.thread_id,
                "title": item.title,
                "created_at": item.created_at.isoformat(),
                "updated_at": item.updated_at.isoformat(),
            }
            for item in list_conversations()
        ]
    }


@app.get("/history/{thread_id}")
def history(thread_id: uuid.UUID):
    return {
        "messages": [
            {"role": message.role, "content": message.content}
            for message in get_chat_history(str(thread_id))
        ]
    }


@app.patch("/conversations/{thread_id}")
def rename_conversation(thread_id: uuid.UUID, payload: RenameConversationRequest):
    if not update_conversation_title(str(thread_id), payload.title):
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {"thread_id": str(thread_id), "title": payload.title}


@app.delete("/conversations/{thread_id}", status_code=204)
def remove_conversation(thread_id: uuid.UUID):
    delete_agent_thread(str(thread_id))
    delete_conversation(str(thread_id))
    try:
        from rag import vectorstore
        vectorstore.delete(where={"thread_id": str(thread_id)})
    except Exception:
        logger.exception("Failed to remove indexed documents for thread %s", thread_id)
    return None


@app.post("/upload")
async def upload_document(
    file: Annotated[UploadFile, File()],
    thread_id: Annotated[uuid.UUID, Form()],
):
    suffix = Path(file.filename or "").suffix.lower()
    destination = UPLOAD_DIR / f"{uuid.uuid4().hex}{suffix}"
    try:
        if suffix not in ALLOWED_EXTENSIONS:
            raise HTTPException(status_code=415, detail="Unsupported file type")

        await run_in_threadpool(save_upload, file.file, destination)
        await run_in_threadpool(create_or_update_conversation, str(thread_id), "New Chat")
        result = await run_in_threadpool(add_document_to_rag, str(destination), str(thread_id))
        return {"success": True, "chunks": result["chunks"]}
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Document ingestion failed for thread %s", thread_id)
        raise HTTPException(status_code=500, detail="Document ingestion failed") from exc
    finally:
        destination.unlink(missing_ok=True)
        await file.close()


@app.post("/chat/stream")
def chat_stream(payload: ChatRequest, request: Request):
    """Sync agent + sync generator: both run in worker threads, not the event loop."""
    thread_id = str(payload.thread_id or uuid.uuid4())
    agent = get_agent(payload.model)
    created = create_or_update_conversation(thread_id, "New Chat")
    save_chat_message(thread_id, "user", payload.message)

    def events():
        parts: list[str] = []
        yield sse(
            {"thread_id": thread_id, "created": bool(created), "request_id": request.state.request_id}
        )
        try:
            config = {"configurable": {"thread_id": thread_id}}
            inputs = {"messages": [HumanMessage(content=payload.message)]}
            for chunk, metadata in agent.stream(
                inputs, config=config, stream_mode="messages"
            ):
                if token := visible_text(chunk, metadata):
                    parts.append(token)
                    yield sse({"token": token})

            if parts:
                save_chat_message(thread_id, "assistant", "".join(parts))
            if has_default_title(thread_id):
                title = generate_title_from_first_message(payload.message)
                if update_conversation_title(thread_id, title, only_if_default=True):
                    yield sse({"title": title})
            yield sse({"done": True, "ok": True})
        except Exception:
            logger.exception("Chat stream failed for thread %s", thread_id)
            yield sse({"error": "Chat generation failed", "done": True, "ok": False})

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
    
