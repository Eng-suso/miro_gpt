import argparse
import unittest

from tests.runtime import ROOT, isolated_runtime


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("suite", choices=["all", "unit", "integration", "security"], default="all", nargs="?")
    suite = parser.parse_args().suite
    pattern = "test_*.py" if suite == "all" else f"test_{suite}.py"
    with isolated_runtime():
        tests = unittest.defaultTestLoader.discover(str(ROOT / "tests"), pattern=pattern, top_level_dir=str(ROOT))
        if not tests.countTestCases():
            raise SystemExit(f"No tests found for {suite}")
        return unittest.TextTestRunner(verbosity=2).run(tests).wasSuccessful()


if __name__ == "__main__":
    raise SystemExit(0 if main() else 1)
