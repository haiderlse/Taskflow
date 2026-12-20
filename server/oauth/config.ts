/**
 * Sign-in for the remote connector is on only when the service is told both of
 * its public addresses. They come from the environment, never from a request's
 * Host header, which a caller can set to anything.
 */
export type OAuthConfig = {
  /** The API's public origin, and the authorization server's issuer: `https://taskflow-api.example.org`. */
  issuer: string;
  /** What a token is for: the connector's address, `<issuer>/mcp`. */
  resource: string;
  /** The web app's public origin, behind Ali's own login, where he approves an app. */
  webUrl: string;
  /** Redirect addresses allowed on top of the built-in ones. */
  extraRedirects: string[];
};

const origin = (name: string, raw: string): string => {
  const value = raw.trim().replace(/\/+$/, '');
  const url = URL.canParse(value) ? new URL(value) : null;
  const local = url !== null && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
  if (!url || url.origin !== value || !(url.protocol === 'https:' || (url.protocol === 'http:' && local))) {
    throw new Error(`${name} must be an https origin with no path, such as https://taskflow-api.example.org`);
  }
  return value;
};

export function oauthConfig(env: Record<string, string | undefined>): OAuthConfig | undefined {
  const api = env.TASKFLOW_PUBLIC_URL?.trim();
  const web = env.TASKFLOW_WEB_URL?.trim();
  if (!api && !web) return undefined;
  if (!api || !web) throw new Error('set both TASKFLOW_PUBLIC_URL and TASKFLOW_WEB_URL, or neither');
  const issuer = origin('TASKFLOW_PUBLIC_URL', api);
  const extraRedirects = (env.TASKFLOW_OAUTH_REDIRECTS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
  for (const uri of extraRedirects) {
    if (!URL.canParse(uri) || new URL(uri).protocol !== 'https:') throw new Error('TASKFLOW_OAUTH_REDIRECTS must be a comma-separated list of https addresses');
  }
  return { issuer, resource: `${issuer}/mcp`, webUrl: origin('TASKFLOW_WEB_URL', web), extraRedirects };
}
