import { PROJECT_DESCRIPTION_LIMIT } from "./describe-project.js";
import { PROJECT_STATUSES } from "./project.types.js";

const projectProperties = {
  id: {
    type: "string",
    description: "Unique project identifier.",
  },
  workspaceId: {
    type: "string",
    description: "Identifier of the owning workspace tenant.",
  },
  name: {
    type: "string",
    description: "Human-readable project name.",
  },
  key: {
    type: "string",
    description:
      "Short prefix of the project's work item keys, unique in the workspace.",
  },
  description: {
    anyOf: [
      {
        type: "string",
      },
      {
        type: "null",
      },
    ],
    description: "Optional project description.",
  },
  status: {
    type: "string",
    enum: [...PROJECT_STATUSES],
    description: "Current project lifecycle status.",
  },
  createdAt: {
    type: "string",
    format: "date-time",
    description: "Time at which the project was created.",
  },
  updatedAt: {
    type: "string",
    format: "date-time",
    description: "Time at which the project was last modified.",
  },
} as const;

const projectSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "workspaceId",
    "name",
    "key",
    "description",
    "status",
    "createdAt",
    "updatedAt",
  ],
  properties: projectProperties,
} as const;

const projectResponseSchema = {
  type: "object",
  additionalProperties: false,
  required: ["data"],
  properties: {
    data: projectSchema,
  },
} as const;

const projectNotFoundSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "message"],
  properties: {
    error: {
      type: "string",
      const: "PROJECT_NOT_FOUND",
    },
    message: {
      type: "string",
      const: "Project not found.",
    },
  },
} as const;

export const listProjectsSchema = {
  tags: ["Projects"],
  summary: "List projects",
  description:
    "Returns all projects belonging to the specified workspace tenant.",
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId"],
    properties: {
      workspaceId: {
        type: "string",
      },
    },
  },
  response: {
    200: {
      type: "object",
      additionalProperties: false,
      required: ["data"],
      properties: {
        data: {
          type: "array",
          items: projectSchema,
        },
      },
    },
  },
} as const;

export const getProjectSchema = {
  tags: ["Projects"],
  summary: "Get a project",
  description:
    "Returns one project identified by its project ID within a workspace tenant.",
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId", "projectId"],
    properties: {
      workspaceId: {
        type: "string",
      },
      projectId: {
        type: "string",
      },
    },
  },
  response: {
    200: projectResponseSchema,
    404: projectNotFoundSchema,
  },
} as const;

export const createProjectSchema = {
  tags: ["Projects"],
  summary: "Create a project",
  description:
    "Creates a new project in the specified workspace tenant with an initial ACTIVE status.",
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId"],
    properties: {
      workspaceId: {
        type: "string",
      },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    required: ["name"],
    properties: {
      name: {
        type: "string",
        minLength: 1,
        maxLength: 100,
        examples: ["DevForge Core"],
      },
      description: {
        type: "string",
        maxLength: PROJECT_DESCRIPTION_LIMIT,
        examples: [
          "Developer operating system backend.",
        ],
      },
    },
  },
  response: {
    201: projectResponseSchema,
  },
} as const;

export const updateProjectStatusSchema = {
  tags: ["Projects"],
  summary: "Update project status",
  description:
    "Changes the lifecycle status of an existing project in a workspace tenant.",
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId", "projectId"],
    properties: {
      workspaceId: {
        type: "string",
      },
      projectId: {
        type: "string",
      },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    required: ["status"],
    properties: {
      status: {
        type: "string",
        enum: [...PROJECT_STATUSES],
        examples: ["PAUSED"],
      },
    },
  },
  response: {
    200: projectResponseSchema,
    404: projectNotFoundSchema,
  },
} as const;

export const renameProjectSchema = {
  tags: ["Projects"],
  summary: "Rename a project",
  description: "Changes the name. The key stays, so CR-42 is still CR-42 in commits and links.",
  params: updateProjectStatusSchema.params,
  body: {
    type: "object",
    additionalProperties: false,
    required: ["name"],
    properties: {
      name: { type: "string", maxLength: 100, pattern: "\\S", examples: ["Checkout"] },
    },
  },
  response: {
    200: projectResponseSchema,
    404: projectNotFoundSchema,
  },
} as const;

const aboutSchema = {
  type: "object",
  additionalProperties: false,
  required: ["text", "version"],
  properties: {
    text: { type: "string" },
    version: { type: "string", description: "Stands for exactly this text." },
  },
} as const;

export const describeProjectSchema = {
  tags: ["Projects"],
  summary: "Write what a project is about",
  description:
    "Replaces the description as a whole: what the project is, how to start it, where it runs. An empty text removes it. Refused when somebody changed it after the version sent along; the text of now comes with the answer.",
  params: updateProjectStatusSchema.params,
  body: {
    type: "object",
    additionalProperties: false,
    required: ["description", "seenVersion"],
    properties: {
      description: { type: "string", maxLength: PROJECT_DESCRIPTION_LIMIT },
      seenVersion: { type: "string", maxLength: 64 },
    },
  },
  response: {
    200: {
      type: "object",
      additionalProperties: false,
      required: ["data"],
      properties: { data: aboutSchema },
    },
    404: projectNotFoundSchema,
    409: {
      type: "object",
      additionalProperties: false,
      required: ["error", "message", "data"],
      properties: {
        error: { type: "string", const: "TEXT_CHANGED" },
        message: { type: "string" },
        data: aboutSchema,
      },
    },
  },
} as const;

export const deleteProjectSchema = {
  tags: ["Projects"],
  summary: "Delete a project",
  description:
    "Permanently deletes a project and cascades deletion of its work items, workflows, specs, and pipelines.",
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId", "projectId"],
    properties: {
      workspaceId: {
        type: "string",
      },
      projectId: {
        type: "string",
      },
    },
  },
  response: {
    204: {
      type: "null",
      description: "Project deleted successfully.",
    },
    404: projectNotFoundSchema,
  },
} as const;

