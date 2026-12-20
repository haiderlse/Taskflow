import { describe, it, expect } from 'vitest';
import { oauthConfig } from '../config';
import { redirectAllowed, redirectHost, redirectMatches } from '../redirects';

describe('oauthConfig', () => {
  it('is off when neither address is set', () => {
    expect(oauthConfig({})).toBeUndefined();
  });

  it('needs both addresses', () => {
    expect(() => oauthConfig({ TASKFLOW_PUBLIC_URL: 'https://api.example.org' })).toThrow(/both/);
    expect(() => oauthConfig({ TASKFLOW_WEB_URL: 'https://app.example.org' })).toThrow(/both/);
  });

  it('builds the issuer and the resource, trimming a trailing slash', () => {
    expect(oauthConfig({ TASKFLOW_PUBLIC_URL: 'https://api.example.org/', TASKFLOW_WEB_URL: 'https://app.example.org', TASKFLOW_OAUTH_REDIRECTS: ' https://x.example/cb , ' })).toEqual({
      issuer: 'https://api.example.org',
      resource: 'https://api.example.org/mcp',
      webUrl: 'https://app.example.org',
      extraRedirects: ['https://x.example/cb'],
    });
  });

  it('refuses plain http beyond this machine, a path, and a non-https extra redirect', () => {
    const web = 'https://app.example.org';
    expect(() => oauthConfig({ TASKFLOW_PUBLIC_URL: 'http://api.example.org', TASKFLOW_WEB_URL: web })).toThrow(/https origin/);
    expect(() => oauthConfig({ TASKFLOW_PUBLIC_URL: 'https://api.example.org/x', TASKFLOW_WEB_URL: web })).toThrow(/https origin/);
    expect(() => oauthConfig({ TASKFLOW_PUBLIC_URL: 'not a url', TASKFLOW_WEB_URL: web })).toThrow(/https origin/);
    expect(() => oauthConfig({ TASKFLOW_PUBLIC_URL: 'https://api.example.org', TASKFLOW_WEB_URL: web, TASKFLOW_OAUTH_REDIRECTS: 'http://x.example/cb' })).toThrow(/https/);
    expect(oauthConfig({ TASKFLOW_PUBLIC_URL: 'http://127.0.0.1:4177', TASKFLOW_WEB_URL: 'http://localhost:3170' })?.issuer).toBe('http://127.0.0.1:4177');
  });
});

describe('redirect addresses', () => {
  it('allows the hosted assistants and this computer, and nothing else', () => {
    for (const uri of [
      'https://claude.ai/api/mcp/auth_callback',
      'https://chatgpt.com/connector_platform_oauth_redirect',
      'https://chatgpt.com/connector/oauth/abc_123-X',
      'http://localhost:3118/callback',
      'http://127.0.0.1/callback',
    ]) expect([uri, redirectAllowed(uri)]).toEqual([uri, true]);
    for (const uri of [
      'https://evil.example/cb',
      'https://claude.ai.evil.example/api/mcp/auth_callback',
      'https://claude.ai/api/mcp/auth_callback/../x',
      'https://claude.ai/api/mcp/auth_callback?x=1',
      'https://chatgpt.com/connector/oauth/a/b',
      'https://chatgpt.com/connector/oauth/a?next=https://evil.example',
      'http://localhost.evil.example/callback',
      'http://localhost:3118@evil.example/callback',
      'http://192.168.1.5/callback',
      'http://localhost:99999/callback',
      'https://claude.ai/api/mcp/auth_callback#frag',
      'javascript:alert(1)',
      `http://localhost/${'a'.repeat(400)}`,
    ]) expect([uri, redirectAllowed(uri)]).toEqual([uri, false]);
    expect(redirectAllowed('https://x.example/cb', ['https://x.example/cb'])).toBe(true);
  });

  it('matches exactly, except for the port of an address on this computer', () => {
    const registered = ['https://claude.ai/api/mcp/auth_callback', 'http://localhost/callback'];
    expect(redirectMatches(registered, 'https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(redirectMatches(registered, 'http://localhost:51234/callback')).toBe(true);
    expect(redirectMatches(registered, 'http://localhost:51234/other')).toBe(false);
    expect(redirectMatches(registered, 'http://127.0.0.1:51234/callback')).toBe(false);
    expect(redirectMatches(registered, 'https://chatgpt.com/connector_platform_oauth_redirect')).toBe(false);
  });

  it('names the host Ali is shown', () => {
    expect(redirectHost('https://claude.ai/api/mcp/auth_callback')).toBe('claude.ai');
    expect(redirectHost('http://localhost:3118/callback')).toMatch(/this computer/);
  });
});
