import React from "react";

/** A heading with a ruled list under it. Its children are `li`s. */
export const ListSection: React.FC<{
  title: string;
  hint?: string | false;
  children: React.ReactNode;
}> = ({ title, hint, children }) => (
  <section>
    <h2 className="font-display text-base">{title}</h2>
    {hint && <p className="mt-0.5 text-[13px] text-ink-muted">{hint}</p>}
    <ul className="mt-2 divide-y divide-line border-y border-line">{children}</ul>
  </section>
);
