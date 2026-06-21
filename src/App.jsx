import { AnimatePresence, motion as Motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const STORAGE_KEY = 'week-two-24hr-stories';
const LEGACY_STORAGE_KEY = 'week-one-24hr-stories';
const SETTINGS_KEY = 'week-two-story-settings';
const STORY_TTL = 24 * 60 * 60 * 1000;
const STORY_DURATION = 6000;
const MAX_IMAGE_WIDTH = 1080;
const MAX_IMAGE_HEIGHT = 1920;
const REACTIONS = ['❤', '🔥', '👏', '😮'];
const STICKERS = ['NEW', 'MOOD', '24H', 'WOW'];

function readStories() {
  try {
    const saved =
      localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    const stories = JSON.parse(saved || '[]');
    const now = Date.now();

    return Array.isArray(stories)
      ? stories
          .map((story) => ({
            analytics: { views: 0, reactions: 0, replies: 0, ...story.analytics },
            highlighted: Boolean(story.highlighted),
            ...story,
          }))
          .filter(
            (story) =>
              story?.image && (story.highlighted || now - story.createdAt < STORY_TTL),
          )
      : [];
  } catch {
    return [];
  }
}

function readSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  } catch {
    return {};
  }
}

function formatTimeLeft(story) {
  if (story.highlighted) {
    return 'Highlight';
  }

  const remaining = Math.max(0, STORY_TTL - (Date.now() - story.createdAt));
  const hours = Math.floor(remaining / (60 * 60 * 1000));
  const minutes = Math.ceil((remaining % (60 * 60 * 1000)) / (60 * 1000));

  return hours > 0 ? `${hours}h left` : `${Math.max(1, minutes)}m left`;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function resizeImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = async () => {
      try {
        const image = await loadImage(reader.result);
        const scale = Math.min(
          1,
          MAX_IMAGE_WIDTH / image.width,
          MAX_IMAGE_HEIGHT / image.height,
        );
        const width = Math.round(image.width * scale);
        const height = Math.round(image.height * scale);
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');

        canvas.width = width;
        canvas.height = height;
        context.drawImage(image, 0, 0, width, height);
        resolve({
          image: canvas.toDataURL('image/jpeg', 0.86),
          width,
          height,
        });
      } catch (error) {
        reject(error);
      }
    };

    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function clientPoint(event) {
  const point = event.touches?.[0] || event.changedTouches?.[0] || event;
  return { x: point.clientX, y: point.clientY };
}

function App() {
  const settings = readSettings();
  const [stories, setStories] = useState(readStories);
  const [activeIndex, setActiveIndex] = useState(null);
  const [progressKey, setProgressKey] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(Boolean(settings.darkMode));
  const [isUploading, setIsUploading] = useState(false);
  const [editorDraft, setEditorDraft] = useState(null);
  const [error, setError] = useState('');
  const [replyText, setReplyText] = useState('');
  const fileInputRef = useRef(null);
  const touchStartRef = useRef(null);
  const viewedStoriesRef = useRef(new Set());

  const activeStory = useMemo(
    () => (activeIndex === null ? null : stories[activeIndex]),
    [activeIndex, stories],
  );
  const highlights = stories.filter((story) => story.highlighted);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stories));
  }, [stories]);

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ darkMode: isDarkMode }));
  }, [isDarkMode]);

  useEffect(() => {
    stories.slice(0, 5).forEach((story) => {
      const image = new Image();
      image.src = story.image;
    });
  }, [stories]);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  useEffect(() => {
    const pruneStories = () => {
      setStories((current) =>
        current.filter(
          (story) => story.highlighted || Date.now() - story.createdAt < STORY_TTL,
        ),
      );
    };

    pruneStories();
    const intervalId = window.setInterval(pruneStories, 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (!activeStory || viewedStoriesRef.current.has(activeStory.id)) {
      return;
    }

    viewedStoriesRef.current.add(activeStory.id);
    setStories((current) =>
      current.map((story) =>
        story.id === activeStory.id
          ? {
              ...story,
              analytics: {
                ...story.analytics,
                views: story.analytics.views + 1,
              },
            }
          : story,
      ),
    );
  }, [activeStory]);

  const closeViewer = useCallback(() => {
    setActiveIndex(null);
    setIsPaused(false);
    setReplyText('');
  }, []);

  const showStory = useCallback(
    (index) => {
      if (!stories[index]) {
        return;
      }

      setActiveIndex(index);
      setProgressKey((key) => key + 1);
      setIsPaused(false);
    },
    [stories],
  );

  const showNextStory = useCallback(() => {
    setActiveIndex((index) => {
      if (index === null || index >= stories.length - 1) {
        return null;
      }

      setProgressKey((key) => key + 1);
      setIsPaused(false);
      setReplyText('');
      return index + 1;
    });
  }, [stories.length]);

  const showPreviousStory = useCallback(() => {
    setActiveIndex((index) => {
      if (index === null) {
        return index;
      }

      setProgressKey((key) => key + 1);
      setIsPaused(false);
      setReplyText('');
      return Math.max(0, index - 1);
    });
  }, []);

  useEffect(() => {
    if (!activeStory || isPaused) {
      return undefined;
    }

    const timeoutId = window.setTimeout(showNextStory, STORY_DURATION);
    return () => window.clearTimeout(timeoutId);
  }, [activeStory, isPaused, progressKey, showNextStory]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (!activeStory) {
        return;
      }

      if (event.key === 'Escape') {
        closeViewer();
      }

      if (event.key === 'ArrowRight') {
        showNextStory();
      }

      if (event.key === 'ArrowLeft') {
        showPreviousStory();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeStory, closeViewer, showNextStory, showPreviousStory]);

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    if (!file.type.startsWith('image/')) {
      setError('Choose an image file.');
      event.target.value = '';
      return;
    }

    setIsUploading(true);
    setError('');

    try {
      const imageData = await resizeImage(file);
      setEditorDraft({
        ...imageData,
        overlays: [],
        drawings: [],
        undoneDrawings: [],
        activeTool: 'text',
      });
    } catch {
      setError('That image could not be added.');
    } finally {
      setIsUploading(false);
      event.target.value = '';
    }
  };

  const publishStory = async () => {
    if (!editorDraft) {
      return;
    }

    const baseImage = await loadImage(editorDraft.image);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');

    canvas.width = editorDraft.width;
    canvas.height = editorDraft.height;
    context.drawImage(baseImage, 0, 0, canvas.width, canvas.height);

    for (const drawing of editorDraft.drawings) {
      const drawingImage = await loadImage(drawing);
      context.drawImage(drawingImage, 0, 0, canvas.width, canvas.height);
    }

    editorDraft.overlays.forEach((overlay) => {
      context.save();
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.font =
        overlay.type === 'sticker'
          ? '700 72px Arial'
          : '800 64px Arial';
      context.fillStyle = overlay.type === 'sticker' ? '#fff4a8' : '#ffffff';
      context.strokeStyle = 'rgba(0,0,0,0.55)';
      context.lineWidth = 12;
      context.strokeText(overlay.text, overlay.x * canvas.width, overlay.y * canvas.height);
      context.fillText(overlay.text, overlay.x * canvas.width, overlay.y * canvas.height);
      context.restore();
    });

    const story = {
      id: crypto.randomUUID(),
      image: canvas.toDataURL('image/jpeg', 0.88),
      createdAt: Date.now(),
      highlighted: false,
      analytics: { views: 0, reactions: 0, replies: 0 },
      replies: [],
    };

    setStories((current) => [story, ...current]);
    setEditorDraft(null);
    setActiveIndex(0);
    setProgressKey((key) => key + 1);
  };

  const addReaction = (reaction) => {
    if (!activeStory) {
      return;
    }

    setStories((current) =>
      current.map((story) =>
        story.id === activeStory.id
          ? {
              ...story,
              analytics: {
                ...story.analytics,
                reactions: story.analytics.reactions + 1,
              },
              lastReaction: reaction,
            }
          : story,
      ),
    );
  };

  const sendReply = (event) => {
    event.preventDefault();

    if (!activeStory || !replyText.trim()) {
      return;
    }

    const reply = replyText.trim();
    setStories((current) =>
      current.map((story) =>
        story.id === activeStory.id
          ? {
              ...story,
              replies: [...(story.replies || []), reply],
              analytics: {
                ...story.analytics,
                replies: story.analytics.replies + 1,
              },
            }
          : story,
      ),
    );
    setReplyText('');
  };

  const toggleHighlight = (storyId) => {
    setStories((current) =>
      current.map((story) =>
        story.id === storyId ? { ...story, highlighted: !story.highlighted } : story,
      ),
    );
  };

  const handleViewerClick = (event) => {
    if (event.target.closest('.viewer-controls')) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const clickX = event.clientX - rect.left;

    if (clickX < rect.width / 2) {
      showPreviousStory();
      return;
    }

    showNextStory();
  };

  const handleTouchStart = (event) => {
    touchStartRef.current = clientPoint(event).x;
  };

  const handleTouchEnd = (event) => {
    if (touchStartRef.current === null) {
      return;
    }

    const distance = clientPoint(event).x - touchStartRef.current;

    if (Math.abs(distance) > 48) {
      if (distance < 0) {
        showNextStory();
      } else {
        showPreviousStory();
      }
    }

    touchStartRef.current = null;
  };

  return (
    <main className={`app-shell ${isDarkMode ? 'dark-mode' : ''}`}>
      <section className="phone-shell" aria-label="24 hour stories">
        <header className="top-bar">
          <div>
            <p className="eyebrow">Week Two Progress</p>
            <h1>Stories</h1>
          </div>
          <div className="top-actions">
            <button
              className="mode-button"
              type="button"
              aria-label="Toggle dark mode"
              onClick={() => setIsDarkMode((value) => !value)}
            >
              {isDarkMode ? '☀' : '☾'}
            </button>
            <button
              className="icon-button"
              type="button"
              aria-label="Add story"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
            >
              {isUploading ? '...' : '+'}
            </button>
          </div>
          <input
            ref={fileInputRef}
            className="file-input"
            type="file"
            accept="image/*"
            onChange={handleFileChange}
          />
        </header>

        <section className="stories-section" aria-label="Stories">
          <p className="section-label">Stories</p>
          <div className="story-rail" aria-label="Story list">
            <button
              className="story-chip add-chip"
              type="button"
              aria-label="Upload story"
              onClick={() => fileInputRef.current?.click()}
            >
              <span>+</span>
            </button>

            <AnimatePresence initial={false}>
              {stories.map((story, index) => (
                <Motion.button
                  className="story-chip"
                  type="button"
                  key={story.id}
                  aria-label={`Open story ${index + 1}`}
                  onClick={() => showStory(index)}
                  initial={{ opacity: 0, scale: 0.82 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.82 }}
                  whileTap={{ scale: 0.94 }}
                >
                  <img src={story.image} alt="" />
                </Motion.button>
              ))}
            </AnimatePresence>
          </div>
        </section>

        {highlights.length > 0 && (
          <section className="highlights" aria-label="Story highlights">
            <p className="section-label">Highlights</p>
            <div className="highlight-list">
              {highlights.map((story) => (
                <img src={story.image} alt="" key={story.id} />
              ))}
            </div>
          </section>
        )}

        <section className="content-panel" aria-label="Posts">
          <p className="section-label">Posts</p>
          {stories.length > 0 ? (
            <div className="story-grid">
              {stories.map((story, index) => (
                <Motion.article
                  className="story-card"
                  key={story.id}
                  layout
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  <button type="button" onClick={() => showStory(index)}>
                    <img src={story.image} alt="" />
                    <strong className="post-badge">Post</strong>
                    <span>{formatTimeLeft(story)}</span>
                  </button>
                  <div className="card-actions">
                    <button type="button" onClick={() => toggleHighlight(story.id)}>
                      {story.highlighted ? 'Saved' : 'Highlight'}
                    </button>
                    <p>
                      {story.analytics.views} views · {story.analytics.reactions} reacts
                    </p>
                  </div>
                </Motion.article>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-preview" />
              <p>No stories yet</p>
            </div>
          )}
        </section>

        {error && <p className="status-message">{error}</p>}
      </section>

      <StoryEditor
        draft={editorDraft}
        onChange={setEditorDraft}
        onCancel={() => setEditorDraft(null)}
        onPublish={publishStory}
      />

      <AnimatePresence>
        {activeStory && (
          <Motion.section
            className="viewer"
            aria-label="Story viewer"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="viewer-progress" key={progressKey}>
              <span className={isPaused ? 'paused' : ''} />
            </div>
            <button
              className="viewer-close"
              type="button"
              aria-label="Close story"
              onClick={closeViewer}
            >
              x
            </button>
            <button
              className="viewer-stage"
              type="button"
              aria-label="Next or previous story"
              onClick={handleViewerClick}
              onPointerDown={() => setIsPaused(true)}
              onPointerUp={() => setIsPaused(false)}
              onPointerLeave={() => setIsPaused(false)}
            >
              <Motion.img
                src={activeStory.image}
                alt=""
                key={activeStory.id}
                initial={{ opacity: 0, scale: 1.04 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.24 }}
              />
              <div className="viewer-controls">
                <div className="reaction-row">
                  {REACTIONS.map((reaction) => (
                    <button
                      type="button"
                      key={reaction}
                      onClick={() => addReaction(reaction)}
                    >
                      {reaction}
                    </button>
                  ))}
                </div>
                <form className="reply-form" onSubmit={sendReply}>
                  <input
                    value={replyText}
                    onChange={(event) => setReplyText(event.target.value)}
                    placeholder="Reply..."
                  />
                  <button type="submit">Send</button>
                </form>
                <p className="analytics-line">
                  {activeStory.analytics.views} views · {activeStory.analytics.reactions}{' '}
                  reactions · {activeStory.analytics.replies} replies
                </p>
              </div>
            </button>
          </Motion.section>
        )}
      </AnimatePresence>
    </main>
  );
}

function StoryEditor({ draft, onChange, onCancel, onPublish }) {
  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const dragRef = useRef(null);

  useEffect(() => {
    if (!draft || !canvasRef.current) {
      return;
    }

    const canvas = canvasRef.current;
    canvas.width = draft.width;
    canvas.height = draft.height;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);

    draft.drawings.forEach((drawing) => {
      loadImage(drawing).then((image) => {
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
      });
    });
  }, [draft]);

  if (!draft) {
    return null;
  }

  const updateDraft = (changes) => onChange({ ...draft, ...changes });

  const addText = () => {
    updateDraft({
      overlays: [
        ...draft.overlays,
        {
          id: crypto.randomUUID(),
          type: 'text',
          text: 'Your text',
          x: 0.5,
          y: 0.5,
        },
      ],
    });
  };

  const addSticker = (sticker) => {
    updateDraft({
      overlays: [
        ...draft.overlays,
        {
          id: crypto.randomUUID(),
          type: 'sticker',
          text: sticker,
          x: 0.5,
          y: 0.34,
        },
      ],
    });
  };

  const beginDraw = (event) => {
    if (draft.activeTool !== 'draw') {
      return;
    }

    isDrawingRef.current = true;
    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    const point = clientPoint(event);

    context.strokeStyle = '#ffffff';
    context.lineWidth = 18;
    context.lineCap = 'round';
    context.beginPath();
    context.moveTo(
      ((point.x - rect.left) / rect.width) * canvas.width,
      ((point.y - rect.top) / rect.height) * canvas.height,
    );
  };

  const draw = (event) => {
    if (!isDrawingRef.current || draft.activeTool !== 'draw') {
      return;
    }

    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    const point = clientPoint(event);

    context.lineTo(
      ((point.x - rect.left) / rect.width) * canvas.width,
      ((point.y - rect.top) / rect.height) * canvas.height,
    );
    context.stroke();
  };

  const endDraw = () => {
    if (!isDrawingRef.current) {
      return;
    }

    isDrawingRef.current = false;
    updateDraft({
      drawings: [...draft.drawings, canvasRef.current.toDataURL('image/png')],
      undoneDrawings: [],
    });
  };

  const undoDrawing = () => {
    if (draft.drawings.length === 0) {
      return;
    }

    updateDraft({
      drawings: draft.drawings.slice(0, -1),
      undoneDrawings: [draft.drawings.at(-1), ...draft.undoneDrawings],
    });
  };

  const redoDrawing = () => {
    if (draft.undoneDrawings.length === 0) {
      return;
    }

    updateDraft({
      drawings: [...draft.drawings, draft.undoneDrawings[0]],
      undoneDrawings: draft.undoneDrawings.slice(1),
    });
  };

  const beginDrag = (event, id) => {
    if (draft.activeTool === 'draw') {
      return;
    }

    dragRef.current = id;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const dragOverlay = (event) => {
    if (!dragRef.current) {
      return;
    }

    const rect = event.currentTarget.parentElement.getBoundingClientRect();
    const x = Math.min(0.95, Math.max(0.05, (event.clientX - rect.left) / rect.width));
    const y = Math.min(0.95, Math.max(0.05, (event.clientY - rect.top) / rect.height));

    updateDraft({
      overlays: draft.overlays.map((overlay) =>
        overlay.id === dragRef.current ? { ...overlay, x, y } : overlay,
      ),
    });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  return (
    <Motion.section
      className="editor"
      aria-label="Story editor"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <div className="editor-stage">
        <img src={draft.image} alt="" />
        <canvas
          ref={canvasRef}
          onPointerDown={beginDraw}
          onPointerMove={draw}
          onPointerUp={endDraw}
          onPointerLeave={endDraw}
        />
        {draft.overlays.map((overlay) => (
          <button
            className={`overlay-item ${overlay.type}`}
            type="button"
            key={overlay.id}
            style={{ left: `${overlay.x * 100}%`, top: `${overlay.y * 100}%` }}
            onPointerDown={(event) => beginDrag(event, overlay.id)}
            onPointerMove={dragOverlay}
            onPointerUp={endDrag}
          >
            {overlay.text}
          </button>
        ))}
      </div>
      <div className="editor-toolbar">
        <button type="button" onClick={() => updateDraft({ activeTool: 'text' })}>
          Move
        </button>
        <button type="button" onClick={() => updateDraft({ activeTool: 'draw' })}>
          Draw
        </button>
        <button type="button" onClick={addText}>
          Text
        </button>
        {STICKERS.map((sticker) => (
          <button type="button" key={sticker} onClick={() => addSticker(sticker)}>
            {sticker}
          </button>
        ))}
        <button type="button" onClick={undoDrawing}>
          Undo
        </button>
        <button type="button" onClick={redoDrawing}>
          Redo
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="publish-button" type="button" onClick={onPublish}>
          Publish
        </button>
      </div>
    </Motion.section>
  );
}

export default App;
