import { reviewVersionsMigration } from "./023_review_versions.mjs";
import { workOrderRevisionRequestsMigration } from "./024_work_order_revision_requests.mjs";
import { revisionRequestCompletionMigration } from "./025_revision_request_completion.mjs";
import { teachingRunPapersMigration } from "./026_teaching_run_papers.mjs";
import { teachingRunCancellationMigration } from "./027_teaching_run_cancellation.mjs";
import { teachingRunExceptionClosuresMigration } from "./028_teaching_run_exception_closures.mjs";
import { singleActiveTeachingRunMigration } from "./029_single_active_teaching_run.mjs";
import { biddingTaskAssignmentsMigration } from "./030_bidding_task_assignments.mjs";
import { biddingTaskProgressMigration } from "./031_bidding_task_progress.mjs";
import { classMembershipStatusMigration } from "./032_class_membership_status.mjs";
import { biddingStepsCompletedMigration } from "./033_bidding_steps_completed.mjs";
import { membershipAutoActivateMigration } from "./034_membership_auto_activate.mjs";
import { biddingAttachmentMigration } from "./035_bidding_attachment.mjs";
import { biddingAssignmentStudentsMigration } from "./036_bidding_assignment_students.mjs";
import { biddingReviewMigration } from "./037_bidding_review.mjs";
import { resourceTaskBindingMigration } from "./038_resource_task_binding.mjs";
import { submissionVersionsMigration } from "./022_submission_versions.mjs";
import { userClassNameWidthMigration } from "./021_user_class_name_width.mjs";
import { adminChangeLogsMigration } from "./020_admin_change_logs.mjs";
import { initialSchemaMigration } from "./001_initial_schema.mjs";
import { capabilityNodeCatalogMigration } from "./002_capability_node_catalog.mjs";
import { capabilityScoreHistoryMigration } from "./003_capability_score_history.mjs";
import { legacyTeachingRunsMigration, legacyTeachingInstanceClosureMigration } from "./004_005_applied_compatibility.mjs";
import { curriculumCatalogMigration } from "./004_curriculum_catalog.mjs";
import { workOrderTemplatesAndCaseVersionsMigration } from "./005_work_order_templates_and_case_versions.mjs";
import { teachingRunsMigration } from "./006_teaching_runs.mjs";
import { learningRunLinksMigration } from "./007_learning_run_links.mjs";
import { runScopedWorkOrdersMigration } from "./008_run_scoped_work_orders.mjs";
import { runScopedLearningEvidenceMigration } from "./009_run_scoped_learning_evidence.mjs";
import { runScopedCapabilityScoresMigration } from "./010_run_scoped_capability_scores.mjs";
import { p1LearningContentMigration } from "./011_p1_learning_content.mjs";
import { caseSwitchContinuityMigration } from "./012_case_switch_continuity.mjs";
import { tutorQuestionTopicsMigration } from "./013_tutor_question_topics.mjs";
import { teachingRunBriefingsMigration } from "./014_teaching_run_briefings.mjs";
import { questionUsageAndTypesMigration } from "./015_question_usage_and_types.mjs";
import { teachingRunResourceRulesMigration } from "./016_teaching_run_resource_rules.mjs";
import { postclassExercisePapersMigration } from "./017_postclass_exercise_papers.mjs";
import { postclassLearningSummaryMigration } from "./018_postclass_learning_summary.mjs";
import { capabilityFormulaVersionWidthMigration } from "./019_capability_formula_version_width.mjs";

export const migrations = [
  initialSchemaMigration,
  capabilityNodeCatalogMigration,
  capabilityScoreHistoryMigration,
  legacyTeachingRunsMigration,
  legacyTeachingInstanceClosureMigration,
  curriculumCatalogMigration,
  workOrderTemplatesAndCaseVersionsMigration,
  teachingRunsMigration,
  learningRunLinksMigration,
  runScopedWorkOrdersMigration,
  runScopedLearningEvidenceMigration,
  runScopedCapabilityScoresMigration,
  p1LearningContentMigration,
  caseSwitchContinuityMigration,
  tutorQuestionTopicsMigration,
  teachingRunBriefingsMigration,
  questionUsageAndTypesMigration,
  teachingRunResourceRulesMigration,
  postclassExercisePapersMigration,
  postclassLearningSummaryMigration,
  capabilityFormulaVersionWidthMigration,
  adminChangeLogsMigration,
  userClassNameWidthMigration,
  submissionVersionsMigration,
  reviewVersionsMigration,
  workOrderRevisionRequestsMigration,
  revisionRequestCompletionMigration,
  teachingRunPapersMigration,
  teachingRunCancellationMigration,
  teachingRunExceptionClosuresMigration,
  singleActiveTeachingRunMigration,
  biddingTaskAssignmentsMigration,
  biddingTaskProgressMigration,
  classMembershipStatusMigration,
  biddingStepsCompletedMigration,
  membershipAutoActivateMigration,
  biddingAttachmentMigration,
  biddingAssignmentStudentsMigration,
  biddingReviewMigration,
  resourceTaskBindingMigration,
];
