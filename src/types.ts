/** Which text a rule's pattern runs on: the code as written, without comments, or without comments, strings and regex bodies. */
export type Scan = "raw" | "noComments" | "codeOnly";

/** Where code runs: the plugin's main thread, its UI iframe, or unknown (both rule sets apply). */
export type Role = "worker" | "ui" | "both";
