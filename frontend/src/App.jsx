import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import axios from "axios";
import toast, { Toaster } from "react-hot-toast";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "https://briefly-ai-backend-doas.onrender.com";

const HISTORY_STORAGE_KEY = "briefly_ai_history_v1";
const MAX_HISTORY_ITEMS = 8;

const LENGTH_OPTIONS = [
  { id: "short", label: "Short" },
  { id: "medium", label: "Medium" },
  { id: "detailed", label: "Detailed" },
];

const FORMAT_OPTIONS = [
  { id: "paragraph", label: "Paragraph" },
  { id: "bullets", label: "Bullets" },
  { id: "takeaways", label: "Takeaways" },
];

function buildHistoryEntry(entry) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
    ...entry,
  };
}

function loadInitialHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function App() {
  const [inputMode, setInputMode] = useState("text"); // "text" | "url"
  const [text, setText] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [focus, setFocus] = useState("");
  const [summary, setSummary] = useState("");
  const [qaContext, setQaContext] = useState("");
  const [question, setQuestion] = useState("");
  const [qaItems, setQaItems] = useState([]);
  const [asking, setAsking] = useState(false);

  const [loading, setLoading] = useState(false);
  const [slowLoading, setSlowLoading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadedFile, setUploadedFile] = useState(null);
  const [fileName, setFileName] = useState("");
  const [sourceWordCount, setSourceWordCount] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [summaryEngine, setSummaryEngine] = useState("");
  const [length, setLength] = useState("medium");
  const [format, setFormat] = useState("paragraph");
  const [history, setHistory] = useState(loadInitialHistory);

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlowLoading(true), 5000);
    return () => clearTimeout(timer);
  }, [loading]);

  const persistHistory = (items) => {
    setHistory(items);
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  };

  const addHistoryEntry = (entry) => {
    const next = [buildHistoryEntry(entry), ...history].slice(
      0,
      MAX_HISTORY_ITEMS
    );
    persistHistory(next);
  };

  const typedWords =
    inputMode === "text" && text.trim() ? text.trim().split(/\s+/).length : 0;
  const originalWords = typedWords > 0 ? typedWords : sourceWordCount;

  const summaryWords = summary.trim()
    ? summary.trim().split(/\s+/).length
    : 0;

  const copySummary = () => {
    navigator.clipboard.writeText(summary);
    toast.success("Summary copied");
  };

  const downloadSummary = (extension = "txt") => {
    const mimeType = extension === "md" ? "text/markdown" : "text/plain";
    const content =
      extension === "md" ? `# Briefly AI Summary\n\n${summary}\n` : summary;

    const element = document.createElement("a");
    const file = new Blob([content], { type: mimeType });
    const objectUrl = URL.createObjectURL(file);

    element.href = objectUrl;
    element.download = `summary.${extension}`;

    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    URL.revokeObjectURL(objectUrl);

    toast.success(`Downloaded summary.${extension}`);
  };

  const handleClear = () => {
    setText("");
    setUrlInput("");
    setFocus("");
    setSummary("");
    setQaContext("");
    setQuestion("");
    setQaItems([]);
    setUploadedFile(null);
    setFileName("");
    setSourceWordCount(0);
    setPageCount(0);
    setSummaryEngine("");
  };

  const handleTextChange = (e) => {
    setText(e.target.value);
    if (uploadedFile || sourceWordCount > 0) {
      setUploadedFile(null);
      setSourceWordCount(0);
      setPageCount(0);
      setFileName("");
    }
  };

  const handleSummarize = async () => {
    if (inputMode === "url") {
      await handleSummarizeUrl();
      return;
    }

    if (!text.trim()) {
      toast.error("Please enter some text");
      return;
    }

    try {
      setLoading(true);
      setSummary("");
      setQaItems([]);
      setSummaryEngine("");

      const response = await axios.post(`${API_BASE_URL}/summarize`, {
        text,
        length,
        format,
        focus,
      });

      const generated = response.data.summary;
      const engine = response.data.engine || "";
      const origWords = response.data.original_words || typedWords;

      setSummary(generated);
      setQaContext(text);
      setSummaryEngine(engine);

      addHistoryEntry({
        title: text.trim().slice(0, 60) + (text.trim().length > 60 ? "..." : ""),
        sourceType: "Text",
        length,
        format,
        focus,
        summary: generated,
        qaContext: text,
        engine,
        originalWords: origWords,
        summaryWords: response.data.summary_words || 0,
      });

      toast.success("Summary generated");
    } catch (error) {
      const detail = error?.response?.data?.detail;
      toast.error(detail || "Failed to generate summary");
    } finally {
      setLoading(false);
      setSlowLoading(false);
    }
  };

  const handleSummarizeUrl = async () => {
    if (!urlInput.trim()) {
      toast.error("Please enter a webpage URL");
      return;
    }

    try {
      setLoading(true);
      setSummary("");
      setQaItems([]);
      setSummaryEngine("");
      setUploadedFile(null);
      setFileName("");
      setPageCount(0);
      setSourceWordCount(0);

      const response = await axios.post(`${API_BASE_URL}/summarize-url`, {
        url: urlInput.trim(),
        length,
        format,
        focus,
      });

      const generated = response.data.summary;
      const engine = response.data.engine || "";
      const origWords = response.data.original_words || 0;
      const contextText = response.data.source_text || generated;
      const pageTitle = response.data.title || urlInput.trim();

      setSummary(generated);
      setQaContext(contextText);
      setSourceWordCount(origWords);
      setSummaryEngine(engine);

      addHistoryEntry({
        title: pageTitle,
        sourceType: "URL",
        length,
        format,
        focus,
        summary: generated,
        qaContext: contextText,
        engine,
        originalWords: origWords,
        summaryWords: response.data.summary_words || 0,
      });

      toast.success("Webpage summarized");
    } catch (error) {
      const detail = error?.response?.data?.detail;
      toast.error(detail || "Failed to summarize URL");
    } finally {
      setLoading(false);
      setSlowLoading(false);
    }
  };

  const summarizePdfFile = async (file) => {
    if (!file) return;

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      toast.error("Please upload a valid PDF file");
      return;
    }

    setUploadedFile(file);
    setFileName(file.name);
    setInputMode("text");
    setText("");
    setSourceWordCount(0);
    setPageCount(0);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("length", length);
    formData.append("format", format);
    formData.append("focus", focus);

    try {
      setLoading(true);
      setSummary("");
      setQaItems([]);
      setSummaryEngine("");

      const response = await axios.post(`${API_BASE_URL}/upload-pdf`, formData, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });

      const generated = response.data.summary;
      const engine = response.data.engine || "";
      const origWords = response.data.original_words || 0;
      const pages = response.data.page_count || 0;
      const contextText = response.data.source_text || generated;

      setSummary(generated);
      setQaContext(contextText);
      setSourceWordCount(origWords);
      setPageCount(pages);
      setSummaryEngine(engine);

      addHistoryEntry({
        title: file.name,
        sourceType: "PDF",
        length,
        format,
        focus,
        summary: generated,
        qaContext: contextText,
        engine,
        originalWords: origWords,
        summaryWords: response.data.summary_words || 0,
      });

      toast.success("PDF summarized");
    } catch (error) {
      const detail = error?.response?.data?.detail;
      toast.error(detail || "PDF upload failed");
    } finally {
      setLoading(false);
      setSlowLoading(false);
    }
  };

  const handlePdfUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    await summarizePdfFile(file);
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (loading) return;
    const file = e.dataTransfer.files?.[0];
    await summarizePdfFile(file);
  };

  const handleRegenerate = async () => {
    if (loading) return;
    if (uploadedFile) {
      await summarizePdfFile(uploadedFile);
    } else if (inputMode === "url" && urlInput.trim()) {
      await handleSummarizeUrl();
    } else if (text.trim()) {
      await handleSummarize();
    }
  };

  const handleAskQuestion = async (e) => {
    e.preventDefault();
    if (!question.trim() || !qaContext.trim() || asking) return;

    const currentQuestion = question.trim();
    try {
      setAsking(true);
      const response = await axios.post(`${API_BASE_URL}/ask`, {
        context: qaContext,
        question: currentQuestion,
      });

      setQaItems((prev) => [
        ...prev,
        {
          question: currentQuestion,
          answer: response.data.answer,
          engine: response.data.engine || "",
        },
      ]);
      setQuestion("");
    } catch (error) {
      const detail = error?.response?.data?.detail;
      toast.error(detail || "Could not answer question");
    } finally {
      setAsking(false);
    }
  };

  const restoreHistoryItem = (item) => {
    setSummary(item.summary);
    setQaContext(item.qaContext || item.summary);
    setQaItems([]);
    setSummaryEngine(item.engine || "");
    setLength(item.length || "medium");
    setFormat(item.format || "paragraph");
    setFocus(item.focus || "");
    setSourceWordCount(item.originalWords || 0);
    toast.success("Restored from history");
  };

  return (
    <div className="min-h-screen bg-black text-white overflow-hidden relative flex flex-col">
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: "#18181b",
            color: "#fff",
            border: "1px solid #27272a",
          },
        }}
      />

      <div className="absolute top-[-100px] left-[-100px] w-[320px] h-[320px] bg-purple-600 opacity-20 blur-[120px]" />
      <div className="absolute bottom-[-100px] right-[-100px] w-[320px] h-[320px] bg-blue-600 opacity-20 blur-[120px]" />

      {/* NAVBAR */}
      <header className="relative z-10 flex items-center justify-between px-8 lg:px-20 py-6 border-b border-purple-500/10 backdrop-blur-xl">
        <span className="text-2xl font-bold tracking-wide">Briefly AI</span>

        <div className="hidden md:flex gap-8 text-zinc-400 text-sm">
          <span>Smart Summaries</span>
          <span>PDF &amp; URL Intelligence</span>
          <span>Follow-Up Q&amp;A</span>
        </div>
      </header>

      {/* MAIN SECTION */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 py-8">
        {/* HERO */}
        <motion.div
          initial={{ opacity: 0, y: -30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7 }}
          className="text-center max-w-4xl"
        >
          <div className="inline-block px-3 py-2 rounded-full border border-zinc-700 bg-zinc-900 text-sm text-zinc-400 mb-6">
            AI Powered Document Summarizer
          </div>

          <h1 className="text-3xl lg:text-4xl font-bold leading-tight">
            Transform Long Documents{" "}
            <br />
            <span className="bg-gradient-to-r from-purple-400 to-blue-400 bg-clip-text text-transparent">
              Into Smart Summaries
            </span>
          </h1>

          <p className="text-zinc-400 text-lg mt-6 leading-8 max-w-2xl mx-auto">
            Upload PDFs, paste text, or summarize any webpage URL with custom
            length, format, and follow-up Q&amp;A.
          </p>
        </motion.div>

        {/* MAIN CARD */}
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8 }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!loading) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`w-full max-w-4xl mt-12 bg-white/5 backdrop-blur-xl border rounded-[32px] p-8 shadow-2xl transition ${
            isDragging
              ? "border-purple-400 bg-purple-500/10"
              : "border-purple-500/20"
          }`}
        >
          {/* TOP INFO */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 mb-8">
            <div>
              <h2 className="text-3xl font-semibold">Generate Summary</h2>
              <p className="text-zinc-400 mt-2">
                Paste text, enter a URL, or drag &amp; drop a PDF (up to 10 MB).
              </p>
            </div>

            <div className="flex gap-4">
              <motion.div
                whileHover={{ scale: 1.05 }}
                className="bg-zinc-900 border border-zinc-800 rounded-2xl px-5 py-4 text-center min-w-[120px]"
              >
                <p className="text-zinc-400 text-sm">Original</p>
                <h3 className="text-2xl font-bold mt-1">{originalWords}</h3>
              </motion.div>

              <motion.div
                whileHover={{ scale: 1.05 }}
                className="bg-zinc-900 border border-zinc-800 rounded-2xl px-5 py-4 text-center min-w-[120px]"
              >
                <p className="text-zinc-400 text-sm">Summary</p>
                <h3 className="text-2xl font-bold mt-1">{summaryWords}</h3>
              </motion.div>
            </div>
          </div>

          {/* SUMMARY CONTROLS */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-3">
              <p className="text-xs uppercase tracking-wider text-zinc-400 mb-2 px-1">
                Summary Length
              </p>
              <div className="grid grid-cols-3 gap-2">
                {LENGTH_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    disabled={loading}
                    onClick={() => setLength(option.id)}
                    className={`py-2 px-3 rounded-xl text-sm font-medium transition ${
                      length === option.id
                        ? "bg-gradient-to-r from-purple-500 to-blue-500 text-white shadow-md shadow-purple-500/20"
                        : "bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800"
                    } disabled:opacity-50`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-3">
              <p className="text-xs uppercase tracking-wider text-zinc-400 mb-2 px-1">
                Output Format
              </p>
              <div className="grid grid-cols-3 gap-2">
                {FORMAT_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    disabled={loading}
                    onClick={() => setFormat(option.id)}
                    className={`py-2 px-3 rounded-xl text-sm font-medium transition ${
                      format === option.id
                        ? "bg-gradient-to-r from-purple-500 to-blue-500 text-white shadow-md shadow-purple-500/20"
                        : "bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800"
                    } disabled:opacity-50`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* CUSTOM FOCUS + INPUT MODE */}
          <div className="flex flex-col md:flex-row gap-3 mb-4">
            <input
              type="text"
              value={focus}
              disabled={loading}
              onChange={(e) => setFocus(e.target.value)}
              placeholder="Optional focus (e.g., key risks, dates, pricing, action items)..."
              className="flex-1 bg-zinc-950/80 border border-zinc-800 rounded-2xl px-4 py-3 text-sm text-white placeholder-zinc-500 outline-none focus:border-purple-500 transition"
            />

            <div className="inline-flex bg-zinc-950/80 border border-zinc-800 rounded-2xl p-1">
              <button
                type="button"
                disabled={loading}
                onClick={() => setInputMode("text")}
                className={`px-4 py-2 rounded-xl text-sm font-medium transition ${
                  inputMode === "text"
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Paste Text
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => setInputMode("url")}
                className={`px-4 py-2 rounded-xl text-sm font-medium transition ${
                  inputMode === "url"
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Summarize URL
              </button>
            </div>
          </div>

          {/* INPUT AREA */}
          {inputMode === "text" ? (
            <textarea
              value={text}
              onChange={handleTextChange}
              placeholder="Paste your article, report, research paper, or document text here..."
              className="w-full h-64 bg-zinc-950 border border-zinc-800 rounded-3xl p-6 text-white outline-none resize-none text-[15px] leading-7 focus:border-purple-500 transition"
            />
          ) : (
            <div className="bg-zinc-950 border border-zinc-800 rounded-3xl p-6">
              <label className="block text-sm text-zinc-400 mb-2">
                Webpage or Article URL
              </label>
              <input
                type="url"
                value={urlInput}
                disabled={loading}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/article"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-3.5 text-white placeholder-zinc-500 outline-none focus:border-purple-500 transition"
              />
              <p className="text-xs text-zinc-500 mt-3">
                Fetches public article or webpage text and summarizes it directly.
              </p>
            </div>
          )}

          {/* BUTTONS */}
          <div className="flex flex-col md:flex-row gap-4 mt-6">
            <motion.button
              whileHover={loading ? {} : { scale: 1.02 }}
              whileTap={loading ? {} : { scale: 0.98 }}
              disabled={loading}
              onClick={handleSummarize}
              className="flex-1 bg-gradient-to-r from-purple-500 to-blue-500 text-white py-4 rounded-2xl font-semibold transition duration-300 shadow-lg shadow-purple-500/20 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading
                ? "Summarizing..."
                : inputMode === "url"
                  ? "Summarize URL"
                  : "Generate Summary"}
            </motion.button>

            <motion.label
              whileHover={loading ? {} : { scale: 1.02 }}
              whileTap={loading ? {} : { scale: 0.98 }}
              className={`flex-1 bg-zinc-900 border border-zinc-800 py-4 rounded-2xl text-center transition duration-300 font-medium ${
                loading
                  ? "opacity-60 cursor-not-allowed"
                  : "cursor-pointer hover:bg-zinc-800"
              }`}
            >
              Upload PDF
              <input
                type="file"
                accept="application/pdf"
                disabled={loading}
                onChange={handlePdfUpload}
                className="hidden"
              />
            </motion.label>

            {(text || urlInput || focus || summary || fileName) && (
              <motion.button
                type="button"
                whileHover={loading ? {} : { scale: 1.02 }}
                whileTap={loading ? {} : { scale: 0.98 }}
                disabled={loading}
                onClick={handleClear}
                className="bg-zinc-900 border border-zinc-800 px-6 py-4 rounded-2xl text-zinc-300 hover:text-white hover:bg-zinc-800 transition duration-300 font-medium disabled:opacity-60 disabled:cursor-not-allowed"
              >
                Clear
              </motion.button>
            )}
          </div>

          {/* FILE NAME */}
          {fileName && (
            <div className="mt-4 text-sm text-zinc-400">
              Uploaded File: {fileName}
              {pageCount > 0
                ? ` (${pageCount} ${pageCount === 1 ? "page" : "pages"})`
                : ""}
            </div>
          )}

          {/* LOADING */}
          {loading && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="mt-6 bg-zinc-900 border border-zinc-800 rounded-2xl py-4 px-5 text-zinc-300 flex items-center gap-3"
            >
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              {slowLoading
                ? "Waking up server — first summary can take up to 30–60 seconds..."
                : "Generating intelligent summary..."}
            </motion.div>
          )}

          {/* SUMMARY CARD */}
          {summary && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5 }}
              className="mt-8 bg-gradient-to-br from-zinc-950 to-zinc-900 border border-zinc-800 rounded-3xl p-7"
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5 mb-6">
                <div>
                  <div className="flex items-center gap-3 flex-wrap">
                    <h2 className="text-2xl font-semibold">Summary Output</h2>
                    {summaryEngine && (
                      <span className="text-xs px-2.5 py-1 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-300">
                        {summaryEngine === "gemini"
                          ? "Gemini AI"
                          : "Smart Extractive"}
                      </span>
                    )}
                  </div>
                  <p className="text-zinc-400 text-sm mt-1">
                    {length.charAt(0).toUpperCase() + length.slice(1)} summary in{" "}
                    {format} format.
                  </p>
                </div>

                <div className="flex flex-wrap gap-3">
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.97 }}
                    disabled={loading}
                    onClick={handleRegenerate}
                    className="bg-zinc-900 border border-zinc-700 px-4 py-3 rounded-2xl font-medium hover:bg-zinc-800 transition disabled:opacity-50"
                  >
                    Regenerate
                  </motion.button>

                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={copySummary}
                    className="bg-white text-black px-5 py-3 rounded-2xl font-medium"
                  >
                    Copy
                  </motion.button>

                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => downloadSummary("txt")}
                    className="bg-zinc-900 border border-zinc-700 px-4 py-3 rounded-2xl font-medium hover:bg-zinc-800 transition"
                  >
                    .txt
                  </motion.button>

                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => downloadSummary("md")}
                    className="bg-zinc-900 border border-zinc-700 px-4 py-3 rounded-2xl font-medium hover:bg-zinc-800 transition"
                  >
                    .md
                  </motion.button>
                </div>
              </div>

              <div className="border-t border-zinc-800 pt-6">
                <p className="text-blue-100 leading-8 text-[15px] whitespace-pre-line">
                  {summary}
                </p>
              </div>

              {/* FOLLOW-UP Q&A */}
              {qaContext && (
                <div className="border-t border-zinc-800 mt-6 pt-6">
                  <p className="text-sm font-medium text-zinc-300 mb-3">
                    Ask a follow-up question
                  </p>
                  <form onSubmit={handleAskQuestion} className="flex gap-3">
                    <input
                      type="text"
                      value={question}
                      disabled={asking}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="e.g., What are the main risks or deadlines?"
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-3 text-sm text-white placeholder-zinc-500 outline-none focus:border-purple-500 transition"
                    />
                    <button
                      type="submit"
                      disabled={asking || !question.trim()}
                      className="bg-purple-600 hover:bg-purple-500 text-white px-5 py-3 rounded-2xl text-sm font-medium transition disabled:opacity-50"
                    >
                      {asking ? "Asking..." : "Ask"}
                    </button>
                  </form>

                  {qaItems.length > 0 && (
                    <div className="mt-4 space-y-3">
                      {qaItems.map((item, idx) => (
                        <div
                          key={idx}
                          className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4"
                        >
                          <p className="text-xs text-purple-300 font-medium mb-1">
                            Q: {item.question}
                          </p>
                          <p className="text-sm text-zinc-200 leading-6 whitespace-pre-line">
                            {item.answer}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </motion.div>

        {/* RECENT HISTORY */}
        {history.length > 0 && (
          <div className="w-full max-w-4xl mt-8 bg-white/5 backdrop-blur-xl border border-zinc-800 rounded-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold">Recent Summaries</h3>
              <button
                type="button"
                onClick={() => persistHistory([])}
                className="text-xs text-zinc-400 hover:text-white transition"
              >
                Clear History
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => restoreHistoryItem(item)}
                  className="text-left bg-zinc-950/80 hover:bg-zinc-900 border border-zinc-800 rounded-2xl p-4 transition"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300">
                      {item.sourceType}
                    </span>
                    <span className="text-xs text-zinc-500">
                      {item.createdAt}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-white truncate">
                    {item.title}
                  </p>
                  <p className="text-xs text-zinc-400 mt-1">
                    {item.length} &bull; {item.format} &bull;{" "}
                    {item.summaryWords} words
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}
      </main>

      <footer className="relative z-10 text-center py-6 text-xs text-zinc-500 border-t border-purple-500/10">
        Briefly AI &bull; Smart Text, PDF &amp; URL Summarization
      </footer>
    </div>
  );
}

export default App;
