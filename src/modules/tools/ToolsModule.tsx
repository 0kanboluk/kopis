import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  ArrowDown,
  ArrowUp,
  Check,
  FileImage,
  FileText,
  FolderOpen,
  Layers,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { tauriApi, type ConversionBatchResult } from "@/services/tauri";

type ToolMode = "images" | "pdf";
type ImageTargetFormat = "png" | "jpeg" | "webp" | "ico" | "pdf";
type PdfOperation = "merge" | "split";

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "ico"]);

function getExt(filePath: string): string {
  const idx = filePath.lastIndexOf(".");
  if (idx === -1) return "";
  return filePath.slice(idx + 1).toLowerCase();
}

function getBaseName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const parts = normalized.split("/");
  return parts[parts.length - 1] || filePath;
}

export const ToolsModule: React.FC = () => {
  const { t } = useTranslation();

  const [mode, setMode] = useState<ToolMode>("images");
  const [isDragOver, setIsDragOver] = useState(false);

  // Seçilen dosyalar
  const [imageFiles, setImageFiles] = useState<string[]>([]);
  const [pdfFiles, setPdfFiles] = useState<string[]>([]);
  const [pdfPageCounts, setPdfPageCounts] = useState<Record<string, number>>({});

  // Görsel dönüştürme ayarları
  const [targetFormat, setTargetFormat] = useState<ImageTargetFormat>("webp");
  const [jpegQuality, setJpegQuality] = useState<number>(88);
  const [icoMultiSize, setIcoMultiSize] = useState<boolean>(true);

  // PDF işlem ayarları
  const [pdfOp, setPdfOp] = useState<PdfOperation>("merge");
  const [pageRange, setPageRange] = useState<string>("");

  // Ortak çıktı & durum
  const [customOutputDir, setCustomOutputDir] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [lastResult, setLastResult] = useState<ConversionBatchResult | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const moodTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (moodTimerRef.current !== null) {
        window.clearTimeout(moodTimerRef.current);
      }
    };
  }, []);

  const ingestPaths = useCallback((incomingPaths: string[]) => {
    const imgs: string[] = [];
    const pdfs: string[] = [];

    for (const p of incomingPaths) {
      const ext = getExt(p);
      if (IMAGE_EXTS.has(ext)) {
        imgs.push(p);
      } else if (ext === "pdf") {
        pdfs.push(p);
      }
    }

    if (imgs.length > 0) {
      setImageFiles((prev) => {
        const seen = new Set(prev);
        const next = [...prev];
        for (const img of imgs) {
          if (!seen.has(img)) {
            seen.add(img);
            next.push(img);
          }
        }
        return next;
      });
      if (pdfs.length === 0) {
        setMode("images");
      }
    }

    if (pdfs.length > 0) {
      setPdfFiles((prev) => {
        const seen = new Set(prev);
        const next = [...prev];
        for (const pdf of pdfs) {
          if (!seen.has(pdf)) {
            seen.add(pdf);
            next.push(pdf);
          }
        }
        if (next.length === 1) {
          setPdfOp("split");
        } else if (next.length >= 2) {
          setPdfOp("merge");
        }
        return next;
      });

      for (const pdf of pdfs) {
        void tauriApi
          .getPdfPageCount(pdf)
          .then((count) => {
            setPdfPageCounts((prev) => ({ ...prev, [pdf]: count }));
          })
          .catch(() => {});
      }

      if (imgs.length === 0) {
        setMode("pdf");
      }
    }

    setErrorMsg(null);
    setLastResult(null);
  }, []);

  // Tauri native sürükle-bırak olaylarını dinle
  useEffect(() => {
    const unlistenPromise = getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === "enter" || event.payload.type === "over") {
        setIsDragOver(true);
      } else if (event.payload.type === "drop") {
        setIsDragOver(false);
        if (event.payload.paths.length > 0) {
          ingestPaths(event.payload.paths);
        }
      } else {
        setIsDragOver(false);
      }
    });

    return () => {
      void unlistenPromise.then((u) => u());
    };
  }, [ingestPaths]);

  const handleBrowseFiles = async () => {
    try {
      const selected = await openDialog({
        multiple: true,
        directory: false,
        filters:
          mode === "images"
            ? [
                {
                  name: "Images",
                  extensions: ["png", "jpg", "jpeg", "webp", "ico"],
                },
              ]
            : [{ name: "PDF", extensions: ["pdf"] }],
      });

      if (!selected) return;
      const list = Array.isArray(selected) ? selected : [selected];
      ingestPaths(list);
    } catch (err) {
      console.warn("Dosya seçici açılamadı:", err);
    }
  };

  const handleChooseOutputFolder = async () => {
    try {
      const dir = await openDialog({
        directory: true,
        multiple: false,
      });
      if (typeof dir === "string" && dir.trim()) {
        setCustomOutputDir(dir);
      }
    } catch (err) {
      console.warn("Klasör seçici açılamadı:", err);
    }
  };

  const movePdfItem = (index: number, delta: number) => {
    setPdfFiles((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const activeFiles = mode === "images" ? imageFiles : pdfFiles;

  const canConvert = useMemo(() => {
    if (processing) return false;
    if (mode === "images") return imageFiles.length > 0;
    if (pdfOp === "merge") return pdfFiles.length >= 2;
    return pdfFiles.length >= 1;
  }, [processing, mode, imageFiles.length, pdfOp, pdfFiles.length]);

  const handleRunConversion = async () => {
    if (!canConvert) return;
    setProcessing(true);
    setErrorMsg(null);
    setLastResult(null);

    if (moodTimerRef.current !== null) {
      window.clearTimeout(moodTimerRef.current);
      moodTimerRef.current = null;
    }

    // Maskotu "working" durumuna geçir
    void tauriApi.broadcastMascotMood("working");

    try {
      let result: ConversionBatchResult;

      if (mode === "images") {
        if (targetFormat === "pdf") {
          result = await tauriApi.imagesToPdf({
            inputPaths: imageFiles,
            jpegQuality,
            outputDir: customOutputDir,
          });
        } else {
          result = await tauriApi.convertImages({
            inputPaths: imageFiles,
            targetFormat,
            jpegQuality,
            icoMultiSize,
            outputDir: customOutputDir,
          });
        }
      } else if (pdfOp === "merge") {
        result = await tauriApi.mergePdfs({
          inputPaths: pdfFiles,
          outputDir: customOutputDir,
        });
      } else {
        result = await tauriApi.splitPdf({
          inputPath: pdfFiles[0],
          pageRange: pageRange.trim() || null,
          outputDir: customOutputDir,
        });
      }

      setLastResult(result);

      // Maskotu geçici olarak "success" durumuna geçir
      void tauriApi.broadcastMascotMood("success");
      moodTimerRef.current = window.setTimeout(() => {
        void tauriApi.broadcastMascotMood(null);
      }, 4000);
    } catch (err) {
      void tauriApi.broadcastMascotMood(null);
      setErrorMsg(typeof err === "string" ? err : String(err));
    } finally {
      setProcessing(false);
    }
  };

  const IMAGE_FORMATS: { id: ImageTargetFormat; label: string }[] = [
    { id: "png", label: "PNG" },
    { id: "jpeg", label: "JPEG" },
    { id: "webp", label: "WEBP" },
    { id: "ico", label: "ICO" },
    { id: "pdf", label: "PDF" },
  ];

  return (
    <div className="space-y-2.5 text-sm">
      {/* Mod Seçici: Görsel Dönüştürücü | PDF İşlemleri */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-widget bg-black/5 dark:bg-white/5 border border-glass-border">
        <button
          type="button"
          onClick={() => {
            setMode("images");
            setErrorMsg(null);
          }}
          className={`py-1.5 px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
            mode === "images"
              ? "bg-primary text-on-primary shadow-sm"
              : "text-text-muted hover:bg-[var(--color-hover-surface)]"
          }`}
        >
          <FileImage size={13} />
          <span className="truncate">{t("tools.modes.images")}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("pdf");
            setErrorMsg(null);
          }}
          className={`py-1.5 px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
            mode === "pdf"
              ? "bg-primary text-on-primary shadow-sm"
              : "text-text-muted hover:bg-[var(--color-hover-surface)]"
          }`}
        >
          <FileText size={13} />
          <span className="truncate">{t("tools.modes.pdf")}</span>
        </button>
      </div>

      {/* Sürükle-Bırak Alanı (Dropzone) */}
      <button
        type="button"
        onClick={() => void handleBrowseFiles()}
        className={`w-full glass-card p-4 text-center border-2 border-dashed transition-all flex flex-col items-center justify-center gap-1.5 ${
          isDragOver
            ? "border-accent bg-primary/35 scale-[1.01]"
            : "border-glass-border hover:border-accent/60"
        }`}
      >
        <div className="p-2 rounded-pill bg-primary/50 text-on-primary">
          <Upload size={16} />
        </div>
        <p className="text-xs font-medium text-text-main">
          {isDragOver
            ? t("tools.dropzone.activeDrop")
            : mode === "images"
            ? t("tools.dropzone.titleImages")
            : t("tools.dropzone.titlePdf")}
        </p>
        <p className="text-[11px] text-text-muted">
          {mode === "images"
            ? t("tools.dropzone.subtitleImages")
            : t("tools.dropzone.subtitlePdf")}
        </p>
      </button>

      {/* Başarı Bandı (#52B788 / #74C69D) + Klasörde Göster */}
      {lastResult && (
        <div className="px-3 py-2 rounded-widget bg-success/15 text-success border border-success/35 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <Check size={14} className="shrink-0" />
            <span className="font-medium truncate">
              {t("tools.successMsg", { count: lastResult.count })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void tauriApi.revealInFolder(lastResult.primaryPath)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-success/20 hover:bg-success/30 font-medium shrink-0 transition-colors"
          >
            <FolderOpen size={12} />
            <span>{t("tools.revealInFolder")}</span>
          </button>
        </div>
      )}

      {/* Hata Mesajı */}
      {errorMsg && (
        <div className="px-3 py-2 rounded-widget bg-error/15 text-error border border-error/30 flex items-center justify-between gap-2 text-xs">
          <span className="break-words">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="p-0.5 shrink-0"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Seçilen Dosya Listesi */}
      {activeFiles.length > 0 && (
        <section className="glass-card p-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-text-muted px-0.5">
            <span className="font-medium">
              {t("tools.filesSelected", { count: activeFiles.length })}
            </span>
            <button
              type="button"
              onClick={() => {
                if (mode === "images") setImageFiles([]);
                else setPdfFiles([]);
                setLastResult(null);
              }}
              className="hover:text-error transition-colors"
            >
              {t("tools.clearAll")}
            </button>
          </div>

          <div className="max-h-28 overflow-y-auto space-y-1 pr-0.5">
            {activeFiles.map((filePath, idx) => (
              <div
                key={filePath}
                className="px-2 py-1 rounded-lg bg-black/5 dark:bg-white/5 flex items-center justify-between gap-1.5 text-xs"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  {mode === "images" ? (
                    <FileImage size={12} className="text-accent shrink-0" />
                  ) : (
                    <FileText size={12} className="text-accent shrink-0" />
                  )}
                  <span className="truncate text-[11px]" title={filePath}>
                    {getBaseName(filePath)}
                  </span>
                  {mode === "pdf" && pdfPageCounts[filePath] !== undefined && (
                    <span className="metric-value text-[10px] px-1.5 py-0.2 rounded-pill bg-secondary/70 text-text-muted shrink-0">
                      {t("tools.pdfActions.pagesCount", {
                        count: pdfPageCounts[filePath],
                      })}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  {mode === "pdf" && pdfOp === "merge" && activeFiles.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => movePdfItem(idx, -1)}
                        className="p-0.5 text-text-muted hover:text-text-main disabled:opacity-30"
                      >
                        <ArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === activeFiles.length - 1}
                        onClick={() => movePdfItem(idx, 1)}
                        className="p-0.5 text-text-muted hover:text-text-main disabled:opacity-30"
                      >
                        <ArrowDown size={11} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (mode === "images") {
                        setImageFiles((prev) =>
                          prev.filter((p) => p !== filePath)
                        );
                      } else {
                        setPdfFiles((prev) =>
                          prev.filter((p) => p !== filePath)
                        );
                      }
                    }}
                    className="p-0.5 text-text-muted hover:text-error"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Görsel Format & Kalite Ayarları */}
      {mode === "images" ? (
        <section className="glass-card p-3 space-y-2.5">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-text-muted">
              {t("tools.targetFormat")}
            </span>
            <div className="grid grid-cols-5 gap-1">
              {IMAGE_FORMATS.map((fmt) => {
                const active = targetFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setTargetFormat(fmt.id)}
                    className={`py-1.5 rounded-lg text-xs font-medium metric-value transition-colors border ${
                      active
                        ? "bg-primary text-on-primary border-transparent"
                        : "border-glass-border text-text-muted hover:bg-[var(--color-hover-surface)]"
                    }`}
                  >
                    {fmt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* JPEG veya Görsel->PDF için Kalite & Beyaz Zemin Bilgisi */}
          {(targetFormat === "jpeg" || targetFormat === "pdf") && (
            <div className="space-y-1 pt-0.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-text-muted">{t("tools.jpegQuality")}</span>
                <span className="metric-value font-medium">%{jpegQuality}</span>
              </div>
              <input
                type="range"
                min={50}
                max={100}
                step={1}
                value={jpegQuality}
                onChange={(e) => setJpegQuality(Number(e.target.value))}
                className="w-full accent-[var(--color-accent)] cursor-pointer"
              />
              <p className="text-[10px] text-text-muted">
                {t("tools.jpegAlphaHint")}
              </p>
            </div>
          )}

          {/* ICO Boyut Seçeneği */}
          {targetFormat === "ico" && (
            <div className="space-y-1 pt-0.5">
              <span className="text-xs text-text-muted">
                {t("tools.icoModeLabel")}
              </span>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => setIcoMultiSize(true)}
                  className={`py-1 px-2 rounded-lg text-[11px] font-medium border transition-colors ${
                    icoMultiSize
                      ? "bg-primary text-on-primary border-transparent"
                      : "border-glass-border text-text-muted"
                  }`}
                >
                  {t("tools.icoMulti")}
                </button>
                <button
                  type="button"
                  onClick={() => setIcoMultiSize(false)}
                  className={`py-1 px-2 rounded-lg text-[11px] font-medium border transition-colors ${
                    !icoMultiSize
                      ? "bg-primary text-on-primary border-transparent"
                      : "border-glass-border text-text-muted"
                  }`}
                >
                  {t("tools.icoSingle")}
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
        /* PDF Birleştirme / Ayırma Ayarları */
        <section className="glass-card p-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setPdfOp("merge")}
              className={`py-1.5 px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 border transition-colors ${
                pdfOp === "merge"
                  ? "bg-primary text-on-primary border-transparent"
                  : "border-glass-border text-text-muted hover:bg-[var(--color-hover-surface)]"
              }`}
            >
              <Layers size={13} />
              <span>{t("tools.pdfActions.merge")}</span>
            </button>

            <button
              type="button"
              onClick={() => setPdfOp("split")}
              className={`py-1.5 px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 border transition-colors ${
                pdfOp === "split"
                  ? "bg-primary text-on-primary border-transparent"
                  : "border-glass-border text-text-muted hover:bg-[var(--color-hover-surface)]"
              }`}
            >
              <Scissors size={13} />
              <span>{t("tools.pdfActions.split")}</span>
            </button>
          </div>

          {pdfOp === "split" && (
            <div className="space-y-1">
              <label className="text-[11px] text-text-muted block">
                {t("tools.pdfActions.rangeLabel")}
              </label>
              <input
                type="text"
                value={pageRange}
                onChange={(e) => setPageRange(e.target.value)}
                placeholder={t("tools.pdfActions.rangePlaceholder")}
                className="w-full px-2.5 py-1.5 rounded-widget text-xs metric-value bg-[var(--color-card-surface)] border border-glass-border outline-none focus:border-accent select-text"
              />
            </div>
          )}
        </section>
      )}

      {/* Çıktı Konumu + Dönüştür Aksiyonu */}
      <section className="glass-card p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0 flex-1">
            <span className="text-[10px] uppercase tracking-wide text-text-muted block">
              {t("tools.output.label")}
            </span>
            <p
              className="text-[11px] text-text-main truncate"
              title={customOutputDir ?? t("tools.output.sameAsSource")}
            >
              {customOutputDir
                ? getBaseName(customOutputDir)
                : t("tools.output.sameAsSource")}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {customOutputDir && (
              <button
                type="button"
                onClick={() => setCustomOutputDir(null)}
                className="px-2 py-1 rounded-lg text-[11px] text-text-muted hover:text-text-main"
              >
                {t("tools.output.resetFolder")}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleChooseOutputFolder()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-secondary/65 hover:opacity-85 transition-opacity"
            >
              <FolderOpen size={12} />
              <span>{t("tools.output.chooseFolder")}</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          disabled={!canConvert}
          onClick={() => void handleRunConversion()}
          className="w-full py-2 px-3 rounded-widget text-xs font-semibold bg-primary text-on-primary hover:opacity-90 disabled:opacity-45 transition-opacity inline-flex items-center justify-center gap-1.5 shadow-sm"
        >
          <Sparkles size={14} />
          <span>
            {processing ? t("tools.converting") : t("tools.convertBtn")}
          </span>
        </button>
      </section>
    </div>
  );
};
