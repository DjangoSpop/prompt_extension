/**
 * Iteration Detail Panel Component
 * Shows full details of a selected iteration with feedback editing
 */

import React, { useState, useEffect } from 'react';
import {
  IterationApiClient,
  PromptIteration,
  InteractionType,
} from '../../lib/api/iterations';

interface IterationDetailPanelProps {
  client: IterationApiClient;
  iterationId: string;
  onClose: () => void;
  onUpdate: () => void;
  onDelete: (id: string) => void;
}

export const IterationDetailPanel: React.FC<IterationDetailPanelProps> = ({
  client,
  iterationId,
  onClose,
  onUpdate,
  onDelete,
}) => {
  const [iteration, setIteration] = useState<PromptIteration | null>(null);
  const [loading, setLoading] = useState(true);
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rating, setRating] = useState<number>(0);
  const [feedbackNotes, setFeedbackNotes] = useState('');
  const [copyFeedback, setCopyFeedback] = useState('');

  // Load iteration details
  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const data = await client.retrieve(iterationId);
        setIteration(data);
        setRating(data.user_rating || 0);
        setFeedbackNotes(data.feedback_notes || '');
      } catch (err) {
        console.error('Failed to load iteration:', err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [client, iterationId]);

  // Save feedback
  const handleSaveFeedback = async () => {
    if (!iteration) return;
    setSaving(true);
    try {
      await client.update(iteration.id, {
        user_rating: rating || null,
        feedback_notes: feedbackNotes,
      });
      setEditMode(false);
      onUpdate();
      // Reload to get fresh data
      const updated = await client.retrieve(iterationId);
      setIteration(updated);
    } catch (err) {
      console.error('Failed to save feedback:', err);
    } finally {
      setSaving(false);
    }
  };

  // Apply iteration (insert into active tab)
  const handleApply = () => {
    if (!iteration) return;
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]?.id) {
          chrome.tabs.sendMessage(tabs[0].id, {
            type: 'INSERT_PROMPT',
            prompt: iteration.prompt_text,
          });
        }
      });
    }
  };

  // Copy prompt to clipboard
  const handleCopy = async () => {
    if (!iteration) return;
    try {
      await navigator.clipboard.writeText(iteration.prompt_text);
      setCopyFeedback('Copied!');
      setTimeout(() => setCopyFeedback(''), 2000);
    } catch {
      setCopyFeedback('Failed to copy');
      setTimeout(() => setCopyFeedback(''), 2000);
    }
  };

  // Delete with confirmation
  const handleDelete = () => {
    if (!iteration) return;
    if (confirm('Are you sure you want to delete this iteration?')) {
      onDelete(iteration.id);
    }
  };

  if (loading) {
    return (
      <div className="iteration-detail-panel">
        <div className="panel-header">
          <h3>Loading...</h3>
          <button className="close-btn" onClick={onClose}>&times;</button>
        </div>
        <div className="loading-panel">Loading iteration details...</div>
      </div>
    );
  }

  if (!iteration) return null;

  return (
    <div className="iteration-detail-panel">
      <div className="panel-header">
        <h3>
          Iteration v{iteration.iteration_number}
          {iteration.version_tag && <span className="version-tag"> ({iteration.version_tag})</span>}
          {iteration.is_active && <span className="active-badge">Active</span>}
        </h3>
        <button className="close-btn" onClick={onClose}>&times;</button>
      </div>

      <div className="panel-content">
        {/* Prompt Text */}
        <div className="detail-section">
          <h4>Prompt</h4>
          <div className="prompt-display">
            <pre>{iteration.prompt_text}</pre>
          </div>
        </div>

        {/* System Message */}
        {iteration.system_message && (
          <div className="detail-section">
            <h4>System Message</h4>
            <div className="system-message-display">
              <pre>{iteration.system_message}</pre>
            </div>
          </div>
        )}

        {/* AI Response */}
        {iteration.ai_response && (
          <div className="detail-section">
            <h4>AI Response</h4>
            <div className="ai-response-display">
              <pre>{iteration.ai_response}</pre>
            </div>
          </div>
        )}

        {/* Metadata Grid */}
        <div className="detail-section">
          <h4>Metadata</h4>
          <div className="metadata-grid">
            <div className="metadata-item">
              <span className="label">Type:</span>
              <span className="value">
                {formatInteractionType(iteration.interaction_type)}
              </span>
            </div>
            <div className="metadata-item">
              <span className="label">Model:</span>
              <span className="value">{iteration.response_model || 'N/A'}</span>
            </div>
            <div className="metadata-item">
              <span className="label">Tokens:</span>
              <span className="value">
                {iteration.tokens_input} &rarr; {iteration.tokens_output}
              </span>
            </div>
            <div className="metadata-item">
              <span className="label">Response Time:</span>
              <span className="value">
                {iteration.response_time_ms > 0 ? `${iteration.response_time_ms}ms` : 'N/A'}
              </span>
            </div>
            <div className="metadata-item">
              <span className="label">Credits:</span>
              <span className="value">{iteration.credits_spent || 0}</span>
            </div>
            <div className="metadata-item">
              <span className="label">Diff Size:</span>
              <span className="value">{iteration.diff_size} chars</span>
            </div>
            <div className="metadata-item">
              <span className="label">Chain Length:</span>
              <span className="value">{iteration.iteration_chain_length}</span>
            </div>
            <div className="metadata-item">
              <span className="label">Created:</span>
              <span className="value">
                {new Date(iteration.created_at).toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* Rating & Feedback */}
        <div className="detail-section">
          <h4>Rating & Feedback</h4>
          {editMode ? (
            <div className="feedback-editor">
              <div className="rating-selector">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    className={`star-btn ${rating >= star ? 'selected' : ''}`}
                    onClick={() => setRating(star === rating ? 0 : star)}
                  >
                    {rating >= star ? '\u2605' : '\u2606'}
                  </button>
                ))}
              </div>
              <textarea
                className="feedback-textarea"
                placeholder="Add your feedback notes..."
                value={feedbackNotes}
                onChange={(e) => setFeedbackNotes(e.target.value)}
                rows={4}
              />
              <div className="feedback-actions">
                <button
                  className="button button-primary"
                  onClick={handleSaveFeedback}
                  disabled={saving}
                >
                  {saving ? 'Saving...' : 'Save Feedback'}
                </button>
                <button
                  className="button button-secondary"
                  onClick={() => {
                    setEditMode(false);
                    setRating(iteration.user_rating || 0);
                    setFeedbackNotes(iteration.feedback_notes || '');
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="feedback-display">
              <div className="rating-display">
                {iteration.user_rating
                  ? '\u2605'.repeat(iteration.user_rating) +
                    '\u2606'.repeat(5 - iteration.user_rating)
                  : 'No rating'}
              </div>
              <div className="notes-display">
                {iteration.feedback_notes || 'No feedback notes'}
              </div>
              <button
                className="button button-secondary"
                onClick={() => setEditMode(true)}
              >
                Edit Feedback
              </button>
            </div>
          )}
        </div>

        {/* Changes Summary */}
        {iteration.changes_summary && (
          <div className="detail-section">
            <h4>Changes Summary</h4>
            <div className="changes-display">{iteration.changes_summary}</div>
          </div>
        )}

        {/* Tags */}
        {iteration.tags && iteration.tags.length > 0 && (
          <div className="detail-section">
            <h4>Tags</h4>
            <div className="iteration-tags">
              {iteration.tags.map((tag) => (
                <span key={tag} className="tag">{tag}</span>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="panel-actions">
          <button className="button button-primary" onClick={handleApply}>
            Apply This Version
          </button>
          <button className="button button-secondary" onClick={handleCopy}>
            {copyFeedback || 'Copy Prompt'}
          </button>
          <button className="button button-danger" onClick={handleDelete}>
            Delete
          </button>
        </div>
      </div>
    </div>
  );
};

function formatInteractionType(type: InteractionType): string {
  const labels: Record<InteractionType, string> = {
    manual: 'Manual Edit',
    optimization: 'AI Optimization',
    refinement: 'User Refinement',
    extension: 'Extension/Add-on',
    correction: 'Error Correction',
    experiment: 'Experimental',
  };
  return labels[type] || type;
}
