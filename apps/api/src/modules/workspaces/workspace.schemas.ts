import { WORKSPACE_ROLES } from "./workspace.types.js";

const workspaceMemberSchema = {
  type: "object",
  additionalProperties: false,
  required: ["workspaceId", "userId", "role", "joinedAt"],
  properties: {
    workspaceId: { type: "string" },
    userId: { type: "string" },
    role: { type: "string", enum: [...WORKSPACE_ROLES] },
    joinedAt: { type: "string", format: "date-time" },
  },
} as const;

const workspaceProperties = {
  id: { type: "string", description: "Unique workspace identifier." },
  name: { type: "string", description: "Human-readable workspace name." },
  slug: { type: "string", description: "Unique URL slug for the workspace." },
  createdAt: { type: "string", format: "date-time" },
  updatedAt: { type: "string", format: "date-time" },
  membership: workspaceMemberSchema,
} as const;

const workspaceSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "name", "slug", "createdAt", "updatedAt", "membership"],
  properties: workspaceProperties,
} as const;

const workspaceResponseSchema = {
  type: "object",
  additionalProperties: false,
  required: ["data"],
  properties: {
    data: workspaceSchema,
  },
} as const;

const workspaceNotFoundSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "message"],
  properties: {
    error: { type: "string", const: "WORKSPACE_NOT_FOUND" },
    message: { type: "string", const: "Workspace not found." },
  },
} as const;

const memberTargetNotFoundSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "message"],
  properties: {
    error: { type: "string", enum: ["WORKSPACE_NOT_FOUND", "USER_NOT_FOUND"] },
    message: { type: "string" },
  },
} as const;

const forbiddenSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "message"],
  properties: {
    error: { type: "string", const: "FORBIDDEN" },
    message: { type: "string" },
  },
} as const;

const memberNotFoundSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "message"],
  properties: {
    error: {
      type: "string",
      enum: ["WORKSPACE_NOT_FOUND", "WORKSPACE_MEMBERSHIP_NOT_FOUND"],
    },
    message: { type: "string" },
  },
} as const;

const ownerRequiredSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "message"],
  properties: {
    error: { type: "string", const: "WORKSPACE_OWNER_REQUIRED" },
    message: { type: "string", const: "A workspace must have an owner." },
  },
} as const;

const workspaceMemberParamsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["workspaceId", "userId"],
  properties: {
    workspaceId: { type: "string" },
    userId: { type: "string", description: "The member's user id." },
  },
} as const;

// Every 400 of the route is serialized through this, including malformed JSON
// (BAD_REQUEST), so the code is not a `const`: that would overwrite it.
const badRequestSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "message"],
  properties: {
    error: { type: "string", examples: ["VALIDATION_ERROR"] },
    message: { type: "string" },
    requestId: { type: "string" },
  },
} as const;

const teamSlugAlreadyExistsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "message"],
  properties: {
    error: { type: "string", const: "TEAM_SLUG_ALREADY_EXISTS" },
    message: { type: "string" },
  },
} as const;

const workspaceSlugAlreadyExistsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "message"],
  properties: {
    error: { type: "string", const: "WORKSPACE_SLUG_ALREADY_EXISTS" },
    message: { type: "string", const: "Workspace slug is already in use." },
  },
} as const;

export const createWorkspaceSchema = {
  tags: ["Workspaces"],
  summary: "Create a workspace",
  description:
    "Creates a new multi-tenant workspace and assigns the creator as OWNER. Without a slug, one is derived from the name, with a random suffix if it is taken. A slug sent explicitly is never changed: if it is taken, the response is 409.",
  body: {
    type: "object",
    additionalProperties: false,
    required: ["name"],
    properties: {
      name: { type: "string", minLength: 1, maxLength: 100, examples: ["DevForge Org"] },
      slug: { type: "string", minLength: 1, maxLength: 100, examples: ["devforge-org"] },
    },
  },
  response: {
    201: workspaceResponseSchema,
    400: badRequestSchema,
    409: workspaceSlugAlreadyExistsSchema,
  },
} as const;

export const listWorkspacesSchema = {
  tags: ["Workspaces"],
  summary: "List user workspaces",
  description: "Returns all workspaces that the authenticated user is a member of.",
  response: {
    200: {
      type: "object",
      additionalProperties: false,
      required: ["data"],
      properties: {
        data: {
          type: "array",
          items: workspaceSchema,
        },
      },
    },
  },
} as const;

export const getWorkspaceSchema = {
  tags: ["Workspaces"],
  summary: "Get workspace details",
  description: "Returns workspace details if the user is a member of the workspace.",
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId"],
    properties: {
      workspaceId: { type: "string" },
    },
  },
  response: {
    200: workspaceResponseSchema,
    404: workspaceNotFoundSchema,
  },
} as const;

export const addWorkspaceMemberSchema = {
  tags: ["Workspaces"],
  summary: "Add a member to a workspace",
  description:
    "Adds a user to a workspace with a specified role (OWNER or ADMIN; only an OWNER may grant OWNER).",
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId"],
    properties: {
      workspaceId: { type: "string" },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    required: ["userId", "role"],
    properties: {
      userId: { type: "string" },
      role: { type: "string", enum: [...WORKSPACE_ROLES] },
    },
  },
  response: {
    201: {
      type: "object",
      additionalProperties: false,
      required: ["data"],
      properties: {
        data: workspaceMemberSchema,
      },
    },
    403: forbiddenSchema,
    404: memberTargetNotFoundSchema,
  },
} as const;

export const listWorkspaceMembersSchema = {
  tags: ["Workspaces"],
  summary: "List workspace members",
  description: "Returns all active members of the workspace with user public details.",
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId"],
    properties: {
      workspaceId: { type: "string" },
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
          items: {
            type: "object",
            additionalProperties: false,
            required: ["workspaceId", "userId", "role", "joinedAt", "user"],
            properties: {
              workspaceId: { type: "string" },
              userId: { type: "string" },
              role: { type: "string", enum: [...WORKSPACE_ROLES] },
              joinedAt: { type: "string" },
              user: {
                type: "object",
                additionalProperties: false,
                required: ["id", "displayName", "email"],
                properties: {
                  id: { type: "string" },
                  displayName: { type: "string" },
                  email: { type: "string" },
                  avatarUrl: { type: ["string", "null"] },
                },
              },
            },
          },
        },
      },
    },
    404: workspaceNotFoundSchema,
  },
} as const;

export const updateWorkspaceMemberRoleSchema = {
  tags: ["Workspaces"],
  summary: "Change a member's role",
  description:
    "Changes a workspace member's role. OWNER may set any role; ADMIN may set ADMIN, DEVELOPER or VIEWER but may neither grant OWNER nor change an OWNER's role. The last OWNER cannot be demoted.",
  params: workspaceMemberParamsSchema,
  body: {
    type: "object",
    additionalProperties: false,
    required: ["role"],
    properties: {
      role: { type: "string", enum: [...WORKSPACE_ROLES] },
    },
  },
  response: {
    200: {
      type: "object",
      additionalProperties: false,
      required: ["data"],
      properties: {
        data: workspaceMemberSchema,
      },
    },
    403: forbiddenSchema,
    404: memberNotFoundSchema,
    409: ownerRequiredSchema,
  },
} as const;

export const countOpenItemsSchema = {
  tags: ["Workspaces"],
  summary: "Count the open work items of a member",
  description: "What a removal would hand over: everything assigned to them that is neither done nor decided against.",
  params: workspaceMemberParamsSchema,
  response: {
    200: {
      type: "object",
      additionalProperties: false,
      required: ["data"],
      properties: {
        data: {
          type: "object",
          additionalProperties: false,
          required: ["count"],
          properties: { count: { type: "integer" } },
        },
      },
    },
    404: memberNotFoundSchema,
  },
} as const;

export const removeWorkspaceMemberSchema = {
  tags: ["Workspaces"],
  summary: "Remove a member or leave the workspace",
  description:
    "Removes a member from the workspace, including their team memberships there. Their open work items go to handOverTo, another member who can edit, or to nobody; what is finished stays in their name. OWNER may remove anyone; ADMIN may remove DEVELOPERs and VIEWERs; any member may remove themselves. The last OWNER cannot be removed.",
  params: workspaceMemberParamsSchema,
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      handOverTo: {
        type: "string",
        minLength: 1,
        maxLength: 100,
        description: "The user id of the member who gets the open work items.",
      },
    },
  },
  response: {
    204: { type: "null", description: "Member removed." },
    403: forbiddenSchema,
    404: memberNotFoundSchema,
    409: {
      type: "object",
      additionalProperties: false,
      required: ["error", "message"],
      properties: {
        error: { type: "string", enum: ["WORKSPACE_OWNER_REQUIRED", "HAND_OVER_NOT_POSSIBLE"] },
        message: { type: "string" },
      },
    },
  },
} as const;

export const listWorkspaceTeamsSchema = {
  tags: ["Workspaces"],
  summary: "List workspace teams",
  description: "Returns all teams belonging to the workspace.",
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId"],
    properties: {
      workspaceId: { type: "string" },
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
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "workspaceId", "name", "slug", "createdAt", "updatedAt"],
            properties: {
              id: { type: "string" },
              workspaceId: { type: "string" },
              name: { type: "string" },
              slug: { type: "string" },
              createdAt: { type: "string" },
              updatedAt: { type: "string" },
            },
          },
        },
      },
    },
    404: workspaceNotFoundSchema,
  },
} as const;

export const createTeamSchema = {
  tags: ["Workspaces"],
  summary: "Create a workspace team",
  description: "Creates a new team in the workspace (OWNER or ADMIN).",
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId"],
    properties: {
      workspaceId: { type: "string" },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    required: ["name"],
    properties: {
      name: { type: "string", minLength: 1, maxLength: 100 },
      slug: { type: "string", minLength: 1, maxLength: 100 },
    },
  },
  response: {
    201: {
      type: "object",
      additionalProperties: false,
      required: ["data"],
      properties: {
        data: {
          type: "object",
          additionalProperties: false,
          required: ["id", "workspaceId", "name", "slug", "createdAt", "updatedAt"],
          properties: {
            id: { type: "string" },
            workspaceId: { type: "string" },
            name: { type: "string" },
            slug: { type: "string" },
            createdAt: { type: "string" },
            updatedAt: { type: "string" },
          },
        },
      },
    },
    403: forbiddenSchema,
    404: workspaceNotFoundSchema,
    400: badRequestSchema,
    409: teamSlugAlreadyExistsSchema,
  },
} as const;
