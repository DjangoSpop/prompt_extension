/**
 * Saved Prompts Manager Component
 * Library interface for browsing, searching, and managing saved prompts
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  SavedPromptsApiClient,
  SavedPromptListItem,
  CreateSavedPromptRequest,
  ListSavedPromptsParams,
} from '../../lib/api/saved-prompts';

interface SavedPromptsManagerProps {
  client: SavedPromptsApiClient;
}

export const SavedPromptsManager: React.FC<SavedPromptsManagerProps> = ({ client }) => {
  const [prompts, setPrompts] = useState<SavedPromptListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  // Pagination
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrevious, setHasPrevious] = useState(false);

  // Load prompts
  const loadPrompts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: ListSavedPromptsParams = { page };
      if (searchQuery) params.search = searchQuery;
      if (selectedCategory) params.category = selectedCategory;
      if (showFavoritesOnly) params.is_favorite = true;

      const response = await client.list(params);
      setPrompts(response.results);
      setTotalCount(response.count);
      setHasNext(!!response.next);
      setHasPrevious(!!response.previous);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load prompts';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [client, page, searchQuery, selectedCategory, showFavoritesOnly]);

  useEffect(() => {
    loadPrompts();
  }, [loadPrompts]);

  // Handle search submission
  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    loadPrompts();
  };

  // Create new prompt
  const handleCreatePrompt = async (data: CreateSavedPromptRequest) => {
    try {
      await client.create(data);
      setCreateModalOpen(false);
      await loadPrompts();
    } catch (err) {
      console.error('Failed to create prompt:', err);
    }
  };

  // Toggle favorite
  const handleToggleFavorite = async (promptId: string) => {
    try {
      await client.toggleFavorite(promptId);
      await loadPrompts();
    } catch (err) {
      console.error('Failed to toggle favorite:', err);
    }
  };

  // Use prompt (insert into active tab and track usage)
  const handleUsePrompt = async (promptId: string, content: string) => {
    try {
      await client.markUsed(promptId);
      if (typeof chrome !== 'undefined' && chrome.tabs) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs[0]?.id) {
            chrome.tabs.sendMessage(tabs[0].id, {
              type: 'INSERT_PROMPT',
              prompt: content,
            });
          }
        });
      }
      await loadPrompts();
    } catch (err) {
      console.error('Failed to use prompt:', err);
    }
  };

  // Duplicate prompt
  const handleDuplicate = async (promptId: string) => {
    try {
      await client.duplicate(promptId);
      await loadPrompts();
    } catch (err) {
      console.error('Failed to duplicate prompt:', err);
    }
  };

  // Delete prompt
  const handleDelete = async (promptId: string) => {
    if (!confirm('Delete this prompt?')) return;
    try {
      await client.delete(promptId);
      await loadPrompts();
    } catch (err) {
      console.error('Failed to delete prompt:', err);
    }
  };

  // Copy to clipboard
  const handleCopy = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
    } catch {
      console.error('Failed to copy to clipboard');
    }
  };

  return (
    <div className="saved-prompts-manager">
      <div className="prompts-header">
        <h3>Saved Prompts</h3>
        <button
          className="create-prompt-btn"
          onClick={() => setCreateModalOpen(true)}
        >
          + New Prompt
        </button>
      </div>

      {/* Filters */}
      <form className="prompts-filters" onSubmit={handleSearch}>
        <input
          type="text"
          placeholder="Search prompts..."
          className="search-input"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        <select
          className="category-select"
          value={selectedCategory}
          onChange={(e) => {
            setSelectedCategory(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Categories</option>
          <option value="writing">Writing</option>
          <option value="coding">Coding</option>
          <option value="analysis">Analysis</option>
          <option value="creative">Creative</option>
          <option value="translation">Translation</option>
          <option value="other">Other</option>
        </select>

        <label className="favorites-toggle">
          <input
            type="checkbox"
            checked={showFavoritesOnly}
            onChange={(e) => {
              setShowFavoritesOnly(e.target.checked);
              setPage(1);
            }}
          />
          Favorites Only
        </label>

        <button type="submit" className="search-button">Search</button>
      </form>

      {/* Error */}
      {error && <div className="error-message">{error}</div>}

      {/* Loading */}
      {loading && <div className="loading">Loading prompts...</div>}

      {/* Empty state */}
      {!loading && !error && prompts.length === 0 && (
        <div className="empty-state">
          <p>No saved prompts found. Create your first prompt to get started.</p>
        </div>
      )}

      {/* Prompts Grid */}
      <div className="prompts-grid">
        {prompts.map((prompt) => (
          <div key={prompt.id} className="prompt-card">
            <div className="prompt-card-header">
              <h4>{prompt.title}</h4>
              <button
                className={`favorite-btn ${prompt.is_favorite ? 'favorited' : ''}`}
                onClick={() => handleToggleFavorite(prompt.id)}
                title={prompt.is_favorite ? 'Remove from favorites' : 'Add to favorites'}
              >
                {prompt.is_favorite ? '\u2605' : '\u2606'}
              </button>
            </div>

            {prompt.description && (
              <div className="prompt-description">{prompt.description}</div>
            )}

            <div className="prompt-preview">
              {prompt.content.substring(0, 120)}
              {prompt.content.length > 120 && '...'}
            </div>

            <div className="prompt-metadata-bar">
              {prompt.category && (
                <span className="category-badge">{prompt.category}</span>
              )}
              <span className="use-count">Used {prompt.use_count} times</span>
            </div>

            {prompt.tags && prompt.tags.length > 0 && (
              <div className="prompt-tags">
                {prompt.tags.map((tag) => (
                  <span key={tag} className="tag">{tag}</span>
                ))}
              </div>
            )}

            <div className="prompt-actions">
              <button
                className="button button-primary"
                onClick={() => handleUsePrompt(prompt.id, prompt.content)}
              >
                Use
              </button>
              <button
                className="button button-secondary"
                onClick={() => handleCopy(prompt.content)}
              >
                Copy
              </button>
              <button
                className="button button-secondary"
                onClick={() => handleDuplicate(prompt.id)}
              >
                Duplicate
              </button>
              <button
                className="button button-danger"
                onClick={() => handleDelete(prompt.id)}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Pagination */}
      {totalCount > 0 && (
        <div className="pagination">
          <button
            disabled={!hasPrevious}
            onClick={() => setPage((p) => p - 1)}
            className="pagination-button"
          >
            Previous
          </button>
          <span className="pagination-info">
            Page {page} &middot; {totalCount} total
          </span>
          <button
            disabled={!hasNext}
            onClick={() => setPage((p) => p + 1)}
            className="pagination-button"
          >
            Next
          </button>
        </div>
      )}

      {/* Create Prompt Modal */}
      {createModalOpen && (
        <CreatePromptModal
          onClose={() => setCreateModalOpen(false)}
          onCreate={handleCreatePrompt}
        />
      )}
    </div>
  );
};

// Create Prompt Modal Component
interface CreatePromptModalProps {
  onClose: () => void;
  onCreate: (data: CreateSavedPromptRequest) => void;
}

const CreatePromptModal: React.FC<CreatePromptModalProps> = ({ onClose, onCreate }) => {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [isPublic, setIsPublic] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    onCreate({
      title: title.trim(),
      content: content.trim(),
      description: description.trim() || undefined,
      category: category || undefined,
      tags: tags.length > 0 ? tags : undefined,
      is_public: isPublic,
    });
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>New Saved Prompt</h2>
          <button className="modal-close" onClick={onClose}>
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Title *</label>
              <input
                type="text"
                className="search-input"
                placeholder="Enter prompt title..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label>Prompt Content *</label>
              <textarea
                className="feedback-textarea"
                placeholder="Enter your prompt text..."
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={6}
                required
              />
            </div>

            <div className="form-group">
              <label>Description</label>
              <textarea
                className="feedback-textarea"
                placeholder="Optional description..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
              />
            </div>

            <div className="form-group">
              <label>Category</label>
              <select
                className="form-select"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">Select category...</option>
                <option value="writing">Writing</option>
                <option value="coding">Coding</option>
                <option value="analysis">Analysis</option>
                <option value="creative">Creative</option>
                <option value="translation">Translation</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div className="form-group">
              <label>Tags (comma-separated)</label>
              <input
                type="text"
                className="search-input"
                placeholder="e.g., gpt-4, marketing, email"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="favorites-toggle">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                />
                Make this prompt public
              </label>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="button button-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="button button-primary"
              disabled={!title.trim() || !content.trim()}
            >
              Save Prompt
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
