'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  postClickUpCommentRequest,
  updateClickUpStatusRequest,
  uploadClickUpAttachmentsSequentially,
} from '@/services/clickupSubmitService';
import {
  enqueueOfflinePost,
  listOfflineQueue,
  removeOfflineQueueItem,
  updateOfflineQueueItem,
} from '@/services/historyStorageService';
import type { QueuedClickUpPost, ServiceReport } from '@/types';

interface UseOfflinePostQueueOptions {
  getClickUpTokenForUser: (userProfileId: string) => string | undefined;
  onItemSynced?: (
    syncedReport: ServiceReport,
    queuedItem: QueuedClickUpPost
  ) => Promise<void> | void;
  onSyncBatchComplete?: (summary: {
    syncedCount: number;
    failedCount: number;
  }) => void;
}

export function useOfflinePostQueue({
  getClickUpTokenForUser,
  onItemSynced,
  onSyncBatchComplete,
}: UseOfflinePostQueueOptions) {
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [queuedItems, setQueuedItems] = useState<QueuedClickUpPost[]>([]);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [syncProgressLabel, setSyncProgressLabel] = useState<string>('');

  const syncingRef = useRef(false);
  const wasOfflineRef = useRef(false);
  const tokenResolverRef = useRef(getClickUpTokenForUser);
  const onItemSyncedRef = useRef(onItemSynced);
  const onBatchCompleteRef = useRef(onSyncBatchComplete);

  tokenResolverRef.current = getClickUpTokenForUser;
  onItemSyncedRef.current = onItemSynced;
  onBatchCompleteRef.current = onSyncBatchComplete;

  const refreshQueue = useCallback(async () => {
    const items = await listOfflineQueue();
    setQueuedItems(items);
    return items;
  }, []);

  // Load initial queue & online state on mount
  useEffect(() => {
    const initialOnline =
      typeof navigator === 'undefined' ? true : navigator.onLine;
    setIsOnline(initialOnline);
    wasOfflineRef.current = !initialOnline;
    void refreshQueue();
  }, [refreshQueue]);

  const processSingleItem = useCallback(
    async (item: QueuedClickUpPost): Promise<boolean> => {
      const clickupApiToken = tokenResolverRef.current(item.userProfileId);
      let working: QueuedClickUpPost = {
        ...item,
        status: 'syncing',
        attempts: item.attempts + 1,
        lastAttemptAt: new Date().toISOString(),
        lastError: undefined,
      };

      await updateOfflineQueueItem(working);
      setQueuedItems((prev) =>
        prev.map((entry) => (entry.id === working.id ? working : entry))
      );

      try {
        // 1. Post plain-text comment (skip if already posted in an earlier partial attempt)
        if (!working.commentPosted) {
          setSyncProgressLabel(
            `Syncing "${working.taskTitle || working.taskId}" — posting comment...`
          );
          await postClickUpCommentRequest({
            taskId: working.taskId,
            commentText: working.commentText,
            clickupApiToken,
          });
          working = { ...working, commentPosted: true };
          await updateOfflineQueueItem(working);
        }

        // 1b. Post separate Return Visit / Pending Hardware follow-up comment if queued
        if (
          working.returnVisitCommentText &&
          !working.returnVisitCommentPosted
        ) {
          setSyncProgressLabel(
            `Syncing "${working.taskTitle || working.taskId}" — posting return-visit follow-up...`
          );
          await postClickUpCommentRequest({
            taskId: working.taskId,
            commentText: working.returnVisitCommentText,
            clickupApiToken,
          });
          working = { ...working, returnVisitCommentPosted: true };
          await updateOfflineQueueItem(working);
        }

        // 2. Upload any remaining compressed attachments sequentially
        const uploadedSet = new Set(working.uploadedAttachmentIds);
        const remainingAttachments = working.attachments.filter(
          (photo) => !uploadedSet.has(photo.id)
        );

        if (remainingAttachments.length > 0) {
          const { succeededIds, failures } =
            await uploadClickUpAttachmentsSequentially({
              taskId: working.taskId,
              allPhotos: working.attachments,
              targets: remainingAttachments,
              clickupApiToken,
              onProgress: (label) =>
                setSyncProgressLabel(
                  `Syncing "${working.taskTitle || working.taskId}" — ${label}`
                ),
            });

          const mergedUploadedIds = Array.from(
            new Set([...working.uploadedAttachmentIds, ...succeededIds])
          );
          working = {
            ...working,
            uploadedAttachmentIds: mergedUploadedIds,
          };
          await updateOfflineQueueItem(working);

          if (failures.length > 0) {
            const firstErr = failures[0]?.error || 'Attachment upload failed.';
            throw new Error(
              `${failures.length} ${failures.length === 1 ? 'file' : 'files'} failed to upload (${firstErr}).`
            );
          }
        }

        // 3. Update ClickUp task status (TO BILL or FOLLOW UP REQUIRED)
        let appliedStatus: string = working.targetStatus;
        if (!working.statusUpdated) {
          setSyncProgressLabel(
            `Syncing "${working.taskTitle || working.taskId}" — setting status to ${working.targetStatus}...`
          );
          const statusResult = await updateClickUpStatusRequest({
            taskId: working.taskId,
            status: working.targetStatus,
            clickupApiToken,
          });

          if (!statusResult.ok) {
            throw new Error(
              statusResult.error ||
                `Failed to update task status to ${working.targetStatus}.`
            );
          }
          appliedStatus = statusResult.appliedStatus || working.targetStatus;
          working = { ...working, statusUpdated: true };
          await updateOfflineQueueItem(working);
        }

        // 4. Remove from queue & notify parent to update Service History + task list
        const syncedIso = new Date().toISOString();
        const syncedReport: ServiceReport = {
          ...working.reportSnapshot,
          postedToClickUpAt: syncedIso,
          ...(working.returnVisitCommentPosted
            ? { returnVisitCommentPostedAt: syncedIso }
            : {}),
          uploadedClickUpAttachmentIds: working.uploadedAttachmentIds,
          clickUpStatusUpdatedTo: appliedStatus,
          updatedAt: syncedIso,
        };

        await removeOfflineQueueItem(working.id);
        setQueuedItems((prev) =>
          prev.filter((entry) => entry.id !== working.id)
        );
        await onItemSyncedRef.current?.(syncedReport, working);
        return true;
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : 'Sync failed. Please retry.';
        const failedItem: QueuedClickUpPost = {
          ...working,
          status: 'failed',
          lastError: errorMessage,
        };
        await updateOfflineQueueItem(failedItem);
        setQueuedItems((prev) =>
          prev.map((entry) => (entry.id === failedItem.id ? failedItem : entry))
        );
        return false;
      }
    },
    []
  );

  const syncQueue = useCallback(
    async (options?: { targetId?: string; silent?: boolean }) => {
      if (syncingRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const currentItems = await listOfflineQueue();
      const targets = options?.targetId
        ? currentItems.filter((item) => item.id === options.targetId)
        : currentItems;

      if (targets.length === 0) return;

      syncingRef.current = true;
      setSyncing(true);
      let syncedCount = 0;
      let failedCount = 0;

      try {
        for (const item of targets) {
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            break;
          }
          const ok = await processSingleItem(item);
          if (ok) {
            syncedCount += 1;
          } else {
            failedCount += 1;
          }
        }
      } finally {
        syncingRef.current = false;
        setSyncing(false);
        setSyncProgressLabel('');
        await refreshQueue();
        if (!options?.silent && (syncedCount > 0 || failedCount > 0)) {
          onBatchCompleteRef.current?.({ syncedCount, failedCount });
        }
      }
    },
    [processSingleItem, refreshQueue]
  );

  // Listen for browser online/offline transitions and auto-sync when back online
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        void syncQueue();
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      wasOfflineRef.current = true;
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncQueue]);

  const enqueuePost = useCallback(
    async (item: QueuedClickUpPost): Promise<QueuedClickUpPost> => {
      const saved = await enqueueOfflinePost(item);
      await refreshQueue();
      return saved;
    },
    [refreshQueue]
  );

  const retryItem = useCallback(
    async (id: string) => {
      await syncQueue({ targetId: id });
    },
    [syncQueue]
  );

  const removeItem = useCallback(
    async (id: string) => {
      await removeOfflineQueueItem(id);
      await refreshQueue();
    },
    [refreshQueue]
  );

  const queuedTasksById = useMemo<Record<string, QueuedClickUpPost>>(() => {
    const map: Record<string, QueuedClickUpPost> = {};
    for (const item of queuedItems) {
      if (item.taskId) {
        map[item.taskId] = item;
      }
    }
    return map;
  }, [queuedItems]);

  return {
    isOnline,
    queuedItems,
    queuedTasksById,
    syncing,
    syncProgressLabel,
    enqueuePost,
    syncQueue,
    retryItem,
    removeItem,
    refreshQueue,
  };
}
