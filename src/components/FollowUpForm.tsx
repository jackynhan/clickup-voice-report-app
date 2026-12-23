'use client';

import {
  Calendar,
  CheckSquare,
  CircuitBoard,
  Map,
  Plus,
  Sparkles,
  Square,
  Trash2,
  User,
  Wrench,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { getFollowUpItemType } from '@/services/reportFormatter';
import type {
  FollowUpItem,
  FollowUpPriority,
  FollowUpType,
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

function createNewFollowUp(type: FollowUpType): FollowUpItem {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `fu-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    type,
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
  const salesItems = items.filter(
    (item) => getFollowUpItemType(item) === 'sales_upgrade'
  );
  const returnVisitItems = items.filter(
    (item) => getFollowUpItemType(item) === 'return_visit'
  );

  const addFollowUp = (type: FollowUpType) => {
    onChange([...items, createNewFollowUp(type)]);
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

  const renderFollowUpCard = (item: FollowUpItem, idx: number) => {
    const itemType = getFollowUpItemType(item);
    const isSales = itemType === 'sales_upgrade';

    return (
      <div
        key={item.id}
        className={cn(
          'rounded-xl border p-3.5',
          isSales
            ? 'border-indigo-200 bg-indigo-50/40'
            : 'border-amber-200 bg-amber-50/35'
        )}
      >
        {/* Top Row: Type Switcher Pill + Delete */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Follow-up category"
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs"
          >
            <button
              type="button"
              onClick={() => updateItem(item.id, { type: 'sales_upgrade' })}
              className={cn(
                'inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition',
                isSales
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              )}
            >
              <Sparkles className="h-3 w-3" />
              <span>Sales / Upgrade</span>
            </button>
            <button
              type="button"
              onClick={() => updateItem(item.id, { type: 'return_visit' })}
              className={cn(
                'inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition',
                !isSales
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              )}
            >
              <Wrench className="h-3 w-3" />
              <span>Return Visit</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => removeItem(item.id)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
            aria-label="Delete follow-up action"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-start gap-2.5">
          <button
            type="button"
            onClick={() => updateItem(item.id, { completed: !item.completed })}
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
            <input
              type="text"
              value={item.title}
              onChange={(e) => updateItem(item.id, { title: e.target.value })}
              placeholder={
                isSales
                  ? `Sales / upgrade opportunity #${idx + 1} (e.g. Quote Wi-Fi 6 access point upgrade)...`
                  : `Return visit action #${idx + 1} (e.g. Return to install backordered HDMI extender)...`
              }
              className={cn(
                'min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-600 focus:outline-none',
                item.completed && 'line-through text-slate-400'
              )}
            />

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
                  placeholder={isSales ? 'Sales / Estimator' : 'Assignee'}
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
              onChange={(e) => updateItem(item.id, { notes: e.target.value })}
              placeholder={
                isSales
                  ? 'Upgrade context, client request, recommended hardware or scope...'
                  : 'Pending part/RMA details, wrong equipment on site, return visit requirements...'
              }
              className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />

            {/* Link Floor Plans / Schematics */}
            {diagrams.length > 0 && (
              <div className="pt-1">
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Link Floor Plan / System Schematic:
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
                        onClick={() => toggleDiagramLink(item, diagram.id)}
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
    );
  };

  return (
    <section
      aria-labelledby="followup-heading"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 space-y-4"
    >
      <div className="border-b border-slate-100 pb-3">
        <h2
          id="followup-heading"
          className="flex items-center gap-2 text-base font-bold text-slate-900"
        >
          <span>4. Follow-Up Actions</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
            {items.length}
          </span>
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Categorize follow-ups so sales upgrades route to ClickUp <strong>&ldquo;sale V2&rdquo;</strong> and pending hardware return visits post a dedicated follow-up alert on this task.
        </p>
      </div>

      {/* GROUP A: SALES / UPGRADE FOLLOW-UPS */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              <span>Sales / Upgrade Follow-Ups</span>
              <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                {salesItems.length}
              </span>
              <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                Routes to &ldquo;sale V2&rdquo;
              </span>
            </h3>
            <p className="text-[11px] text-slate-500">
              Client upgrade requests or technician-recommended equipment replacements.
            </p>
          </div>

          <button
            id="btn-add-sales-followup"
            type="button"
            onClick={() => addFollowUp('sales_upgrade')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 text-xs font-bold text-indigo-900 transition hover:bg-indigo-100 active:scale-[0.98]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Sales / Upgrade</span>
          </button>
        </div>

        {salesItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-indigo-200/80 bg-indigo-50/25 px-3.5 py-4 text-center text-xs text-slate-500">
            No sales or upgrade recommendations. Tap <strong>Add Sales / Upgrade</strong> if the client wants a quote or equipment upgrade.
          </div>
        ) : (
          <div className="space-y-2.5">
            {salesItems.map((item, idx) => renderFollowUpCard(item, idx))}
          </div>
        )}
      </div>

      <div className="border-t border-slate-100" />

      {/* GROUP B: RETURN VISIT / PENDING HARDWARE */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-900">
              <Wrench className="h-4 w-4 text-amber-600" />
              <span>Return Visit / Pending Hardware</span>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                {returnVisitItems.length}
              </span>
              <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                Separate comment · FOLLOW UP REQUIRED
              </span>
            </h3>
            <p className="text-[11px] text-slate-500">
              Wrong equipment on site, hardware not arrived yet, or waiting on parts/RMA.
            </p>
          </div>

          <button
            id="btn-add-return-visit-followup"
            type="button"
            onClick={() => addFollowUp('return_visit')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-950 transition hover:bg-amber-100 active:scale-[0.98]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Return Visit</span>
          </button>
        </div>

        {returnVisitItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-amber-200/80 bg-amber-50/25 px-3.5 py-4 text-center text-xs text-slate-500">
            No return visit or pending hardware items. Leave blank when the visit is ready to move to <strong>TO BILL</strong>.
          </div>
        ) : (
          <div className="space-y-2.5">
            {returnVisitItems.map((item, idx) => renderFollowUpCard(item, idx))}
          </div>
        )}
      </div>
    </section>
  );
}

