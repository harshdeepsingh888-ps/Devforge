import React from "react";

import { RepositoryList } from "../components/github/RepositoryList";
import type { Workspace } from "../types/api.types";

export const Github: React.FC<{ workspace: Workspace }> = ({ workspace }) => (
  <main className="flex min-h-0 min-w-0 flex-1 flex-col">
    <RepositoryList workspace={workspace} />
  </main>
);
