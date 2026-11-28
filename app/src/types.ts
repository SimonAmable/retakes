export type Bindings = {
  DB: D1Database;
  BUCKET: R2Bucket;
  ASSETS: Fetcher;
  BRAND_NAME: string;
  SELF_HOSTED: string;
  DEV_LOGIN?: string;
  OPERATOR_NAME?: string;
  CONTACT_EMAIL?: string;
  LEGAL_JURISDICTION?: string;
  // Sign-in. Each method turns on when its secrets are set.
  OWNER_PASSWORD?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ALLOWED_EMAILS?: string;
};

export type User = {
  id: string;
  handle: string;
  name: string | null;
  avatar_url: string | null;
  plan: string;
  storage_bytes: number;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: { user: User | null; auth: "session" | "token" | null };
};

export type ProjectRow = {
  id: string;
  owner_id: string;
  handle: string;
  avatar_url: string | null;
  slug: string;
  title: string;
  description: string | null;
  engine: string;
  visibility: "public" | "private";
  forked_from_version_id: string | null;
  fork_kind: string | null;
  head_version_id: string | null;
  version_count: number;
  fork_count: number;
  remix_count: number;
  created_at: number;
  updated_at: number;
};

export type VersionRow = {
  id: string;
  project_id: string;
  number: number;
  parent_number: number | null;
  message: string | null;
  prompt: string | null;
  agent: string | null;
  engine: string;
  manifest_key: string;
  file_count: number;
  source_bytes: number;
  render_hash: string | null;
  render_path: string | null;
  render_bytes: number | null;
  render_pruned: number;
  poster_hash: string | null;
  preview_hash: string | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  timeline_json: string | null;
  starred: number;
  pushed_by: string | null;
  created_at: number;
};

export type Manifest = Record<string, { h: string; s: number }>;
export type Scene = { id: string; file: string | null; start: number; duration: number };
