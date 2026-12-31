export class GitError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = this.constructor.name;
  }
}

export class CommitNotFoundError extends GitError {
  constructor(message = "Commit not found.") {
    super(message);
  }
}

export class RepositoryNotFoundError extends GitError {
  constructor(message = "Git repository not found.") {
    super(message);
  }
}

/** Chosen as the project of a repository, but not in this workspace. */
export class RepositoryProjectNotFoundError extends GitError {
  constructor(message = "This workspace has no such project.") {
    super(message);
  }
}

export class DuplicateRepositoryError extends GitError {
  constructor(message = "This repository is already connected.") {
    super(message);
  }
}

export class RepositoryInUseError extends GitError {
  constructor(
    message = "This repository has commits, so it cannot be removed.",
  ) {
    super(message);
  }
}

/** GitHub never reached it, so nobody has shown that the repository is theirs. */
export class RepositoryNotReachedError extends GitError {
  constructor(message = "Set up the webhook on GitHub first.") {
    super(message);
  }
}

export class RepositoryNotPublicError extends GitError {
  constructor(
    message = "GitHub does not show this repository to everyone. It may be private, renamed or deleted. Pushes still arrive through its webhook.",
  ) {
    super(message);
  }
}

export class GithubUnavailableError extends GitError {
  constructor(
    message = "GitHub could not be reached. Try again in a few minutes.",
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export class GitTenantMismatchError extends GitError {
  constructor(message = "Cannot link Git entities across different workspace tenants.") {
    super(message);
  }
}

export class DuplicateCommitError extends GitError {
  constructor(message = "Commit with this SHA already exists in the repository.") {
    super(message);
  }
}

export class DuplicateCommitLinkError extends GitError {
  constructor(message = "Commit is already linked to this entity.") {
    super(message);
  }
}
