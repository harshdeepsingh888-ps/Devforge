import React from "react";

import { tooLongMessage } from "../../services/text-limits";

/** Under a field whose text does not fit. Nothing while it does. */
export const TooLong: React.FC<{ text: string; limit: number }> = ({ text, limit }) => {
  const message = tooLongMessage(text, limit);
  return (
    // Always there, so that a screen reader announces the text when it appears.
    <span role="status" className={message ? "mt-1.5 block text-[13px] text-danger" : "sr-only"}>
      {message}
    </span>
  );
};
