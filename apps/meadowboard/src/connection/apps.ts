import type { Scope } from './agents.ts';
import { call } from './http.ts';

/** Installed apps (specs/apps.md). Listing is open to every member; the rest to admins. */

export interface InstalledApp {
  id: string;
  manifest_id: string;
  /** The app's name in the requested language; the manifest id when the app has none. */
  name?: string;
  version: string;
  granted_scopes: Scope[];
  installed_at: string;
  webhook: { url: string; enabled: boolean } | null;
  manifest_url: string;
  available_update: { version: string; added_scopes: Scope[] } | null;
  manifest_problem: string | null;
  /** The custom fields the installed manifest declares, in manifest order. */
  custom_fields: AppCustomField[];
  /** The manifest's locales; missing from older servers. */
  locales?: string[];
  /** The UI slots the installed manifest declares; missing from older servers. */
  ui?: AppUi;
}

/** A UI slot as the client loads it (the `AppUiSurface` schema). */
export interface AppUiSurface {
  mode: 'declarative' | 'iframe';
  /** Iframe slots only, resolved against the manifest's base URL. */
  url: string | null;
  size: 'small' | 'medium' | 'large';
  allow_same_origin: boolean;
}

/** The UI slots of an installed app (the `AppUi` schema). */
export interface AppUi {
  item_side_panel: AppUiSurface | null;
  item_actions: (AppUiSurface & { id: string; label_key: string; label: string })[];
  settings_page: AppUiSurface | null;
  attachment_source: {
    label_key: string;
    label: string;
    picker_url: string;
    /** Missing from older servers. */
    allow_same_origin?: boolean;
  } | null;
}

/** A custom field an app declares; its values live on `Item.custom_fields`. */
export interface AppCustomField {
  key: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'url' | 'enum';
  label_key: string;
  /** The label in the requested language; the key when the app has none. */
  label?: string;
  options?: { value: string; label_key: string; label?: string }[];
}

/** An iframe slot or attachment source of a manifest, as far as the install form needs it. */
interface ManifestSlot {
  allow_same_origin?: boolean;
}

/** The parts of a manifest (the `AppManifest` schema) the install form shows. */
export interface ManifestPreview {
  manifest: {
    id: string;
    version: string;
    license: string;
    publisher: { name: string; url: string };
    scopes: Scope[];
    webhook?: { url: string };
    /** Prefixes the names of the app's MCP tools; set when it has tools. */
    mcp_tool_prefix?: string;
    mcp_tools?: { name: string }[];
    base_url: string;
    ui?: {
      item_side_panel?: ManifestSlot;
      item_actions?: ManifestSlot[];
      settings_page?: ManifestSlot;
      attachment_source?: ManifestSlot;
    };
  };
  installed_app_id: string | null;
}

export interface AppInstallation {
  app_id: string;
  webhook_secret: { secret: string };
  oauth_client: { client_id: string; client_secret: string };
}

/** An answer, or the problem's reason key (`problem.unreachable` without a server). */
export type { Answer } from './http.ts';

/** Installed apps, with names and field labels in `locale` where the apps have them. */
export async function listApps(
  fetchFn: typeof fetch = fetch,
  locale?: string,
): Promise<InstalledApp[] | undefined> {
  const answer = await call<{ apps: InstalledApp[] }>('GET', '/apps', undefined, fetchFn, {
    locale,
  });
  return answer.kind === 'ok' ? answer.value.apps : undefined;
}

/** A tool an installed app gives agents over MCP (the `AppTool` schema). */
export interface AppTool {
  /** The name agents call it by: `<mcp_tool_prefix>__<tool>`. */
  name: string;
  app_id: string;
  /** The tool's name in the app's manifest. */
  tool: string;
  /** What the tool does, in `locale` where the app has it; the tool name otherwise. */
  description: string;
  input_schema: Record<string, unknown>;
}

/**
 * The tools installed apps give agents, with descriptions in `locale` where the apps have them.
 * Only apps whose access the caller fully holds are listed.
 */
export async function listAppTools(
  fetchFn: typeof fetch = fetch,
  locale?: string,
): Promise<AppTool[] | undefined> {
  const answer = await call<{ tools: AppTool[] }>('GET', '/app-tools', undefined, fetchFn, {
    locale,
  });
  return answer.kind === 'ok' ? answer.value.tools : undefined;
}

export const previewManifest = (manifestUrl: string, fetchFn: typeof fetch = fetch) =>
  call<ManifestPreview>('POST', '/apps/manifest-preview', { manifest_url: manifestUrl }, fetchFn);

export const installApp = (
  manifestUrl: string,
  grantedScopes: Scope[],
  fetchFn: typeof fetch = fetch,
) =>
  call<AppInstallation>(
    'POST',
    '/apps',
    { manifest_url: manifestUrl, granted_scopes: grantedScopes },
    fetchFn,
  );

/**
 * Fetches the app's manifest again and applies a new version. With `grantedScopes`, also
 * grants those scopes, which applies an update that needed them.
 */
export const updateApp = (appId: string, grantedScopes?: Scope[], fetchFn: typeof fetch = fetch) =>
  call<InstalledApp>(
    'POST',
    `/apps/${encodeURIComponent(appId)}/update`,
    grantedScopes ? { granted_scopes: grantedScopes } : {},
    fetchFn,
  );

export const uninstallApp = (appId: string, fetchFn: typeof fetch = fetch) =>
  call<undefined>('DELETE', `/apps/${encodeURIComponent(appId)}`, undefined, fetchFn);

export interface WebhookSecret {
  secret: string;
  previous_secret_expires_at?: string | null;
}

/**
 * Creates a new signing secret for the app's webhook. The previous one stays valid for
 * `previousSecretTtlSeconds` (0 revokes it at once), while deliveries carry both signatures.
 */
export const rotateWebhookSecret = (
  appId: string,
  previousSecretTtlSeconds: number,
  fetchFn: typeof fetch = fetch,
) =>
  call<WebhookSecret>(
    'POST',
    `/apps/${encodeURIComponent(appId)}/webhook/secret`,
    { previous_secret_ttl_seconds: previousSecretTtlSeconds },
    fetchFn,
  );

/** Resumes webhook deliveries that were paused after failures. */
export const enableWebhook = (appId: string, fetchFn: typeof fetch = fetch) =>
  call<undefined>('POST', `/apps/${encodeURIComponent(appId)}/webhook/enable`, undefined, fetchFn);

/** What to call an app: its name, or its manifest id when it has none. */
export const appName = (app: Pick<InstalledApp, 'name' | 'manifest_id'>) =>
  app.name?.trim() || app.manifest_id;

/** One node of an app's declarative UI, as the server cleaned it (the `AppUiNode` schema). */
export interface AppUiNode {
  type: 'card' | 'field' | 'text' | 'list' | 'button' | 'link' | 'badge' | 'divider';
  title?: string;
  label?: string;
  value?: string;
  text?: string;
  href?: string;
  action?: string;
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
  children?: AppUiNode[];
}

/** Which declarative slot to render (the `AppUiRenderRequest` schema). */
export type AppUiRenderRequest =
  | { slot: 'item_side_panel'; item_id: string; action?: string }
  | { slot: 'item_action'; action_id: string; item_id: string; action?: string }
  | { slot: 'settings_page'; action?: string };

/** Asks the server to render an app's declarative slot, after a button press when `action` is set. */
export const renderAppUi = (
  appId: string,
  request: AppUiRenderRequest,
  locale?: string,
  fetchFn: typeof fetch = fetch,
) =>
  call<{ tree: AppUiNode }>('POST', `/apps/${encodeURIComponent(appId)}/ui`, request, fetchFn, {
    locale,
  });
