'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Pencil,
  RotateCcw,
  User,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type {
  LocalTechnicianOverride,
  PublicTechnicianOption,
} from '@/types';

interface UserProfileDropdownProps {
  technicians: PublicTechnicianOption[];
  selectedTechnicianKey: string;
  activeTechnicianName: string;
  profileOverrides: Record<string, LocalTechnicianOverride>;
  onSelectTechnician: (techKey: string) => void;
  onSaveProfile: (techKey: string, override: LocalTechnicianOverride) => void;
  onResetProfile: (techKey: string) => void;
}

export function UserProfileDropdown({
  technicians,
  selectedTechnicianKey,
  activeTechnicianName,
  profileOverrides,
  onSelectTechnician,
  onSaveProfile,
  onResetProfile,
}: UserProfileDropdownProps) {
  const [open, setOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftUserId, setDraftUserId] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
        setEditingKey(null);
        setValidationError(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (editingKey) {
          setEditingKey(null);
          setValidationError(null);
        } else {
          setOpen(false);
        }
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, editingKey]);

  useEffect(() => {
    if (editingKey) {
      requestAnimationFrame(() => nameInputRef.current?.focus());
    }
  }, [editingKey]);

  const startEditing = (tech: PublicTechnicianOption) => {
    const existingOverride = profileOverrides[tech.key];
    setEditingKey(tech.key);
    setDraftName(existingOverride?.name || tech.name);
    setDraftUserId(existingOverride?.clickupUserId || '');
    setValidationError(null);
  };

  const cancelEditing = () => {
    setEditingKey(null);
    setValidationError(null);
  };

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingKey) return;

    const trimmedName = draftName.trim();
    const trimmedId = draftUserId.trim();

    if (!trimmedName) {
      setValidationError('User Name cannot be empty.');
      return;
    }

    if (!trimmedId) {
      setValidationError('ClickUp User ID cannot be empty.');
      return;
    }

    if (/\s/.test(trimmedId)) {
      setValidationError('ClickUp User ID cannot contain spaces.');
      return;
    }

    onSaveProfile(editingKey, {
      name: trimmedName,
      clickupUserId: trimmedId,
    });
    setEditingKey(null);
    setValidationError(null);
    setOpen(false);
  };

  const handleSelectRow = (techKey: string) => {
    onSelectTechnician(techKey);
    setEditingKey(null);
    setValidationError(null);
    setOpen(false);
  };

  const currentTech =
    technicians.find((t) => t.key === selectedTechnicianKey) ??
    technicians[0] ??
    null;

  return (
    <div ref={containerRef} className="relative">
      <button
        id="btn-header-user-dropdown"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => !prev);
          if (open) {
            setEditingKey(null);
            setValidationError(null);
          }
        }}
        className={cn(
          'inline-flex min-h-[40px] max-w-[160px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition active:scale-[0.98]',
          open
            ? 'border-blue-600 bg-blue-50 text-blue-900'
            : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-white'
        )}
      >
        <User className="h-3.5 w-3.5 shrink-0 text-blue-700" />
        <span className="truncate">{activeTechnicianName}</span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform',
            open && 'rotate-180 text-blue-700'
          )}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="User selection and profile settings"
          className="absolute right-0 mt-2 w-[290px] origin-top-right rounded-2xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5 sm:w-[312px]"
        >
          {editingKey ? (
            <form onSubmit={handleSaveSubmit} className="p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Edit User Profile
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Saved locally on this device
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {profileOverrides[editingKey] && (
                    <button
                      type="button"
                      onClick={() => {
                        onResetProfile(editingKey);
                        setEditingKey(null);
                        setValidationError(null);
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                      title="Reset local overrides"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={cancelEditing}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    aria-label="Close edit profile"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="input-edit-user-name"
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
                >
                  User Name
                </label>
                <input
                  ref={nameInputRef}
                  id="input-edit-user-name"
                  type="text"
                  value={draftName}
                  onChange={(e) => {
                    setDraftName(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="e.g., Jacky"
                  className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="input-edit-user-id"
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
                >
                  ClickUp User ID
                </label>
                <input
                  id="input-edit-user-id"
                  type="text"
                  inputMode="numeric"
                  value={draftUserId}
                  onChange={(e) => {
                    setDraftUserId(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="e.g., 12345678"
                  className="font-mono-code min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Matches your ClickUp User ID to fetch tasks assigned to you.
                </p>
              </div>

              {validationError && (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700"
                >
                  {validationError}
                </p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  id="btn-cancel-profile-edit"
                  type="button"
                  onClick={cancelEditing}
                  className="min-h-[42px] flex-1 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  id="btn-save-profile-edit"
                  type="submit"
                  className="min-h-[42px] flex-1 rounded-xl bg-blue-700 text-xs font-bold text-white shadow-xs transition hover:bg-blue-800 active:scale-[0.98]"
                >
                  Save
                </button>
              </div>
            </form>
          ) : (
            <div className="p-2">
              <div className="px-2.5 pb-2 pt-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Active User
                </p>
                <p className="text-[11px] text-slate-400">
                  Switch technician or tap pencil to edit Name &amp; ClickUp ID
                </p>
              </div>

              <div className="max-h-64 space-y-1 overflow-y-auto">
                {technicians.map((tech) => {
                  const isActive = tech.key === selectedTechnicianKey;
                  const override = profileOverrides[tech.key];
                  const displayName = override?.name || tech.name;
                  const subtitle = override?.clickupUserId
                    ? `ID: ${override.clickupUserId}`
                    : tech.configured
                      ? 'Server ID mapped'
                      : 'No ClickUp ID set';

                  return (
                    <div
                      key={tech.key}
                      className={cn(
                        'flex items-center gap-1 rounded-xl p-1 transition',
                        isActive ? 'bg-blue-50' : 'hover:bg-slate-50'
                      )}
                    >
                      <button
                        id={`menu-select-user-${tech.key}`}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        onClick={() => handleSelectRow(tech.key)}
                        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-left"
                      >
                        <div
                          className={cn(
                            'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold',
                            isActive
                              ? 'bg-blue-700 text-white'
                              : 'bg-slate-200/80 text-slate-700'
                          )}
                        >
                          {displayName.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p
                            className={cn(
                              'truncate text-sm font-semibold',
                              isActive ? 'text-blue-950' : 'text-slate-900'
                            )}
                          >
                            {displayName}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            {subtitle}
                          </p>
                        </div>
                        {isActive && (
                          <Check className="h-4 w-4 shrink-0 text-blue-700" />
                        )}
                      </button>

                      <button
                        id={`menu-edit-user-${tech.key}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          startEditing(tech);
                        }}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white hover:text-blue-700 hover:shadow-xs"
                        aria-label={`Edit ${displayName} profile`}
                        title={`Edit ${displayName}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {currentTech && (
                <div className="mt-2 border-t border-slate-100 pt-2">
                  <button
                    id="btn-edit-current-user"
                    type="button"
                    onClick={() => startEditing(currentTech)}
                    className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-800"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit Current User ({activeTechnicianName})</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
