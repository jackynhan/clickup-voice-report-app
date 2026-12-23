'use client';

import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CircuitBoard,
  Download,
  Expand,
  FileText,
  Loader2,
  Map,
  Trash2,
  X,
} from 'lucide-react';
import {
  createCompressedAttachment,
  isPdfAttachment,
  isPdfFile,
} from '@/lib/imageCompression';
import type { AttachmentCategory, PhotoAttachment } from '@/types';

interface PhotoPreviewGridProps {
  photos: PhotoAttachment[];
  onChange: (nextPhotos: PhotoAttachment[]) => void;
}

function formatKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function PhotoPreviewGrid({ photos, onChange }: PhotoPreviewGridProps) {
  const [uploadingCategory, setUploadingCategory] =
    useState<AttachmentCategory | null>(null);
  const [optimizingLabel, setOptimizingLabel] = useState<string>('');
  const [diagramError, setDiagramError] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<PhotoAttachment | null>(
    null
  );

  const onsiteInputRef = useRef<HTMLInputElement | null>(null);
  const floorPlanInputRef = useRef<HTMLInputElement | null>(null);
  const schematicInputRef = useRef<HTMLInputElement | null>(null);

  const onsitePhotos = photos.filter((p) => p.category === 'onsite_photo');
  const technicalDiagrams = photos.filter(
    (p) => p.category === 'floor_plan' || p.category === 'system_schematic'
  );

  const handleFilesSelected = async (
    files: FileList | null,
    category: AttachmentCategory
  ) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    const kindLabel =
      category === 'onsite_photo'
        ? 'photo'
        : category === 'floor_plan'
          ? 'floor plan'
          : 'schematic';

    if (category !== 'onsite_photo') {
      setDiagramError(null);
    }

    setUploadingCategory(category);
    try {
      const processed: PhotoAttachment[] = [];
      const errors: string[] = [];

      for (let i = 0; i < list.length; i += 1) {
        const file = list[i];
        if (!file) continue;
        const verb = isPdfFile(file) ? 'Preparing PDF' : 'Optimizing';
        setOptimizingLabel(
          list.length > 1
            ? `${verb} ${kindLabel} ${i + 1} of ${list.length}...`
            : `${verb} ${kindLabel}...`
        );
        try {
          const item = await createCompressedAttachment(file, category);
          processed.push(item);
        } catch (err) {
          errors.push(
            err instanceof Error
              ? err.message
              : `Could not attach "${file.name}".`
          );
        }
      }

      if (processed.length > 0) {
        onChange([...photos, ...processed]);
      }
      if (errors.length > 0) {
        setDiagramError(errors.join(' '));
      }
    } finally {
      setUploadingCategory(null);
      setOptimizingLabel('');
    }
  };

  const updateAttachment = (id: string, patch: Partial<PhotoAttachment>) => {
    onChange(photos.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const removeAttachment = (id: string) => {
    onChange(photos.filter((p) => p.id !== id));
  };

  return (
    <section aria-labelledby="attachments-heading" className="space-y-4">
      <h2 id="attachments-heading" className="sr-only">
        Photos, Floor Plans, and System Schematics
      </h2>

      {/* SECTION A: ON-SITE SERVICE PHOTOS */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Camera className="h-4 w-4 text-blue-700" />
              <span>3A. On-Site Service Photos</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                {onsitePhotos.length}
              </span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Rack front/rear photos, fault evidence, before/after checks. Auto-compressed (max 1600px JPEG) for fast mobile uploads.
            </p>
          </div>

          <input
            ref={onsiteInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFilesSelected(e.target.files, 'onsite_photo');
              e.target.value = '';
            }}
          />

          <button
            id="btn-add-onsite-photo"
            type="button"
            onClick={() => onsiteInputRef.current?.click()}
            disabled={uploadingCategory === 'onsite_photo'}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-800 active:scale-[0.98] disabled:opacity-60"
          >
            {uploadingCategory === 'onsite_photo' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Camera className="h-4 w-4" />
            )}
            <span>
              {uploadingCategory === 'onsite_photo'
                ? optimizingLabel || 'Optimizing photo...'
                : 'Add Photos'}
            </span>
          </button>
        </div>

        {uploadingCategory === 'onsite_photo' && optimizingLabel && (
          <div
            role="status"
            className="mt-3 flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />
            <span>{optimizingLabel}</span>
          </div>
        )}

        {onsitePhotos.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center text-xs text-slate-500">
            No on-site photos attached yet. Tap <strong>Add Photos</strong> to take a picture or pick from gallery.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {onsitePhotos.map((photo, index) => (
              <div
                key={photo.id}
                className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/50"
              >
                <div className="relative aspect-[4/3] bg-slate-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.dataUrl}
                    alt={photo.caption || `On-site photo ${index + 1}`}
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute left-2 top-2 rounded-md bg-slate-900/75 px-2 py-0.5 text-[11px] font-medium text-white">
                    #{index + 1} · {formatKb(photo.sizeBytes)}
                  </div>
                  <div className="absolute right-2 top-2 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLightboxItem(photo)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900/75 text-white hover:bg-slate-900"
                      aria-label="Preview photo fullscreen"
                    >
                      <Expand className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAttachment(photo.id)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-red-600/90 text-white hover:bg-red-700"
                      aria-label="Remove photo"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="p-2.5">
                  <input
                    type="text"
                    value={photo.caption}
                    onChange={(e) =>
                      updateAttachment(photo.id, { caption: e.target.value })
                    }
                    placeholder="Add caption (e.g. Rack rear HDMI port 4 loose)..."
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* SECTION B: DEDICATED FLOOR PLANS & SYSTEM SCHEMATICS */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Map className="h-4 w-4 text-amber-700" />
              <span>3B. Floor Plans &amp; System Schematics / Wiring Diagrams</span>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                {technicalDiagrams.length}
              </span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Supports <strong>PDF</strong> (up to 4 MB), <strong>JPG</strong>, and <strong>PNG</strong> (max 2000px) for blueprints, cable runs, and upgrade proposals.
            </p>
          </div>

          <input
            ref={floorPlanInputRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFilesSelected(e.target.files, 'floor_plan');
              e.target.value = '';
            }}
          />
          <input
            ref={schematicInputRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFilesSelected(e.target.files, 'system_schematic');
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              id="btn-add-floor-plan"
              type="button"
              onClick={() => floorPlanInputRef.current?.click()}
              disabled={uploadingCategory === 'floor_plan'}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-xs font-bold text-amber-950 transition hover:bg-amber-100 active:scale-[0.98] sm:flex-none disabled:opacity-60"
            >
              {uploadingCategory === 'floor_plan' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Map className="h-4 w-4 text-amber-700" />
              )}
              <span>+ Floor Plan</span>
            </button>

            <button
              id="btn-add-schematic"
              type="button"
              onClick={() => schematicInputRef.current?.click()}
              disabled={uploadingCategory === 'system_schematic'}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-900 px-3.5 text-xs font-bold text-white transition hover:bg-slate-800 active:scale-[0.98] sm:flex-none disabled:opacity-60"
            >
              {uploadingCategory === 'system_schematic' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CircuitBoard className="h-4 w-4" />
              )}
              <span>+ System Schematic</span>
            </button>
          </div>
        </div>

        {(uploadingCategory === 'floor_plan' ||
          uploadingCategory === 'system_schematic') &&
          optimizingLabel && (
            <div
              role="status"
              className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-700" />
              <span>{optimizingLabel}</span>
            </div>
          )}

        {diagramError && (
          <div
            role="alert"
            className="mt-3 flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-800"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{diagramError}</span>
            </div>
            <button
              type="button"
              onClick={() => setDiagramError(null)}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-red-600 hover:bg-red-100"
              aria-label="Dismiss upload warning"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {technicalDiagrams.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-amber-200 bg-amber-50/40 px-4 py-6 text-center text-xs text-slate-600">
            No floor plans or system schematics / wiring diagrams attached. Upload PDF, JPG, or PNG blueprints and signal diagrams here so follow-up and quoting colleagues can reference them clearly.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {technicalDiagrams.map((diagram) => {
              const isFloorPlan = diagram.category === 'floor_plan';
              const isPdf = isPdfAttachment(diagram);
              return (
                <div
                  key={diagram.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/60"
                >
                  <div className="relative aspect-[16/10] bg-slate-200">
                    {isPdf ? (
                      <button
                        type="button"
                        onClick={() => setLightboxItem(diagram)}
                        className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-50 to-red-50/60 px-4 text-center transition hover:from-slate-100 hover:to-red-50"
                      >
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-red-200 bg-white shadow-xs">
                          <FileText className="h-6 w-6 text-red-600" />
                        </div>
                        <div className="max-w-full space-y-0.5">
                          <p className="truncate text-xs font-bold text-slate-900">
                            {diagram.fileName}
                          </p>
                          <p className="text-[11px] font-medium text-slate-500">
                            PDF Document · {formatKb(diagram.sizeBytes)} · Tap to view
                          </p>
                        </div>
                      </button>
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={diagram.dataUrl}
                        alt={diagram.label || diagram.caption || diagram.fileName}
                        className="h-full w-full bg-white object-contain"
                      />
                    )}
                    <div className="absolute left-2 top-2 flex items-center gap-1">
                      <span
                        className={
                          isFloorPlan
                            ? 'rounded-md bg-amber-600 px-2 py-0.5 text-[11px] font-bold text-white shadow-xs'
                            : 'rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white shadow-xs'
                        }
                      >
                        {isFloorPlan ? 'Floor Plan' : 'System Schematic'}
                      </span>
                      {isPdf && (
                        <span className="rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white shadow-xs">
                          PDF
                        </span>
                      )}
                    </div>

                    <div className="absolute right-2 top-2 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setLightboxItem(diagram)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900/75 text-white hover:bg-slate-900"
                        aria-label="Inspect diagram fullscreen"
                      >
                        <Expand className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeAttachment(diagram.id)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-red-600/90 text-white hover:bg-red-700"
                        aria-label="Remove diagram"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 p-2.5">
                    <input
                      type="text"
                      value={diagram.label ?? ''}
                      onChange={(e) =>
                        updateAttachment(diagram.id, { label: e.target.value })
                      }
                      placeholder={
                        isFloorPlan
                          ? 'Diagram Ref (e.g. 18F Ceiling Mic Layout)'
                          : 'Schematic Ref (e.g. Q-SYS + HDMI Matrix Signal Flow)'
                      }
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={diagram.caption}
                      onChange={(e) =>
                        updateAttachment(diagram.id, { caption: e.target.value })
                      }
                      placeholder="Markup notes / cable lengths / revision details..."
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span className="truncate">{diagram.fileName}</span>
                      <span className="shrink-0">{formatKb(diagram.sizeBytes)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Lightbox Modal */}
      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Attachment preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">
                  {lightboxItem.label || lightboxItem.fileName}
                </p>
                {lightboxItem.caption && (
                  <p className="truncate text-xs text-slate-600">
                    {lightboxItem.caption}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {isPdfAttachment(lightboxItem) && (
                  <a
                    href={lightboxItem.dataUrl}
                    download={lightboxItem.fileName}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download PDF</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxItem(null)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"
                  aria-label="Close preview"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="max-h-[75vh] overflow-auto bg-slate-100 p-2">
              {isPdfAttachment(lightboxItem) ? (
                <iframe
                  src={lightboxItem.dataUrl}
                  title={lightboxItem.label || lightboxItem.fileName}
                  className="h-[70vh] w-full rounded-lg border border-slate-200 bg-white"
                />
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={lightboxItem.dataUrl}
                  alt={lightboxItem.caption || lightboxItem.fileName}
                  className="mx-auto max-h-[70vh] w-auto object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

