export const createRepositorySchema = {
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
    required: ["name", "externalId", "url"],
    properties: {
      name: { type: "string", maxLength: 200, pattern: "\\S" },
      provider: { type: "string", enum: ["GITHUB"] },
      externalId: { type: "string", maxLength: 200, pattern: "\\S" },
      // Shown as a link, so nothing but a web address.
      url: { type: "string", maxLength: 500, pattern: "^https://\\S+$" },
      projectId: { type: "string", nullable: true, minLength: 1, maxLength: 100 },
    },
  },
  response: {
    201: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            id: { type: "string" },
            workspaceId: { type: "string" },
            name: { type: "string" },
            provider: { type: "string" },
            externalId: { type: "string" },
            url: { type: "string" },
            createdAt: { type: "string" },
            updatedAt: { type: "string" },
          },
        },
      },
    },
  },
};

export const listRepositoriesSchema = {
  params: createRepositorySchema.params,
  response: {
    200: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            repositories: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  name: { type: "string" },
                  provider: { type: "string" },
                  externalId: { type: "string" },
                  url: { type: "string" },
                  projectId: { type: "string", nullable: true },
                  createdAt: { type: "string" },
                  lastDeliveryAt: { type: "string", nullable: true },
                  commitCount: { type: "integer" },
                  movesItems: { type: "boolean" },
                },
              },
            },
            canConnect: {
              type: "boolean",
              description:
                "Whether this server hands webhook secrets to accounts like the caller's. Demo accounts get none.",
            },
          },
        },
      },
    },
  },
};

export const removeRepositorySchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId", "repoId"],
    properties: {
      workspaceId: { type: "string" },
      repoId: { type: "string" },
    },
  },
  response: { 204: { type: "null" } },
};

export const updateRepositorySchema = {
  tags: ["Git"],
  summary: "Choose a repository's project, and whether its commits move items",
  description:
    "Commits that name no item show up on the status of the repository's project. With movesItems, the first commit that names an item starts it, and \"closes CR-42\" on the default branch finishes it. Items move in the name of the caller, for as long as they are an admin or owner.",
  params: removeRepositorySchema.params,
  body: {
    type: "object",
    additionalProperties: false,
    minProperties: 1,
    properties: {
      movesItems: { type: "boolean" },
      projectId: { type: "string", nullable: true, minLength: 1, maxLength: 100 },
    },
  },
  response: { 204: { type: "null" } },
};

export const fetchMissedCommitsSchema = {
  tags: ["Git"],
  summary: "Ask GitHub for commits and pull requests whose report never arrived",
  description:
    "Works for public repositories whose webhook GitHub has reached. Reads the commits of the default branch and the 50 pull requests that changed last, both from when the repository was connected.",
  params: removeRepositorySchema.params,
  response: {
    200: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            newCommits: { type: "integer" },
            /** New or changed ones that name an item. */
            pullRequests: { type: "integer" },
          },
        },
      },
    },
  },
};

export const ingestCommitSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId", "repoId"],
    properties: {
      workspaceId: { type: "string" },
      repoId: { type: "string" },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    required: ["externalId", "message", "authorName", "authorEmail", "committedAt", "url"],
    properties: {
      externalId: { type: "string", minLength: 1 },
      message: { type: "string", minLength: 1 },
      authorName: { type: "string", minLength: 1 },
      authorEmail: { type: "string", minLength: 1 },
      committedAt: { type: "string", minLength: 1 },
      url: { type: "string", maxLength: 500, pattern: "^https?://\\S+$" },
    },
  },
  response: {
    201: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            id: { type: "string" },
            workspaceId: { type: "string" },
            repositoryId: { type: "string" },
            externalId: { type: "string" },
            message: { type: "string" },
            authorName: { type: "string" },
            authorEmail: { type: "string" },
            committedAt: { type: "string" },
            url: { type: "string" },
            createdAt: { type: "string" },
            updatedAt: { type: "string" },
          },
        },
      },
    },
  },
};

export const getCommitTraceSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId", "commitId"],
    properties: {
      workspaceId: { type: "string" },
      commitId: { type: "string" },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            commit: {
              type: "object",
              properties: {
                id: { type: "string" },
                workspaceId: { type: "string" },
                repositoryId: { type: "string" },
                externalId: { type: "string" },
                message: { type: "string" },
                authorName: { type: "string" },
                authorEmail: { type: "string" },
                committedAt: { type: "string" },
                url: { type: "string" },
                createdAt: { type: "string" },
                updatedAt: { type: "string" },
              },
            },
            workItems: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  key: { type: "string" },
                  title: { type: "string" },
                  type: { type: "string" },
                  priority: { type: "string" },
                },
              },
            },
            adrs: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  title: { type: "string" },
                  status: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  },
};

export const getRepositoryWebhookSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId", "repoId"],
    properties: {
      workspaceId: { type: "string" },
      repoId: { type: "string" },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            path: { type: "string" },
            secret: { type: "string" },
          },
        },
      },
    },
  },
};

export const linkCommitToWorkItemSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId", "commitId"],
    properties: {
      workspaceId: { type: "string" },
      commitId: { type: "string" },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    required: ["workItemId"],
    properties: {
      workItemId: { type: "string", minLength: 1 },
    },
  },
  response: {
    201: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            commitId: { type: "string" },
            workItemId: { type: "string" },
            workspaceId: { type: "string" },
          },
        },
      },
    },
  },
};

export const linkCommitToAdrSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId", "commitId"],
    properties: {
      workspaceId: { type: "string" },
      commitId: { type: "string" },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    required: ["adrId"],
    properties: {
      adrId: { type: "string", minLength: 1 },
    },
  },
  response: {
    201: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            commitId: { type: "string" },
            adrId: { type: "string" },
            workspaceId: { type: "string" },
          },
        },
      },
    },
  },
};
