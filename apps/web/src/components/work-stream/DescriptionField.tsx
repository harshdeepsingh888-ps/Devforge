import React from "react";

import { hasMarks, setTick } from "../../services/formatted-text";
import { splitText } from "../../services/text-links";
import { FormattedText } from "../ui/FormattedText";
import { GrowingText } from "../ui/GrowingText";

const LOOK = "field-quiet -mx-2 min-h-10 px-2 py-1.5 leading-relaxed";

/**
 * The description, always ready to be written in. Until somebody does, it is shown with
 * its lists and links, and its boxes can be ticked. A click anywhere else goes through
 * to the field.
 *
 * The field stays as tall as the text needs in either form. Were it to change when it is
 * left, whatever is clicked below would move away under the click.
 */
export const DescriptionField: React.FC<{
  text: string;
  canEdit: boolean;
  onChange: (text: string) => void;
  onSave: () => void;
  label?: string;
  placeholder?: string;
}> = ({
  text,
  canEdit,
  onChange,
  onSave,
  label = "Description",
  placeholder = "Add a description. A line with - [ ] is a checkbox.",
}) => {
  const isShaped = hasMarks(text) || splitText(text).some(({ kind }) => kind !== "text");

  return (
    <GrowingText
      aria-label={label}
      placeholder={placeholder}
      value={text}
      disabled={!canEdit}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onSave}
      className={`${LOOK} ${isShaped ? "text-transparent !transition-none focus:text-ink" : ""}`}
    >
      {isShaped && (
        // Only see-through while writing: hidden links could not be reached with Tab.
        <FormattedText
          text={text}
          isCopy
          onTick={
            canEdit
              ? (at, isDone) => {
                  onChange(setTick(text, at, isDone));
                  onSave();
                }
              : undefined
          }
          className={`${LOOK} pointer-events-none [grid-area:1/1] peer-focus:opacity-0 [&_a]:pointer-events-auto [&_label]:pointer-events-auto peer-focus:[&_a]:pointer-events-none peer-focus:[&_label]:pointer-events-none`}
        />
      )}
    </GrowingText>
  );
};
