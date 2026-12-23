'use client';

import {
  Building2,
  Calendar,
  Clock,
  FolderKanban,
  MapPin,
  Minus,
  Plus,
  User,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  calculateDurationMinutes,
  formatDuration,
  to12HourTime,
  to24HourTime,
} from '@/services/reportFormatter';
import type { ServiceReport, ServiceStatus } from '@/types';

interface InputConfirmationCardProps {
  report: ServiceReport;
  onChange: (patch: Partial<ServiceReport>) => void;
}

const DURATION_PRESETS = [
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '1.5h', minutes: 90 },
  { label: '2h', minutes: 120 },
  { label: '3h', minutes: 180 },
  { label: '4h', minutes: 240 },
];

const SERVICE_STATUS_OPTIONS: Array<{
  value: ServiceStatus;
  label: string;
  activeClass: string;
}> = [
  {
    value: 'completed',
    label: 'Completed',
    activeClass: 'border-emerald-600 bg-emerald-50 text-emerald-800',
  },
  {
    value: 'follow_up_required',
    label: 'Follow-Up Required',
    activeClass: 'border-amber-600 bg-amber-50 text-amber-900',
  },
  {
    value: 'pending_parts',
    label: 'Pending Parts',
    activeClass: 'border-orange-600 bg-orange-50 text-orange-900',
  },
  {
    value: 'monitoring',
    label: 'Monitoring',
    activeClass: 'border-blue-600 bg-blue-50 text-blue-800',
  },
];

export function InputConfirmationCard({
  report,
  onChange,
}: InputConfirmationCardProps) {
  const handleTimeChange = (field: 'startTime' | 'endTime', value: string) => {
    const nextStart = field === 'startTime' ? value : report.startTime;
    const nextEnd = field === 'endTime' ? value : report.endTime;
    const computed = calculateDurationMinutes(nextStart, nextEnd);
    onChange({
      [field]: value,
      ...(computed !== null && computed > 0
        ? { workDurationMinutes: computed }
        : {}),
    });
  };

  const adjustDuration = (delta: number) => {
    const next = Math.max(0, report.workDurationMinutes + delta);
    onChange({ workDurationMinutes: next });
  };

  return (
    <section
      aria-labelledby="context-card-heading"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2
            id="context-card-heading"
            className="text-base font-bold text-slate-900"
          >
            1. Job Context & Time Tracked
          </h2>
          <p className="text-xs text-slate-500">
            Confirm pre-filled ClickUp task details and on-site work duration.
          </p>
        </div>

        {report.taskCustomId || report.taskId ? (
          <span className="font-mono-code rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">
            {report.taskCustomId ?? report.taskId}
          </span>
        ) : (
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
            Ad-Hoc Report
          </span>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        {/* Task Title */}
        <div className="sm:col-span-2">
          <label
            htmlFor="field-task-title"
            className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            Task / Service Title
          </label>
          <input
            id="field-task-title"
            type="text"
            value={report.taskTitle}
            onChange={(e) => onChange({ taskTitle: e.target.value })}
            placeholder="e.g. Boardroom 18F — Q-SYS DSP Echo & HDMI Matrix Check"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        {/* Client Name */}
        <div>
          <label
            htmlFor="field-client-name"
            className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            <Building2 className="h-3.5 w-3.5 text-slate-400" />
            Client Name
          </label>
          <input
            id="field-client-name"
            type="text"
            value={report.clientName}
            onChange={(e) => onChange({ clientName: e.target.value })}
            placeholder="Client / Company Name"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        {/* Project / List */}
        <div>
          <label
            htmlFor="field-project-name"
            className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            <FolderKanban className="h-3.5 w-3.5 text-slate-400" />
            Project / ClickUp List
          </label>
          <div className="grid grid-cols-2 gap-2">
            <input
              id="field-project-name"
              type="text"
              value={report.projectName}
              onChange={(e) => onChange({ projectName: e.target.value })}
              placeholder="Project"
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            <input
              id="field-list-name"
              type="text"
              value={report.listName}
              onChange={(e) => onChange({ listName: e.target.value })}
              placeholder="List"
              aria-label="ClickUp list name"
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
        </div>

        {/* Site Location */}
        <div>
          <label
            htmlFor="field-site-location"
            className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            <MapPin className="h-3.5 w-3.5 text-slate-400" />
            Location (Full Site Address + Postal Code)
          </label>
          <input
            id="field-site-location"
            type="text"
            value={report.siteLocation}
            onChange={(e) => onChange({ siteLocation: e.target.value })}
            placeholder="Full site address including postal code"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        {/* Technician Name */}
        <div>
          <label
            htmlFor="field-technician"
            className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            <User className="h-3.5 w-3.5 text-slate-400" />
            Prepared By (Technician)
          </label>
          <input
            id="field-technician"
            type="text"
            value={report.technicianName}
            onChange={(e) => onChange({ technicianName: e.target.value })}
            placeholder="e.g., Jacky"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        {/* Service Date & Start/End Times */}
        <div className="sm:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="field-service-date"
              className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              Service Date
            </label>
            <input
              id="field-service-date"
              type="date"
              value={report.serviceDate}
              onChange={(e) => onChange({ serviceDate: e.target.value })}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="field-start-time"
              className="mb-1 flex items-center justify-between gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              <span>Start Time</span>
              {report.startTime && (
                <span className="font-medium normal-case text-blue-700">
                  {to12HourTime(report.startTime)}
                </span>
              )}
            </label>
            <input
              id="field-start-time"
              type="time"
              value={to24HourTime(report.startTime)}
              onChange={(e) => handleTimeChange('startTime', e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="field-end-time"
              className="mb-1 flex items-center justify-between gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              <span>End Time</span>
              {report.endTime && (
                <span className="font-medium normal-case text-blue-700">
                  {to12HourTime(report.endTime)}
                </span>
              )}
            </label>
            <input
              id="field-end-time"
              type="time"
              value={to24HourTime(report.endTime)}
              onChange={(e) => handleTimeChange('endTime', e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
        </div>

        {/* Work Time Tracked */}
        <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-blue-700" />
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Work Time Tracked
              </span>
              {(report.startTime || report.endTime) && (
                <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 border border-slate-200">
                  {[
                    report.startTime ? to12HourTime(report.startTime) : '',
                    report.endTime ? to12HourTime(report.endTime) : '',
                  ]
                    .filter(Boolean)
                    .join(' - ')}
                </span>
              )}
            </div>
            <span className="font-mono-code text-base font-bold tabular-nums text-blue-800">
              {formatDuration(report.workDurationMinutes)}
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl border border-slate-300 bg-white">
              <button
                id="btn-duration-minus"
                type="button"
                onClick={() => adjustDuration(-15)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-slate-700 hover:bg-slate-50 active:bg-slate-100 rounded-l-xl"
                aria-label="Subtract 15 minutes"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                id="field-duration-minutes"
                type="number"
                min={0}
                step={5}
                value={report.workDurationMinutes}
                onChange={(e) =>
                  onChange({
                    workDurationMinutes: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                aria-label="Work duration in minutes"
                className="w-16 border-x border-slate-200 bg-transparent text-center text-sm font-semibold tabular-nums text-slate-900 focus:outline-none"
              />
              <button
                id="btn-duration-plus"
                type="button"
                onClick={() => adjustDuration(15)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-slate-700 hover:bg-slate-50 active:bg-slate-100 rounded-r-xl"
                aria-label="Add 15 minutes"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {DURATION_PRESETS.map((preset) => (
                <button
                  key={preset.minutes}
                  type="button"
                  onClick={() =>
                    onChange({ workDurationMinutes: preset.minutes })
                  }
                  className={cn(
                    'min-h-[38px] rounded-lg border px-2.5 text-xs font-semibold transition',
                    report.workDurationMinutes === preset.minutes
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Service Status */}
        <div className="sm:col-span-2">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            Service Outcome Status
          </span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {SERVICE_STATUS_OPTIONS.map((opt) => {
              const active = report.serviceStatus === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChange({ serviceStatus: opt.value })}
                  className={cn(
                    'min-h-[44px] rounded-xl border px-2.5 py-2 text-xs font-semibold transition active:scale-[0.98]',
                    active
                      ? opt.activeClass
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
