import type {
  WorkItemPriority,
  WorkItemType,
} from "../work-management/work-management.types.js";
import type { WorkspaceRole } from "../workspaces/workspace.types.js";

/**
 * What a visitor finds in a fresh demo workspace. All of it is made up: a
 * fictional team working on a fictional shop's checkout. It is data, not logic,
 * so changing the story never touches the service.
 *
 * Kept small on purpose. Every item is several database writes, and the visitor
 * waits for all of them behind one click.
 */

export type DemoStateName = "Backlog" | "In Progress" | "Done";

export interface DemoPerson {
  key: string;
  displayName: string;
  /** The visitor is always the workspace owner; teammates get these roles. */
  role: Exclude<WorkspaceRole, "OWNER">;
}

export interface DemoItem {
  key: string;
  type: WorkItemType;
  title: string;
  description?: string;
  priority: WorkItemPriority;
  storyPoints?: number;
  /** Key of the parent item, which must come earlier in the list. */
  parent?: string;
  /** Key of the person it is assigned to; omitted means unassigned. */
  assignee?: string;
  /** Where it ends up; items are created in Backlog and moved from there. */
  state: DemoStateName;
  /** Who moves it, so the history names a teammate. Defaults to the assignee. */
  movedBy?: string;
}

export interface DemoComment {
  item: string;
  author: string;
  content: string;
}

export const DEMO_VISITOR_NAME = "You (demo visitor)";

export const DEMO_WORKSPACE_NAME = "Northwind Shop";

export const DEMO_PROJECT = {
  name: "Checkout Revamp",
  key: "CHK",
  description:
    "Make paying faster and less fragile: guest checkout, saved addresses and safer retries.",
} as const;

export const DEMO_PEOPLE: readonly DemoPerson[] = [
  { key: "priya", displayName: "Priya Nair", role: "ADMIN" },
  { key: "marcus", displayName: "Marcus Kim", role: "DEVELOPER" },
  { key: "elena", displayName: "Elena Rossi", role: "DEVELOPER" },
];

export const DEMO_ITEMS: readonly DemoItem[] = [
  {
    key: "faster",
    type: "EPIC",
    title: "Faster, simpler checkout",
    description: "Cut the steps between the basket and a paid order.",
    priority: "HIGH",
    state: "In Progress",
    movedBy: "priya",
  },
  {
    key: "reliable",
    type: "EPIC",
    title: "Payments that fail gracefully",
    description: "A declined or timed-out payment should never lose the basket.",
    priority: "MEDIUM",
    state: "Backlog",
  },
  {
    key: "guest",
    type: "FEATURE",
    title: "Guest checkout",
    description: "Let a shopper pay with just an email address.",
    priority: "HIGH",
    parent: "faster",
    assignee: "marcus",
    state: "In Progress",
  },
  {
    key: "addresses",
    type: "FEATURE",
    title: "Saved addresses",
    priority: "MEDIUM",
    parent: "faster",
    assignee: "elena",
    state: "Backlog",
  },
  {
    key: "retry",
    type: "FEATURE",
    title: "Retry a failed payment",
    priority: "HIGH",
    parent: "reliable",
    assignee: "priya",
    state: "Backlog",
  },
  {
    key: "email-step",
    type: "TASK",
    title: "Add an email step to the checkout form",
    priority: "HIGH",
    storyPoints: 3,
    parent: "guest",
    assignee: "marcus",
    state: "Done",
  },
  {
    key: "skip-account",
    type: "TASK",
    title: "Skip account creation when paying as a guest",
    priority: "HIGH",
    storyPoints: 5,
    parent: "guest",
    assignee: "marcus",
    state: "In Progress",
  },
  {
    key: "receipt",
    type: "TASK",
    title: "Email the receipt to guests",
    priority: "MEDIUM",
    storyPoints: 2,
    parent: "guest",
    assignee: "elena",
    state: "Backlog",
  },
  {
    key: "declined",
    type: "TASK",
    title: "Show a clear message when a card is declined",
    priority: "MEDIUM",
    storyPoints: 3,
    parent: "retry",
    assignee: "priya",
    state: "In Progress",
  },
  {
    key: "autocomplete",
    type: "TASK",
    title: "Address autocomplete",
    priority: "LOW",
    storyPoints: 8,
    parent: "addresses",
    assignee: "elena",
    state: "Backlog",
  },
  {
    key: "coupon",
    type: "BUG",
    title: "Coupon code is cleared when the page is refreshed",
    description: "Enter a code, refresh, and the discount is gone.",
    priority: "URGENT",
    storyPoints: 2,
    parent: "guest",
    assignee: "marcus",
    state: "In Progress",
  },
  {
    key: "double-charge",
    type: "BUG",
    title: "Double-clicking Pay can submit the order twice",
    priority: "URGENT",
    storyPoints: 3,
    parent: "reliable",
    assignee: "priya",
    state: "Done",
  },
];

export const DEMO_COMMENTS: readonly DemoComment[] = [
  {
    item: "coupon",
    author: "elena",
    content: "I can reproduce this on mobile Safari too.",
  },
  {
    item: "coupon",
    author: "marcus",
    content: "The code lives in component state. Moving it to the URL so a refresh keeps it.",
  },
  {
    item: "skip-account",
    author: "priya",
    content: "Please keep the account option visible after payment, so guests can still sign up.",
  },
  {
    item: "double-charge",
    author: "priya",
    content: "Fixed by disabling the button while the payment request is in flight. Shipped.",
  },
];
