import os
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


@contextmanager
def isolated_runtime(*, frontend=False):
    settings = {
        "PYTHON_DOTENV_DISABLED": "1",
        "SECRET_SOURCE": "env",
        "OPENAI_API_KEY": "test-key",
        "OPENAI_MODEL": "gpt-5.6-luna",
        "TAVILY_API_KEY": "test-key",
        "APP_ENV": "development",
        "UPLOAD_DIR": "uploads",
        "MAX_UPLOAD_BYTES": str(10 * 1024 * 1024),
        "LOCAL_CHROMA_DIR": "chroma",
        "FRONTEND_DIST": str(ROOT / "frontend" / "dist") if frontend else "",
    }
    original_directory = Path.cwd()
    with TemporaryDirectory(ignore_cleanup_errors=True) as directory, patch.dict(os.environ, settings):
        os.chdir(directory)
        try:
            yield
        finally:
            os.chdir(original_directory)
