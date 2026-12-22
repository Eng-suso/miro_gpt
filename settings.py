
import os
from functools import lru_cache

import boto3
from dotenv import load_dotenv
from pydantic import SecretStr


SECRET_NAMES = (
    "OPENAI_API_KEY",
    "TAVILY_API_KEY",
)

PARAMETER_PATH = "/miro-gpt/staging"
SECRET_SOURCE = os.getenv("SECRET_SOURCE", "env")

if SECRET_SOURCE == "env":
    load_dotenv()


@lru_cache(maxsize=1)
def _load_aws_secrets() -> dict[str, SecretStr]:
    """Retrieve secrets from AWS Parameter Store."""

    client = boto3.client(
        "ssm",
        region_name=os.environ["AWS_REGION"],
    )

    response = client.get_parameters(
        Names=[
            f"{PARAMETER_PATH}/{name}"
            for name in SECRET_NAMES
        ],
        WithDecryption=True,
    )

    secrets = {
        parameter["Name"].rsplit("/", 1)[-1]:
            SecretStr(parameter["Value"])
        for parameter in response["Parameters"]
        if parameter["Type"] == "SecureString"
        and parameter["Value"].strip()
    }

    missing = set(SECRET_NAMES) - secrets.keys()

    if missing:
        raise RuntimeError(
            f"Missing required AWS secrets: {sorted(missing)}"
        )

    return secrets


def get_secret(name: str) -> SecretStr:
    """Return a secret from the configured provider."""

    if name not in SECRET_NAMES:
        raise ValueError(f"Unknown secret: {name}")

    if SECRET_SOURCE == "ssm":
        return _load_aws_secrets()[name]

    if SECRET_SOURCE == "env":
        value = os.getenv(name)

        if not value or not value.strip():
            raise RuntimeError(
                f"Missing environment variable: {name}"
            )

        return SecretStr(value)

    raise RuntimeError("Invalid SECRET_SOURCE configuration")