'use client';

import { Briefcase, Plus, Trash2 } from 'lucide-react';
import type { QuoteItem, QuoteProposalType, QuoteUrgency } from '@/types';

interface QuoteReviewSectionProps {
  items: QuoteItem[];
  handoffSummary: string;
  onItemsChange: (nextItems: QuoteItem[]) => void;
  onSummaryChange: (summary: string) => void;
}

const PROPOSAL_OPTIONS: Array<{ value: QuoteProposalType; label: string }> = [
  { value: 'replacement', label: 'Replacement / 更換零件' },
  { value: 'upgrade', label: 'System Upgrade / 系統升級' },
  { value: 'new_addition', label: 'New Addition / 新增設備' },
  { value: 'consumable', label: 'Consumable / 線材耗材' },
  { value: 'labor_followup', label: 'Follow-Up Labor / 跟進人手' },
];

const URGENCY_OPTIONS: Array<{ value: QuoteUrgency; label: string }> = [
  { value: 'immediate', label: 'Immediate / 緊急' },
  { value: 'next_visit', label: 'Next Visit / 下次跟進' },
  { value: 'optional_upgrade', label: 'Optional Upgrade / 升級建議' },
];

function createNewQuoteItem(): QuoteItem {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `qt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    equipmentName: '',
    modelOrSku: '',
    quantity: 1,
    unit: 'pcs',
    proposalType: 'replacement',
    urgency: 'next_visit',
    engineeringNotes: '',
    source: 'manual',
  };
}

export function QuoteReviewSection({
  items,
  handoffSummary,
  onItemsChange,
  onSummaryChange,
}: QuoteReviewSectionProps) {
  const addQuoteItem = () => {
    onItemsChange([...items, createNewQuoteItem()]);
  };

  const updateItem = (id: string, patch: Partial<QuoteItem>) => {
    onItemsChange(
      items.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const removeItem = (id: string) => {
    onItemsChange(items.filter((item) => item.id !== id));
  };

  return (
    <section
      aria-labelledby="quote-handoff-heading"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2
            id="quote-handoff-heading"
            className="flex items-center gap-2 text-base font-bold text-slate-900"
          >
            <Briefcase className="h-4 w-4 text-amber-700" />
            <span>5. Quote & Upgrade Handoff (報價及升級交接)</span>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
              {items.length}
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Technical specs & quantities for the quoting / sales colleague — no commercial pricing required on site.
          </p>
        </div>

        <button
          id="btn-add-quote-item"
          type="button"
          onClick={addQuoteItem}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-sm font-semibold text-amber-950 transition hover:bg-amber-100 active:scale-[0.98]"
        >
          <Plus className="h-4 w-4" />
          <span>Add Equipment</span>
        </button>
      </div>

      {/* Overall Sales Handoff Summary */}
      <div className="mt-4">
        <label
          htmlFor="field-quote-handoff-summary"
          className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Handoff Note for Sales / Quoting Team
        </label>
        <textarea
          id="field-quote-handoff-summary"
          rows={2}
          value={handoffSummary}
          onChange={(e) => onSummaryChange(e.target.value)}
          placeholder="e.g. Client interested in upgrading Boardroom mics in Q2; refer to attached Floor Plan FP-1 for ceiling mounting clearances and cable run (~15m)."
          className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
      </div>

      {/* Equipment / Parts List */}
      {items.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500">
          No replacement parts or upgrade equipment listed yet. Tap{' '}
          <strong>Add Equipment</strong> to log hardware specs for quoting.
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {items.map((item, idx) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Item #{idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => removeItem(item.id)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                  aria-label="Remove quote item"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  value={item.equipmentName}
                  onChange={(e) =>
                    updateItem(item.id, { equipmentName: e.target.value })
                  }
                  placeholder="Equipment / Part Name (e.g. Ceiling Array Mic)"
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
                <input
                  type="text"
                  value={item.modelOrSku}
                  onChange={(e) =>
                    updateItem(item.id, { modelOrSku: e.target.value })
                  }
                  placeholder="Model / Part No. (e.g. Shure MXA920W-S)"
                  className="font-mono-code min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    Qty
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={item.quantity}
                    onChange={(e) =>
                      updateItem(item.id, {
                        quantity: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    Unit
                  </label>
                  <input
                    type="text"
                    value={item.unit}
                    onChange={(e) =>
                      updateItem(item.id, { unit: e.target.value })
                    }
                    placeholder="pcs / set / m"
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    Proposal Type
                  </label>
                  <select
                    value={item.proposalType}
                    onChange={(e) =>
                      updateItem(item.id, {
                        proposalType: e.target.value as QuoteProposalType,
                      })
                    }
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {PROPOSAL_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    Urgency
                  </label>
                  <select
                    value={item.urgency}
                    onChange={(e) =>
                      updateItem(item.id, {
                        urgency: e.target.value as QuoteUrgency,
                      })
                    }
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {URGENCY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <input
                type="text"
                value={item.engineeringNotes}
                onChange={(e) =>
                  updateItem(item.id, { engineeringNotes: e.target.value })
                }
                placeholder="Engineering notes (PoE+ switch port available, ceiling tile mount, existing rack U space, etc.)..."
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
