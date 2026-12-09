/**
 * Mock API client — used to build out the UI until the real backend converges
 * (task 17.1 constraint: "Build against shared types from task 1.2 and a mock
 * API client until convergence").
 *
 * It implements the same {@link HttpClient} contract as the real client and
 * still runs every fixture through the caller-supplied Zod schema, so mock data
 * is held to exactly the same boundary contract as live data. Swapping the mock
 * for the real {@link ApiClient} is a single wiring change (see `services/index.ts`).
 */
import type {
  AccessGrant,
  Anchor,
  Document,
  FeedbackItem,
} from '@wren/types';

import { appConfig } from '@/config/env';

import { ApiError, type HttpClient, type RequestOptions } from './apiClient';

/** A registry of canned responses keyed by `"<METHOD> <path>"`. */
export type MockRoutes = Record<string, unknown>;

/**
 * Local fixture shape for the legacy writing-type mock routes. These routes are
 * data-only (served as `unknown` through {@link MockRoutes}); the canonical
 * catalog entity is {@link import('@wren/types').DocumentType}.
 */
interface WritingTypeFixture {
  readonly id: string;
  readonly organizationId: string;
  readonly name: string;
  readonly accessState: 'OPEN' | 'LOCKED';
  readonly sizeLimitWords: number | null;
}

/** Illustrative fixtures shaped by the shared domain contract (`@wren/types`). */
const sampleWritingTypes: WritingTypeFixture[] = [
  { id: 'wt-criminal-law', organizationId: 'org-law', name: 'Criminal Law', accessState: 'OPEN', sizeLimitWords: null },
  { id: 'wt-tort-law', organizationId: 'org-law', name: 'Tort Law', accessState: 'OPEN', sizeLimitWords: null },
  { id: 'wt-property-law', organizationId: 'org-law', name: 'Property Law', accessState: 'LOCKED', sizeLimitWords: null },
];

interface ContentTypeFixture {
  readonly id: string;
  readonly organizationId: string;
  readonly writingTypeId: string;
  readonly name: string;
}

const sampleContentTypes: ContentTypeFixture[] = [
  { id: 'ct-legal-memo', organizationId: 'org-law', writingTypeId: 'wt-criminal-law', name: 'Legal Memorandum' },
  { id: 'ct-opinion-letter', organizationId: 'org-law', writingTypeId: 'wt-criminal-law', name: 'Opinion Letter' },
  { id: 'ct-pleadings', organizationId: 'org-law', writingTypeId: 'wt-criminal-law', name: 'Pleadings' },
  { id: 'ct-factum', organizationId: 'org-law', writingTypeId: 'wt-criminal-law', name: 'Factum' },
  { id: 'ct-contract', organizationId: 'org-law', writingTypeId: 'wt-criminal-law', name: 'Contract / Agreement' },
  { id: 'ct-blog-post', organizationId: 'org-law', writingTypeId: 'wt-criminal-law', name: 'Blog Post' },
  { id: 'ct-academic-paper', organizationId: 'org-law', writingTypeId: 'wt-criminal-law', name: 'Academic Essay / Paper / Article' },
  { id: 'ct-tort-legal-memo', organizationId: 'org-law', writingTypeId: 'wt-tort-law', name: 'Legal Memorandum' },
  { id: 'ct-tort-opinion-letter', organizationId: 'org-law', writingTypeId: 'wt-tort-law', name: 'Opinion Letter' },
  { id: 'ct-tort-pleadings', organizationId: 'org-law', writingTypeId: 'wt-tort-law', name: 'Pleadings' },
  { id: 'ct-tort-factum', organizationId: 'org-law', writingTypeId: 'wt-tort-law', name: 'Factum' },
  { id: 'ct-tort-contract', organizationId: 'org-law', writingTypeId: 'wt-tort-law', name: 'Contract / Agreement' },
  { id: 'ct-tort-blog-post', organizationId: 'org-law', writingTypeId: 'wt-tort-law', name: 'Blog Post' },
  { id: 'ct-tort-academic-paper', organizationId: 'org-law', writingTypeId: 'wt-tort-law', name: 'Academic Essay / Paper / Article' },
  { id: 'ct-prop-legal-memo', organizationId: 'org-law', writingTypeId: 'wt-property-law', name: 'Legal Memorandum' },
  { id: 'ct-prop-opinion-letter', organizationId: 'org-law', writingTypeId: 'wt-property-law', name: 'Opinion Letter' },
  { id: 'ct-prop-pleadings', organizationId: 'org-law', writingTypeId: 'wt-property-law', name: 'Pleadings' },
  { id: 'ct-prop-factum', organizationId: 'org-law', writingTypeId: 'wt-property-law', name: 'Factum' },
  { id: 'ct-prop-contract', organizationId: 'org-law', writingTypeId: 'wt-property-law', name: 'Contract / Agreement' },
  { id: 'ct-prop-blog-post', organizationId: 'org-law', writingTypeId: 'wt-property-law', name: 'Blog Post' },
  { id: 'ct-prop-academic-paper', organizationId: 'org-law', writingTypeId: 'wt-property-law', name: 'Academic Essay / Paper / Article' },
];

const sampleDocuments: Document[] = [
  {
    id: 'doc-1',
    ownerUserId: 'user-1',
    documentTypeId: 'wt-property-law',
    contentTypeId: 'ct-memo',
    name: 'Drafting Lien On Property',
    metadata: { 'Organization': 'Law', 'Document Type': 'Memo', 'Date Added': '2026-06-18' },
    status: 'Still Drafting',
    createdAt: '2026-06-18T00:00:00.000Z',
  },
  {
    id: 'doc-2',
    ownerUserId: 'user-1',
    documentTypeId: 'wt-tort-law',
    contentTypeId: 'ct-factum',
    name: 'Tort Claim Proposal',
    metadata: { 'Organization': 'Law', 'Document Type': 'Factum', 'Date Added': '2026-06-18' },
    status: 'Polishing',
    createdAt: '2026-06-18T00:00:00.000Z',
  },
  {
    id: 'doc-3',
    ownerUserId: 'user-1',
    documentTypeId: 'wt-criminal-law',
    contentTypeId: 'ct-memo',
    name: 'Appealing judgment',
    metadata: { 'Organization': 'Law', 'Document Type': 'Memo', 'Date Added': '2026-06-18' },
    status: 'Still Drafting',
    createdAt: '2026-06-18T00:00:00.000Z',
  },
];

/**
 * Sample AI Debrief fixture for `doc-1` (task 18.3). Structured by category
 * (Content, Organization, Clarity) with "What's Done Well" and "Areas for
 * Improvement" items. Every item validates against the shared
 * `feedbackItemSchema` — no `replacementProse` field exists anywhere in this
 * fixture (REQ-CORE-NOGHOST-01).
 */
const sampleDebrief = {
  documentId: 'doc-1',
  draftId: 'draft-1',
  generatedAt: '2024-01-02T00:00:00.000Z',
  items: [
    // Spelling / Grammar
    {
      id: 'fb-grammar-1',
      documentId: 'doc-1',
      errorCategoryId: 'Spelling / Grammar',
      kind: 'structural',
      questionText:
        'Most sentences are grammatically complete and use standard spelling throughout.',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    {
      id: 'fb-grammar-2',
      documentId: 'doc-1',
      errorCategoryId: 'Spelling / Grammar',
      kind: 'inline',
      questionText:
        'Several run-on sentences appear in this section. Could each independent clause be expressed as its own sentence?',
      quotedText:
        'Person 1 had pain and suffering and also had to miss work. It is believed maybe around $25,000 could be awarded but also maybe more because injuries can sometimes last long periods.',
      currentAnchorId: 'anchor-grammar-2',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    {
      id: 'fb-grammar-3',
      documentId: 'doc-1',
      errorCategoryId: 'Spelling / Grammar',
      kind: 'inline',
      questionText:
        'There are places where subject-verb agreement does not hold. Can you identify which subjects are singular vs. plural?',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    // Tone
    {
      id: 'fb-tone-1',
      documentId: 'doc-1',
      errorCategoryId: 'Tone',
      kind: 'structural',
      questionText:
        'The overall tone is appropriate for a professional legal document addressed to a supervising lawyer.',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    {
      id: 'fb-tone-2',
      documentId: 'doc-1',
      errorCategoryId: 'Tone',
      kind: 'inline',
      questionText:
        'Some phrasing here reads as conversational rather than formal. Is this the register expected for this document type?',
      quotedText:
        'Expenses happened too from medications and travel although receipts are not all available currently. Future treatment could happen depending if symptoms stay.',
      currentAnchorId: 'anchor-tone-2',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    // Clarity
    {
      id: 'fb-clarity-1',
      documentId: 'doc-1',
      errorCategoryId: 'Clarity',
      kind: 'structural',
      questionText:
        'The document communicates the overall situation in a way that is understandable to a general reader.',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    {
      id: 'fb-clarity-2',
      documentId: 'doc-1',
      errorCategoryId: 'Clarity',
      kind: 'inline',
      questionText:
        'Several sentences combine multiple ideas without clear connective structure. Could the main point be stated first, then qualified?',
      quotedText:
        'This is about a negligence claim maybe and happened in Kelowna sometime in January. Person 1 was walking near a building and there was ice.',
      currentAnchorId: 'anchor-clarity-2',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    {
      id: 'fb-clarity-3',
      documentId: 'doc-1',
      errorCategoryId: 'Clarity',
      kind: 'inline',
      questionText:
        'Hedging language (maybe, perhaps, probably) appears frequently. Where are you certain enough to state your position directly?',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    // Consistency / Coherence
    {
      id: 'fb-coherence-1',
      documentId: 'doc-1',
      errorCategoryId: 'Consistency / Coherence',
      kind: 'structural',
      questionText:
        'The document maintains a consistent perspective and does not contradict itself across sections.',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    {
      id: 'fb-coherence-2',
      documentId: 'doc-1',
      errorCategoryId: 'Consistency / Coherence',
      kind: 'inline',
      questionText:
        'The damages figure mentioned here differs from what appears earlier. Which is the intended amount, and can you reconcile the two references?',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    // Persuasiveness (domain-specific for tort law)
    {
      id: 'fb-persuasive-1',
      documentId: 'doc-1',
      errorCategoryId: 'Persuasiveness',
      kind: 'structural',
      questionText:
        'The document presents a position and attempts to support it with factual and legal reasoning.',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    {
      id: 'fb-persuasive-2',
      documentId: 'doc-1',
      errorCategoryId: 'Persuasiveness',
      kind: 'inline',
      questionText:
        'The conclusion here is stated without supporting authority. What case law or statutory provision supports this claim?',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    {
      id: 'fb-persuasive-3',
      documentId: 'doc-1',
      errorCategoryId: 'Persuasiveness',
      kind: 'inline',
      questionText:
        'The opposing position is not acknowledged here. Would addressing and distinguishing it strengthen your argument?',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    // Organization
    {
      id: 'fb-org-1',
      documentId: 'doc-1',
      errorCategoryId: 'Organization',
      kind: 'structural',
      questionText:
        'Information is separated into distinct sections, which helps readers locate key topics.',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    {
      id: 'fb-org-2',
      documentId: 'doc-1',
      errorCategoryId: 'Organization',
      kind: 'inline',
      questionText:
        'Related information is dispersed across multiple sections here. Would consolidating it in one place improve the flow?',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
    {
      id: 'fb-org-3',
      documentId: 'doc-1',
      errorCategoryId: 'Organization',
      kind: 'inline',
      questionText:
        'The progression from factual background to analysis to recommendation could be more sequential. Can you identify where the thread breaks?',
      sourceDraftId: 'draft-1',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
  ],
};

/** Regenerating returns updated feedback with progress patterns (Requirement 18). */
const regeneratedSampleDebrief = {
  ...sampleDebrief,
  draftId: 'draft-2',
  generatedAt: '2024-01-03T00:00:00.000Z',
  progressSummary: [
    {
      category: 'Spelling / Grammar',
      tendency: 'improving',
      description: 'Run-on sentences are less frequent than in your previous draft. Subject-verb agreement has improved across most sections.',
    },
    {
      category: 'Clarity',
      tendency: 'persistent',
      description: 'Hedging language (maybe, perhaps, probably) still appears frequently in legal conclusions where more direct statements would strengthen your position.',
    },
    {
      category: 'Persuasiveness',
      tendency: 'emerging',
      description: 'Your argument now cites supporting authority in some places, but several claims still lack a legal basis. Consider where case law or statute could reinforce your position.',
    },
  ],
};

/** `doc-2` has no generated feedback yet (Requirement 16.5: empty state). */
const emptySampleDebrief = {
  documentId: 'doc-2',
  draftId: 'draft-2',
  generatedAt: '2024-01-02T00:00:00.000Z',
  items: [],
};

/**
 * Inline Feedback Items + Anchors for `doc-1`'s editor view (task 18.2).
 * Separate from `sampleDebrief` (task 18.3's AI Debrief fixture) even though
 * `fb-1`/`anchor-1` overlap, since the two views are built and tested
 * independently. Includes one active anchor, one `removed` anchor, and one
 * item with no `currentAnchorId` at all — so both routes into the "no longer
 * applies" state (Requirement 12.4) have fixture coverage.
 */
const sampleAnchors: Anchor[] = [
  {
    id: 'anchor-1',
    feedbackItemId: 'fb-1',
    draftId: 'draft-1',
    paragraphIndex: 2,
    startOffset: 82,
    endOffset: 288,
    contentFingerprint: 'fp-anchor-1',
    state: 'active',
  },
  {
    id: 'anchor-2',
    feedbackItemId: 'fb-3',
    draftId: 'draft-1',
    paragraphIndex: 4,
    startOffset: 0,
    endOffset: 112,
    contentFingerprint: 'fp-anchor-2',
    state: 'active',
  },
  {
    id: 'anchor-3',
    feedbackItemId: 'fb-4',
    draftId: 'draft-1',
    paragraphIndex: 6,
    startOffset: 0,
    endOffset: 86,
    contentFingerprint: 'fp-anchor-3',
    state: 'active',
  },
  {
    id: 'anchor-grammar-2',
    feedbackItemId: 'fb-grammar-2',
    draftId: 'draft-1',
    paragraphIndex: 4,
    startOffset: 0,
    endOffset: 157,
    contentFingerprint: 'fp-grammar-2',
    state: 'active',
  },
  {
    id: 'anchor-tone-2',
    feedbackItemId: 'fb-tone-2',
    draftId: 'draft-1',
    paragraphIndex: 4,
    startOffset: 160,
    endOffset: 296,
    contentFingerprint: 'fp-tone-2',
    state: 'active',
  },
  {
    id: 'anchor-clarity-2',
    feedbackItemId: 'fb-clarity-2',
    draftId: 'draft-1',
    paragraphIndex: 2,
    startOffset: 0,
    endOffset: 100,
    contentFingerprint: 'fp-clarity-2',
    state: 'active',
  },
];

/**
 * Regenerated anchors for draft-2 — when debrief is regenerated, new anchors
 * are computed from the current document state (Requirement 18: progress
 * tracking requires anchors to be recomputed per draft version, never remapped).
 * These tie to the same feedback items but with updated offsets.
 */
const regeneratedSampleAnchors: Anchor[] = [
  {
    id: 'anchor-1-draft2',
    feedbackItemId: 'fb-1',
    draftId: 'draft-2',
    paragraphIndex: 2,
    startOffset: 82,
    endOffset: 288,
    contentFingerprint: 'fp-anchor-1-draft2',
    state: 'active',
  },
  {
    id: 'anchor-2-draft2',
    feedbackItemId: 'fb-3',
    draftId: 'draft-2',
    paragraphIndex: 4,
    startOffset: 0,
    endOffset: 112,
    contentFingerprint: 'fp-anchor-2-draft2',
    state: 'active',
  },
  {
    id: 'anchor-3-draft2',
    feedbackItemId: 'fb-4',
    draftId: 'draft-2',
    paragraphIndex: 6,
    startOffset: 0,
    endOffset: 86,
    contentFingerprint: 'fp-anchor-3-draft2',
    state: 'active',
  },
  {
    id: 'anchor-grammar-2-draft2',
    feedbackItemId: 'fb-grammar-2',
    draftId: 'draft-2',
    paragraphIndex: 4,
    startOffset: 0,
    endOffset: 157,
    contentFingerprint: 'fp-grammar-2-draft2',
    state: 'active',
  },
  {
    id: 'anchor-tone-2-draft2',
    feedbackItemId: 'fb-tone-2',
    draftId: 'draft-2',
    paragraphIndex: 4,
    startOffset: 160,
    endOffset: 296,
    contentFingerprint: 'fp-tone-2-draft2',
    state: 'active',
  },
  {
    id: 'anchor-clarity-2-draft2',
    feedbackItemId: 'fb-clarity-2',
    draftId: 'draft-2',
    paragraphIndex: 2,
    startOffset: 0,
    endOffset: 100,
    contentFingerprint: 'fp-clarity-2-draft2',
    state: 'active',
  },
];

const sampleInlineFeedbackItems: FeedbackItem[] = [
  {
    id: 'fb-1',
    documentId: 'doc-1',
    errorCategoryId: 'cat-clarity',
    kind: 'inline',
    questionText:
      'This sentence covers several ideas at once — can you separate the incident from the injuries and state each as its own clear sentence?',
    currentAnchorId: 'anchor-1',
    sourceDraftId: 'draft-1',
    createdAt: '2024-01-02T00:00:00.000Z',
  },
  {
    id: 'fb-3',
    documentId: 'doc-1',
    errorCategoryId: 'cat-terminology',
    kind: 'inline',
    questionText:
      'Are "pain and suffering" and "missed work" the precise legal terms for these categories of damages?',
    currentAnchorId: 'anchor-2',
    sourceDraftId: 'draft-1',
    createdAt: '2024-01-01T00:00:00.000Z',
  },
  {
    id: 'fb-4',
    documentId: 'doc-1',
    errorCategoryId: 'cat-structure',
    kind: 'inline',
    questionText:
      'What specific evidence exists here? Could you list the actual items rather than stating they exist generally?',
    currentAnchorId: 'anchor-3',
    sourceDraftId: 'draft-1',
    createdAt: '2024-01-01T00:00:00.000Z',
  },
];

/* -------------------------------------------------------------------------- */
/* Writer dashboard fixtures (task 19.1 — additive; keep self-contained).      */
/*                                                                            */
/* These back the writer dashboard's self-selection of OPEN Writing Types and */
/* the access-request flow for LOCKED ones. `GET /organizations` supplies the */
/* access state a Writing Type with `accessState: 'INHERIT'` resolves against */
/* (Requirement 4.1); `GET /access-grants` supplies the current user's grants */
/* (empty by default). Do NOT fold these into the fixtures above — they are    */
/* intentionally separate so this block merges trivially alongside other B3    */
/* tasks that also append routes here.                                         */
/* -------------------------------------------------------------------------- */

/** Minimal Organization access-state projection consumed by the dashboard. */
interface OrganizationAccessFixture {
  readonly id: string;
  readonly name: string;
  readonly accessState: 'OPEN' | 'LOCKED';
}

const sampleOrganizations: OrganizationAccessFixture[] = [
  { id: 'org-law', name: 'Law', accessState: 'OPEN' },
];

/** The current user holds no Access Grants by default (all LOCKED types stay LOCKED). */
const sampleAccessGrants: AccessGrant[] = [];

const dashboardMockRoutes: MockRoutes = {
  'GET /organizations': sampleOrganizations,
  'GET /access-grants': sampleAccessGrants,
  'POST /access-requests': { requested: true },
};

/* -------------------------------------------------------------------------- */
/* Writer progress-summary fixtures (task 18.4 — additive; keep self-contained)*/
/*                                                                            */
/* These back `<WriterProgressPanel>` so the qualitative progress summary      */
/* renders in the running app. Every fixture is shaped by                      */
/* `writerProgressSummarySchema` (no-numeric-scoring: NO score/grade/rank      */
/* fields anywhere — Requirement 18.3 / Property 19) and carries the draft-     */
/* anchoring reference (`draftId` / `reflectsDraftVersion`).                    */
/*                                                                            */
/* `doc-1` reflects a ≥2 draft version with qualitative patterns, so the       */
/* summary renders; `doc-2` is a first draft (`reflectsDraftVersion: 1`, no     */
/* patterns) so the draft-anchoring gate suppresses it. Do NOT fold these into  */
/* the fixtures above — kept separate so this block merges trivially alongside  */
/* other B3 tasks that also append routes here.                                */
/* -------------------------------------------------------------------------- */

/**
 * Progress summary for `doc-1` — a later draft (version ≥ 2) with qualitative
 * patterns. Purely qualitative: tendency enums + Socratic-consistent prose,
 * with no numeric score, grade, ranking, or comparison field.
 */
const sampleProgressSummary = {
  documentId: 'doc-1',
  draftId: 'draft-1',
  reflectsDraftVersion: 2,
  headline:
    'Across your drafts, your framing of holdings is getting clearer, while citation phrasing is still worth another look.',
  patterns: [
    {
      id: 'pp-1',
      errorCategoryId: 'cat-clarity',
      categoryLabel: 'Clarity of holding',
      tendency: 'improving',
      description:
        'Your main holdings are landing as single, focused sentences more often than in your earlier draft — keep leading with the holding before adding qualifications.',
    },
    {
      id: 'pp-2',
      errorCategoryId: 'cat-terminology',
      categoryLabel: 'Legal terminology',
      tendency: 'persistent',
      description:
        'A few terms of art are still standing in for the phrasing courts use — when you revise, check whether each term is the one the court itself would use.',
    },
  ],
};

/**
 * Progress summary for `doc-2` — a first draft. `reflectsDraftVersion: 1` with
 * no patterns, so the draft-anchoring gate in `<WriterProgressSummary>` renders
 * nothing (no pattern-level claims before a comparison point exists).
 */
const firstDraftProgressSummary = {
  documentId: 'doc-2',
  draftId: 'draft-2',
  reflectsDraftVersion: 1,
  headline:
    'This is your first draft, so there is nothing to compare against yet — write freely and your progress will appear from the next draft onward.',
  patterns: [],
};

const progressMockRoutes: MockRoutes = {
  'GET /documents/doc-1/progress': sampleProgressSummary,
  'GET /documents/doc-2/progress': firstDraftProgressSummary,
};

/* -------------------------------------------------------------------------- */
/* Field Expert configuration fixtures (task 19.2 — additive; self-contained). */
/*                                                                            */
/* These back the Field Expert console: Active-Writing-Type selection          */
/* (Requirement 23.4), the taxonomy editor (Requirement 24.1), the prompt      */
/* editor with its Admin/Field-Expert edit boundary (Requirement 32.2/32.3/    */
/* 32.7), the domain-scoped reference manager (Requirement 26), and the        */
/* all-users aggregate analytics view (Requirement 40.1). Every fixture below  */
/* is shaped by the schemas in `features/field-expert/fieldExpertSchemas.ts`   */
/* and validates at the boundary like every other mock. `wt-legal-memo` is the */
/* fully-populated sample type; `wt-contract-clause` is a second assigned type */
/* (empty taxonomy / zeroed analytics) so switching the active type has data.  */
/* Do NOT fold these into the fixtures above — kept separate so this block      */
/* merges trivially alongside the other B3 console tasks that append routes.    */
/* -------------------------------------------------------------------------- */

/** The Writing Types this Field Expert is assigned to (Requirement 23.4: may be several). */
const fieldExpertWritingTypes: WritingTypeFixture[] = [
  {
    id: 'wt-legal-memo',
    organizationId: 'org-allard-law',
    name: 'Legal Memo',
    accessState: 'OPEN',
    sizeLimitWords: null,
  },
  {
    id: 'wt-contract-clause',
    organizationId: 'org-allard-law',
    name: 'Contract Clause',
    accessState: 'LOCKED',
    sizeLimitWords: null,
  },
];

/** `wt-legal-memo` taxonomy — categories are data with stable ids (Requirement 24.1). */
const legalMemoTaxonomy = [
  {
    id: 'cat-clarity',
    writingTypeId: 'wt-legal-memo',
    label: 'Unclear Writing',
    order: 0,
  },
  {
    id: 'cat-summary',
    writingTypeId: 'wt-legal-memo',
    label: 'Inaccurate Summary',
    order: 1,
  },
  {
    id: 'cat-terminology',
    writingTypeId: 'wt-legal-memo',
    label: 'Incorrect Legal Terminology',
    order: 2,
  },
];

/** Adding a category returns the new, server-assigned entry. */
const addedLegalMemoCategory = {
  id: 'cat-style',
  writingTypeId: 'wt-legal-memo',
  label: 'Incorrect Style',
  order: 3,
};

/**
 * Renaming `cat-clarity` returns the SAME id with a new label — a label-only
 * update that preserves Feedback-Item linkage (Requirement 24.1), never a
 * delete + recreate.
 */
const renamedLegalMemoCategory = {
  id: 'cat-clarity',
  writingTypeId: 'wt-legal-memo',
  label: 'Clarity of Writing',
  order: 0,
};

/** Removing `cat-terminology` returns the remaining taxonomy. */
const legalMemoTaxonomyAfterRemoval = legalMemoTaxonomy.filter(
  (category) => category.id !== 'cat-terminology',
);

/**
 * `wt-legal-memo` prompt config. `domainPrompt` is Field-Expert-editable
 * (Requirement 32.2); `systemScaffolding` is Admin-owned, shown read-only, and
 * always the authoritative outer layer (Requirement 32.3, 32.7). Neither layer
 * contains any field that would produce replacement prose (REQ-CORE-NOGHOST-01).
 */
const legalMemoPromptConfig = {
  writingTypeId: 'wt-legal-memo',
  domainPrompt: {
    instructionText:
      'Ask Socratic questions that help the writer notice unclear holdings, ' +
      'misattributed quotations, and imprecise legal terminology. Reference the ' +
      "domain's conventions; never state the corrected sentence yourself.",
    tone: 'Encouraging, direct',
    density: 'standard',
    priority: 'Surface recurring issues first when the annotation cap binds.',
  },
  systemScaffolding: {
    systemInstructions:
      `You are ${appConfig.appName}, a Socratic writing coach. Emit only {category, question, ` +
      'anchor?, citation?}. Never produce replacement prose, a candidate ' +
      'rewrite, or a "suggested revision".',
    guardrailTemplate:
      'Discard any internal "correct version". Reject output that contains ' +
      'replacement prose or asks the writer to accept a rewrite.',
  },
  updatedAt: '2024-01-02T00:00:00.000Z',
};

/** Saving the domain prompt returns the updated config with a fresh `updatedAt`. */
const savedLegalMemoPromptConfig = {
  ...legalMemoPromptConfig,
  updatedAt: '2024-01-03T00:00:00.000Z',
};

/**
 * `wt-legal-memo` all-users aggregate analytics (Requirement 40.1). Every field
 * is an all-users total — there are deliberately NO per-user rows, names, or
 * per-user scores. Aggregate totals across all users ARE permitted in this
 * Field-Expert cohort view (the writer-facing no-numeric-scoring rule does not
 * apply here).
 */
const legalMemoAggregateAnalytics = {
  writingTypeId: 'wt-legal-memo',
  totalDocuments: 42,
  totalDrafts: 118,
  totalFeedbackItems: 365,
  categoryTotals: [
    { errorCategoryId: 'cat-clarity', label: 'Unclear Writing', total: 120 },
    { errorCategoryId: 'cat-summary', label: 'Inaccurate Summary', total: 64 },
    {
      errorCategoryId: 'cat-terminology',
      label: 'Incorrect Legal Terminology',
      total: 181,
    },
  ],
};

/** `wt-contract-clause` — a second assigned type with an empty starting config. */
const contractClausePromptConfig = {
  writingTypeId: 'wt-contract-clause',
  domainPrompt: {
    instructionText: '',
    tone: '',
    density: 'standard',
    priority: '',
  },
  systemScaffolding: legalMemoPromptConfig.systemScaffolding,
  updatedAt: '2024-01-02T00:00:00.000Z',
};

const contractClauseAggregateAnalytics = {
  writingTypeId: 'wt-contract-clause',
  totalDocuments: 0,
  totalDrafts: 0,
  totalFeedbackItems: 0,
  categoryTotals: [],
};

const fieldExpertMockRoutes: MockRoutes = {
  'GET /field-expert/writing-types': fieldExpertWritingTypes,

  // wt-legal-memo — fully populated.
  'GET /writing-types/wt-legal-memo/taxonomy': legalMemoTaxonomy,
  'POST /writing-types/wt-legal-memo/taxonomy': addedLegalMemoCategory,
  'PATCH /writing-types/wt-legal-memo/taxonomy/cat-clarity':
    renamedLegalMemoCategory,
  'DELETE /writing-types/wt-legal-memo/taxonomy/cat-terminology':
    legalMemoTaxonomyAfterRemoval,
  'GET /writing-types/wt-legal-memo/prompt-config': legalMemoPromptConfig,
  'PUT /writing-types/wt-legal-memo/prompt-config/domain-prompt':
    savedLegalMemoPromptConfig,
  'GET /writing-types/wt-legal-memo/aggregate-analytics':
    legalMemoAggregateAnalytics,

  // wt-contract-clause — second assigned type, empty starting config.
  'GET /writing-types/wt-contract-clause/taxonomy': [],
  'GET /writing-types/wt-contract-clause/prompt-config':
    contractClausePromptConfig,
  'GET /writing-types/wt-contract-clause/aggregate-analytics':
    contractClauseAggregateAnalytics,
};

/* -------------------------------------------------------------------------- */
/* Org Owner console fixtures (task 19.3 — additive; self-contained).          */
/*                                                                            */
/* These back the Org Owner business console: owned Organizations, Writing     */
/* Types, Content Types, Topics, Metadata Fields, Members, and the owned-org   */
/* aggregate analytics (Requirements 34.1–34.5). Every fixture is shaped by    */
/* the schemas in `features/org-owner/orgOwnerTypes.ts` and validates at the   */
/* boundary like every other mock. `org-allard-law` is the fully-populated     */
/* sample. Do NOT fold these into the fixtures above — kept separate so this    */
/* block merges trivially alongside other B3 console tasks.                    */
/* -------------------------------------------------------------------------- */

const orgOwnerMockRoutes: MockRoutes = {
  'GET /org-owner/organizations': [
    { id: 'org-allard-law', name: 'Allard Law', accessState: 'OPEN' },
  ],
  'GET /org-owner/organizations/org-allard-law/writing-types': [
    {
      id: 'wt-legal-memo',
      organizationId: 'org-allard-law',
      name: 'Legal Memo',
      accessState: 'OPEN',
      sizeLimitWords: null,
    },
    {
      id: 'wt-contract-clause',
      organizationId: 'org-allard-law',
      name: 'Contract Clause',
      accessState: 'LOCKED',
      sizeLimitWords: null,
    },
  ],
  'GET /org-owner/organizations/org-allard-law/content-types': [
    {
      id: 'ct-case-brief',
      organizationId: 'org-allard-law',
      writingTypeId: 'wt-legal-memo',
      name: 'Case Brief',
    },
  ],
  'GET /org-owner/organizations/org-allard-law/topics': [
    { id: 'topic-constitutional', organizationId: 'org-allard-law', name: 'Constitutional Law' },
    { id: 'topic-criminal', organizationId: 'org-allard-law', name: 'Criminal Law' },
  ],
  'GET /org-owner/organizations/org-allard-law/metadata-fields': [
    { key: 'writing-topic', label: 'Writing Topic', required: true },
  ],
  'GET /org-owner/organizations/org-allard-law/members': [
    {
      userId: 'user-fe-1',
      firstName: 'Alice',
      lastName: 'Expert',
      email: 'alice@law.ubc.ca',
      role: 'Field Expert',
      assignedWritingTypeIds: ['wt-legal-memo'],
    },
    {
      userId: 'user-writer-1',
      firstName: 'Bob',
      lastName: 'Writer',
      email: 'bob@law.ubc.ca',
      role: 'User',
      assignedWritingTypeIds: [],
    },
  ],
  'GET /org-owner/organizations/org-allard-law/analytics': {
    organizationId: 'org-allard-law',
    totalDocuments: 85,
    totalDrafts: 210,
    totalFeedbackItems: 512,
    activeWriterCount: 14,
    byWritingType: [
      {
        writingTypeId: 'wt-legal-memo',
        writingTypeName: 'Legal Memo',
        documentCount: 70,
        draftCount: 180,
        feedbackItemCount: 420,
      },
      {
        writingTypeId: 'wt-contract-clause',
        writingTypeName: 'Contract Clause',
        documentCount: 15,
        draftCount: 30,
        feedbackItemCount: 92,
      },
    ],
  },
};

/* -------------------------------------------------------------------------- */
/* Admin console fixtures (task 19.4 — additive; self-contained).              */
/*                                                                            */
/* These back the Admin technical console: model config, system prompt,        */
/* app settings, organizations CRUD + access state + Org Owner assignment,     */
/* system-wide user/role view, usage limits, and platform aggregate analytics  */
/* (Requirements 33.1–33.5, 41.1, 41.2). Every fixture is shaped by the        */
/* schemas in `features/admin/adminSchemas.ts`. Do NOT fold these into the     */
/* fixtures above — kept separate so this block merges trivially.              */
/* -------------------------------------------------------------------------- */

const adminMockRoutes: MockRoutes = {
  'GET /admin/model-config': {
    modelId: 'anthropic.claude-3-5-sonnet-20241022-v2:0',
    temperature: 0.7,
    maxOutputTokens: 4096,
    updatedAt: '2024-01-01T00:00:00.000Z',
  },
  'PUT /admin/model-config': {
    modelId: 'anthropic.claude-3-5-sonnet-20241022-v2:0',
    temperature: 0.7,
    maxOutputTokens: 4096,
    updatedAt: '2024-01-02T00:00:00.000Z',
  },
  'GET /admin/system-prompt': {
    systemScaffold:
      `You are ${appConfig.appName}, a Socratic writing coach. Emit only {category, question, anchor?, citation?}. Never produce replacement prose.`,
    guardrailInstructions:
      'Discard any internal "correct version". Reject output that contains replacement prose or asks the writer to accept a rewrite.',
    updatedAt: '2024-01-01T00:00:00.000Z',
  },
  'PUT /admin/system-prompt': {
    systemScaffold:
      `You are ${appConfig.appName}, a Socratic writing coach. Emit only {category, question, anchor?, citation?}. Never produce replacement prose.`,
    guardrailInstructions:
      'Discard any internal "correct version". Reject output that contains replacement prose or asks the writer to accept a rewrite.',
    updatedAt: '2024-01-02T00:00:00.000Z',
  },
  'GET /admin/app-settings': {
    appName: appConfig.appName,
    supportEmail: 'support@wren.ubc.ca',
    defaultSizeLimitWords: 5000,
    updatedAt: '2024-01-01T00:00:00.000Z',
  },
  'PUT /admin/app-settings': {
    appName: appConfig.appName,
    supportEmail: 'support@wren.ubc.ca',
    defaultSizeLimitWords: 5000,
    updatedAt: '2024-01-02T00:00:00.000Z',
  },
  'GET /admin/organizations': [
    { id: 'org-allard-law', name: 'Allard Law', accessState: 'OPEN', ownerUserId: 'user-fe-1' },
    { id: 'org-philosophy', name: 'Philosophy Dept', accessState: 'LOCKED', ownerUserId: null },
  ],
  'GET /admin/users': [
    { id: 'user-admin-1', firstName: 'Sys', lastName: 'Admin', email: 'admin@wren.ubc.ca', role: 'Admin' },
    { id: 'user-fe-1', firstName: 'Alice', lastName: 'Expert', email: 'alice@law.ubc.ca', role: 'Field Expert' },
    { id: 'user-writer-1', firstName: 'Bob', lastName: 'Writer', email: 'bob@law.ubc.ca', role: 'User' },
  ],
  'GET /admin/usage-limits': [
    { id: 'limit-platform', scope: 'platform', scopeRef: null, scopeLabel: 'Platform total', limitActions: 50000, currentUsage: 12340 },
    { id: 'limit-allard', scope: 'organization', scopeRef: 'org-allard-law', scopeLabel: 'Allard Law', limitActions: 20000, currentUsage: 8900 },
  ],
  'GET /admin/analytics': {
    scope: 'platform',
    writingTypeId: null,
    metrics: [
      { label: 'Total documents', value: 320, unit: 'documents' },
      { label: 'Total drafts', value: 890, unit: 'drafts' },
      { label: 'Total feedback items', value: 2450, unit: 'items' },
      { label: 'Active users', value: 47 },
    ],
  },
};

const contentTypeMockRoutes: MockRoutes = {
  'GET /writing-types/wt-criminal-law/content-types': sampleContentTypes.filter(ct => ct.writingTypeId === 'wt-criminal-law'),
  'GET /writing-types/wt-tort-law/content-types': sampleContentTypes.filter(ct => ct.writingTypeId === 'wt-tort-law'),
  'GET /writing-types/wt-property-law/content-types': sampleContentTypes.filter(ct => ct.writingTypeId === 'wt-property-law'),
  'GET /organizations/org-law/content-types': (() => {
    const seen = new Set<string>();
    return sampleContentTypes.filter(ct => {
      if (ct.organizationId !== 'org-law' || seen.has(ct.name)) return false;
      seen.add(ct.name);
      return true;
    });
  })(),
};

const systemAdminMockRoutes: MockRoutes = {
  'GET /api/system-admin/analytics': {
    totalDepartments: 3,
    totalUsers: 156,
    totalDocuments: 487,
    usageOverTime: [
      { date: '2026-07-01', activeUsers: 45 },
      { date: '2026-07-02', activeUsers: 52 },
      { date: '2026-07-03', activeUsers: 48 },
      { date: '2026-07-04', activeUsers: 61 },
      { date: '2026-07-05', activeUsers: 55 },
      { date: '2026-07-06', activeUsers: 68 },
      { date: '2026-07-07', activeUsers: 72 },
    ],
    documentsByDepartment: [
      { name: 'Factum', count: 120 },
      { name: 'Memo', count: 85 },
      { name: 'Client Letter', count: 67 },
    ],
    usersByDepartment: [
      { name: 'Law', value: 78 },
      { name: 'Arts', value: 45 },
      { name: 'Science', value: 33 },
    ],
    modelUsage: [
      { name: 'claude-opus', requests: 2345 },
      { name: 'claude-sonnet', requests: 1820 },
      { name: 'claude-haiku', requests: 892 },
    ],
  },
  'GET /api/system-admin/model-config': {
    modelIdentifier: 'claude-opus',
    temperature: 0.7,
    maxTokens: 2048,
  },
  'PUT /api/system-admin/model-config': {
    modelIdentifier: 'claude-opus',
    temperature: 0.7,
    maxTokens: 2048,
  },
  'GET /api/system-admin/available-models': [
    { id: 'claude-opus', name: 'Claude 3 Opus' },
    { id: 'claude-sonnet', name: 'Claude 3 Sonnet' },
    { id: 'claude-haiku', name: 'Claude 3 Haiku' },
  ],
  'GET /api/system-admin/usage-limits': {
    messageLimit: 100,
    debriefGenerationLimit: 15,
    documentUploadLimit: 30,
    draftsPerDocumentLimit: 15,
  },
  'PUT /api/system-admin/usage-limits': {
    messageLimit: 100,
    debriefGenerationLimit: 15,
    documentUploadLimit: 30,
    draftsPerDocumentLimit: 15,
  },
  'GET /api/system-admin/departments': [
    { id: 'dept-law', name: 'Law', accessState: 'LOCKED', userCount: 78 },
    { id: 'dept-arts', name: 'Arts', accessState: 'OPEN', userCount: 45 },
    { id: 'dept-science', name: 'Science', accessState: 'OPEN', userCount: 33 },
  ],
  'GET /api/system-admin/users': [
    { id: 'user-1', firstName: 'Jovan', lastName: 'S', email: 'JovanS@example.com', role: 'Department Admin' },
    { id: 'user-2', firstName: 'John', lastName: 'Doe', email: 'JohnDoe@example.com', role: 'Student' },
    { id: 'user-3', firstName: 'Stu', lastName: 'Dent', email: 'StuDent@example.com', role: 'Student' },
  ],
};

/** Mock departments shaped as the real backend returns them (for /v1/departments). */
const sampleDepartments = [
  {
    id: 'org-law-uuid-0001-000000000001',
    name: 'Law',
    accessState: 'OPEN',
    visibilityState: 'VISIBLE',
    viewerCanDiscover: true,
    archivedAt: null,
  },
];

/** Mock document types shaped as the real backend returns them (for /v1/document-types). */
const sampleDocumentTypes = [
  { id: 'dt-uuid-criminal-000000000001', departmentId: 'org-law-uuid-0001-000000000001', name: 'Criminal Law', accessState: 'OPEN', sizeLimitWords: null },
  { id: 'dt-uuid-tort-0000-000000000001', departmentId: 'org-law-uuid-0001-000000000001', name: 'Tort Law', accessState: 'OPEN', sizeLimitWords: null },
  { id: 'dt-uuid-property-000000000001', departmentId: 'org-law-uuid-0001-000000000001', name: 'Property Law', accessState: 'LOCKED', sizeLimitWords: null },
];

/** Content types keyed by documentTypeId for /v1/document-types/{id}/content-types. */
const sampleContentTypesByDocumentType: Record<
  string,
  Array<{ id: string; documentTypeId: string; label: string }>
> = {
  'dt-uuid-criminal-000000000001': [
    { id: 'ct-uuid-memo-000000000001', documentTypeId: 'dt-uuid-criminal-000000000001', label: 'Legal Memorandum' },
    { id: 'ct-uuid-opinion-00000000001', documentTypeId: 'dt-uuid-criminal-000000000001', label: 'Opinion Letter' },
    { id: 'ct-uuid-factum-000000000001', documentTypeId: 'dt-uuid-criminal-000000000001', label: 'Factum' },
  ],
  'dt-uuid-tort-0000-000000000001': [
    { id: 'ct-uuid-tort-brief-000000001', documentTypeId: 'dt-uuid-tort-0000-000000000001', label: 'Tort Claim Proposal' },
  ],
};

/** v1 routes that match the real backend paths used by dashboardApi.ts */
const v1MockRoutes: MockRoutes = {
  'GET /v1/documents': { items: sampleDocuments, total: sampleDocuments.length },
  'GET /v1/documents/doc-1': sampleDocuments[0],
  'GET /v1/documents/doc-2': sampleDocuments[1],
  'GET /v1/documents/doc-3': sampleDocuments[2],
  'POST /v1/documents': {
    id: 'doc-new-mock',
    ownerUserId: 'user-1',
    documentTypeId: 'dt-uuid-criminal-000000000001',
    contentTypeId: 'ct-uuid-memo-000000000001',
    name: 'New Document',
    metadata: {},
    status: 'Still Drafting',
    createdAt: new Date().toISOString(),
  },
  'POST /v1/documents/doc-new-mock/drafts': {
    id: 'draft-new-mock',
    documentId: 'doc-new-mock',
    versionNumber: 1,
    s3Key: 'inline',
    segments: [],
    wordCount: 0,
    createdAt: new Date().toISOString(),
  },
  'GET /v1/admin/config/usage-limits': {
    messageLimit: 100,
    debriefGenerationLimit: 15,
    documentUploadLimit: 30,
    draftsPerDocumentLimit: 15,
  },
  'PUT /v1/admin/config/usage-limits': {
    messageLimit: 100,
    debriefGenerationLimit: 15,
    documentUploadLimit: 30,
    draftsPerDocumentLimit: 15,
  },
  'GET /v1/departments': sampleDepartments,
  'GET /v1/document-types': sampleDocumentTypes,
  'GET /v1/document-types?departmentId=org-law-uuid-0001-000000000001': sampleDocumentTypes,
  'POST /v1/departments': {
    id: 'org-new-mock-uuid-0000000001',
    name: 'New Department',
    accessState: 'OPEN',
    visibilityState: 'VISIBLE',
    viewerCanDiscover: true,
    archivedAt: null,
  },
  'POST /v1/document-types': { id: 'dt-new-mock-uuid-0000000001', departmentId: 'org-law-uuid-0001-000000000001', name: 'New Document Type', accessState: 'OPEN', sizeLimitWords: null },
  'GET /v1/access-grants': sampleAccessGrants,
  'POST /v1/access-requests': { requested: true },
  // Content types by document type (matches fetchContentTypes path)
  'GET /v1/document-types/dt-uuid-criminal-000000000001/content-types':
    sampleContentTypesByDocumentType['dt-uuid-criminal-000000000001'],
  'GET /v1/document-types/dt-uuid-tort-0000-000000000001/content-types':
    sampleContentTypesByDocumentType['dt-uuid-tort-0000-000000000001'],
  // Latest drafts
  'GET /v1/documents/doc-1/drafts': {
    id: 'draft-1',
    documentId: 'doc-1',
    versionNumber: 1,
    s3Key: 'inline',
    segments: [
      { index: 0, text: 'Tort Claim Proposal' },
      { index: 1, text: 'This is sample draft content loaded from the mock API.' },
    ],
    wordCount: 12,
    createdAt: new Date().toISOString(),
  },
  'GET /v1/documents/doc-2/drafts': {
    id: 'draft-2',
    documentId: 'doc-2',
    versionNumber: 1,
    s3Key: 'inline',
    segments: [{ index: 0, text: 'Second document draft.' }],
    wordCount: 3,
    createdAt: new Date().toISOString(),
  },
  // Feedback generation (matches feedback Lambda routes)
  'POST /v1/documents/doc-1/feedback': { jobId: 'job-mock-1', status: 'queued' },
  'GET /v1/documents/doc-1/feedback': { items: [], anchors: [], progressSummary: [], draftId: 'draft-1' },
  'GET /v1/documents/doc-1/feedback/history': {
    versions: [
      {
        draftId: 'draft-1',
        draftVersion: 2,
        generatedAt: new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString(),
        itemCount: 3,
      },
      {
        draftId: 'draft-1-prev',
        draftVersion: 1,
        generatedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
        itemCount: 2,
      },
    ],
  },
  'GET /v1/documents/doc-1/feedback/status': { status: 'completed', itemCount: 3, latestDraftId: 'draft-1' },
  'POST /v1/documents/doc-2/feedback': { jobId: 'job-mock-2', status: 'queued' },
  'GET /v1/documents/doc-2/feedback': { items: [], anchors: [], progressSummary: [], draftId: 'draft-2' },
  'GET /v1/documents/doc-2/feedback/history': { versions: [] },
  'GET /v1/documents/doc-2/feedback/status': { status: 'queued', itemCount: 0, latestDraftId: 'draft-2' },
  // Model config (matches features/system-admin/systemAdminApi.ts)
  'GET /v1/admin/config/model': {
    modelId: 'us.anthropic.claude-sonnet-4-6',
    writable: false,
    note: 'Model ID is set by BEDROCK_MODEL_ID at deploy time; runtime updates are not supported.',
  },
  // Analytics
  'GET /v1/analytics': { totals: [] },
  'GET /v1/analytics/feedback-helpfulness': {
    helpful: 28,
    notHelpful: 7,
    total: 35,
    comments: [
      { helpful: true, comment: 'Really helped me see where my argument structure was weak.', createdAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString() },
      { helpful: false, comment: 'The tone feedback felt too generic for a legal memo.', createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString() },
      { helpful: true, comment: 'Clarity suggestions were spot on.', createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString() },
      { helpful: true, comment: 'Good breakdown by category — easy to prioritize.', createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString() },
      { helpful: false, comment: 'Some suggestions contradicted the assignment requirements.', createdAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString() },
    ],
  },
  // Users
  'GET /v1/users': { users: [], total: 0, page: 1, pageSize: 20 },
  // Usage — matches usageReportSchema
  'GET /v1/usage': {
    scope: { kind: 'platform' },
    limitValue: 100000,
    consumed: 0,
    remaining: 100000,
    periodStart: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString(),
  },
  'GET /v1/usage?scope=platform': {
    scope: { kind: 'platform' },
    limitValue: 100000,
    consumed: 0,
    remaining: 100000,
    periodStart: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString(),
  },
};

export const defaultMockRoutes: MockRoutes = {
  'GET /writing-types': sampleWritingTypes,
  'GET /documents': sampleDocuments,
  'GET /documents/doc-1/debrief': sampleDebrief,
  'POST /documents/doc-1/debrief/regenerate': regeneratedSampleDebrief,
  'GET /documents/doc-2/debrief': emptySampleDebrief,
  'POST /v1/feedback-helpfulness': { recorded: true },
  'GET /documents/doc-1/feedback-items': sampleInlineFeedbackItems,
  'GET /documents/doc-1/anchors': sampleAnchors,
  ...contentTypeMockRoutes,
  ...dashboardMockRoutes,
  ...progressMockRoutes,
  ...fieldExpertMockRoutes,
  ...orgOwnerMockRoutes,
  ...adminMockRoutes,
  ...systemAdminMockRoutes,
  ...v1MockRoutes,
};

export class MockApiClient implements HttpClient {
  private readonly simulateLatency: boolean;
  private routes: MockRoutes;

  constructor(
    routes: MockRoutes = defaultMockRoutes,
    options?: { simulateLatency?: boolean },
  ) {
    this.routes = { ...routes };
    this.simulateLatency = options?.simulateLatency ?? false;
  }

  async request<T>(path: string, options: RequestOptions<T>): Promise<T> {
    const method = options.method ?? 'GET';
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const key = `${method} ${normalizedPath}`;

    // Dynamic: Ask WREN chat (draft-anchored session)
    const askWrenMatch = normalizedPath.match(
      /^\/v1\/documents\/([^/?]+)\/ask-wren(?:\?(.*))?$/,
    );
    if (askWrenMatch) {
      const documentId = askWrenMatch[1];
      const query = new URLSearchParams(askWrenMatch[2] ?? '');
      const body = options.body as { draftId?: string; text?: string } | undefined;
      const draftId =
        method === 'GET' ? query.get('draftId') ?? '' : (body?.draftId ?? '');
      const sessionKey = `ask-wren:${documentId}:${draftId}`;
      if (!this.routes[sessionKey]) {
        this.routes[sessionKey] = [] as unknown;
      }
      const messages = this.routes[sessionKey] as Array<{
        id: string;
        role: 'user' | 'wren';
        text: string;
        createdAt: string;
      }>;

      if (method === 'GET') {
        const fixture = {
          sessionId: `${documentId}#${draftId}`,
          documentId,
          draftId,
          messages,
        };
        if (!options.schema) return fixture as T;
        const parsed = options.schema.safeParse(fixture);
        if (!parsed.success) {
          throw new ApiError(
            `Mock fixture for Ask ${appConfig.appName} GET failed validation`,
            'validation',
            200,
            parsed.error.issues,
          );
        }
        return parsed.data;
      }

      if (method === 'POST') {
        const text = body?.text?.trim() ?? '';
        const now = new Date().toISOString();
        messages.push({
          id: `user-mock-${Date.now()}`,
          role: 'user',
          text,
          createdAt: now,
        });
        const reply = {
          id: `wren-mock-${Date.now()}`,
          role: 'wren' as const,
          text: text
            ? 'What part of this draft feels least clear to you right now?'
            : 'What part of your draft would you like to talk through?',
          createdAt: new Date().toISOString(),
        };
        messages.push(reply);
        const fixture = { sessionId: `${documentId}#${draftId}`, message: reply };
        if (!options.schema) return fixture as T;
        const parsed = options.schema.safeParse(fixture);
        if (!parsed.success) {
          throw new ApiError(
            `Mock fixture for Ask ${appConfig.appName} POST failed validation`,
            'validation',
            200,
            parsed.error.issues,
          );
        }
        return parsed.data;
      }
    }

    // Dynamic: POST /v1/departments
    if (key === 'POST /v1/departments') {
      const body = options.body as Record<string, unknown> | undefined;
      const newDept = {
        id: `dept-mock-${Date.now()}`,
        name: body?.name ?? 'New Department',
        accessState: 'OPEN' as const,
        visibilityState: 'VISIBLE' as const,
        viewerCanDiscover: true,
        archivedAt: null,
      };
      const deptList = this.routes['GET /v1/departments'] as unknown[];
      deptList.push(newDept);
      if (!options.schema) return newDept as T;
      const r = options.schema.safeParse(newDept);
      if (!r.success) throw new ApiError(`Mock fixture for ${key} failed validation`, 'validation', 200, r.error.issues);
      return r.data;
    }

    // Dynamic: PUT /v1/departments/{id}/access-state
    {
      const accessMatch = normalizedPath.match(/^\/v1\/departments\/([^/]+)\/access-state$/);
      if (method === 'PUT' && accessMatch) {
        const departmentId = accessMatch[1];
        const body = options.body as { accessState?: 'OPEN' | 'LOCKED' } | undefined;
        const accessState = body?.accessState === 'LOCKED' ? 'LOCKED' : 'OPEN';
        const deptList = this.routes['GET /v1/departments'] as Array<{
          id: string;
          name: string;
          accessState?: string;
        }>;
        const dept = deptList.find((d) => d.id === departmentId);
        if (dept) dept.accessState = accessState;
        const updated = {
          id: departmentId,
          name: dept?.name ?? 'Department',
          accessState,
        };
        // Keep document types in this department aligned with the department lock.
        const typeList = this.routes['GET /v1/document-types'] as Array<{
          departmentId: string;
          accessState: string;
        }>;
        for (const dt of typeList) {
          if (dt.departmentId === departmentId) dt.accessState = accessState;
        }
        if (!options.schema) return updated as T;
        const r = options.schema.safeParse(updated);
        if (!r.success) throw new ApiError(`Mock fixture for ${key} failed validation`, 'validation', 200, r.error.issues);
        return r.data;
      }
    }

    // Dynamic: Department visibility state and explicit permissions.
    {
      const visibilityMatch = normalizedPath.match(
        /^\/v1\/departments\/([^/]+)\/visibility-state$/,
      );
      if (method === 'PUT' && visibilityMatch) {
        const departmentId = visibilityMatch[1]!;
        const body = options.body as {
          visibilityState?: 'VISIBLE' | 'PERMITTED_ONLY';
        } | undefined;
        const visibilityState =
          body?.visibilityState === 'PERMITTED_ONLY' ? 'PERMITTED_ONLY' : 'VISIBLE';
        const deptList = this.routes['GET /v1/departments'] as Array<{
          id: string;
          name: string;
          accessState?: 'OPEN' | 'LOCKED';
          visibilityState?: 'VISIBLE' | 'PERMITTED_ONLY';
          viewerCanDiscover?: boolean;
          archivedAt?: string | null;
        }>;
        const dept = deptList.find((item) => item.id === departmentId);
        if (dept) {
          dept.visibilityState = visibilityState;
          dept.viewerCanDiscover = true;
        }
        const updated = {
          id: departmentId,
          name: dept?.name ?? 'Department',
          accessState: dept?.accessState ?? 'OPEN',
          visibilityState,
          viewerCanDiscover: true,
          archivedAt: dept?.archivedAt ?? null,
        };
        if (!options.schema) return updated as T;
        const parsed = options.schema.safeParse(updated);
        if (!parsed.success) {
          throw new ApiError(
            `Mock fixture for ${key} failed validation`,
            'validation',
            200,
            parsed.error.issues,
          );
        }
        return parsed.data;
      }

      const grantsMatch = normalizedPath.match(
        /^\/v1\/departments\/([^/]+)\/visibility-grants(?:\?.*)?$/,
      );
      if (grantsMatch) {
        const departmentId = grantsMatch[1]!;
        const stateKey = `visibility-grants:${departmentId}`;
        const grants = (this.routes[stateKey] ??= []) as Array<{
          grant: {
            id: string;
            departmentId: string;
            userId: string;
            grantedBy: string | null;
            grantedAt: string;
            revokedAt?: string;
          };
          user: {
            id: string;
            email: string;
            firstName: string;
            lastName: string;
            roles: Array<'Student' | 'DepartmentAdmin' | 'TechnicalAdmin'>;
            administeredDepartmentIds: string[];
          };
        }>;
        if (method === 'GET') {
          const fixture = { items: grants, total: grants.length, limit: 20, offset: 0 };
          if (!options.schema) return fixture as T;
          const parsed = options.schema.safeParse(fixture);
          if (!parsed.success) {
            throw new ApiError(`Mock fixture for ${key} failed validation`, 'validation', 200, parsed.error.issues);
          }
          return parsed.data;
        }
        if (method === 'POST') {
          const body = options.body as { userId?: string } | undefined;
          const userId = body?.userId ?? 'user-mock';
          const existing = grants.find((item) => item.grant.userId === userId);
          const grant = existing?.grant ?? {
            id: `visibility-grant-${Date.now()}`,
            departmentId,
            userId,
            grantedBy: 'user-tech-admin',
            grantedAt: new Date().toISOString(),
          };
          if (!existing) {
            grants.push({
              grant,
              user: {
                id: userId,
                email: `${userId}@example.com`,
                firstName: 'Mock',
                lastName: 'User',
                roles: ['Student'],
                administeredDepartmentIds: [],
              },
            });
          }
          if (!options.schema) return grant as T;
          const parsed = options.schema.safeParse(grant);
          if (!parsed.success) throw new ApiError(`Mock fixture for ${key} failed validation`, 'validation', 200, parsed.error.issues);
          return parsed.data;
        }
      }

      const revokeMatch = normalizedPath.match(
        /^\/v1\/departments\/([^/]+)\/visibility-grants\/([^/?]+)$/,
      );
      if (method === 'DELETE' && revokeMatch) {
        const departmentId = revokeMatch[1]!;
        const grantId = revokeMatch[2]!;
        const stateKey = `visibility-grants:${departmentId}`;
        const grants = (this.routes[stateKey] ?? []) as Array<{
          grant: {
            id: string;
            departmentId: string;
            userId: string;
            grantedBy: string | null;
            grantedAt: string;
            revokedAt?: string;
          };
        }>;
        const index = grants.findIndex((item) => item.grant.id === grantId);
        const grant = index >= 0
          ? { ...grants[index]!.grant, revokedAt: new Date().toISOString() }
          : {
              id: grantId,
              departmentId,
              userId: 'user-mock',
              grantedBy: 'user-tech-admin',
              grantedAt: new Date().toISOString(),
              revokedAt: new Date().toISOString(),
            };
        if (index >= 0) grants.splice(index, 1);
        if (!options.schema) return grant as T;
        const parsed = options.schema.safeParse(grant);
        if (!parsed.success) throw new ApiError(`Mock fixture for ${key} failed validation`, 'validation', 200, parsed.error.issues);
        return parsed.data;
      }
    }

    // Dynamic: POST /v1/document-types
    if (key === 'POST /v1/document-types') {
      const body = options.body as Record<string, unknown> | undefined;
      const deptId = body?.departmentId as string ?? 'org-law-uuid-0001-000000000001';
      const newType = { id: `dt-mock-${Date.now()}`, departmentId: deptId, name: body?.name ?? 'New Document Type', accessState: 'OPEN', sizeLimitWords: null };
      const typeList = this.routes['GET /v1/document-types'] as unknown[];
      typeList.push(newType);
      // Also append to the per-department query
      const deptKey = `GET /v1/document-types?departmentId=${deptId}`;
      if (!this.routes[deptKey]) this.routes[deptKey] = [];
      (this.routes[deptKey] as unknown[]).push(newType);
      if (!options.schema) return newType as T;
      const r = options.schema.safeParse(newType);
      if (!r.success) throw new ApiError(`Mock fixture for ${key} failed validation`, 'validation', 200, r.error.issues);
      return r.data;
    }

    // Dynamic: PUT /v1/admin/config/model — runtime updates are not implemented
    if (key === 'PUT /v1/admin/config/model') {
      throw new ApiError(
        'Model configuration cannot be changed at runtime. Update BEDROCK_MODEL_ID and redeploy.',
        'http',
        501,
      );
    }

    // Dynamic: POST /v1/uploads/presign — mock S3 upload URL
    if (key === 'POST /v1/uploads/presign') {
      const body = options.body as { filename?: string } | undefined;
      const filename = body?.filename ?? 'upload.docx';
      const key = `documents/user-1/uploads/mock-${Date.now()}-${filename}`;
      const fixture = {
        uploadUrl: `https://mock-s3.local/upload/${encodeURIComponent(filename)}`,
        fields: { key },
        key,
      };
      if (!options.schema) return fixture as T;
      const result = options.schema.safeParse(fixture);
      if (!result.success) {
        throw new ApiError(
          `Mock fixture for ${key} failed validation`,
          'validation',
          200,
          result.error.issues,
        );
      }
      return result.data;
    }

    // Dynamic: POST /v1/documents — create a new doc with a unique mock ID
    if (key === 'POST /v1/documents') {
      const body = options.body as Record<string, unknown> | undefined;
      const source = body?.source as { kind?: string; text?: string; key?: string } | undefined;
      if (!source?.kind) {
        throw new ApiError(
          'source is required (kind: file with key, or paste with text)',
          'http',
          400,
        );
      }
      const newDocId = `doc-mock-${Date.now()}`;
      const newDoc = {
        id: newDocId,
        ownerUserId: 'user-1',
        documentTypeId: body?.documentTypeId ?? 'dt-uuid-criminal-000000000001',
        contentTypeId: body?.contentTypeId ?? 'ct-uuid-memo-000000000001',
        name: body?.name ?? 'New Document',
        metadata: body?.metadata ?? {},
        status: 'Still Drafting',
        createdAt: new Date().toISOString(),
      };
      const pasteText =
        source.kind === 'paste' && typeof source.text === 'string' ? source.text : '';
      const segments = pasteText
        ? pasteText
            .split(/\n\s*\n/)
            .map((t) => t.trim())
            .filter(Boolean)
            .map((text, index) => ({ index, text }))
        : [
            {
              index: 0,
              text: 'Mock ingested paragraph from uploaded file.',
            },
          ];
      const draftFixture = {
        id: `draft-${newDocId}-1`,
        documentId: newDocId,
        versionNumber: 1,
        s3Key: source.kind === 'file' && source.key ? source.key : 'inline',
        segments,
        wordCount: segments.reduce(
          (n, s) => n + s.text.split(/\s+/).filter(Boolean).length,
          0,
        ),
        createdAt: new Date().toISOString(),
      };
      this.routes[`POST /v1/documents/${newDocId}/drafts`] = draftFixture;
      this.routes[`GET /v1/documents/${newDocId}/drafts`] = draftFixture;
      // Also register feedback/anchors/debrief routes for the new doc
      this.routes[`GET /v1/documents/${newDocId}/feedback`] = {
        items: [],
        anchors: [],
        progressSummary: [],
      };
      this.routes[`POST /v1/documents/${newDocId}/feedback`] = {
        jobId: `job-${newDocId}`,
        status: 'queued',
      };
      this.routes[`GET /v1/documents/${newDocId}/feedback/status`] = {
        status: 'completed',
        itemCount: 0,
        latestDraftId: `draft-${newDocId}-1`,
      };
      this.routes[`GET /v1/documents/${newDocId}/feedback/history`] = {
        versions: [],
      };
      this.routes[`GET /documents/${newDocId}/debrief`] = {
        documentId: newDocId,
        draftId: `draft-${newDocId}-1`,
        generatedAt: new Date().toISOString(),
        items: [],
      };
      // Add to the documents list
      const docList = this.routes['GET /v1/documents'] as { items: unknown[]; total: number };
      docList.items.push(newDoc);
      docList.total = docList.items.length;
      const fixture = newDoc;
      if (!options.schema) return fixture as T;
      const result = options.schema.safeParse(fixture);
      if (!result.success) throw new ApiError(`Mock fixture for ${key} failed validation`, 'validation', 200, result.error.issues);
      return result.data;
    }

    // Dynamic: PATCH /v1/documents/{id}/drafts/current — content-only autosave
    const draftPatchMatch = /^PATCH \/v1\/documents\/([^/]+)\/drafts\/current$/.exec(key);
    if (draftPatchMatch) {
      const documentId = draftPatchMatch[1];
      const body = options.body as { content?: unknown } | undefined;
      const prev = (this.routes[`GET /v1/documents/${documentId}/drafts`] ?? {
        id: `draft-${documentId}-v1`,
        documentId,
        versionNumber: 1,
        s3Key: 'inline',
        segments: [{ index: 0, text: '' }],
        wordCount: 0,
        createdAt: new Date().toISOString(),
      }) as {
        id: string;
        documentId: string;
        versionNumber: number;
        s3Key: string;
        segments: Array<{ index: number; text: string }>;
        wordCount: number;
        createdAt: string;
        content?: unknown;
      };
      const draftFixture = {
        ...prev,
        content: body?.content,
        wordCount:
          typeof body?.content === 'object' && body.content
            ? Math.max(prev.wordCount, 1)
            : prev.wordCount,
      };
      this.routes[`GET /v1/documents/${documentId}/drafts`] = draftFixture;
      if (!options.schema) return draftFixture as T;
      const result = options.schema.safeParse(draftFixture);
      if (!result.success) {
        throw new ApiError(
          `Mock fixture for ${key} failed validation`,
          'validation',
          200,
          result.error.issues,
        );
      }
      return result.data;
    }

    // Dynamic: POST /v1/documents/{id}/drafts — segments or source ingest
    const draftPostMatch = /^POST \/v1\/documents\/([^/]+)\/drafts$/.exec(key);
    if (draftPostMatch) {
      const documentId = draftPostMatch[1];
      const body = options.body as {
        segments?: Array<{ index: number; text: string }>;
        source?: { kind?: string; text?: string; key?: string };
      } | undefined;
      const source = body?.source;
      let segments = body?.segments ?? [];
      let s3Key = 'inline';
      if (source?.kind === 'paste' && typeof source.text === 'string') {
        segments = source.text
          .split(/\n\s*\n/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((text, index) => ({ index, text }));
      } else if (source?.kind === 'file') {
        s3Key = typeof source.key === 'string' ? source.key : 'inline';
        segments = [{ index: 0, text: 'Mock ingested paragraph from resubmitted file.' }];
      }
      const prev = this.routes[`GET /v1/documents/${documentId}/drafts`] as
        | { versionNumber?: number }
        | undefined;
      const versionNumber = (prev?.versionNumber ?? 0) + 1;
      const draftFixture = {
        id: `draft-${documentId}-v${versionNumber}`,
        documentId,
        versionNumber,
        s3Key,
        segments,
        wordCount: segments.reduce(
          (n, s) => n + s.text.split(/\s+/).filter(Boolean).length,
          0,
        ),
        createdAt: new Date().toISOString(),
      };
      this.routes[`GET /v1/documents/${documentId}/drafts`] = draftFixture;
      this.routes[`POST /v1/documents/${documentId}/drafts`] = draftFixture;
      if (!options.schema) return draftFixture as T;
      const result = options.schema.safeParse(draftFixture);
      if (!result.success) {
        throw new ApiError(
          `Mock fixture for ${key} failed validation`,
          'validation',
          200,
          result.error.issues,
        );
      }
      return result.data;
    }

    // Dynamic: GET /v1/documents/{id}/feedback?draftId=… falls back to base feedback fixture
    const feedbackWithDraft = key.match(
      /^GET \/v1\/documents\/([^/?]+)\/feedback\?draftId=/,
    );
    if (feedbackWithDraft) {
      const baseKey = `GET /v1/documents/${feedbackWithDraft[1]}/feedback`;
      const fixture = this.routes[baseKey];
      if (fixture !== undefined) {
        if (!options.schema) return fixture as T;
        const parsed = options.schema.safeParse(fixture);
        if (!parsed.success) {
          throw new ApiError(
            `Mock fixture for ${key} failed validation`,
            'validation',
            200,
            parsed.error.issues,
          );
        }
        return parsed.data;
      }
    }

    // Dynamic: GET /v1/analytics/feedback-helpfulness?documentTypeId=<id>
    // Return the same fixture regardless of which documentTypeId is requested.
    if (key.startsWith('GET /v1/analytics/feedback-helpfulness')) {
      const fixture = this.routes['GET /v1/analytics/feedback-helpfulness'];
      if (!options.schema) return fixture as T;
      const r = options.schema.safeParse(fixture);
      if (!r.success) throw new ApiError(`Mock fixture for helpfulness-analytics failed validation`, 'validation', 200, r.error.issues);
      return r.data;
    }

    const fixture = this.routes[key];

    if (fixture === undefined) {
      throw new ApiError(`No mock route registered for ${key}`, 'http', 404);
    }

    if (this.simulateLatency && method === 'POST') {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    // After regenerate, the GET debrief endpoint should reflect the new data.
    // Also update the anchors endpoint with regenerated anchors (Requirement 18:
    // anchors must be recomputed per draft version, never remapped).
    if (key.endsWith('/debrief/regenerate') && method === 'POST') {
      const getKey = key.replace('POST ', 'GET ').replace('/regenerate', '');
      this.routes[getKey] = fixture;
      // Update anchors for doc-1 regenerate
      if (key === 'POST /documents/doc-1/debrief/regenerate') {
        this.routes['GET /documents/doc-1/anchors'] = regeneratedSampleAnchors;
      }
    }

    if (!options.schema) {
      return fixture as T;
    }
    const result = options.schema.safeParse(fixture);
    if (!result.success) {
      throw new ApiError(
        `Mock fixture for ${key} failed validation`,
        'validation',
        200,
        result.error.issues,
      );
    }
    return result.data;
  }
}
