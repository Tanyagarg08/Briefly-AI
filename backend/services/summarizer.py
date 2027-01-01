from __future__ import annotations

import io
import ipaddress
import logging
import math
import os
import re
import socket
from collections import Counter
from html.parser import HTMLParser
from typing import Literal
from urllib.parse import urlparse

import PyPDF2
import requests

logger = logging.getLogger(__name__)

SummaryLength = Literal["short", "medium", "detailed"]
SummaryFormat = Literal["paragraph", "bullets", "takeaways"]

_STOPWORDS = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by",
    "for", "from", "had", "has", "have", "he", "her", "here", "him", "his",
    "how", "i", "if", "in", "into", "is", "it", "its", "just", "more", "most",
    "no", "not", "of", "on", "or", "our", "out", "over", "said", "she",
    "should", "so", "some", "such", "than", "that", "the", "their", "them",
    "then", "there", "these", "they", "this", "those", "through", "to", "too",
    "under", "up", "very", "was", "we", "were", "what", "when", "where",
    "which", "while", "who", "will", "with", "would", "you", "your",
})

_ABBREVIATIONS = (
    "Mr", "Mrs", "Ms", "Dr", "Prof", "Sr", "Jr", "St", "vs", "etc", "e.g",
    "i.e", "Fig", "Inc", "Ltd", "Co", "Corp", "U.S", "U.K", "No", "Vol",
)

# Protect decimal numbers, abbreviations, and ellipses before sentence splitting.
_ABBREV_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(abbr) for abbr in _ABBREVIATIONS) + r")\.",
    re.IGNORECASE,
)
_DECIMAL_PATTERN = re.compile(r"(\d)\.(\d)")
_LIST_NUMBER_PATTERN = re.compile(r"(^|\s)(\d{1,3})\.(?=\s+[A-Za-z])")
_ELLIPSIS_PATTERN = re.compile(r"\.\.\.")

_DOT_PLACEHOLDER = "\u0000"


def split_sentences(text: str) -> list[str]:
    """Split text into sentences without breaking decimals, abbreviations, list numbers, or ellipses."""
    normalized = re.sub(r"\s+", " ", text).strip()
    if not normalized:
        return []

    protected = _DECIMAL_PATTERN.sub(rf"\1{_DOT_PLACEHOLDER}\2", normalized)
    protected = _ELLIPSIS_PATTERN.sub(_DOT_PLACEHOLDER * 3, protected)
    protected = _ABBREV_PATTERN.sub(rf"\1{_DOT_PLACEHOLDER}", protected)
    protected = _LIST_NUMBER_PATTERN.sub(rf"\1\2{_DOT_PLACEHOLDER}", protected)

    parts = re.split(r"(?<=[.!?])\s+", protected)
    sentences = [
        part.replace(_DOT_PLACEHOLDER, ".").strip()
        for part in parts
        if len(part.replace(_DOT_PLACEHOLDER, ".").strip().split()) >= 3
    ]
    return sentences or [normalized]


def _target_sentence_count(total_sentences: int, length: SummaryLength) -> int:
    if total_sentences <= 1:
        return total_sentences
    targets = {
        "short": max(1, min(2, total_sentences)),
        "medium": max(2, min(4, math.ceil(total_sentences * 0.45))),
        "detailed": max(3, min(7, math.ceil(total_sentences * 0.7))),
    }
    return min(total_sentences, targets.get(length, 3))


def extractive_summarize(
    text: str,
    length: SummaryLength = "medium",
    fmt: SummaryFormat = "paragraph",
) -> str:
    """Summarize text using frequency + position + numeric-density scoring."""
    sentences = split_sentences(text)
    if not sentences:
        return ""

    words = re.findall(r"[a-zA-Z0-9]+", text.lower())
    content_words = [w for w in words if w not in _STOPWORDS and len(w) > 2]
    freq = Counter(content_words)
    max_freq = max(freq.values(), default=1)

    scored: list[tuple[int, float, str]] = []
    total = len(sentences)
    for idx, sentence in enumerate(sentences):
        tokens = [
            t for t in re.findall(r"[a-zA-Z0-9]+", sentence.lower())
            if t not in _STOPWORDS and len(t) > 2
        ]
        if not tokens:
            score = 0.0
        else:
            score = sum(freq[t] / max_freq for t in tokens) / (len(tokens) ** 0.5)

        # Mild boost for opening/closing context and concrete numbers/percentages.
        if idx == 0:
            score += 0.35
        elif idx == total - 1:
            score += 0.2
        if re.search(r"\d", sentence):
            score += 0.25

        scored.append((idx, score, sentence))

    k = _target_sentence_count(total, length)
    top_indices = {idx for idx, _, _ in sorted(scored, key=lambda x: x[1], reverse=True)[:k]}
    selected = [sentence for idx, _, sentence in scored if idx in top_indices]

    if fmt == "bullets":
        return "\n".join(f"- {s}" for s in selected)
    if fmt == "takeaways":
        overview = selected[0]
        rest = selected[1:] or selected
        bullets = "\n".join(f"- {s}" for s in rest)
        return f"Overview:\n{overview}\n\nKey Takeaways:\n{bullets}"
    return " ".join(selected)


def _build_gemini_prompt(
    text: str,
    length: SummaryLength,
    fmt: SummaryFormat,
    focus: str = "",
) -> str:
    length_guide = {
        "short": "Keep it very concise (2-3 sentences, or 3 brief bullet points).",
        "medium": "Keep it balanced (1 focused paragraph of 4-5 sentences, or 4-5 bullet points).",
        "detailed": "Provide a thorough summary (2-3 clear paragraphs, or 6-8 detailed bullet points).",
    }[length]

    format_guide = {
        "paragraph": "Write in cohesive, well-structured prose paragraphs without bullet points.",
        "bullets": "Format the entire summary as clean markdown bullet points starting with '- '.",
        "takeaways": (
            "Start with a 1-2 sentence 'Overview:' section, followed by a 'Key Takeaways:' "
            "section with '- ' bullet points covering facts, risks, and next steps."
        ),
    }[fmt]

    focus_line = (
        f"Special focus requested by user: {focus.strip()}\n"
        if focus and focus.strip()
        else ""
    )

    return (
        "You are Briefly AI, an accurate document and text summarization assistant.\n"
        "Summarize the provided source text faithfully. Preserve exact numbers, currency values, "
        "percentages, dates, named entities, risks, and conclusions. Do not invent facts or add "
        "introductory filler like 'Here is a summary:'.\n\n"
        f"Length requirement: {length_guide}\n"
        f"Format requirement: {format_guide}\n"
        f"{focus_line}\n"
        "Source text:\n"
        f"{text}"
    )


def summarize_text(
    text: str,
    length: SummaryLength = "medium",
    fmt: SummaryFormat = "paragraph",
    focus: str = "",
) -> tuple[str, str]:
    """Return (summary, engine_used). Uses Gemini if GEMINI_API_KEY is set, else extractive fallback."""
    cleaned = text.strip()
    if not cleaned:
        raise ValueError("Input text cannot be empty.")

    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if api_key:
        try:
            from google import genai

            client = genai.Client(api_key=api_key)
            model_name = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
            prompt = _build_gemini_prompt(cleaned, length, fmt, focus=focus)
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
            )
            generated = (response.text or "").strip()
            if generated:
                return generated, "gemini"
        except Exception as exc:
            logger.warning("Gemini summarization failed, falling back to extractive: %s", exc)

    return extractive_summarize(cleaned, length=length, fmt=fmt), "extractive-fallback"


def _clean_pdf_page_text(raw_text: str) -> str:
    """Clean common PDF extraction artifacts like hyphenated line breaks and wrapped lines."""
    # Rejoin words hyphenated across line breaks (e.g. "inter-\nnational" -> "international").
    cleaned = re.sub(r"(\w)-\s*\r?\n\s*(\w)", r"\1\2", raw_text)
    # Normalize bullet characters to standard dashes.
    cleaned = re.sub(r"[•●▪◦]", "- ", cleaned)
    # Collapse single line breaks inside paragraphs while preserving paragraph breaks.
    paragraphs = re.split(r"\r?\n\s*\r?\n", cleaned)
    normalized_paragraphs = [
        re.sub(r"\s+", " ", p).strip() for p in paragraphs if p.strip()
    ]
    return "\n\n".join(normalized_paragraphs)


def _summarize_pdf_with_gemini(
    file_bytes: bytes,
    length: SummaryLength,
    fmt: SummaryFormat,
    focus: str = "",
) -> str | None:
    """Use Gemini multimodal PDF input as a fallback for scanned/image-only PDFs."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None

    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key)
        model_name = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
        prompt = _build_gemini_prompt(
            "[See attached PDF document]",
            length,
            fmt,
            focus=focus,
        )
        response = client.models.generate_content(
            model=model_name,
            contents=[
                types.Part.from_bytes(data=file_bytes, mime_type="application/pdf"),
                prompt,
            ],
        )
        generated = (response.text or "").strip()
        return generated or None
    except Exception as exc:
        logger.warning("Gemini multimodal PDF summarization failed: %s", exc)
        return None


def summarize_pdf(
    file_bytes: bytes,
    length: SummaryLength = "medium",
    fmt: SummaryFormat = "paragraph",
    focus: str = "",
) -> tuple[str, str, int, int, str]:
    """Extract PDF text and summarize it, returning (summary, engine, words, pages, extracted_text)."""
    try:
        extracted_text, page_count = extract_text_from_pdf(file_bytes)
        summary, engine = summarize_text(
            extracted_text,
            length=length,
            fmt=fmt,
            focus=focus,
        )
        return summary, engine, len(extracted_text.split()), page_count, extracted_text
    except ValueError as exc:
        if "No selectable text was found" in str(exc):
            try:
                page_count = len(PyPDF2.PdfReader(io.BytesIO(file_bytes)).pages)
            except Exception:
                page_count = 0
            generated = _summarize_pdf_with_gemini(file_bytes, length, fmt, focus=focus)
            if generated:
                return generated, "gemini", 0, page_count, ""
        raise


def extract_text_from_pdf(file_bytes: bytes) -> tuple[str, int]:
    """Extract readable text and page count from PDF bytes."""
    try:
        pdf_reader = PyPDF2.PdfReader(io.BytesIO(file_bytes))
    except Exception as exc:
        raise ValueError("Could not read PDF file. Ensure it is a valid, uncorrupted PDF.") from exc

    if pdf_reader.is_encrypted:
        raise ValueError("This PDF is password-protected and cannot be summarized.")

    page_texts: list[str] = []
    for page in pdf_reader.pages:
        raw_page = page.extract_text() or ""
        cleaned_page = _clean_pdf_page_text(raw_page)
        if cleaned_page:
            page_texts.append(cleaned_page)

    combined = "\n\n".join(page_texts).strip()
    if not combined:
        raise ValueError(
            "No selectable text was found in this PDF (it may be a scanned image PDF)."
        )

    return combined, len(pdf_reader.pages)


class _ArticleHTMLParser(HTMLParser):
    """Lightweight HTML-to-text parser that skips navigation, scripts, and styles."""

    _SKIP_TAGS = frozenset({"script", "style", "noscript", "svg", "nav", "footer", "header", "aside"})
    _BLOCK_TAGS = frozenset({"p", "h1", "h2", "h3", "h4", "li", "blockquote", "article", "section", "div", "br"})

    def __init__(self) -> None:
        super().__init__()
        self._skip_depth = 0
        self._in_title = False
        self.title_parts: list[str] = []
        self.text_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lower = tag.lower()
        if lower in self._SKIP_TAGS:
            self._skip_depth += 1
        elif lower == "title":
            self._in_title = True
        elif lower in self._BLOCK_TAGS and self._skip_depth == 0:
            self.text_parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        if lower in self._SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
        elif lower == "title":
            self._in_title = False
        elif lower in self._BLOCK_TAGS and self._skip_depth == 0:
            self.text_parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title_parts.append(data)
        elif self._skip_depth == 0:
            self.text_parts.append(data)


def _validate_public_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("Please enter a valid http:// or https:// URL.")

    try:
        addr_infos = socket.getaddrinfo(parsed.hostname, None)
    except socket.gaierror as exc:
        raise ValueError("Could not resolve the website hostname.") from exc

    for info in addr_infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
            raise ValueError("Private or local network URLs are not allowed.")

    return parsed.geturl()


def fetch_url_text(url: str) -> tuple[str, str]:
    """Fetch a public webpage and return (extracted_text, page_title)."""
    safe_url = _validate_public_url(url)
    try:
        resp = requests.get(
            safe_url,
            timeout=10,
            headers={"User-Agent": "BrieflyAI/1.0 (+https://briefly-ai-sigma.vercel.app)"},
            stream=True,
        )
        resp.raise_for_status()
    except requests.RequestException as exc:
        raise ValueError(f"Could not fetch URL: {exc}") from exc

    content_type = resp.headers.get("Content-Type", "").lower()
    if content_type and "text/html" not in content_type and "text/plain" not in content_type:
        raise ValueError("URL must point to an HTML webpage or plain-text article.")

    chunks: list[bytes] = []
    total_bytes = 0
    for chunk in resp.iter_content(chunk_size=16384):
        total_bytes += len(chunk)
        if total_bytes > 2 * 1024 * 1024:
            break
        chunks.append(chunk)

    html = b"".join(chunks).decode(resp.encoding or "utf-8", errors="replace")
    if "text/plain" in content_type:
        cleaned = re.sub(r"\s+", " ", html).strip()
        if not cleaned:
            raise ValueError("No readable text found at that URL.")
        return cleaned, safe_url

    parser = _ArticleHTMLParser()
    parser.feed(html)
    title = re.sub(r"\s+", " ", "".join(parser.title_parts)).strip() or safe_url
    raw_text = "".join(parser.text_parts)
    lines = [re.sub(r"\s+", " ", line).strip() for line in raw_text.splitlines()]
    meaningful = [line for line in lines if len(line.split()) >= 4]
    extracted = "\n\n".join(meaningful).strip()
    if not extracted:
        raise ValueError("No readable article text could be extracted from that URL.")

    return extracted[:30000], title


def answer_question(context: str, question: str) -> tuple[str, str]:
    """Answer a follow-up question grounded in the provided document/summary context."""
    cleaned_context = context.strip()
    cleaned_question = question.strip()
    if not cleaned_context:
        raise ValueError("No document context is available to answer questions.")
    if not cleaned_question:
        raise ValueError("Please enter a question.")

    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if api_key:
        try:
            from google import genai

            client = genai.Client(api_key=api_key)
            model_name = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
            prompt = (
                "You are Briefly AI. Answer the user's question concisely and accurately using ONLY "
                "the provided context. If the context does not contain the answer, say so clearly.\n\n"
                f"Context:\n{cleaned_context[:30000]}\n\n"
                f"Question: {cleaned_question}"
            )
            response = client.models.generate_content(model=model_name, contents=prompt)
            generated = (response.text or "").strip()
            if generated:
                return generated, "gemini"
        except Exception as exc:
            logger.warning("Gemini Q&A failed, falling back to extractive: %s", exc)

    # Keyword-overlap fallback when Gemini is unavailable.
    q_terms = {
        t for t in re.findall(r"[a-zA-Z0-9]+", cleaned_question.lower())
        if t not in _STOPWORDS and len(t) > 2
    }
    sentences = split_sentences(cleaned_context)
    if not sentences:
        return "No relevant details found in the document.", "extractive-fallback"

    ranked = sorted(
        sentences,
        key=lambda s: sum(1 for t in q_terms if t in s.lower()),
        reverse=True,
    )
    best = [s for s in ranked[:2] if any(t in s.lower() for t in q_terms)]
    if not best:
        return "The provided context does not appear to mention that directly.", "extractive-fallback"
    return " ".join(best), "extractive-fallback"
