/**
 * Public entry point for `@wren/types` — the shared domain contract imported by
 * the backend (CDK / Node Lambdas) and the frontend.
 *
 * In addition to re-exporting every schema and type, this module enforces the
 * no-ghostwriting invariant **structurally at compile time**: each DTO type is
 * checked with `Expect<LacksReplacementProse<T>>`. If any of these types ever
 * gains a `replacementProse` key, the corresponding guard below fails to
 * type-check and `tsc` fails the build (REQ-CORE-NOGHOST-01 / Requirements 11.1).
 */
export * from './common';
export * from './no-ghostwriting';
export * from './schemas';
export * from './tiptapContent';
export * from './tiptapAttrSafety';
export * from './wrapContinuation';
export * from './ocrTextCleanup';
export * from './auth';
export * from './authorization';
export * from './signupEmailDomains';

import type { AuthContext } from './auth';
import type { AuthorizationDecision, CapabilityRequest } from './authorization';
import type { Expect, LacksReplacementProse } from './no-ghostwriting';
import type {
  AccessGrant,
  AccessRequestApprovalInput,
  ActivityEvent,
  AggregateCounter,
  Anchor,
  AnalyticsQuery,
  AnalyticsResult,
  AssignRoleInput,
  ContentType,
  CreateAccessGrantInput,
  CreateDepartmentVisibilityGrantInput,
  CreateErrorCategoryInput,
  CreateOverrideInput,
  CreateUsageLimitInput,
  CustomMetadataField,
  Department,
  DepartmentEnrollment,
  DepartmentEnrollmentImportResult,
  DepartmentEnrollmentList,
  DepartmentVisibilityGrant,
  DepartmentVisibilityPermission,
  DepartmentVisibilityPermissionList,
  Document,
  DocumentType,
  DocumentTypeConfig,
  DocumentTypeDeletionImpact,
  Draft,
  ErrorCategory,
  FeedbackItem,
  ImportDepartmentEnrollmentsInput,
  Override,
  OverrideBounds,
  PromptGuardrailViolation,
  RevokeRoleInput,
  Segment,
  Topic,
  CreateTopicInput,
  UpdateDocumentTypeConfigInput,
  UpdateDepartmentVisibilityInput,
  UpdateErrorCategoryInput,
  UpdateTopicInput,
  UpdateUsageLimitInput,
  TopicDeletionImpact,
  UsageLimit,
  UsageReport,
  UserSearchInput,
  UserSearchResult,
  UserSummary,
} from './schemas';

/* -------------------------------------------------------------------------- */
/* Compile-time no-ghostwriting guards.                                       */
/*                                                                            */
/* Each alias instantiates Expect<LacksReplacementProse<T>>, whose constraint  */
/* `T extends true` fails to type-check if the DTO carries a `replacementProse`*/
/* key. These are type-only and erase at runtime; their sole purpose is to     */
/* break the build if the invariant is ever violated.                         */
/* -------------------------------------------------------------------------- */

type _GuardDocumentType = Expect<LacksReplacementProse<DocumentType>>;
type _GuardDepartment = Expect<LacksReplacementProse<Department>>;
type _GuardContentType = Expect<LacksReplacementProse<ContentType>>;
type _GuardCustomMetadataField = Expect<LacksReplacementProse<CustomMetadataField>>;
type _GuardDocumentTypeDeletionImpact = Expect<
  LacksReplacementProse<DocumentTypeDeletionImpact>
>;
type _GuardTopic = Expect<LacksReplacementProse<Topic>>;
type _GuardCreateTopicInput = Expect<LacksReplacementProse<CreateTopicInput>>;
type _GuardUpdateTopicInput = Expect<LacksReplacementProse<UpdateTopicInput>>;
type _GuardTopicDeletionImpact = Expect<LacksReplacementProse<TopicDeletionImpact>>;
type _GuardDocument = Expect<LacksReplacementProse<Document>>;
type _GuardSegment = Expect<LacksReplacementProse<Segment>>;
type _GuardDraft = Expect<LacksReplacementProse<Draft>>;
type _GuardAnchor = Expect<LacksReplacementProse<Anchor>>;
type _GuardFeedbackItem = Expect<LacksReplacementProse<FeedbackItem>>;
type _GuardAccessGrant = Expect<LacksReplacementProse<AccessGrant>>;
type _GuardDepartmentVisibilityGrant = Expect<LacksReplacementProse<DepartmentVisibilityGrant>>;
type _GuardDepartmentVisibilityPermission = Expect<
  LacksReplacementProse<DepartmentVisibilityPermission>
>;
type _GuardDepartmentVisibilityPermissionList = Expect<
  LacksReplacementProse<DepartmentVisibilityPermissionList>
>;
type _GuardUpdateDepartmentVisibilityInput = Expect<
  LacksReplacementProse<UpdateDepartmentVisibilityInput>
>;
type _GuardCreateDepartmentVisibilityGrantInput = Expect<
  LacksReplacementProse<CreateDepartmentVisibilityGrantInput>
>;
type _GuardImportDepartmentEnrollmentsInput = Expect<
  LacksReplacementProse<ImportDepartmentEnrollmentsInput>
>;
type _GuardDepartmentEnrollmentImportResult = Expect<
  LacksReplacementProse<DepartmentEnrollmentImportResult>
>;
type _GuardDepartmentEnrollment = Expect<LacksReplacementProse<DepartmentEnrollment>>;
type _GuardDepartmentEnrollmentList = Expect<LacksReplacementProse<DepartmentEnrollmentList>>;
type _GuardOverrideBounds = Expect<LacksReplacementProse<OverrideBounds>>;
type _GuardOverride = Expect<LacksReplacementProse<Override>>;
type _GuardCreateOverrideInput = Expect<LacksReplacementProse<CreateOverrideInput>>;
type _GuardActivityEvent = Expect<LacksReplacementProse<ActivityEvent>>;
type _GuardAggregateCounter = Expect<LacksReplacementProse<AggregateCounter>>;
type _GuardAnalyticsQuery = Expect<LacksReplacementProse<AnalyticsQuery>>;
type _GuardAnalyticsResult = Expect<LacksReplacementProse<AnalyticsResult>>;
type _GuardAuthContext = Expect<LacksReplacementProse<AuthContext>>;
type _GuardAuthorizationDecision = Expect<LacksReplacementProse<AuthorizationDecision>>;
type _GuardCapabilityRequest = Expect<LacksReplacementProse<CapabilityRequest>>;
type _GuardUserSummary = Expect<LacksReplacementProse<UserSummary>>;
type _GuardUserSearchInput = Expect<LacksReplacementProse<UserSearchInput>>;
type _GuardUserSearchResult = Expect<LacksReplacementProse<UserSearchResult>>;
type _GuardAssignRoleInput = Expect<LacksReplacementProse<AssignRoleInput>>;
type _GuardRevokeRoleInput = Expect<LacksReplacementProse<RevokeRoleInput>>;
type _GuardCreateAccessGrantInput = Expect<LacksReplacementProse<CreateAccessGrantInput>>;
type _GuardAccessRequestApprovalInput = Expect<
  LacksReplacementProse<AccessRequestApprovalInput>
>;
type _GuardErrorCategory = Expect<LacksReplacementProse<ErrorCategory>>;
type _GuardCreateErrorCategoryInput = Expect<
  LacksReplacementProse<CreateErrorCategoryInput>
>;
type _GuardUpdateErrorCategoryInput = Expect<
  LacksReplacementProse<UpdateErrorCategoryInput>
>;
type _GuardDocumentTypeConfig = Expect<LacksReplacementProse<DocumentTypeConfig>>;
type _GuardUpdateDocumentTypeConfigInput = Expect<
  LacksReplacementProse<UpdateDocumentTypeConfigInput>
>;
type _GuardPromptGuardrailViolation = Expect<
  LacksReplacementProse<PromptGuardrailViolation>
>;
type _GuardUsageLimit = Expect<LacksReplacementProse<UsageLimit>>;
type _GuardCreateUsageLimitInput = Expect<LacksReplacementProse<CreateUsageLimitInput>>;
type _GuardUpdateUsageLimitInput = Expect<LacksReplacementProse<UpdateUsageLimitInput>>;
type _GuardUsageReport = Expect<LacksReplacementProse<UsageReport>>;

/**
 * Aggregates the compile-time guards so they participate in type-checking even
 * under `noUnusedLocals`. Exported as a type only; it has no runtime footprint.
 */
export type NoGhostwritingGuards = [
  _GuardDocumentType,
  _GuardDepartment,
  _GuardContentType,
  _GuardCustomMetadataField,
  _GuardDocumentTypeDeletionImpact,
  _GuardTopic,
  _GuardCreateTopicInput,
  _GuardUpdateTopicInput,
  _GuardTopicDeletionImpact,
  _GuardDocument,
  _GuardSegment,
  _GuardDraft,
  _GuardAnchor,
  _GuardFeedbackItem,
  _GuardAccessGrant,
  _GuardDepartmentVisibilityGrant,
  _GuardDepartmentVisibilityPermission,
  _GuardDepartmentVisibilityPermissionList,
  _GuardUpdateDepartmentVisibilityInput,
  _GuardCreateDepartmentVisibilityGrantInput,
  _GuardImportDepartmentEnrollmentsInput,
  _GuardDepartmentEnrollmentImportResult,
  _GuardDepartmentEnrollment,
  _GuardDepartmentEnrollmentList,
  _GuardOverrideBounds,
  _GuardOverride,
  _GuardCreateOverrideInput,
  _GuardActivityEvent,
  _GuardAggregateCounter,
  _GuardAnalyticsQuery,
  _GuardAnalyticsResult,
  _GuardAuthContext,
  _GuardAuthorizationDecision,
  _GuardCapabilityRequest,
  _GuardUserSummary,
  _GuardUserSearchInput,
  _GuardUserSearchResult,
  _GuardAssignRoleInput,
  _GuardRevokeRoleInput,
  _GuardCreateAccessGrantInput,
  _GuardAccessRequestApprovalInput,
  _GuardErrorCategory,
  _GuardCreateErrorCategoryInput,
  _GuardUpdateErrorCategoryInput,
  _GuardDocumentTypeConfig,
  _GuardUpdateDocumentTypeConfigInput,
  _GuardPromptGuardrailViolation,
  _GuardUsageLimit,
  _GuardCreateUsageLimitInput,
  _GuardUpdateUsageLimitInput,
  _GuardUsageReport,
];
