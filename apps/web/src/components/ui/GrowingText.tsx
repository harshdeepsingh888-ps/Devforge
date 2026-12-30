import React from "react";

/**
 * A text field as tall as what is in it. An invisible copy of the text takes
 * the space and the field lies over it, so it also grows when the panel is
 * resized, without measuring anything.
 */
export const GrowingText: React.FC<
  React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
    value: string;
    /** Lies over the field, which can be reached through it. */
    children?: React.ReactNode;
  }
> = ({ value, className = "", children, ...rest }) => (
  <span className="grid">
    <textarea
      rows={1}
      value={value}
      {...rest}
      className={`peer resize-none overflow-hidden [grid-area:1/1] ${className}`}
    />
    <span
      aria-hidden="true"
      className={`invisible whitespace-pre-wrap [grid-area:1/1] [overflow-wrap:anywhere] ${className}`}
    >
      {value}{" "}
    </span>
    {children}
  </span>
);
