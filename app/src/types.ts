export type AppScreen = 'bookshelf' | 'workspace';

export type EditorMode = 'write' | 'review' | 'grammar';

export type LeftSection =
  | { type: 'chapter'; chapterId: string }
  | { type: 'story-bible'; category: 'characters' | 'locations' | 'items-lore' }
  | { type: 'settings' };

export interface ChapterSnapshot {
  id: string;
  label: string;
  createdAt: string;
  wordCount: number;
  paragraphs: string[];
  isAuto?: boolean;
  filePath?: string;
}

export interface ChapterSummaryCache {
  contentHash: string;
  summary: string;
  keyQuotes: string[];
  cachedAt: string;
}

export interface Chapter {
  id: string;
  number: number;
  title: string;
  wordCount: number;
  dayLabel: string;
  location: string;
  paragraphs: string[];
  snapshots?: ChapterSnapshot[];
  aiCache?: ChapterSummaryCache;
  alerts: {
    continuity: number;
    mechanics: number;
    polish: number;
  };
}

export interface EntityMention {
  chapterId: string;
  chapterNumber: number;
  quote: string;
}

export interface StoryBibleEntity {
  id: string;
  name: string;
  aliases: string[];
  category: 'characters' | 'locations' | 'items-lore';
  role: string;
  badge?: string;
  avatarInitials: string;
  avatarTone: 'amber' | 'slate' | 'sage' | 'terra';
  imageDataUrl?: string;
  summary: string;
  traits: { label: string; value: string }[];
  carryoverState: string;
  knowledgeNotes?: string;
  chaptersPresent: number[];
  mentions: EntityMention[];
  needsReview?: boolean;
}

export interface ContinuityConflict {
  id: string;
  entityId: string;
  title: string;
  shortLabel: string;
  severity: 'must-check' | 'note';
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  pageNumber: number;
  currentPhrase: string;
  currentExcerpt: string;
  earlierChapterId: string;
  earlierChapterNumber: number;
  earlierChapterTitle: string;
  earlierPageNumber: number;
  earlierPhrase: string;
  earlierExcerpt: string;
  summary: string;
  fingerprint?: string;
  status: 'open' | 'resolved' | 'dismissed' | 'flagged';
}

export interface MechanicsAlert {
  id: string;
  chapterId: string;
  category:
    | 'Grammar & Correctness'
    | 'Spelling Variant'
    | 'Hyphenation Inconsistency'
    | 'Repeated Word / Typo'
    | 'Punctuation Alert';
  title: string;
  description: string;
  matchText: string;
  paragraphIndex?: number;
  replacement?: string;
  fixLabel: string;
  status: 'open' | 'fixed' | 'dismissed';
}

export interface PolishNote {
  id: string;
  chapterId: string;
  category: 'Overused Verb' | 'Image Cliché' | 'Cadence & Rhythm' | 'Filter Word';
  title: string;
  description: string;
  matchText: string;
  paragraphIndex: number;
  alternatives?: string[];
  isBracketed?: boolean;
  status: 'open' | 'marked' | 'dismissed';
}

export interface PlotThread {
  id: string;
  title: string;
  status: 'open' | 'active' | 'resolved' | 'setup';
  statusText: string;
  tone: 'amber' | 'slate' | 'sage' | 'terra';
  startChapter: number;
  endChapter: number;
  category: 'Chekhov\'s Guns' | 'Unresolved Subplots' | 'Resolved' | 'Suspense / Pacing';
  notes: string;
}

export type AIProvider = 'gemini' | 'webchat' | 'openai' | 'anthropic' | 'ollama';

export interface AIConfig {
  provider: AIProvider;
  apiKey: string;
  fastModel: string;
  reasoningModel: string;
  baseUrl?: string;
}

export interface BookSettings {
  bookType?: 'fiction' | 'nonfiction';
  pov: 'Third-Person Limited' | 'First-Person' | 'Third-Person Omniscient';
  tense: 'Past Tense' | 'Present Tense';
  dialect: 'US English' | 'UK English';
  dailyWordGoal: number;
  autoSnapshotWords?: number;
  customDictionary: string[];
  watchWords: string[];
  worldNotes?: string;
}

export interface EditorialReviewEvidence {
  chapterNumber: number;
  paragraphId?: string;
  quote: string;
}

export interface EditorialReviewFinding {
  id?: string;
  title: string;
  severity: 'major' | 'moderate' | 'note';
  detail: string;
  whyItMatters?: string;
  howToFix?: string[];
  suggestion: string;
  chapters: number[];
  evidence: EditorialReviewEvidence[];
  addressed?: boolean;
}

export interface EditorialReviewChapterNote {
  chapterNumber: number;
  roleInArc: string;
  assessment: string;
  keyFix: string;
}

export interface EditorialReviewSection {
  key: string;
  title: string;
  findings: EditorialReviewFinding[];
}

export interface EditorialReviewStrength {
  title: string;
  detail: string;
  chapterNumber?: number;
  quote?: string;
}

export interface EditorialReviewReport {
  generatedAt: string;
  manuscriptHash: string;
  overview: string;
  strengths: EditorialReviewStrength[];
  sections: EditorialReviewSection[];
  chapterNotes?: EditorialReviewChapterNote[];
  priorities: string[];
  addressedPriorities?: number[];
}

export interface BookProject {
  id: string;
  title: string;
  subtitle: string;
  genre: string;
  draftLabel: string;
  wordCount: number;
  lastEdited: string;
  coverTone: 'amber' | 'slate' | 'sage';
  coverAccent: string;
  chapters: Chapter[];
  entities: StoryBibleEntity[];
  conflicts: ContinuityConflict[];
  mechanicsAlerts: MechanicsAlert[];
  polishNotes: PolishNote[];
  plotThreads: PlotThread[];
  editorialReview?: EditorialReviewReport;
  settings: BookSettings;
}

export interface AlleDesktopAPI {
  isDesktop: boolean;
  platform: string;
  saveSnapshotFile: (payload: {
    bookTitle: string;
    chapterNumber: number;
    chapterTitle: string;
    snapshotLabel: string;
    wordCount: number;
    content: string;
  }) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
  openSnapshotsFolder: (bookTitle?: string) => Promise<string>;
  getSnapshotsDir: (bookTitle?: string) => Promise<string>;
}

declare global {
  interface Window {
    alleDesktop?: AlleDesktopAPI;
  }
}
