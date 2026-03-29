/**
 * Iteration Manager Component
 * Interactive iteration management UI with list, tree, and timeline views
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  IterationApiClient,
  PromptIteration,
  ListIterationsParams,
  InteractionType,
} from '../../lib/api/iterations';
import { IterationDetailPanel } from './IterationDetailPanel';

interface IterationManagerProps {
  client: IterationApiClient;
  parentPromptId: string;
  currentPromptText: string;
}

type ViewMode = 'list' | 'tree' | 'timeline';

export const IterationManager: React.FC<IterationManagerProps> = ({
  client,
  parentPromptId,
  currentPromptText,
}) => {
  const [iterations, setIterations] = useState<PromptIteration[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedIteration, setSelectedIteration] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [filterBookmarked, setFilterBookmarked] = useState(false);
  const [creating, setCreating] = useState(false);

  // Pagination
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrevious, setHasPrevious] = useState(false);

  // Load iterations
  const loadIterations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: ListIterationsParams = {
        parent_prompt: parentPromptId,
        ordering: '-iteration_number',
        page,
      };
      if (filterBookmarked) {
        params.is_bookmarked = true;
      }

      const response = await client.list(params);
      setIterations(response.results);
      setTotalCount(response.count);
      setHasNext(!!response.next);
      setHasPrevious(!!response.previous);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load iterations';
      setError(message);
      console.error('Failed to load iterations:', err);
    } finally {
      setLoading(false);
    }
  }, [client, parentPromptId, page, filterBookmarked]);

  useEffect(() => {
    loadIterations();
  }, [loadIterations]);

  // Create new iteration from current prompt text
  const handleCreateIteration = async () => {
    setCreating(true);
    try {
      const latestIteration = iterations.length > 0 ? iterations[0] : null;
      await client.create({
        parent_prompt: parentPromptId,
        prompt_text: currentPromptText,
        previous_iteration: latestIteration?.id || null,
        interaction_type: 'manual',
        tags: ['browser-extension'],
      });
      await loadIterations();
      showNotification('Iteration saved successfully');
    } catch (err) {
      console.error('Failed to create iteration:', err);
      showNotification('Failed to save iteration', 'error');
    } finally {
      setCreating(false);
    }
  };

  // Toggle bookmark
  const handleToggleBookmark = async (iterationId: string) => {
    try {
      await client.toggleBookmark(iterationId);
      await loadIterations();
    } catch (err) {
      console.error('Failed to toggle bookmark:', err);
    }
  };

  // Set as active version
  const handleSetActive = async (iterationId: string) => {
    try {
      await client.setActive(iterationId);
      await loadIterations();
      showNotification('Active version updated');
    } catch (err) {
      console.error('Failed to set active:', err);
    }
  };

  // Delete iteration
  const handleDelete = async (iterationId: string) => {
    try {
      await client.delete(iterationId);
      if (selectedIteration === iterationId) {
        setSelectedIteration(null);
      }
      await loadIterations();
      showNotification('Iteration deleted');
    } catch (err) {
      console.error('Failed to delete iteration:', err);
    }
  };

  // Render list view
  const renderListView = () => (
    <div className="iteration-list">
      {iterations.map((iteration) => (
        <div
          key={iteration.id}
          className={`iteration-card ${iteration.is_active ? 'active' : ''} ${
            selectedIteration === iteration.id ? 'selected' : ''
          }`}
          onClick={() => setSelectedIteration(iteration.id)}
        >
          <div className="iteration-header">
            <div className="iteration-number">
              v{iteration.iteration_number}
              {iteration.version_tag && (
                <span className="version-tag">{iteration.version_tag}</span>
              )}
              {iteration.is_active && <span className="active-badge">Active</span>}
            </div>
            <div className="iteration-actions">
              <button
                className={`bookmark-btn ${iteration.is_bookmarked ? 'bookmarked' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleBookmark(iteration.id);
                }}
                title={iteration.is_bookmarked ? 'Remove bookmark' : 'Bookmark'}
              >
                {iteration.is_bookmarked ? '\u2605' : '\u2606'}
              </button>
              {!iteration.is_active && (
                <button
                  className="set-active-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSetActive(iteration.id);
                  }}
                  title="Set as active version"
                >
                  Set Active
                </button>
              )}
            </div>
          </div>

          <div className="iteration-preview">
            {iteration.prompt_text.substring(0, 120)}
            {iteration.prompt_text.length > 120 && '...'}
          </div>

          <div className="iteration-metadata">
            <span className="iteration-date">
              {new Date(iteration.created_at).toLocaleDateString()}
            </span>
            {iteration.interaction_type && (
              <span className={`interaction-type-badge type-${iteration.interaction_type}`}>
                {formatInteractionType(iteration.interaction_type)}
              </span>
            )}
            {iteration.user_rating !== null && iteration.user_rating > 0 && (
              <span className="iteration-rating">
                {'\u2605'.repeat(iteration.user_rating)}
              </span>
            )}
            {(iteration.tokens_input > 0 || iteration.tokens_output > 0) && (
              <span className="iteration-stats">
                {iteration.tokens_input}\u2192{iteration.tokens_output} tokens
              </span>
            )}
          </div>

          {iteration.changes_summary && (
            <div className="iteration-changes">{iteration.changes_summary}</div>
          )}

          {iteration.tags && iteration.tags.length > 0 && (
            <div className="iteration-tags">
              {iteration.tags.map((tag) => (
                <span key={tag} className="tag">{tag}</span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );

  // Build tree structure from iterations
  const buildTree = (items: PromptIteration[]) => {
    interface TreeNode extends PromptIteration {
      children: TreeNode[];
    }
    const map = new Map<string, TreeNode>();
    items.forEach((it) => map.set(it.id, { ...it, children: [] }));

    const roots: TreeNode[] = [];
    items.forEach((it) => {
      if (it.previous_iteration) {
        const parent = map.get(it.previous_iteration);
        if (parent) {
          parent.children.push(map.get(it.id)!);
        } else {
          roots.push(map.get(it.id)!);
        }
      } else {
        roots.push(map.get(it.id)!);
      }
    });
    return roots;
  };

  // Render tree view
  const renderTreeView = () => {
    const renderNode = (node: any, depth: number = 0) => (
      <div key={node.id} className="tree-node" style={{ marginLeft: `${depth * 24}px` }}>
        <div
          className={`node-content ${node.is_active ? 'active' : ''}`}
          onClick={() => setSelectedIteration(node.id)}
        >
          <span className="node-connector">
            {depth > 0 && '\u2514\u2500 '}
          </span>
          <div className="node-info">
            <strong>v{node.iteration_number}</strong>
            {node.version_tag && <span className="version-tag"> ({node.version_tag})</span>}
            {node.is_active && <span className="active-badge">Active</span>}
            <div className="node-preview">
              {node.prompt_text.substring(0, 80)}...
            </div>
          </div>
        </div>
        {node.children.map((child: any) => renderNode(child, depth + 1))}
      </div>
    );

    const roots = buildTree(iterations);
    return (
      <div className="iteration-tree">
        {roots.map((root) => renderNode(root))}
      </div>
    );
  };

  // Render timeline view
  const renderTimelineView = () => (
    <div className="iteration-timeline">
      {iterations.map((iteration, index) => (
        <div
          key={iteration.id}
          className="timeline-item"
          onClick={() => setSelectedIteration(iteration.id)}
        >
          <div className="timeline-marker">
            <div className={`timeline-dot ${iteration.is_active ? 'active' : ''}`} />
            {index < iterations.length - 1 && <div className="timeline-line" />}
          </div>
          <div className="timeline-content">
            <div className="timeline-header">
              <strong>v{iteration.iteration_number}</strong>
              {iteration.version_tag && (
                <span className="version-tag">{iteration.version_tag}</span>
              )}
              <span className="timeline-date">
                {new Date(iteration.created_at).toLocaleString()}
              </span>
            </div>
            <div className="timeline-body">
              {iteration.changes_summary || iteration.prompt_text.substring(0, 100) + '...'}
            </div>
            {iteration.interaction_type && (
              <span className={`interaction-type-badge type-${iteration.interaction_type}`}>
                {formatInteractionType(iteration.interaction_type)}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="iteration-manager">
      <div className="iteration-manager-header">
        <h3>Prompt Iterations</h3>
        <div className="header-actions">
          <button
            className="create-iteration-btn"
            onClick={handleCreateIteration}
            disabled={creating}
          >
            {creating ? 'Saving...' : '+ Save Current Version'}
          </button>
        </div>
      </div>

      <div className="iteration-controls">
        <div className="view-mode-selector">
          <button
            className={viewMode === 'list' ? 'active' : ''}
            onClick={() => setViewMode('list')}
          >
            List
          </button>
          <button
            className={viewMode === 'tree' ? 'active' : ''}
            onClick={() => setViewMode('tree')}
          >
            Tree
          </button>
          <button
            className={viewMode === 'timeline' ? 'active' : ''}
            onClick={() => setViewMode('timeline')}
          >
            Timeline
          </button>
        </div>

        <div className="filter-controls">
          <label className="filter-checkbox">
            <input
              type="checkbox"
              checked={filterBookmarked}
              onChange={(e) => {
                setFilterBookmarked(e.target.checked);
                setPage(1);
              }}
            />
            Bookmarked Only
          </label>
        </div>
      </div>

      <div className="iteration-content">
        {loading && <div className="loading">Loading iterations...</div>}
        {error && <div className="error-message">{error}</div>}
        {!loading && !error && iterations.length === 0 && (
          <div className="empty-state">
            <p>No iterations yet. Save your first version to start tracking changes.</p>
          </div>
        )}
        {!loading && !error && iterations.length > 0 && (
          <>
            {viewMode === 'list' && renderListView()}
            {viewMode === 'tree' && renderTreeView()}
            {viewMode === 'timeline' && renderTimelineView()}
          </>
        )}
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

      {/* Detail Panel */}
      {selectedIteration && (
        <IterationDetailPanel
          client={client}
          iterationId={selectedIteration}
          onClose={() => setSelectedIteration(null)}
          onUpdate={loadIterations}
          onDelete={handleDelete}
        />
      )}
    </div>
  );
};

function formatInteractionType(type: InteractionType): string {
  const labels: Record<InteractionType, string> = {
    manual: 'Manual',
    optimization: 'Optimized',
    refinement: 'Refined',
    extension: 'Extended',
    correction: 'Corrected',
    experiment: 'Experiment',
  };
  return labels[type] || type;
}

function showNotification(message: string, type: 'success' | 'error' = 'success') {
  if (typeof chrome !== 'undefined' && chrome.notifications) {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon48.png',
      title: 'PromptCraft',
      message,
    });
  }
  console.log(`[${type}] ${message}`);
}
