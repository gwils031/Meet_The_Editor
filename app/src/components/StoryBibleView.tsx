import { ArrowUpRight, ImagePlus, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { Chapter, StoryBibleEntity } from '../types';

interface StoryBibleViewProps {
  category: 'characters' | 'locations' | 'items-lore';
  entities: StoryBibleEntity[];
  activeChapter: Chapter;
  selectedEntityId: string | null;
  isScanning: boolean;
  onScanManuscript: () => void;
  onJumpToChapter: (chapterId: string) => void;
  onAddEntity: (category: 'characters' | 'locations' | 'items-lore') => void;
  onUpdateEntity: (entity: StoryBibleEntity) => void;
  onDeleteEntity: (entityId: string) => void;
  onToast: (message: string) => void;
}

const CATEGORY_TITLES: Record<'characters' | 'locations' | 'items-lore', string> = {
  characters: 'Characters',
  locations: 'Locations',
  'items-lore': 'Items & Lore'
};

const CATEGORY_SINGULAR: Record<'characters' | 'locations' | 'items-lore', string> = {
  characters: 'Character',
  locations: 'Location',
  'items-lore': 'Item'
};

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 240;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Invalid image'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

export function StoryBibleView({
  category,
  entities,
  activeChapter,
  selectedEntityId,
  isScanning,
  onScanManuscript,
  onJumpToChapter,
  onAddEntity,
  onUpdateEntity,
  onDeleteEntity,
  onToast
}: StoryBibleViewProps) {
  const [filterMode, setFilterMode] = useState<'current-chapter' | 'all' | 'needs-review'>('all');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [uploadTargetId, setUploadTargetId] = useState<string | null>(null);
  const [newTraitLabel, setNewTraitLabel] = useState('');
  const [newTraitValue, setNewTraitValue] = useState('');
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const activeChapterText = useMemo(
    () => activeChapter.paragraphs.join(' ').toLowerCase(),
    [activeChapter]
  );

  const categoryEntities = useMemo(
    () => entities.filter((e) => e.category === category),
    [entities, category]
  );

  const inCurrentChapterIds = useMemo(() => {
    const ids = new Set<string>();
    for (const ent of categoryEntities) {
      if (
        ent.chaptersPresent.includes(activeChapter.number) ||
        ent.aliases.some((a) => activeChapterText.includes(a.toLowerCase()))
      ) {
        ids.add(ent.id);
      }
    }
    return ids;
  }, [categoryEntities, activeChapter.number, activeChapterText]);

  const visibleEntities = useMemo(() => {
    return categoryEntities.filter((ent) => {
      if (filterMode === 'current-chapter' && !inCurrentChapterIds.has(ent.id)) return false;
      if (filterMode === 'needs-review' && !ent.needsReview) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          ent.name.toLowerCase().includes(q) ||
          ent.role.toLowerCase().includes(q) ||
          ent.summary.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [categoryEntities, filterMode, inCurrentChapterIds, search]);

  const needsReviewCount = categoryEntities.filter((e) => e.needsReview).length;

  const handleImageFile = async (file: File) => {
    if (!uploadTargetId) return;
    const target = entities.find((e) => e.id === uploadTargetId);
    if (!target) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      onUpdateEntity({ ...target, imageDataUrl: dataUrl });
      onToast(`Pinned reference image for ${target.name}`);
    } catch {
      onToast('Could not load that image');
    } finally {
      setUploadTargetId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-8 md:px-14 py-10 bg-[var(--bg-canvas)]">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImageFile(file);
          e.target.value = '';
        }}
      />

      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-1">
              Story Bible
            </p>
            <h1 className="font-serif-book text-3xl font-normal tracking-tight">
              {CATEGORY_TITLES[category]}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isScanning}
              onClick={onScanManuscript}
              className="px-3 py-1.5 rounded-md text-xs font-medium border border-[var(--border-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] disabled:opacity-50 cursor-pointer"
            >
              {isScanning ? 'Scanning manuscript…' : 'Auto-scan draft'}
            </button>
            <button
              type="button"
              onClick={() => onAddEntity(category)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--ink-primary)] text-[var(--bg-canvas)] hover:opacity-90 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New {CATEGORY_SINGULAR[category]}</span>
            </button>
          </div>
        </div>

        {/* Quiet Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-8 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-4 text-xs">
            <button
              type="button"
              onClick={() => setFilterMode('current-chapter')}
              className={`pb-1.5 -mb-[17px] border-b-2 transition-colors cursor-pointer ${
                filterMode === 'current-chapter'
                  ? 'border-[var(--ink-primary)] text-[var(--ink-primary)] font-medium'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              In Chapter {activeChapter.number} ({inCurrentChapterIds.size})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`pb-1.5 -mb-[17px] border-b-2 transition-colors cursor-pointer ${
                filterMode === 'all'
                  ? 'border-[var(--ink-primary)] text-[var(--ink-primary)] font-medium'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              All ({categoryEntities.length})
            </button>
            {needsReviewCount > 0 ? (
              <button
                type="button"
                onClick={() => setFilterMode('needs-review')}
                className={`pb-1.5 -mb-[17px] border-b-2 transition-colors cursor-pointer ${
                  filterMode === 'needs-review'
                    ? 'border-[var(--terra-accent)] text-[var(--terra-ink)] font-medium'
                    : 'border-transparent text-[var(--terra-ink)]/80 hover:text-[var(--terra-ink)]'
                }`}
              >
                Needs Review ({needsReviewCount})
              </button>
            ) : null}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter…"
              className="pl-8 pr-3 py-1 rounded-md border border-[var(--border-hairline)] bg-transparent text-xs text-[var(--ink-primary)] w-48 focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>
        </div>

        {/* Clean Editorial Dossier List */}
        {visibleEntities.length === 0 ? (
          <div className="py-16 text-center">
            <p className="font-serif-book text-lg text-[var(--ink-secondary)]">
              No {CATEGORY_TITLES[category].toLowerCase()} detected in Chapter {activeChapter.number}.
            </p>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className="mt-3 text-xs font-medium text-[var(--amber-ink)] hover:underline cursor-pointer"
            >
              View all {categoryEntities.length} entries →
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {visibleEntities.map((entity) => {
              const isHighlighted = selectedEntityId === entity.id;
              const isEditing = editingId === entity.id;

              return (
                <article
                  key={entity.id}
                  className={`py-7 first:pt-0 transition-colors ${
                    isHighlighted ? 'pl-4 -ml-4 border-l-2 border-[var(--amber-accent)]' : ''
                  }`}
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                    {/* Left Portrait & Identity */}
                    <div className="md:col-span-5 flex items-start gap-4">
                      <button
                        type="button"
                        onClick={() => {
                          setUploadTargetId(entity.id);
                          imageInputRef.current?.click();
                        }}
                        title="Upload reference image"
                        className="group relative w-16 h-20 rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-sidebar)] overflow-hidden flex flex-col items-center justify-center shrink-0 cursor-pointer hover:border-[var(--ink-secondary)] transition-colors"
                      >
                        {entity.imageDataUrl ? (
                          <img
                            src={entity.imageDataUrl}
                            alt={entity.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="font-serif-book text-base text-[var(--ink-secondary)] group-hover:hidden">
                            {entity.avatarInitials}
                          </span>
                        )}
                        <span className="absolute inset-0 bg-black/45 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <ImagePlus className="w-4 h-4" />
                        </span>
                      </button>

                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={entity.name}
                              onChange={(e) => onUpdateEntity({ ...entity, name: e.target.value })}
                              placeholder="Name"
                              className="w-full font-serif-book text-lg bg-transparent border-b border-[var(--border-strong)] focus:outline-none"
                            />
                            <input
                              type="text"
                              value={entity.role}
                              onChange={(e) => onUpdateEntity({ ...entity, role: e.target.value })}
                              placeholder="Role"
                              className="w-full text-xs text-[var(--ink-secondary)] bg-transparent border-b border-[var(--border-hairline)] focus:outline-none"
                            />
                            <input
                              type="text"
                              value={entity.aliases.join(', ')}
                              onChange={(e) =>
                                onUpdateEntity({
                                  ...entity,
                                  aliases: e.target.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean)
                                })
                              }
                              placeholder="Aliases (comma-separated)"
                              className="w-full text-[11px] text-[var(--ink-muted)] bg-transparent border-b border-[var(--border-hairline)] focus:outline-none"
                            />
                            <textarea
                              value={entity.summary}
                              onChange={(e) => onUpdateEntity({ ...entity, summary: e.target.value })}
                              rows={3}
                              placeholder="Summary…"
                              className="w-full text-xs text-[var(--ink-primary)] bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded p-2 resize-none focus:outline-none"
                            />
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-baseline gap-2 flex-wrap">
                                <h2 className="font-serif-book text-xl font-medium text-[var(--ink-primary)]">
                                  {entity.name}
                                </h2>
                                {entity.badge ? (
                                  <span className="text-[11px] text-[var(--ink-muted)]">
                                    · {entity.badge}
                                  </span>
                                ) : null}
                              </div>
                              <button
                                type="button"
                                onClick={() => setEditingId(entity.id)}
                                title="Edit entry"
                                className="p-1 rounded text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p className="text-xs text-[var(--ink-secondary)] mt-0.5">{entity.role}</p>
                            <p className="text-xs text-[var(--ink-secondary)] mt-2.5 leading-relaxed">
                              {entity.summary}
                            </p>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Middle Traits & Presence */}
                    <div className="md:col-span-3 space-y-2 text-xs">
                      {entity.traits.map((trait, tIdx) => (
                        <div key={`${trait.label}-${tIdx}`} className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <span className="text-[11px] text-[var(--ink-muted)] block">
                              {trait.label}
                            </span>
                            {isEditing ? (
                              <input
                                type="text"
                                value={trait.value}
                                onChange={(e) => {
                                  const nextTraits = entity.traits.map((t, i) =>
                                    i === tIdx ? { ...t, value: e.target.value } : t
                                  );
                                  onUpdateEntity({ ...entity, traits: nextTraits });
                                }}
                                className="w-full text-xs text-[var(--ink-primary)] bg-transparent border-b border-[var(--border-hairline)] focus:outline-none"
                              />
                            ) : (
                              <span className="text-[var(--ink-primary)]">{trait.value}</span>
                            )}
                          </div>
                          {isEditing ? (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateEntity({
                                  ...entity,
                                  traits: entity.traits.filter((_, i) => i !== tIdx)
                                })
                              }
                              className="text-[var(--ink-muted)] hover:text-[var(--terra-ink)] mt-3 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          ) : null}
                        </div>
                      ))}

                      {isEditing ? (
                        <div className="pt-2 space-y-1.5 border-t border-[var(--border-hairline)]">
                          <div className="flex gap-1">
                            <input
                              type="text"
                              value={newTraitLabel}
                              onChange={(e) => setNewTraitLabel(e.target.value)}
                              placeholder="Trait"
                              className="w-1/2 px-1.5 py-1 rounded border border-[var(--border-hairline)] bg-transparent text-[11px]"
                            />
                            <input
                              type="text"
                              value={newTraitValue}
                              onChange={(e) => setNewTraitValue(e.target.value)}
                              placeholder="Value"
                              className="w-1/2 px-1.5 py-1 rounded border border-[var(--border-hairline)] bg-transparent text-[11px]"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (!newTraitLabel.trim() || !newTraitValue.trim()) return;
                              onUpdateEntity({
                                ...entity,
                                traits: [
                                  ...entity.traits,
                                  { label: newTraitLabel.trim(), value: newTraitValue.trim() }
                                ]
                              });
                              setNewTraitLabel('');
                              setNewTraitValue('');
                            }}
                            className="text-[11px] font-medium text-[var(--amber-ink)] hover:underline cursor-pointer"
                          >
                            + Add trait
                          </button>
                        </div>
                      ) : null}

                      <div className="pt-2">
                        <span className="text-[11px] text-[var(--ink-muted)] block mb-1">
                          Chapters Present
                        </span>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => {
                            const present = entity.chaptersPresent.includes(num);
                            return (
                              <span
                                key={num}
                                title={`Chapter ${num}`}
                                className={`h-1.5 flex-1 rounded-full ${
                                  present ? 'bg-[var(--amber-accent)]' : 'bg-[var(--bg-subtle)]'
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Right Mentions Timeline + Edit Actions */}
                    <div className="md:col-span-4 space-y-2">
                      {isEditing ? (
                        <div className="space-y-2">
                          <label className="block">
                            <span className="text-[11px] text-[var(--ink-muted)] block mb-1">
                              Carryover State
                            </span>
                            <input
                              type="text"
                              value={entity.carryoverState}
                              onChange={(e) =>
                                onUpdateEntity({ ...entity, carryoverState: e.target.value })
                              }
                              className="w-full text-xs bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded px-2 py-1"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] text-[var(--ink-muted)] block mb-1">
                              Knowledge / Secrets
                            </span>
                            <input
                              type="text"
                              value={entity.knowledgeNotes ?? ''}
                              onChange={(e) =>
                                onUpdateEntity({ ...entity, knowledgeNotes: e.target.value })
                              }
                              className="w-full text-xs bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded px-2 py-1"
                            />
                          </label>
                          <div className="flex items-center justify-between pt-2">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteEntity(entity.id);
                                setEditingId(null);
                              }}
                              className="inline-flex items-center gap-1 text-xs text-[var(--terra-ink)] hover:underline cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-3 py-1 rounded bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-medium hover:opacity-90 cursor-pointer"
                            >
                              Done
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <span className="text-[11px] uppercase tracking-[0.1em] text-[var(--ink-muted)] block">
                            Mentions in Draft
                          </span>
                          {entity.mentions.map((m, idx) => (
                            <button
                              key={`${m.chapterId}-${idx}`}
                              type="button"
                              onClick={() => onJumpToChapter(m.chapterId)}
                              className="w-full text-left flex items-start justify-between gap-2 py-1 rounded hover:bg-[var(--hover)] px-1.5 -mx-1.5 transition-colors cursor-pointer group"
                            >
                              <span className="text-xs text-[var(--ink-secondary)] leading-snug">
                                <span className="font-mono-meta text-[11px] text-[var(--ink-primary)] mr-1.5">
                                  Ch.{m.chapterNumber}
                                </span>
                                <span className="font-serif-book italic">{m.quote}</span>
                              </span>
                              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--ink-muted)] opacity-0 group-hover:opacity-100 shrink-0 mt-0.5 transition-opacity" />
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
