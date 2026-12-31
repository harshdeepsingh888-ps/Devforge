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

export interface DemoDecision {
  author: string;
  title: string;
  context: string;
  decision: string;
  consequences: string;
  accepted: boolean;
  /** Keys of the items it explains. */
  items: readonly string[];
}

export interface DemoCommit {
  item: string;
  author: string;
  message: string;
  hoursAgo: number;
  build: "SUCCESS" | "FAILED";
  /** Only a successful build can be deployed. */
  deployments?: readonly {
    environment: "STAGING" | "PROD";
    hoursAgo: number;
  }[];
}

export const DEMO_DECISIONS: readonly DemoDecision[] = [
  {
    author: "marcus",
    title: "Keep checkout state in the URL",
    context: "Coupon codes and the chosen step vanish on refresh, because they live in component state.",
    decision: "Store the step and the coupon code in the URL, so a refresh or a shared link opens the same checkout.",
    consequences: "Nothing private may go in the URL. Card and address details stay out of it.",
    accepted: true,
    items: ["coupon", "guest"],
  },
  {
    author: "priya",
    title: "Send an idempotency key with every payment",
    context: "Two quick clicks on Pay, or a retry after a timeout, can charge a shopper twice.",
    decision: "Create one key per order and send it with each payment request. The provider then ignores repeats.",
    consequences: "The key has to be stored with the order, so a retry after a crash uses the same one.",
    accepted: true,
    items: ["double-charge", "retry"],
  },
  {
    author: "elena",
    title: "Use a hosted service for address autocomplete",
    context: "Building our own address data for every country we ship to is not realistic.",
    decision: "Call a hosted autocomplete service from the server, with plain text entry when it is down.",
    consequences: "It costs money per lookup, and the shopper's typing goes to a third party.",
    accepted: false,
    items: ["autocomplete"],
  },
];

export interface DemoPullRequest {
  item: string;
  author: string;
  number: number;
  title: string;
  openedHoursAgo: number;
  /** Absent while it is open. */
  mergedHoursAgo?: number;
}

export const DEMO_PULL_REQUESTS: readonly DemoPullRequest[] = [
  {
    item: "double-charge",
    author: "priya",
    number: 17,
    title: "Charge a card once, however often Pay is pressed",
    openedHoursAgo: 53,
    mergedHoursAgo: 49.5,
  },
  {
    item: "declined",
    author: "priya",
    number: 21,
    title: "Say why a card was declined",
    openedHoursAgo: 1.5,
  },
];

export const DEMO_COMMITS: readonly DemoCommit[] = [
  {
    item: "email-step",
    author: "marcus",
    message: "Add an email step before payment",
    hoursAgo: 98,
    build: "SUCCESS",
    deployments: [
      { environment: "STAGING", hoursAgo: 97 },
      { environment: "PROD", hoursAgo: 74 },
    ],
  },
  {
    item: "double-charge",
    author: "priya",
    message: "Send an idempotency key with each payment request",
    hoursAgo: 53,
    build: "FAILED",
  },
  {
    item: "double-charge",
    author: "priya",
    message: "Disable Pay while a request is in flight, and fix the retry test",
    hoursAgo: 50,
    build: "SUCCESS",
    deployments: [
      { environment: "STAGING", hoursAgo: 49 },
      { environment: "PROD", hoursAgo: 46 },
    ],
  },
  {
    item: "coupon",
    author: "marcus",
    message: "Keep the coupon code in the URL",
    hoursAgo: 7,
    build: "SUCCESS",
    deployments: [{ environment: "STAGING", hoursAgo: 6 }],
  },
  {
    item: "skip-account",
    author: "marcus",
    message: "Let a shopper pay without an account",
    hoursAgo: 4,
    build: "FAILED",
  },
  {
    item: "declined",
    author: "priya",
    message: "Say why a card was declined, in plain words",
    hoursAgo: 2,
    build: "SUCCESS",
  },
];
