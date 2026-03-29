/**
 * Enhanced Offline Queue for Iteration Management
 * Supports iteration CRUD operations with background sync and retry logic
 */

import browser from 'webextension-polyfill';
import {
  IterationApiClient,
  CreateIterationRequest,
  UpdateIterationRequest,
} from '../lib/api/iterations';
import {
  SavedPromptsApiClient,
  CreateSavedPromptRequest,
} from '../lib/api/saved-prompts';

type OperationType =
  | 'CREATE_ITERATION'
  | 'UPDATE_ITERATION'
  | 'DELETE_ITERATION'
  | 'SET_ACTIVE_ITERATION'
  | 'TOGGLE_BOOKMARK'
  | 'CREATE_SAVED_PROMPT'
  | 'TOGGLE_FAVORITE'
  | 'USE_PROMPT';

interface QueuedOperation {
  id: string;
  type: OperationType;
  data: any;
  timestamp: number;
  retryCount: number;
  lastAttempt?: number;
  maxRetries: number;
}

interface QueueStatus {
  pending: number;
  failed: number;
  processing: boolean;
  lastSyncAt: number | null;
}

const STORAGE_KEY = 'iteration_offline_queue';
const SYNC_STATUS_KEY = 'iteration_sync_status';
const DEFAULT_MAX_RETRIES = 5;
const RETRY_DELAYS = [1000, 2000, 4000, 8000, 16000];
const PROCESS_INTERVAL_MS = 30000; // 30 seconds

/**
 * Enhanced Offline Queue Manager for Iterations
 */
export class IterationOfflineQueue {
  private iterationClient: IterationApiClient;
  private savedPromptsClient: SavedPromptsApiClient | null;
  private processing = false;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private onSyncCallbacks: Array<(status: QueueStatus) => void> = [];

  constructor(
    iterationClient: IterationApiClient,
    savedPromptsClient: SavedPromptsApiClient | null = null
  ) {
    this.iterationClient = iterationClient;
    this.savedPromptsClient = savedPromptsClient;
    this.startBackgroundProcessor();
    this.setupOnlineListener();
  }

  /**
   * Queue a create iteration operation
   */
  async queueCreateIteration(data: CreateIterationRequest): Promise<string> {
    return this.addToQueue('CREATE_ITERATION', data);
  }

  /**
   * Queue an update iteration operation
   */
  async queueUpdateIteration(iterationId: string, data: UpdateIterationRequest): Promise<string> {
    return this.addToQueue('UPDATE_ITERATION', { iterationId, ...data });
  }

  /**
   * Queue a delete iteration operation
   */
  async queueDeleteIteration(iterationId: string): Promise<string> {
    return this.addToQueue('DELETE_ITERATION', { iterationId });
  }

  /**
   * Queue a set-active operation
   */
  async queueSetActive(iterationId: string): Promise<string> {
    return this.addToQueue('SET_ACTIVE_ITERATION', { iterationId });
  }

  /**
   * Queue a toggle-bookmark operation
   */
  async queueToggleBookmark(iterationId: string): Promise<string> {
    return this.addToQueue('TOGGLE_BOOKMARK', { iterationId });
  }

  /**
   * Queue a create saved prompt operation
   */
  async queueCreateSavedPrompt(data: CreateSavedPromptRequest): Promise<string> {
    return this.addToQueue('CREATE_SAVED_PROMPT', data);
  }

  /**
   * Get current queue status
   */
  async getStatus(): Promise<QueueStatus> {
    const queue = await this.getQueue();
    const pending = queue.filter((op) => op.retryCount < op.maxRetries).length;
    const failed = queue.filter((op) => op.retryCount >= op.maxRetries).length;
    const syncStatus = await this.getSyncStatus();

    return {
      pending,
      failed,
      processing: this.processing,
      lastSyncAt: syncStatus.lastSyncAt,
    };
  }

  /**
   * Register a callback for sync status changes
   */
  onSync(callback: (status: QueueStatus) => void): () => void {
    this.onSyncCallbacks.push(callback);
    return () => {
      this.onSyncCallbacks = this.onSyncCallbacks.filter((cb) => cb !== callback);
    };
  }

  /**
   * Clear failed operations from the queue
   */
  async clearFailed(): Promise<number> {
    const queue = await this.getQueue();
    const failed = queue.filter((op) => op.retryCount >= op.maxRetries);
    const remaining = queue.filter((op) => op.retryCount < op.maxRetries);
    await this.saveQueue(remaining);
    return failed.length;
  }

  /**
   * Retry all failed operations
   */
  async retryFailed(): Promise<void> {
    const queue = await this.getQueue();
    queue.forEach((op) => {
      if (op.retryCount >= op.maxRetries) {
        op.retryCount = 0;
        op.lastAttempt = undefined;
      }
    });
    await this.saveQueue(queue);
    this.processQueue();
  }

  /**
   * Force process the queue immediately
   */
  async forceSync(): Promise<void> {
    await this.processQueue();
  }

  /**
   * Stop background processing
   */
  destroy(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  // Private methods

  private async addToQueue(
    type: OperationType,
    data: any,
    maxRetries: number = DEFAULT_MAX_RETRIES
  ): Promise<string> {
    const operation: QueuedOperation = {
      id: `${Date.now()}_${Math.random().toString(36).substring(2, 11)}`,
      type,
      data,
      timestamp: Date.now(),
      retryCount: 0,
      maxRetries,
    };

    const queue = await this.getQueue();
    queue.push(operation);
    await this.saveQueue(queue);

    // Process immediately if online
    if (navigator.onLine) {
      this.processQueue();
    }

    return operation.id;
  }

  private async processQueue(): Promise<void> {
    if (this.processing) return;
    this.processing = true;

    try {
      const queue = await this.getQueue();
      const now = Date.now();
      let modified = false;

      for (let i = 0; i < queue.length; i++) {
        const operation = queue[i];

        // Skip exhausted operations
        if (operation.retryCount >= operation.maxRetries) continue;

        // Skip if not enough time has passed since last attempt
        if (operation.lastAttempt) {
          const delayIdx = Math.min(operation.retryCount, RETRY_DELAYS.length - 1);
          const delay = RETRY_DELAYS[delayIdx];
          if (now - operation.lastAttempt < delay) continue;
        }

        // Check network
        if (!navigator.onLine) break;

        const success = await this.executeOperation(operation);

        if (success) {
          queue.splice(i, 1);
          i--;
          modified = true;
        } else {
          operation.retryCount++;
          operation.lastAttempt = now;
          modified = true;
        }
      }

      if (modified) {
        await this.saveQueue(queue);
        await this.updateSyncStatus();
        this.notifyListeners();
      }
    } finally {
      this.processing = false;
    }
  }

  private async executeOperation(operation: QueuedOperation): Promise<boolean> {
    try {
      switch (operation.type) {
        case 'CREATE_ITERATION':
          await this.iterationClient.create(operation.data);
          return true;

        case 'UPDATE_ITERATION': {
          const { iterationId, ...updateData } = operation.data;
          await this.iterationClient.update(iterationId, updateData);
          return true;
        }

        case 'DELETE_ITERATION':
          await this.iterationClient.delete(operation.data.iterationId);
          return true;

        case 'SET_ACTIVE_ITERATION':
          await this.iterationClient.setActive(operation.data.iterationId);
          return true;

        case 'TOGGLE_BOOKMARK':
          await this.iterationClient.toggleBookmark(operation.data.iterationId);
          return true;

        case 'CREATE_SAVED_PROMPT':
          if (this.savedPromptsClient) {
            await this.savedPromptsClient.create(operation.data);
            return true;
          }
          return false;

        case 'TOGGLE_FAVORITE':
          if (this.savedPromptsClient) {
            await this.savedPromptsClient.toggleFavorite(operation.data.promptId);
            return true;
          }
          return false;

        case 'USE_PROMPT':
          if (this.savedPromptsClient) {
            await this.savedPromptsClient.markUsed(operation.data.promptId);
            return true;
          }
          return false;

        default:
          console.error('Unknown operation type:', operation.type);
          return false;
      }
    } catch (error) {
      console.error(`Failed to execute ${operation.type}:`, error);
      return false;
    }
  }

  private async getQueue(): Promise<QueuedOperation[]> {
    try {
      const result = await browser.storage.local.get(STORAGE_KEY);
      return result[STORAGE_KEY] || [];
    } catch {
      return [];
    }
  }

  private async saveQueue(queue: QueuedOperation[]): Promise<void> {
    try {
      await browser.storage.local.set({ [STORAGE_KEY]: queue });
    } catch (error) {
      console.error('Failed to save queue:', error);
    }
  }

  private async getSyncStatus(): Promise<{ lastSyncAt: number | null }> {
    try {
      const result = await browser.storage.local.get(SYNC_STATUS_KEY);
      return result[SYNC_STATUS_KEY] || { lastSyncAt: null };
    } catch {
      return { lastSyncAt: null };
    }
  }

  private async updateSyncStatus(): Promise<void> {
    try {
      await browser.storage.local.set({
        [SYNC_STATUS_KEY]: { lastSyncAt: Date.now() },
      });
    } catch {
      // Ignore storage errors
    }
  }

  private async notifyListeners(): Promise<void> {
    const status = await this.getStatus();
    this.onSyncCallbacks.forEach((cb) => cb(status));
  }

  private startBackgroundProcessor(): void {
    this.intervalId = setInterval(() => {
      if (navigator.onLine) {
        this.processQueue();
      }
    }, PROCESS_INTERVAL_MS);
  }

  private setupOnlineListener(): void {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.processQueue();
      });
    }
  }
}
