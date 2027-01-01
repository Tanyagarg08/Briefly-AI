import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import axios from "axios";
import toast, { Toaster } from "react-hot-toast";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "https://briefly-ai-backend-doas.onrender.com";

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

function App() {
  const [text, setText] = useState("");
  const [summary, setSummary] = useState("");
  const [loading, setLoading] = useState(false);
  const [slowLoading, setSlowLoading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadedFile, setUploadedFile] = useState(null);
  const [fileName, setFileName] = useState("");
  const [pdfWordCount, setPdfWordCount] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [summaryEngine, setSummaryEngine] = useState("");
  const [length, setLength] = useState("medium");
  const [format, setFormat] = useState("paragraph");

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlowLoading(true), 5000);
    return () => clearTimeout(timer);
  }, [loading]);

  const typedWords = text.trim() ? text.trim().split(/\s+/).length : 0;
  const originalWords = typedWords > 0 ? typedWords : pdfWordCount;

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
    setSummary("");
    setUploadedFile(null);
    setFileName("");
    setPdfWordCount(0);
    setPageCount(0);
    setSummaryEngine("");
  };

  const handleTextChange = (e) => {
    setText(e.target.value);
    if (uploadedFile || pdfWordCount > 0) {
      setUploadedFile(null);
      setPdfWordCount(0);
      setPageCount(0);
      setFileName("");
    }
  };

  const handleSummarize = async () => {
    if (!text.trim()) {
      toast.error("Please enter some text");
      return;
    }

    try {
      setLoading(true);
      setSummary("");
      setSummaryEngine("");

      const response = await axios.post(`${API_BASE_URL}/summarize`, {
        text,
        length,
        format,
      });

      setSummary(response.data.summary);
      setSummaryEngine(response.data.engine || "");
      toast.success("Summary generated");
    } catch (error) {
      const detail = error?.response?.data?.detail;
      toast.error(detail || "Failed to generate summary");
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
    setText("");
    setPdfWordCount(0);
    setPageCount(0);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("length", length);
    formData.append("format", format);

    try {
      setLoading(true);
      setSummary("");
      setSummaryEngine("");

      const response = await axios.post(`${API_BASE_URL}/upload-pdf`, formData, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });

      setSummary(response.data.summary);
      setPdfWordCount(response.data.original_words || 0);
      setPageCount(response.data.page_count || 0);
      setSummaryEngine(response.data.engine || "");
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
    } else if (text.trim()) {
      await handleSummarize();
    }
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
          <span>PDF Intelligence</span>
          <span>Fast Processing</span>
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
            Upload PDFs or paste large text and generate concise, readable
            summaries instantly with a modern AI-powered workflow.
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
                Paste text or drag &amp; drop a PDF (up to 10 MB) to begin.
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
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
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

          {/* TEXTAREA */}
          <textarea
            value={text}
            onChange={handleTextChange}
            placeholder="Paste your article, report, research paper, or document text here..."
            className="w-full h-64 bg-zinc-950 border border-zinc-800 rounded-3xl p-6 text-white outline-none resize-none text-[15px] leading-7 focus:border-purple-500 transition"
          />

          {/* BUTTONS */}
          <div className="flex flex-col md:flex-row gap-4 mt-6">
            <motion.button
              whileHover={loading ? {} : { scale: 1.02 }}
              whileTap={loading ? {} : { scale: 0.98 }}
              disabled={loading}
              onClick={handleSummarize}
              className="flex-1 bg-gradient-to-r from-purple-500 to-blue-500 text-white py-4 rounded-2xl font-semibold transition duration-300 shadow-lg shadow-purple-500/20 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? "Summarizing..." : "Generate Summary"}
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

            {(text || summary || fileName) && (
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
            </motion.div>
          )}
        </motion.div>
      </main>

      <footer className="relative z-10 text-center py-6 text-xs text-zinc-500 border-t border-purple-500/10">
        Briefly AI &bull; Smart Text &amp; PDF Summarization
      </footer>
    </div>
  );
}

export default App;
