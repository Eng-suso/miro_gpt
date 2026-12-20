import json
import unittest

from langchain_core.messages import AIMessageChunk

from app import ChatRequest, sse, visible_text


class ChatUtilitiesTests(unittest.TestCase):
    def test_request_trims_message(self):
        self.assertEqual(ChatRequest(message="  hello  ").message, "hello")

    def test_sse_round_trip(self):
        event = sse({"token": "Città\nAurora"})
        self.assertTrue(event.endswith("\n\n"))
        self.assertEqual(json.loads(event.removeprefix("data: ")), {"token": "Città\nAurora"})

    def test_visible_text_only_returns_chatbot_text(self):
        chunk = AIMessageChunk(content=[{"type": "reasoning", "summary": []}, {"type": "text", "text": "OK"}])
        self.assertEqual(visible_text(chunk, {"langgraph_node": "chatbot"}), "OK")
        self.assertEqual(visible_text(chunk, {"langgraph_node": "tools"}), "")

    def test_tool_call_arguments_are_not_streamed(self):
        chunk = AIMessageChunk(
            content="",
            tool_call_chunks=[{"name": "lookup", "args": "{}", "id": "call_1", "index": 0}],
        )
        self.assertEqual(visible_text(chunk, {"langgraph_node": "chatbot"}), "")
