
from typing import Literal
import os
import secrets
from dotenv import load_dotenv

import httpx
from fastapi import FastAPI, HTTPException, Header
from pydantic import BaseModel, Field

app = FastAPI(
    title="ChurchBuddy Python AI Service",
    description="Isolated AI model service for ChurchBuddy",
    version="0.2.0",
)

OLLAMA_URL = "http://127.0.0.1:11434"
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))
PYTHON_AI_TOKEN = os.getenv("PYTHON_AI_TOKEN")
ALLOWED_MODELS = {"llama3.2:3b", "qwen2.5:3b"}


class GenerateRequest(BaseModel):
    model: Literal["llama3.2:3b", "qwen2.5:3b"] = "llama3.2:3b"
    prompt: str = Field(min_length=1, max_length=12000)


@app.get("/")
def root():
    return {
        "service": "ChurchBuddy Python AI Service",
        "status": "running",
    }


@app.get("/health")
async def health():
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(f"{OLLAMA_URL}/api/tags")
            response.raise_for_status()
            models = response.json().get("models", [])

        return {
            "status": "healthy",
            "ollama": "connected",
            "models": [model.get("name") for model in models],
        }

    except (httpx.HTTPError, ValueError):
        return {
            "status": "degraded",
            "ollama": "unavailable",
            "models": [],
        }


@app.post("/generate")
async def generate(
    request: GenerateRequest,
    authorization: str = Header(default=""),
):
    if not PYTHON_AI_TOKEN:
        raise HTTPException(
            status_code=503,
            detail="AI service authentication is not configured",
        )

    expected = f"Bearer {PYTHON_AI_TOKEN}"

    if not secrets.compare_digest(authorization, expected):
        raise HTTPException(
            status_code=401,
            detail="Invalid or missing service token",
        )

    if request.model not in ALLOWED_MODELS:
        raise HTTPException(status_code=400, detail="Model not allowed")

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            response = await client.post(
                f"{OLLAMA_URL}/api/generate",
                json={
                    "model": request.model,
                    "prompt": request.prompt,
                    "stream": False,
                    "options": {
                        "temperature": 0.1,
                        "num_ctx": 2048,
                    },
                },
            )
            response.raise_for_status()
            result = response.json()

        answer = result.get("response")
        if not isinstance(answer, str) or not answer.strip():
            raise HTTPException(
                status_code=502,
                detail="Ollama returned an empty response",
            )

        return {
            "model": request.model,
            "response": answer.strip(),
        }

    except httpx.TimeoutException:
        raise HTTPException(
            status_code=504,
            detail="Model request timed out",
        )
    except httpx.HTTPStatusError:
        raise HTTPException(
            status_code=502,
            detail="Ollama returned an error",
        )
    except httpx.RequestError:
        raise HTTPException(
            status_code=503,
            detail="Cannot connect to Ollama",
        )
    except ValueError:
        raise HTTPException(
            status_code=502,
            detail="Invalid response from Ollama",
        )
