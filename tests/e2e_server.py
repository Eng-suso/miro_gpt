from tests.runtime import isolated_runtime


def main():
    with isolated_runtime(frontend=True):
        import uvicorn
        from langchain_core.embeddings import Embeddings
        from langchain_core.messages import AIMessageChunk

        import app
        import rag

        class FixtureEmbeddings(Embeddings):
            def embed_documents(self, texts):
                return [self.embed_query(text) for text in texts]

            def embed_query(self, text):
                return [1.0, 0.0]

        rag.vectorstore = rag.Chroma(
            collection_name="e2e_documents",
            embedding_function=FixtureEmbeddings(),
            persist_directory="chroma",
        )

        class FixtureAgent:
            def stream(self, inputs, *, config, stream_mode):
                thread_id = config["configurable"]["thread_id"]
                question = inputs["messages"][-1].content
                context = rag.retrieve_from_rag(question, thread_id)
                answer = "Aurora parte il 15 marzo." if "Aurora parte il 15 marzo" in context else "Documento assente."
                yield AIMessageChunk(content=answer), {"langgraph_node": "chatbot"}

        app.get_agent = lambda model: FixtureAgent()
        app.generate_title_from_first_message = lambda message: "Progetto Aurora"
        uvicorn.run(app.app, host="127.0.0.1", port=8123)


if __name__ == "__main__":
    main()
