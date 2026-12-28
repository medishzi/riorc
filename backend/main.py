"""FastAPI entry point:  uvicorn main:app --reload  (run inside backend/)."""
import json, os, secrets
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Header
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles

from riorc import service

WEB = Path(__file__).resolve().parents[1] / "web"
API_KEYS = {k for k in os.environ.get("RIORC_API_KEYS", "").split(",") if k}
MAX_BODY = 200_000

app = FastAPI(title="riORC API", version="1.0")


def guard(key):
    """Tier 3 licensing hook: when RIORC_API_KEYS is set, every POST needs a valid X-API-Key."""
    if API_KEYS and not any(secrets.compare_digest(key or "", k) for k in API_KEYS):
        raise HTTPException(401, "missing or invalid API key")


def run(fn, *args):
    try:
        return fn(*args)
    except (ValueError, TypeError, KeyError, AttributeError) as exc:
        raise HTTPException(422, str(exc)) from exc


async def body(request):
    raw = await request.body()
    if len(raw) > MAX_BODY:
        raise HTTPException(413, "request too large")
    return raw


async def body_json(request):
    try:
        data = json.loads(await body(request))
    except ValueError as exc:
        raise HTTPException(400, "body must be JSON") from exc
    if not isinstance(data, dict):
        raise HTTPException(400, "body must be a JSON object")
    return data


@app.get("/api/meta")
def meta():
    return service.meta()


@app.post("/api/calculate")
async def calculate(request: Request, x_api_key: str | None = Header(None)):
    guard(x_api_key)
    return run(service.calculate, await body_json(request))


@app.post("/api/quick")
async def quick(request: Request, x_api_key: str | None = Header(None)):
    guard(x_api_key)
    return run(service.quick, await body_json(request))


@app.post("/api/compare")
async def compare(request: Request, x_api_key: str | None = Header(None)):
    guard(x_api_key)
    return run(service.rank, await body_json(request))


@app.post("/api/ask")
async def ask(request: Request, x_api_key: str | None = Header(None)):
    guard(x_api_key)
    return run(service.ask, await body_json(request))


@app.post("/api/batch", response_class=PlainTextResponse)
async def batch(request: Request, x_api_key: str | None = Header(None)):
    guard(x_api_key)
    raw = await body(request)
    return PlainTextResponse(run(lambda: service.batch(raw.decode("utf-8"))), media_type="text/csv")


app.mount("/", StaticFiles(directory=WEB, html=True), name="web")
