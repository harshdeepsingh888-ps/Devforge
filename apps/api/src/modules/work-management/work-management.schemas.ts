/** Far above any estimate, and far below what the database column can hold. */
export const STORY_POINTS_MAX = 1_000;

/** Years people plan in. It also stops a year that is only half typed, such as 0202. */
export const DUE_DATE_PATTERN = "^20[0-9]{2}-";

const dueDate = {
  type: "string",
  format: "date",
  pattern: DUE_DATE_PATTERN,
  nullable: true,
  description: "A day such as 2027-01-31, without a time.",
};

export const createWorkItemSchema = {
  tags: ["Work Management"],
  summary: "Create a work item",
  description: "Creates a new work item (Epic, Feature, Task, Bug) within a project.",
  params: {
    type: "object",
    required: ["workspaceId", "projectId"],
    properties: {
      workspaceId: { type: "string" },
      projectId: { type: "string" },
    },
  },
  body: {
    type: "object",
    required: ["type", "title"],
    additionalProperties: false,
    properties: {
      type: { type: "string", enum: ["EPIC", "FEATURE", "TASK", "BUG"] },
      title: { type: "string", minLength: 1, maxLength: 255 },
      description: { type: "string", nullable: true },
      parentId: { type: "string", nullable: true },
      workflowId: { type: "string", nullable: true },
      assigneeUserId: { type: "string", nullable: true },
      teamId: { type: "string", nullable: true },
      priority: {
        type: "string",
        enum: ["LOW", "MEDIUM", "HIGH", "URGENT"],
      },
      storyPoints: {
        type: "integer",
        minimum: 0,
        maximum: STORY_POINTS_MAX,
        nullable: true,
      },
      dueDate,
      isIdea: {
        type: "boolean",
        description: "An idea counts nowhere until it is moved or made real work.",
      },
    },
  },
  response: {
    201: {
      type: "object",
      properties: {
        data: { type: "object", additionalProperties: true },
      },
    },
  },
};

export const listWorkItemsSchema = {
  tags: ["Work Management"],
  summary: "List work items",
  description: "Lists work items in a project with optional filters and pagination.",
  params: {
    type: "object",
    required: ["workspaceId", "projectId"],
    properties: {
      workspaceId: { type: "string" },
      projectId: { type: "string" },
    },
  },
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      type: { type: "string", enum: ["EPIC", "FEATURE", "TASK", "BUG"] },
      workflowStateId: { type: "string" },
      assigneeUserId: { type: "string" },
      teamId: { type: "string" },
      priority: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "URGENT"] },
      parentId: { type: "string" },
      page: { type: "integer", minimum: 1, default: 1 },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      orderBy: { type: "string", enum: ["createdAt", "updatedAt"], default: "createdAt" },
      order: { type: "string", enum: ["asc", "desc"], default: "desc" },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: { type: "array", items: { type: "object", additionalProperties: true } },
        meta: {
          type: "object",
          properties: {
            page: { type: "integer" },
            limit: { type: "integer" },
            total: { type: "integer" },
          },
        },
      },
    },
  },
};

export const getMyWorkSchema = {
  tags: ["Work Management"],
  summary: "See your own open work",
  description:
    "The unfinished items assigned to whoever asks, from every project of the workspace that is not archived, the most urgent first. Ideas are left out.",
  params: {
    type: "object",
    required: ["workspaceId"],
    properties: { workspaceId: { type: "string" } },
  },
  response: {
    200: {
      type: "object",
      properties: { data: { type: "object", additionalProperties: true } },
    },
  },
};

/** Keys looked up at once. A longer text asks twice. */
export const ITEM_REFS_LIMIT = 50;

export const getItemRefsSchema = {
  tags: ["Work Management"],
  summary: "Find items by their keys",
  description:
    `Which of these keys belong to an item of the workspace, for turning "CR-42" in a text into a link. At most ${ITEM_REFS_LIMIT}, separated by commas. An item that moved to another project answers to its former keys too. Keys of nothing are left out.`,
  params: {
    type: "object",
    required: ["workspaceId"],
    properties: { workspaceId: { type: "string" } },
  },
  querystring: {
    type: "object",
    required: ["keys"],
    additionalProperties: false,
    properties: {
      keys: {
        type: "string",
        maxLength: ITEM_REFS_LIMIT * 21,
        pattern: `^[A-Z][A-Z0-9]{1,9}-[0-9]{1,9}(,[A-Z][A-Z0-9]{1,9}-[0-9]{1,9}){0,${ITEM_REFS_LIMIT - 1}}$`,
      },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: { type: "array", items: { type: "object", additionalProperties: true } },
      },
    },
  },
};

export const getWorkItemSchema = {
  tags: ["Work Management"],
  summary: "Get work item details",
  description: "Retrieves details of a specific work item within a workspace.",
  params: {
    type: "object",
    required: ["workspaceId", "workItemId"],
    properties: {
      workspaceId: { type: "string" },
      workItemId: { type: "string" },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: { type: "object", additionalProperties: true },
      },
    },
  },
};

export const updateWorkItemSchema = {
  tags: ["Work Management"],
  summary: "Update work item details",
  description:
    "Updates editable attributes of a work item. Workflow state cannot be updated here. Send `seen` with the title, description version or assignee you read; if what you change was changed since, the answer is 409 with the item as it is now, and nothing is saved.",
  params: {
    type: "object",
    required: ["workspaceId", "workItemId"],
    properties: {
      workspaceId: { type: "string" },
      workItemId: { type: "string" },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    properties: {
      type: {
        type: "string",
        enum: ["EPIC", "FEATURE", "TASK", "BUG"],
        description:
          "Must fit what the item belongs to and what is in it. Send parentId along when that has to change too.",
      },
      title: { type: "string", minLength: 1, maxLength: 255 },
      description: { type: "string", nullable: true },
      priority: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "URGENT"] },
      storyPoints: {
        type: "integer",
        minimum: 0,
        maximum: STORY_POINTS_MAX,
        nullable: true,
      },
      dueDate,
      isIdea: {
        type: "boolean",
        description: "An idea counts nowhere until it is moved or made real work.",
      },
      isNext: {
        type: "boolean",
        description:
          "Chosen to be done next: listed before all other work nobody has begun, the last choice first. Ends when the item is begun.",
      },
      assigneeUserId: { type: "string", nullable: true },
      teamId: { type: "string", nullable: true },
      parentId: { type: "string", nullable: true },
      seen: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string", maxLength: 255 },
          descriptionVersion: { type: "string", maxLength: 64 },
          assigneeUserId: { type: "string", nullable: true },
        },
      },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: { type: "object", additionalProperties: true },
      },
    },
  },
};

export const transitionWorkItemSchema = {
  tags: ["Work Management"],
  summary: "Transition work item workflow state",
  description: "Executes a workflow state transition for a work item.",
  params: {
    type: "object",
    required: ["workspaceId", "workItemId"],
    properties: {
      workspaceId: { type: "string" },
      workItemId: { type: "string" },
    },
  },
  body: {
    type: "object",
    required: ["targetStateId"],
    additionalProperties: false,
    properties: {
      targetStateId: { type: "string", minLength: 1 },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: { type: "object", additionalProperties: true },
      },
    },
  },
};

export const getChildrenSchema = {
  tags: ["Work Management"],
  summary: "Get children work items",
  description: "Retrieves direct child work items under a parent work item.",
  params: {
    type: "object",
    required: ["workspaceId", "workItemId"],
    properties: {
      workspaceId: { type: "string" },
      workItemId: { type: "string" },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: { type: "array", items: { type: "object", additionalProperties: true } },
      },
    },
  },
};

const itemResponse = {
  200: {
    type: "object",
    properties: { data: { type: "object", additionalProperties: true } },
  },
};

export const addBlockerSchema = {
  tags: ["Work Management"],
  summary: "Say that an item waits for another",
  description:
    "Both belong to the same project, and two items cannot wait for each other, also not through others. It is information: a blocked item can still be moved. Asking again changes nothing.",
  params: {
    type: "object",
    required: ["workspaceId", "workItemId"],
    properties: { workspaceId: { type: "string" }, workItemId: { type: "string" } },
  },
  body: {
    type: "object",
    required: ["blockerId"],
    additionalProperties: false,
    properties: { blockerId: { type: "string", minLength: 1, maxLength: 64 } },
  },
  response: itemResponse,
};

export const removeBlockerSchema = {
  tags: ["Work Management"],
  summary: "Say that an item no longer waits for another",
  description: "Asking again changes nothing.",
  params: {
    type: "object",
    required: ["workspaceId", "workItemId", "blockerId"],
    properties: {
      workspaceId: { type: "string" },
      workItemId: { type: "string" },
      blockerId: { type: "string" },
    },
  },
  response: itemResponse,
};

export const getWorkItemHistorySchema = {
  tags: ["Work Management"],
  summary: "Get work item audit history",
  description: "Retrieves full audit trail of changes and state transitions for a work item.",
  params: {
    type: "object",
    required: ["workspaceId", "workItemId"],
    properties: {
      workspaceId: { type: "string" },
      workItemId: { type: "string" },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: { type: "array", items: { type: "object", additionalProperties: true } },
      },
    },
  },
};

export const createWorkflowSchema = {
  tags: ["Workflows"],
  summary: "Create a workflow",
  description: "Creates a custom workflow in a workspace.",
  params: {
    type: "object",
    required: ["workspaceId"],
    properties: {
      workspaceId: { type: "string" },
    },
  },
  body: {
    type: "object",
    required: ["name"],
    additionalProperties: false,
    properties: {
      name: { type: "string", minLength: 1, maxLength: 255 },
      projectId: { type: "string", nullable: true },
      isDefault: { type: "boolean" },
    },
  },
  response: {
    201: {
      type: "object",
      properties: {
        data: { type: "object", additionalProperties: true },
      },
    },
  },
};

export const listWorkflowsSchema = {
  tags: ["Workflows"],
  summary: "List workflows",
  description: "Lists all workflows in a workspace.",
  params: {
    type: "object",
    required: ["workspaceId"],
    properties: {
      workspaceId: { type: "string" },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: { type: "array", items: { type: "object", additionalProperties: true } },
      },
    },
  },
};

export const getWorkflowSchema = {
  tags: ["Workflows"],
  summary: "Get workflow detail",
  description: "Retrieves detailed workflow, states, and transitions.",
  params: {
    type: "object",
    required: ["workspaceId", "workflowId"],
    properties: {
      workspaceId: { type: "string" },
      workflowId: { type: "string" },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            workflow: { type: "object", additionalProperties: true },
            states: { type: "array", items: { type: "object", additionalProperties: true } },
            transitions: { type: "array", items: { type: "object", additionalProperties: true } },
          },
        },
      },
    },
  },
};

export const addReviewStateSchema = {
  ...getWorkflowSchema,
  summary: "Add the state In Review",
  description:
    "Adds In Review between In Progress and Done, for work that is finished but not checked yet (OWNER or ADMIN). It holds for every project that uses the workflow and stays. Where the workflow has it already, nothing changes.",
};

/** Something besides spaces, and short enough for the request size limit. */
const commentContent = { type: "string", pattern: "\\S", maxLength: 5_000 } as const;

export const dropWorkItemSchema = {
  tags: ["Work Management"],
  summary: "Say that nobody will do a work item",
  description:
    "Moves an open work item or an idea to the state Won't Do, which the workflow gets when it is first needed. It then counts neither as done nor as open. The reason is kept as a comment.",
  params: transitionWorkItemSchema.params,
  body: {
    type: "object",
    additionalProperties: false,
    properties: { reason: commentContent },
  },
  response: transitionWorkItemSchema.response,
};

export const moveToProjectSchema = {
  tags: ["Work Management"],
  summary: "Move a work item to another project",
  description:
    "The item gets a key of the other project and keeps its state, comments, history, commits and pull requests. Its former key goes on finding it, also in commit messages. An item that belongs to another item, has items in it, waits for one or is waited for, or is part of a release is refused, with the reason.",
  params: transitionWorkItemSchema.params,
  body: {
    type: "object",
    required: ["projectId"],
    additionalProperties: false,
    properties: { projectId: { type: "string" } },
  },
  response: transitionWorkItemSchema.response,
};

export const changeWorkItemsSchema = {
  tags: ["Work Management"],
  summary: "Change several work items at once",
  description:
    "Makes one change to up to 50 items of a project. Each keeps its own rules and gets its own history. The answer lists the changed items, and why others were refused; one refusal stops no other. A move goes step by step where the workflow has no direct one.",
  params: {
    type: "object",
    required: ["workspaceId", "projectId"],
    properties: { workspaceId: { type: "string" }, projectId: { type: "string" } },
  },
  body: {
    type: "object",
    required: ["itemIds", "change"],
    additionalProperties: false,
    properties: {
      itemIds: {
        type: "array",
        minItems: 1,
        maxItems: 50,
        items: { type: "string", minLength: 1, maxLength: 100 },
      },
      change: {
        type: "object",
        description: "Exactly one of these.",
        additionalProperties: false,
        minProperties: 1,
        maxProperties: 1,
        properties: {
          targetStateId: { type: "string", minLength: 1 },
          drop: {
            type: "object",
            description: "Nobody will do them. The reason is kept as a comment on each.",
            additionalProperties: false,
            properties: { reason: commentContent },
          },
          priority: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "URGENT"] },
          assigneeUserId: { type: "string", minLength: 1, nullable: true },
          dueDate,
        },
      },
      seenAssignees: {
        type: "object",
        description:
          "Who had each item when the new assignee was chosen, by item id. An item that somebody else has by now is refused.",
        maxProperties: 50,
        additionalProperties: { type: "string", nullable: true },
      },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            changed: { type: "array", items: { type: "object", additionalProperties: true } },
            unchangedCount: { type: "integer" },
            refused: {
              type: "array",
              items: {
                type: "object",
                properties: { itemId: { type: "string" }, reason: { type: "string" } },
              },
            },
          },
        },
      },
    },
  },
};

export const createCommentSchema = {
  tags: ["Work Item Comments"],
  summary: "Add a comment",
  description:
    "Adds a comment to a work item. With `needsAnswer` the item waits for somebody until a person comments on it or the question is marked as answered. Every comment by a person answers the open questions of others on that item.",
  params: {
    type: "object",
    required: ["workspaceId", "workItemId"],
    properties: {
      workspaceId: { type: "string" },
      workItemId: { type: "string" },
    },
  },
  body: {
    type: "object",
    required: ["content"],
    additionalProperties: false,
    properties: {
      content: commentContent,
      needsAnswer: { type: "boolean", default: false },
    },
  },
  response: {
    201: {
      type: "object",
      properties: {
        data: { type: "object", additionalProperties: true },
      },
    },
  },
};

export const listCommentsSchema = {
  tags: ["Work Item Comments"],
  summary: "List comments",
  description: "Lists all comments on a work item.",
  params: {
    type: "object",
    required: ["workspaceId", "workItemId"],
    properties: {
      workspaceId: { type: "string" },
      workItemId: { type: "string" },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: { type: "array", items: { type: "object", additionalProperties: true } },
      },
    },
  },
};

export const updateCommentSchema = {
  tags: ["Work Item Comments"],
  summary: "Update comment content",
  description: "Updates content of an existing comment.",
  params: {
    type: "object",
    required: ["workspaceId", "commentId"],
    properties: {
      workspaceId: { type: "string" },
      commentId: { type: "string" },
    },
  },
  body: {
    type: "object",
    required: ["content"],
    additionalProperties: false,
    properties: {
      content: commentContent,
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: { type: "object", additionalProperties: true },
      },
    },
  },
};

export const settleQuestionSchema = {
  tags: ["Work Item Comments"],
  summary: "Mark a question as answered",
  description: "For a question that was answered somewhere else, or needs no answer any more.",
  params: updateCommentSchema.params,
  response: updateCommentSchema.response,
};

export const deleteCommentSchema = {
  tags: ["Work Item Comments"],
  summary: "Delete comment",
  description: "Deletes a comment.",
  params: {
    type: "object",
    required: ["workspaceId", "commentId"],
    properties: {
      workspaceId: { type: "string" },
      commentId: { type: "string" },
    },
  },
};

export const deleteWorkItemSchema = {
  tags: ["Work Management"],
  summary: "Delete a work item",
  description: "Permanently deletes a work item within a project.",
  params: {
    type: "object",
    additionalProperties: false,
    required: [
      "workspaceId",
      "projectId",
      "workItemId",
    ],
    properties: {
      workspaceId: {
        type: "string",
      },
      projectId: {
        type: "string",
      },
      workItemId: {
        type: "string",
      },
    },
  },
} as const;