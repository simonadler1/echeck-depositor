import { useState, useRef, useCallback, useMemo } from "react";
import * as pdfjsLib from "pdfjs-dist";
import "./App.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

type Tab = "front" | "back";

function App() {
  const [checkFrontUrl, setCheckFrontUrl] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("front");
  const [endorseName, setEndorseName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [checkAspect, setCheckAspect] = useState("16 / 7");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ─── PDF Processing ─────────────────────────────────
  const processCheckPdf = useCallback(async (file: File) => {
    const isPdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      alert("Please upload a PDF file.");
      return;
    }

    setIsProcessing(true);

    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const pdf = await pdfjsLib.getDocument({ data }).promise;
      const page = await pdf.getPage(1);

      const scale = 3;
      const viewport = page.getViewport({ scale });

      // Render full page
      const fullCanvas = document.createElement("canvas");
      fullCanvas.width = viewport.width;
      fullCanvas.height = viewport.height;
      await page.render({ canvasContext: fullCanvas.getContext("2d")!, viewport }).promise;

      // Crop to check portion and rotate 180°
      // Skip top ~1.5% (blank margin) and bottom ~1% (near instructions)
      const cropStart = Math.floor(viewport.height * 0.015);
      const cropEnd = Math.floor(viewport.height * 0.295);
      const cropHeight = cropEnd - cropStart;
      const checkCanvas = document.createElement("canvas");
      checkCanvas.width = viewport.width;
      checkCanvas.height = cropHeight;
      const checkCtx = checkCanvas.getContext("2d")!;

      checkCtx.save();
      checkCtx.translate(viewport.width, cropHeight);
      checkCtx.rotate(Math.PI);
      checkCtx.drawImage(
        fullCanvas,
        0,
        cropStart,
        viewport.width,
        cropHeight,
        0,
        0,
        viewport.width,
        cropHeight
      );
      checkCtx.restore();

      setCheckAspect(`${viewport.width} / ${cropHeight}`);
      setCheckFrontUrl(checkCanvas.toDataURL("image/png"));
      setActiveTab("front");
    } catch (err) {
      console.error("PDF processing error:", err);
      alert("Could not process this PDF. Please try a valid eCheck file.");
    } finally {
      setIsProcessing(false);
    }
  }, []);

  // ─── Drag & Drop ────────────────────────────────────
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) processCheckPdf(file);
    },
    [processCheckPdf]
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) processCheckPdf(file);
    },
    [processCheckPdf]
  );

  // ─── Generate Back Image ────────────────────────────
  // Draws endorsement on portrait canvas, then rotates to landscape
  const generateBackImage = useCallback((): string => {
    const ar = checkAspect.split(" / ").map(Number);
    const checkW = ar[0] || 2790;
    const checkH = ar[1] || 858;
    const scale = 1800 / checkW;

    // Step 1: Draw endorsement on portrait canvas
    const pw = Math.round(checkH * scale);
    const ph = Math.round(checkW * scale);
    const portrait = document.createElement("canvas");
    portrait.width = pw;
    portrait.height = ph;
    const pctx = portrait.getContext("2d")!;

    // White background
    pctx.fillStyle = "#ffffff";
    pctx.fillRect(0, 0, pw, ph);

    // Endorsement zone at top (~25% of height)
    const ezH = Math.floor(ph * 0.25);
    pctx.strokeStyle = "#cccccc";
    pctx.lineWidth = 3;
    pctx.strokeRect(20, 20, pw - 40, ezH);

    // "ENDORSE HERE" label
    pctx.fillStyle = "#999999";
    pctx.font = "bold 20px system-ui, sans-serif";
    pctx.textAlign = "left";
    pctx.fillText("ENDORSE HERE", 36, 52);

    // Signature lines
    const lineStartY = 85;
    const lineGap = 50;
    for (let i = 0; i < 3; i++) {
      const y = lineStartY + i * lineGap;
      pctx.strokeStyle = "#cccccc";
      pctx.lineWidth = 1.5;
      pctx.beginPath();
      pctx.moveTo(i === 0 ? 60 : 36, y);
      pctx.lineTo(pw - 36, y);
      pctx.stroke();
    }

    // X mark
    pctx.fillStyle = "#aaaaaa";
    pctx.font = "bold 24px system-ui";
    pctx.fillText("X", 36, lineStartY - 4);

    // User's endorsement
    pctx.fillStyle = "#1a1a2e";
    if (endorseName) {
      pctx.font = "44px Caveat, cursive";
      pctx.fillText(endorseName, 68, lineStartY - 6);
    }

    pctx.font = "34px Caveat, cursive";
    pctx.fillText("For Mobile Deposit Only", 40, lineStartY + lineGap - 6);

    if (accountNumber) {
      pctx.font = "30px Caveat, cursive";
      pctx.fillText(`Acct# ${accountNumber}`, 40, lineStartY + lineGap * 2 - 6);
    }

    // Separator
    const sepY = ezH + 30;
    pctx.strokeStyle = "#aaaaaa";
    pctx.lineWidth = 2;
    pctx.beginPath();
    pctx.moveTo(20, sepY);
    pctx.lineTo(pw - 20, sepY);
    pctx.stroke();

    pctx.fillStyle = "#999999";
    pctx.font = "bold 14px system-ui, sans-serif";
    pctx.textAlign = "center";
    pctx.fillText(
      "DO NOT WRITE, STAMP, OR SIGN BELOW THIS LINE",
      pw / 2,
      sepY + 22
    );

    // Step 2: Rotate portrait to landscape (-90° so endorsement is on left)
    const canvas = document.createElement("canvas");
    canvas.width = ph;
    canvas.height = pw;
    const ctx = canvas.getContext("2d")!;

    ctx.save();
    ctx.translate(0, pw);
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(portrait, 0, 0);
    ctx.restore();

    return canvas.toDataURL("image/png");
  }, [checkAspect, endorseName, accountNumber]);

  // Live preview of the back image
  const checkBackUrl = useMemo(() => {
    if (!checkFrontUrl) return null;
    return generateBackImage();
  }, [checkFrontUrl, generateBackImage]);

  // ─── Download helper ────────────────────────────────
  const downloadImage = useCallback((dataUrl: string, filename: string) => {
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, []);

  // ─── Reset ──────────────────────────────────────────
  const reset = useCallback(() => {
    setCheckFrontUrl(null);
    setActiveTab("front");
    setEndorseName("");
    setAccountNumber("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  // ─── Upload View ────────────────────────────────────
  if (!checkFrontUrl) {
    return (
      <div className="app">
        <header className="header">
          <h1>eCheck Deposit</h1>
          <p>Prepare your eCheck for mobile deposit</p>
        </header>

        <main className="upload-container">
          <div
            className={`dropzone${isDragging ? " dragging" : ""}${isProcessing ? " processing" : ""}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf"
              onChange={handleFileChange}
              hidden
            />

            {isProcessing ? (
              <>
                <div className="spinner" />
                <p className="processing-text">Processing check&hellip;</p>
              </>
            ) : (
              <>
                <svg
                  className="upload-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                >
                  <path
                    d="M12 16V4m0 0L8 8m4-4l4 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M2 17l.621 2.485A2 2 0 004.561 21h14.878a2 2 0 001.94-1.515L22 17"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <p className="dropzone-title">Upload eCheck PDF</p>
                <p className="dropzone-sub">Drag & drop or tap to browse</p>
                <p className="dropzone-hint">PDF files only</p>
              </>
            )}
          </div>
        </main>
      </div>
    );
  }

  // ─── Deposit View ───────────────────────────────────
  return (
    <div className="app fade-in">
      <header className="header compact">
        <h1>eCheck Deposit</h1>
        <button className="reset-btn" onClick={reset}>
          New Check
        </button>
      </header>

      {/* Tab Bar */}
      <div className="tabs">
        <button
          className={`tab${activeTab === "front" ? " active" : ""}`}
          onClick={() => setActiveTab("front")}
        >
          Front
        </button>
        <button
          className={`tab${activeTab === "back" ? " active" : ""}`}
          onClick={() => setActiveTab("back")}
        >
          Back
        </button>
      </div>

      {/* Check Display */}
      <main className="check-stage">
        {activeTab === "front" ? (
          <div className="scan-view fade-in" key="front">
            <span className="check-label">Front of Check</span>
            <div className="scan-surface">
              <img
                src={checkFrontUrl}
                alt="Front of check"
                className="check-img"
              />
            </div>
          </div>
        ) : (
          <div className="scan-view fade-in" key="back">
            <span className="check-label">Back of Check</span>
            <div className="scan-surface">
              {checkBackUrl && (
                <img
                  src={checkBackUrl}
                  alt="Back of check"
                  className="check-img"
                />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Endorsement Form (Back tab) */}
      {activeTab === "back" && (
        <div className="endorse-form fade-in">
          <div className="form-group">
            <label htmlFor="endorseName">Endorsement Name</label>
            <input
              id="endorseName"
              type="text"
              value={endorseName}
              onChange={(e) => setEndorseName(e.target.value)}
              placeholder="Your full name"
              autoComplete="name"
            />
          </div>

          <div className="form-group">
            <label>Deposit Instruction</label>
            <div className="static-field">For Mobile Deposit Only</div>
          </div>

          <div className="form-group">
            <label htmlFor="accountNumber">Account Number (optional)</label>
            <input
              id="accountNumber"
              type="text"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="Your bank account number"
              autoComplete="off"
            />
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div className="actions">
        <button
          className="btn secondary"
          onClick={() =>
            downloadImage(checkFrontUrl, "check-front.png")
          }
        >
          Save Front
        </button>
        <button
          className="btn primary"
          onClick={() =>
            checkBackUrl && downloadImage(checkBackUrl, "check-back.png")
          }
          disabled={!endorseName}
        >
          Save Back
        </button>
      </div>
    </div>
  );
}

export default App;
