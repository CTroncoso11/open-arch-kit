const HASHED = `encode(sha256(convert_to(token, 'UTF8')), 'hex')`;
/** Session tokens are stored as their sha256 hex (64 characters); raw tokens are 43. */
const RAW_TOKEN = 'length(token) <> 64';

/**
 * Idempotent DDL matching schema.ts; one statement per entry because PGlite's query() takes a single statement.
 * The CREATE statements make a new database; the ALTER/UPDATE ones bring an older one up to date and do nothing after.
 */
export const DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id text PRIMARY KEY,
    kind text NOT NULL,
    name text NOT NULL,
    email text,
    avatar text,
    google_id text UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    guest_user_id text REFERENCES users(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS documents (
    id text PRIMARY KEY,
    owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title text NOT NULL,
    format text NOT NULL,
    kind text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS documents_owner_idx ON documents(owner_id)`,
  `CREATE TABLE IF NOT EXISTS share_links (
    token text PRIMARY KEY,
    doc_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    role text NOT NULL,
    created_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS share_links_doc_idx ON share_links(doc_id)`,
  `CREATE TABLE IF NOT EXISTS session_access (
    token text NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,
    doc_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    role text NOT NULL,
    link_token text NOT NULL REFERENCES share_links(token) ON DELETE CASCADE,
    PRIMARY KEY (token, doc_id, link_token)
  )`,
  `CREATE TABLE IF NOT EXISTS doc_updates (
    doc_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    seq integer NOT NULL,
    update bytea NOT NULL,
    user_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (doc_id, seq)
  )`,
  `CREATE TABLE IF NOT EXISTS doc_snapshots (
    doc_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    upto_seq integer NOT NULL,
    state bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (doc_id, upto_seq)
  )`,
  `CREATE TABLE IF NOT EXISTS versions (
    id text PRIMARY KEY,
    doc_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    name text NOT NULL,
    auto boolean NOT NULL,
    state bytea NOT NULL,
    user_id text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS versions_doc_created_idx ON versions(doc_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS api_tokens (
    id text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name text NOT NULL,
    token_hash text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS api_tokens_user_idx ON api_tokens(user_id)`,
  `CREATE TABLE IF NOT EXISTS teams (
    id text PRIMARY KEY,
    name text NOT NULL,
    created_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS team_members (
    team_id text NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role text NOT NULL,
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (team_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS team_members_user_idx ON team_members(user_id)`,
  `CREATE TABLE IF NOT EXISTS invites (
    id text PRIMARY KEY,
    token_hash text NOT NULL UNIQUE,
    team_id text NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    role text NOT NULL,
    created_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS invites_team_idx ON invites(team_id)`,
  `CREATE TABLE IF NOT EXISTS connections (
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider text NOT NULL,
    workspace text,
    secret text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, provider)
  )`,
  `CREATE TABLE IF NOT EXISTS oauth_clients (
    id text PRIMARY KEY,
    name text NOT NULL,
    redirect_uris text[] NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    used_at timestamptz
  )`,
  `CREATE TABLE IF NOT EXISTS oauth_grants (
    id text PRIMARY KEY REFERENCES api_tokens(id) ON DELETE CASCADE,
    client_id text NOT NULL,
    app text NOT NULL,
    resource text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS oauth_tokens (
    hash text PRIMARY KEY,
    grant_id text NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
    kind text NOT NULL,
    expires_at timestamptz NOT NULL,
    used_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS oauth_tokens_grant_idx ON oauth_tokens(grant_id)`,
  `CREATE TABLE IF NOT EXISTS package_owners (
    owner text PRIMARY KEY,
    user_id text UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS packages (
    owner text NOT NULL,
    name text NOT NULL,
    owner_user_id text REFERENCES users(id) ON DELETE SET NULL,
    title text NOT NULL,
    description text NOT NULL,
    author text NOT NULL,
    license text NOT NULL,
    level text NOT NULL,
    team_id text REFERENCES teams(id) ON DELETE SET NULL,
    kinds text[] NOT NULL DEFAULT '{}',
    latest_version integer NOT NULL,
    likes integer NOT NULL DEFAULT 0,
    uses integer NOT NULL DEFAULT 0,
    hidden boolean NOT NULL DEFAULT false,
    hidden_reason text,
    answer text,
    search text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    removed_at timestamptz,
    PRIMARY KEY (owner, name)
  )`,
  `CREATE INDEX IF NOT EXISTS packages_owner_user_idx ON packages(owner_user_id)`,
  `CREATE INDEX IF NOT EXISTS packages_team_idx ON packages(team_id)`,
  `CREATE INDEX IF NOT EXISTS packages_list_idx ON packages(level, hidden)`,
  `CREATE TABLE IF NOT EXISTS package_versions (
    owner text NOT NULL,
    name text NOT NULL,
    version integer NOT NULL,
    text text NOT NULL,
    notes text NOT NULL,
    based_on text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner, name, version),
    CONSTRAINT package_versions_package_fk FOREIGN KEY (owner, name) REFERENCES packages(owner, name) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS package_likes (
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    owner text NOT NULL,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, owner, name),
    CONSTRAINT package_likes_package_fk FOREIGN KEY (owner, name) REFERENCES packages(owner, name) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS package_likes_package_idx ON package_likes(owner, name)`,
  `CREATE TABLE IF NOT EXISTS package_favourites (
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    owner text NOT NULL,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, owner, name),
    CONSTRAINT package_favourites_package_fk FOREIGN KEY (owner, name) REFERENCES packages(owner, name) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS package_favourites_package_idx ON package_favourites(owner, name)`,
  `CREATE TABLE IF NOT EXISTS package_reports (
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    owner text NOT NULL,
    name text NOT NULL,
    reason text NOT NULL,
    text text NOT NULL,
    settled boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, owner, name),
    CONSTRAINT package_reports_package_fk FOREIGN KEY (owner, name) REFERENCES packages(owner, name) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS package_reports_package_idx ON package_reports(owner, name)`,
  `CREATE TABLE IF NOT EXISTS package_blocks (
    owner text PRIMARY KEY,
    blocked_by text REFERENCES users(id) ON DELETE SET NULL,
    reason text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS package_uses (
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    owner text NOT NULL,
    name text NOT NULL,
    day text NOT NULL,
    PRIMARY KEY (user_id, owner, name, day),
    CONSTRAINT package_uses_package_fk FOREIGN KEY (owner, name) REFERENCES packages(owner, name) ON DELETE CASCADE
  )`,

  `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS guest_user_id text REFERENCES users(id) ON DELETE SET NULL`,
  `INSERT INTO sessions (token, user_id, created_at, expires_at, guest_user_id)
    SELECT ${HASHED}, user_id, created_at, expires_at, guest_user_id FROM sessions WHERE ${RAW_TOKEN}
    ON CONFLICT (token) DO NOTHING`,
  `UPDATE session_access SET token = ${HASHED} WHERE ${RAW_TOKEN}`,
  `DELETE FROM sessions WHERE ${RAW_TOKEN}`,
  `ALTER TABLE session_access ADD COLUMN IF NOT EXISTS link_token text REFERENCES share_links(token) ON DELETE CASCADE`,
  `UPDATE session_access a SET link_token = (
    SELECT l.token FROM share_links l WHERE l.doc_id = a.doc_id AND l.role = a.role ORDER BY l.created_at DESC LIMIT 1
  ) WHERE a.link_token IS NULL`,
  `DELETE FROM session_access WHERE link_token IS NULL`,
  `ALTER TABLE session_access ALTER COLUMN link_token SET NOT NULL`,
  `DO $$ BEGIN
    IF (SELECT count(*) FROM information_schema.key_column_usage WHERE table_schema = current_schema() AND table_name = 'session_access' AND constraint_name = 'session_access_pkey') = 2 THEN
      ALTER TABLE session_access DROP CONSTRAINT session_access_pkey;
      ALTER TABLE session_access ADD PRIMARY KEY (token, doc_id, link_token);
    END IF;
  END $$`,
  `ALTER TABLE versions DROP COLUMN IF EXISTS content`,
  `DROP INDEX IF EXISTS versions_doc_idx`,
  `ALTER TABLE documents ADD COLUMN IF NOT EXISTS team_id text REFERENCES teams(id) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS documents_team_idx ON documents(team_id)`,
  `UPDATE documents SET format = 'oak' WHERE format = 'dk'`,
  `ALTER TABLE share_links ADD COLUMN IF NOT EXISTS sites text[]`,
  `CREATE UNIQUE INDEX IF NOT EXISTS share_links_connector_idx ON share_links(doc_id) WHERE sites IS NOT NULL`,
  `ALTER TABLE oauth_tokens ADD COLUMN IF NOT EXISTS seed text`,
  `ALTER TABLE oauth_tokens ADD COLUMN IF NOT EXISTS parent text`,
  `CREATE INDEX IF NOT EXISTS oauth_tokens_parent_idx ON oauth_tokens(parent)`,

  `CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS sessions_guest_idx ON sessions(guest_user_id) WHERE guest_user_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions(expires_at)`,
  `CREATE INDEX IF NOT EXISTS session_access_doc_idx ON session_access(doc_id)`,
  `CREATE INDEX IF NOT EXISTS session_access_link_idx ON session_access(link_token)`,
  `CREATE INDEX IF NOT EXISTS documents_expires_idx ON documents(expires_at) WHERE expires_at IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS share_links_expires_idx ON share_links(expires_at) WHERE expires_at IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS oauth_tokens_expires_idx ON oauth_tokens(expires_at)`,
  `CREATE INDEX IF NOT EXISTS oauth_grants_client_idx ON oauth_grants(client_id)`,
  `CREATE INDEX IF NOT EXISTS oauth_clients_unused_idx ON oauth_clients(created_at) WHERE used_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS packages_by_likes_idx ON packages((likes::float8) DESC, owner, name) WHERE level = 'public' AND NOT hidden AND removed_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS packages_by_uses_idx ON packages((uses::float8) DESC, owner, name) WHERE level = 'public' AND NOT hidden AND removed_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS packages_by_newest_idx ON packages((floor(extract(epoch from updated_at at time zone 'UTC') * 1000)::float8) DESC, owner, name) WHERE level = 'public' AND NOT hidden AND removed_at IS NULL`,

  `ALTER TABLE package_versions ADD COLUMN IF NOT EXISTS is_anonymous boolean NOT NULL DEFAULT false`,
  /** Reports used to hide the packages of Oak too. A reviewer always leaves a reason, so those stay as they were left. */
  `UPDATE packages SET hidden = false WHERE owner = 'oak' AND hidden AND hidden_reason IS NULL`,

  /** Without NOT NULL nor a default: a server of before may still write while this one starts. The update stops nobody who reads. */
  `ALTER TABLE package_versions ADD COLUMN IF NOT EXISTS bytes integer`,
  `UPDATE package_versions SET bytes = octet_length(text) WHERE bytes IS NULL`,
  /** The keys themselves are made at startup, by `giveMissingKeys`. */
  `ALTER TABLE packages ADD COLUMN IF NOT EXISTS link_key text`,
  `ALTER TABLE package_favourites ADD COLUMN IF NOT EXISTS link_key text`,
];
