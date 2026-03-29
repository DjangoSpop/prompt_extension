/**
 * Prompt Iteration API Client
 * Type-safe REST API calls for iteration management with JWT authentication
 * Endpoints: /api/v2/history/iterations/
 */

import { v4 as uuidv4 } from 'uuid';
import { TokenStorage } from '../../../frontend/lib/api/history';

// Types matching the OpenAPI schema
export interface PromptIteration {
  id: string;
  user: string;
  parent_prompt: string;
  previous_iteration: string | null;
  iteration_number: number;
  version_tag: string;
  prompt_text: string;
  system_message: string;
  ai_response: string;
  response_model: string;
  interaction_type: InteractionType;
  tokens_input: number;
  tokens_output: number;
  response_time_ms: number;
  credits_spent: number;
  user_rating: number | null;
  feedback_notes: string;
  changes_summary: string;
  diff_size: number;
  parameters: Record<string, any>;
  tags: string[];
  metadata: Record<string, any>;
  is_active: boolean;
  is_bookmarked: boolean;
  is_deleted: boolean;
  created_at: string;
  updated_at: string;
  iteration_chain_length: number;
  has_next_iteration: boolean;
}

export type InteractionType =
  | 'manual'
  | 'optimization'
  | 'refinement'
  | 'extension'
  | 'correction'
  | 'experiment';

export interface CreateIterationRequest {
  parent_prompt: string;
  previous_iteration?: string | null;
  prompt_text: string;
  system_message?: string;
  ai_response?: string;
  response_model?: string;
  interaction_type?: InteractionType;
  tokens_input?: number;
  tokens_output?: number;
  response_time_ms?: number;
  credits_spent?: number;
  user_rating?: number | null;
  feedback_notes?: string;
  changes_summary?: string;
  parameters?: Record<string, any>;
  tags?: string[];
  metadata?: Record<string, any>;
  version_tag?: string;
}

export interface UpdateIterationRequest {
  parent_prompt?: string;
  previous_iteration?: string | null;
  version_tag?: string;
  prompt_text?: string;
  system_message?: string;
  ai_response?: string;
  response_model?: string;
  interaction_type?: InteractionType;
  tokens_input?: number;
  tokens_output?: number;
  response_time_ms?: number;
  credits_spent?: number;
  user_rating?: number | null;
  feedback_notes?: string;
  changes_summary?: string;
  parameters?: Record<string, any>;
  tags?: string[];
  metadata?: Record<string, any>;
  is_active?: boolean;
  is_bookmarked?: boolean;
}

export interface ListIterationsParams {
  parent_prompt?: string;
  interaction_type?: InteractionType;
  is_active?: boolean;
  is_bookmarked?: boolean;
  search?: string;
  ordering?: string;
  page?: number;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

// API Configuration
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
const API_ITERATIONS_PATH = '/api/v2/history/iterations';

const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 2000, 4000];

/**
 * Iteration API Client
 */
export class IterationApiClient {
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
        throw new IterationApiError('Authentication failed. Please log in again.', 401, 'auth_failed');
      }
      throw new Error('RETRY');
    }
    if (!response.ok) {
      const error = await response.json().catch(() => ({
        detail: `HTTP ${response.status}: ${response.statusText}`,
      }));
      throw new IterationApiError(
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
   * List iterations with filters and pagination
   */
  async list(params?: ListIterationsParams): Promise<PaginatedResponse<PromptIteration>> {
    const headers = await this.getHeaders();
    const queryParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          queryParams.append(key, String(value));
        }
      });
    }
    const path = `${API_ITERATIONS_PATH}/?${queryParams.toString()}`;
    return this.request<PaginatedResponse<PromptIteration>>(path, { method: 'GET', headers });
  }

  /**
   * List all iterations for a specific parent prompt
   */
  async listForPrompt(
    parentPromptId: string,
    ordering: string = '-iteration_number'
  ): Promise<PaginatedResponse<PromptIteration>> {
    return this.list({ parent_prompt: parentPromptId, ordering });
  }

  /**
   * Get bookmarked iterations
   */
  async listBookmarked(params?: { page?: number }): Promise<PaginatedResponse<PromptIteration>> {
    const headers = await this.getHeaders();
    const queryParams = new URLSearchParams();
    if (params?.page) queryParams.append('page', String(params.page));
    const path = `${API_ITERATIONS_PATH}/bookmarked/?${queryParams.toString()}`;
    return this.request<PaginatedResponse<PromptIteration>>(path, { method: 'GET', headers });
  }

  /**
   * Retrieve a single iteration
   */
  async retrieve(id: string): Promise<PromptIteration> {
    const headers = await this.getHeaders();
    return this.request<PromptIteration>(`${API_ITERATIONS_PATH}/${id}/`, { method: 'GET', headers });
  }

  /**
   * Create a new iteration
   */
  async create(data: CreateIterationRequest): Promise<PromptIteration> {
    const headers = await this.getHeaders(true);
    return this.request<PromptIteration>(`${API_ITERATIONS_PATH}/`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });
  }

  /**
   * Fully update an iteration
   */
  async update(id: string, data: UpdateIterationRequest): Promise<PromptIteration> {
    const headers = await this.getHeaders();
    return this.request<PromptIteration>(`${API_ITERATIONS_PATH}/${id}/`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(data),
    });
  }

  /**
   * Delete an iteration (soft delete)
   */
  async delete(id: string): Promise<void> {
    const headers = await this.getHeaders();
    return this.request<void>(`${API_ITERATIONS_PATH}/${id}/`, { method: 'DELETE', headers });
  }

  /**
   * Set an iteration as active
   */
  async setActive(id: string): Promise<PromptIteration> {
    const headers = await this.getHeaders();
    return this.request<PromptIteration>(`${API_ITERATIONS_PATH}/${id}/set-active/`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
  }

  /**
   * Toggle bookmark on an iteration
   */
  async toggleBookmark(id: string): Promise<PromptIteration> {
    const headers = await this.getHeaders();
    return this.request<PromptIteration>(`${API_ITERATIONS_PATH}/${id}/toggle-bookmark/`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
  }
}

export class IterationApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public errorCode: string
  ) {
    super(message);
    this.name = 'IterationApiError';
  }
}
