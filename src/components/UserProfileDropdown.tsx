'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { isValidEmailAddress, normalizeEmail } from '@/lib/emailUtils';
import type { UserProfile } from '@/types';

export interface UserProfileFormPayload {
  name: string;
  clickupUserId: string;
  email?: string;
  clickupApiToken?: string;
}

interface UserProfileDropdownProps {
  users: UserProfile[];
  activeUserId: string;
  activeUserName: string;
  onSelectUser: (userId: string) => void;
  onAddUser: (payload: UserProfileFormPayload) => void;
  onEditUser: (userId: string, payload: UserProfileFormPayload) => void;
  onDeleteUser: (userId: string) => void;
}

type DropdownMode =
  | { type: 'list' }
  | { type: 'add' }
  | { type: 'edit'; userId: string };

export function UserProfileDropdown({
  users,
  activeUserId,
  activeUserName,
  onSelectUser,
  onAddUser,
  onEditUser,
  onDeleteUser,
}: UserProfileDropdownProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<DropdownMode>({ type: 'list' });
  const [draftName, setDraftName] = useState('');
  const [draftClickUpId, setDraftClickUpId] = useState('');
  const [draftEmail, setDraftEmail] = useState('');
  const [draftApiToken, setDraftApiToken] = useState('');
  const [showApiToken, setShowApiToken] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
        setMode({ type: 'list' });
        setShowApiToken(false);
        setValidationError(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (mode.type !== 'list') {
          setMode({ type: 'list' });
          setShowApiToken(false);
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
  }, [open, mode.type]);

  useEffect(() => {
    if (mode.type === 'add' || mode.type === 'edit') {
      requestAnimationFrame(() => nameInputRef.current?.focus());
    }
  }, [mode]);

  const openAddForm = () => {
    setDraftName('');
    setDraftClickUpId('');
    setDraftEmail('');
    setDraftApiToken('');
    setShowApiToken(false);
    setValidationError(null);
    setMode({ type: 'add' });
  };

  const openEditForm = (user: UserProfile) => {
    setDraftName(user.name);
    setDraftClickUpId(user.clickupUserId);
    setDraftEmail(user.email ?? '');
    setDraftApiToken(user.clickupApiToken ?? '');
    setShowApiToken(false);
    setValidationError(null);
    setMode({ type: 'edit', userId: user.id });
  };

  const cancelForm = () => {
    setMode({ type: 'list' });
    setShowApiToken(false);
    setValidationError(null);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedName = draftName.trim();
    const trimmedClickUpId = draftClickUpId.trim();
    const trimmedEmail = draftEmail.trim();
    const trimmedApiToken = draftApiToken.trim();

    if (!trimmedName) {
      setValidationError('User Name cannot be empty.');
      return;
    }

    if (!trimmedClickUpId) {
      setValidationError('ClickUp User ID cannot be empty.');
      return;
    }

    if (/\s/.test(trimmedClickUpId)) {
      setValidationError('ClickUp User ID cannot contain spaces.');
      return;
    }

    if (trimmedEmail && !isValidEmailAddress(trimmedEmail)) {
      setValidationError('Please enter a valid Sender Email address.');
      return;
    }

    if (trimmedApiToken && /\s/.test(trimmedApiToken)) {
      setValidationError('ClickUp API Token cannot contain spaces.');
      return;
    }

    const payload: UserProfileFormPayload = {
      name: trimmedName,
      clickupUserId: trimmedClickUpId,
      email: trimmedEmail ? normalizeEmail(trimmedEmail) : undefined,
      clickupApiToken: trimmedApiToken || undefined,
    };

    if (mode.type === 'add') {
      onAddUser(payload);
    } else if (mode.type === 'edit') {
      onEditUser(mode.userId, payload);
    }

    setMode({ type: 'list' });
    setShowApiToken(false);
    setValidationError(null);
    setOpen(false);
  };

  const handleSelectRow = (userId: string) => {
    onSelectUser(userId);
    setMode({ type: 'list' });
    setShowApiToken(false);
    setValidationError(null);
    setOpen(false);
  };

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
            setMode({ type: 'list' });
            setShowApiToken(false);
            setValidationError(null);
          }
        }}
        className={cn(
          'inline-flex min-h-[40px] max-w-[164px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition active:scale-[0.98]',
          open
            ? 'border-blue-600 bg-blue-50 text-blue-900'
            : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-white'
        )}
      >
        <User className="h-3.5 w-3.5 shrink-0 text-blue-700" />
        <span className="truncate">{activeUserName}</span>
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
          className="absolute right-0 mt-2 w-[308px] origin-top-right rounded-2xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5 sm:w-[336px]"
        >
          {mode.type === 'add' || mode.type === 'edit' ? (
            <form onSubmit={handleFormSubmit} className="space-y-3 p-3.5">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    {mode.type === 'add' ? 'Add New User' : 'Edit User Profile'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Saved locally on this device
                  </p>
                </div>
                <button
                  type="button"
                  onClick={cancelForm}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close form"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div>
                <label
                  htmlFor="input-dropdown-user-name"
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
                >
                  User Name
                </label>
                <input
                  ref={nameInputRef}
                  id="input-dropdown-user-name"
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
                  htmlFor="input-dropdown-clickup-id"
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
                >
                  ClickUp User ID
                </label>
                <input
                  id="input-dropdown-clickup-id"
                  type="text"
                  inputMode="numeric"
                  value={draftClickUpId}
                  onChange={(e) => {
                    setDraftClickUpId(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="e.g., 12345678"
                  className="font-mono-code min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Exact ClickUp User ID used to pull assigned tasks.
                </p>
              </div>

              <div>
                <label
                  htmlFor="input-dropdown-user-email"
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
                >
                  Sender Email
                </label>
                <input
                  id="input-dropdown-user-email"
                  type="email"
                  value={draftEmail}
                  onChange={(e) => {
                    setDraftEmail(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="jacky@intersystemcontrols.com"
                  className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Optional — defaults to jacky@intersystemcontrols.com.
                </p>
              </div>

              <div>
                <label
                  htmlFor="input-dropdown-clickup-token"
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
                >
                  ClickUp API Token
                </label>
                <div className="relative flex items-center">
                  <input
                    id="input-dropdown-clickup-token"
                    type={showApiToken ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    value={draftApiToken}
                    onChange={(e) => {
                      setDraftApiToken(e.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    placeholder="pk_..."
                    className="font-mono-code min-h-[42px] w-full rounded-xl border border-slate-300 bg-white pl-3 pr-10 text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                  <button
                    id="btn-toggle-clickup-token-visibility"
                    type="button"
                    onClick={() => setShowApiToken((prev) => !prev)}
                    className="absolute right-1 inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    aria-label={
                      showApiToken
                        ? 'Hide ClickUp API Token'
                        : 'Show ClickUp API Token'
                    }
                    title={showApiToken ? 'Hide token' : 'Show token'}
                  >
                    {showApiToken ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Optional — leave blank to use the server default token.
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
                  id="btn-cancel-user-form"
                  type="button"
                  onClick={cancelForm}
                  className="min-h-[42px] flex-1 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  id="btn-save-user-form"
                  type="submit"
                  className="min-h-[42px] flex-1 rounded-xl bg-blue-700 text-xs font-bold text-white shadow-xs transition hover:bg-blue-800 active:scale-[0.98]"
                >
                  {mode.type === 'add' ? 'Add User' : 'Save'}
                </button>
              </div>
            </form>
          ) : (
            <div className="p-2">
              <div className="px-2.5 pb-2 pt-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Users ({users.length})
                </p>
                <p className="text-[11px] text-slate-400">
                  Switch active user or tap pencil to edit profile &amp; token
                </p>
              </div>

              <div className="max-h-64 space-y-1 overflow-y-auto">
                {users.map((user) => {
                  const isActive = user.id === activeUserId;
                  const canDelete = !isActive && users.length > 1;
                  const hasCustomToken = Boolean(user.clickupApiToken?.trim());
                  const subtitle = user.clickupUserId
                    ? `ID: ${user.clickupUserId}`
                    : user.serverConfigured
                      ? 'Server ID mapped'
                      : 'No ClickUp ID set';

                  return (
                    <div
                      key={user.id}
                      className={cn(
                        'flex items-center gap-1 rounded-xl p-1 transition',
                        isActive ? 'bg-blue-50' : 'hover:bg-slate-50'
                      )}
                    >
                      <button
                        id={`menu-select-user-${user.id}`}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        onClick={() => handleSelectRow(user.id)}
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
                          {user.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p
                              className={cn(
                                'truncate text-sm font-semibold',
                                isActive ? 'text-blue-950' : 'text-slate-900'
                              )}
                            >
                              {user.name}
                            </p>
                            {hasCustomToken && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                <KeyRound className="h-2.5 w-2.5" />
                                Custom token
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-slate-500">
                            {subtitle}
                          </p>
                        </div>
                        {isActive && (
                          <Check className="h-4 w-4 shrink-0 text-blue-700" />
                        )}
                      </button>

                      <button
                        id={`menu-edit-user-${user.id}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditForm(user);
                        }}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white hover:text-blue-700 hover:shadow-xs"
                        aria-label={`Edit ${user.name}`}
                        title={`Edit ${user.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>

                      {canDelete && (
                        <button
                          id={`menu-delete-user-${user.id}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteUser(user.id);
                          }}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                          aria-label={`Delete ${user.name}`}
                          title={`Remove ${user.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-2 border-t border-slate-100 pt-2">
                <button
                  id="btn-add-new-user"
                  type="button"
                  onClick={openAddForm}
                  className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 active:scale-[0.98]"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add User</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
