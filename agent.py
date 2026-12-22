import os
import sqlite3
from pathlib import Path
from threading import Lock

from dotenv import load_dotenv
import certifi

#with windows operating system
load_dotenv()

os.environ["SSL_CERT_FILE"] = certifi.where()
os.environ["REQUESTS_CA_BUNDLE"] = certifi.where()

from langchain_openai import ChatOpenAI
from langchain_core.messages import SystemMessage
from langgraph.graph import StateGraph, START, MessagesState
from langgraph.prebuilt import ToolNode, tools_condition
from langgraph.checkpoint.sqlite import SqliteSaver

from settings import get_secret
from tools import tools

Path("data").mkdir(parents=True, exist_ok=True)


# Update default and allowed models to use Gemini 2.5
DEFAULT_MODEL = os.getenv("OPENAI_MODEL", "gpt-5.6-luna")

ALLOWED_MODELS = {
    "gpt-5.6-luna",
}



SYSTEM_PROMPT = """
You are a helpful general-purpose AI assistant. Answer questions across a broad range of topics.

You can:
1. Answer normal questions.
2. Use tools when needed.
3. Search uploaded documents using the RAG tool.
4. Search the web for latest/current information using Tavily Search.
5. Remember important user information using the memory tool.
6. Recall memory when useful.

Rules:
- If the user asks about latest news, current events, recent updates, today's information, current prices, current people, current versions, new releases, or anything time-sensitive, use Tavily Search.
- If the user asks about an uploaded document, use search_uploaded_documents.
- If the user asks you to remember something, use remember_this.
- If the user asks about previous preferences or saved facts, use recall_memory.
- When using web search, summarize clearly and mention that the answer is based on web search results.
- Be clear, helpful, and concise.
"""



def normalize_model_name(model_name: str | None) -> str:
    if model_name is None or not model_name.strip():
        return DEFAULT_MODEL

    selected_model = model_name.strip()

    if selected_model not in ALLOWED_MODELS:
        raise ValueError(
            f"Invalid model name '{selected_model}'. "
            f"Allowed models are: {sorted(ALLOWED_MODELS)}"
        )

    return selected_model

conn = sqlite3.connect(
        "data/langgraph_checkpoints.sqlite",
        check_same_thread=False
    )

checkpointer = SqliteSaver(conn)

def delete_agent_thread(thread_id: str) -> None:
    checkpointer.delete_thread(thread_id)

def build_agent(model_name: str, checkpointer):
    """
    Build one LangGraph agent for a selected OpenAI model.
    """

    selected_model = normalize_model_name(model_name)

    llm = ChatOpenAI(
        model=selected_model,
        api_key=get_secret("OPENAI_API_KEY"),
        max_retries=0,
        timeout=120,
        use_responses_api=True,
    )

    llm_with_tools = llm.bind_tools(tools)

    def chatbot_node(state: MessagesState):
        messages = [SystemMessage(content=SYSTEM_PROMPT)] + state["messages"]

        response = llm_with_tools.invoke(messages)

        return {
            "messages": [response]
        }

    tool_node = ToolNode(tools)

    workflow = StateGraph(MessagesState)

    workflow.add_node("chatbot", chatbot_node)
    workflow.add_node("tools", tool_node)

    workflow.add_edge(START, "chatbot")
    workflow.add_conditional_edges("chatbot", tools_condition)
    workflow.add_edge("tools", "chatbot")

    return workflow.compile(checkpointer=checkpointer)



_AGENT_CACHE = {}
_AGENT_LOCK = Lock()

def get_agent(model_name: str | None = None):
    """
    Return cached LangGraph agent for selected model.
    If not created yet, create it once and reuse it.
    """

    selected_model = normalize_model_name(model_name)

    with _AGENT_LOCK:

        if selected_model not in _AGENT_CACHE:
            _AGENT_CACHE[selected_model] = build_agent(selected_model, checkpointer)

    return _AGENT_CACHE[selected_model]
