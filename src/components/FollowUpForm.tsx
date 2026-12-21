'use client';

import {
  Calendar,
  CheckSquare,
  CircuitBoard,
  Map,
  Plus,
  Square,
  Trash2,
  User,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type {
  FollowUpItem,
  FollowUpPriority,
  PhotoAttachment,
} from '@/types';

interface FollowUpFormProps {
  items: FollowUpItem[];
  diagrams: PhotoAttachment[];
  onChange: (nextItems: FollowUpItem[]) => void;
}

const PRIORITY_OPTIONS: Array<{
  value: FollowUpPriority;
  label: string;
  activeClass: string;
}> = [
  {
    value: 'high',
    label: 'High',
    activeClass: 'border-red-500 bg-red-50 text-red-700',
  },
  {
    value: 'medium',
    label: 'Medium',
    activeClass: 'border-amber-500 bg-amber-50 text-amber-800',
  },
  {
    value: 'low',
    label: 'Low',
    activeClass: 'border-slate-500 bg-slate-100 text-slate-700',
  },
];

function createNewFollowUp(): FollowUpItem {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `fu-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    title: '',
    completed: false,
    assignee: '',
    dueDate: '',
    priority: 'medium',
    notes: '',
    linkedAttachmentIds: [],
    source: 'manual',
  };
}

export function FollowUpForm({
  items,
  diagrams,
  onChange,
}: FollowUpFormProps) {
  const addFollowUp = () => {
    onChange([...items, createNewFollowUp()]);
  };

  const updateItem = (id: string, patch: Partial<FollowUpItem>) => {
    onChange(items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeItem = (id: string) => {
    onChange(items.filter((item) => item.id !== id));
  };

  const toggleDiagramLink = (item: FollowUpItem, attachmentId: string) => {
    const exists = item.linkedAttachmentIds.includes(attachmentId);
    const nextIds = exists
      ? item.linkedAttachmentIds.filter((id) => id !== attachmentId)
      : [...item.linkedAttachmentIds, attachmentId];
    updateItem(item.id, { linkedAttachmentIds: nextIds });
  };

  return (
    <section
      aria-labelledby="followup-heading"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2
            id="followup-heading"
            className="flex items-center gap-2 text-base font-bold text-slate-900"
          >
            <span>4. Follow-Up Actions (跟進事項)</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
              {items.length}
            </span>
          </h2>
          <p className="text-xs text-slate-500">
            Track next-visit checklist items, owners, due dates, and linked floor plans / schematics.
          </p>
        </div>

        <button
          id="btn-add-followup"
          type="button"
          onClick={addFollowUp}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-sm font-semibold text-white shadow-xs transition hover:bg-slate-800 active:scale-[0.98]"
        >
          <Plus className="h-4 w-4" />
          <span>Add Action</span>
        </button>
      </div>

      {items.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center text-xs text-slate-500">
          No follow-up actions needed. Tap <strong>Add Action</strong> if a return visit, vendor RMA, or wiring update is required.
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {items.map((item, idx) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"
            >
              <div className="flex items-start gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    updateItem(item.id, { completed: !item.completed })
                  }
                  className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-white"
                  aria-label={
                    item.completed
                      ? 'Mark follow-up incomplete'
                      : 'Mark follow-up complete'
                  }
                >
                  {item.completed ? (
                    <CheckSquare className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <Square className="h-5 w-5 text-slate-400" />
                  )}
                </button>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={item.title}
                      onChange={(e) =>
                        updateItem(item.id, { title: e.target.value })
                      }
                      placeholder={`Follow-up action #${idx + 1} (e.g. Re-pull Cat6A & re-test HDMI matrix)...`}
                      className={cn(
                        'min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-600 focus:outline-none',
                        item.completed && 'line-through text-slate-400'
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                      aria-label="Delete follow-up action"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Assignee, Due Date, Priority */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="relative">
                      <User className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={item.assignee}
                        onChange={(e) =>
                          updateItem(item.id, { assignee: e.target.value })
                        }
                        placeholder="Assignee"
                        className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                      />
                    </div>

                    <div className="relative">
                      <Calendar className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="date"
                        value={item.dueDate}
                        onChange={(e) =>
                          updateItem(item.id, { dueDate: e.target.value })
                        }
                        aria-label="Follow-up due date"
                        className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>

                    <div className="flex items-center gap-1">
                      {PRIORITY_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            updateItem(item.id, { priority: opt.value })
                          }
                          className={cn(
                            'min-h-[40px] flex-1 rounded-lg border text-xs font-semibold transition',
                            item.priority === opt.value
                              ? opt.activeClass
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Notes */}
                  <input
                    type="text"
                    value={item.notes}
                    onChange={(e) =>
                      updateItem(item.id, { notes: e.target.value })
                    }
                    placeholder="Additional context (access permit needed, after-hours window, tools required)..."
                    className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />

                  {/* Link Floor Plans / Schematics */}
                  {diagrams.length > 0 && (
                    <div className="pt-1">
                      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Link Floor Plan / Schematic (關聯平面圖或線路圖):
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {diagrams.map((diagram, dIdx) => {
                          const linked = item.linkedAttachmentIds.includes(
                            diagram.id
                          );
                          const isFloorPlan = diagram.category === 'floor_plan';
                          const shortName =
                            diagram.label?.trim() ||
                            (isFloorPlan
                              ? `Floor Plan #${dIdx + 1}`
                              : `Schematic #${dIdx + 1}`);

                          return (
                            <button
                              key={diagram.id}
                              type="button"
                              onClick={() =>
                                toggleDiagramLink(item, diagram.id)
                              }
                              className={cn(
                                'inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition',
                                linked
                                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                              )}
                            >
                              {isFloorPlan ? (
                                <Map className="h-3.5 w-3.5 text-amber-600" />
                              ) : (
                                <CircuitBoard className="h-3.5 w-3.5 text-slate-600" />
                              )}
                              <span className="max-w-[180px] truncate">
                                {shortName}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
