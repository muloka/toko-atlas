// The API index the build writes to data/api-index.json.

export interface Overload {
  /** The declaration's source text, whitespace collapsed. */
  text: string;
  doc?: string;
  deprecated?: true;
  /** Its @deprecated text says it will throw when the manifest has "documentAccess": "dynamic-page". */
  throwsUnderDynamicPage?: true;
}

export interface NoteRef {
  /** The note file, such as notes/variables-and-tokens.md. */
  note: string;
  /** The GitHub anchor of its ### entry. */
  entry: string;
  /**
   * The types the entry's APIs line named this member on, when the member is declared elsewhere: `ComponentNode` for
   * `ComponentNode.remove`, stored on `BaseNodeMixin.remove`.
   */
  on?: string[];
}

export interface Decl {
  kind: "method" | "property";
  signatures: Overload[];
  doc: string;
  /** Set only when every overload is deprecated. */
  deprecated?: true;
  readonly?: true;
  /** A property whose type is a plain type name, such as variables: VariablesAPI. */
  typeRef?: string;
  /** Its doc says to call loadAllPagesAsync first under "documentAccess": "dynamic-page" (on every overload). */
  needsLoadAllPages?: true;
  /** Set only when every overload will throw under "documentAccess": "dynamic-page". */
  throwsUnderDynamicPage?: true;
  /** For a deprecated member, the first {@link} of its @deprecated text, as Owner.member. */
  replacement?: string;
  notes?: NoteRef[];
  /** Guide page slugs, typings links first, then GUIDE_MAP matches; at most 3. */
  guides?: string[];
}

export type TypeInfo =
  | {
      kind: "interface";
      doc: string;
      deprecated?: true;
      extends: string[];
      /** Every member, inherited ones included, mapped to the type that declares it. */
      members: Record<string, string>;
      notes?: NoteRef[];
    }
  | { kind: "type"; doc: string; deprecated?: true; definition?: string; notes?: NoteRef[] };

export interface NoteEntry extends NoteRef {
  /** The heading text, as written. */
  title: string;
  body: string;
  /** The entry's `- **APIs:**` line: the names it lists, or "none". Absent when the entry has no such line. */
  apis?: string[] | "none";
}

export interface ApiIndex {
  meta: { typings: string; fieldNotes: { tag: string; commit: string } };
  globals: { figma: "PluginAPI" };
  types: Record<string, TypeInfo>;
  /** "Owner.member" → declaration. */
  decls: Record<string, Decl>;
  notes: NoteEntry[];
}

/** obj[key] if obj has it as its own property (index maps come from JSON, so "constructor" isn't a member). */
export function own<T>(obj: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}
