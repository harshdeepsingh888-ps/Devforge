import type { WorkItem } from "./work-management.types.js";

export class WorkItemTitleRequiredError extends Error {
  readonly code = "WORK_ITEM_TITLE_REQUIRED";

  constructor() {
    super("Work item title is required and cannot be blank.");
    this.name = "WorkItemTitleRequiredError";
  }
}

export class WorkItemTypeInvalidError extends Error {
  readonly code = "WORK_ITEM_TYPE_INVALID";

  constructor(type: string) {
    super(`Work item type '${type}' is invalid.`);
    this.name = "WorkItemTypeInvalidError";
  }
}

export class WorkItemHierarchyInvalidError extends Error {
  readonly code = "WORK_ITEM_HIERARCHY_INVALID";

  constructor(message: string) {
    super(message);
    this.name = "WorkItemHierarchyInvalidError";
  }
}

export class WorkItemHierarchyCycleError extends Error {
  readonly code = "WORK_ITEM_HIERARCHY_CYCLE";

  constructor() {
    super("Hierarchy cycle detected. A work item cannot be its own ancestor.");
    this.name = "WorkItemHierarchyCycleError";
  }
}

/** An archived project is over. What is in it can still be read and tidied up. */
export class ProjectArchivedError extends Error {
  readonly code = "PROJECT_ARCHIVED";

  constructor() {
    super("This project is archived. An owner or admin has to restore it before anything is added.");
    this.name = "ProjectArchivedError";
  }
}

/** Something of its project refers to the item. The message says what to do about it. */
export class WorkItemTiedToProjectError extends Error {
  readonly code = "WORK_ITEM_TIED_TO_PROJECT";

  constructor(reasons: readonly string[]) {
    super(`This item cannot go to another project yet. ${reasons.join(" ")}`);
    this.name = "WorkItemTiedToProjectError";
  }
}

export class TargetProjectNotFoundError extends Error {
  readonly code = "PROJECT_NOT_FOUND";

  constructor() {
    super("Project not found.");
    this.name = "TargetProjectNotFoundError";
  }
}

/** A viewer could neither begin nor finish it. */
export class AssigneeCannotEditError extends Error {
  readonly code = "ASSIGNEE_CANNOT_EDIT";

  constructor() {
    super("A viewer can only look, so nothing can be assigned to them. An owner or admin can change their role.");
    this.name = "AssigneeCannotEditError";
  }
}

/** Only work that nobody has begun can be what comes next. */
export class WorkItemCannotBeNextError extends Error {
  readonly code = "WORK_ITEM_CANNOT_BE_NEXT";

  constructor(reason: string) {
    super(`This cannot be done next: ${reason}`);
    this.name = "WorkItemCannotBeNextError";
  }
}

/** Only what nobody has begun can go back to being an idea. */
export class WorkItemCannotBeIdeaError extends Error {
  readonly code = "WORK_ITEM_CANNOT_BE_IDEA";

  constructor(reason: string) {
    super(`This cannot be put with the ideas: ${reason}`);
    this.name = "WorkItemCannotBeIdeaError";
  }
}

/** New work cannot be written down in this state. The message says what is possible. */
export class WorkItemAlreadyDoneError extends Error {
  readonly code = "WORK_ITEM_ALREADY_DONE";

  constructor(key: string) {
    super(`${key} is done already.`);
    this.name = "WorkItemAlreadyDoneError";
  }
}

export class WorkItemStartStateInvalidError extends Error {
  readonly code = "WORK_ITEM_START_STATE_INVALID";

  constructor(message: string) {
    super(message);
    this.name = "WorkItemStartStateInvalidError";
  }
}

/** The two items cannot wait for each other like this. */
export class WorkItemBlockerInvalidError extends Error {
  readonly code = "WORK_ITEM_BLOCKER_INVALID";

  constructor(message: string) {
    super(message);
    this.name = "WorkItemBlockerInvalidError";
  }
}

/** Saving would have replaced a text its writer never saw. */
export class WorkItemTextChangedError extends Error {
  readonly code = "TEXT_CHANGED";

  constructor(
    field: "title" | "description",
    /** The item as it is now, so that the writer can decide. */
    readonly current: WorkItem,
  ) {
    super(`Someone changed the ${field} in the meantime. Nothing was saved.`);
    this.name = "WorkItemTextChangedError";
  }
}

/** Two people gave the item to somebody, and the later one did not know of the other. */
export class AssigneeChangedError extends Error {
  readonly code = "ASSIGNEE_CHANGED";

  constructor(
    /** The item as it is now, so that they can decide. */
    readonly current: WorkItem,
  ) {
    super(
      current.assigneeUserId
        ? `Somebody else took ${current.key} or was given it in the meantime. Your change was not saved.`
        : `The assignee of ${current.key} was taken off in the meantime. Your change was not saved.`,
    );
    this.name = "AssigneeChangedError";
  }
}

export class WorkItemHasChildrenError extends Error {
  readonly code = "WORK_ITEM_HAS_CHILDREN";

  constructor(
    message = "Cannot delete work item because it has child work items. Reassign or delete child items first.",
  ) {
    super(message);
    this.name = "WorkItemHasChildrenError";
  }
}

export class WorkItemTenantMismatchError extends Error {
  readonly code = "WORK_ITEM_TENANT_MISMATCH";

  constructor(message = "Work item parent, project, or assignee must belong to the exact same workspace.") {
    super(message);
    this.name = "WorkItemTenantMismatchError";
  }
}

export class InvalidStateTransitionError extends Error {
  readonly code = "INVALID_STATE_TRANSITION";

  constructor(fromStateId: string, toStateId: string) {
    super(`Transition from state '${fromStateId}' to state '${toStateId}' is not allowed in this workflow.`);
    this.name = "InvalidStateTransitionError";
  }
}

export class WorkflowNotFoundError extends Error {
  readonly code = "WORKFLOW_NOT_FOUND";

  constructor() {
    super("Workflow not found.");
    this.name = "WorkflowNotFoundError";
  }
}

export class WorkflowStateNotFoundError extends Error {
  readonly code = "WORKFLOW_STATE_NOT_FOUND";

  constructor() {
    super("Workflow state not found.");
    this.name = "WorkflowStateNotFoundError";
  }
}

export class WorkflowMultipleInitialStatesError extends Error {
  readonly code = "WORKFLOW_MULTIPLE_INITIAL_STATES";

  constructor() {
    super("A workflow must have exactly one initial state.");
    this.name = "WorkflowMultipleInitialStatesError";
  }
}

export class WorkflowStateDuplicatePositionError extends Error {
  readonly code = "WORKFLOW_STATE_DUPLICATE_POSITION";

  constructor() {
    super("Workflow state position must be unique within a workflow.");
    this.name = "WorkflowStateDuplicatePositionError";
  }
}

export class DuplicateStateTransitionError extends Error {
  readonly code = "DUPLICATE_STATE_TRANSITION";

  constructor() {
    super("State transition between these two states already exists in this workflow.");
    this.name = "DuplicateStateTransitionError";
  }
}

export class WorkItemNotFoundError extends Error {
  readonly code = "WORK_ITEM_NOT_FOUND";

  constructor() {
    super("Work item not found.");
    this.name = "WorkItemNotFoundError";
  }
}

export class CommentNotFoundError extends Error {
  readonly code = "COMMENT_NOT_FOUND";

  constructor() {
    super("Comment not found.");
    this.name = "CommentNotFoundError";
  }
}
