import React from "react";

import { splitText } from "../../services/text-links";
import { LinkedText } from "./LinkedText";

/**
 * A text field as tall as what is in it. An invisible copy of the text takes
 * the space and the field lies over it, so it also grows when the panel is
 * resized, without measuring anything.
 *
 * With `hasLinks` the copy is what one sees until the field is being written in,
 * and its links can be opened. A click anywhere else goes through to the field.
 */
export const GrowingText: React.FC<
  React.TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; hasLinks?: boolean }
> = ({ value, hasLinks = false, className = "", ...rest }) => {
  const showsLinks = hasLinks && splitText(value).some(({ kind }) => kind !== "text");

  return (
    <span className="grid">
      <textarea
        rows={1}
        value={value}
        {...rest}
        className={`peer resize-none overflow-hidden [grid-area:1/1] ${
          showsLinks ? "text-transparent !transition-none focus:text-ink" : ""
        } ${className}`}
      />
      {showsLinks ? (
        // Only see-through while writing: hidden links could not be reached with Tab.
        <span
          className={`pointer-events-none whitespace-pre-wrap [grid-area:1/1] [overflow-wrap:anywhere] peer-focus:opacity-0 [&_a]:pointer-events-auto peer-focus:[&_a]:pointer-events-none ${className}`}
        >
          <LinkedText text={value} isCopy />{" "}
        </span>
      ) : (
        <span
          aria-hidden="true"
          className={`invisible whitespace-pre-wrap [grid-area:1/1] [overflow-wrap:anywhere] ${className}`}
        >
          {value}{" "}
        </span>
      )}
    </span>
  );
};
