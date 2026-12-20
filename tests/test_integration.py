import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
from langchain_core.messages import AIMessageChunk
from langchain_core.embeddings import Embeddings

import app
import rag
from database import save_memory, search_memory


class ChatIntegrationTests(unittest.TestCase):
    def test_rag_only_retrieves_documents_from_the_requested_thread(self):
        class FixtureEmbeddings(Embeddings):
            def embed_documents(self, texts: list[str]) -> list[list[float]]:
                return [[1.0, 0.0] for _ in texts]

            def embed_query(self, text: str) -> list[float]:
                return [1.0, 0.0]

        first_thread, second_thread = str(uuid4()), str(uuid4())
        store = rag.Chroma(collection_name="thread_isolation_test", embedding_function=FixtureEmbeddings())
        with TemporaryDirectory() as directory, patch.object(rag, "vectorstore", store):
            first = Path(directory) / "aurora.txt"
            second = Path(directory) / "luna.txt"
            first.write_text("Il progetto Aurora parte a marzo.", encoding="utf-8")
            second.write_text("Il progetto Luna parte a luglio.", encoding="utf-8")
            rag.add_document_to_rag(str(first), first_thread)
            rag.add_document_to_rag(str(second), second_thread)

            first_result = rag.retrieve_from_rag("Quando parte il progetto?", first_thread)
            second_result = rag.retrieve_from_rag("Quando parte il progetto?", second_thread)
            self.assertIn("Aurora", first_result)
            self.assertNotIn("Luna", first_result)
            self.assertIn("Luna", second_result)
            self.assertNotIn("Aurora", second_result)

    def test_uploaded_chat_streams_and_persists_history(self):
        thread = str(uuid4())
        fake_agent = SimpleNamespace(
            stream=lambda *args, **kwargs: iter([(AIMessageChunk(content="15 marzo"), {"langgraph_node": "chatbot"})])
        )
        with (
            TestClient(app.app) as client,
            patch.object(app, "add_document_to_rag", return_value={"chunks": 1}) as index_document,
            patch.object(app, "get_agent", return_value=fake_agent),
            patch.object(app, "generate_title_from_first_message", return_value="Progetto Aurora"),
        ):
            uploaded = client.post("/upload", files={"file": ("demo.txt", b"Aurora")}, data={"thread_id": thread})
            self.assertEqual(uploaded.status_code, 200)
            self.assertEqual(index_document.call_args.args[1], thread)
            reply = client.post("/chat/stream", json={"thread_id": thread, "message": "Quando parte?"})
            self.assertEqual(reply.status_code, 200)
            events = [json.loads(line[6:]) for line in reply.text.splitlines() if line.startswith("data: ")]
            self.assertEqual(events[0]["thread_id"], thread)
            self.assertIn({"token": "15 marzo"}, events)
            self.assertEqual([event["title"] for event in events if "title" in event], ["Progetto Aurora"])
            self.assertEqual(events[-1], {"done": True, "ok": True})
            self.assertEqual(
                client.get(f"/history/{thread}").json()["messages"],
                [{"role": "user", "content": "Quando parte?"}, {"role": "assistant", "content": "15 marzo"}],
            )
            self.assertEqual(client.patch(f"/conversations/{thread}", json={"title": "Titolo manuale"}).status_code, 200)
            save_memory(thread, "Preferenza sintetica")
            self.assertIn("Preferenza sintetica", search_memory(thread, ""))
            self.assertEqual(client.delete(f"/conversations/{thread}").status_code, 204)
            self.assertEqual(client.get(f"/history/{thread}").json(), {"messages": []})
            self.assertNotIn("Preferenza sintetica", search_memory(thread, ""))
