import json
import os
import re
import runpy
import unittest
from unittest.mock import patch
from uuid import uuid4

from botocore.exceptions import ClientError, EndpointConnectionError
from fastapi.testclient import TestClient

import app
import settings
from tests.runtime import ROOT


class ParameterStoreSecurityTests(unittest.TestCase):
    openai_path = "/miro-gpt/staging/OPENAI_API_KEY"
    tavily_path = "/miro-gpt/staging/TAVILY_API_KEY"

    def setUp(self):
        settings._load_aws_secrets.cache_clear()
        self.addCleanup(settings._load_aws_secrets.cache_clear)
        self.enterContext(patch.object(settings, "SECRET_SOURCE", "ssm"))
        self.enterContext(patch.dict(os.environ, {"AWS_REGION": "eu-north-1"}))
        self.ssm_client = self.enterContext(patch("settings.boto3.client"))
        self.get_parameters = self.ssm_client.return_value.get_parameters

    def test_reads_only_expected_parameters_and_masks_values(self):
        self.get_parameters.return_value = {"Parameters": [
            {"Name": self.openai_path, "Type": "SecureString", "Value": "fixture-openai"},
            {"Name": self.tavily_path, "Type": "SecureString", "Value": "fixture-tavily"},
        ]}

        for name, value in (("OPENAI_API_KEY", "fixture-openai"), ("TAVILY_API_KEY", "fixture-tavily")):
            with self.subTest(name=name):
                secret = settings.get_secret(name)
                self.assertEqual(secret.get_secret_value(), value)
                self.assertNotIn(value, str(secret))
                self.assertNotIn(value, repr(secret))

        self.ssm_client.assert_called_once_with("ssm", region_name="eu-north-1")
        self.get_parameters.assert_called_once_with(
            Names=[self.openai_path, self.tavily_path], WithDecryption=True,
        )

    def test_rejects_unknown_secret_before_contacting_aws(self):
        with self.assertRaisesRegex(ValueError, "Unknown secret"):
            settings.get_secret("UNKNOWN_SECRET")
        self.ssm_client.assert_not_called()

    def test_backend_initialization_aborts_when_parameter_store_access_is_denied(self):
        self.get_parameters.side_effect = ClientError(
            {"Error": {"Code": "AccessDeniedException", "Message": "Access denied"}},
            "GetParameters",
        )

        # Execute the module that creates the title client during backend import.
        with self.assertRaises(ClientError) as error:
            runpy.run_path(str(ROOT / "database.py"))

        self.assertEqual(error.exception.response["Error"]["Code"], "AccessDeniedException")
        self.get_parameters.assert_called_once()

    def test_parameter_store_unavailable_does_not_fall_back_to_environment(self):
        self.get_parameters.side_effect = EndpointConnectionError(
            endpoint_url="https://ssm.eu-north-1.amazonaws.com",
        )
        with patch.dict(os.environ, {"OPENAI_API_KEY": "fixture-env"}):
            with self.assertRaises(EndpointConnectionError):
                settings.get_secret("OPENAI_API_KEY")
        self.get_parameters.assert_called_once()

    def test_rejects_missing_plaintext_and_blank_parameters_without_fallback(self):
        openai = {"Name": self.openai_path, "Type": "SecureString", "Value": "fixture-openai"}
        for parameter_type, value in ((None, None), ("String", "fixture-tavily"), ("SecureString", " ")):
            with self.subTest(parameter_type=parameter_type):
                parameters = [openai]
                if parameter_type is not None:
                    parameters.append({"Name": self.tavily_path, "Type": parameter_type, "Value": value})
                self.get_parameters.return_value = {"Parameters": parameters}

                with patch.dict(os.environ, {"TAVILY_API_KEY": "fixture-env"}):
                    with self.assertRaisesRegex(RuntimeError, "Missing required AWS secrets.*TAVILY_API_KEY") as error:
                        settings.get_secret("TAVILY_API_KEY")
                for fixture in ("fixture-openai", "fixture-tavily", "fixture-env"):
                    self.assertNotIn(fixture, str(error.exception))


class DefensiveChecks(unittest.TestCase):
    def test_publisher_trust_is_exact_and_policy_is_scoped(self):
        template = json.loads((ROOT / "infra" / "aws-ecr-oidc.json").read_text(encoding="utf-8"))
        parameters = template["Parameters"]["GitHubRepository"]
        self.assertIsNotNone(re.fullmatch(parameters["AllowedPattern"], "owner/repo"))
        self.assertIsNotNone(re.fullmatch(parameters["AllowedPattern"], "owner@123/repo@456"))
        self.assertIsNone(re.fullmatch(parameters["AllowedPattern"], "owner/*"))
        role = template["Resources"]["GitHubPublisher"]["Properties"]
        trust = role["AssumeRolePolicyDocument"]["Statement"]
        self.assertEqual(len(trust), 1)
        self.assertEqual(trust[0]["Action"], "sts:AssumeRoleWithWebIdentity")
        self.assertEqual(trust[0]["Condition"], {
            "StringEquals": {
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
                "token.actions.githubusercontent.com:sub": {"Fn::Sub": "repo:${GitHubRepository}:ref:refs/heads/main"},
            }
        })
        login, publish = role["Policies"][0]["PolicyDocument"]["Statement"]
        self.assertEqual(login["Action"], "ecr:GetAuthorizationToken")
        self.assertEqual(login["Resource"], "*")
        self.assertEqual(publish["Resource"], {"Fn::GetAtt": ["ImageRepository", "Arn"]})
        self.assertEqual(set(publish["Action"]), {
            "ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:CompleteLayerUpload",
            "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart",
        })

    def test_non_development_mode_is_blocked(self):
        with patch.dict(os.environ, {"APP_ENV": "production"}):
            with self.assertRaisesRegex(RuntimeError, "authentication is not implemented"):
                with TestClient(app.app):
                    self.fail("Startup guard did not abort")

    def test_invalid_chat_is_rejected_before_agent_is_loaded(self):
        with TestClient(app.app) as client, patch.object(app, "get_agent") as get_agent:
            for body in ({"message": " "}, {"message": "hello", "thread_id": "invalid"}, {"message": "hello", "extra": 1}):
                with self.subTest(body=body):
                    self.assertEqual(client.post("/chat/stream", json=body).status_code, 422)
            get_agent.assert_not_called()

    def test_disallowed_or_oversized_upload_never_reaches_indexer(self):
        with (
            TestClient(app.app) as client,
            patch.object(app, "MAX_UPLOAD_BYTES", 4),
            patch.object(app, "add_document_to_rag") as index_document,
        ):
            for name, body, status in (("app.exe", b"data", 415), ("large.txt", b"12345", 413), ("empty.txt", b"", 422)):
                with self.subTest(name=name):
                    response = client.post("/upload", files={"file": (name, body)}, data={"thread_id": str(uuid4())})
                    self.assertEqual(response.status_code, status)
            index_document.assert_not_called()
            self.assertEqual(list(app.UPLOAD_DIR.iterdir()), [])
