from dotenv import load_dotenv
from langchain_core.tools import tool
from langchain_core.runnables import RunnableConfig
from langchain_tavily import TavilySearch
from database import save_memory, search_memory
from rag import retrieve_from_rag
from settings import get_secret



load_dotenv()

def get_thread_id(config: RunnableConfig) -> str:
    thread_id = config.get("configurable", {}).get("thread_id")

    if not isinstance(thread_id, str) or not thread_id.strip():
        raise ValueError("thread_id is missing or invalid in the runtime configuration.")

    return thread_id

web_search = TavilySearch(
    tavily_api_key=get_secret("TAVILY_API_KEY").get_secret_value(),
    max_results=5,
    topic="general",
    search_depth="advanced"
)

@tool
def remember_this(memory: str, config: RunnableConfig) -> str:
    """Save an important user preference or fact into long-term memory."""
    return save_memory(
        thread_id=get_thread_id(config),
        memory=memory,
    )


@tool
def recall_memory(query: str, config: RunnableConfig) -> str:
    """Recall saved long-term memories about the conversation."""
    return search_memory(
        thread_id=get_thread_id(config),
        query=query,
    )


@tool
def search_uploaded_documents(query: str, config: RunnableConfig) -> str:
    """Search uploaded documents relevant to the user's question."""
    return retrieve_from_rag(
        query=query,
        thread_id=get_thread_id(config),
    )



tools = [
    search_uploaded_documents,
    remember_this,
    recall_memory,
    web_search
]
