/**
 * Conversation Threads API Client
 * Type-safe REST API calls for conversation thread management
 * Endpoints: /api/v2/history/threads/
 */

import { v4 as uuidv4 } from 'uuid';
import { TokenStorage } from '../../../frontend/lib/api/history';

// Types matching the OpenAPI schema
export interface ConversationThread {
  id: string;
  user: string;
  title: string;
  description: string;
  total_iterations: number;
  total_tokens: number;
  total_credits: number;
  status: ThreadStatus;
  is_shared: boolean;
  is_deleted: boolean;
  created_at: string;
  updated_at: string;
  last_activity_at: string;
}

export type ThreadStatus = 'active' | 'archived' | 'completed';

export interface CreateThreadRequest {
  title?: string;
  description?: string;
  status?: ThreadStatus;
}

export interface UpdateThreadRequest {
  title?: string;
  description?: string;
  status?: ThreadStatus;
  is_shared?: boolean;
}

export interface ListThreadsParams {
  status?: ThreadStatus;
  is_shared?: boolean;
  ordering?: string;
  page?: number;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
const API_THREADS_PATH = '/api/v2/history/threads';

const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 2000, 4000];

/**
 * Conversation Threads API Client
 */
export class ThreadsApiClient {
  private baseUrl: string;
  private tokenStorage: TokenStorage;

  constructor(tokenStorage: TokenStorage, baseUrl: string = API_BASE_URL) {
    this.baseUrl = baseUrl;
    this.tokenStorage = tokenStorage;
  }

  private async getHeaders(includeIdempotency: boolean = false): Promise<HeadersInit> {
    const token = await this.tokenStorage.getAccessToken();
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (includeIdempotency) {
      headers['X-Idempotency-Key'] = uuidv4();
    }
    return headers;
  }

  private async handleResponse<T>(response: Response): Promise<T> {
    if (response.status === 401) {
      const refreshed = await this.refreshToken();
      if (!refreshed) {
        throw new ThreadApiError('Authentication failed. Please log in again.', 401, 'auth_failed');
      }
      throw new Error('RETRY');
    }
    if (!response.ok) {
      const error = await response.json().catch(() => ({
        detail: `HTTP ${response.status}: ${response.statusText}`,
      }));
      throw new ThreadApiError(
        error.detail || error.message || `HTTP ${response.status}`,
        response.status,
        error.code || 'api_error'
      );
    }
    if (response.status === 204) return undefined as T;
    return response.json();
  }

  private async refreshToken(): Promise<boolean> {
    try {
      const refreshToken = await this.tokenStorage.getRefreshToken();
      if (!refreshToken) return false;
      const response = await fetch(`${this.baseUrl}/api/v2/auth/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: refreshToken }),
      });
      if (!response.ok) return false;
      const { access, refresh } = await response.json();
      await this.tokenStorage.setTokens(access, refresh);
      return true;
    } catch {
      return false;
    }
  }

  private async request<T>(path: string, options: RequestInit, retries: number = 0): Promise<T> {
    try {
      const response = await fetch(`${this.baseUrl}${path}`, options);
      return await this.handleResponse<T>(response);
    } catch (error) {
      if (error instanceof Error && error.message === 'RETRY' && retries < MAX_RETRIES) {
        await new Promise(r => setTimeout(r, RETRY_DELAYS[retries]));
        const headers = await this.getHeaders();
        return this.request(path, { ...options, headers }, retries + 1);
      }
      throw error;
    }
  }

  /**
   * List threads with filters and pagination
   */
  async list(params?: ListThreadsParams): Promise<PaginatedResponse<ConversationThread>> {
    const headers = await this.getHeaders();
    const queryParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          queryParams.append(key, String(value));
        }
      });
    }
    const path = `${API_THREADS_PATH}/?${queryParams.toString()}`;
    return this.request<PaginatedResponse<ConversationThread>>(path, { method: 'GET', headers });
  }

  /**
   * Retrieve a single thread
   */
  async retrieve(id: string): Promise<ConversationThread> {
    const headers = await this.getHeaders();
    return this.request<ConversationThread>(`${API_THREADS_PATH}/${id}/`, { method: 'GET', headers });
  }

  /**
   * Create a new thread
   */
  async create(data: CreateThreadRequest): Promise<ConversationThread> {
    const headers = await this.getHeaders(true);
    return this.request<ConversationThread>(`${API_THREADS_PATH}/`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });
  }

  /**
   * Update a thread
   */
  async update(id: string, data: UpdateThreadRequest): Promise<ConversationThread> {
    const headers = await this.getHeaders();
    return this.request<ConversationThread>(`${API_THREADS_PATH}/${id}/`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(data),
    });
  }

  /**
   * Delete a thread (soft delete)
   */
  async delete(id: string): Promise<void> {
    const headers = await this.getHeaders();
    return this.request<void>(`${API_THREADS_PATH}/${id}/`, { method: 'DELETE', headers });
  }

  /**
   * Add an iteration to a thread
   */
  async addIteration(threadId: string, iterationId: string): Promise<ConversationThread> {
    const headers = await this.getHeaders();
    return this.request<ConversationThread>(`${API_THREADS_PATH}/${threadId}/add-iteration/`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ iteration_id: iterationId }),
    });
  }
}

export class ThreadApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public errorCode: string
  ) {
    super(message);
    this.name = 'ThreadApiError';
  }
}
