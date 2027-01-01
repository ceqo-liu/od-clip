import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  FolderSearch,
  Trash2,
  X,
} from "lucide-react";
import { api, toAssetUrl } from "../api";
import { useI18n } from "../i18n";
import type { ScreenshotInfo } from "../types";
import { formatBytes, formatDate } from "../utils/format";
import type { GridColumnsChoice, SortOrder } from "./LibraryView";

interface ScreenshotGridProps {
  searchQuery: string;
  sortOrder: SortOrder;
  gridColumns: GridColumnsChoice;
  onNotify: (
    title: string,
    message: string,
    variant?: "success" | "error" | "info",
    action?: { label: string; onClick: () => void }
  ) => void;
}

/**
 * Screenshot tab of the library. Screenshots are scanned from
 * `<output_dir>/Screenshots` and intentionally never mixed into the
 * Semua/Clip/Sesi/Favorit clip tabs.
 */
export function ScreenshotGrid({
  searchQuery,
  sortOrder,
  gridColumns,
  onNotify,
}: ScreenshotGridProps) {
  const { lang, t } = useI18n();
  const [shots, setShots] = useState<ScreenshotInfo[] | null>(null);
  const [lightboxPath, setLightboxPath] = useState<string | null>(null);
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(
    null
  );
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; panX: number; panY: number; moved: boolean } | null>(null);

  // Reset zoom/pan whenever the lightbox image changes or closes.
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDragging(false);
    dragRef.current = null;
  }, [lightboxPath]);

  const reload = useCallback(async () => {
    try {
      setShots(await api.listScreenshots());
    } catch {
      setShots([]);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = (shots ?? []).filter(
      (s) => !q || s.name.toLowerCase().includes(q)
    );
    const sorted = [...filtered];
    if (sortOrder === "oldest") {
      sorted.sort((a, b) => a.created_at.localeCompare(b.created_at));
    } else if (sortOrder === "largest") {
      sorted.sort((a, b) => b.file_size_bytes - a.file_size_bytes);
    } else {
      sorted.sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    return sorted;
  }, [shots, searchQuery, sortOrder]);

  const lightboxIndex = visible.findIndex((s) => s.path === lightboxPath);
  const lightbox = lightboxIndex >= 0 ? visible[lightboxIndex] : null;

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxPath(null);
      if (e.key === "ArrowLeft" && lightboxIndex > 0) {
        setLightboxPath(visible[lightboxIndex - 1].path);
      }
      if (e.key === "ArrowRight" && lightboxIndex < visible.length - 1) {
        setLightboxPath(visible[lightboxIndex + 1].path);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox, lightboxIndex, visible]);

  const handleDelete = async (shot: ScreenshotInfo) => {
    try {
      const trashId = await api.deleteScreenshot(shot.path);
      setShots((prev) => (prev ?? []).filter((s) => s.path !== shot.path));
      setConfirmDeletePath(null);
      if (lightboxPath === shot.path) setLightboxPath(null);
      onNotify(t.library.screenshotDeleted, shot.name, "info", {
        label: t.library.undoDelete,
        onClick: () => {
          void (async () => {
            try {
              await api.restoreTrashEntry(trashId);
              await reload();
              onNotify(t.library.restoredTitle, shot.name, "success");
            } catch (err) {
              onNotify(t.library.restoreError, String(err), "error");
            }
          })();
        },
      });
    } catch (err) {
      onNotify(t.library.deleteError, String(err), "error");
    }
  };

  const handleCopy = async (shot: ScreenshotInfo) => {
    try {
      await api.copyClipToClipboard(shot.path);
      setCopiedPath(shot.path);
      window.setTimeout(() => setCopiedPath(null), 1600);
    } catch (err) {
      onNotify(t.library.copyError, String(err), "error");
    }
  };

  if (shots !== null && visible.length === 0) {
    return (
      <div className="flex h-80 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-white/[0.02] p-8 text-center">
        <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.04] ring-1 ring-white/[0.06]">
          <Camera strokeWidth={1.5} className="h-4 w-4 text-neutral-400" />
        </div>
        <div className="text-sm font-semibold text-neutral-50">
          {t.library.screenshotEmptyTitle}
        </div>
        <p className="mt-1 max-w-md text-xs leading-relaxed text-neutral-400">
          {t.library.screenshotEmptyDesc}
        </p>
      </div>
    );
  }

  return (
    <>
      <div
        className={`grid grid-cols-1 ${
          gridColumns === 6 ? "gap-3" : "gap-4"
        } ${
          gridColumns === 2
            ? "sm:grid-cols-2"
            : gridColumns === 3
              ? "sm:grid-cols-2 lg:grid-cols-3"
              : gridColumns === 4
                ? "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                : gridColumns === 5
                  ? "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
                  : gridColumns === 6
                    ? "sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6"
                    : "md:grid-cols-2 xl:grid-cols-3"
        }`}
      >
        {visible.map((shot) => {
          const isConfirmDelete = confirmDeletePath === shot.path;
          return (
            <div
              key={shot.path}
              onMouseLeave={() =>
                setConfirmDeletePath((prev) =>
                  prev === shot.path ? null : prev
                )
              }
              className="group flex flex-col overflow-hidden rounded-xl bg-neutral-900 ring-1 ring-white/[0.06] transition-colors duration-150 hover:ring-white/[0.14]"
            >
              <div
                onClick={() => setLightboxPath(shot.path)}
                className="relative aspect-video cursor-pointer overflow-hidden bg-black"
              >
                <img
                  src={toAssetUrl(shot.path, shot.file_size_bytes)}
                  alt={shot.name}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute inset-x-3 bottom-3 flex items-center justify-center gap-2 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                >
                  <button
                    type="button"
                    onClick={() => void handleCopy(shot)}
                    title={t.library.copyHint}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                      copiedPath === shot.path
                        ? "bg-[var(--accent)] text-white"
                        : "bg-black/80 text-neutral-100 hover:bg-neutral-800 hover:text-white"
                    }`}
                  >
                    {copiedPath === shot.path ? (
                      <Check strokeWidth={1.5} className="h-4 w-4" />
                    ) : (
                      <ClipboardCopy strokeWidth={1.5} className="h-4 w-4" />
                    )}
                    {t.library.copyCtrlV}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void api.revealClipInExplorer(shot.path).catch((err) =>
                        onNotify(t.library.revealError, String(err), "error")
                      )
                    }
                    title={t.library.openFolder}
                    className="rounded-lg bg-black/80 p-2 text-neutral-200 transition-colors hover:bg-neutral-800 hover:text-white"
                  >
                    <FolderSearch strokeWidth={1.5} className="h-4 w-4" />
                  </button>
                  {isConfirmDelete ? (
                    <button
                      type="button"
                      onClick={() => void handleDelete(shot)}
                      className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-rose-500"
                    >
                      {t.library.deleteConfirmBtn}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePath(shot.path)}
                      title={t.library.screenshotDelete}
                      className="rounded-lg bg-black/80 p-2 text-neutral-200 transition-colors hover:bg-rose-600 hover:text-white"
                    >
                      <Trash2 strokeWidth={1.5} className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-1 px-4 py-3">
                <div
                  className="truncate text-xs font-semibold text-neutral-100"
                  title={shot.name}
                >
                  {shot.name.replace(/\.png$/i, "")}
                </div>
                <div className="font-mono text-[11px] tabular-nums text-neutral-500">
                  {formatDate(shot.created_at, lang)}
                  {shot.width > 0 &&
                    ` • ${shot.width}×${shot.height}`}
                  {` • ${formatBytes(shot.file_size_bytes, lang)}`}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-6"
          onClick={() => setLightboxPath(null)}
        >
          <img
            src={toAssetUrl(lightbox.path, lightbox.file_size_bytes)}
            alt={lightbox.name}
            draggable={false}
            className={`max-h-full max-w-full select-none rounded-xl object-contain ${
              zoom > 1 ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in"
            }`}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transition: dragging ? "none" : "transform 150ms ease-out",
            }}
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => {
              e.stopPropagation();
              setZoom((z) => {
                const next = Math.min(4, Math.max(1, z + (e.deltaY < 0 ? 0.25 : -0.25)));
                if (next === 1) setPan({ x: 0, y: 0 });
                return next;
              });
            }}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              dragRef.current = { startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y, moved: false };
              if (zoom > 1) setDragging(true);
            }}
            onMouseMove={(e) => {
              const d = dragRef.current;
              if (!d || zoom <= 1) return;
              const dx = e.clientX - d.startX;
              const dy = e.clientY - d.startY;
              if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
              if (d.moved) setPan({ x: d.panX + dx, y: d.panY + dy });
            }}
            onMouseUp={() => {
              const d = dragRef.current;
              dragRef.current = null;
              setDragging(false);
              if (d && !d.moved) {
                // Plain click toggles zoom fit <-> 2.5x.
                if (zoom > 1) {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                } else {
                  setZoom(2.5);
                }
              }
            }}
            onMouseLeave={() => {
              dragRef.current = null;
              setDragging(false);
            }}
          />
          <button
            type="button"
            onClick={() => setLightboxPath(null)}
            className="absolute right-4 top-4 rounded-lg bg-white/[0.08] p-2 text-white transition-colors hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[rgb(var(--accent-rgb)/0.7)]"
          >
            <X strokeWidth={1.5} className="h-4 w-4" />
          </button>
          {lightboxIndex > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxPath(visible[lightboxIndex - 1].path);
              }}
              className="absolute left-4 top-1/2 -translate-y-1/2 rounded-lg bg-white/[0.08] p-2 text-white transition-colors hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[rgb(var(--accent-rgb)/0.7)]"
            >
              <ChevronLeft strokeWidth={1.5} className="h-4 w-4" />
            </button>
          )}
          {lightboxIndex < visible.length - 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxPath(visible[lightboxIndex + 1].path);
              }}
              className="absolute right-4 top-1/2 -translate-y-1/2 rounded-lg bg-white/[0.08] p-2 text-white transition-colors hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[rgb(var(--accent-rgb)/0.7)]"
            >
              <ChevronRight strokeWidth={1.5} className="h-4 w-4" />
            </button>
          )}
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-lg bg-black/80 px-3 py-2 text-xs tabular-nums text-neutral-200">
            {lightbox.name} • {formatDate(lightbox.created_at, lang)}
            {lightbox.width > 0 &&
              ` • ${lightbox.width}×${lightbox.height}`}
          </div>
        </div>
      )}
    </>
  );
}
