import { describe, it, expect } from 'vitest';
import { proxyHeaders } from '../config';

describe('what the web app’s proxy tells the API about a request', () => {
  it('passes on the address the request was sent to, replacing whatever the sender claimed', () => {
    expect(proxyHeaders('localhost:3000', undefined)).toEqual({ 'x-forwarded-host': 'localhost:3000', 'x-taskflow-public': null });
  });

  it('marks a request that arrived under the public hostname, in any case and with a port', () => {
    for (const host of ['taskflow.example.org', 'Taskflow.Example.org', 'taskflow.example.org:443']) {
      expect(proxyHeaders(host, ['taskflow.example.org'])).toEqual({ 'x-forwarded-host': host, 'x-taskflow-public': '1' });
    }
  });

  it('never lets through a mark the sender put on a request that is not public', () => {
    expect(proxyHeaders('127.0.0.1:3170', ['taskflow.example.org'])['x-taskflow-public']).toBeNull();
    expect(proxyHeaders(undefined, ['taskflow.example.org'])).toEqual({ 'x-forwarded-host': null, 'x-taskflow-public': null });
  });
});
