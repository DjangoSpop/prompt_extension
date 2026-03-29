/**
 * Saved Prompts API Client
 * Type-safe REST API calls for saved prompt management with JWT authentication
 * Endpoints: /api/v2/history/saved-prompts/
 */

import { v4 as uuidv4 } from 'uuid';
import { TokenStorage } from '../../../frontend/lib/api/history';

// Types matching the OpenAPI schema
export interface SavedPrompt {
  id: string;
  user: string;
  title: string;
  content: string;
  description: string;
  category: string;
  tags: string[];
  use_count: number;
  last_used_at: string | null;
  is_favorite: boolean;
  is_public: boolean;
  metadata: Record<string, any>;
  is_deleted: boolean;
  created_at: string;
  updated_at: string;
}

export interface SavedPromptListItem {
  id: string;
  title: string;
  content: string;
  description: string;
  category: string;
  tags: string[];
  use_count: number;
  is_favorite: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateSavedPromptRequest {
  title: string;
  content: string;
  description?: string;
  category?: string;
  tags?: string[];
  is_favorite?: boolean;
  is_public?: boolean;
  metadata?: Record<string, any>;
}

export interface UpdateSavedPromptRequest {
  title?: string;
  content?: string;
  description?: string;
  category?: string;
  tags?: string[];
  is_favorite?: boolean;
  is_public?: boolean;
  metadata?: Record<string, any>;
}

export interface ListSavedPromptsParams {
  category?: string;
  is_favorite?: boolean;
  is_public?: boolean;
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

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
const API_SAVED_PROMPTS_PATH = '/api/v2/history/saved-prompts';

const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 2000, 4000];

/**
 * Saved Prompts API Client
 */
export class SavedPromptsApiClient {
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
        throw new SavedPromptApiError('Authentication failed. Please log in again.', 401, 'auth_failed');
      }
      throw new Error('RETRY');
    }
    if (!response.ok) {
      const error = await response.json().catch(() => ({
        detail: `HTTP ${response.status}: ${response.statusText}`,
      }));
      throw new SavedPromptApiError(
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
   * List saved prompts with filters and pagination
   */
  async list(params?: ListSavedPromptsParams): Promise<PaginatedResponse<SavedPromptListItem>> {
    const headers = await this.getHeaders();
    const queryParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          queryParams.append(key, String(value));
        }
      });
    }
    const path = `${API_SAVED_PROMPTS_PATH}/?${queryParams.toString()}`;
    return this.request<PaginatedResponse<SavedPromptListItem>>(path, { method: 'GET', headers });
  }

  /**
   * List favorite prompts
   */
  async listFavorites(params?: { page?: number }): Promise<PaginatedResponse<SavedPromptListItem>> {
    const headers = await this.getHeaders();
    const queryParams = new URLSearchParams();
    if (params?.page) queryParams.append('page', String(params.page));
    const path = `${API_SAVED_PROMPTS_PATH}/favorites/?${queryParams.toString()}`;
    return this.request<PaginatedResponse<SavedPromptListItem>>(path, { method: 'GET', headers });
  }

  /**
   * List public prompts
   */
  async listPublic(params?: ListSavedPromptsParams): Promise<PaginatedResponse<SavedPromptListItem>> {
    const headers = await this.getHeaders();
    const queryParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          queryParams.append(key, String(value));
        }
      });
    }
    const path = `${API_SAVED_PROMPTS_PATH}/public/?${queryParams.toString()}`;
    return this.request<PaginatedResponse<SavedPromptListItem>>(path, { method: 'GET', headers });
  }

  /**
   * Get stats for saved prompts
   */
  async getStats(): Promise<Record<string, any>> {
    const headers = await this.getHeaders();
    return this.request<Record<string, any>>(`${API_SAVED_PROMPTS_PATH}/stats/`, {
      method: 'GET',
      headers,
    });
  }

  /**
   * Retrieve a single saved prompt
   */
  async retrieve(id: string): Promise<SavedPrompt> {
    const headers = await this.getHeaders();
    return this.request<SavedPrompt>(`${API_SAVED_PROMPTS_PATH}/${id}/`, { method: 'GET', headers });
  }

  /**
   * Create a new saved prompt
   */
  async create(data: CreateSavedPromptRequest): Promise<SavedPrompt> {
    const headers = await this.getHeaders(true);
    return this.request<SavedPrompt>(`${API_SAVED_PROMPTS_PATH}/`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });
  }

  /**
   * Update a saved prompt
   */
  async update(id: string, data: UpdateSavedPromptRequest): Promise<SavedPrompt> {
    const headers = await this.getHeaders();
    return this.request<SavedPrompt>(`${API_SAVED_PROMPTS_PATH}/${id}/`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(data),
    });
  }

  /**
   * Delete a saved prompt (soft delete)
   */
  async delete(id: string): Promise<void> {
    const headers = await this.getHeaders();
    return this.request<void>(`${API_SAVED_PROMPTS_PATH}/${id}/`, { method: 'DELETE', headers });
  }

  /**
   * Toggle favorite status
   */
  async toggleFavorite(id: string): Promise<SavedPrompt> {
    const headers = await this.getHeaders();
    return this.request<SavedPrompt>(`${API_SAVED_PROMPTS_PATH}/${id}/toggle-favorite/`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
  }

  /**
   * Record prompt usage
   */
  async markUsed(id: string): Promise<SavedPrompt> {
    const headers = await this.getHeaders();
    return this.request<SavedPrompt>(`${API_SAVED_PROMPTS_PATH}/${id}/use/`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
  }

  /**
   * Duplicate a saved prompt
   */
  async duplicate(id: string): Promise<SavedPrompt> {
    const headers = await this.getHeaders(true);
    return this.request<SavedPrompt>(`${API_SAVED_PROMPTS_PATH}/${id}/duplicate/`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
  }

  /**
   * List iterations for a saved prompt
   */
  async listIterations(id: string): Promise<any> {
    const headers = await this.getHeaders();
    return this.request<any>(`${API_SAVED_PROMPTS_PATH}/${id}/iterations/`, {
      method: 'GET',
      headers,
    });
  }

  /**
   * Create an iteration for a saved prompt
   */
  async createIteration(id: string, data: Record<string, any>): Promise<any> {
    const headers = await this.getHeaders(true);
    return this.request<any>(`${API_SAVED_PROMPTS_PATH}/${id}/iterations/`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });
  }
}

export class SavedPromptApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public errorCode: string
  ) {
    super(message);
    this.name = 'SavedPromptApiError';
  }
}
