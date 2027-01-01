from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

try:
    from services.summarizer import (
        SummaryFormat,
        SummaryLength,
        summarize_pdf,
        summarize_text,
    )
except ImportError:
    from backend.services.summarizer import (
        SummaryFormat,
        SummaryLength,
        summarize_pdf,
        summarize_text,
    )

MAX_PDF_BYTES = 10 * 1024 * 1024  # 10 MB

app = FastAPI(title="Briefly AI Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TextRequest(BaseModel):
    text: str = Field(..., min_length=1)
    length: SummaryLength = "medium"
    format: SummaryFormat = "paragraph"


@app.get("/")
def home():
    return {"message": "Briefly AI Backend Running"}


@app.post("/summarize")
def summarize(data: TextRequest):
    try:
        summary, engine = summarize_text(
            data.text,
            length=data.length,
            fmt=data.format,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "summary": summary,
        "engine": engine,
        "original_words": len(data.text.split()),
        "summary_words": len(summary.split()),
    }


@app.post("/upload-pdf")
async def upload_pdf(
    file: UploadFile = File(...),
    length: SummaryLength = Form("medium"),
    format: SummaryFormat = Form("paragraph"),
):
    if file.content_type and file.content_type != "application/pdf" and not (
        file.filename and file.filename.lower().endswith(".pdf")
    ):
        raise HTTPException(status_code=400, detail="Please upload a valid PDF file.")

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded PDF file is empty.")
    if len(file_bytes) > MAX_PDF_BYTES:
        raise HTTPException(status_code=400, detail="PDF file exceeds the 10 MB limit.")

    try:
        summary, engine, original_words, page_count = summarize_pdf(
            file_bytes,
            length=length,
            fmt=format,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "summary": summary,
        "engine": engine,
        "original_words": original_words,
        "summary_words": len(summary.split()),
        "page_count": page_count,
    }
