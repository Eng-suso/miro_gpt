from datetime import datetime,timezone
from pathlib import Path

import logging
import os
from dotenv import load_dotenv
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from langchain_openai import ChatOpenAI
from sqlalchemy import create_engine, Column, Integer, String, DateTime, Text, select, update
from sqlalchemy.orm import sessionmaker, declarative_base
from sqlalchemy.exc import SQLAlchemyError

from settings import get_secret

Path("data").mkdir(exist_ok=True)
load_dotenv()

DATABASE_URL = "sqlite:///data/chat_history.db"

title_model = ChatOpenAI(
    model=os.getenv("OPENAI_MODEL", "gpt-5.6-luna"),
    api_key=get_secret("OPENAI_API_KEY"),
    timeout=20,
    max_retries=0,
)


logger = logging.getLogger(__name__)

engine = create_engine(DATABASE_URL, 
                       connect_args={"check_same_thread": False})

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
#we use declarative_base to create a base class for our models
Base = declarative_base()


def utc_now() -> datetime:
    """Returns the current UTC time with timezone information."""
    return datetime.now(timezone.utc).replace(tzinfo=None)  # Remove timezone info for SQLite compatibility

class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(Integer, primary_key=True, index=True)
    thread_id = Column(String, unique=True, index=True)
    title = Column(String, default="New Chat")
    created_at = Column(DateTime, default=utc_now)
    updated_at = Column(DateTime, default=utc_now)


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    thread_id = Column(String, index=True)
    role = Column(String)
    content = Column(Text)
    created_at = Column(DateTime, default=datetime.utcnow)


class LongTermMemory(Base):
    __tablename__ = "long_term_memory"

    id = Column(Integer, primary_key=True, index=True)
    thread_id = Column(String, index=True)
    memory = Column(Text)
    created_at = Column(DateTime, default=datetime.utcnow)


def init_db():
    Base.metadata.create_all(bind=engine)

def create_or_update_conversation(
    thread_id: str,
    first_message: str | None = None
) -> bool:

    # 1. Validation of the thread_id
    if not thread_id or not thread_id.strip():
        raise ValueError("thread_id cannot be empty or whitespace.")

    now = utc_now()
    title = "New Chat"
    # 4. Preparazione dell'istruzione INSERT
    statement = sqlite_insert(Conversation).values(
        thread_id=thread_id,
        title=title,
        created_at=now,
        updated_at=now,
    )

    # 5. Gestione del conflitto sul thread_id
    statement = statement.on_conflict_do_nothing(
        index_elements=[Conversation.thread_id],
    )

    # 6. Esecuzione della transazione
    try:
        with SessionLocal.begin() as db:
            result = db.execute(statement)
            created = result.rowcount == 1

            if not created:
                db.execute(
                    update(Conversation)
                    .where(Conversation.thread_id == thread_id)
                    .values(updated_at=now))
        return created

    except SQLAlchemyError:
        logger.exception(
            "Errore durante il salvataggio della conversazione: %s",
            thread_id,
        )
        raise

def update_conversation_title(
    thread_id: str,
    title: str,
    *,
    only_if_default: bool = False,
) -> bool:
    clean_title = title.strip()
    if not clean_title:
        raise ValueError("Il titolo non può essere vuoto")

    statement = update(Conversation).where(Conversation.thread_id == thread_id)

    if only_if_default:
        statement = statement.where(Conversation.title == "New Chat")

    with SessionLocal.begin() as db:
        result = db.execute(statement.values(title=clean_title))
        return result.rowcount == 1


def has_default_title(thread_id: str) -> bool:
    with SessionLocal() as db:
        title = db.scalar(
            select(Conversation.title).where(Conversation.thread_id == thread_id)
        )
    return title == "New Chat"

def list_conversations() -> list[Conversation]:
    with SessionLocal() as db:
        return list(
            db.scalars(select(Conversation).order_by(Conversation.updated_at.desc())).all() )


def generate_title_from_first_message(first_message: str) -> str:
    """
    Generates a title for the conversation based on the first message.
    If the first message is empty or None, returns "New Chat".
    """
    try: 
        response = title_model.invoke([
            ("system", "Crea un titolo breve per questa chat, massimo 5 parole. Rispondi solo con il titolo."),
            ("human", first_message),
        ])
        title = str(response.content).strip().strip('"“”')
        title = " ".join(title.split()[:5])  # Limit to 5 words

        return title if title else "New Chat"

    except Exception:
        logger.exception(
            "Errore durante la generazione del titolo per il messaggio: %s")
        return "New Chat"


def delete_conversation(thread_id: str) -> bool:
    try:
        with SessionLocal.begin() as db:
            db.execute(Conversation.__table__.delete().where(Conversation.thread_id == thread_id))
            db.execute(ChatMessage.__table__.delete().where(ChatMessage.thread_id == thread_id))
            db.execute(LongTermMemory.__table__.delete().where(LongTermMemory.thread_id == thread_id))
        return True
    except SQLAlchemyError:
        logger.exception("Errore eliminazione conversazione: %s", thread_id)
        raise


def save_chat_message(thread_id: str, role: str, content: str) -> None:
    now = utc_now()
    with SessionLocal.begin() as db:
        db.add(
            ChatMessage(
                thread_id=thread_id,
                role=role,
                content=content,
                created_at=now,
            )
        )
        db.execute(
            update(Conversation)
            .where(Conversation.thread_id == thread_id)
            .values(updated_at=now)
        )


def get_chat_history(thread_id: str) -> list[ChatMessage]:
    with SessionLocal() as db:
        return list(
            db.scalars(
                select(ChatMessage)
                .where(ChatMessage.thread_id == thread_id)
                .order_by(ChatMessage.created_at.asc(), ChatMessage.id.asc())
            ).all()
        )


def save_memory(thread_id: str, memory: str) -> str:
    with SessionLocal.begin() as db:
        db.add(
            LongTermMemory(
                thread_id=thread_id,
                memory=memory,
                created_at=utc_now(),
            )
        )
    return "Memory saved successfully."


def search_memory(thread_id: str, query: str) -> str:
    """Ricerca testuale per sottostringa, non ricerca semantica."""
    with SessionLocal() as db:
        statement = select(LongTermMemory).where(
            LongTermMemory.thread_id == thread_id
        )
        if query.strip():
            statement = statement.where(
                LongTermMemory.memory.icontains(query.strip(), autoescape=True)
            )
        memories = db.scalars(
            statement.order_by(
                LongTermMemory.created_at.desc(), LongTermMemory.id.desc()
            ).limit(20)
        ).all()

        if not memories:
            return "No saved memory found."
        return "\n".join(f"- {item.memory}" for item in memories)
